package management

import (
	"context"
	"crypto/tls"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"net/url"
	"strconv"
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
	// The insights media pipeline resamples every track to 16kHz mono before
	// WriteSample (pkg/insights/media/transcoder.go), so the input rate is 16kHz.
	sampleRate = 16000

	// Frame: 20ms of 16kHz mono PCM. Packet: 60ms = 3 frames (per the platform spec).
	frameSamples  = sampleRate * 20 / 1000      // 320
	packetFrames  = 3                           // 60ms per packet
	packetSamples = frameSamples * packetFrames // 960

	connectTimeout = 10 * time.Second
	writeTimeout   = 5 * time.Second
	closeTimeout   = 3 * time.Second
)

// Binary frame flags (see the interface spec "接口规范-实时语音识别-V1.5.md" §2.2).
const (
	flagFirst   = byte(0x01) // first packet of the session
	flagLast    = byte(0x02) // last packet of the session
	flagSilence = byte(0x04) // silence padding frame
)

var magicAMR1 = [4]byte{'A', 'M', 'R', '1'}

// realtimeStream implements insights.TranscriptionStream for the management
// platform ASR. Each binary message is a 16-byte header ("AMR1" + absolute
// sample index + sample rate + frame count + flags) followed by PCM16 S16LE mono.
type realtimeStream struct {
	ctx    context.Context
	cancel context.CancelFunc

	mu      sync.RWMutex
	conn    *websocket.Conn
	writeMu sync.Mutex

	url    string
	roomId string
	userId string
	opts   insights.TranscriptionOptions
	logger *logrus.Entry

	// audioBuf holds not-yet-sent samples; sampleIdx is the session-cumulative
	// absolute sample index for the next packet header.
	audioMu   sync.Mutex
	audioBuf  []int16
	sampleIdx uint64

	ready   atomic.Bool
	closing atomic.Bool
	closed  atomic.Bool
	wg      sync.WaitGroup

	closeOnce sync.Once
	resultsCh chan *insights.TranscriptionEvent
}

// newRealtimeStream connects to the ASR endpoint, starts the read loop, and
// sends a silent first frame so the platform runtime connects and emits "ready"
// (the platform only announces "ready" after the first binary frame).
func newRealtimeStream(
	ctx context.Context,
	platformURL string,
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

	wsURL, err := buildStreamURL(platformURL, apiKey)
	if err != nil {
		return nil, err
	}

	streamCtx, cancel := context.WithCancel(ctx)
	stream := &realtimeStream{
		ctx:    streamCtx,
		cancel: cancel,
		url:    wsURL,
		roomId: roomId,
		userId: userId,
		opts:   opts,
		logger: logger.WithFields(logrus.Fields{
			"provider": "management-platform",
			"room_id":  roomId,
			"user_id":  userId,
		}),
		resultsCh: make(chan *insights.TranscriptionEvent, 50),
	}

	if err := stream.connect(); err != nil {
		cancel()
		return nil, err
	}

	stream.wg.Add(1)
	go stream.readLoop()

	if err := stream.sendHandshake(); err != nil {
		_ = stream.Close()
		return nil, fmt.Errorf("failed to send ASR handshake frame: %w", err)
	}

	return stream, nil
}

// buildStreamURL appends the required sample_rate and the optional token query
// parameters. The token is only sent when the deployment configured an apiKey.
func buildStreamURL(platformURL, apiKey string) (string, error) {
	if platformURL == "" {
		return "", fmt.Errorf("management-platform ASR platform URL is empty")
	}
	sep := "?"
	if strings.Contains(platformURL, "?") {
		sep = "&"
	}
	q := "sample_rate=" + strconv.Itoa(sampleRate)
	if apiKey != "" {
		q += "&token=" + url.QueryEscape(apiKey)
	}
	return platformURL + sep + q, nil
}

func (s *realtimeStream) connect() error {
	s.logger.Infof("Connecting to management-platform ASR: %s", s.url)

	// The platform's wss endpoint uses a self-signed certificate on the
	// documented internal address; the credentials are protected by network
	// boundary and an optional token, so verification is skipped here.
	dialer := websocket.Dialer{
		HandshakeTimeout: connectTimeout,
		TLSClientConfig:  &tls.Config{InsecureSkipVerify: true}, // self-signed internal cert
	}
	conn, resp, err := dialer.DialContext(s.ctx, s.url, nil)
	if err != nil {
		if resp != nil {
			s.logger.WithError(err).Errorf("management-platform ASR handshake failed with status: %d", resp.StatusCode)
		}
		return fmt.Errorf("failed to connect to management-platform ASR: %w", err)
	}

	s.mu.Lock()
	s.conn = conn
	s.mu.Unlock()
	s.logger.Info("Connected to management-platform ASR")
	return nil
}

