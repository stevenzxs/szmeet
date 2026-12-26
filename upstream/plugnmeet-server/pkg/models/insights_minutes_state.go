package models

import (
	"context"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode"

	"github.com/google/uuid"
)

type MinutesRequest struct {
	Action          string `json:"action"`
	IntervalSeconds *int   `json:"interval_seconds"`
	Seq             int64  `json:"seq"`
}

func (r MinutesRequest) Valid() bool {
	switch r.Action {
	case "start", "stop", "start_summary", "stop_summary":
		return true
	default:
		return false
	}
}

type MinutesStatus struct {
	Status               bool `json:"status"`
	Running              bool `json:"running"`
	TranscriptionEnabled bool `json:"transcription_enabled"`
	SummarizationEnabled bool `json:"summarization_enabled"`
}

type MinutesSession struct {
	MinutesStatus
	Seq     int64 `json:"seq"`
	Ignored bool  `json:"ignored,omitempty"`
}

type MinutesCard struct {
	ID        string    `json:"id"`
	Seq       int64     `json:"seq"`
	Text      string    `json:"text"`
	StartTime time.Time `json:"start_time"`
	EndTime   time.Time `json:"end_time"`
}

type MinutesCards struct {
	MinutesStatus
	Cards []MinutesCard `json:"cards"`
}

type minutesSummarizer func(context.Context, string) (string, error)

type minutesRoom struct {
	// Controls and metadata operations hold control. ASR and provider calls never do.
	control     sync.Mutex
	roomTableID atomic.Uint64
	lastSeq     int64
	lastApplied MinutesRequest

	mu          sync.Mutex
	generation  uint64
	ctx         context.Context
	cancel      context.CancelFunc
	ticker      *time.Ticker
	interval    time.Duration
	summarize   minutesSummarizer
	inFlight    bool
	startedAt   time.Time
	windowStart time.Time
	windowFloor time.Time
	window      []string
	windowSize  int
	cards       []MinutesCard
}

func minutesInterval(seconds int) time.Duration {
	if seconds <= 0 {
		seconds = 300
	}
	return time.Duration(min(3600, max(10, seconds))) * time.Second
}

// command runs under control. Failed commands reserve their sequence but can be retried.
func (r *minutesRoom) command(req MinutesRequest, apply func(string) error) (bool, error) {
	if req.Seq > 0 && req.Seq < r.lastSeq {
		return true, nil
	}
	if req.Seq > r.lastSeq {
		r.lastSeq = req.Seq
		r.lastApplied = MinutesRequest{}
	}
	last := r.lastApplied
	sameInterval := req.IntervalSeconds == nil && last.IntervalSeconds == nil ||
		req.IntervalSeconds != nil && last.IntervalSeconds != nil && *req.IntervalSeconds == *last.IntervalSeconds
	if req.Seq > 0 && req.Seq == last.Seq && req.Action == last.Action && sameInterval {
		return false, nil
	}
	if err := apply(req.Action); err != nil {
		return false, err
	}
	if req.Seq > 0 {
		r.lastApplied = req
	}
	return false, nil
}

func (r *minutesRoom) summaryRunning() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.ctx != nil && r.ctx.Err() == nil
}

func (r *minutesRoom) startSummary(parent context.Context, interval time.Duration, summarize minutesSummarizer) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.cancel != nil {
		if interval > 0 && interval != r.interval {
			r.interval = interval
			r.ticker.Reset(interval)
		}
		return
	}
	if interval == 0 {
		interval = minutesInterval(0)
	}
	r.generation++
	r.ctx, r.cancel = context.WithCancel(parent)
	r.summarize = summarize
	r.startedAt = time.Now().UTC()
	r.interval = interval
	r.ticker = time.NewTicker(interval)
	go r.runTicker(r.ctx, r.ticker, r.generation)
}

func (r *minutesRoom) stopSummary() {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.cancel == nil {
		return
	}
	r.cancel()
	r.ticker.Stop()
	r.ctx, r.cancel, r.ticker, r.summarize = nil, nil, nil, nil
	r.window, r.windowSize = nil, 0
}

func (r *minutesRoom) runTicker(ctx context.Context, ticker *time.Ticker, generation uint64) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			r.summarizeWindow(generation, time.Now().UTC())
		}
	}
}

func (r *minutesRoom) addFinal(at time.Time, text string) {
	text = strings.TrimSpace(text)
	if strings.IndexFunc(text, func(c rune) bool { return unicode.IsLetter(c) || unicode.IsNumber(c) }) < 0 {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	// Cap pending transcript size when the provider is slow, or the interval is long.
	if r.cancel == nil || at.Before(r.startedAt) || at.Before(r.windowFloor) || r.windowSize+len(text) > 64*1024 {
		return
	}
	if len(r.window) == 0 {
		r.windowStart = at.UTC()
	}
	r.window = append(r.window, text)
	r.windowSize += len(text) + 1
}

func (r *minutesRoom) summarizeWindow(generation uint64, end time.Time) {
	r.mu.Lock()
	if r.cancel == nil || generation != r.generation || r.inFlight || len(r.window) == 0 || end.Before(r.windowStart) {
		r.mu.Unlock()
		return
	}
	r.inFlight = true
	ctx, cancel := context.WithTimeout(r.ctx, 45*time.Second)
	summarize, start, text := r.summarize, r.windowStart, strings.Join(r.window, "\n")
	r.window, r.windowSize = nil, 0
	r.windowFloor = end
	r.mu.Unlock()

	summary, err := summarize(ctx, text)
	if err == nil && ctx.Err() == nil {
		r.appendSummary(generation, summary, start, end)
	}
	cancel()
	r.mu.Lock()
	r.inFlight = false
	r.mu.Unlock()
}

func (r *minutesRoom) appendSummary(generation uint64, text string, start, end time.Time) {
	text = strings.TrimSpace(text)
	if strings.IndexFunc(text, func(c rune) bool { return unicode.Is(unicode.Han, c) }) < 0 {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.ctx == nil || r.ctx.Err() != nil || generation != r.generation {
		return
	}
	r.cards = append(r.cards, MinutesCard{uuid.NewString(), int64(len(r.cards)) + 1, text, start.UTC(), end.UTC()})
}

func (r *minutesRoom) cardsSince(seq int64) []MinutesCard {
	r.mu.Lock()
	defer r.mu.Unlock()
	start := min(int64(len(r.cards)), max(0, seq))
	return append([]MinutesCard{}, r.cards[start:]...)
}
