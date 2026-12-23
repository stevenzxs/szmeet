package bailian

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"
	"github.com/livekit/media-sdk"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/sirupsen/logrus"
)

const (
	// Audio format constants. The insights media pipeline resamples every track
	// to 16kHz mono before WriteSample (pkg/insights/media/transcoder.go
	// targetSampleRate=16000 via lkmedia.WithTargetSampleRate), so the input
	// sample rate is 16kHz by construction; Bailian receives sample_rate=16000.
	inputSampleRate = 16000
	sampleRate      = inputSampleRate
	chunkMs         = 100
	chunkBytes      = sampleRate * chunkMs / 1000 * 2 // 单声道 PCM16

	// Realtime pacing: one input_audio_buffer.append per tick, exactly
	// sendChunkSamples samples, so audio leaves at ~1.0x wall-clock speed.
	sendInterval     = 100 * time.Millisecond
	sendChunkSamples = sampleRate / 10 // 100ms of 16kHz mono PCM

	// Backpressure: at most 30s of audio buffered; the oldest audio is dropped
	// so the transcript can never lag minutes behind the meeting.
	maxBufferedSamples = sampleRate * 30

	throughputLogInterval = 5 * time.Second

	// Timeouts
	connectTimeout    = 10 * time.Second
	writeTimeout      = 5 * time.Second
	sessionTimeout    = 15 * time.Second
	finishWaitTimeout = 5 * time.Second
	maxReconnects     = 3
	reconnectDelay    = 2 * time.Second
)

var bailianCodeToLocale = map[string]string{
	"zh": "zh-CN",
	"en": "en-US",
}

// GetLocaleFromCode maps a Bailian language code to the locale used by room metadata.
func GetLocaleFromCode(code string) string {
	if locale, ok := bailianCodeToLocale[strings.ToLower(code)]; ok {
		return locale
	}
	return code
}

// realtimeStream implements insights.TranscriptionStream for Bailian Realtime ASR.
type realtimeStream struct {
	ctx    context.Context
	cancel context.CancelFunc

	mu          sync.RWMutex
	conn        *websocket.Conn
	writeMu     sync.Mutex
	connected   bool
	speechStart bool

	url         string
	apiKey      string
	workspaceID string
	roomId      string
	userId      string
	opts        insights.TranscriptionOptions
	logger      *logrus.Entry

	// audioBuf holds not-yet-sent input samples; WriteSample only appends here
	// and the write loop drains it on a fixed realtime ticker. Bounded: the
	// oldest samples are dropped once maxBuffered is exceeded.
	audioMu     sync.Mutex
	audioBuf    []int16
	maxBuffered int

	// writeStop/writeStopped shut down the write loop for a graceful close.
	writeStop    chan struct{}
	writeStopped chan struct{}
	// finishedCh closes when session.finished (or the read loop) ends the session.
	finishedCh chan struct{}
	finishOnce sync.Once

	resultsCh chan *insights.TranscriptionEvent

	ready   atomic.Bool
	closing atomic.Bool
	closed  atomic.Bool
	wg      sync.WaitGroup

	receivedSamples atomic.Int64
	sentSamples     atomic.Int64
	droppedSamples  atomic.Int64
	startedAt       time.Time

	closeOnce sync.Once
}

// newRealtimeStream creates a new Bailian ASR stream.
func newRealtimeStream(
	ctx context.Context,
	workspaceID string,
	region string,
	model string,
	apiKey string,
	roomId string,
	userId string,
	options []byte,
	logger *logrus.Entry,
) (insights.TranscriptionStream, error) {
	url := fmt.Sprintf("wss://%s.%s.maas.aliyuncs.com/api-ws/v1/realtime?model=%s",
		workspaceID, region, model)
	return newRealtimeStreamWithURL(ctx, url, workspaceID, apiKey, roomId, userId, options, logger)
}

