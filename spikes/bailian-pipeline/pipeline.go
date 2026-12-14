package bailianspike

import (
	"context"
	"fmt"
	"io"
)

type TranscriptSegment struct {
	Speaker string `json:"speaker"`
	StartMs int64  `json:"start_ms"`
	EndMs   int64  `json:"end_ms"`
	Text    string `json:"text"`
}

type ASRClient interface {
	Stream(ctx context.Context, audio io.Reader, out chan<- TranscriptSegment) error
}

type Summary struct {
	Overview    string   `json:"overview"`
	Decisions   []string `json:"decisions"`
	ActionItems []string `json:"action_items"`
}

type Summarizer interface {
	Summarize(ctx context.Context, segments []TranscriptSegment) (Summary, error)
}

// RunPipeline converts a live audio stream into transcript segments and a structured
// summary. It takes only an audio reader and never depends on recording artifacts.
func RunPipeline(ctx context.Context, asr ASRClient, llm Summarizer, audio io.Reader) (Summary, error) {
	out := make(chan TranscriptSegment, 32)
	errCh := make(chan error, 1)
	go func() {
		errCh <- asr.Stream(ctx, audio, out)
		close(out)
	}()

	var segments []TranscriptSegment
	for seg := range out {
		if seg.Text != "" {
			segments = append(segments, seg)
		}
	}
	if err := <-errCh; err != nil {
		return Summary{}, fmt.Errorf("asr stream: %w", err)
	}
	if len(segments) == 0 {
		return Summary{}, fmt.Errorf("asr stream produced no transcript segments")
	}
	summary, err := llm.Summarize(ctx, segments)
	if err != nil {
		return Summary{}, fmt.Errorf("summarize: %w", err)
	}
	return summary, nil
}
