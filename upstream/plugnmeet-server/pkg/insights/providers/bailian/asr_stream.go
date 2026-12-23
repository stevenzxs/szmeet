package bailian

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"github.com/livekit/media-sdk"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/sirupsen/logrus"
)

const (
	// Audio format constants
	sampleRate = 16000
	chunkMs    = 100
	chunkBytes = sampleRate * chunkMs / 1000 * 2 // 单声道 PCM16

	// Timeouts
	connectTimeout = 10 * time.Second
	writeTimeout   = 5 * time.Second
	sessionTimeout = 15 * time.Second
	maxReconnects  = 3
	reconnectDelay = 2 * time.Second
)

// realtimeStream implements insights.TranscriptionStream for Bailian Realtime ASR.
type realtimeStream struct {
	ctx         context.Context
	cancel      context.CancelFunc
	conn        *websocket.Conn
	url         string
	apiKey      string
	workspaceID string
	roomId      string
	userId      string
	logger      *logrus.Entry

	// Audio buffer
	audioBuffer chan media.PCM16Sample

	// Results channel
	resultsCh chan *insights.TranscriptionEvent

	// State
	mu             sync.RWMutex
	connected      bool
	sessionStarted bool
	speechStarted  bool
	reconnectCount int

	// Close once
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
	// Build WebSocket URL
	url := fmt.Sprintf("wss://%s.%s.maas.aliyuncs.com/api-ws/v1/realtime?model=%s",
		workspaceID, region, model)

	streamCtx, cancel := context.WithCancel(ctx)

	stream := &realtimeStream{
		ctx:         streamCtx,
		cancel:      cancel,
		url:         url,
		apiKey:      apiKey,
		workspaceID: workspaceID,
		roomId:      roomId,
		userId:      userId,
		logger: logger.WithFields(logrus.Fields{
			"provider": "bailian",
			"room_id":  roomId,
			"user_id":  userId,
		}),
		audioBuffer: make(chan media.PCM16Sample, 100),
		resultsCh:   make(chan *insights.TranscriptionEvent, 50),
	}

	// Connect to Bailian
	if err := stream.connect(); err != nil {
		cancel()
		return nil, err
	}

	// Send session.update to configure VAD mode and recognition language.
	spokenLang := ""
	if len(options) > 0 {
		var opts insights.TranscriptionOptions
		if err := json.Unmarshal(options, &opts); err == nil {
			spokenLang = opts.SpokenLang
		}
	}
	if err := stream.sendSessionUpdate(spokenLang); err != nil {
		stream.Close()
		return nil, fmt.Errorf("failed to send session.update: %w", err)
	}

	// Start goroutines
	go stream.readLoop()
	go stream.writeLoop()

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

	dialer := websocket.Dialer{
		HandshakeTimeout: connectTimeout,
	}

	conn, resp, err := dialer.DialContext(s.ctx, s.url, headers)
	if err != nil {
		if resp != nil {
			s.logger.WithError(err).Errorf("WebSocket handshake failed with status: %d", resp.StatusCode)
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

// sendSessionUpdate sends session configuration to enable VAD mode.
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

	s.logger.Debugf("Sending session.update")
	return s.writeMessage(payload)
}

// WriteSample accepts a chunk of audio data to be sent to Bailian.
func (s *realtimeStream) WriteSample(sample media.PCM16Sample) error {
	select {
	case s.audioBuffer <- sample:
		return nil
	case <-s.ctx.Done():
		return insights.ErrTranscriptionUnrecoverable
	default:
		s.logger.Warn("Audio buffer full, dropping sample")
		return fmt.Errorf("audio buffer full")
	}
}

// writeLoop continuously sends audio chunks to Bailian.
func (s *realtimeStream) writeLoop() {
	defer s.logger.Debug("Write loop exited")

	for {
		select {
		case <-s.ctx.Done():
			// Send session.finish before closing
			s.sendSessionFinish()
			return

		case sample := <-s.audioBuffer:
			// Convert PCM16Sample ([]int16) to bytes, then base64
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
				s.logger.WithError(err).Error("Failed to marshal audio event")
				continue
			}

			if err := s.writeMessage(payload); err != nil {
				s.logger.WithError(err).Error("Failed to send audio chunk")
				s.sendError(fmt.Sprintf("write error: %v", err))
				return
			}
		}
	}
}

// readLoop continuously reads events from Bailian.
func (s *realtimeStream) readLoop() {
	defer s.logger.Debug("Read loop exited")

	sessionTimer := time.NewTimer(sessionTimeout)
	defer sessionTimer.Stop()

	for {
		select {
		case <-s.ctx.Done():
			return

		case <-sessionTimer.C:
			if !s.sessionStarted {
				s.logger.Error("Session timeout: no session.started event received")
				s.sendError("session timeout")
				return
			}

		default:
			s.mu.RLock()
			conn := s.conn
			s.mu.RUnlock()

			if conn == nil {
				return
			}

			_, message, err := conn.ReadMessage()
			if err != nil {
				if websocket.IsCloseError(err, websocket.CloseNormalClosure, websocket.CloseGoingAway) {
					s.logger.Info("WebSocket closed normally")
					return
				}
				s.logger.WithError(err).Error("Failed to read message")
				s.sendError(fmt.Sprintf("read error: %v", err))
				return
			}

			// Parse event
			var event map[string]interface{}
			if err := json.Unmarshal(message, &event); err != nil {
				s.logger.WithError(err).Error("Failed to parse event")
				continue
			}

			eventType, _ := event["type"].(string)
			s.handleEvent(eventType, event)

			// Reset session timer on first valid event
			if !s.sessionStarted && eventType != "" {
				s.mu.Lock()
				s.sessionStarted = true
				s.mu.Unlock()
				sessionTimer.Stop()
			}
		}
	}
}

// handleEvent processes Bailian server events.
func (s *realtimeStream) handleEvent(eventType string, event map[string]interface{}) {
	s.logger.Debugf("Received event: %s", eventType)

	switch eventType {
	case "input_audio_buffer.speech_started":
		s.mu.Lock()
		s.speechStarted = true
		s.mu.Unlock()
		s.sendTranscriptionEvent(insights.EventTypeSessionStarted, nil)

	case "input_audio_buffer.speech_stopped":
		s.mu.Lock()
		s.speechStarted = false
		s.mu.Unlock()

	case "conversation.item.input_audio_transcription.text":
		// Partial result
		if transcript, ok := event["transcript"].(string); ok {
			s.sendTranscriptionEvent(insights.EventTypePartialResult, &plugnmeet.InsightsTranscriptionResult{
				Text:      transcript,
				IsPartial: true,
			})
		}

	case "conversation.item.input_audio_transcription.completed":
		// Final result
		if transcript, ok := event["transcript"].(string); ok {
			s.sendTranscriptionEvent(insights.EventTypeFinalResult, &plugnmeet.InsightsTranscriptionResult{
				Text:      transcript,
				IsPartial: false,
			})
		}

	case "session.finished":
		s.logger.Info("Session finished")
		s.sendTranscriptionEvent(insights.EventTypeSessionStopped, nil)

	case "error":
		if errMsg, ok := event["error"].(map[string]interface{}); ok {
			if msg, ok := errMsg["message"].(string); ok {
				s.sendError(msg)
			}
		}
	}
}

// sendTranscriptionEvent sends a transcription event to the results channel.
func (s *realtimeStream) sendTranscriptionEvent(eventType insights.EventType, result *plugnmeet.InsightsTranscriptionResult) {
	event := &insights.TranscriptionEvent{
		Type:   eventType,
		Result: result,
	}

	select {
	case s.resultsCh <- event:
	case <-s.ctx.Done():
	default:
		s.logger.Warn("Results channel full, dropping event")
	}
}

// sendError sends an error event to the results channel.
func (s *realtimeStream) sendError(errMsg string) {
	event := &insights.TranscriptionEvent{
		Type:  insights.EventTypeError,
		Error: errMsg,
	}

	select {
	case s.resultsCh <- event:
	case <-s.ctx.Done():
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

	s.logger.Debug("Sending session.finish")
	_ = s.writeMessage(payload)
}

// writeMessage writes a message to the WebSocket connection.
func (s *realtimeStream) writeMessage(payload []byte) error {
	s.mu.RLock()
	conn := s.conn
	s.mu.RUnlock()

	if conn == nil {
		return fmt.Errorf("connection is nil")
	}

	conn.SetWriteDeadline(time.Now().Add(writeTimeout))
	return conn.WriteMessage(websocket.TextMessage, payload)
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

// Close closes the transcription stream.
func (s *realtimeStream) Close() error {
	var closeErr error
	s.closeOnce.Do(func() {
		s.logger.Info("Closing Bailian ASR stream")

		// Cancel context to stop goroutines
		s.cancel()

		// Close WebSocket connection
		s.mu.Lock()
		if s.conn != nil {
			closeErr = s.conn.Close()
			s.conn = nil
			s.connected = false
		}
		s.mu.Unlock()

		// Close channels
		close(s.audioBuffer)
		close(s.resultsCh)
	})

	return closeErr
}
