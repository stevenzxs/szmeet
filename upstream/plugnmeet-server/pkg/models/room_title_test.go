package models

import (
	"context"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/services/db"
	natsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/nats"
	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"
	"github.com/sirupsen/logrus"
	"github.com/stretchr/testify/require"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
)

func TestNormalizeRoomTitle(t *testing.T) {
	title, err := NormalizeRoomTitle("  产品周会 · 方案评审  ")
	require.NoError(t, err)
	require.Equal(t, "产品周会 · 方案评审", title)

	title, err = NormalizeRoomTitle("  a  b  ")
	require.NoError(t, err)
	require.Equal(t, "a  b", title)

	_, err = NormalizeRoomTitle("")
	require.ErrorIs(t, err, ErrRoomTitleEmpty)
	require.Equal(t, "请输入会议主题", err.Error())

	_, err = NormalizeRoomTitle(" \t\n\r ")
	require.ErrorIs(t, err, ErrRoomTitleEmpty)

	ok200 := strings.Repeat("会", 200)
	title, err = NormalizeRoomTitle("  " + ok200 + "  ")
	require.NoError(t, err)
	require.Equal(t, ok200, title)

	_, err = NormalizeRoomTitle(strings.Repeat("会", 201))
	require.ErrorIs(t, err, ErrRoomTitleTooLong)
	require.Equal(t, "会议主题最多 200 个字符", err.Error())
}

type roomTitleFixture struct {
	t            *testing.T
	ctx          context.Context
	db           *gorm.DB
	ds           *dbservice.DatabaseService
	nc           *nats.Conn
	js           jetstream.JetStream
	natsSvc      *natsservice.NatsService
	model        *RoomModel
	logger       *logrus.Logger
	publicPrefix string
}

type seededTitleRoom struct {
	roomID      string
	sid         string
	tableID     uint64
	adminID     string
	memberID    string
	host        *dbmodels.ProductUser
	scheduledID uint64
}

func newRoomTitleFixture(t *testing.T) *roomTitleFixture {
	t.Helper()
	natsURL := os.Getenv("TEST_NATS_URL")
	if natsURL == "" {
		t.Skip("requires disposable JetStream fixture (TEST_NATS_URL)")
	}
	ctx := t.Context()

	nc, err := nats.Connect(natsURL, nats.Timeout(2*time.Second))
	require.NoError(t, err)
	t.Cleanup(nc.Close)
	js, err := jetstream.New(nc)
	require.NoError(t, err)

	suffix := strings.ReplaceAll(uuid.NewString(), "-", "")[:10]
	stream := "title-test-stream-" + suffix
	publicPrefix := "title.test." + suffix + ".public"
	privatePrefix := "title.test." + suffix + ".private"
	_, err = js.CreateStream(ctx, jetstream.StreamConfig{
		Name:     stream,
		Replicas: 1,
		Subjects: []string{publicPrefix + ".>", privatePrefix + ".>"},
	})
	require.NoError(t, err)
	t.Cleanup(func() {
		_ = js.DeleteStream(context.Background(), stream)
	})

	ttl := time.Minute
	validity := time.Hour
	app := &config.AppConfig{
		Client: config.ClientInfo{
			ApiKey:        "title-test-key",
			Secret:        "title-test-secret-0123456789abcdef",
			TokenValidity: &validity,
		},
		NatsInfo: config.NatsInfo{
			DefaultTTL:     &ttl,
			NumReplicas:    1,
			RoomStreamName: stream,
			Subjects: config.NatsSubjects{
				SystemPublic:  publicPrefix,
				SystemPrivate: privatePrefix,
			},
		},
	}
	logger := logrus.New()
	logger.SetOutput(io.Discard)
	natsSvc := natsservice.New(natsservice.Args{Ctx: ctx, App: app, Nc: nc, Js: js, Logger: logger})

	gdb, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "title.db")+"?_busy_timeout=10000&_txlock=immediate"), &gorm.Config{
		Logger: gormlogger.Default.LogMode(gormlogger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, gdb.AutoMigrate(&dbmodels.ProductUser{}, &dbmodels.ScheduledMeeting{}, &dbmodels.MeetingMinutes{}))
	createSQLiteRoomInfoTable(t, gdb)
	createSQLiteRecordingTables(t, gdb)

	ds := dbservice.New(dbservice.Args{Ctx: ctx, Db: gdb, Logger: logger})
	model := &RoomModel{
		ctx:         ctx,
		app:         app,
		db:          gdb,
		ds:          ds,
		natsService: natsSvc,
		logger:      logger.WithField("model", "room"),
	}

	return &roomTitleFixture{
		t:            t,
		ctx:          ctx,
		db:           gdb,
		ds:           ds,
		nc:           nc,
		js:           js,
		natsSvc:      natsSvc,
		model:        model,
		logger:       logger,
		publicPrefix: publicPrefix,
	}
}

