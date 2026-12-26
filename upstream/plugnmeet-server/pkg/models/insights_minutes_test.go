package models

import (
	"context"
	"encoding/json"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/nats-io/nats.go"
)

func TestMinutesInterval(t *testing.T) {
	for _, tc := range []struct{ seconds, want int }{{0, 300}, {-1, 300}, {1, 10}, {3601, 3600}, {15, 15}} {
		if got := minutesInterval(tc.seconds); got != time.Duration(tc.want)*time.Second {
			t.Errorf("interval %d: got %v, want %ds", tc.seconds, got, tc.want)
		}
	}
}

func TestMinutesTickerKeepsAnUnspecifiedInterval(t *testing.T) {
	room := new(minutesRoom)
	room.startSummary(context.Background(), 15*time.Second, nil)
	t.Cleanup(room.stopSummary)
	generation := room.generation
	room.startSummary(context.Background(), 0, nil)
	if room.interval != 15*time.Second || room.generation != generation {
		t.Fatal("repeated start without an interval reset the active summary")
	}
	room.startSummary(context.Background(), time.Minute, nil)
	if room.interval != time.Minute || room.generation != generation {
		t.Fatal("explicit interval did not update the running ticker in place")
	}
}

func TestMinutesRoomCleanupDoesNotRevivePreviousRoom(t *testing.T) {
	model := new(InsightsModel)
	room := model.lockMinutesRoom("meeting")
	resetMinutesForRoom(room, 11)
	room.startSummary(context.Background(), time.Hour, nil)
	room.control.Unlock()
	oldGeneration := room.generation
	model.clearMinutesRoom("meeting", 10)
	if !room.summaryRunning() {
		t.Fatal("cleanup of an old room ended the active meeting")
	}
	model.clearMinutesRoom("meeting", 11)
	if _, ok := model.minutesRooms.Load("meeting"); ok || room.summaryRunning() {
		t.Fatal("ended meeting still has an active summary or cached state")
	}
	replacement := model.lockMinutesRoom("meeting")
	defer replacement.control.Unlock()
	defer replacement.stopSummary()
	resetMinutesForRoom(replacement, 12)
	replacement.startSummary(context.Background(), time.Hour, nil)
	now := time.Now()
	data, err := json.Marshal(insights.MinutesFinalEvent{RoomID: "meeting", RoomTableID: 11, At: now, Text: "过期转录"})
	if err != nil {
		t.Fatal(err)
	}
	model.IngestMinutesFinal(&nats.Msg{Data: data})
	room.appendSummary(oldGeneration, "过期纪要", now, now)
	if len(replacement.window) != 0 || len(room.cardsSince(0)) != 0 {
		t.Fatal("ended room repopulated with old transcription or summary")
	}
}

func TestMinutesPayloadUsesHiddenRoomWideChineseTranscription(t *testing.T) {
	info := &plugnmeet.NatsKvRoomInfo{RoomId: "meeting", DbTableId: 11}
	var meta plugnmeet.RoomMetadata // E2EE metadata is optional.
	features := &plugnmeet.InsightsTranscriptionFeatures{AllowedSpokenLangs: []string{"en", "invalid"}}
	langs := []*plugnmeet.InsightsSupportedLangInfo{{Code: "en", Locale: "en-US"}, {Code: "zh", Locale: "zh-CN"}}
	payload, err := minutesTranscriptionPayload(info, &meta, features, langs)
	if err != nil {
		t.Fatal(err)
	}
	var options insights.TranscriptionOptions
	if err := json.Unmarshal(payload.Options, &options); err != nil {
		t.Fatal(err)
	}
	if !payload.HiddenAgent || !payload.CaptureAllParticipantsTracks || payload.Task != TaskConfigureAgent || payload.ServiceType != insights.ServiceTypeTranscription || payload.RoomTableId != 11 || options.SpokenLang != "zh" || features.GetDefaultSubtitleLang() != "zh-CN" || !reflect.DeepEqual(features.AllowedSpokenLangs, []string{"en", "zh"}) {
		t.Fatalf("unexpected room-wide transcription configuration: %+v, languages=%v, options=%+v", payload, features.AllowedSpokenLangs, options)
	}
}

