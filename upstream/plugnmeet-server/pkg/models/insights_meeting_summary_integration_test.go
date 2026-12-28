package models

import (
	"context"
	"encoding/json"
	"errors"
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
	nc, err := nats.Connect(natsURL, nats.Timeout(2*time.Second))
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
		require.Contains(t, got.content, "# 发布会")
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
	require.Contains(t, content, "# 发布会")
	require.Equal(t, "会前末尾已定稿。\n请求前已接纳但仍在途。\n请求后定稿不应进入。", <-captured)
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

	f.addFencedFinal(strings.Repeat("长", meetingSummaryMaxBytes), time.Now().UTC())
	_, err = f.model.GenerateMeetingSummary(f.ctx, f.roomID, f.sid, f.tableID)
	require.ErrorIs(t, err, ErrSummaryTooLarge)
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
