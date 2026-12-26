package models

import (
	"context"
	"database/sql/driver"
	"strings"
	"testing"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/sirupsen/logrus"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestMinutesArchiveRetriesARejectedWrite(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(t.TempDir()+"/minutes.db?_txlock=immediate"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&dbmodels.MeetingMinutes{}, &dbmodels.MeetingMinutesEntry{}); err != nil {
		t.Fatal(err)
	}
	failed := false
	if err := db.Callback().Create().After("gorm:create").Register("test:reject_first_entry", func(tx *gorm.DB) {
		if !failed && tx.Statement.Table == (&dbmodels.MeetingMinutesEntry{}).TableName() {
			failed = true
			_ = tx.AddError(driver.ErrBadConn)
		}
	}); err != nil {
		t.Fatal(err)
	}
	archive := minutesArchive{db: db, roomID: "123456789", tableID: 42, sid: "retry"}
	if err := archive.addFinal(t.Context(), insights.MinutesFinalEvent{At: time.Now(), Text: "保留这句。"}); err != nil {
		t.Fatal(err)
	}
	var count int64
	if err := db.Model(&dbmodels.MeetingMinutesEntry{}).Count(&count).Error; err != nil || !failed || count != 1 {
		t.Fatalf("expected exactly one entry after retry; got %d (%v)", count, err)
	}
}

func TestJanitorFinalizesOnlyTheEndedRoomInstance(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(t.TempDir()+"/minutes.db?_txlock=immediate"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&dbmodels.MeetingMinutes{}, &dbmodels.MeetingMinutesEntry{}); err != nil {
		t.Fatal(err)
	}
	rooms := (&dbmodels.RoomInfo{}).TableName()
	if err := db.Exec("CREATE TABLE " + rooms + " (id INTEGER PRIMARY KEY, sid TEXT, is_running INTEGER)").Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Exec("INSERT INTO "+rooms+" (id, sid, is_running) VALUES (?, ?, ?)", 42, "ended", 0).Error; err != nil {
		t.Fatal(err)
	}
	for _, sid := range []string{"ended", "previous"} {
		archive := minutesArchive{db: db, roomID: "123456789", tableID: 42, sid: sid}
		if err := archive.addFinal(t.Context(), insights.MinutesFinalEvent{At: time.Now(), Text: "转写。"}); err != nil {
			t.Fatal(err)
		}
	}
	janitor := &JanitorModel{ctx: t.Context(), db: db, logger: logrus.New().WithField("test", "minutes")}
	janitor.finalizeEndedMeetingMinutes()
	var docs []dbmodels.MeetingMinutes
	if err := db.Order("room_sid").Find(&docs).Error; err != nil || len(docs) != 2 || !docs[0].Finished || !strings.Contains(docs[0].Content, "转写。") || docs[1].Finished {
		t.Fatalf("only the ended session should have been finalized: %+v (%v)", docs, err)
	}
}

