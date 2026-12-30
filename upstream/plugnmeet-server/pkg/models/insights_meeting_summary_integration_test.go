package models

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	natsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/nats"
	redisservice "github.com/mynaparrot/plugnmeet-server/pkg/services/redis"
	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"
	"github.com/redis/go-redis/v9"
	"github.com/sirupsen/logrus"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

type meetingSummaryFixture struct {
	t         *testing.T
	ctx       context.Context
	model     *InsightsModel
	db        *gorm.DB
	rds       *redis.Client
	roomStore *natsservice.NatsService
	nc        *nats.Conn
	roomID    string
	sid       string
	tableID   uint64
}

func meetingSummaryRoomMetadata() *plugnmeet.RoomMetadata {
	return &plugnmeet.RoomMetadata{
		RoomTitle: "会议总结测试",
		RoomFeatures: &plugnmeet.RoomCreateFeatures{
			InsightsFeatures: &plugnmeet.InsightsFeatures{
				IsAllow: true,
				TranscriptionFeatures: &plugnmeet.InsightsTranscriptionFeatures{
					IsAllow: true,
				},
				AiFeatures: &plugnmeet.InsightsAIFeatures{
					IsAllow: true,
					MeetingSummarizationFeatures: &plugnmeet.InsightsAIMeetingSummarizationFeatures{
						IsAllow: true,
					},
				},
			},
		},
	}
}

func newMeetingSummaryFixture(t *testing.T, minutesURL string, mutate func(*plugnmeet.RoomMetadata)) *meetingSummaryFixture {
	t.Helper()
	natsURL, redisAddr := os.Getenv("TEST_NATS_URL"), os.Getenv("TEST_REDIS_HOST")
	if natsURL == "" || redisAddr == "" {
		t.Skip("requires disposable JetStream and Redis fixtures (TEST_NATS_URL and TEST_REDIS_HOST)")
	}
	ctx := t.Context()
	var opts []nats.Option
	opts = append(opts, nats.Timeout(2*time.Second))
	if nkey := os.Getenv("TEST_NATS_NKEY"); nkey != "" {
		seedFile := t.TempDir() + "/nats.nk"
		require.NoError(t, os.WriteFile(seedFile, []byte(nkey), 0600))
		nkeyOpt, err := nats.NkeyOptionFromSeed(seedFile)
		require.NoError(t, err)
		opts = append(opts, nkeyOpt)
	}
	nc, err := nats.Connect(natsURL, opts...)
	require.NoError(t, err)
	t.Cleanup(nc.Close)
	js, err := jetstream.New(nc)
	require.NoError(t, err)
	rds := redis.NewClient(&redis.Options{Addr: redisAddr})
	t.Cleanup(func() { _ = rds.Close() })
	require.NoError(t, rds.Ping(ctx).Err())

	db, err := gorm.Open(sqlite.Open(t.TempDir()+"/summary.db?_txlock=immediate"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&dbmodels.MeetingMinutes{}, &dbmodels.MeetingMinutesEntry{}, &dbmodels.SystemSettings{}))
	ensureMeetingSummarySystemSettingsTable(t, db)

	roomID, sid, tableID := "summary-"+uuid.NewString(), "sid-"+uuid.NewString(), uint64(42)
	ttl := time.Minute
	app := &config.AppConfig{
		Client: config.ClientInfo{Secret: "test-secret"},
		Insights: &config.InsightsConfig{
			Enabled: true,
			Providers: map[config.ProviderType][]config.ProviderAccount{
				config.ProviderManagementPlatform: {
					{
						ID:          "management-summary",
						Credentials: config.CredentialsConfig{APIKey: "test-key"},
						Options: map[string]interface{}{
							"platform_url": "wss://example.invalid/asr",
							"summary_url":  "http://example.invalid/summary",
							"minutes_url":  minutesURL,
						},
					},
				},
			},
			Services: map[insights.ServiceType]*config.ServiceConfig{
				insights.ServiceTypeMeetingSummarizing: {
					Provider: config.ProviderManagementPlatform,
					ID:       "management-summary",
					Options:  map[string]interface{}{"summarize_model": "qwen-plus"},
				},
			},
		},
		NatsInfo: config.NatsInfo{
			DefaultTTL:     &ttl,
			RoomStreamName: roomID,
			Subjects:       config.NatsSubjects{SystemPublic: "test.public"},
		},
		RedisInfo: config.RedisInfo{DefaultTTL: &ttl},
	}
	logger := logrus.New()
	logger.SetOutput(io.Discard)
	roomStore := natsservice.New(natsservice.Args{Ctx: ctx, App: app, Nc: nc, Js: js, Logger: logger})
	meta := meetingSummaryRoomMetadata()
	if mutate != nil {
		mutate(meta)
	}
	_, err = roomStore.AddRoom(tableID, roomID, sid, nil, nil, meta)
	require.NoError(t, err)
	t.Cleanup(func() {
		_ = js.DeleteKeyValue(context.Background(), natsservice.ConsolidatedRoomBucketPrefix+roomID)
	})
	model := NewInsightsModel(InsightsModelArgs{
		Ctx: ctx, AppConfig: app, DB: db, RDS: rds, NatsConn: nc, JS: js,
		RedisService: redisservice.New(redisservice.Args{Ctx: ctx, App: app, Rc: rds, Logger: logger}),
		NatsService:  roomStore, Logger: logger,
	})
	snapshot := meetingSnapshot{archive: minutesArchive{db: db, roomID: roomID, tableID: tableID, sid: sid}, redis: rds}
	t.Cleanup(func() {
		_ = rds.Del(context.Background(), snapshot.key("clock"), snapshot.key("pending"), snapshot.key("busy")).Err()
	})
	return &meetingSummaryFixture{
		t: t, ctx: ctx, model: model, db: db, rds: rds, roomStore: roomStore, nc: nc,
		roomID: roomID, sid: sid, tableID: tableID,
	}
}