// sendHandshake emits one silent 60ms frame flagged FIRST (and SILENCE) so the
// platform runtime connects and answers with a "ready" event.
func (s *realtimeStream) sendHandshake() error {
	silence := make([]int16, packetSamples)
	return s.sendAudioPacket(0, silence, flagFirst|flagSilence)
}

// sendAudioPacket builds the 16-byte header and sends one binary frame.
// samples is padded up to a whole 20ms frame with silence when necessary.
func (s *realtimeStream) sendAudioPacket(absSampleIdx uint64, samples []int16, flags byte) error {
	n := len(samples)
	if n == 0 {
		return nil
	}
	if rem := n % frameSamples; rem != 0 {
		padded := make([]int16, n+(frameSamples-rem))
		copy(padded, samples)
		samples = padded
	}
	frameCount := len(samples) / frameSamples

	return s.writeMessage(websocket.BinaryMessage, append(buildFrameHeader(absSampleIdx, frameCount, flags), pcm16LE(samples)...))
}

// buildFrameHeader builds the 16-byte binary frame header per the platform spec:
// 4-byte "AMR1" magic, 8-byte absolute sample index, 2-byte sample rate, 1-byte
// frame count, 1-byte flags (all little-endian).
func buildFrameHeader(absSampleIdx uint64, frameCount int, flags byte) []byte {
	header := make([]byte, 16)
	copy(header[0:4], magicAMR1[:])
	binary.LittleEndian.PutUint64(header[4:12], absSampleIdx)
	binary.LittleEndian.PutUint16(header[12:14], sampleRate)
	header[14] = byte(frameCount)
	header[15] = flags
	return header
}

// pcm16LE encodes PCM16 samples as little-endian bytes.
func pcm16LE(samples []int16) []byte {
	out := make([]byte, len(samples)*2)
	for i, v := range samples {
		binary.LittleEndian.PutUint16(out[i*2:], uint16(v))
	}
	return out
}

// WriteSample accepts a chunk of audio and forwards it as 60ms packets.
func (s *realtimeStream) WriteSample(sample media.PCM16Sample) error {
	if s.closed.Load() || s.closing.Load() {
		return insights.ErrTranscriptionUnrecoverable
	}
	if len(sample) == 0 {
		return nil
	}

	s.audioMu.Lock()
	s.audioBuf = append(s.audioBuf, sample...)
	s.audioMu.Unlock()

	return s.drainBuffered()
}

// drainBuffered emits complete 60ms packets without holding the audio lock.
func (s *realtimeStream) drainBuffered() error {
	for {
		s.audioMu.Lock()
		if len(s.audioBuf) < packetSamples {
			s.audioMu.Unlock()
			return nil
		}
		chunk := make([]int16, packetSamples)
		copy(chunk, s.audioBuf[:packetSamples])
		s.audioBuf = append(s.audioBuf[:0], s.audioBuf[packetSamples:]...)
		absIdx := s.sampleIdx
		s.sampleIdx += uint64(packetSamples)
		s.audioMu.Unlock()

		if err := s.sendAudioPacket(absIdx, chunk, 0); err != nil {
			return err
		}
	}
}

// flushRemaining sends any buffered partial packet as the last frame.
func (s *realtimeStream) flushRemaining() {
	s.audioMu.Lock()
	if len(s.audioBuf) == 0 {
		s.audioMu.Unlock()
		return
	}
	samples := s.audioBuf
	s.audioBuf = nil
	absIdx := s.sampleIdx
	s.sampleIdx += uint64(len(samples))
	s.audioMu.Unlock()

	if err := s.sendAudioPacket(absIdx, samples, flagLast); err != nil {
		s.logger.WithError(err).Warn("failed to flush remaining management-platform ASR audio")
	}
}

// sendStop sends the stop control frame that flushes the final segment.
func (s *realtimeStream) sendStop() {
	if err := s.writeMessage(websocket.TextMessage, []byte(`{"cmd":"stop"}`)); err != nil {
		s.logger.WithError(err).Warn("failed to send management-platform ASR stop")
	}
}

func (s *realtimeStream) writeMessage(messageType int, payload []byte) error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	conn := s.getConn()
	if conn == nil {
		return fmt.Errorf("connection is nil")
	}
	_ = conn.SetWriteDeadline(time.Now().Add(writeTimeout))
	return conn.WriteMessage(messageType, payload)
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
	}
}

