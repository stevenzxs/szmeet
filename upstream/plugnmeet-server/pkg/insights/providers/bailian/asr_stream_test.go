package bailian

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/sirupsen/logrus"
)

func bailianTestLog() *logrus.Entry {
	l := logrus.New()
	l.SetLevel(logrus.PanicLevel)
	return logrus.NewEntry(l)
}

type bailianTestServer struct {
	t        *testing.T
	srv      *httptest.Server
	messages chan map[string]any

	mu       sync.Mutex
	writeMu  sync.Mutex
	conn     *websocket.Conn
	onClient func(_ *websocket.Conn, msg map[string]any)
}

func newBailianTestServer(t *testing.T) *bailianTestServer {
	t.Helper()

	s := &bailianTestServer{
		t:        t,
		messages: make(chan map[string]any, 128),
	}

	upgrader := websocket.Upgrader{}
	s.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()

		s.mu.Lock()
		s.conn = conn
		onClient := s.onClient
		s.mu.Unlock()

		// The first server event is session.created, before any client audio or update.
		s.send(`{"type":"session.created","event_id":"event_created","session":{"id":"sess_test","model":"qwen3-asr-flash-realtime"}}`)

		for {
			_, data, err := conn.ReadMessage()
			if err != nil {
				return
			}
			msg := map[string]any{}
			if err := json.Unmarshal(data, &msg); err != nil {
				continue
			}
			s.messages <- msg
			if onClient != nil {
				onClient(conn, msg)
			}
		}
	}))

	t.Cleanup(s.srv.Close)
	return s
}

func (s *bailianTestServer) setOnClient(fn func(_ *websocket.Conn, msg map[string]any)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.onClient = fn
}