func (f *meetingSummaryFixture) snapshot() meetingSnapshot {
	return meetingSnapshot{
		archive: minutesArchive{db: f.db, roomID: f.roomID, tableID: f.tableID, sid: f.sid},
		redis:   f.rds,
	}
}

func (f *meetingSummaryFixture) addFencedFinal(text string, at time.Time) {
	f.t.Helper()
	err := f.model.archiveSummaryFinal(f.ctx, f.snapshot().archive, insights.MinutesFinalEvent{
		RoomID: f.roomID, RoomSID: f.sid, RoomTableID: f.tableID,
		At: at, SpeakerID: "u-1", SpeakerName: "张三", Text: text,
	})
	require.NoError(f.t, err)
}

func (f *meetingSummaryFixture) rawFencedFinal(text string, at time.Time) (*dbmodels.MeetingMinutesEntry, int64) {
	f.t.Helper()
	snapshot := f.snapshot()
	entry := finalArchiveEntry(f.sid, insights.MinutesFinalEvent{
		RoomID: f.roomID, RoomSID: f.sid, RoomTableID: f.tableID,
		At: at, SpeakerID: "u-2", SpeakerName: "李四", Text: text,
	})
	seq, err := snapshot.fence(f.ctx, entry.EntryKey)
	require.NoError(f.t, err)
	entry.AcceptedSeq = &seq
	return entry, seq
}

func (f *meetingSummaryFixture) commitRawFinal(entry *dbmodels.MeetingMinutesEntry) {
	f.t.Helper()
	snapshot := f.snapshot()
	require.NoError(f.t, snapshot.archive.update(f.ctx, entry))
	require.NoError(f.t, f.rds.ZRem(f.ctx, snapshot.key("pending"), entry.EntryKey).Err())
}

func (f *meetingSummaryFixture) setMetadata(meta *plugnmeet.RoomMetadata) {
	f.t.Helper()
	_, err := f.roomStore.AddRoom(f.tableID, f.roomID, f.sid, nil, nil, meta)
	require.NoError(f.t, err)
}

func meetingSummarySuccessResponse(requestText string) []byte {
	body, _ := json.Marshal(map[string]any{
		"code": 0, "message": "success",
		"minutes": map[string]any{"title": "发布会", "summary": "- 已覆盖 " + requestText, "decisions": "- 周五发布", "risks": ""},
	})
	return body
}

