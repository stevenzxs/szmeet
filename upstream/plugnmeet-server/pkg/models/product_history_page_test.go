package models

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
)

func newHistoryPageTestEnv(t *testing.T) (*ProductHistoryModel, *gorm.DB, *dbmodels.ProductUser, *dbmodels.ProductUser) {
	t.Helper()
	dsn := fmt.Sprintf("file:%s?mode=memory&cache=shared", strings.ReplaceAll(t.Name(), "/", "_"))
	gdb, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{Logger: gormlogger.Default.LogMode(gormlogger.Silent)})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := gdb.AutoMigrate(&dbmodels.ProductUser{}, &dbmodels.ScheduledMeeting{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	createSQLiteRecordingTables(t, gdb)
	host := &dbmodels.ProductUser{Username: "hh1", Email: "hh1@example.com", Role: dbmodels.RoleUser, Status: dbmodels.UserStatusActive}
	other := &dbmodels.ProductUser{Username: "ho1", Email: "ho1@example.com", Role: dbmodels.RoleUser, Status: dbmodels.UserStatusActive}
	for _, u := range []*dbmodels.ProductUser{host, other} {
		if err := gdb.Create(u).Error; err != nil {
			t.Fatalf("create user: %v", err)
		}
	}
	return NewProductHistoryModel(gdb, logrus.New()), gdb, host, other
}

func seedHistoryMeetings(t *testing.T, gdb *gorm.DB, host, other *dbmodels.ProductUser, n int, baseStart time.Time) {
	t.Helper()
	for i := 0; i < n; i++ {
		owner := host
		if i%2 == 1 {
			owner = other
		}
		mtg := &dbmodels.ScheduledMeeting{
			RoomID:          fmt.Sprintf("5000000%02d", i),
			Title:           fmt.Sprintf("历史会-%02d", i),
			HostUserID:      owner.ID,
			HostUsername:    owner.Username,
			StartTime:       baseStart.Add(-time.Duration(i) * time.Hour),
			DurationMinutes: 60,
			Status:          dbmodels.MeetingStatusEnded,
			Kind:            dbmodels.MeetingKindScheduled,
		}
		if err := gdb.Create(mtg).Error; err != nil {
			t.Fatalf("seed history %d: %v", i, err)
		}
	}
}

func TestListHistoryPaginationRecordingFiltersAndOwner(t *testing.T) {
	m, gdb, host, other := newHistoryPageTestEnv(t)
	ctx := context.Background()
	base := time.Now().Add(-30 * 24 * time.Hour).UTC().Truncate(time.Second)
	// 8 for host + 8 for other = 16 total; odd indexes belong to other.
	seedHistoryMeetings(t, gdb, host, other, 16, base)

	// Only the host's 8 rows are visible; total must be the filtered count.
	list, total, page, err := m.ListHistoryPage(ctx, host, false, HistoryListOptions{Paged: true, Page: 1, PageSize: 5})
	if err != nil || total != 8 || page != 1 || len(list) != 5 {
		t.Fatalf("history page 1: err=%v total=%d page=%d len=%d", err, total, page, len(list))
	}
	list, total, page, err = m.ListHistoryPage(ctx, host, false, HistoryListOptions{Paged: true, Page: 99, PageSize: 5})
	if err != nil || total != 8 || page != 2 || len(list) != 3 {
		t.Fatalf("history clamp: err=%v total=%d page=%d len=%d", err, total, page, len(list))
	}
	// host_user_id is selected and mapped for is_owner computation.
	for _, item := range list {
		if item.HostUserID != host.ID {
			t.Fatalf("history item has wrong HostUserID: %+v", item)
		}
	}
	// Ordering: start_time DESC.
	for i := 1; i < len(list); i++ {
		if list[i-1].StartTime.Before(list[i].StartTime) {
			t.Fatalf("history not ordered by start_time DESC: %+v", list)
		}
	}

	// recording=recorded: only rooms with a published recording count.
	if err := gdb.Table((&dbmodels.Recording{}).TableName()).Create(map[string]any{
		"record_id": "h-rec-1", "room_id": "500000000", "file_path": "rec/a.mp4", "published": 1,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := gdb.Table((&dbmodels.Recording{}).TableName()).Create(map[string]any{
		"record_id": "h-rec-2", "room_id": "500000002", "file_path": "rec/b.mp4", "published": 0,
	}).Error; err != nil {
		t.Fatal(err)
	}
	list, total, _, err = m.ListHistoryPage(ctx, host, false, HistoryListOptions{Recording: "recorded", Paged: true, Page: 1, PageSize: 100})
	if err != nil || total != 1 || len(list) != 1 {
		t.Fatalf("recording=recorded: err=%v total=%d len=%d", err, total, len(list))
	}
	if !list[0].HasRecording || list[0].RoomID != "500000000" {
		t.Fatalf("recorded filter wrong item: %+v", list[0])
	}
	// recording=none: everything without a published recording.
	list, total, _, err = m.ListHistoryPage(ctx, host, false, HistoryListOptions{Recording: "none", Paged: true, Page: 1, PageSize: 100})
	if err != nil || total != 7 || len(list) != 7 {
		t.Fatalf("recording=none: err=%v total=%d len=%d", err, total, len(list))
	}
	for _, item := range list {
		if item.HasRecording {
			t.Fatalf("recording=none leaked has_recording=true: %+v", item)
		}
	}
	// recording=all and empty behave identically (no filter).
	for _, rec := range []string{"", "all"} {
		list, total, _, err = m.ListHistoryPage(ctx, host, false, HistoryListOptions{Recording: rec, Paged: true, Page: 1, PageSize: 100})
		if err != nil || total != 8 || len(list) != 8 {
			t.Fatalf("recording=%q: err=%v total=%d len=%d", rec, err, total, len(list))
		}
	}

	// keyword filter on title and room_id.
	list, total, _, err = m.ListHistoryPage(ctx, host, false, HistoryListOptions{Keyword: "历史会-00", Paged: true, Page: 1, PageSize: 10})
	if err != nil || total != 1 || list[0].RoomID != "500000000" {
		t.Fatalf("keyword title: err=%v total=%d list=%+v", err, total, list)
	}
	list, total, _, err = m.ListHistoryPage(ctx, host, false, HistoryListOptions{Keyword: "500000004", Paged: true, Page: 1, PageSize: 10})
	if err != nil || total != 1 || list[0].RoomID != "500000004" {
		t.Fatalf("keyword room_id: err=%v total=%d list=%+v", err, total, list)
	}

	// includeAll sees everyone's meetings with the full filtered total.
	list, total, _, err = m.ListHistoryPage(ctx, host, true, HistoryListOptions{Paged: true, Page: 1, PageSize: 100})
	if err != nil || total != 16 || len(list) != 16 {
		t.Fatalf("includeAll: err=%v total=%d len=%d", err, total, len(list))
	}
	ownerIDs := map[uint64]bool{}
	for _, item := range list {
		ownerIDs[item.HostUserID] = true
	}
	if !ownerIDs[host.ID] || !ownerIDs[other.ID] {
		t.Fatalf("includeAll must contain both owners: %+v", ownerIDs)
	}

	// Unpaged keeps the legacy full-list shape with the true filtered total.
	full, total, page, err := m.ListHistoryPage(ctx, host, false, HistoryListOptions{})
	if err != nil || total != 8 || page != 1 || len(full) != 8 {
		t.Fatalf("unpaged history: err=%v total=%d page=%d len=%d", err, total, page, len(full))
	}
	legacy, err := m.ListHistory(ctx, host, false)
	if err != nil || len(legacy) != 8 {
		t.Fatalf("legacy ListHistory: err=%v len=%d", err, len(legacy))
	}
}

func TestListHistoryIncludesActiveQuickMeeting(t *testing.T) {
	m, gdb, host, _ := newHistoryPageTestEnv(t)
	ctx := context.Background()
	// A quick meeting row created by HandleQuickMeeting is visible in history
	// while active (status set) so the host sees it on the history page.
	quick := &dbmodels.ScheduledMeeting{
		RoomID: "600000001", Title: "快速会议", HostUserID: host.ID, HostUsername: host.Username,
		StartTime: time.Now().UTC().Add(-10 * time.Minute), DurationMinutes: 60,
		Status: dbmodels.MeetingStatusActive, Kind: dbmodels.MeetingKindQuick,
	}
	if err := gdb.Create(quick).Error; err != nil {
		t.Fatal(err)
	}
	list, total, _, err := m.ListHistoryPage(ctx, host, false, HistoryListOptions{})
	if err != nil || total != 1 || len(list) != 1 || list[0].RoomID != quick.RoomID {
		t.Fatalf("quick meeting missing from history: err=%v total=%d list=%+v", err, total, list)
	}
}
