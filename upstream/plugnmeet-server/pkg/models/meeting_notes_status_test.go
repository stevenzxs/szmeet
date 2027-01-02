package models

import (
	"context"
	"testing"

	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
)

func newMeetingNotesStatusDB(t *testing.T, meetingNotesConfig string) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open("file:"+t.Name()+"?mode=memory&cache=shared"), &gorm.Config{Logger: gormlogger.Default.LogMode(gormlogger.Silent)})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := db.AutoMigrate(&dbmodels.SystemSettings{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	row := dbmodels.SystemSettings{ID: 1, Theme: "light"}
	row.MeetingNotesConfig = meetingNotesConfig
	if err := db.Create(&row).Error; err != nil {
		t.Fatalf("seed settings: %v", err)
	}
	return db
}

func TestMeetingNotesSettingState(t *testing.T) {
	ctx := context.Background()
	cases := []struct {
		name       string
		cfg        string
		wantKnown  bool
		wantEnable bool
		wantDisabl bool
	}{
		{"enabled bailian", `{"enabled":true,"provider":"bailian"}`, true, true, false},
		{"disabled bailian", `{"enabled":false,"provider":"bailian"}`, true, false, true},
		{"provider off wins", `{"enabled":true,"provider":"off"}`, true, false, true},
		{"provider off disabled", `{"enabled":false,"provider":"off"}`, true, false, true},
		{"empty config", "", true, false, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			db := newMeetingNotesStatusDB(t, tc.cfg)
			enabled, known, err := MeetingNotesSettingState(ctx, db)
			if err != nil || known != tc.wantKnown || enabled != tc.wantEnable {
				t.Fatalf("state = (%v,%v,%v), want (%v,%v,nil)", enabled, known, err, tc.wantEnable, tc.wantKnown)
			}
			if got := MeetingNotesEnabled(ctx, db); got != tc.wantEnable {
				t.Fatalf("MeetingNotesEnabled=%v want %v", got, tc.wantEnable)
			}
			if got := IsMeetingNotesDisabled(ctx, db); got != tc.wantDisabl {
				t.Fatalf("IsMeetingNotesDisabled=%v want %v", got, tc.wantDisabl)
			}
		})
	}
}

func TestMeetingNotesSettingState_UnknownTable(t *testing.T) {
	ctx := context.Background()
	db, err := gorm.Open(sqlite.Open("file:"+t.Name()+"?mode=memory&cache=shared"), &gorm.Config{Logger: gormlogger.Default.LogMode(gormlogger.Silent)})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	_, known, err := MeetingNotesSettingState(ctx, db)
	if err != nil || known {
		t.Fatalf("missing table must be unknown: known=%v err=%v", known, err)
	}
	if IsMeetingNotesDisabled(ctx, db) {
		t.Fatal("missing table must keep historical behavior (not disabled)")
	}
}

func TestRoomDefaultsExposeMeetingNotesEnabled(t *testing.T) {
	cases := []struct {
		name string
		cfg  string
		want string
	}{
		{"enabled", `{"enabled":true,"provider":"bailian"}`, "true"},
		{"disabled", `{"enabled":false,"provider":"bailian"}`, "false"},
		{"provider off", `{"enabled":true,"provider":"off"}`, "false"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			db := newMeetingNotesStatusDB(t, tc.cfg)
			m := &RoomModel{ctx: context.Background(), db: db, app: &config.AppConfig{}}
			r := &plugnmeet.CreateRoomReq{
				RoomId:   "room-1",
				Metadata: &plugnmeet.RoomMetadata{RoomTitle: "room-1"},
			}
			m.setRoomDefaults(r)
			if got := r.Metadata.ExtraData["meetingNotesEnabled"]; got != tc.want {
				t.Fatalf("extraData.meetingNotesEnabled=%q want %q (extraData=%v)", got, tc.want, r.Metadata.ExtraData)
			}
		})
	}
}