func createSQLiteRoomInfoTable(t *testing.T, gdb *gorm.DB) {
	t.Helper()
	ddl := `CREATE TABLE ` + (&dbmodels.RoomInfo{}).TableName() + ` (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		room_title TEXT NOT NULL DEFAULT '',
		roomId TEXT NOT NULL DEFAULT '',
		sid TEXT NOT NULL DEFAULT '',
		joined_participants INTEGER NOT NULL DEFAULT 0,
		is_running INTEGER NOT NULL DEFAULT 0,
		is_recording INTEGER NOT NULL DEFAULT 0,
		recorder_id TEXT NOT NULL DEFAULT '',
		is_active_rtmp INTEGER NOT NULL DEFAULT 0,
		rtmp_node_id TEXT NOT NULL DEFAULT '',
		webhook_url TEXT NOT NULL DEFAULT '',
		is_breakout_room INTEGER NOT NULL DEFAULT 0,
		parent_room_id TEXT NOT NULL DEFAULT '',
		creation_time INTEGER NOT NULL DEFAULT 0,
		created DATETIME DEFAULT CURRENT_TIMESTAMP,
		ended DATETIME DEFAULT CURRENT_TIMESTAMP,
		modified DATETIME DEFAULT CURRENT_TIMESTAMP
	)`
	require.NoError(t, gdb.Exec(ddl).Error)
}

func (f *roomTitleFixture) seedRoom(roomID, sid string, tableID uint64, title string) seededTitleRoom {
	f.t.Helper()

	host := &dbmodels.ProductUser{
		Username: "host-" + roomID,
		Email:    "host-" + roomID + "@example.invalid",
		Role:     dbmodels.RoleUser,
		Status:   dbmodels.UserStatusActive,
	}
	require.NoError(f.t, f.db.Create(host).Error)

	require.NoError(f.t, f.db.Create(&dbmodels.RoomInfo{
		ID:                 tableID,
		RoomTitle:          title,
		RoomId:             roomID,
		Sid:                sid,
		JoinedParticipants: 7,
		IsRunning:          1,
		WebhookUrl:         "https://example.invalid/webhook/" + roomID,
		CreationTime:       12345,
	}).Error)

	mtg := &dbmodels.ScheduledMeeting{
		RoomID:          roomID,
		RoomSID:         sid,
		Title:           title,
		HostUserID:      host.ID,
		HostUsername:    host.Username,
		StartTime:       time.Now().UTC().Truncate(time.Second),
		DurationMinutes: 60,
		Status:          dbmodels.MeetingStatusActive,
		Kind:            dbmodels.MeetingKindQuick,
	}
	require.NoError(f.t, f.db.Create(mtg).Error)

	welcome := "welcome-" + roomID
	meta := &plugnmeet.RoomMetadata{
		RoomTitle:      title,
		WelcomeMessage: &welcome,
		RoomFeatures:   &plugnmeet.RoomCreateFeatures{AllowWebcams: true},
		ExtraData:      map[string]string{"room": roomID},
	}
	_, err := f.natsSvc.AddRoom(tableID, roomID, sid, nil, nil, meta)
	require.NoError(f.t, err)
	f.t.Cleanup(func() {
		_ = f.js.DeleteKeyValue(context.Background(), natsservice.ConsolidatedRoomBucketPrefix+roomID)
	})
	require.NoError(f.t, f.natsSvc.UpdateRoomStatus(roomID, natsservice.RoomStatusActive))

	adminID := "admin-" + roomID
	memberID := "member-" + roomID
	f.addUser(roomID, adminID, true)
	f.addUser(roomID, memberID, false)

	return seededTitleRoom{
		roomID:      roomID,
		sid:         sid,
		tableID:     tableID,
		adminID:     adminID,
		memberID:    memberID,
		host:        host,
		scheduledID: mtg.ID,
	}
}

