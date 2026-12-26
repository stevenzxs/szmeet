package models

import (
	"context"
	"testing"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
)

func createSQLiteRecordingTables(t *testing.T, gdb *gorm.DB) {
	t.Helper()
	if err := gdb.AutoMigrate(&dbmodels.MeetingMinutes{}); err != nil {
		t.Fatal(err)
	}
	for _, ddl := range []string{
		`CREATE TABLE ` + (&dbmodels.Recording{}).TableName() + ` (id INTEGER PRIMARY KEY AUTOINCREMENT, record_id TEXT, room_id TEXT, file_path TEXT, published INTEGER DEFAULT 1, size TEXT, created DATETIME DEFAULT CURRENT_TIMESTAMP)`,
		`CREATE TABLE ` + (&dbmodels.RoomArtifact{}).TableName() + ` (id INTEGER PRIMARY KEY AUTOINCREMENT, artifact_id TEXT, room_id TEXT, type TEXT, created DATETIME DEFAULT CURRENT_TIMESTAMP)`,
	} {
		if err := gdb.Exec(ddl).Error; err != nil {
			t.Fatalf("create sqlite recording table: %v", err)
		}
	}
}

func TestProductHistoryList(t *testing.T) {
	dsn := "file:TestProductHistoryList?mode=memory&cache=shared"
	gdb, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{Logger: gormlogger.Default.LogMode(gormlogger.Silent)})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := gdb.AutoMigrate(&dbmodels.ProductUser{}, &dbmodels.ScheduledMeeting{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	createSQLiteRecordingTables(t, gdb)
	host := &dbmodels.ProductUser{Username: "histhost", Email: "h@example.com", Role: dbmodels.RoleUser, Status: dbmodels.UserStatusActive}
	other := &dbmodels.ProductUser{Username: "histother", Email: "o@example.com", Role: dbmodels.RoleUser, Status: dbmodels.UserStatusActive}
	gdb.Create(host)
	gdb.Create(other)

	start := time.Now().Add(-2 * time.Hour).UTC().Truncate(time.Second)
	gdb.Create(&dbmodels.ScheduledMeeting{
		RoomID: "111222333", Title: "已结束会议", HostUserID: host.ID, HostUsername: host.Username,
		StartTime: start, DurationMinutes: 90, Status: dbmodels.MeetingStatusEnded,
	})
	gdb.Create(&dbmodels.ScheduledMeeting{
		RoomID: "444555666", Title: "他人会议", HostUserID: other.ID, HostUsername: other.Username,
		StartTime: start, DurationMinutes: 30, Status: dbmodels.MeetingStatusEnded,
	})
	for _, rec := range []map[string]any{
		{"record_id": "rec-1", "room_id": "111222333", "file_path": "rec/1.mp4", "published": 1, "size": "1024"},
		{"record_id": "rec-2", "room_id": "444555666", "file_path": "rec/2.mp4", "published": 0, "size": "1024"},
	} {
		if err := gdb.Table((&dbmodels.Recording{}).TableName()).Create(rec).Error; err != nil {
			t.Fatalf("insert recording: %v", err)
		}
	}

	m := NewProductHistoryModel(gdb, logrus.New())
	list, err := m.ListHistory(context.Background(), host, false)
	if err != nil || len(list) != 1 {
		t.Fatalf("ListHistory failed: %v len=%d", err, len(list))
	}
	item := list[0]
	if item.RoomID != "111222333" || !item.HasRecording {
		t.Fatalf("unexpected history item: %+v", item)
	}
	if item.EndTime.Sub(item.StartTime) != 90*time.Minute {
		t.Fatalf("expected 90m duration, got %v", item.EndTime.Sub(item.StartTime))
	}
	all, err := m.ListHistory(context.Background(), other, true)
	if err != nil || len(all) != 2 {
		t.Fatalf("admin history failed: %v len=%d", err, len(all))
	}
	for _, it := range all {
		if it.RoomID == "444555666" && it.HasRecording {
			t.Fatalf("unpublished recording must not set has_recording=true: %+v", it)
		}
	}
}
