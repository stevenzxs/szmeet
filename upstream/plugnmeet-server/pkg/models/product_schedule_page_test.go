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

func newSchedulePageTestEnv(t *testing.T) (*ProductScheduleModel, *gorm.DB, *dbmodels.ProductUser) {
	t.Helper()
	dsn := fmt.Sprintf("file:%s?mode=memory&cache=shared", strings.ReplaceAll(t.Name(), "/", "_"))
	gdb, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{Logger: gormlogger.Default.LogMode(gormlogger.Silent)})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := gdb.AutoMigrate(&dbmodels.ProductUser{}, &dbmodels.ScheduledMeeting{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	host := &dbmodels.ProductUser{Username: "pagehost", Email: "pagehost@example.com", Role: dbmodels.RoleUser, Status: dbmodels.UserStatusActive}
	if err := gdb.Create(host).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}
	return NewProductScheduleModel(gdb, logrus.New()), gdb, host
}

func seedScheduledMeetings(t *testing.T, gdb *gorm.DB, host *dbmodels.ProductUser, n int, baseStart time.Time) {
	t.Helper()
	for i := 0; i < n; i++ {
		mtg := &dbmodels.ScheduledMeeting{
			RoomID:          fmt.Sprintf("1000000%02d", i),
			Title:           fmt.Sprintf("周会-%02d", i),
			HostUserID:      host.ID,
			HostUsername:    host.Username,
			StartTime:       baseStart.Add(time.Duration(i) * time.Hour),
			DurationMinutes: 45,
			Status:          dbmodels.MeetingStatusScheduled,
			Kind:            dbmodels.MeetingKindScheduled,
		}
		if err := gdb.Create(mtg).Error; err != nil {
			t.Fatalf("seed meeting %d: %v", i, err)
		}
	}
}

func TestListScheduledPaginationAndClamp(t *testing.T) {
	m, gdb, host := newSchedulePageTestEnv(t)
	ctx := context.Background()
	base := time.Now().Add(time.Hour).UTC().Truncate(time.Second)
	seedScheduledMeetings(t, gdb, host, 25, base)

	// page_size=10: page 1 and page 3 (last, partial).
	list, total, page, err := m.ListScheduledPage(ctx, host, false, ScheduledListOptions{Paged: true, Page: 1, PageSize: 10})
	if err != nil || total != 25 || page != 1 || len(list) != 10 {
		t.Fatalf("page 1: err=%v total=%d page=%d len=%d", err, total, page, len(list))
	}
	list, total, page, err = m.ListScheduledPage(ctx, host, false, ScheduledListOptions{Paged: true, Page: 3, PageSize: 10})
	if err != nil || total != 25 || page != 3 || len(list) != 5 {
		t.Fatalf("page 3: err=%v total=%d page=%d len=%d", err, total, page, len(list))
	}
	// Out-of-range page clamps to the last page and reports it.
	list, total, page, err = m.ListScheduledPage(ctx, host, false, ScheduledListOptions{Paged: true, Page: 99, PageSize: 10})
	if err != nil || total != 25 || page != 3 || len(list) != 5 {
		t.Fatalf("clamped page: err=%v total=%d page=%d len=%d", err, total, page, len(list))
	}
	// page < 1 normalizes to 1.
	_, _, page, err = m.ListScheduledPage(ctx, host, false, ScheduledListOptions{Paged: true, Page: -5, PageSize: 10})
	if err != nil || page != 1 {
		t.Fatalf("negative page: err=%v page=%d", err, page)
	}
	// Ordering is stable: start_time ASC with id ASC tiebreak.
	for i := 1; i < len(list); i++ {
		if list[i-1].StartTime.After(list[i].StartTime) {
			t.Fatalf("list not ordered by start_time ASC: %+v", list)
		}
	}
	// Unpaged keeps the legacy full-list behavior with the true total.
	full, total, page, err := m.ListScheduledPage(ctx, host, false, ScheduledListOptions{})
	if err != nil || total != 25 || page != 1 || len(full) != 25 {
		t.Fatalf("unpaged full list: err=%v total=%d page=%d len=%d", err, total, page, len(full))
	}
	// Legacy wrapper still compiles/behaves.
	legacy, err := m.ListScheduled(ctx, host, false)
	if err != nil || len(legacy) != 25 {
		t.Fatalf("legacy ListScheduled: err=%v len=%d", err, len(legacy))
	}
}