func (f *roomTitleFixture) addUser(roomID, userID string, isAdmin bool) {
	f.t.Helper()
	require.NoError(f.t, f.natsSvc.AddUser(roomID, userID, userID, isAdmin, false, &plugnmeet.UserMetadata{IsAdmin: isAdmin}, plugnmeet.ClientType_WEB))
	require.NoError(f.t, f.natsSvc.UpdateUserStatus(roomID, userID, natsservice.UserStatusOnline))
}

func (f *roomTitleFixture) subscribe(roomID string) chan *nats.Msg {
	f.t.Helper()
	ch := make(chan *nats.Msg, 32)
	sub, err := f.nc.ChanSubscribe(f.publicPrefix+"."+roomID+".system", ch)
	require.NoError(f.t, err)
	require.NoError(f.t, f.nc.Flush())
	f.t.Cleanup(func() {
		_ = sub.Unsubscribe()
	})
	return ch
}

func requireTitleBroadcast(t *testing.T, ch chan *nats.Msg, wantTitle string, oldMetadataID string) *plugnmeet.RoomMetadata {
	t.Helper()
	select {
	case msg := <-ch:
		payload := new(plugnmeet.NatsMsgServerToClient)
		require.NoError(t, proto.Unmarshal(msg.Data, payload))
		require.Equal(t, plugnmeet.NatsMsgServerToClientEvents_ROOM_METADATA_UPDATE, payload.GetEvent())
		meta := new(plugnmeet.RoomMetadata)
		require.NoError(t, protojson.Unmarshal([]byte(payload.GetMsg()), meta))
		require.Equal(t, wantTitle, meta.GetRoomTitle())
		require.NotEmpty(t, meta.GetMetadataId())
		require.NotEqual(t, oldMetadataID, meta.GetMetadataId())
		return meta
	case <-time.After(2 * time.Second):
		t.Fatalf("timed out waiting for ROOM_METADATA_UPDATE")
		return nil
	}
}

func requireNoTitleBroadcast(t *testing.T, ch chan *nats.Msg, wait time.Duration) {
	t.Helper()
	select {
	case msg := <-ch:
		payload := new(plugnmeet.NatsMsgServerToClient)
		_ = proto.Unmarshal(msg.Data, payload)
		t.Fatalf("unexpected broadcast event=%v msg=%s", payload.GetEvent(), payload.GetMsg())
	case <-time.After(wait):
	}
}

