package models

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/nats-io/nats.go/jetstream"
	"github.com/sirupsen/logrus"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func newHistoryMinutesUnitDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(t.TempDir()+"/history.db?_txlock=immediate"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&dbmodels.ScheduledMeeting{}, &dbmodels.MeetingMinutes{}, &dbmodels.MeetingMinutesEntry{}, &dbmodels.SystemSettings{}))
	require.NoError(t, db.Exec(`CREATE TABLE `+(&dbmodels.RoomInfo{}).TableName()+` (
		id INTEGER PRIMARY KEY,
		roomId TEXT NOT NULL,
		sid TEXT NOT NULL,
		room_title TEXT NOT NULL DEFAULT '',
		created DATETIME,
		ended DATETIME
	)`).Error)
	ensureMeetingSummarySystemSettingsTable(t, db)
	return db
}

func seedHistoryMinutesMetadata(t *testing.T, db *gorm.DB, roomID, sid string, tableID uint64) {
	t.Helper()
	start := time.Date(2026, 12, 28, 5, 36, 0, 0, time.UTC)
	end := time.Date(2026, 12, 28, 6, 1, 0, 0, time.UTC)
	require.NoError(t, db.Exec(
		"INSERT INTO "+(&dbmodels.RoomInfo{}).TableName()+" (id, roomId, sid, room_title, created, ended) VALUES (?, ?, ?, ?, ?, ?)",
		tableID, roomID, sid, "旧标题不应覆盖", start, end,
	).Error)
	require.NoError(t, db.Create(&dbmodels.ScheduledMeeting{
		RoomID: roomID, RoomSID: sid, Title: "合成测试会议：发布与验收",
		HostUserID: 7, HostUsername: "测试主持人", StartTime: start, DurationMinutes: 25,
		Status: dbmodels.MeetingStatusEnded, Kind: dbmodels.MeetingKindQuick,
	}).Error)
}

