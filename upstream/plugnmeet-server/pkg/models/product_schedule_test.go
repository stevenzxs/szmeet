package models

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
)

func newScheduleTestEnv(t *testing.T) (*ProductScheduleModel, *gorm.DB, *dbmodels.ProductUser, *dbmodels.ProductUser) {
	t.Helper()
	dsn := fmt.Sprintf("file:%s?mode=memory&cache=shared", strings.ReplaceAll(t.Name(), "/", "_"))
	gdb, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{Logger: gormlogger.Default.LogMode(gormlogger.Silent)})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := gdb.AutoMigrate(&dbmodels.ProductUser{}, &dbmodels.ScheduledMeeting{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	host := &dbmodels.ProductUser{Username: "host1", Email: "host1@example.com", Role: dbmodels.RoleUser, Status: dbmodels.UserStatusActive}
	other := &dbmodels.ProductUser{Username: "other1", Email: "other1@example.com", Role: dbmodels.RoleUser, Status: dbmodels.UserStatusActive}
	admin := &dbmodels.ProductUser{Username: "admin1", Email: "admin1@example.com", Role: dbmodels.RoleAdmin, Status: dbmodels.UserStatusActive}
	for _, u := range []*dbmodels.ProductUser{host, other, admin} {
		if err := gdb.Create(u).Error; err != nil {
			t.Fatalf("create user: %v", err)
		}
	}
	return NewProductScheduleModel(gdb, logrus.New()), gdb, host, other
}

func TestProductScheduleCreateAndHashSecrets(t *testing.T) {
	m, gdb, host, other := newScheduleTestEnv(t)
	ctx := context.Background()

	mtg, hostKey, err := m.Schedule(ctx, host, ScheduleInput{
		Title:           "产品周会",
		Nickname:        "主持人",
		StartTime:       time.Now().Add(time.Hour),
		DurationMinutes: 60,
		Password:        "room-pass-123",
	})
	if err != nil {
		t.Fatalf("Schedule failed: %v", err)
	}
	if !regexp.MustCompile(`^\d{9}$`).MatchString(mtg.RoomID) {
		t.Fatalf("expected 9-digit RoomID, got %q", mtg.RoomID)
	}
	if !regexp.MustCompile(`^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$`).MatchString(hostKey) {
		t.Fatalf("unexpected hostKey format %q", hostKey)
	}
	var stored dbmodels.ScheduledMeeting
	if err := gdb.First(&stored, mtg.ID).Error; err != nil {
		t.Fatalf("load meeting: %v", err)
	}
	if stored.HostKeyHash == "" || stored.HostKeyHash == hostKey || stored.PasswordHash == "" || stored.PasswordHash == "room-pass-123" {
		t.Fatalf("secrets must be stored hashed: %+v", stored)
	}
	if stored.Status != dbmodels.MeetingStatusScheduled {
		t.Fatalf("expected scheduled status, got %s", stored.Status)
	}

	mine, err := m.ListScheduled(ctx, host, false)
	if err != nil || len(mine) != 1 {
		t.Fatalf("host list failed: %v len=%d", err, len(mine))
	}
	others, err := m.ListScheduled(ctx, other, false)
	if err != nil || len(others) != 0 {
		t.Fatalf("other user must not see host meetings: %v len=%d", err, len(others))
	}
	all, err := m.ListScheduled(ctx, other, true)
	if err != nil || len(all) != 1 {
		t.Fatalf("includeAll list failed: %v len=%d", err, len(all))
	}

	if err := m.Cancel(ctx, other, mtg.ID); !errors.Is(err, ErrMeetingForbidden) {
		t.Fatalf("expected ErrMeetingForbidden when cancelling others meeting, got %v", err)
	}
	if err := m.Cancel(ctx, host, mtg.ID); err != nil {
		t.Fatalf("host cancel failed: %v", err)
	}
	if err := m.Cancel(ctx, host, mtg.ID); !errors.Is(err, ErrMeetingNotCancellable) {
		t.Fatalf("expected ErrMeetingNotCancellable on second cancel, got %v", err)
	}
}

func TestProductScheduleValidation(t *testing.T) {
	m, _, host, _ := newScheduleTestEnv(t)
	ctx := context.Background()
	cases := []ScheduleInput{
		{Title: "", StartTime: time.Now().Add(time.Hour), DurationMinutes: 60},
		{Title: "过去", StartTime: time.Now().Add(-time.Minute), DurationMinutes: 60},
		{Title: "零时长", StartTime: time.Now().Add(time.Hour), DurationMinutes: 0},
		{Title: "超长", StartTime: time.Now().Add(time.Hour), DurationMinutes: 1441},
	}
	for i, in := range cases {
		if _, _, err := m.Schedule(ctx, host, in); !errors.Is(err, ErrInvalidSchedule) {
			t.Fatalf("case %d: expected ErrInvalidSchedule, got %v", i, err)
		}
	}
}

func TestMarkMeetingEndedOnlyChangesActiveMeeting(t *testing.T) {
	m, gdb, host, _ := newScheduleTestEnv(t)
	active := &dbmodels.ScheduledMeeting{RoomID: "123456789", Title: "active", HostUserID: host.ID, HostUsername: host.Username, StartTime: time.Now(), DurationMinutes: 30, Status: dbmodels.MeetingStatusActive}
	scheduled := &dbmodels.ScheduledMeeting{RoomID: "987654321", Title: "scheduled", HostUserID: host.ID, HostUsername: host.Username, StartTime: time.Now(), DurationMinutes: 30, Status: dbmodels.MeetingStatusScheduled}
	if err := gdb.Create(active).Error; err != nil {
		t.Fatal(err)
	}
	if err := gdb.Create(scheduled).Error; err != nil {
		t.Fatal(err)
	}
	if err := m.MarkEnded(context.Background(), active.RoomID); err != nil {
		t.Fatalf("mark ended: %v", err)
	}
	var gotActive, gotScheduled dbmodels.ScheduledMeeting
	if err := gdb.First(&gotActive, active.ID).Error; err != nil {
		t.Fatal(err)
	}
	if err := gdb.First(&gotScheduled, scheduled.ID).Error; err != nil {
		t.Fatal(err)
	}
	if gotActive.Status != dbmodels.MeetingStatusEnded {
		t.Fatalf("active meeting status = %q, want ended", gotActive.Status)
	}
	if gotScheduled.Status != dbmodels.MeetingStatusScheduled {
		t.Fatalf("unstarted meeting status = %q, want scheduled", gotScheduled.Status)
	}
}