func TestUpdateRoomTitleModelSuccessPersistsAndBroadcasts(t *testing.T) {
	f := newRoomTitleFixture(t)
	room := f.seedRoom("room-title-a", "sid-title-a", 101, "原会议主题")

	oldMeta, err := f.natsSvc.GetRoomMetadataStruct(room.roomID)
	require.NoError(t, err)
	oldMetadataID := oldMeta.GetMetadataId()
	ch := f.subscribe(room.roomID)

	got, err := f.model.UpdateRoomTitle(f.ctx, room.roomID, room.sid, room.tableID, room.adminID, "  产品周会 · 方案评审  ")
	require.NoError(t, err)
	require.Equal(t, "产品周会 · 方案评审", got)

	broadcastMeta := requireTitleBroadcast(t, ch, "产品周会 · 方案评审", oldMetadataID)
	require.Equal(t, oldMeta.GetWelcomeMessage(), broadcastMeta.GetWelcomeMessage())
	require.Equal(t, map[string]string{"room": room.roomID}, broadcastMeta.GetExtraData())
	require.NotNil(t, broadcastMeta.GetRoomFeatures())
	require.True(t, broadcastMeta.GetRoomFeatures().GetAllowWebcams())

	currentMeta, err := f.natsSvc.GetRoomMetadataStruct(room.roomID)
	require.NoError(t, err)
	require.Equal(t, "产品周会 · 方案评审", currentMeta.GetRoomTitle())
	require.Equal(t, broadcastMeta.GetMetadataId(), currentMeta.GetMetadataId())
	require.Equal(t, oldMeta.GetWelcomeMessage(), currentMeta.GetWelcomeMessage())

	// New joiners read the same metadata from NATS room info.
	_, _, joinMeta := f.model.IsRoomActive(&plugnmeet.IsRoomActiveReq{RoomId: room.roomID})
	require.Equal(t, "产品周会 · 方案评审", joinMeta.GetRoomTitle())

	var dbRoom dbmodels.RoomInfo
	require.NoError(t, f.db.First(&dbRoom, room.tableID).Error)
	require.Equal(t, "产品周会 · 方案评审", dbRoom.RoomTitle)
	require.Equal(t, room.sid, dbRoom.Sid)
	require.Equal(t, room.roomID, dbRoom.RoomId)
	require.EqualValues(t, 7, dbRoom.JoinedParticipants)
	require.EqualValues(t, 1, dbRoom.IsRunning)
	require.Equal(t, "https://example.invalid/webhook/"+room.roomID, dbRoom.WebhookUrl)

	var dbMeeting dbmodels.ScheduledMeeting
	require.NoError(t, f.db.First(&dbMeeting, room.scheduledID).Error)
	require.Equal(t, "产品周会 · 方案评审", dbMeeting.Title)
	require.Equal(t, room.sid, dbMeeting.RoomSID)

	history := NewProductHistoryModel(f.db, f.logger)
	items, err := history.ListHistory(f.ctx, room.host, false)
	require.NoError(t, err)
	require.Len(t, items, 1)
	require.Equal(t, "产品周会 · 方案评审", items[0].Title)
	require.Equal(t, room.roomID, items[0].RoomID)
}

func TestUpdateRoomTitleModelValidationAndAuthorization(t *testing.T) {
	f := newRoomTitleFixture(t)
	room := f.seedRoom("room-title-guard", "sid-title-guard", 201, "旧标题")
	other := f.seedRoom("room-title-other", "sid-title-other", 202, "其他房间标题")
	ch := f.subscribe(room.roomID)
	oldMeta, err := f.natsSvc.GetRoomMetadataStruct(room.roomID)
	require.NoError(t, err)
	oldMetadataID := oldMeta.GetMetadataId()

	for _, tc := range []struct {
		name  string
		raw   string
		user  string
		want  error
		stage func()
	}{
		{name: "empty", raw: "", user: room.adminID, want: ErrRoomTitleEmpty},
		{name: "whitespace only", raw: " \t\n ", user: room.adminID, want: ErrRoomTitleEmpty},
		{name: "too long", raw: strings.Repeat("会", 201), user: room.adminID, want: ErrRoomTitleTooLong},
		{name: "non admin user", raw: "成员改标题", user: room.memberID, want: ErrRoomTitleForbidden},
		{name: "stale room sid", raw: "旧实例标题", user: room.adminID, want: ErrRoomTitleRoomInactive, stage: func() {
			_, err := f.model.UpdateRoomTitle(f.ctx, room.roomID, "old-sid", room.tableID, room.adminID, "旧实例标题")
			require.ErrorIs(t, err, ErrRoomTitleRoomInactive)
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if tc.stage != nil {
				tc.stage()
				return
			}
			_, err := f.model.UpdateRoomTitle(f.ctx, room.roomID, room.sid, room.tableID, tc.user, tc.raw)
			require.ErrorIs(t, err, tc.want)
		})
	}

	_, err = f.model.UpdateRoomTitle(f.ctx, room.roomID, room.sid, room.tableID+1, room.adminID, "表 id 不匹配")
	require.ErrorIs(t, err, ErrRoomTitleRoomInactive)
	_, err = f.model.UpdateRoomTitle(f.ctx, "missing-room", room.sid, room.tableID, room.adminID, "房间不存在")
	require.ErrorIs(t, err, ErrRoomTitleRoomInactive)

	// Room ID reuse: once the current instance is ended, the old session cannot change it.
	require.NoError(t, f.natsSvc.UpdateRoomStatus(room.roomID, natsservice.RoomStatusEnded))
	_, err = f.model.UpdateRoomTitle(f.ctx, room.roomID, room.sid, room.tableID, room.adminID, "结束后修改")
	require.ErrorIs(t, err, ErrRoomTitleRoomInactive)

	requireNoTitleBroadcast(t, ch, 250*time.Millisecond)

	currentMeta, err := f.natsSvc.GetRoomMetadataStruct(room.roomID)
	require.NoError(t, err)
	require.Equal(t, "旧标题", currentMeta.GetRoomTitle())
	require.Equal(t, oldMetadataID, currentMeta.GetMetadataId())

	var dbRoom dbmodels.RoomInfo
	require.NoError(t, f.db.First(&dbRoom, room.tableID).Error)
	require.Equal(t, "旧标题", dbRoom.RoomTitle)

	var dbMeeting dbmodels.ScheduledMeeting
	require.NoError(t, f.db.First(&dbMeeting, room.scheduledID).Error)
	require.Equal(t, "旧标题", dbMeeting.Title)

	// Other rooms are untouched.
	otherMeta, err := f.natsSvc.GetRoomMetadataStruct(other.roomID)
	require.NoError(t, err)
	require.Equal(t, "其他房间标题", otherMeta.GetRoomTitle())
	var otherRoom dbmodels.RoomInfo
	require.NoError(t, f.db.First(&otherRoom, other.tableID).Error)
	require.Equal(t, "其他房间标题", otherRoom.RoomTitle)
	var otherMeeting dbmodels.ScheduledMeeting
	require.NoError(t, f.db.First(&otherMeeting, other.scheduledID).Error)
	require.Equal(t, "其他房间标题", otherMeeting.Title)
}

