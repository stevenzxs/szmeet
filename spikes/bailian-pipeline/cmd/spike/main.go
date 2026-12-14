package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"time"

	bailianspike "bailian-spike"
)

func main() {
	audioPath := flag.String("audio", "", "Path to a PCM16 16kHz mono .wav/.pcm file")
	flag.Parse()

	if os.Getenv("DASHSCOPE_API_KEY") == "" {
		fmt.Fprintln(os.Stderr, "MISSING_DASHSCOPE_API_KEY: set DASHSCOPE_API_KEY to run the Bailian smoke test")
		os.Exit(2)
	}
	if *audioPath == "" {
		fmt.Fprintln(os.Stderr, "usage: spike --audio <wav-path>")
		os.Exit(1)
	}
	f, err := os.Open(*audioPath)
	if err != nil {
		fmt.Fprintf(os.Stderr, "open audio: %v\n", err)
		os.Exit(1)
	}
	defer f.Close()

	start := time.Now()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()

	summary, err := bailianspike.RunPipeline(ctx, bailianspike.NewBailianASRFromEnv(), bailianspike.NewQwenSummarizerFromEnv(), f)
	if err != nil {
		fmt.Fprintf(os.Stderr, "pipeline failed: %v\n", err)
		os.Exit(1)
	}
	out, _ := json.MarshalIndent(map[string]any{
		"elapsed_ms": time.Since(start).Milliseconds(),
		"summary":    summary,
	}, "", "  ")
	fmt.Println(string(out))
}
