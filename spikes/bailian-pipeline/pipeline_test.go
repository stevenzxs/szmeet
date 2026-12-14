package bailianspike

import (
	"bytes"
	"context"
	"io"
	"os"
	"os/exec"
	"strings"
	"testing"
)

type fakeASR struct{}

func (fakeASR) Stream(ctx context.Context, audio io.Reader, out chan<- TranscriptSegment) error {
	out <- TranscriptSegment{Speaker: "林晓", StartMs: 0, EndMs: 2000, Text: "我们确认按既定方案推进。"}
	out <- TranscriptSegment{Speaker: "陈宇", StartMs: 2000, EndMs: 4500, Text: "后续需要排查网络遗漏问题。"}
	return nil
}

type fakeLLM struct {
	got []TranscriptSegment
}

func (f *fakeLLM) Summarize(ctx context.Context, segments []TranscriptSegment) (Summary, error) {
	f.got = append([]TranscriptSegment(nil), segments...)
	return Summary{
		Overview:    "产品周会摘要",
		Decisions:   []string{"按既定方案推进"},
		ActionItems: []string{"排查网络遗漏"},
	}, nil
}

func TestRunPipelineWithoutRecording(t *testing.T) {
	llm := &fakeLLM{}
	summary, err := RunPipeline(context.Background(), fakeASR{}, llm, strings.NewReader("raw-pcm-audio"))
	if err != nil {
		t.Fatalf("RunPipeline failed: %v", err)
	}
	if len(llm.got) != 2 || llm.got[0].Speaker != "林晓" {
		t.Fatalf("unexpected segments passed to LLM: %+v", llm.got)
	}
	if summary.Overview != "产品周会摘要" || len(summary.ActionItems) != 1 {
		t.Fatalf("unexpected summary: %+v", summary)
	}
}

func TestCLIMissingAPIKeyExitsWithCode2(t *testing.T) {
	var env []string
	for _, kv := range os.Environ() {
		if !strings.HasPrefix(kv, "DASHSCOPE_API_KEY=") {
			env = append(env, kv)
		}
	}
	build := exec.Command("go", "build", "-o", "spike-test-bin", "./cmd/spike")
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatalf("build spike binary: %v (%s)", err, out)
	}
	defer os.Remove("spike-test-bin")
	cmd := exec.Command("./spike-test-bin", "--audio", "testdata/sample.wav")
	cmd.Env = append(env, "DASHSCOPE_API_KEY=")
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	err := cmd.Run()
	exitErr, ok := err.(*exec.ExitError)
	if !ok || exitErr.ExitCode() != 2 {
		t.Fatalf("expected exit code 2, got %v (stderr=%s)", err, stderr.String())
	}
	if !strings.Contains(stderr.String(), "MISSING_DASHSCOPE_API_KEY") {
		t.Fatalf("expected MISSING_DASHSCOPE_API_KEY in stderr, got %s", stderr.String())
	}
}
