package models

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights/providers/management"
	"github.com/sirupsen/logrus"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func newMeetingSummaryUnitDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(t.TempDir()+"/summary.db?_txlock=immediate"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&dbmodels.MeetingMinutes{}, &dbmodels.MeetingMinutesEntry{}, &dbmodels.SystemSettings{}); err != nil {
		t.Fatal(err)
	}
	ensureMeetingSummarySystemSettingsTable(t, db)
	return db
}

func ensureMeetingSummarySystemSettingsTable(t *testing.T, db *gorm.DB) {
	t.Helper()
	if err := db.Exec(`CREATE TABLE IF NOT EXISTS pnm_system_settings (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		theme TEXT NOT NULL DEFAULT 'light',
		smtp_config TEXT,
		meeting_notes_config TEXT,
		updated_at DATETIME NOT NULL,
		updated_by INTEGER NOT NULL DEFAULT 0
	)`).Error; err != nil {
		t.Fatal(err)
	}
}

func newMeetingSummaryManagementConfig(minutesURL, apiKey string) *config.AppConfig {
	return &config.AppConfig{
		Client: config.ClientInfo{Secret: "test-secret"},
		Insights: &config.InsightsConfig{
			Enabled: true,
			Providers: map[config.ProviderType][]config.ProviderAccount{
				config.ProviderManagementPlatform: {
					{
						ID:          "management-summary",
						Credentials: config.CredentialsConfig{APIKey: apiKey},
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
	}
}

func newMeetingSummaryUnitModel(db *gorm.DB, app *config.AppConfig) *InsightsModel {
	return &InsightsModel{
		ctx:       context.Background(),
		appConfig: app,
		db:        db,
		logger:    logrus.NewEntry(logrus.New()),
	}
}

func TestPrepareMeetingSummaryGeneratorManagementRequestAndMarkdown(t *testing.T) {
	var (
		gotBody  map[string]any
		gotAuth  string
		gotPath  string
		gotCalls atomic.Int32
	)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotCalls.Add(1)
		gotAuth = r.Header.Get("Authorization")
		gotPath = r.URL.Path
		if err := json.NewDecoder(r.Body).Decode(&gotBody); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"code":0,"message":"success","minutes":{"title":"发布会","summary":"- 发布新版本","decisions":"- 确定周五发布","risks":"- 回滚方案需演练"},"todos":[{"content":"完成回归","owner":"张三","due":"周五","priority":1}],"counts":{"todos":1}}`))
	}))
	defer srv.Close()

	db := newMeetingSummaryUnitDB(t)
	model := newMeetingSummaryUnitModel(db, newMeetingSummaryManagementConfig(srv.URL+"/v1/ai/minutes", "secret-key"))
	generator, err := model.prepareMeetingSummaryGenerator(context.Background(), 42)
	require.NoError(t, err)
	content, err := generator(context.Background(), "整场转写文本")
	require.NoError(t, err)

	require.EqualValues(t, 1, gotCalls.Load())
	require.Equal(t, http.MethodPost, "POST")
	require.Equal(t, "/v1/ai/minutes", gotPath)
	require.Equal(t, "Bearer secret-key", gotAuth)
	require.EqualValues(t, 42, gotBody["meetingId"])
	require.Equal(t, "整场转写文本", gotBody["text"])
	_, hasWindowIndex := gotBody["windowIndex"]
	require.False(t, hasWindowIndex, "full-meeting minutes must not reuse a stage window index")
	require.Contains(t, content, "# 发布会")
	require.Contains(t, content, "发布新版本")
	require.Contains(t, content, "确定周五发布")
	require.Contains(t, content, "回滚方案需演练")
	require.Contains(t, content, "完成回归")
	require.True(t, strings.HasPrefix(content, "# "))
}

func TestPrepareMeetingSummaryGeneratorOptionalAPIKey(t *testing.T) {
	var gotAuth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		_, _ = w.Write([]byte(`{"code":0,"minutes":{"title":"发布会","summary":"摘要"}}`))
	}))
	defer srv.Close()

	model := newMeetingSummaryUnitModel(newMeetingSummaryUnitDB(t), newMeetingSummaryManagementConfig(srv.URL, ""))
	generator, err := model.prepareMeetingSummaryGenerator(context.Background(), 7)
	require.NoError(t, err)
	_, err = generator(context.Background(), "转写")
	require.NoError(t, err)
	require.Empty(t, gotAuth)
}

func TestPrepareMeetingSummaryGeneratorUpstreamFailures(t *testing.T) {
	for _, tc := range []struct {
		name     string
		response string
		status   int
		want     error
	}{
		{name: "empty minutes", response: `{"code":0,"minutes":{"title":"","summary":"","decisions":"","risks":""}}`, status: 200, want: ErrSummaryGeneration},
		{name: "empty title", response: `{"code":0,"minutes":{"title":" ","summary":"有内容"}}`, status: 200, want: ErrSummaryGeneration},
		{name: "punctuation only", response: `{"code":0,"minutes":{"title":"标题","summary":"---"}}`, status: 200, want: ErrSummaryGeneration},
		{name: "missing minutes", response: `{"code":0,"message":"success"}`, status: 200, want: ErrSummaryGeneration},
		{name: "upstream error code", response: `{"code":502,"message":"LLM 未配置"}`, status: 200, want: ErrSummaryGeneration},
		{name: "upstream HTTP failure", response: `internal error`, status: http.StatusBadGateway, want: ErrSummaryGeneration},
	} {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tc.status)
				_, _ = w.Write([]byte(tc.response))
			}))
			defer srv.Close()

			model := newMeetingSummaryUnitModel(newMeetingSummaryUnitDB(t), newMeetingSummaryManagementConfig(srv.URL, "secret"))
			generator, err := model.prepareMeetingSummaryGenerator(context.Background(), 9)
			require.NoError(t, err)
			got, err := generator(context.Background(), "不应回显的转写原文")
			require.ErrorIs(t, err, tc.want)
			require.Empty(t, got)
			require.NotContains(t, err.Error(), "不应回显的转写原文")
			require.NotContains(t, err.Error(), "secret")
			require.NotContains(t, err.Error(), srv.URL)
		})
	}
}

func TestPrepareMeetingSummaryGeneratorTimeout(t *testing.T) {
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
		case <-release:
		}
	}))

	db := newMeetingSummaryUnitDB(t)
	model := newMeetingSummaryUnitModel(db, newMeetingSummaryManagementConfig(srv.URL, "secret"))
	ctx, cancel := context.WithTimeout(context.Background(), 80*time.Millisecond)
	defer cancel()
	generator, err := model.prepareMeetingSummaryGenerator(ctx, 11)
	require.NoError(t, err)
	got, err := generator(ctx, "转写")
	require.ErrorIs(t, err, ErrSummaryTimeout)
	require.Empty(t, got)
	close(release)
	srv.Close()
}

func TestRenderBailianMeetingSummaryMarkdown(t *testing.T) {
	got, err := renderBailianMeetingSummary("  ## 要点\n\n- 发布新版本  ")
	require.NoError(t, err)
	require.Equal(t, "## 要点\n\n- 发布新版本", got)

	got, err = renderBailianMeetingSummary("发布新版本")
	require.NoError(t, err)
	require.Equal(t, "# 会议总结\n\n发布新版本", got)

	for _, text := range []string{"", " \n\t", "---\n##"} {
		_, err := renderBailianMeetingSummary(text)
		require.ErrorIs(t, err, ErrSummaryGeneration)
	}
}

func TestRenderManagementMinutesMarkdownValidation(t *testing.T) {
	_, err := renderManagementMinutesMarkdown(nil)
	require.ErrorIs(t, err, ErrSummaryGeneration)
	_, err = renderManagementMinutesMarkdown(&management.MinutesResponse{})
	require.ErrorIs(t, err, ErrSummaryGeneration)
	got, err := renderManagementMinutesMarkdown(&management.MinutesResponse{
		Minutes: &management.MinutesResult{Title: "会议\n标题", Summary: "摘要"},
	})
	require.NoError(t, err)
	require.True(t, strings.HasPrefix(got, "# 会议 标题\n"))
}

func TestMeetingSnapshotTranscriptUsesCutoffAndExcludesCardsAndOldInstances(t *testing.T) {
	db := newMeetingSummaryUnitDB(t)
	require.NoError(t, db.Create(&[]dbmodels.MeetingMinutes{
		{RoomSID: "new-session", RoomID: "room-id", RoomTableID: 42},
		{RoomSID: "old-session", RoomID: "room-id", RoomTableID: 42},
	}).Error)
	seq1, seq2, seq3 := int64(10), int64(20), int64(30)
	start := time.Now().UTC()
	end := start.Add(5 * time.Second)
	nilSeq := (*int64)(nil)
	require.NoError(t, db.Create(&[]dbmodels.MeetingMinutesEntry{
		{RoomSID: "new-session", EntryKey: uuid.NewString(), At: start, AcceptedSeq: &seq1, Text: "第一句。"},
		{RoomSID: "new-session", EntryKey: uuid.NewString(), At: start.Add(1 * time.Second), AcceptedSeq: &seq3, Text: "请求后定稿。"},
		{RoomSID: "new-session", EntryKey: uuid.NewString(), At: start.Add(2 * time.Second), AcceptedSeq: &seq2, Text: "末尾尚未进入小结。"},
		{RoomSID: "new-session", EntryKey: uuid.NewString(), At: start.Add(3 * time.Second), AcceptedSeq: &seq1, End: &end, Text: "阶段小结卡片。"},
		{RoomSID: "new-session", EntryKey: uuid.NewString(), At: start.Add(4 * time.Second), AcceptedSeq: &seq1, Text: "  \n\t "},
		{RoomSID: "new-session", EntryKey: uuid.NewString(), At: start.Add(6 * time.Second), AcceptedSeq: nilSeq, Text: "旧版已归档。"},
		{RoomSID: "old-session", EntryKey: uuid.NewString(), At: start, AcceptedSeq: &seq1, Text: "旧房间实例。"},
	}).Error)

	snapshot := meetingSnapshot{archive: minutesArchive{db: db, roomID: "room-id", tableID: 42, sid: "new-session"}}
	got, err := snapshot.transcript(context.Background(), 20)
	require.NoError(t, err)
	require.Equal(t, "第一句。\n末尾尚未进入小结。\n旧版已归档。", got)
	require.NotContains(t, got, "请求后定稿")
	require.NotContains(t, got, "阶段小结卡片")
	require.NotContains(t, got, "旧房间实例")

	unordered := int64(-1)
	require.NoError(t, db.Create(&dbmodels.MeetingMinutesEntry{
		RoomSID: "new-session", EntryKey: uuid.NewString(), At: start.Add(9 * time.Second), AcceptedSeq: &unordered, Text: "无序。",
	}).Error)
	_, err = snapshot.transcript(context.Background(), 20)
	require.Error(t, err)
}

func TestMeetingSnapshotTranscriptRejectsUnboundedTranscript(t *testing.T) {
	db := newMeetingSummaryUnitDB(t)
	require.NoError(t, db.Create(&dbmodels.MeetingMinutes{RoomSID: "sid", RoomID: "room", RoomTableID: 1}).Error)
	seq := int64(1)
	require.NoError(t, db.Create(&dbmodels.MeetingMinutesEntry{
		RoomSID: "sid", EntryKey: uuid.NewString(), At: time.Now().UTC(), AcceptedSeq: &seq,
		Text: strings.Repeat("长", meetingSummaryMaxBytes),
	}).Error)
	snapshot := meetingSnapshot{archive: minutesArchive{db: db, roomID: "room", tableID: 1, sid: "sid"}}
	got, err := snapshot.transcript(context.Background(), 1)
	require.ErrorIs(t, err, ErrSummaryTooLarge)
	require.Empty(t, got)
}

func TestClassifyMeetingSummaryError(t *testing.T) {
	require.ErrorIs(t, classifyMeetingSummaryError(context.Background(), errors.New("upstream http://10.0.0.1")), ErrSummaryGeneration)
	timeoutErr := errors.New("timeout")
	timeoutCtx, cancel := context.WithDeadline(context.Background(), time.Now().Add(-time.Second))
	defer cancel()
	require.ErrorIs(t, classifyMeetingSummaryError(timeoutCtx, timeoutErr), ErrSummaryTimeout)
	require.ErrorIs(t, classifyMeetingSummaryError(context.Background(), context.DeadlineExceeded), ErrSummaryTimeout)
}