// readLoop reads server text frames and maps them to transcription events.
func (s *realtimeStream) readLoop() {
	defer s.wg.Done()
	defer s.logger.Debug("management-platform ASR read loop exited")

	conn := s.getConn()
	if conn == nil {
		return
	}

	for {
		_, message, err := conn.ReadMessage()
		if err != nil {
			if s.ctx.Err() != nil || s.closed.Load() {
				return
			}
			if websocket.IsCloseError(err, websocket.CloseNormalClosure, websocket.CloseGoingAway) {
				s.logger.Info("management-platform ASR WebSocket closed normally")
			} else {
				s.logger.WithError(err).Error("failed to read management-platform ASR message")
				s.sendTranscriptionEvent(insights.EventTypeError, "read error: "+err.Error(), nil)
			}
			s.sendTranscriptionEvent(insights.EventTypeSessionStopped, "", nil)
			return
		}

		s.handleServerEvent(message)
	}
}

// handleServerEvent parses one JSON server frame.
func (s *realtimeStream) handleServerEvent(message []byte) {
	var event map[string]interface{}
	if err := json.Unmarshal(message, &event); err != nil {
		s.logger.WithError(err).Warn("Failed to parse management-platform ASR event")
		return
	}

	eventType, _ := event["type"].(string)
	switch eventType {
	case "ready":
		if s.ready.CompareAndSwap(false, true) {
			s.logger.Info("management-platform ASR session ready")
			s.sendTranscriptionEvent(insights.EventTypeSessionStarted, "", nil)
		}

	case "partial":
		text, _ := event["text"].(string)
		if strings.TrimSpace(text) == "" {
			return
		}
		s.sendTranscriptionEvent(insights.EventTypePartialResult, "", s.newResult(text, true))

	case "final":
		text, _ := event["text"].(string)
		if strings.TrimSpace(text) == "" {
			return
		}
		s.logger.Infof("management-platform ASR final transcription received (%d chars)", len(text))
		s.sendTranscriptionEvent(insights.EventTypeFinalResult, "", s.newResult(text, false))

	case "error":
		code := event["code"]
		message, _ := event["message"].(string)
		desc := fmt.Sprintf("management-platform ASR error (code=%v): %s", code, message)
		s.logger.Error(desc)
		s.sendTranscriptionEvent(insights.EventTypeError, desc, nil)

	case "done":
		s.logger.Info("management-platform ASR session done")
		s.sendTranscriptionEvent(insights.EventTypeSessionStopped, "", nil)

	case "pong":
		// heartbeat reply; nothing to surface.

	default:
		if eventType != "" {
			s.logger.WithField("event", eventType).Warn("Ignoring unknown management-platform ASR event")
		}
	}
}

// newResult builds a transcription result in the universal proto shape.
func (s *realtimeStream) newResult(text string, partial bool) *plugnmeet.InsightsTranscriptionResult {
	return &plugnmeet.InsightsTranscriptionResult{
		FromUserId:                  s.userId,
		FromUserName:                s.opts.UserName,
		Lang:                        localeFromCode(s.opts.SpokenLang),
		Text:                        text,
		IsPartial:                   partial,
		AllowedTranscriptionStorage: s.opts.AllowedTranscriptionStorage,
		Translations:                make(map[string]string),
	}
}

var codeToLocale = map[string]string{
	"zh":    "zh-CN",
	"zh-CN": "zh-CN",
	"zh-TW": "zh-TW",
	"en":    "en-US",
	"en-US": "en-US",
	"en-GB": "en-GB",
}

func localeFromCode(code string) string {
	if locale, ok := codeToLocale[strings.ToLower(code)]; ok {
		return locale
	}
	return code
}

// sendTranscriptionEvent emits an event to the results channel.
func (s *realtimeStream) sendTranscriptionEvent(eventType insights.EventType, errMsg string, result *plugnmeet.InsightsTranscriptionResult) {
	if s.closed.Load() {
		return
	}
	event := &insights.TranscriptionEvent{Type: eventType, Error: errMsg, Result: result}
	select {
	case s.resultsCh <- event:
	case <-s.ctx.Done():
	default:
		s.logger.Warn("management-platform ASR results channel full, dropping event")
	}
}

// SetProperty is a no-op for the management platform.
func (s *realtimeStream) SetProperty(key string, value string) error {
	return nil
}

// Results returns the transcription events channel.
func (s *realtimeStream) Results() <-chan *insights.TranscriptionEvent {
	return s.resultsCh
}

// Close flushes remaining audio, sends the stop frame and tears down.
func (s *realtimeStream) Close() error {
	s.closeOnce.Do(func() {
		s.logger.Info("Closing management-platform ASR stream")
		s.closing.Store(true)

		s.flushRemaining()
		s.sendStop()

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
		case <-time.After(closeTimeout):
			s.logger.Warn("Timed out waiting for management-platform ASR read loop to stop")
		}
		close(s.resultsCh)
	})
	return nil
}