func TestUpdateRoomTitleModelRoomInstanceReuseAndHistoryIsolation(t *testing.T) {
	f := newRoomTitleFixture(t)

	// Old instance rows still exist in DB, while NATS now runs a newer session
	// for the same reusable room ID.
	room := f.seedRoom("room-title-reused", "sid-new", 301, "新实例旧标题")
	oldMeta, err := f.natsSvc.GetRoomMetadataStruct(room.roomID)
	require.NoError(t, err)
	ch := f.subscribe(room.roomID)

	// A stale token/locals pair from the old session must never update the new instance.
	_, err = f.model.UpdateRoomTitle(f.ctx, room.roomID, "sid-old", room.tableID, room.adminID, "旧会话修改")
	require.ErrorIs(t, err, ErrRoomTitleRoomInactive)
	_, err = f.model.UpdateRoomTitle(f.ctx, room.roomID, room.sid, room.tableID-1, room.adminID, "旧会话修改")
	require.ErrorIs(t, err, ErrRoomTitleRoomInactive)
	requireNoTitleBroadcast(t, ch, 200*time.Millisecond)

	// History row bound to a different (old) session must not be renamed even
	// when the current room instance is updated successfully.
	require.NoError(t, f.db.Model(&dbmodels.ScheduledMeeting{}).
		Where("id = ?", room.scheduledID).
		Update("room_sid", "sid-old").Error)
	require.NoError(t, f.db.Create(&dbmodels.RoomInfo{
		ID: 300, RoomTitle: "旧实例DB旧标题", RoomId: room.roomID, Sid: "sid-old", IsRunning: 0,
	}).Error)

	got, err := f.model.UpdateRoomTitle(f.ctx, room.roomID, room.sid, room.tableID, room.adminID, "新实例新标题")
	require.NoError(t, err)
	require.Equal(t, "新实例新标题", got)
	requireTitleBroadcast(t, ch, "新实例新标题", oldMeta.GetMetadataId())

	var dbRoom dbmodels.RoomInfo
	require.NoError(t, f.db.First(&dbRoom, room.tableID).Error)
	require.Equal(t, "新实例新标题", dbRoom.RoomTitle)
	var oldDBRoom dbmodels.RoomInfo
	require.NoError(t, f.db.First(&oldDBRoom, 300).Error)
	require.Equal(t, "旧实例DB旧标题", oldDBRoom.RoomTitle)

	var oldHistory dbmodels.ScheduledMeeting
	require.NoError(t, f.db.First(&oldHistory, room.scheduledID).Error)
	require.Equal(t, "新实例旧标题", oldHistory.Title)
	require.Equal(t, "sid-old", oldHistory.RoomSID)

	// Legacy/quick history rows that were never bound to a SID still match the
	// current running instance while the row is active/scheduled.
	unbound := f.seedRoom("room-title-unbound", "sid-unbound", 302, "未绑定旧标题")
	require.NoError(t, f.db.Model(&dbmodels.ScheduledMeeting{}).
		Where("id = ?", unbound.scheduledID).
		Update("room_sid", "").Error)
	chUnbound := f.subscribe(unbound.roomID)
	unboundMeta, err := f.natsSvc.GetRoomMetadataStruct(unbound.roomID)
	require.NoError(t, err)
	_, err = f.model.UpdateRoomTitle(f.ctx, unbound.roomID, unbound.sid, unbound.tableID, unbound.adminID, "未绑定新标题")
	require.NoError(t, err)
	requireTitleBroadcast(t, chUnbound, "未绑定新标题", unboundMeta.GetMetadataId())
	var unboundHistory dbmodels.ScheduledMeeting
	require.NoError(t, f.db.First(&unboundHistory, unbound.scheduledID).Error)
	require.Equal(t, "未绑定新标题", unboundHistory.Title)

	// An ended legacy row with the same reusable room ID is an old instance
	// and must not be renamed.
	endedUnbound := f.seedRoom("room-title-ended-unbound", "sid-ended-unbound", 303, "已结束旧标题")
	require.NoError(t, f.db.Model(&dbmodels.ScheduledMeeting{}).
		Where("id = ?", endedUnbound.scheduledID).
		Updates(map[string]any{"room_sid": "", "status": dbmodels.MeetingStatusEnded}).Error)
	_, err = f.model.UpdateRoomTitle(f.ctx, endedUnbound.roomID, endedUnbound.sid, endedUnbound.tableID, endedUnbound.adminID, "已结束新标题")
	require.NoError(t, err)
	var endedHistory dbmodels.ScheduledMeeting
	require.NoError(t, f.db.First(&endedHistory, endedUnbound.scheduledID).Error)
	require.Equal(t, "已结束旧标题", endedHistory.Title)
}