func TestMinutesArchiveAcrossWindowsAndLateEvents(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(t.TempDir()+"/minutes.db?_txlock=immediate"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err = db.AutoMigrate(&dbmodels.MeetingMinutes{}, &dbmodels.MeetingMinutesEntry{}); err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	archive := minutesArchive{db: db, roomID: "123456789", tableID: 42, sid: "instance-one"}
	other := minutesArchive{db: db, roomID: archive.roomID, tableID: archive.tableID, sid: "instance-two"}
	if err = other.finish(ctx); err != nil {
		t.Fatal(err)
	}
	start := time.Now().UTC()
	room := new(minutesRoom)
	room.startSummary(ctx, time.Hour, func(_ context.Context, text string) (string, error) { return "原文小结：" + text, nil })
	t.Cleanup(room.stopSummary)
	room.archiveCard = func(card MinutesCard) error { return archive.addCard(ctx, card) }
	add := func(at time.Time, name, text string) {
		t.Helper()
		final := insights.MinutesFinalEvent{At: at, SpeakerID: "u-7", SpeakerName: name, Text: text}
		if err := archive.addFinal(ctx, final); err != nil {
			t.Fatal(err)
		}
		room.addFinal(final)
	}
	add(start.Add(time.Second), "小王", "第一句，保留标点。")
	room.summarizeWindow(room.generation, start.Add(2*time.Second))
	add(start.Add(3*time.Second), "小王", "第二句！")
	room.summarizeWindow(room.generation, start.Add(4*time.Second))
	room.stopSummary()
	if err = archive.finish(ctx); err != nil {
		t.Fatal(err)
	}
	add(start, "", "晚到的原文？")
	if err = archive.finish(ctx); err != nil {
		t.Fatal(err)
	}
	var doc, empty dbmodels.MeetingMinutes
	if err = db.First(&doc, "room_sid = ?", archive.sid).Error; err != nil {
		t.Fatal(err)
	}
	if err = db.First(&empty, "room_sid = ?", other.sid).Error; err != nil || empty.Content != "" {
		t.Fatalf("empty/reused room: %+v, %v", empty, err)
	}
	if !strings.HasPrefix(doc.Content, "# 会议纪要\n") || strings.Count(doc.Content, "## 小结 (") != 2 ||
		!strings.Contains(doc.Content, "原文小结：第一句，保留标点。") || !strings.Contains(doc.Content, "原文小结：第二句！") {
		t.Fatalf("both summary cards must survive: %s", doc.Content)
	}
	first := strings.Index(doc.Content, "u-7: 晚到的原文？")
	second := strings.Index(doc.Content, "小王(u-7): 第一句，保留标点。")
	third := strings.Index(doc.Content, "小王(u-7): 第二句！")
	if first < 0 || second <= first || third <= second || doc.RoomTableID != 42 {
		t.Fatalf("full ordered transcript with original punctuation and speaker required: %+v", doc)
	}
}

func TestFinishMinutesRoomAllowsInFlightCardButNotAnOlderRoomToCloseReplacement(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(t.TempDir()+"/minutes.db?_txlock=immediate"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&dbmodels.MeetingMinutes{}, &dbmodels.MeetingMinutesEntry{}); err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	model := &InsightsModel{ctx: ctx, db: db, logger: logrus.New().WithField("test", "minutes")}
	archive := minutesArchive{db: db, roomID: "123456789", tableID: 42, sid: "current"}
	room := model.lockMinutesRoom(archive.roomID)
	resetMinutesRoomInstance(room, archive.tableID, archive.sid)
	room.archiveCard = func(card MinutesCard) error { return archive.addCard(ctx, card) }
	started, release, completed := make(chan struct{}), make(chan struct{}), make(chan struct{})
	room.startSummary(ctx, time.Hour, func(ctx context.Context, _ string) (string, error) {
		close(started)
		select {
		case <-release:
			return "迟到的小结", nil
		case <-ctx.Done():
			return "", ctx.Err()
		}
	})
	room.control.Unlock()
	room.addFinal(insights.MinutesFinalEvent{At: time.Now(), Text: "发言"})
	go func() {
		room.summarizeWindow(room.generation, time.Now())
		close(completed)
	}()
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("summary was not in flight")
	}
	model.finishMinutesRoom(archive.roomID, archive.tableID, "older")
	if !room.summaryRunning() {
		t.Fatal("an older room stopped this instance")
	}
	model.finishMinutesRoom(archive.roomID, archive.tableID, archive.sid)
	close(release)
	<-completed
	var doc dbmodels.MeetingMinutes
	if err := db.First(&doc, "room_sid = ?", archive.sid).Error; err != nil || !doc.Finished || !strings.Contains(doc.Content, "迟到的小结") {
		t.Fatalf("summary-only archive lost the in-flight card: %+v, %v", doc, err)
	}
}