// newRealtimeStreamWithURL is the testable constructor. Production code passes the
// workspace-specific wss URL; tests pass a local ws:// URL.
func newRealtimeStreamWithURL(
	ctx context.Context,
	url string,
	workspaceID string,
	apiKey string,
	roomId string,
	userId string,
	options []byte,
	logger *logrus.Entry,
) (insights.TranscriptionStream, error) {
	var opts insights.TranscriptionOptions
	if len(options) > 0 {
		if err := json.Unmarshal(options, &opts); err != nil {
			return nil, fmt.Errorf("failed to parse transcription options: %w", err)
		}
	}

	streamCtx, cancel := context.WithCancel(ctx)
	stream := &realtimeStream{
		ctx:         streamCtx,
		cancel:      cancel,
		url:         url,
		apiKey:      apiKey,
		workspaceID: workspaceID,
		roomId:      roomId,
		userId:      userId,
		opts:        opts,
		logger: logger.WithFields(logrus.Fields{
			"provider": "bailian",
			"room_id":  roomId,
			"user_id":  userId,
		}),
		maxBuffered:  maxBufferedSamples,
		writeStop:    make(chan struct{}),
		writeStopped: make(chan struct{}),
		finishedCh:   make(chan struct{}),
		resultsCh:    make(chan *insights.TranscriptionEvent, 50),
		startedAt:    time.Now(),
	}

	if err := stream.connect(); err != nil {
		cancel()
		return nil, err
	}

	stream.wg.Add(2)
	go stream.readLoop()
	go stream.writeLoop()

	if err := stream.sendSessionUpdate(opts.SpokenLang); err != nil {
		_ = stream.Close()
		return nil, fmt.Errorf("failed to send session.update: %w", err)
	}

	return stream, nil
}

// connect establishes WebSocket connection to Bailian.
func (s *realtimeStream) connect() error {
	s.logger.Infof("Connecting to Bailian ASR: %s", s.url)

	headers := http.Header{}
	headers.Set("Authorization", "Bearer "+s.apiKey)
	headers.Set("OpenAI-Beta", "realtime=v1")
	headers.Set("X-DashScope-WorkSpace", s.workspaceID)
	headers.Set("User-Agent", "plugnmeet-insights-agent")

	dialer := websocket.Dialer{HandshakeTimeout: connectTimeout}
	conn, resp, err := dialer.DialContext(s.ctx, s.url, headers)
	if err != nil {
		if resp != nil {
			s.logger.WithError(err).Errorf("Bailian ASR handshake failed with status: %d", resp.StatusCode)
		}
		return fmt.Errorf("failed to connect to Bailian: %w", err)
	}

	s.mu.Lock()
	s.conn = conn
	s.connected = true
	s.mu.Unlock()

	s.logger.Info("Connected to Bailian ASR")
	return nil
}

// sendSessionUpdate sends session configuration to enable VAD mode and recognition language.
func (s *realtimeStream) sendSessionUpdate(spokenLang string) error {
	session := map[string]interface{}{
		"input_audio_format": "pcm",
		"sample_rate":        sampleRate,
		"turn_detection": map[string]interface{}{
			"type":                "server_vad",
			"threshold":           0.2,
			"silence_duration_ms": 400,
		},
	}
	if spokenLang != "" {
		session["input_audio_transcription"] = map[string]interface{}{
			"language": spokenLang,
		}
	}
	event := map[string]interface{}{
		"event_id": fmt.Sprintf("event_%d", time.Now().UnixMilli()),
		"type":     "session.update",
		"session":  session,
	}

	payload, err := json.Marshal(event)
	if err != nil {
		return err
	}

	s.logger.Infof("Sending Bailian session.update (language=%q)", spokenLang)
	return s.writeMessage(payload)
}

// WriteSample accepts a chunk of audio data. It only appends to the internal
// bounded buffer; the write loop forwards audio to Bailian on a fixed
// realtime ticker so the provider receives a steady 1.0x stream regardless
// of upstream chunk sizes or flushPending bursts.
func (s *realtimeStream) WriteSample(sample media.PCM16Sample) error {
	if s.closed.Load() || s.closing.Load() {
		return insights.ErrTranscriptionUnrecoverable
	}
	if len(sample) == 0 {
		return nil
	}
	s.appendAudio(sample)
	s.receivedSamples.Add(int64(len(sample)))
	return nil
}

// appendAudio appends samples to the bounded buffer, dropping the oldest
// audio when the buffer exceeds its cap so transcription never lags behind.
func (s *realtimeStream) appendAudio(pcm []int16) {
	s.audioMu.Lock()
	defer s.audioMu.Unlock()

	s.audioBuf = append(s.audioBuf, pcm...)
	if over := len(s.audioBuf) - s.maxBuffered; over > 0 {
		s.audioBuf = append(s.audioBuf[:0], s.audioBuf[over:]...)
		s.droppedSamples.Add(int64(over))
		s.logger.Warnf("Bailian ASR audio buffer over %d samples, dropped oldest %d", s.maxBuffered, over)
	}
}

