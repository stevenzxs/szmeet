package models

import (
	"context"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
)

type MinutesRequest struct {
	Action          string `json:"action"`
	IntervalSeconds *int   `json:"interval_seconds"`
	Seq             int64  `json:"seq"`
}

func (r MinutesRequest) Valid() bool {
	switch r.Action {
	case "start", "stop", "start_summary", "stop_summary", "start_transcription", "stop_transcription":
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
	inFlight    chan struct{}
	roomSID     string
	closing     bool
	archiveCard func(MinutesCard) error
	startedAt   time.Time
	windowStart time.Time
	windowFloor time.Time
	window      []insights.MinutesFinalEvent
	windowSize  int
	cards       []MinutesCard
}

func minutesInterval(seconds int) time.Duration {
	if seconds <= 0 {
		seconds = 300
	}
	return time.Duration(min(3600, max(10, seconds))) * time.Second
}

// minutesSummaryTimeout bounds a single window-summary provider call. The
// management-platform stage summary can take ~23s (LLM), so keep ≥60s while
// remaining bounded so a hung provider never blocks the room's summary loop.
const minutesSummaryTimeout = 75 * time.Second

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
	if r.closing {
		return
	}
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

func (r *minutesRoom) addFinal(final insights.MinutesFinalEvent) {
	final.Text = strings.TrimSpace(final.Text)
	if strings.IndexFunc(final.Text, func(c rune) bool { return unicode.IsLetter(c) || unicode.IsNumber(c) }) < 0 {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	// Cap pending transcript size when the provider is slow, or the interval is long.
	if r.cancel == nil || r.closing || final.RoomTableID != 0 && (r.roomTableID.Load() != final.RoomTableID || r.roomSID != final.RoomSID) ||
		final.At.Before(r.startedAt) || final.At.Before(r.windowFloor) || r.windowSize+len(final.Text) > 64*1024 {
		return
	}
	if len(r.window) == 0 {
		r.windowStart = final.At.UTC()
	}
	r.window = append(r.window, final)
	r.windowSize += len(final.Text) + 1
}

// Build the model input only. The original final is sent to both transcript subscribers unchanged.
func minutesSummaryText(window []insights.MinutesFinalEvent) string {
	var text strings.Builder
	for i, final := range window {
		if i > 0 {
			text.WriteString(minutesFinalSeparator(window[i-1], final))
		}
		text.WriteString(final.Text)
	}
	return text.String()
}

func minutesFinalSeparator(prev, next insights.MinutesFinalEvent) string {
	const (
		maxContinuationGap = 3 * time.Second
		maxFragmentRunes   = 80
	)
	gap := next.At.Sub(prev.At)
	if next.SpeakerID == "" || next.SpeakerID != prev.SpeakerID || next.Language != prev.Language || gap < 0 || gap > maxContinuationGap {
		return "\n"
	}
	if utf8.RuneCountInString(prev.Text) > maxFragmentRunes || utf8.RuneCountInString(next.Text) > maxFragmentRunes {
		return "\n"
	}
	last, _ := utf8.DecodeLastRuneInString(prev.Text)
	if strings.ContainsRune("。！？.!?", last) {
		return "\n"
	}
	first, _ := utf8.DecodeRuneInString(next.Text)
	if strings.ContainsRune("，。！？、；：,.!?;:", first) || strings.ContainsRune("，、；：", last) {
		return ""
	}
	if unicode.In(last, unicode.Han, unicode.Hiragana, unicode.Katakana) || unicode.In(first, unicode.Han, unicode.Hiragana, unicode.Katakana) {
		return ""
	}
	return " "
}

func (r *minutesRoom) summarizeWindow(generation uint64, end time.Time) {
	r.mu.Lock()
	if r.cancel == nil || r.closing || generation != r.generation || r.inFlight != nil || len(r.window) == 0 || end.Before(r.windowStart) {
		r.mu.Unlock()
		return
	}
	done := make(chan struct{})
	r.inFlight = done
	ctx, cancel := context.WithTimeout(r.ctx, minutesSummaryTimeout)
	summarize, start, window := r.summarize, r.windowStart, r.window
	r.window, r.windowSize = nil, 0
	r.windowFloor = end
	r.mu.Unlock()

	summary, err := summarize(ctx, minutesSummaryText(window))
	if err == nil && ctx.Err() == nil {
		r.appendSummary(generation, summary, start, end)
	}
	cancel()
	r.mu.Lock()
	r.inFlight = nil
	close(done)
	r.mu.Unlock()
}

func (r *minutesRoom) appendSummary(generation uint64, text string, start, end time.Time) {
	text = strings.TrimSpace(text)
	if strings.IndexFunc(text, func(c rune) bool { return unicode.Is(unicode.Han, c) }) < 0 {
		return
	}
	r.mu.Lock()
	if r.ctx == nil || r.ctx.Err() != nil || generation != r.generation {
		r.mu.Unlock()
		return
	}
	card := MinutesCard{uuid.NewString(), int64(len(r.cards)) + 1, text, start.UTC(), end.UTC()}
	r.cards = append(r.cards, card)
	archive := r.archiveCard
	r.mu.Unlock()
	if archive != nil {
		_ = archive(card)
	}
}

func (r *minutesRoom) cardsSince(seq int64) []MinutesCard {
	r.mu.Lock()
	defer r.mu.Unlock()
	start := min(int64(len(r.cards)), max(0, seq))
	return append([]MinutesCard{}, r.cards[start:]...)
}