func TestListScheduledFilters(t *testing.T) {
	m, gdb, host := newSchedulePageTestEnv(t)
	ctx := context.Background()
	base := time.Now().Add(2 * time.Hour).UTC().Truncate(time.Second)
	seedScheduledMeetings(t, gdb, host, 10, base)
	// Two ended meetings with distinctive titles.
	for i, title := range []string{"复盘-special", "普通结束会"} {
		mtg := &dbmodels.ScheduledMeeting{
			RoomID:          fmt.Sprintf("20000000%d", i),
			Title:           title,
			HostUserID:      host.ID,
			HostUsername:    host.Username,
			StartTime:       base.Add(-48 * time.Hour),
			DurationMinutes: 30,
			Status:          dbmodels.MeetingStatusEnded,
			Kind:            dbmodels.MeetingKindScheduled,
		}
		if err := gdb.Create(mtg).Error; err != nil {
			t.Fatal(err)
		}
	}

	// keyword matches title (total reflects the filter). The ended meeting
	// only belongs to the status=ended subset, so the filter combines there.
	list, total, _, err := m.ListScheduledPage(ctx, host, false, ScheduledListOptions{Keyword: "special", Status: "ended", Paged: true, Page: 1, PageSize: 10})
	if err != nil || total != 1 || len(list) != 1 || list[0].Title != "复盘-special" {
		t.Fatalf("keyword title filter: err=%v total=%d list=%+v", err, total, list)
	}
	// keyword matches room_id.
	list, total, _, err = m.ListScheduledPage(ctx, host, false, ScheduledListOptions{Keyword: "200000000", Status: "ended", Paged: true, Page: 1, PageSize: 10})
	if err != nil || total != 1 || len(list) != 1 || list[0].RoomID != "200000000" {
		t.Fatalf("keyword room_id filter: err=%v total=%d list=%+v", err, total, list)
	}
	// status=ended returns only the ended set, including the exact total.
	list, total, _, err = m.ListScheduledPage(ctx, host, false, ScheduledListOptions{Status: "ended", Paged: true, Page: 1, PageSize: 100})
	if err != nil || total != 2 || len(list) != 2 {
		t.Fatalf("status=ended filter: err=%v total=%d len=%d", err, total, len(list))
	}
	for _, item := range list {
		if item.Status != dbmodels.MeetingStatusEnded && item.Status != dbmodels.MeetingStatusCancelled {
			t.Fatalf("status=ended leaked wrong status: %+v", item)
		}
	}
	// status=upcoming and all keep the default active set.
	for _, st := range []string{"", "all", "upcoming"} {
		list, total, _, err = m.ListScheduledPage(ctx, host, false, ScheduledListOptions{Status: st, Paged: true, Page: 1, PageSize: 100})
		if err != nil || total != 10 || len(list) != 10 {
			t.Fatalf("status=%q filter: err=%v total=%d len=%d", st, err, total, len(list))
		}
	}
}

func TestListScheduledExcludesQuickMeetings(t *testing.T) {
	m, gdb, host := newSchedulePageTestEnv(t)
	ctx := context.Background()
	base := time.Now().Add(time.Hour).UTC().Truncate(time.Second)
	seedScheduledMeetings(t, gdb, host, 5, base)
	// A quick meeting row (as RecordQuickMeeting would create) must never
	// appear in the scheduled list, regardless of status.
	quick := &dbmodels.ScheduledMeeting{
		RoomID:          "300000001", Title: "快速会议", HostUserID: host.ID, HostUsername: host.Username,
		StartTime: base.Add(-30 * time.Minute), DurationMinutes: 60, Status: dbmodels.MeetingStatusActive,
		Kind: dbmodels.MeetingKindQuick,
	}
	if err := gdb.Create(quick).Error; err != nil {
		t.Fatal(err)
	}
	list, total, _, err := m.ListScheduledPage(ctx, host, false, ScheduledListOptions{Paged: true, Page: 1, PageSize: 100})
	if err != nil || total != 5 || len(list) != 5 {
		t.Fatalf("quick meeting leaked into scheduled list: err=%v total=%d len=%d", err, total, len(list))
	}
	for _, item := range list {
		if item.RoomID == quick.RoomID {
			t.Fatalf("quick meeting %s must not appear in scheduled list", quick.RoomID)
		}
	}
	// Also excluded from the ended/upcoming status subsets.
	list, _, _, err = m.ListScheduledPage(ctx, host, false, ScheduledListOptions{Status: "ended", Paged: true, Page: 1, PageSize: 100})
	if err != nil || len(list) != 0 {
		t.Fatalf("quick meeting leaked into ended subset: err=%v len=%d", err, len(list))
	}
}

func TestRecordQuickMeetingPersistsHistoryRow(t *testing.T) {
	m, gdb, host := newSchedulePageTestEnv(t)
	ctx := context.Background()
	if err := m.RecordQuickMeeting(ctx, host, "400000001", "我的快速会议", "主持人昵称"); err != nil {
		t.Fatalf("RecordQuickMeeting: %v", err)
	}
	var stored dbmodels.ScheduledMeeting
	if err := gdb.Where("room_id = ?", "400000001").First(&stored).Error; err != nil {
		t.Fatalf("quick meeting row missing: %v", err)
	}
	if stored.Kind != dbmodels.MeetingKindQuick || stored.Status != dbmodels.MeetingStatusActive {
		t.Fatalf("unexpected quick row: %+v", stored)
	}
	if stored.HostUserID != host.ID || stored.Title != "我的快速会议" || stored.Nickname != "主持人昵称" {
		t.Fatalf("quick row fields wrong: %+v", stored)
	}
	if stored.DurationMinutes != 60 || stored.PasswordHash != "" {
		t.Fatalf("quick row defaults wrong: %+v", stored)
	}
}