// writeLoop drains the audio buffer on a fixed realtime ticker: one
// input_audio_buffer.append of exactly sendChunkSamples per tick.
func (s *realtimeStream) writeLoop() {
	defer s.wg.Done()
	defer close(s.writeStopped)
	defer s.logger.Debug("Bailian ASR write loop exited")

	ticker := time.NewTicker(sendInterval)
	defer ticker.Stop()

	lastLog := time.Now()
	for {
		select {
		case <-s.ctx.Done():
			return
		case <-s.writeStop:
			return
		case <-ticker.C:
			if _, err := s.sendBuffered(sendChunkSamples); err != nil {
				if s.ctx.Err() == nil && !s.closed.Load() && !s.closing.Load() {
					s.logger.WithError(err).Error("Failed to send Bailian audio chunk")
					s.sendError(fmt.Sprintf("write error: %v", err))
				}
				return
			}
			if time.Since(lastLog) >= throughputLogInterval {
				s.logThroughput()
				lastLog = time.Now()
			}
		}
	}
}

// sendBuffered takes up to maxSamples from the buffer and sends them as one
// input_audio_buffer.append. It returns false when the buffer was empty.
func (s *realtimeStream) sendBuffered(maxSamples int) (bool, error) {
	s.audioMu.Lock()
	n := min(len(s.audioBuf), maxSamples)
	if n == 0 {
		s.audioMu.Unlock()
		return false, nil
	}
	chunk := make([]int16, n)
	copy(chunk, s.audioBuf[:n])
	s.audioBuf = append(s.audioBuf[:0], s.audioBuf[n:]...)
	s.audioMu.Unlock()

	if err := s.sendAudioChunk(chunk); err != nil {
		return true, err
	}
	s.sentSamples.Add(int64(n))
	return true, nil
}

// flushRemaining sends every buffered sample, split into realtime-sized
// chunks. Used during graceful shutdown.
func (s *realtimeStream) flushRemaining() {
	for {
		sent, err := s.sendBuffered(sendChunkSamples)
		if err != nil {
			s.logger.WithError(err).Warn("Failed to flush remaining Bailian audio")
			return
		}
		if !sent {
			return
		}
	}
}

func (s *realtimeStream) sendAudioChunk(sample []int16) error {
	byteSlice := make([]byte, len(sample)*2)
	for i, v := range sample {
		byteSlice[i*2] = byte(v)
		byteSlice[i*2+1] = byte(v >> 8)
	}
	encoded := base64.StdEncoding.EncodeToString(byteSlice)

	event := map[string]interface{}{
		"event_id": fmt.Sprintf("event_%d", time.Now().UnixMilli()),
		"type":     "input_audio_buffer.append",
		"audio":    encoded,
	}

	payload, err := json.Marshal(event)
	if err != nil {
		return fmt.Errorf("marshal audio event: %w", err)
	}
	return s.writeMessage(payload)
}

// logThroughput periodically reports the audio pipeline rate so runtime
// health is visible at a glance (realtimeRatio should hover around 1.0).
func (s *realtimeStream) logThroughput() {
	sent := s.sentSamples.Load()
	wall := time.Since(s.startedAt).Seconds()
	ratio := 0.0
	if wall > 0 {
		ratio = float64(sent) / float64(sampleRate) / wall
	}
	s.audioMu.Lock()
	buffered := len(s.audioBuf)
	s.audioMu.Unlock()

	s.logger.Infof("Bailian audio throughput: sentSamples=%d wall=%.1fs realtimeRatio=%.2f bufferedSamples=%d receivedSamples=%d droppedSamples=%d",
		sent, wall, ratio, buffered, s.receivedSamples.Load(), s.droppedSamples.Load())
}

func truncateForLog(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max] + "…"
}

// readLoop continuously reads events from Bailian.
type bailianReadResult struct {
	message []byte
	err     error
}

func readOneBailianMessage(conn *websocket.Conn) <-chan bailianReadResult {
	ch := make(chan bailianReadResult, 1)
	go func() {
		_, message, err := conn.ReadMessage()
		ch <- bailianReadResult{message: message, err: err}
	}()
	return ch
}

