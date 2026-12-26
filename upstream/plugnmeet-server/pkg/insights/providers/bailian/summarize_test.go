package bailian

import (
	"context"
	"errors"
	"path/filepath"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
)

func TestBatchWAVIsRejectedWithoutReadingOrCallingLLM(t *testing.T) {
	_, _, err := new(BailianProvider).StartBatchSummarizeAudioFile(context.Background(), filepath.Join(t.TempDir(), "mixed_audio.WAV"), "", "")
	if !errors.Is(err, insights.ErrUnsupportedSummaryAudio) {
		t.Fatalf("expected terminal unsupported-audio error, got %v", err)
	}
}