func TestMinutesActionsAndSequence(t *testing.T) {
	room := new(minutesRoom)
	track := false
	changes := 0
	apply := func(action string) error {
		changes++
		switch action {
		case "start":
			track = true
			room.startSummary(context.Background(), 15*time.Second, nil)
		case "stop":
			track = false
			room.stopSummary()
		case "start_summary":
			room.startSummary(context.Background(), 15*time.Second, nil)
		case "stop_summary":
			room.stopSummary()
		}
		return nil
	}
	t.Cleanup(room.stopSummary)
	for _, tc := range []struct {
		action                                string
		seq, wantSeq                          int64
		transcription, summarization, ignored bool
		calls                                 int
	}{
		{"start", 100, 100, true, true, false, 1},
		{"stop", 99, 100, true, true, true, 1},
		{"start", 100, 100, true, true, false, 1},
		{"stop_summary", 0, 100, true, false, false, 2},
		{"stop", 0, 100, false, false, false, 3},
		{"start_summary", 101, 101, false, true, false, 4},
		{"stop_summary", 102, 102, false, false, false, 5},
	} {
		ignored, err := room.command(MinutesRequest{Action: tc.action, Seq: tc.seq}, apply)
		if err != nil || ignored != tc.ignored || track != tc.transcription || room.summaryRunning() != tc.summarization || room.lastSeq != tc.wantSeq || changes != tc.calls {
			t.Fatalf("%+v: transcription=%t summarization=%t seq=%d ignored=%t calls=%d err=%v", tc, track, room.summaryRunning(), room.lastSeq, ignored, changes, err)
		}
	}
	if ignored, err := new(minutesRoom).command(MinutesRequest{Action: "stop", Seq: 1}, func(string) error { return nil }); ignored || err != nil {
		t.Fatalf("independent room command: ignored=%t, err=%v", ignored, err)
	}
}

func TestMinutesTranscriptionActionsAreValid(t *testing.T) {
	for _, action := range []string{"start_transcription", "stop_transcription"} {
		if !(MinutesRequest{Action: action}).Valid() {
			t.Errorf("%s must be accepted", action)
		}
	}
	if (MinutesRequest{Action: "restart_transcription"}).Valid() {
		t.Fatal("unknown transcription action was accepted")
	}
}

func TestMinutesSummaryStitchesAdjacentFinalsBySpeakerAndLanguage(t *testing.T) {
	model := new(InsightsModel)
	room := model.lockMinutesRoom("meeting")
	defer room.control.Unlock()
	resetMinutesForRoom(room, 1)
	var inputs []string
	room.startSummary(context.Background(), 15*time.Second, func(_ context.Context, text string) (string, error) {
		inputs = append(inputs, text)
		return "发布计划", nil
	})
	t.Cleanup(room.stopSummary)
	start := time.Now().UTC()
	add := func(offset time.Duration, speaker, lang, text string) {
		t.Helper()
		data, err := json.Marshal(map[string]any{
			"room_id": "meeting", "room_table_id": 1, "at": start.Add(offset),
			"speaker_id": speaker, "language": lang, "text": text,
		})
		if err != nil {
			t.Fatal(err)
		}
		model.IngestMinutesFinal(&nats.Msg{Data: data})
	}
	add(0, "alice", "zh-CN", "周五发布，")
	add(time.Second, "alice", "zh-CN", "张三回归。")
	add(2*time.Second, "bob", "zh-CN", "先跑测试。")
	add(3*time.Second, "bob", "en-US", "Run the")
	add(4*time.Second, "bob", "en-US", "smoke tests.")
	add(12*time.Second, "bob", "en-US", "Report results.")
	add(13*time.Second, "", "en-US", "Unknown speaker.")
	add(14*time.Second, "", "en-US", "Another unknown speaker.")
	room.summarizeWindow(room.generation, start.Add(15*time.Second))
	add(14*time.Second, "bob", "en-US", "Too late for its window.")
	add(16*time.Second, "bob", "en-US", "Next window.")
	add(17*time.Second, "bob", "en-US", "Separate sentence.")
	long := strings.Repeat("长", 81)
	add(18*time.Second, "bob", "zh-CN", long)
	add(19*time.Second, "bob", "zh-CN", "新段落。")
	room.summarizeWindow(room.generation, start.Add(30*time.Second))
	want := []string{"周五发布，张三回归。\n先跑测试。\nRun the smoke tests.\nReport results.\nUnknown speaker.\nAnother unknown speaker.", "Next window.\nSeparate sentence.\n" + long + "\n新段落。"}
	if !reflect.DeepEqual(inputs, want) {
		t.Fatalf("summary inputs = %q, want %q", inputs, want)
	}
	if cards := room.cardsSince(0); len(cards) != 2 || cards[1].Seq != 2 || !cards[0].EndTime.Equal(start.Add(15*time.Second)) {
		t.Fatalf("unexpected card sequence or interval: %+v", cards)
	}
}