func TestUpdateRoomTitleModelQuickAndScheduledHistoryRows(t *testing.T) {
	f := newRoomTitleFixture(t)
	quick := f.seedRoom("room-title-quick", "sid-quick", 351, "快速旧标题")
	scheduled := f.seedRoom("room-title-scheduled", "sid-scheduled", 352, "预定旧标题")
	require.NoError(t, f.db.Model(&dbmodels.ScheduledMeeting{}).
		Where("id = ?", scheduled.scheduledID).
		Update("kind", dbmodels.MeetingKindScheduled).Error)
	legacyQuick := f.seedRoom("room-title-legacy-quick", "sid-legacy-quick", 353, "旧快速会议旧标题")
	require.NoError(t, f.db.Model(&dbmodels.ScheduledMeeting{}).
		Where("id = ?", legacyQuick.scheduledID).
		Update("room_sid", "").Error)

	history := NewProductHistoryModel(f.db, f.logger)
	for _, tc := range []struct {
		room     seededTitleRoom
		newTitle string
	}{
		{room: quick, newTitle: "快速新标题"},
		{room: scheduled, newTitle: "预定新标题"},
		{room: legacyQuick, newTitle: "旧快速会议新标题"},
	} {
		ch := f.subscribe(tc.room.roomID)
		oldMeta, err := f.natsSvc.GetRoomMetadataStruct(tc.room.roomID)
		require.NoError(t, err)
		_, err = f.model.UpdateRoomTitle(f.ctx, tc.room.roomID, tc.room.sid, tc.room.tableID, tc.room.adminID, tc.newTitle)
		require.NoError(t, err)
		requireTitleBroadcast(t, ch, tc.newTitle, oldMeta.GetMetadataId())

		var row dbmodels.ScheduledMeeting
		require.NoError(t, f.db.First(&row, tc.room.scheduledID).Error)
		require.Equal(t, tc.newTitle, row.Title)
		items, err := history.ListHistory(f.ctx, tc.room.host, false)
		require.NoError(t, err)
		require.Len(t, items, 1)
		require.Equal(t, tc.newTitle, items[0].Title)
	}
}

