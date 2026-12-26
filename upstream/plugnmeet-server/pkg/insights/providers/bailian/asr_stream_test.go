package bailian

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/livekit/media-sdk"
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

	mu            sync.Mutex
	writeMu       sync.Mutex
	conn          *websocket.Conn
	onClient      func(_ *websocket.Conn, msg map[string]any)
	replyToFinish bool
}

func newBailianTestServer(t *testing.T) *bailianTestServer {
	t.Helper()

	s := &bailianTestServer{
		t:             t,
		messages:      make(chan map[string]any, 128),
		replyToFinish: true,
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

			s.mu.Lock()
			onClient := s.onClient
			replyToFinish := s.replyToFinish
			s.mu.Unlock()
			if onClient != nil {
				onClient(conn, msg)
			}
			if replyToFinish && msg["type"] == "session.finish" {
				// Default graceful-shutdown reply, mirroring the real provider.
				s.send(`{"type":"session.finished","event_id":"event_finished"}`)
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

// setReplyToFinish controls the default session.finished reply; tests that
// exercise the no-reply close path disable it.
func (s *bailianTestServer) setReplyToFinish(reply bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.replyToFinish = reply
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
	session, ok := update["session"].(map[string]any)
	if !ok {
		t.Fatalf("session.update missing session object: %#v", update)
	}
	vad, ok := session["turn_detection"].(map[string]any)
	if !ok || vad["type"] != "server_vad" || vad["threshold"] != 0.2 || vad["silence_duration_ms"] != float64(900) {
		t.Fatalf("expected server_vad with 900 ms silence and threshold 0.2, got %#v", vad)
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

	srv.send(`{"type":"conversation.item.input_audio_transcription.completed","event_id":"event_final","transcript":"大家好，今天开会。"}`)
	final := waitBailianEvent(t, stream, insights.EventTypeFinalResult, 2*time.Second)
	if final.Result == nil {
		t.Fatal("final result is nil")
	}
	if final.Result.Text != "大家好，今天开会。" {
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

func newRawTestBailianStream(t *testing.T, serverURL string, opts insights.TranscriptionOptions) *realtimeStream {
	t.Helper()

	stream := newTestBailianStream(t, serverURL, opts)
	raw, ok := stream.(*realtimeStream)
	if !ok {
		t.Fatalf("unexpected stream type %T", stream)
	}
	return raw
}

func collectAudioAppends(t *testing.T, srv *bailianTestServer, want int, within time.Duration) [][]int16 {
	t.Helper()

	var out [][]int16
	for len(out) < want {
		msg, ok := srv.nextMessage(within)
		if !ok {
			t.Fatalf("timed out waiting for audio appends: got %d, want %d", len(out), want)
		}
		if msg["type"] != "input_audio_buffer.append" {
			continue
		}
		enc, _ := msg["audio"].(string)
		raw, err := base64.StdEncoding.DecodeString(enc)
		if err != nil {
			t.Fatalf("decode append audio: %v", err)
		}
		if len(raw)%2 != 0 {
			t.Fatalf("append audio has odd byte length %d", len(raw))
		}
		samples := make([]int16, len(raw)/2)
		for i := range samples {
			samples[i] = int16(raw[2*i]) | int16(raw[2*i+1])<<8
		}
		out = append(out, samples)
	}
	return out
}

// waitReady wires the fake server to acknowledge session.update and waits for
// the local readiness event, returning a stream ready to receive audio.
func waitReady(t *testing.T, srv *bailianTestServer, opts insights.TranscriptionOptions) *realtimeStream {
	t.Helper()

	srv.setOnClient(func(_ *websocket.Conn, msg map[string]any) {
		if msg["type"] == "session.update" {
			srv.send(`{"type":"session.updated","event_id":"event_updated","session":{"id":"sess_test","model":"qwen3-asr-flash-realtime"}}`)
		}
	})
	stream := newRawTestBailianStream(t, srv.srv.URL, opts)
	waitBailianEvent(t, stream, insights.EventTypeSessionStarted, 2*time.Second)
	return stream
}

func TestBailianAudioSentInFixedRealtimeChunks(t *testing.T) {
	srv := newBailianTestServer(t)

	var appendTimesMu sync.Mutex
	var appendTimes []time.Time
	srv.setOnClient(func(_ *websocket.Conn, msg map[string]any) {
		if msg["type"] == "session.update" {
			srv.send(`{"type":"session.updated","event_id":"event_updated","session":{"id":"sess_test","model":"qwen3-asr-flash-realtime"}}`)
			return
		}
		if msg["type"] == "input_audio_buffer.append" {
			appendTimesMu.Lock()
			appendTimes = append(appendTimes, time.Now())
			appendTimesMu.Unlock()
		}
	})

	stream := newRawTestBailianStream(t, srv.srv.URL, insights.TranscriptionOptions{SpokenLang: "zh", UserName: "测试用户"})
	waitBailianEvent(t, stream, insights.EventTypeSessionStarted, 2*time.Second)

	// 0.35s of 16kHz audio arriving as 20ms upstream chunks (LiveKit pipeline cadence).
	const totalSamples = 5600 // 350ms
	written := 0
	for written < totalSamples {
		n := 320 // 20ms
		if remaining := totalSamples - written; remaining < n {
			n = remaining
		}
		if err := stream.WriteSample(make(media.PCM16Sample, n)); err != nil {
			t.Fatalf("WriteSample: %v", err)
		}
		written += n
	}

	// 5600 samples = three full 100ms chunks plus a 100ms tail.
	appends := collectAudioAppends(t, srv, 4, 3*time.Second)
	for i, samples := range appends {
		if i < 3 && len(samples) != 1600 {
			t.Fatalf("append %d has %d samples, want exactly 1600 (100ms of 16kHz audio)", i, len(samples))
		}
	}
	if len(appends[3]) != 800 {
		t.Fatalf("tail append has %d samples, want 800", len(appends[3]))
	}

	appendTimesMu.Lock()
	defer appendTimesMu.Unlock()
	if len(appendTimes) != 4 {
		t.Fatalf("recorded %d append times, want 4", len(appendTimes))
	}
	// Realtime pacing: 350ms of audio must not be flushed as a single burst.
	if elapsed := appendTimes[3].Sub(appendTimes[0]); elapsed < 250*time.Millisecond {
		t.Fatalf("audio sent too fast (%.0fms for 350ms of audio), want throttled ~realtime", float64(elapsed)/float64(time.Millisecond))
	}
}

func TestBailianSingleLargeWriteIsSplitIntoChunks(t *testing.T) {
	srv := newBailianTestServer(t)
	stream := waitReady(t, srv, insights.TranscriptionOptions{SpokenLang: "zh", UserName: "测试用户"})

	// Simulates task_transcription_run.flushPending: one huge WriteSample.
	const totalSamples = 8000 // 500ms
	if err := stream.WriteSample(make(media.PCM16Sample, totalSamples)); err != nil {
		t.Fatalf("WriteSample: %v", err)
	}

	appends := collectAudioAppends(t, srv, 5, 3*time.Second)
	sum := 0
	for i, samples := range appends {
		if len(samples) != 1600 {
			t.Fatalf("append %d has %d samples, want exactly 1600 (large flush must be split)", i, len(samples))
		}
		sum += len(samples)
	}
	if sum != totalSamples {
		t.Fatalf("sent %d samples, want %d", sum, totalSamples)
	}
}

func TestBailianAudioBufferBoundedDropsOldest(t *testing.T) {
	s := &realtimeStream{
		logger:      bailianTestLog(),
		maxBuffered: 1600,
	}

	s.appendAudio(make([]int16, 2400))
	if got := len(s.audioBuf); got != 1600 {
		t.Fatalf("buffer holds %d samples, want max 1600", got)
	}
	if got := s.droppedSamples.Load(); got != 800 {
		t.Fatalf("dropped %d samples, want 800 (oldest dropped)", got)
	}

	s.appendAudio(make([]int16, 400))
	if got := len(s.audioBuf); got != 1600 {
		t.Fatalf("buffer holds %d samples after second write, want 1600", got)
	}
	if got := s.droppedSamples.Load(); got != 1200 {
		t.Fatalf("dropped %d samples after second write, want 1200", got)
	}
}

func TestBailianCloseFlushesSendsFinishAndWaitsForFinished(t *testing.T) {
	srv := newBailianTestServer(t)
	srv.setReplyToFinish(false)

	var seenMu sync.Mutex
	var seen []string
	srv.setOnClient(func(_ *websocket.Conn, msg map[string]any) {
		seenMu.Lock()
		seen = append(seen, msg["type"].(string))
		seenMu.Unlock()

		switch msg["type"] {
		case "session.update":
			srv.send(`{"type":"session.updated","event_id":"event_updated","session":{"id":"sess_test","model":"qwen3-asr-flash-realtime"}}`)
		case "session.finish":
			// The server commits the in-progress item, then finishes the session.
			time.Sleep(300 * time.Millisecond)
			srv.send(`{"type":"session.finished","event_id":"event_finished"}`)
		}
	})

	stream := newRawTestBailianStream(t, srv.srv.URL, insights.TranscriptionOptions{SpokenLang: "zh", UserName: "测试用户"})
	waitBailianEvent(t, stream, insights.EventTypeSessionStarted, 2*time.Second)

	// Buffered audio at close time must be flushed before session.finish.
	if err := stream.WriteSample(make(media.PCM16Sample, 400)); err != nil {
		t.Fatalf("WriteSample: %v", err)
	}

	closeBailianWithin(t, stream, 4*time.Second)

	seenMu.Lock()
	defer seenMu.Unlock()
	if len(seen) == 0 || seen[len(seen)-1] != "session.finish" {
		t.Fatalf("last client message = %v, want session.finish", seen)
	}
	flushed := 0
	for _, typ := range seen {
		if typ == "input_audio_buffer.append" {
			flushed++
		}
	}
	if flushed == 0 {
		t.Fatalf("no audio flushed before session.finish: %v", seen)
	}

	// The session.finished acknowledgement must reach consumers before results close.
	stopped := 0
	for event := range stream.Results() {
		if event.Type == insights.EventTypeSessionStopped {
			stopped++
		}
	}
	if stopped == 0 {
		t.Fatal("session.finished must deliver EventTypeSessionStopped before results close")
	}
}

func TestBailianCloseReturnsWhenServerNeverFinishes(t *testing.T) {
	srv := newBailianTestServer(t)
	srv.setReplyToFinish(false)
	srv.setOnClient(func(_ *websocket.Conn, msg map[string]any) {
		if msg["type"] == "session.update" {
			srv.send(`{"type":"session.updated","event_id":"event_updated","session":{"id":"sess_test"}}`)
		}
		// session.finish is deliberately left unanswered.
	})

	stream := newRawTestBailianStream(t, srv.srv.URL, insights.TranscriptionOptions{SpokenLang: "zh", UserName: "测试用户"})
	waitBailianEvent(t, stream, insights.EventTypeSessionStarted, 2*time.Second)

	start := time.Now()
	closeBailianWithin(t, stream, 8*time.Second)
	if elapsed := time.Since(start); elapsed > 7*time.Second {
		t.Fatalf("Close blocked %.1fs waiting for session.finished", elapsed.Seconds())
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