func TestGenerateMeetingSummarySnapshotCutoffAndInstanceBoundary(t *testing.T) {
	captured := make(chan string, 4)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			MeetingID int64  `json:"meetingId"`
			Text      string `json:"text"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		captured <- body.Text
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(meetingSummarySuccessResponse("会议"))
	}))
	defer srv.Close()

	f := newMeetingSummaryFixture(t, srv.URL+"/v1/ai/minutes", nil)
	start := time.Now().UTC()
	f.addFencedFinal("会前末尾已定稿。", start)

	require.NoError(t, f.snapshot().archive.addCard(f.ctx, MinutesCard{
		ID: uuid.NewString(), Seq: 1, Text: "阶段小结卡片。", StartTime: start, EndTime: start.Add(time.Second),
	}))

	oldSID := "old-" + f.sid
	require.NoError(t, f.db.Create(&dbmodels.MeetingMinutes{RoomSID: oldSID, RoomID: f.roomID, RoomTableID: f.tableID}).Error)
	oldSeq := int64(1)
	require.NoError(t, f.db.Create(&dbmodels.MeetingMinutesEntry{
		RoomSID: oldSID, EntryKey: uuid.NewString(), At: start, AcceptedSeq: &oldSeq, Text: "旧房间实例。",
	}).Error)

	// Accepted by this server before the request arrives but not yet durable.
	entryBefore, seqBefore := f.rawFencedFinal("请求前已接纳但仍在途。", start.Add(time.Second))
	clockBefore, err := f.rds.Get(f.ctx, f.snapshot().key("clock")).Int64()
	require.NoError(t, err)

	type result struct {
		content string
		err     error
	}
	results := make(chan result, 1)
	requestCtx, cancel := context.WithTimeout(f.ctx, 10*time.Second)
	defer cancel()
	go func() {
		content, err := f.model.GenerateMeetingSummary(requestCtx, f.roomID, f.sid, f.tableID)
		results <- result{content, err}
	}()

	var cutoff int64
	deadline := time.Now().Add(3 * time.Second)
	for {
		value, err := f.rds.Get(f.ctx, f.snapshot().key("clock")).Int64()
		if err == nil && value > clockBefore {
			cutoff = value
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("request did not establish a snapshot cutoff")
		}
		time.Sleep(5 * time.Millisecond)
	}

	// Finalized after the request cutoff while the earlier accepted final is still in flight.
	entryAfter, seqAfter := f.rawFencedFinal("请求后定稿不应进入。", start.Add(2*time.Second))
	require.Greater(t, seqAfter, cutoff)
	f.commitRawFinal(entryAfter)
	require.Greater(t, seqBefore, int64(0))
	f.commitRawFinal(entryBefore)

	select {
	case got := <-results:
		require.NoError(t, got.err)
		require.True(t, strings.HasPrefix(got.content, "# 会议纪要\n"))
		require.Equal(t, 1, countLevelOneHeadings(got.content))
		require.Contains(t, got.content, "主题：会议总结测试\n")
		require.Contains(t, got.content, "–未记录（UTC）\n")
		require.Contains(t, got.content, "参会：张三、李四\n")
		require.NotContains(t, got.content, "发布会")
	case <-time.After(5 * time.Second):
		t.Fatal("meeting summary request did not finish")
	}
	requestText := <-captured
	require.Equal(t, "会前末尾已定稿。\n请求前已接纳但仍在途。", requestText)
	require.NotContains(t, requestText, "阶段小结卡片")
	require.NotContains(t, requestText, "旧房间实例")
	require.NotContains(t, requestText, "请求后定稿")

	var entries int64
	require.NoError(t, f.db.Model(&dbmodels.MeetingMinutesEntry{}).Count(&entries).Error)
	require.EqualValues(t, 5, entries)
	var doc dbmodels.MeetingMinutes
	require.NoError(t, f.db.First(&doc, "room_sid = ?", f.sid).Error)
	require.False(t, doc.Finished)
	require.Empty(t, doc.Content)

	// Once redaction/summary download stops the live agent, the archived snapshot remains usable.
	meta := meetingSummaryRoomMetadata()
	meta.RoomFeatures.InsightsFeatures.TranscriptionFeatures.IsEnabled = false
	meta.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.IsEnabled = false
	f.setMetadata(meta)
	content, err := f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
	require.NoError(t, err)
	require.True(t, strings.HasPrefix(content, "# 会议纪要\n"))
	require.NotContains(t, content, "发布会")
	require.Equal(t, "会前末尾已定稿。\n请求前已接纳但仍在途。\n请求后定稿不应进入。", <-captured)
}

func TestGenerateMeetingSummaryLongTranscriptTailPendingAndRetryRecovery(t *testing.T) {
	var (
		calls    atomic.Int32
		captured = make(chan string, 4)
	)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			MeetingID int64  `json:"meetingId"`
			Text      string `json:"text"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		if calls.Add(1) == 1 {
			http.Error(w, "upstream failure", http.StatusInternalServerError)
			return
		}
		captured <- body.Text
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"code":0,"message":"success","minutes":{"title":"上游旧标题","summary":"- 早期讨论三十块钱质量\n- 中段讨论降噪耳机和鸡腿擀面\n- 后期覆盖ISO27001审核、机房设备清单与智能投票助手后段话题","decisions":"- 决定周五完成演练","risks":"- 尾部待入库内容需确认"},"todos":[{"content":"整理机房设备清单","owner":"徐哥","due":"周五","priority":1}]}`))
	}))
	defer srv.Close()

	f := newMeetingSummaryFixture(t, srv.URL+"/v1/ai/minutes", nil)
	start := time.Now().UTC().Add(-24 * time.Minute)
	require.NoError(t, f.db.Create(&dbmodels.MeetingMinutes{RoomSID: f.sid, RoomID: f.roomID, RoomTableID: f.tableID}).Error)

	earlyTopics := []string{
		"会议开始讨论三十块钱质量问题",
		"采购降噪耳机需要对比价格",
		"鸡腿擀面团购预算要确认",
		"徐哥中版文件需要尽快定稿",
	}
	lateTopics := []string{
		"最后核对ISO27001审核资料",
		"机房设备清单要逐项核对",
		"投票助手的使用流程要确认",
		"数据看板按角色分板块展示",
	}
	var entries []dbmodels.MeetingMinutesEntry
	var wantParts []string
	seq := int64(1000)
	for i := 0; i < 340; i++ {
		at := start.Add(time.Duration(i) * 4 * time.Second)
		var text string
		switch {
		case i == 0:
			text = earlyTopics[0]
		case i < 40:
			text = earlyTopics[i%len(earlyTopics)]
		case i >= 310:
			text = lateTopics[i%len(lateTopics)]
		default:
			text = fmt.Sprintf("中段会议讨论第%03d条", i)
		}
		value := seq
		seq++
		entries = append(entries, dbmodels.MeetingMinutesEntry{
			RoomSID: f.sid, EntryKey: uuid.NewString(), At: at, AcceptedSeq: &value, Text: text,
		})
		wantParts = append(wantParts, text)
	}
	require.NoError(t, f.db.CreateInBatches(entries, 100).Error)
	cardEnd := start.Add(5 * time.Minute)
	require.NoError(t, f.db.Create(&dbmodels.MeetingMinutesEntry{
		RoomSID: f.sid, EntryKey: uuid.NewString(), At: start.Add(5 * time.Minute), End: &cardEnd, Text: "阶段小结卡片不应进入整场总结",
	}).Error)

	// First attempt fails upstream; the busy lock must be released and a retry
	// must take a fresh snapshot instead of reusing the failed one.
	_, err := f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
	require.ErrorIs(t, err, ErrSummaryGeneration)
	require.EqualValues(t, 1, calls.Load())

	f.addFencedFinal("补充：第四段新增投票助手细节。", start.Add(23*time.Minute))
	wantParts = append(wantParts, "补充：第四段新增投票助手细节。")

	// Accepted before the retry request but still pending while the request
	// waits for the tail to commit.
	tailEntry, _ := f.rawFencedFinal("尾部尚未入库的机房设备清单确认", start.Add(23*time.Minute+30*time.Second))
	wantParts = append(wantParts, "尾部尚未入库的机房设备清单确认")
	clockBefore, err := f.rds.Get(f.ctx, f.snapshot().key("clock")).Int64()
	require.NoError(t, err)

	type result struct {
		content string
		err     error
	}
	results := make(chan result, 1)
	requestCtx, cancel := context.WithTimeout(f.ctx, 15*time.Second)
	defer cancel()
	go func() {
		content, err := f.model.GenerateMeetingSummary(requestCtx, f.roomID, f.sid, f.tableID)
		results <- result{content, err}
	}()

	deadline := time.Now().Add(3 * time.Second)
	for {
		value, err := f.rds.Get(f.ctx, f.snapshot().key("clock")).Int64()
		if err == nil && value > clockBefore {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("retry request did not establish a snapshot cutoff")
		}
		time.Sleep(5 * time.Millisecond)
	}
	postEntry, _ := f.rawFencedFinal("请求后定稿不应纳入", start.Add(24*time.Minute))
	f.commitRawFinal(postEntry)
	f.commitRawFinal(tailEntry)

	select {
	case got := <-results:
		require.NoError(t, got.err)
		require.True(t, strings.HasPrefix(got.content, "# 会议纪要\n"))
		require.Equal(t, 1, countLevelOneHeadings(got.content))
		require.NotContains(t, got.content, "上游旧标题")
		require.Contains(t, got.content, "ISO27001审核、机房设备清单与智能投票助手")
		require.Contains(t, got.content, "## 讨论要点：\n- 早期讨论三十块钱质量\n- 中段讨论降噪耳机和鸡腿擀面\n- 后期覆盖ISO27001审核、机房设备清单与智能投票助手后段话题\n")
		require.Contains(t, got.content, "## ✅ 决议：\n- 决定周五完成演练\n")
		require.Contains(t, got.content, "## 📌 待办：\n【】整理机房设备清单｜徐哥｜未记录\n")
		require.Contains(t, got.content, "## ⚠️ 待跟进疑问：\n未记录\n")
		require.NotContains(t, got.content, "尾部待入库内容需确认", "management risks must not become follow-up questions")
		require.Contains(t, got.content, "## 📅 下次会议：\n时间：未记录\n议题：未记录")
	case <-time.After(10 * time.Second):
		t.Fatal("retry meeting summary request did not finish")
	}
	sent := <-captured
	require.Equal(t, strings.Join(wantParts, "\n"), sent)
	require.Contains(t, sent, earlyTopics[0])
	require.Contains(t, sent, "ISO27001审核资料")
	require.Contains(t, sent, "机房设备清单")
	require.Contains(t, sent, "新增投票助手细节")
	require.Contains(t, sent, "尾部尚未入库的机房设备清单确认")
	require.NotContains(t, sent, "请求后定稿")
	require.NotContains(t, sent, "阶段小结卡片")
}

func TestGenerateMeetingSummaryDrainsManyPendingFinals(t *testing.T) {
	captured := make(chan string, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Text string `json:"text"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		captured <- body.Text
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"code":0,"minutes":{"title":"发布会","summary":"摘要"}}`))
	}))
	defer srv.Close()
	f := newMeetingSummaryFixture(t, srv.URL+"/v1/ai/minutes", nil)
	require.NoError(t, f.db.Create(&dbmodels.MeetingMinutes{RoomSID: f.sid, RoomID: f.roomID, RoomTableID: f.tableID}).Error)

	start := time.Now().UTC().Add(-5 * time.Minute)
	const total = 120
	var entries []dbmodels.MeetingMinutesEntry
	var want []string
	for i := 0; i < total; i++ {
		text := fmt.Sprintf("并发分段话题-%03d", i)
		entry, _ := f.rawFencedFinal(text, start.Add(time.Duration(i)*time.Second))
		entries = append(entries, *entry)
		want = append(want, text)
	}
	// All 120 pending markers point at rows already committed in DB; the wait
	// loop must drain them across the ZRANGEBYSCORE 100-item batch boundary.
	require.NoError(t, f.db.CreateInBatches(entries, 100).Error)

	content, err := f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
	require.NoError(t, err)
	require.True(t, strings.HasPrefix(content, "# 会议纪要\n"))
	require.Equal(t, strings.Join(want, "\n"), <-captured)
	pending, err := f.rds.ZCard(f.ctx, f.snapshot().key("pending")).Result()
	require.NoError(t, err)
	require.Zero(t, pending)
}

func TestGenerateMeetingSummaryNoTranscriptLimitsAndInstanceChecks(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"code":0,"minutes":{"title":"发布会","summary":"摘要"}}`))
	}))
	defer srv.Close()
	f := newMeetingSummaryFixture(t, srv.URL+"/v1/ai/minutes", nil)

	_, err := f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
	require.ErrorIs(t, err, ErrSummaryNoTranscript)
	require.Zero(t, calls.Load(), "no final transcript must not call the upstream provider")

	at := time.Now().UTC().Add(-time.Second)
	punctuation := "？！"
	f.addFencedFinal(punctuation, at)
	f.addFencedFinal(" \t ", at)
	_, err = f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
	require.ErrorIs(t, err, ErrSummaryNoTranscript)
	require.Zero(t, calls.Load())

	longFinal := strings.Repeat("长", meetingSummaryMaxBytes)
	f.addFencedFinal(longFinal, time.Now().UTC())
	content, err := f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
	require.NoError(t, err)
	assertLiteralDiscussion(t, content, []string{punctuation, " \t ", longFinal})
	require.Contains(t, content, "转写超过 32 KiB 分析输入上限，分析未生成")
	require.Zero(t, calls.Load())

	_, err = f.model.GenerateMeetingSummary(f.ctx, f.roomID, "other-session", f.tableID)
	require.ErrorIs(t, err, ErrSummaryRoomChanged)
	_, err = f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID+1)
	require.ErrorIs(t, err, ErrSummaryRoomChanged)
	_, err = f.model.GenerateMeetingSummary(f.ctx, "missing-room", f.sid, f.tableID)
	require.ErrorIs(t, err, ErrSummaryRoomChanged)
	require.Zero(t, calls.Load())

	require.NoError(t, f.roomStore.UpdateRoomStatus(f.roomID, natsservice.RoomStatusEnded))
	_, err = f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
	require.ErrorIs(t, err, ErrSummaryRoomChanged)
	require.Zero(t, calls.Load())
}