func newHistoryMinutesProviderModel(t *testing.T, db *gorm.DB, response *string, calls *atomic.Int32, captured ...*string) *InsightsModel {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if calls != nil {
			calls.Add(1)
		}
		var body struct {
			Text string `json:"text"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		if len(captured) > 0 && captured[0] != nil {
			*captured[0] = body.Text
		}
		if response == nil {
			http.Error(w, "upstream error", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(*response))
	}))
	t.Cleanup(srv.Close)
	// Dynamic response via pointer is used by tests that mutate it between attempts.
	if response != nil {
		// Keep server referencing the pointer: re-create closure not possible; handler reads
		// the value at request time above? It dereferences response at call time, so mutations apply.
	}
	app := newMeetingSummaryManagementConfig(srv.URL+"/v1/ai/minutes", "")
	model := &InsightsModel{
		ctx: context.Background(), appConfig: app, db: db,
		logger: logrus.NewEntry(logrus.New()),
	}
	return model
}

const historyProviderSuccess = `{"code":0,"message":"success","minutes":{"title":"上游标题","summary":"早期讨论了降噪耳机采购\n后期讨论了ISO27001审核","decisions":"周五发布 1.0 版本\nISO27001资料仅提供资产清单","risks":"风险X不能写成疑问"},"todos":[{"content":"准备发布说明","owner":"测试主持人","due":"2026-12-30"},{"content":"确认机房设备清单","owner":"","due":"周五","priority":1}]}`

func TestHistoryOnlyLegacyExportPreservesWriterBodies(t *testing.T) {
	db := newHistoryMinutesUnitDB(t)
	const roomID, sid, tableID = "000000173", "legacy-literal-sid", uint64(173)
	seedHistoryMinutesMetadata(t, db, roomID, sid, tableID)
	want := []string{"  开场  \n续行\n\n## 原文标题\n  标题后的正文  ", "？！", "末段\n\n"}
	at := time.Date(2026, 12, 28, 5, 37, 0, 0, time.UTC)
	entries := make([]dbmodels.MeetingMinutesEntry, len(want))
	for i, body := range want {
		entries[i] = dbmodels.MeetingMinutesEntry{At: at.Add(time.Duration(i) * time.Second), SpeakerID: "u-1", Text: body}
	}
	original := renderMinutesMarkdown(entries)
	require.NoError(t, db.Create(&dbmodels.MeetingMinutes{RoomID: roomID, RoomSID: sid, RoomTableID: tableID, Finished: true, Content: original}).Error)
	var calls atomic.Int32
	var analyzed string
	response := historyProviderSuccess
	model := newHistoryMinutesProviderModel(t, db, &response, &calls, &analyzed)
	record, err := loadHistoryMinutesRecord(t.Context(), db, sid)
	require.NoError(t, err)
	record.MinutesContent = "# 会议纪要\n参会：测试甲\n\n## 讨论要点：\n- 原分析\n"
	assertLiteralDiscussion(t, record.CachedDownload(), want)
	require.Zero(t, calls.Load())
	record.MinutesContent = ""
	download, err := model.ResolveHistoryMeetingMinutes(t.Context(), *record)
	require.NoError(t, err)
	assertLiteralDiscussion(t, download, want)
	require.Equal(t, "开场   续行", analyzed)
	require.EqualValues(t, 1, calls.Load())
}

func TestHistoryUnverifiedLegacyExportDoesNotClaimPartialTranscript(t *testing.T) {
	db := newHistoryMinutesUnitDB(t)
	const sid = "legacy-ambiguous-sid"
	const original = "# 会议纪要\n\n## 完整转写（UTC）\n\n未知格式开头\n[05:37:03] u-1: 可识别的片段\n"
	const cached = "# 会议纪要\n\n## 讨论要点：\n- 原分析\n"
	record := HistoryMeetingMinutesRecord{RoomSID: sid, OriginalContent: original, MinutesContent: cached}
	want := "## 讨论内容：\n未记录（无法核实完整旧档转写）\n"
	require.Contains(t, record.CachedDownload(), want)
	require.NoError(t, db.Create(&dbmodels.MeetingMinutes{RoomSID: sid, RoomID: "000000174", RoomTableID: 174, Finished: true, Content: original}).Error)
	response := historyProviderSuccess
	model := newHistoryMinutesProviderModel(t, db, &response, nil)
	loaded, err := loadHistoryMinutesRecord(t.Context(), db, sid)
	require.NoError(t, err)
	download, err := model.ResolveHistoryMeetingMinutes(t.Context(), *loaded)
	require.NoError(t, err)
	require.Contains(t, download, want)
	require.NotContains(t, download, "可识别的片段")
}

func TestCacheUnifiedMeetingMinutesKeepsTranscriptOutOfLogs(t *testing.T) {
	for _, mode := range []string{"info", "slow", "error"} {
		t.Run(mode, func(t *testing.T) {
			var output bytes.Buffer
			level := logger.Info
			if mode == "slow" {
				level = logger.Warn
			} else if mode == "error" {
				level = logger.Error
			}
			var dialector gorm.Dialector = sqlite.Open(t.TempDir() + "/cache.db")
			if dsn := os.Getenv("TEST_MINUTES_MARIADB_DSN"); dsn != "" {
				dialector = mysql.Open(dsn)
			}
			db, err := gorm.Open(dialector, &gorm.Config{Logger: logger.New(log.New(&output, "", 0), logger.Config{LogLevel: level, SlowThreshold: time.Nanosecond})})
			require.NoError(t, err)
			sqlDB, err := db.DB()
			require.NoError(t, err)
			t.Cleanup(func() { _ = sqlDB.Close() })
			require.NoError(t, db.AutoMigrate(&dbmodels.MeetingMinutes{}))
			const marker = "SYNTHETIC_PRIVATE_DISCUSSION_MARKER"
			doc := dbmodels.MeetingMinutes{RoomSID: uuid.NewString(), RoomID: "000000175", RoomTableID: 175, Finished: true}
			require.NoError(t, db.Create(&doc).Error)
			content := "# 会议纪要\n\n## 讨论内容：\n    " + marker + strings.Repeat("完整", 12000) + "\n"
			if mode == "error" {
				require.NoError(t, db.Callback().Update().Before("gorm:update").Register("minutes_test_db_error", func(tx *gorm.DB) {
					tx.Where("missing_test_column = 1")
				}))
			}
			output.Reset()
			got, err := cacheUnifiedMeetingMinutes(db, doc.RoomSID, content)
			require.False(t, strings.Contains(output.String(), marker), "GORM %s trace must omit discussion content", mode)
			if mode == "error" {
				require.ErrorIs(t, err, ErrMinutesUnavailable)
				appLogger := logrus.New()
				appLogger.SetOutput(&output)
				appLogger.WithError(err).Error("failed to process meeting minutes job")
				require.NotContains(t, output.String(), marker)
			} else {
				require.NoError(t, err)
				require.True(t, got == content, "cached Markdown must round-trip byte for byte")
				if db.Dialector.Name() == "mysql" {
					var dataType string
					require.NoError(t, db.Raw("SELECT DATA_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'minutes_content'", doc.TableName()).Scan(&dataType).Error)
					require.Equal(t, "longtext", dataType)
					require.Greater(t, len(got), 65535)
				}
			}
		})
	}
}

func TestHistoryJobFreezesCompleteLongDiscussion(t *testing.T) {
	db := newHistoryMinutesUnitDB(t)
	const roomID, sid, tableID = "000000171", "long-history-sid", uint64(171)
	seedHistoryMinutesMetadata(t, db, roomID, sid, tableID)
	archive := minutesArchive{db, roomID, tableID, sid}
	at := time.Now().UTC()
	want := []string{"首段" + strings.Repeat("甲", 9000), "中段" + strings.Repeat("乙", 9000), "末段" + strings.Repeat("丙", 9000)}
	for _, text := range want {
		require.NoError(t, archive.addFinal(t.Context(), insights.MinutesFinalEvent{At: at, Text: text}))
	}
	require.NoError(t, archive.finish(t.Context()))
	before, err := loadHistoryMinutesRecord(t.Context(), db, sid)
	require.NoError(t, err)
	var calls atomic.Int32
	model := newHistoryMinutesProviderModel(t, db, nil, &calls)
	require.NoError(t, model.StartProcessingMeetingMinutesJob(&insights.MeetingMinutesJobPayload{RoomID: roomID, RoomSID: sid, RoomTableID: tableID}, nil))
	stored, err := loadHistoryMinutesRecord(t.Context(), db, sid)
	require.NoError(t, err)
	require.Equal(t, before.OriginalContent, stored.OriginalContent)
	require.Equal(t, dbmodels.MinutesStatusReady, stored.MinutesStatus)
	assertLiteralDiscussion(t, stored.MinutesContent, want)
	require.Contains(t, stored.MinutesContent, "转写超过 32 KiB 分析输入上限，分析未生成")
	require.NoError(t, archive.addFinal(t.Context(), insights.MinutesFinalEvent{At: at, Text: "生成后迟到的文字"}))
	reader := &InsightsModel{db: db}
	loaded, err := loadHistoryMinutesRecord(t.Context(), db, sid)
	require.NoError(t, err)
	download, err := reader.ResolveHistoryMeetingMinutes(t.Context(), *loaded)
	require.NoError(t, err)
	require.Equal(t, stored.MinutesContent, download)
	require.Zero(t, calls.Load())
}

func TestHistoryReadyCacheUsesOnlyVerifiableArchivedOriginal(t *testing.T) {
	db := newHistoryMinutesUnitDB(t)
	const sid = "old-ready-sid"
	const cached = "# 会议纪要\n主题：合成旧档\n时间：未记录\n参会：未记录\n\n## 讨论要点：\n- 已存摘要\n"
	require.NoError(t, db.Create(&dbmodels.MeetingMinutes{
		RoomSID: sid, RoomID: "000000172", RoomTableID: 172, Finished: true,
		MinutesFormat: 2, MinutesStatus: dbmodels.MinutesStatusReady, MinutesContent: cached,
	}).Error)
	require.NoError(t, db.Create(&dbmodels.MeetingMinutesEntry{
		RoomSID: sid, EntryKey: uuid.NewString(), At: time.Now().UTC(), Text: "当前明细不属于旧快照",
	}).Error)
	var calls atomic.Int32
	model := newHistoryMinutesProviderModel(t, db, nil, &calls)
	record, err := loadHistoryMinutesRecord(t.Context(), db, sid)
	require.NoError(t, err)
	content, err := model.ResolveHistoryMeetingMinutes(t.Context(), *record)
	require.NoError(t, err)
	require.Contains(t, content, "\n## 讨论内容：\n未记录\n\n## 讨论要点：\n- 已存摘要\n")
	require.NotContains(t, content, "当前明细不属于旧快照")
	record.OriginalContent = "# 会议纪要\n\n## 完整转写（UTC）\n\n[05:37:03] 张三(u-1):  原文。  \n"
	content, err = model.ResolveHistoryMeetingMinutes(t.Context(), *record)
	require.NoError(t, err)
	assertLiteralDiscussion(t, content, []string{" 原文。  "})
	require.Contains(t, content, "## 讨论要点：\n- 已存摘要\n")
	require.NotContains(t, content, "当前明细不属于旧快照")
	require.Zero(t, calls.Load())
	stored, err := loadHistoryMinutesRecord(t.Context(), db, sid)
	require.NoError(t, err)
	require.Equal(t, cached, stored.MinutesContent)
	require.Empty(t, stored.OriginalContent)
}

func TestResolveHistoryMinutesConvertsLegacyAndCachesSeparately(t *testing.T) {
	db := newHistoryMinutesUnitDB(t)
	const roomID, sid, tableID = "000000001", "history-sid", uint64(637)
	seedHistoryMinutesMetadata(t, db, roomID, sid, tableID)
	legacy := "# 会议纪要\n\n## 小结 (05:36:00–05:41:00)\n\n旧卡片不应成为转写。\n\n## 完整转写（UTC）\n\n[05:37:03] 张三(u-1): 早期讨论了降噪耳机采购。\n[05:55:00] 李四(u-2): 后期讨论了ISO27001审核与投票助手。\n"
	require.NoError(t, db.Create(&dbmodels.MeetingMinutes{
		RoomSID: sid, RoomID: roomID, RoomTableID: tableID, Finished: true, Content: legacy,
	}).Error)

	var calls atomic.Int32
	response := historyProviderSuccess
	model := newHistoryMinutesProviderModel(t, db, &response, &calls)
	record, err := loadHistoryMinutesRecord(context.Background(), db, sid)
	require.NoError(t, err)
	record.Title = "合成测试会议：发布与验收"

	content, err := model.ResolveHistoryMeetingMinutes(context.Background(), *record)
	require.NoError(t, err)
	require.EqualValues(t, 1, calls.Load())
	require.Equal(t, 1, countLevelOneHeadings(content))
	require.True(t, strings.HasPrefix(content, "# 会议纪要\n"))
	require.Contains(t, content, "主题：合成测试会议：发布与验收\n")
	require.Contains(t, content, "时间：2026-12-28 05:36–06:01（UTC）\n")
	require.Contains(t, content, "参会：张三、李四\n")
	require.Contains(t, content, "## 讨论要点：\n- 早期讨论了降噪耳机采购\n- 后期讨论了ISO27001审核\n")
	require.Contains(t, content, "## ✅ 决议：\n- 周五发布 1.0 版本\n- ISO27001资料仅提供资产清单\n")
	require.Contains(t, content, "## 📌 待办：\n【】准备发布说明｜测试主持人｜2026-12-30\n【】确认机房设备清单｜未记录｜未记录\n")
	require.Contains(t, content, "## ⚠️ 待跟进疑问：\n未记录\n")
	require.NotContains(t, content, "风险X不能写成疑问")
	require.NotContains(t, content, "## 完整转写")
	require.NotContains(t, content, "旧卡片不应成为转写")

	var stored dbmodels.MeetingMinutes
	require.NoError(t, db.First(&stored, "room_sid = ?", sid).Error)
	require.Equal(t, legacy, stored.Content, "original archive text must never be overwritten")
	require.Equal(t, dbmodels.MinutesStatusReady, stored.MinutesStatus)
	require.Equal(t, 2, stored.MinutesFormat)
	require.Equal(t, content, stored.MinutesContent)
	require.NotNil(t, stored.MinutesGeneratedAt)

	// Cached ready output is frozen: a second read must not call the provider.
	record.MinutesStatus = stored.MinutesStatus
	record.MinutesContent = stored.MinutesContent
	again, err := model.ResolveHistoryMeetingMinutes(context.Background(), *record)
	require.NoError(t, err)
	require.Equal(t, content, again)
	require.EqualValues(t, 1, calls.Load())
}

func TestResolveHistoryMinutesUsesArchivedEntriesAndCardsOnlyIsNoMinutes(t *testing.T) {
	db := newHistoryMinutesUnitDB(t)
	const roomID, sid, tableID = "000000002", "entries-sid", uint64(638)
	seedHistoryMinutesMetadata(t, db, roomID, sid, tableID)
	require.NoError(t, db.Create(&dbmodels.MeetingMinutes{
		RoomSID: sid, RoomID: roomID, RoomTableID: tableID, Finished: true,
		Content: "# 会议纪要\n\n## 完整转写（UTC）\n\n[05:37:03] 张三(u-1): 旧转写。\n",
	}).Error)
	require.NoError(t, db.Create(&[]dbmodels.MeetingMinutesEntry{
		{RoomSID: sid, EntryKey: uuid.NewString(), At: time.Now().UTC(), Text: "早期讨论了降噪耳机采购。"},
		{RoomSID: sid, EntryKey: uuid.NewString(), At: time.Now().UTC().Add(time.Second), Text: "后期讨论了ISO27001审核。"},
	}).Error)
	var calls atomic.Int32
	response := historyProviderSuccess
	model := newHistoryMinutesProviderModel(t, db, &response, &calls)
	record, err := loadHistoryMinutesRecord(context.Background(), db, sid)
	require.NoError(t, err)
	content, err := model.ResolveHistoryMeetingMinutes(context.Background(), *record)
	require.NoError(t, err)
	require.Contains(t, content, "## ✅ 决议：")
	assertLiteralDiscussion(t, content, []string{"早期讨论了降噪耳机采购。", "后期讨论了ISO27001审核。"})
	require.NotContains(t, content, "旧转写。")

	// Cards-only legacy archive cannot produce a valid unified document.
	cardsSID := "cards-only-sid"
	require.NoError(t, db.Create(&dbmodels.MeetingMinutes{
		RoomSID: cardsSID, RoomID: "000000003", RoomTableID: 639, Finished: true,
		Content: "# 会议纪要\n\n## 小结 (05:36:00–05:41:00)\n\n只有卡片。\n",
	}).Error)
	cardsRecord, err := loadHistoryMinutesRecord(context.Background(), db, cardsSID)
	require.NoError(t, err)
	_, err = model.ResolveHistoryMeetingMinutes(context.Background(), *cardsRecord)
	require.ErrorIs(t, err, ErrMinutesNotFound)
	require.EqualValues(t, 1, calls.Load(), "cards-only archive must not call provider")
}

func TestResolveHistoryMinutesFailureRetryAndTooLarge(t *testing.T) {
	db := newHistoryMinutesUnitDB(t)
	const roomID, sid, tableID = "000000004", "failure-sid", uint64(640)
	seedHistoryMinutesMetadata(t, db, roomID, sid, tableID)
	legacy := "# 会议纪要\n\n## 完整转写（UTC）\n\n[05:37:03] 张三(u-1): 早期讨论。\n"
	require.NoError(t, db.Create(&dbmodels.MeetingMinutes{
		RoomSID: sid, RoomID: roomID, RoomTableID: tableID, Finished: true, Content: legacy,
	}).Error)
	var calls atomic.Int32
	response := historyProviderSuccess
	model := newHistoryMinutesProviderModel(t, db, nil, &calls)
	record, err := loadHistoryMinutesRecord(context.Background(), db, sid)
	require.NoError(t, err)
	withoutProvider := &InsightsModel{db: db}
	_, err = withoutProvider.ResolveHistoryMeetingMinutes(context.Background(), *record)
	require.ErrorIs(t, err, ErrMinutesUnavailable)
	_, err = model.ResolveHistoryMeetingMinutes(context.Background(), *record)
	require.ErrorIs(t, err, ErrSummaryGeneration)
	require.EqualValues(t, 1, calls.Load())
	var stored dbmodels.MeetingMinutes
	require.NoError(t, db.First(&stored, "room_sid = ?", sid).Error)
	require.Equal(t, legacy, stored.Content)
	require.Empty(t, stored.MinutesContent)
	require.NotEqual(t, dbmodels.MinutesStatusReady, stored.MinutesStatus)
	require.NotEqual(t, dbmodels.MinutesStatusUnavailable, stored.MinutesStatus, "transient provider failure must stay retryable")

	// Point the same model's test server at a good response by starting a new model
	// against a new server for the retry.
	successModel := newHistoryMinutesProviderModel(t, db, &response, &calls)
	content, err := successModel.ResolveHistoryMeetingMinutes(context.Background(), *record)
	require.NoError(t, err)
	require.Contains(t, content, "## ✅ 决议：")

	// Over 32 KiB skips analysis and still caches the complete legacy transcript.
	largeSID := "large-sid"
	largeBodies := []string{"首段" + strings.Repeat("长", 12000), "最后定稿。"}
	largeLegacy := "# 会议纪要\n\n## 完整转写（UTC）\n\n[05:37:03] 张三(u-1): " + largeBodies[0] + "\n[05:37:04] 张三(u-1): " + largeBodies[1] + "\n"
	require.NoError(t, db.Create(&dbmodels.MeetingMinutes{
		RoomSID: largeSID, RoomID: "000000005", RoomTableID: 641, Finished: true,
		Content: largeLegacy,
	}).Error)
	largeRecord, err := loadHistoryMinutesRecord(context.Background(), db, largeSID)
	require.NoError(t, err)
	before := calls.Load()
	content, err = successModel.ResolveHistoryMeetingMinutes(context.Background(), *largeRecord)
	require.NoError(t, err)
	assertLiteralDiscussion(t, content, largeBodies)
	require.Contains(t, content, "转写超过 32 KiB 分析输入上限，分析未生成")
	require.Equal(t, before, calls.Load())
	stored = dbmodels.MeetingMinutes{}
	require.NoError(t, db.First(&stored, "room_sid = ?", largeSID).Error)
	require.Equal(t, dbmodels.MinutesStatusReady, stored.MinutesStatus)
	require.Empty(t, stored.MinutesError)
	require.Equal(t, largeLegacy, stored.Content)
	require.Equal(t, content, stored.MinutesContent)
}

func TestStartProcessingMeetingMinutesJobAsyncIdempotentAndRecovery(t *testing.T) {
	db := newHistoryMinutesUnitDB(t)
	const roomID, sid, tableID = "000000006", "async-sid", uint64(642)
	seedHistoryMinutesMetadata(t, db, roomID, sid, tableID)
	var entries []dbmodels.MeetingMinutesEntry
	start := time.Date(2026, 12, 28, 5, 37, 0, 0, time.UTC)
	facts := []string{
		"早期讨论了三十块钱质量问题",
		"中期讨论了降噪耳机采购与鸡腿擀面",
		"后期讨论了ISO27001审核和机房设备清单以及投票助手",
	}
	for i := 0; i < 340; i++ {
		text := facts[i%len(facts)]
		if i == 339 {
			text = "最后确认ISO27001审核、机房设备清单和投票助手"
		}
		speakerID, speakerName := "u-1", "张三"
		if i%2 == 1 {
			speakerID, speakerName = "u-2", "李四"
		}
		entries = append(entries, dbmodels.MeetingMinutesEntry{
			RoomSID: sid, EntryKey: uuid.NewString(), At: start.Add(time.Duration(i) * 4 * time.Second),
			SpeakerID: speakerID, SpeakerName: speakerName, Text: text,
		})
	}
	require.NoError(t, db.CreateInBatches(entries, 100).Error)
	original := renderMinutesMarkdown(entries)
	require.NoError(t, db.Create(&dbmodels.MeetingMinutes{
		RoomSID: sid, RoomID: roomID, RoomTableID: tableID, Finished: true,
		Content: original, MinutesStatus: dbmodels.MinutesStatusGenerating,
	}).Error)

	var calls atomic.Int32
	var providerText string
	response := historyProviderSuccess
	model := newHistoryMinutesProviderModel(t, db, &response, &calls, &providerText)
	payload := &insights.MeetingMinutesJobPayload{RoomID: roomID, RoomSID: sid, RoomTableID: tableID}
	meta := &jetstream.MsgMetadata{NumDelivered: 1}

	// First attempt fails transiently: status stays generating, no cache, retry works.
	failServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		http.Error(w, "upstream down", http.StatusInternalServerError)
	}))
	t.Cleanup(failServer.Close)
	provider := &InsightsModel{
		ctx: context.Background(), appConfig: newMeetingSummaryManagementConfig(failServer.URL+"/v1/ai/minutes", ""),
		db: db, logger: logrus.NewEntry(logrus.New()),
	}
	err := provider.StartProcessingMeetingMinutesJob(payload, meta)
	require.Error(t, err)
	require.False(t, errors.Is(err, insights.ErrMeetingMinutesJobTerminal))
	var stored dbmodels.MeetingMinutes
	require.NoError(t, db.First(&stored, "room_sid = ?", sid).Error)
	require.Equal(t, dbmodels.MinutesStatusGenerating, stored.MinutesStatus)
	require.Empty(t, stored.MinutesContent)

	// Second attempt succeeds; cache is frozen and original archive is untouched.
	require.NoError(t, model.StartProcessingMeetingMinutesJob(payload, &jetstream.MsgMetadata{NumDelivered: 2}))
	require.NoError(t, db.First(&stored, "room_sid = ?", sid).Error)
	require.Equal(t, dbmodels.MinutesStatusReady, stored.MinutesStatus)
	require.Equal(t, 2, stored.MinutesFormat)
	require.Equal(t, original, stored.Content)
	require.Contains(t, stored.MinutesContent, "## ✅ 决议：\n- 周五发布 1.0 版本\n")
	require.Contains(t, stored.MinutesContent, "ISO27001资料仅提供资产清单")
	require.Contains(t, stored.MinutesContent, "主题：合成测试会议：发布与验收\n")
	require.Contains(t, stored.MinutesContent, "参会：张三、李四\n")
	require.NotContains(t, stored.MinutesContent, "风险X不能写成疑问")
	require.Contains(t, providerText, "早期讨论了三十块钱质量问题")
	require.Contains(t, providerText, "中期讨论了降噪耳机采购与鸡腿擀面")
	require.Contains(t, providerText, "最后确认ISO27001审核、机房设备清单和投票助手")
	require.Equal(t, strings.Join(sliceTexts(entries), "\n"), providerText)
	before := calls.Load()
	require.NoError(t, model.StartProcessingMeetingMinutesJob(payload, &jetstream.MsgMetadata{NumDelivered: 1}))
	require.Equal(t, before, calls.Load(), "duplicate delivery must be an idempotent no-op")

	// Terminal failure after MaxDeliver marks the archive unavailable.
	failSID := "async-terminal-sid"
	require.NoError(t, db.Create(&dbmodels.MeetingMinutes{
		RoomSID: failSID, RoomID: "000000007", RoomTableID: 643, Finished: true,
		Content:       "# 会议纪要\n\n## 完整转写（UTC）\n\n[05:37:03] 张三(u-1): 最后确认ISO27001。\n",
		MinutesStatus: dbmodels.MinutesStatusGenerating,
	}).Error)
	failPayload := &insights.MeetingMinutesJobPayload{RoomID: "000000007", RoomSID: failSID, RoomTableID: 643}
	err = provider.StartProcessingMeetingMinutesJob(failPayload, &jetstream.MsgMetadata{NumDelivered: insights.MeetingMinutesJobMaxDeliverNum})
	require.ErrorIs(t, err, insights.ErrMeetingMinutesJobTerminal)
	stored = dbmodels.MeetingMinutes{}
	require.NoError(t, db.First(&stored, "room_sid = ?", failSID).Error)
	require.Equal(t, dbmodels.MinutesStatusUnavailable, stored.MinutesStatus)
	require.Equal(t, dbmodels.MinutesErrorProviderFailed, stored.MinutesError)
	require.Empty(t, stored.MinutesContent)
	_, err = model.ResolveHistoryMeetingMinutes(context.Background(), HistoryMeetingMinutesRecord{
		RoomSID: failSID, Finished: true, MinutesStatus: stored.MinutesStatus, MinutesError: stored.MinutesError,
	})
	require.ErrorIs(t, err, ErrMinutesUnavailable)

	// An over-budget legacy archive becomes ready without calling the provider.
	largeSID := "async-large-sid"
	largeBodies := []string{"首段" + strings.Repeat("长", 12000), "最后定稿。"}
	largeLegacy := "# 会议纪要\n\n## 完整转写（UTC）\n\n[05:37:03] 张三(u-1): " + largeBodies[0] + "\n[05:37:04] 张三(u-1): " + largeBodies[1] + "\n"
	require.NoError(t, db.Create(&dbmodels.MeetingMinutes{
		RoomSID: largeSID, RoomID: "000000008", RoomTableID: 644, Finished: true,
		Content:       largeLegacy,
		MinutesStatus: dbmodels.MinutesStatusGenerating,
	}).Error)
	before = calls.Load()
	err = model.StartProcessingMeetingMinutesJob(&insights.MeetingMinutesJobPayload{RoomID: "000000008", RoomSID: largeSID, RoomTableID: 644}, meta)
	require.NoError(t, err)
	require.Equal(t, before, calls.Load())
	stored = dbmodels.MeetingMinutes{}
	require.NoError(t, db.First(&stored, "room_sid = ?", largeSID).Error)
	require.Equal(t, dbmodels.MinutesStatusReady, stored.MinutesStatus)
	require.Empty(t, stored.MinutesError)
	require.Equal(t, largeLegacy, stored.Content)
	assertLiteralDiscussion(t, stored.MinutesContent, largeBodies)
	require.Contains(t, stored.MinutesContent, "转写超过 32 KiB 分析输入上限，分析未生成")
}

func sliceTexts(entries []dbmodels.MeetingMinutesEntry) []string {
	out := make([]string, len(entries))
	for i, entry := range entries {
		out[i] = entry.Text
	}
	return out
}

func TestResolveMinutesAvailabilityConsistency(t *testing.T) {
	finalRecord := HistoryMeetingMinutesRecord{Finished: true, OriginalContent: "# 会议纪要\n\n## 完整转写（UTC）\n\n[05:37:03] 张三(u-1): 内容。\n"}
	got := resolveMinutesAvailability(&finalRecord, false)
	require.Equal(t, dbmodels.MinutesStatusReady, got.Status)
	require.True(t, got.HasMinutes)

	cardsOnly := HistoryMeetingMinutesRecord{Finished: true, OriginalContent: "# 会议纪要\n\n## 小结 (05:36:00–05:41:00)\n\n只有卡片。\n"}
	got = resolveMinutesAvailability(&cardsOnly, false)
	require.Equal(t, "none", got.Status)
	require.False(t, got.HasMinutes)

	generating := HistoryMeetingMinutesRecord{Finished: true, MinutesStatus: dbmodels.MinutesStatusGenerating}
	got = resolveMinutesAvailability(&generating, true)
	require.Equal(t, dbmodels.MinutesStatusGenerating, got.Status)
	require.False(t, got.HasMinutes)

	unavailable := HistoryMeetingMinutesRecord{Finished: true, MinutesStatus: dbmodels.MinutesStatusUnavailable, MinutesError: dbmodels.MinutesErrorTooLarge}
	got = resolveMinutesAvailability(&unavailable, true)
	require.Equal(t, dbmodels.MinutesStatusUnavailable, got.Status)
	require.False(t, got.HasMinutes)
	require.Equal(t, dbmodels.MinutesErrorTooLarge, got.ErrorCode)

	ready := HistoryMeetingMinutesRecord{Finished: true, MinutesStatus: dbmodels.MinutesStatusReady, MinutesContent: "# 会议纪要\n\n## ✅ 决议：\n- x"}
	got = resolveMinutesAvailability(&ready, false)
	require.Equal(t, dbmodels.MinutesStatusReady, got.Status)
	require.True(t, got.HasMinutes)
}

func TestArchiveCardsOnlyFinalizationStaysNoMinutes(t *testing.T) {
	db := newHistoryMinutesUnitDB(t)
	archive := minutesArchive{db: db, roomID: "000000009", tableID: 645, sid: "cards-only-new"}
	require.NoError(t, archive.addCard(context.Background(), MinutesCard{
		ID: uuid.NewString(), Seq: 1, Text: "只有阶段小结卡片", StartTime: time.Now().UTC(), EndTime: time.Now().UTC().Add(time.Minute),
	}))
	require.NoError(t, archive.finish(context.Background()))
	var doc dbmodels.MeetingMinutes
	require.NoError(t, db.First(&doc, "room_sid = ?", "cards-only-new").Error)
	require.True(t, doc.Finished)
	require.Equal(t, dbmodels.MinutesStatusNone, doc.MinutesStatus)
	require.Contains(t, doc.Content, "## 小结")
	avail := resolveMinutesAvailability(&HistoryMeetingMinutesRecord{
		Finished: doc.Finished, OriginalContent: doc.Content,
	}, false)
	require.Equal(t, "none", avail.Status)
	require.False(t, avail.HasMinutes)
}