func (s *realtimeStream) readLoop() {
	defer s.wg.Done()
	defer s.signalFinished()
	defer s.logger.Debug("Bailian ASR read loop exited")

	conn := s.getConn()
	if conn == nil {
		return
	}

	sessionTimer := time.NewTimer(sessionTimeout)
	defer sessionTimer.Stop()
	timerStopped := false
	readCh := readOneBailianMessage(conn)

	for {
		select {
		case <-s.ctx.Done():
			return

		case <-sessionTimer.C:
			if !s.ready.Load() {
				s.logger.Error("Bailian ASR session timeout: no session.updated event received")
				s.sendError("session timeout waiting for Bailian session.updated")
				s.closeConn()
				return
			}
			timerStopped = true

		case result := <-readCh:
			if result.err != nil {
				if s.ctx.Err() != nil || s.closed.Load() {
					return
				}
				if websocket.IsCloseError(result.err, websocket.CloseNormalClosure, websocket.CloseGoingAway) {
					s.logger.Info("Bailian ASR WebSocket closed normally")
				} else {
					s.logger.WithError(result.err).Error("Failed to read Bailian ASR message")
					s.sendError(fmt.Sprintf("read error: %v", result.err))
				}
				s.sendTranscriptionEvent(insights.EventTypeSessionStopped, nil)
				return
			}

			s.handleRawEvent(result.message)
			if s.ready.Load() && !timerStopped {
				sessionTimer.Stop()
				timerStopped = true
			}
			readCh = readOneBailianMessage(conn)
		}
	}
}

func (s *realtimeStream) handleRawEvent(message []byte) {
	var event map[string]interface{}
	if err := json.Unmarshal(message, &event); err != nil {
		s.logger.WithError(err).Warn("Failed to parse Bailian ASR event")
		return
	}

	eventType, _ := event["type"].(string)
	s.handleEvent(eventType, event, message)
}

// handleEvent processes Bailian server events.
func (s *realtimeStream) handleEvent(eventType string, event map[string]interface{}, raw []byte) {
	switch eventType {
	case "session.created":
		s.logger.Info("Bailian ASR session.created received")

	case "session.updated":
		if s.ready.CompareAndSwap(false, true) {
			s.logger.Info("Bailian ASR session.updated received; transcription session is ready")
			s.sendTranscriptionEvent(insights.EventTypeSessionStarted, nil)
		}

	case "input_audio_buffer.speech_started":
		s.setSpeechStarted(true)
		s.logger.Info("Bailian ASR speech started")

	case "input_audio_buffer.speech_stopped":
		s.setSpeechStarted(false)
		s.logger.Info("Bailian ASR speech stopped")

	case "conversation.item.input_audio_transcription.text":
		text, _ := event["text"].(string)
		stash, _ := event["stash"].(string)
		fullText := text + stash
		if strings.TrimSpace(fullText) == "" {
			return
		}
		s.sendTranscriptionEvent(insights.EventTypePartialResult, s.newResult(fullText, true, eventLanguage(event)))

	case "conversation.item.input_audio_transcription.completed":
		transcript, _ := event["transcript"].(string)
		if strings.TrimSpace(transcript) == "" {
			return
		}
		s.logger.Infof("Bailian ASR final transcription received (%d chars)", len(transcript))
		s.sendTranscriptionEvent(insights.EventTypeFinalResult, s.newResult(transcript, false, eventLanguage(event)))

	case "conversation.item.input_audio_transcription.failed":
		desc := describeEventError(event, "Bailian transcription failed")
		s.logger.Error(desc)
		s.sendError(desc)

	case "session.finished":
		s.logger.Info("Bailian ASR session finished")
		s.signalFinished()
		s.sendTranscriptionEvent(insights.EventTypeSessionStopped, nil)

	case "error":
		desc := describeEventError(event, "Bailian ASR error")
		s.logger.Error(desc)
		s.sendError(desc)
		if !s.ready.Load() {
			s.closeConn()
		}

	default:
		if eventType != "" {
			s.logger.WithField("event", eventType).
				Warnf("Ignoring unknown Bailian ASR event: %s", truncateForLog(string(raw), 300))
		}
	}
}

func eventLanguage(event map[string]interface{}) string {
	if lang, ok := event["language"].(string); ok && lang != "" {
		return lang
	}
	return ""
}

func (s *realtimeStream) newResult(text string, partial bool, eventLang string) *plugnmeet.InsightsTranscriptionResult {
	langCode := s.opts.SpokenLang
	if langCode == "" {
		langCode = eventLang
	}

	return &plugnmeet.InsightsTranscriptionResult{
		FromUserId:                  s.userId,
		FromUserName:                s.opts.UserName,
		Lang:                        GetLocaleFromCode(langCode),
		Text:                        text,
		IsPartial:                   partial,
		AllowedTranscriptionStorage: s.opts.AllowedTranscriptionStorage,
		Translations:                make(map[string]string),
	}
}