func TestUpdateRoomTitleModelRepeatAndOtherRoomsStayIsolated(t *testing.T) {
	f := newRoomTitleFixture(t)
	roomA := f.seedRoom("room-title-repeat-a", "sid-repeat-a", 401, "初始标题A")
	roomB := f.seedRoom("room-title-repeat-b", "sid-repeat-b", 402, "初始标题B")
	ch := f.subscribe(roomA.roomID)
	bMetaBefore, err := f.natsSvc.GetRoomMetadataStruct(roomB.roomID)
	require.NoError(t, err)
	bMetaID := bMetaBefore.GetMetadataId()

	meta, err := f.natsSvc.GetRoomMetadataStruct(roomA.roomID)
	require.NoError(t, err)
	_, err = f.model.UpdateRoomTitle(f.ctx, roomA.roomID, roomA.sid, roomA.tableID, roomA.adminID, "第一次标题")
	require.NoError(t, err)
	first := requireTitleBroadcast(t, ch, "第一次标题", meta.GetMetadataId())

	_, err = f.model.UpdateRoomTitle(f.ctx, roomA.roomID, roomA.sid, roomA.tableID, roomA.adminID, "第二次标题")
	require.NoError(t, err)
	second := requireTitleBroadcast(t, ch, "第二次标题", first.GetMetadataId())

	// Repeating the same title is an idempotent success that still refreshes
	// metadata_id and broadcasts so stale clients converge.
	_, err = f.model.UpdateRoomTitle(f.ctx, roomA.roomID, roomA.sid, roomA.tableID, roomA.adminID, "第二次标题")
	require.NoError(t, err)
	third := requireTitleBroadcast(t, ch, "第二次标题", second.GetMetadataId())
	require.NotEqual(t, second.GetMetadataId(), third.GetMetadataId())

	// The current NATS user info is the source of truth for the admin check.
	_, err = f.model.UpdateRoomTitle(f.ctx, roomA.roomID, roomA.sid, roomA.tableID, roomA.memberID, "成员尝试")
	require.ErrorIs(t, err, ErrRoomTitleForbidden)

	var dbRoomA dbmodels.RoomInfo
	require.NoError(t, f.db.First(&dbRoomA, roomA.tableID).Error)
	require.Equal(t, "第二次标题", dbRoomA.RoomTitle)
	var dbMeetingA dbmodels.ScheduledMeeting
	require.NoError(t, f.db.First(&dbMeetingA, roomA.scheduledID).Error)
	require.Equal(t, "第二次标题", dbMeetingA.Title)

	// Room B metadata, DB row and history row are untouched.
	bMetaAfter, err := f.natsSvc.GetRoomMetadataStruct(roomB.roomID)
	require.NoError(t, err)
	require.Equal(t, "初始标题B", bMetaAfter.GetRoomTitle())
	require.Equal(t, bMetaID, bMetaAfter.GetMetadataId())
	var dbRoomB dbmodels.RoomInfo
	require.NoError(t, f.db.First(&dbRoomB, roomB.tableID).Error)
	require.Equal(t, "初始标题B", dbRoomB.RoomTitle)
	var dbMeetingB dbmodels.ScheduledMeeting
	require.NoError(t, f.db.First(&dbMeetingB, roomB.scheduledID).Error)
	require.Equal(t, "初始标题B", dbMeetingB.Title)

	// Existing read interfaces reflect the new title and remain active.
	active, _, activeMeta := f.model.IsRoomActive(&plugnmeet.IsRoomActiveReq{RoomId: roomA.roomID})
	require.True(t, active.GetIsActive())
	require.Equal(t, "第二次标题", activeMeta.GetRoomTitle())
	require.NoError(t, f.db.Model(&dbmodels.RoomInfo{}).Where("id = ?", roomA.tableID).Update("is_running", 0).Error)
	past, err := f.model.FetchPastRooms(f.ctx, &plugnmeet.FetchPastRoomsReq{RoomIds: []string{roomA.roomID}})
	require.NoError(t, err)
	require.Equal(t, "第二次标题", past.GetRoomsList()[0].GetRoomTitle())
}
