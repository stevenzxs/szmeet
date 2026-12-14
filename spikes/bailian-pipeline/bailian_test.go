package bailianspike

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func startFakeDashScope(t *testing.T, onConn func(ctx context.Context, conn *websocket.Conn)) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			t.Errorf("accept websocket: %v", err)
			return
		}
		defer conn.Close(websocket.StatusNormalClosure, "done")
		onConn(r.Context(), conn)
	}))
	t.Cleanup(srv.Close)
	return srv
}

func wsURL(srv *httptest.Server) string {
	return "ws" + strings.TrimPrefix(srv.URL, "http")
}

func sendEvent(ctx context.Context, conn *websocket.Conn, v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return conn.Write(ctx, websocket.MessageText, b)
}

func readRunTask(ctx context.Context, conn *websocket.Conn) error {
	_, _, err := conn.Read(ctx)
	return err
}

func TestBailianASREmitsOnlyFinalSentencesAndPacesRealtime(t *testing.T) {
	var audioBytes atomic.Int64
	srv := startFakeDashScope(t, func(ctx context.Context, conn *websocket.Conn) {
		if err := readRunTask(ctx, conn); err != nil {
			return
		}
		_ = sendEvent(ctx, conn, map[string]any{"header": map[string]any{"event": "task-started"}})
		_ = sendEvent(ctx, conn, map[string]any{
			"header":  map[string]any{"event": "result-generated"},
			"payload": map[string]any{"output": map[string]any{"sentence": map[string]any{"text": "我们", "sentence_end": false, "begin_time": 0}}},
		})
		_ = sendEvent(ctx, conn, map[string]any{
			"header":  map[string]any{"event": "result-generated"},
			"payload": map[string]any{"output": map[string]any{"sentence": map[string]any{"text": "我们确认", "sentence_end": false, "begin_time": 0}}},
		})
		_ = sendEvent(ctx, conn, map[string]any{
			"header":  map[string]any{"event": "result-generated"},
			"payload": map[string]any{"output": map[string]any{"sentence": map[string]any{"text": "我们确认按既定方案推进", "sentence_end": true, "begin_time": 0, "end_time": 1500}}},
		})
		_ = sendEvent(ctx, conn, map[string]any{
			"header":  map[string]any{"event": "result-generated"},
			"payload": map[string]any{"output": map[string]any{"sentence": map[string]any{"text": "心跳", "sentence_end": true, "heartbeat": true}}},
		})
		for {
			typ, data, err := conn.Read(ctx)
			if err != nil {
				return
			}
			if typ == websocket.MessageBinary {
				audioBytes.Add(int64(len(data)))
				continue
			}
			var msg map[string]any
			_ = json.Unmarshal(data, &msg)
			if msg["header"].(map[string]any)["action"] == "finish-task" {
				_ = sendEvent(ctx, conn, map[string]any{"header": map[string]any{"event": "task-finished"}})
				return
			}
		}
	})

	asr := &BailianASR{APIKey: "test-key", Model: "paraformer-realtime-v2", Endpoint: wsURL(srv)}
	out := make(chan TranscriptSegment, 16)
	// 4 chunks of 3200 bytes = 400 ms of 16 kHz 16-bit mono audio.
	audio := bytes.NewReader(make([]byte, 4*3200))
	start := time.Now()
	if err := asr.Stream(context.Background(), audio, out); err != nil {
		t.Fatalf("Stream failed: %v", err)
	}
	elapsed := time.Since(start)
	close(out)

	var segments []TranscriptSegment
	for s := range out {
		segments = append(segments, s)
	}
	if len(segments) != 1 || segments[0].Text != "我们确认按既定方案推进" {
		t.Fatalf("expected only final non-heartbeat sentence, got %+v", segments)
	}
	if audioBytes.Load() != 4*3200 {
		t.Fatalf("expected all audio bytes sent, got %d", audioBytes.Load())
	}
	if elapsed < 300*time.Millisecond {
		t.Fatalf("expected realtime pacing (~400ms for 4 chunks), finished in %v", elapsed)
	}
}

func TestBailianASRStartupTaskFailedReturnsError(t *testing.T) {
	srv := startFakeDashScope(t, func(ctx context.Context, conn *websocket.Conn) {
		if err := readRunTask(ctx, conn); err != nil {
			return
		}
		_ = sendEvent(ctx, conn, map[string]any{
			"header": map[string]any{"event": "task-failed", "error_code": "InvalidParameter", "error_message": "Invalid model"},
		})
	})
	asr := &BailianASR{APIKey: "test-key", Model: "bad-model", Endpoint: wsURL(srv)}
	err := asr.Stream(context.Background(), bytes.NewReader(nil), make(chan TranscriptSegment, 1))
	if err == nil || !strings.Contains(err.Error(), "task-failed") || !strings.Contains(err.Error(), "Invalid model") {
		t.Fatalf("expected task-failed error, got %v", err)
	}
}

func TestBailianASRPacingRespectsContextCancellation(t *testing.T) {
	srv := startFakeDashScope(t, func(ctx context.Context, conn *websocket.Conn) {
		if err := readRunTask(ctx, conn); err != nil {
			return
		}
		_ = sendEvent(ctx, conn, map[string]any{"header": map[string]any{"event": "task-started"}})
		<-ctx.Done()
	})
	asr := &BailianASR{APIKey: "test-key", Model: "paraformer-realtime-v2", Endpoint: wsURL(srv)}
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Millisecond)
	defer cancel()
	err := asr.Stream(ctx, bytes.NewReader(make([]byte, 64*3200)), make(chan TranscriptSegment, 1))
	if !errors.Is(err, context.DeadlineExceeded) && !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context cancellation error, got %v", err)
	}
}