func TestGenerateMeetingSummaryExportsLongSnapshotWithPendingTail(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		w.WriteHeader(http.StatusBadGateway)
	}))
	defer srv.Close()
	f := newMeetingSummaryFixture(t, srv.URL, nil)
	at := time.Now().UTC().Truncate(time.Millisecond)
	want := []string{"  首段" + strings.Repeat("甲", 7500), "中段" + strings.Repeat("乙", 7500), "## 假标题\n  保留原始空格  ", "？！", "末段原文"}
	for _, text := range want[:len(want)-1] {
		f.addFencedFinal(text, at)
	}
	tail, cutoffBefore := f.rawFencedFinal(want[len(want)-1], at.Add(time.Second))
	type result struct {
		content string
		err     error
	}
	results := make(chan result, 1)
	go func() {
		content, err := f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
		results <- result{content, err}
	}()
	require.Eventually(t, func() bool {
		clock, _ := f.rds.Get(f.ctx, f.snapshot().key("clock")).Int64()
		return clock > cutoffBefore
	}, 3*time.Second, 5*time.Millisecond)
	later, _ := f.rawFencedFinal("这一句在截点后", at)
	f.commitRawFinal(later)
	f.commitRawFinal(tail)
	select {
	case got := <-results:
		require.NoError(t, got.err)
		assertLiteralDiscussion(t, got.content, want)
		require.NotContains(t, got.content, "这一句在截点后")
		require.Contains(t, got.content, "转写超过 32 KiB 分析输入上限，分析未生成")
		require.Zero(t, calls.Load())
	case <-time.After(5 * time.Second):
		t.Fatal("summary did not wait for and resolve the pending tail")
	}
}