func (s *bailianTestServer) send(payload string) {
	s.mu.Lock()
	conn := s.conn
	s.mu.Unlock()
	if conn == nil {
		s.t.Error("no client connected")
		return
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	if err := conn.WriteMessage(websocket.TextMessage, []byte(payload)); err != nil {
		s.t.Logf("test server write failed: %v", err)
	}
}

func (s *bailianTestServer) nextMessage(within time.Duration) (map[string]any, bool) {
	s.t.Helper()

	select {
	case msg := <-s.messages:
		return msg, true
	case <-time.After(within):
		return nil, false
	}
}

func newTestBailianStream(t *testing.T, serverURL string, opts insights.TranscriptionOptions) insights.TranscriptionStream {
	t.Helper()

	options, err := json.Marshal(opts)
	if err != nil {
		t.Fatalf("marshal options: %v", err)
	}

	wsURL := strings.Replace(serverURL, "http://", "ws://", 1)
	stream, err := newRealtimeStreamWithURL(
		context.Background(),
		wsURL,
		"ws-test",
		"api-key",
		"room-1",
		"user-1",
		options,
		bailianTestLog(),
	)
	if err != nil {
		t.Fatalf("newRealtimeStreamWithURL: %v", err)
	}
	t.Cleanup(func() { _ = stream.Close() })
	return stream
}

func waitBailianEvent(t *testing.T, stream insights.TranscriptionStream, want insights.EventType, within time.Duration) *insights.TranscriptionEvent {
	t.Helper()

	deadline := time.After(within)
	for {
		select {
		case event, ok := <-stream.Results():
			if !ok {
				t.Fatalf("results closed while waiting for %s", want)
			}
			if event.Type == want {
				return event
			}
		case <-deadline:
			t.Fatalf("timed out waiting for event %s", want)
		}
	}
}

func countBailianEvents(stream insights.TranscriptionStream, want insights.EventType, within time.Duration) int {
	deadline := time.After(within)
	count := 0
	for {
		select {
		case event, ok := <-stream.Results():
			if !ok {
				return count
			}
			if event.Type == want {
				count++
			}
		case <-deadline:
			return count
		}
	}
}

func closeBailianWithin(t *testing.T, stream insights.TranscriptionStream, within time.Duration) {
	t.Helper()

	done := make(chan struct{})
	go func() {
		_ = stream.Close()
		close(done)
	}()

	select {
	case <-done:
	case <-time.After(within):
		t.Fatal("stream Close did not return in time")
	}
}

func TestBailianSessionUpdatedMarksReadyOnce(t *testing.T) {
	srv := newBailianTestServer(t)
	srv.setOnClient(func(_ *websocket.Conn, msg map[string]any) {
		if msg["type"] != "session.update" {
			return
		}
		session, ok := msg["session"].(map[string]any)
		if !ok {
			t.Errorf("session.update missing session object: %#v", msg)
			return
		}
		transcription, ok := session["input_audio_transcription"].(map[string]any)
		if !ok || transcription["language"] != "zh" {
			t.Errorf("session.update missing zh language: %#v", session)
		}
		srv.send(`{"type":"session.updated","event_id":"event_updated","session":{"id":"sess_test","model":"qwen3-asr-flash-realtime"}}`)
	})

	stream := newTestBailianStream(t, srv.srv.URL, insights.TranscriptionOptions{SpokenLang: "zh", UserName: "测试用户"})

	update, ok := srv.nextMessage(2 * time.Second)
	if !ok || update["type"] != "session.update" {
		t.Fatalf("expected session.update first, got %v", update)
	}

	waitBailianEvent(t, stream, insights.EventTypeSessionStarted, 2*time.Second)

	// speech_started is not a second readiness signal.
	srv.send(`{"type":"input_audio_buffer.speech_started","event_id":"event_speech"}`)
	srv.send(`{"type":"conversation.item.input_audio_transcription.text","event_id":"event_partial","text":"你好","stash":"世界"}`)
	waitBailianEvent(t, stream, insights.EventTypePartialResult, 2*time.Second)

	if got := countBailianEvents(stream, insights.EventTypeSessionStarted, 100*time.Millisecond); got != 0 {
		t.Fatalf("speech_started must not emit a second ready event, got %d", got)
	}
}

func TestBailianRealtimeTranscriptionResultsIncludeMetadata(t *testing.T) {
	srv := newBailianTestServer(t)
	srv.setOnClient(func(_ *websocket.Conn, msg map[string]any) {
		if msg["type"] == "session.update" {
			srv.send(`{"type":"session.updated","event_id":"event_updated","session":{"id":"sess_test"}}`)
		}
	})

	stream := newTestBailianStream(t, srv.srv.URL, insights.TranscriptionOptions{
		SpokenLang:                  "zh",
		UserName:                    "测试用户",
		AllowedTranscriptionStorage: true,
	})
	waitBailianEvent(t, stream, insights.EventTypeSessionStarted, 2*time.Second)

	srv.send(`{"type":"conversation.item.input_audio_transcription.text","event_id":"event_partial","text":"你好","stash":"世界"}`)
	partial := waitBailianEvent(t, stream, insights.EventTypePartialResult, 2*time.Second)
	if partial.Result == nil {
		t.Fatal("partial result is nil")
	}
	if partial.Result.Text != "你好世界" {
		t.Fatalf("partial text+stash mismatch: %q", partial.Result.Text)
	}
	if !partial.Result.IsPartial {
		t.Fatal("partial result must be marked partial")
	}
	if partial.Result.Lang != "zh-CN" {
		t.Fatalf("partial lang mismatch: %q", partial.Result.Lang)
	}
	if partial.Result.FromUserId != "user-1" || partial.Result.FromUserName != "测试用户" {
		t.Fatalf("partial speaker mismatch: %#v", partial.Result)
	}
	if !partial.Result.AllowedTranscriptionStorage {
		t.Fatal("partial result must preserve transcription storage permission")
	}
	if partial.Result.Translations == nil {
		t.Fatal("partial result translations map must be initialized")
	}

	srv.send(`{"type":"conversation.item.input_audio_transcription.completed","event_id":"event_final","transcript":"大家好"}`)
	final := waitBailianEvent(t, stream, insights.EventTypeFinalResult, 2*time.Second)
	if final.Result == nil {
		t.Fatal("final result is nil")
	}
	if final.Result.Text != "大家好" {
		t.Fatalf("final transcript mismatch: %q", final.Result.Text)
	}
	if final.Result.IsPartial {
		t.Fatal("final result must not be partial")
	}
	if final.Result.Lang != "zh-CN" {
		t.Fatalf("final lang mismatch: %q", final.Result.Lang)
	}
	if final.Result.FromUserId != "user-1" || final.Result.FromUserName != "测试用户" {
		t.Fatalf("final speaker mismatch: %#v", final.Result)
	}
}

func TestBailianCloseAndErrorPaths(t *testing.T) {
	t.Run("idle close returns", func(t *testing.T) {
		srv := newBailianTestServer(t)
		stream := newTestBailianStream(t, srv.srv.URL, insights.TranscriptionOptions{SpokenLang: "zh", UserName: "测试用户"})
		closeBailianWithin(t, stream, 3*time.Second)
	})

	t.Run("error before ready is visible and not ready", func(t *testing.T) {
		srv := newBailianTestServer(t)
		srv.setOnClient(func(_ *websocket.Conn, msg map[string]any) {
			if msg["type"] == "session.update" {
				srv.send(`{"type":"error","event_id":"event_error","error":{"type":"invalid_request_error","code":"400","message":"bad model","param":"model"}}`)
			}
		})
		stream := newTestBailianStream(t, srv.srv.URL, insights.TranscriptionOptions{SpokenLang: "zh", UserName: "测试用户"})
		event := waitBailianEvent(t, stream, insights.EventTypeError, 2*time.Second)
		if event.Error == "" {
			t.Fatal("error event must include a message")
		}
		closeBailianWithin(t, stream, 3*time.Second)
	})

	t.Run("transcription failed is visible", func(t *testing.T) {
		srv := newBailianTestServer(t)
		srv.setOnClient(func(_ *websocket.Conn, msg map[string]any) {
			if msg["type"] == "session.update" {
				srv.send(`{"type":"session.updated","event_id":"event_updated","session":{"id":"sess_test"}}`)
			}
		})
		stream := newTestBailianStream(t, srv.srv.URL, insights.TranscriptionOptions{SpokenLang: "zh", UserName: "测试用户"})
		waitBailianEvent(t, stream, insights.EventTypeSessionStarted, 2*time.Second)
		srv.send(`{"type":"conversation.item.input_audio_transcription.failed","event_id":"event_failed","error":{"type":"transcription_failed","code":"500","message":"recognition failed","param":"audio"}}`)
		event := waitBailianEvent(t, stream, insights.EventTypeError, 2*time.Second)
		if event.Error == "" {
			t.Fatal("failed transcription must include a message")
		}
		closeBailianWithin(t, stream, 3*time.Second)
	})
}
