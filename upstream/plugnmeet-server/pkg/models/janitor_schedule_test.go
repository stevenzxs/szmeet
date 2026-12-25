package models

import (
	"context"
	"errors"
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

func newJanitorScheduleTestEnv(t *testing.T) (*JanitorModel, *gorm.DB) {
	t.Helper()
	dsn := fmt.Sprintf("file:%s?mode=memory&cache=shared", strings.ReplaceAll(t.Name(), "/", "_"))
	gdb, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{Logger: gormlogger.Default.LogMode(gormlogger.Silent)})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := gdb.AutoMigrate(&dbmodels.ScheduledMeeting{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	logger := logrus.New()
	logger.SetLevel(logrus.PanicLevel)
	return &JanitorModel{db: gdb, ctx: context.Background(), logger: logger.WithField("model", "janitor")}, gdb
}

func TestScheduledMeetingExpiredBoundary(t *testing.T) {
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC)
	mtg := dbmodels.ScheduledMeeting{StartTime: now.Add(-time.Hour), DurationMinutes: 60}
	// Exactly at the boundary (start+duration == now) is expired.
	if !scheduledMeetingExpired(mtg, now) {
		t.Fatal("meeting ending exactly at now must be expired")
	}
	// One second before the end is not expired.
	if scheduledMeetingExpired(mtg, now.Add(-time.Second)) {
		t.Fatal("meeting one second before its end must not be expired")
	}
	// One second after is expired.
	if !scheduledMeetingExpired(mtg, now.Add(time.Second)) {
		t.Fatal("meeting one second after its end must be expired")
	}
	// start_time in a non-UTC location is compared correctly in UTC.
	loc := time.FixedZone("UTC+8", 8*3600)
	mtgLocal := dbmodels.ScheduledMeeting{StartTime: now.In(loc).Add(-time.Hour), DurationMinutes: 60}
	if !scheduledMeetingExpired(mtgLocal, now) {
		t.Fatal("timezone-shifted start_time must compare correctly in UTC")
	}
}

func statusByRoomID(t *testing.T, gdb *gorm.DB, roomID string) string {
	t.Helper()
	var mtg dbmodels.ScheduledMeeting
	if err := gdb.Where("room_id = ?", roomID).First(&mtg).Error; err != nil {
		t.Fatalf("load meeting %s: %v", roomID, err)
	}
	return mtg.Status
}

func TestExpireScheduledMeetingsStateTransitions(t *testing.T) {
	m, gdb := newJanitorScheduleTestEnv(t)
	now := time.Now().UTC().Truncate(time.Second)
	past := now.Add(-2 * time.Hour)

	seed := []dbmodels.ScheduledMeeting{
		{RoomID: "700000001", Title: "过期未开始", StartTime: past, DurationMinutes: 30, Status: dbmodels.MeetingStatusScheduled, Kind: dbmodels.MeetingKindScheduled},
		{RoomID: "700000002", Title: "过期进行中", StartTime: past, DurationMinutes: 30, Status: dbmodels.MeetingStatusActive, Kind: dbmodels.MeetingKindScheduled},
		{RoomID: "700000003", Title: "已取消", StartTime: past, DurationMinutes: 30, Status: dbmodels.MeetingStatusCancelled, Kind: dbmodels.MeetingKindScheduled},
		{RoomID: "700000004", Title: "未到期", StartTime: now.Add(time.Hour), DurationMinutes: 30, Status: dbmodels.MeetingStatusScheduled, Kind: dbmodels.MeetingKindScheduled},
		{RoomID: "700000005", Title: "快速会议不误杀", StartTime: past, DurationMinutes: 60, Status: dbmodels.MeetingStatusActive, Kind: dbmodels.MeetingKindQuick},
		{RoomID: "700000006", Title: "结束房间失败", StartTime: past, DurationMinutes: 30, Status: dbmodels.MeetingStatusActive, Kind: dbmodels.MeetingKindScheduled},
	}
	for i := range seed {
		if err := gdb.Create(&seed[i]).Error; err != nil {
			t.Fatal(err)
		}
	}

	runningRooms := map[string]bool{"700000002": true, "700000006": true}
	endCalls := map[string]int{}
	isActive := func(roomID string) bool { return runningRooms[roomID] }
	endRoom := func(_ context.Context, roomID string) (bool, string, error) {
		endCalls[roomID]++
		if roomID == "700000006" {
			return false, "room still has users", errors.New("end failed")
		}
		delete(runningRooms, roomID)
		return true, "", nil
	}

	m.expireScheduledMeetings(isActive, endRoom, now)

	if got := statusByRoomID(t, gdb, "700000001"); got != dbmodels.MeetingStatusEnded {
		t.Fatalf("expired never-started meeting: status=%q", got)
	}
	if got := statusByRoomID(t, gdb, "700000002"); got != dbmodels.MeetingStatusEnded {
		t.Fatalf("expired running meeting must be ended after EndRoom: status=%q", got)
	}
	if endCalls["700000002"] != 1 {
		t.Fatalf("EndRoom must be called exactly once for the running expired meeting, got %d", endCalls["700000002"])
	}
	if got := statusByRoomID(t, gdb, "700000003"); got != dbmodels.MeetingStatusCancelled {
		t.Fatalf("cancelled meeting must stay cancelled: status=%q", got)
	}
	if got := statusByRoomID(t, gdb, "700000004"); got != dbmodels.MeetingStatusScheduled {
		t.Fatalf("unexpired meeting must stay scheduled: status=%q", got)
	}
	if got := statusByRoomID(t, gdb, "700000005"); got != dbmodels.MeetingStatusActive {
		t.Fatalf("quick meeting must stay active (no duration kill): status=%q", got)
	}
	if got := statusByRoomID(t, gdb, "700000006"); got != dbmodels.MeetingStatusActive {
		t.Fatalf("meeting whose EndRoom failed must stay active for retry: status=%q", got)
	}
}

func TestExpireScheduledMeetingsRetriesAfterFailedEndRoom(t *testing.T) {
	m, gdb := newJanitorScheduleTestEnv(t)
	now := time.Now().UTC().Truncate(time.Second)
	mtg := dbmodels.ScheduledMeeting{RoomID: "700000010", Title: "重试成功", StartTime: now.Add(-time.Hour), DurationMinutes: 30, Status: dbmodels.MeetingStatusActive, Kind: dbmodels.MeetingKindScheduled}
	if err := gdb.Create(&mtg).Error; err != nil {
		t.Fatal(err)
	}
	running := true
	isActive := func(string) bool { return running }
	failOnce := true
	endRoom := func(_ context.Context, _ string) (bool, string, error) {
		if failOnce {
			failOnce = false
			return false, "boom", errors.New("boom")
		}
		running = false
		return true, "", nil
	}
	m.expireScheduledMeetings(isActive, endRoom, now)
	if got := statusByRoomID(t, gdb, "700000010"); got != dbmodels.MeetingStatusActive {
		t.Fatalf("after failed end the meeting must remain active: %q", got)
	}
	m.expireScheduledMeetings(isActive, endRoom, now)
	if got := statusByRoomID(t, gdb, "700000010"); got != dbmodels.MeetingStatusEnded {
		t.Fatalf("after retry the meeting must be ended: %q", got)
	}
}

func TestExpireScheduledMeetingsSkipsStatusUpdateWhileRoomStillTearingDown(t *testing.T) {
	m, gdb := newJanitorScheduleTestEnv(t)
	now := time.Now().UTC().Truncate(time.Second)
	mtg := dbmodels.ScheduledMeeting{RoomID: "700000020", Title: "房间收尾中", StartTime: now.Add(-time.Hour), DurationMinutes: 30, Status: dbmodels.MeetingStatusActive, Kind: dbmodels.MeetingKindScheduled}
	if err := gdb.Create(&mtg).Error; err != nil {
		t.Fatal(err)
	}
	// Room keeps reporting active even after a successful EndRoom: the status
	// transition must wait for the next round.
	isActive := func(string) bool { return true }
	endRoom := func(_ context.Context, _ string) (bool, string, error) { return true, "", nil }
	m.expireScheduledMeetings(isActive, endRoom, now)
	if got := statusByRoomID(t, gdb, "700000020"); got != dbmodels.MeetingStatusActive {
		t.Fatalf("status must not flip while the room is still running: %q", got)
	}
}