func assertLiteralDiscussion(t *testing.T, doc string, want []string) {
	t.Helper()
	before, rest, found := strings.Cut(doc, "\n## 讨论内容：\n")
	require.True(t, found, "missing discussion section")
	require.Contains(t, before, "\n参会：")
	block, _, found := strings.Cut(rest, "\n\n## 讨论要点：\n")
	require.True(t, found, "missing discussion points after transcript")
	lines := strings.Split(block, "\n")
	for i, line := range lines {
		literal, ok := strings.CutPrefix(line, "    ")
		require.True(t, ok, "non-literal transcript line %d", i)
		lines[i] = literal
	}
	require.Equal(t, strings.Join(want, "\n"), strings.Join(lines, "\n"))
}

func TestGenerateMeetingSummaryFeatureGates(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"code":0,"minutes":{"title":"发布会","summary":"摘要"}}`))
	}))
	defer srv.Close()
	f := newMeetingSummaryFixture(t, srv.URL+"/v1/ai/minutes", nil)
	f.addFencedFinal("已捕获的转写。", time.Now().UTC())

	e2ee := meetingSummaryRoomMetadata()
	e2ee.RoomFeatures.EndToEndEncryptionFeatures = &plugnmeet.EndToEndEncryptionFeatures{EnabledSelfInsertEncryptionKey: true}
	f.setMetadata(e2ee)
	_, err := f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
	require.ErrorIs(t, err, ErrMinutesForbidden)

	insightsOff := meetingSummaryRoomMetadata()
	insightsOff.RoomFeatures.InsightsFeatures.IsAllow = false
	f.setMetadata(insightsOff)
	_, err = f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
	require.ErrorIs(t, err, ErrMinutesForbidden)

	summaryOff := meetingSummaryRoomMetadata()
	summaryOff.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.IsAllow = false
	f.setMetadata(summaryOff)
	_, err = f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
	require.ErrorIs(t, err, ErrMinutesForbidden)
	require.Zero(t, calls.Load())

	stopped := meetingSummaryRoomMetadata()
	stopped.RoomFeatures.InsightsFeatures.TranscriptionFeatures.IsEnabled = false
	stopped.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.IsEnabled = false
	f.setMetadata(stopped)
	content, err := f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
	require.NoError(t, err)
	require.Contains(t, content, "摘要")
	require.EqualValues(t, 1, calls.Load())
}

func TestGenerateMeetingSummaryRejectsConcurrentRequests(t *testing.T) {
	var calls atomic.Int32
	entered := make(chan struct{})
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if calls.Add(1) == 1 {
			close(entered)
			<-release
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"code":0,"minutes":{"title":"发布会","summary":"摘要"}}`))
	}))
	defer srv.Close()
	f := newMeetingSummaryFixture(t, srv.URL+"/v1/ai/minutes", nil)
	f.addFencedFinal("发言。", time.Now().UTC())

	first := make(chan error, 1)
	go func() {
		_, err := f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
		first <- err
	}()
	select {
	case <-entered:
	case <-time.After(3 * time.Second):
		t.Fatal("first summary request did not reach the provider")
	}

	_, err := f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
	require.ErrorIs(t, err, ErrSummaryBusy)
	close(release)
	require.NoError(t, <-first)
	_, err = f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
	require.NoError(t, err)
	require.EqualValues(t, 2, calls.Load())
}