func describeEventError(event map[string]interface{}, fallback string) string {
	errObj, ok := event["error"].(map[string]interface{})
	if !ok {
		return fallback
	}

	code, _ := errObj["code"].(string)
	message, _ := errObj["message"].(string)
	param, _ := errObj["param"].(string)
	if message == "" {
		message, _ = event["message"].(string)
	}
	if len(message) > 256 {
		message = message[:256] + "..."
	}

	parts := make([]string, 0, 3)
	if code != "" {
		parts = append(parts, "code="+code)
	}
	if param != "" {
		parts = append(parts, "param="+param)
	}
	if message != "" {
		parts = append(parts, "message="+message)
	}
	if len(parts) == 0 {
		return fallback
	}
	return fallback + " (" + strings.Join(parts, ", ") + ")"
}

func (s *realtimeStream) setSpeechStarted(started bool) {
	s.mu.Lock()
	s.speechStart = started
	s.mu.Unlock()
}

// sendTranscriptionEvent sends a transcription event to the results channel.
func (s *realtimeStream) sendTranscriptionEvent(eventType insights.EventType, result *plugnmeet.InsightsTranscriptionResult) {
	if s.closed.Load() {
		return
	}
	event := &insights.TranscriptionEvent{Type: eventType, Result: result}

	select {
	case s.resultsCh <- event:
	case <-s.ctx.Done():
	default:
		s.logger.Warn("Bailian ASR results channel full, dropping event")
	}
}

// sendError sends an error event to the results channel.
func (s *realtimeStream) sendError(errMsg string) {
	if s.closed.Load() {
		return
	}
	event := &insights.TranscriptionEvent{Type: insights.EventTypeError, Error: errMsg}

	select {
	case s.resultsCh <- event:
	case <-s.ctx.Done():
	default:
		s.logger.Warn("Bailian ASR results channel full, dropping error event")
	}
}

// sendSessionFinish sends session.finish event to Bailian.
func (s *realtimeStream) sendSessionFinish() {
	event := map[string]interface{}{
		"event_id": fmt.Sprintf("event_%d", time.Now().UnixMilli()),
		"type":     "session.finish",
	}

	payload, err := json.Marshal(event)
	if err != nil {
		return
	}

	s.logger.Info("Sending Bailian session.finish")
	_ = s.writeMessage(payload)
}

// writeMessage writes a message to the WebSocket connection.
func (s *realtimeStream) writeMessage(payload []byte) error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	conn := s.getConn()
	if conn == nil {
		return fmt.Errorf("connection is nil")
	}

	_ = conn.SetWriteDeadline(time.Now().Add(writeTimeout))
	return conn.WriteMessage(websocket.TextMessage, payload)
}

func (s *realtimeStream) getConn() *websocket.Conn {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.conn
}

func (s *realtimeStream) closeConn() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn != nil {
		_ = s.conn.Close()
		s.conn = nil
		s.connected = false
	}
}

// SetProperty sets a provider-specific property.
func (s *realtimeStream) SetProperty(key string, value string) error {
	s.logger.Debugf("SetProperty called: %s=%s (not implemented)", key, value)
	return nil
}

// Results returns the channel for receiving transcription events.
func (s *realtimeStream) Results() <-chan *insights.TranscriptionEvent {
	return s.resultsCh
}

// signalFinished unblocks a graceful Close waiting for session.finished.
func (s *realtimeStream) signalFinished() {
	s.finishOnce.Do(func() { close(s.finishedCh) })
}

// Close closes the transcription stream gracefully: it stops accepting new
// audio, flushes the remaining buffer, sends session.finish, waits briefly
// for the server's session.finished (which commits any in-progress item per
// the Bailian interaction protocol), then tears down the connection.
func (s *realtimeStream) Close() error {
	s.closeOnce.Do(func() {
		s.logger.Info("Closing Bailian ASR stream")
		s.closing.Store(true)
		close(s.writeStop)
		<-s.writeStopped

		s.flushRemaining()
		s.sendSessionFinish()

		select {
		case <-s.finishedCh:
			s.logger.Info("Bailian ASR session.finished received; closing connection")
		case <-time.After(finishWaitTimeout):
			s.logger.Warn("Timed out waiting for Bailian session.finished; closing connection anyway")
		}

		s.closed.Store(true)
		s.cancel()
		s.closeConn()

		done := make(chan struct{})
		go func() {
			s.wg.Wait()
			close(done)
		}()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			s.logger.Warn("Timed out waiting for Bailian ASR loops to stop")
		}
		close(s.resultsCh)
	})

	return nil
}