func TestMinutesCardsRetainedAndLateResultDiscarded(t *testing.T) {
	room := new(minutesRoom)
	summarize := func(context.Context, string) (string, error) { return "周五发布新版本", nil }
	room.startSummary(context.Background(), time.Hour, summarize)
	t.Cleanup(room.stopSummary)
	now := time.Now().UTC()
	room.addFinal(insights.MinutesFinalEvent{At: now, Text: "周五发布"})
	room.summarizeWindow(room.generation, now.Add(time.Second))
	room.addFinal(insights.MinutesFinalEvent{At: now.Add(2 * time.Second), Text: "张三负责回归"})
	room.summarizeWindow(room.generation, now.Add(3*time.Second))
	old := room.generation
	room.stopSummary()
	room.startSummary(context.Background(), time.Hour, summarize)
	room.appendSummary(old, "不应发布的过期结果", now, now.Add(time.Second))
	all := room.cardsSince(0)
	if len(all) != 2 || all[0].Seq != 1 || all[1].Seq != 2 || all[0].ID == all[1].ID || all[0].Text != "周五发布新版本" || !all[0].StartTime.Equal(now) || !all[0].EndTime.Before(all[1].StartTime) {
		t.Fatalf("unexpected cards: %+v", all)
	}
	if !reflect.DeepEqual(room.cardsSince(1), all[1:]) || room.cardsSince(2) == nil || len(room.cardsSince(2)) != 0 {
		t.Fatal("cursor did not produce the expected suffix and empty array")
	}
}

func TestMinutesRestartWaitsForCanceledProviderCall(t *testing.T) {
	room := new(minutesRoom)
	started := make(chan context.Context, 1)
	release := make(chan struct{})
	done := make(chan struct{})
	room.startSummary(context.Background(), time.Hour, func(ctx context.Context, _ string) (string, error) {
		started <- ctx
		<-release
		return "过期纪要", nil
	})
	defer room.stopSummary()
	room.addFinal(insights.MinutesFinalEvent{At: time.Now().UTC(), Text: "旧的转录"})
	oldGeneration := room.generation
	go func() {
		defer close(done)
		room.summarizeWindow(oldGeneration, time.Now().UTC())
	}()
	oldContext := <-started
	room.stopSummary()
	calls := 0
	room.startSummary(context.Background(), time.Hour, func(context.Context, string) (string, error) {
		calls++
		return "新的纪要", nil
	})
	room.addFinal(insights.MinutesFinalEvent{At: time.Now().UTC(), Text: "新的转录"})
	room.summarizeWindow(room.generation, time.Now().UTC())
	close(release)
	<-done
	if oldContext.Err() != context.Canceled || calls != 0 || len(room.cardsSince(0)) != 0 {
		t.Fatal("restart allowed overlapping calls or accepted a canceled result")
	}
	room.summarizeWindow(room.generation, time.Now().UTC())
	if cards := room.cardsSince(0); calls != 1 || len(cards) != 1 || cards[0].Text != "新的纪要" {
		t.Fatalf("new generation did not keep its own transcript: %+v", cards)
	}
}