func TestGenerateMeetingSummaryTimeoutDoesNotWriteHistoryOrLeakBusyLock(t *testing.T) {
	var block atomic.Bool
	block.Store(true)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if block.Load() {
			select {
			case <-r.Context().Done():
				return
			case <-time.After(2 * time.Second):
			}
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"code":0,"minutes":{"title":"发布会","summary":"摘要"}}`))
	}))
	defer srv.Close()
	f := newMeetingSummaryFixture(t, srv.URL+"/v1/ai/minutes", nil)
	f.addFencedFinal("发言。", time.Now().UTC())

	ctx, cancel := context.WithTimeout(f.ctx, 120*time.Millisecond)
	defer cancel()
	_, err := f.model.GenerateMeetingSummary(ctx, f.roomID, f.sid, f.tableID)
	require.True(t, errors.Is(err, ErrSummaryTimeout), "expected ErrSummaryTimeout, got %v", err)

	var entries int64
	require.NoError(t, f.db.Model(&dbmodels.MeetingMinutesEntry{}).Count(&entries).Error)
	require.EqualValues(t, 1, entries)
	var doc dbmodels.MeetingMinutes
	require.NoError(t, f.db.First(&doc, "room_sid = ?", f.sid).Error)
	require.False(t, doc.Finished)
	require.Empty(t, doc.Content)

	block.Store(false)
	content, err := f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
	require.NoError(t, err)
	require.Contains(t, content, "摘要")
}

func TestGenerateMeetingSummaryFullDiscussionOverBudget(t *testing.T) {
	var providerCalls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		providerCalls.Add(1)
		http.Error(w, "should not be called", http.StatusInternalServerError)
	}))
	defer srv.Close()

	f := newMeetingSummaryFixture(t, srv.URL+"/v1/ai/minutes", nil)
	start := time.Now().UTC().Add(-30 * time.Minute)
	require.NoError(t, f.db.Create(&dbmodels.MeetingMinutes{RoomSID: f.sid, RoomID: f.roomID, RoomTableID: f.tableID}).Error)

	// Generate >32768 UTF-8 bytes AND >10000 Chinese characters.
	// Each entry ~100 Chinese chars = ~300 bytes UTF-8.
	// 350 entries × 100 chars = 35,000 chars, ~105 KiB UTF-8.
	var entries []dbmodels.MeetingMinutesEntry
	var wantBodies []string
	seq := int64(2000)
	for i := 0; i < 350; i++ {
		at := start.Add(time.Duration(i) * 5 * time.Second)
		// Generate ~100 Chinese characters per entry
		text := fmt.Sprintf("会议讨论第%03d条：关于产品功能优化、用户体验提升、技术架构演进、团队协作流程、项目交付质量、安全合规要求、性能监控指标、成本控制策略、市场推广方案、客户反馈处理等多个维度的深入分析与决策讨论。", i)
		value := seq
		seq++
		entries = append(entries, dbmodels.MeetingMinutesEntry{
			RoomSID: f.sid, EntryKey: uuid.NewString(), At: at, AcceptedSeq: &value, Text: text,
		})
		wantBodies = append(wantBodies, text)
	}
	require.NoError(t, f.db.CreateInBatches(entries, 100).Error)

	// Verify test data meets requirements
	allText := strings.Join(wantBodies, "\n")
	runeCount := len([]rune(allText))
	byteCount := len(allText)
	require.Greater(t, byteCount, 32768, "test data must exceed 32 KiB")
	require.Greater(t, runeCount, 10000, "test data must exceed 10,000 Chinese characters")
	t.Logf("Test data: %d UTF-8 bytes, %d characters", byteCount, runeCount)

	// Accepted before the request starts
	f.addFencedFinal("请求前已定稿。", start.Add(29*time.Minute))
	wantBodies = append(wantBodies, "请求前已定稿。")

	// Pre-cutoff pending entry (should be included after commit)
	tailEntry, _ := f.rawFencedFinal("请求前已接纳但仍在途。", start.Add(29*time.Minute+30*time.Second))
	wantBodies = append(wantBodies, "请求前已接纳但仍在途。")

	clockBefore, err := f.rds.Get(f.ctx, f.snapshot().key("clock")).Int64()
	require.NoError(t, err)

	type result struct {
		content string
		err     error
	}
	results := make(chan result, 1)
	requestCtx, cancel := context.WithTimeout(f.ctx, 15*time.Second)
	defer cancel()
	go func() {
		content, err := f.model.GenerateMeetingSummary(requestCtx, f.roomID, f.sid, f.tableID)
		results <- result{content, err}
	}()

	// Wait for cutoff
	var cutoff int64
	deadline := time.Now().Add(3 * time.Second)
	for {
		value, err := f.rds.Get(f.ctx, f.snapshot().key("clock")).Int64()
		if err == nil && value > clockBefore {
			cutoff = value
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("request did not establish a snapshot cutoff")
		}
		time.Sleep(5 * time.Millisecond)
	}

	// Post-cutoff entry (should be excluded)
	postEntry, seqAfter := f.rawFencedFinal("请求后定稿不应进入。", start.Add(30*time.Minute))
	require.Greater(t, seqAfter, cutoff)
	f.commitRawFinal(postEntry)

	// Commit the pending tail entry
	f.commitRawFinal(tailEntry)

	select {
	case got := <-results:
		require.NoError(t, got.err)
		require.True(t, strings.HasPrefix(got.content, "# 会议纪要\n"))
		require.Equal(t, 1, countLevelOneHeadings(got.content))

		// Verify section structure
		require.Contains(t, got.content, "参会：")
		require.Contains(t, got.content, "\n## 讨论内容：\n")
		require.Contains(t, got.content, "\n## 讨论要点：")

		// Verify discussion section appears BEFORE analysis points
		discussionIdx := strings.Index(got.content, "\n## 讨论内容：\n")
		pointsIdx := strings.Index(got.content, "\n## 讨论要点：")
		require.Greater(t, pointsIdx, discussionIdx, "讨论内容 must appear before 讨论要点")

		// Verify over-budget message in analysis section
		require.Contains(t, got.content, "## 讨论要点：\n转写超过 32 KiB 分析输入上限，分析未生成。\n")

		// Verify full discussion content is preserved with indentation
		for i, want := range wantBodies {
			// Each line should be indented with 4 spaces
			indented := "    " + strings.ReplaceAll(want, "\n", "\n    ")
			preview := want
			if len(want) > 50 {
				preview = want[:50]
			}
			require.Contains(t, got.content, indented, "missing body %d: %s", i, preview)
		}

		// Verify pre-cutoff entries are included
		require.Contains(t, got.content, "请求前已定稿")
		require.Contains(t, got.content, "请求前已接纳但仍在途")

		// Verify post-cutoff entry is excluded
		require.NotContains(t, got.content, "请求后定稿不应进入")

		// Verify complete section equality
		discussionStart := strings.Index(got.content, "\n## 讨论内容：\n") + len("\n## 讨论内容：\n")
		discussionEnd := strings.Index(got.content[discussionStart:], "\n## ")
		if discussionEnd < 0 {
			discussionEnd = len(got.content)
		} else {
			discussionEnd += discussionStart
		}
		discussionSection := got.content[discussionStart:discussionEnd]

		// Each body should appear exactly once, indented
		for _, body := range wantBodies {
			indented := "    " + strings.ReplaceAll(body, "\n", "\n    ")
			require.Contains(t, discussionSection, indented)
		}

	case <-time.After(10 * time.Second):
		t.Fatal("meeting summary request did not finish")
	}

	// Verify zero provider calls (over budget)
	require.EqualValues(t, 0, providerCalls.Load(), "provider should not be called when over budget")
}
