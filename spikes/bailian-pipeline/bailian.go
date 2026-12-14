package bailianspike

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

type BailianASR struct {
	APIKey   string
	Model    string
	Endpoint string
}

func NewBailianASRFromEnv() *BailianASR {
	model := os.Getenv("BAILIAN_ASR_MODEL")
	if model == "" {
		model = "paraformer-realtime-v2"
	}
	return &BailianASR{
		APIKey:   os.Getenv("DASHSCOPE_API_KEY"),
		Model:    model,
		Endpoint: "wss://dashscope.aliyuncs.com/api-ws/v1/inference",
	}
}

func newTaskID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

type dashscopeEvent struct {
	Header struct {
		Event     string `json:"event"`
		TaskID    string `json:"task_id"`
		Error     string `json:"error_message"`
		ErrorCode string `json:"error_code"`
	} `json:"header"`
	Payload struct {
		Output struct {
			Sentence struct {
				BeginTime   int64  `json:"begin_time"`
				EndTime     int64  `json:"end_time"`
				Text        string `json:"text"`
				SentenceEnd bool   `json:"sentence_end"`
				Heartbeat   bool   `json:"heartbeat"`
			} `json:"sentence"`
		} `json:"output"`
	} `json:"payload"`
}

func (b *BailianASR) Stream(ctx context.Context, audio io.Reader, out chan<- TranscriptSegment) error {
	if b.APIKey == "" {
		return fmt.Errorf("MISSING_DASHSCOPE_API_KEY")
	}
	headers := http.Header{}
	headers.Set("Authorization", "bearer "+b.APIKey)
	conn, _, err := websocket.Dial(ctx, b.Endpoint, &websocket.DialOptions{HTTPHeader: headers})
	if err != nil {
		return fmt.Errorf("dial dashscope: %w", err)
	}
	defer conn.Close(websocket.StatusNormalClosure, "done")

	taskID := newTaskID()
	runTask := map[string]any{
		"header": map[string]any{"action": "run-task", "task_id": taskID, "streaming": "duplex"},
		"payload": map[string]any{
			"task_group": "audio",
			"task":       "asr",
			"function":   "recognition",
			"model":      b.Model,
			"parameters": map[string]any{"format": "pcm", "sample_rate": 16000},
			"input":      map[string]any{},
		},
	}
	if err := writeJSON(ctx, conn, runTask); err != nil {
		return err
	}

	// Wait for task-started before sending audio frames.
	for {
		_, raw, err := conn.Read(ctx)
		if err != nil {
			return fmt.Errorf("wait task-started: %w", err)
		}
		var ev dashscopeEvent
		if json.Unmarshal(raw, &ev) != nil {
			continue
		}
		switch ev.Header.Event {
		case "task-started":
			goto started
		case "task-failed":
			return fmt.Errorf("dashscope task-failed: %s (%s)", ev.Header.Error, ev.Header.ErrorCode)
		}
	}

started:

	br := bufio.NewReader(audio)
	if header, _ := br.Peek(12); len(header) == 12 && string(header[:4]) == "RIFF" && string(header[8:12]) == "WAVE" {
		_, _ = br.Discard(44)
	}

	var wg sync.WaitGroup
	wg.Add(1)
	readErr := make(chan error, 1)
	go func() {
		defer wg.Done()
		for {
			_, raw, err := conn.Read(ctx)
			if err != nil {
				readErr <- err
				return
			}
			var ev dashscopeEvent
			if json.Unmarshal(raw, &ev) != nil {
				continue
			}
			switch ev.Header.Event {
			case "result-generated":
				s := ev.Payload.Output.Sentence
				if s.SentenceEnd && !s.Heartbeat && s.Text != "" {
					select {
					case out <- TranscriptSegment{Speaker: "speaker", StartMs: s.BeginTime, EndMs: s.EndTime, Text: s.Text}:
					case <-ctx.Done():
						readErr <- ctx.Err()
						return
					}
				}
			case "task-finished":
				readErr <- nil
				return
			case "task-failed":
				readErr <- fmt.Errorf("dashscope task-failed: %s", ev.Header.Error)
				return
			}
		}
	}()

	buf := make([]byte, 3200) // 100 ms of 16 kHz 16-bit mono PCM
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		n, readErr := br.Read(buf)
		if n > 0 {
			if err := conn.Write(ctx, websocket.MessageBinary, buf[:n]); err != nil {
				if ctx.Err() != nil {
					return ctx.Err()
				}
				return fmt.Errorf("write audio: %w", err)
			}
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(100 * time.Millisecond):
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return readErr
		}
	}
	finishTask := map[string]any{
		"header":  map[string]any{"action": "finish-task", "task_id": taskID, "streaming": "duplex"},
		"payload": map[string]any{"input": map[string]any{}},
	}
	if err := writeJSON(ctx, conn, finishTask); err != nil {
		return err
	}
	err = <-readErr
	wg.Wait()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	return err
}

func writeJSON(ctx context.Context, conn *websocket.Conn, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return conn.Write(ctx, websocket.MessageText, data)
}

type QwenSummarizer struct {
	APIKey   string
	Model    string
	Endpoint string
}

func NewQwenSummarizerFromEnv() *QwenSummarizer {
	model := os.Getenv("BAILIAN_LLM_MODEL")
	if model == "" {
		model = "qwen-plus"
	}
	return &QwenSummarizer{
		APIKey:   os.Getenv("DASHSCOPE_API_KEY"),
		Model:    model,
		Endpoint: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
	}
}

func (q *QwenSummarizer) Summarize(ctx context.Context, segments []TranscriptSegment) (Summary, error) {
	if q.APIKey == "" {
		return Summary{}, fmt.Errorf("MISSING_DASHSCOPE_API_KEY")
	}
	var transcript strings.Builder
	for _, s := range segments {
		fmt.Fprintf(&transcript, "[%d-%dms] %s: %s\n", s.StartMs, s.EndMs, s.Speaker, s.Text)
	}
	prompt := "请根据以下会议转写内容输出 JSON，字段为 overview(字符串，会议概览)、decisions(字符串数组，已确认决策)、action_items(字符串数组，待办事项)。不要输出 JSON 以外的内容。\n\n" + transcript.String()
	reqBody := map[string]any{
		"model":           q.Model,
		"messages":        []map[string]string{{"role": "user", "content": prompt}},
		"response_format": map[string]string{"type": "json_object"},
	}
	body, _ := json.Marshal(reqBody)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, q.Endpoint, bytes.NewReader(body))
	if err != nil {
		return Summary{}, err
	}
	req.Header.Set("Authorization", "Bearer "+q.APIKey)
	req.Header.Set("Content-Type", "application/json")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return Summary{}, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		return Summary{}, fmt.Errorf("qwen HTTP %d: %s", resp.StatusCode, string(raw))
	}
	var completion struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(raw, &completion); err != nil || len(completion.Choices) == 0 {
		return Summary{}, fmt.Errorf("invalid qwen response: %s", string(raw))
	}
	var summary Summary
	if err := json.Unmarshal([]byte(completion.Choices[0].Message.Content), &summary); err != nil {
		return Summary{}, fmt.Errorf("parse summary JSON: %w", err)
	}
	return summary, nil
}
