package controllers

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/mynaparrot/plugnmeet-protocol/auth"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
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

const (
	roomTitleTestAPIKey = "title-http-test-key"
	roomTitleTestSecret = "title-http-test-secret-0123456789abcdef"
)

type roomTitleHTTPFixture struct {
	t            *testing.T
	ctx          context.Context
	app          *fiber.App
	db           *gorm.DB
	nc           *nats.Conn
	js           jetstream.JetStream
	natsSvc      *natsservice.NatsService
	roomModel    *models.RoomModel
	roomCtrl     *RoomController
	logger       *logrus.Logger
	publicPrefix string
}

type seededHTTPTitleRoom struct {
	roomID      string
	sid         string
	tableID     uint64
	adminID     string
	memberID    string
	host        *dbmodels.ProductUser
	scheduledID uint64
	adminToken  string
	memberToken string
}

func newRoomTitleHTTPFixture(t *testing.T) *roomTitleHTTPFixture {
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
	stream := "title-http-stream-" + suffix
	publicPrefix := "title.http." + suffix + ".public"
	privatePrefix := "title.http." + suffix + ".private"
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
	appCfg := &config.AppConfig{
		Client: config.ClientInfo{
			ApiKey:        roomTitleTestAPIKey,
			Secret:        roomTitleTestSecret,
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
	natsSvc := natsservice.New(natsservice.Args{Ctx: ctx, App: appCfg, Nc: nc, Js: js, Logger: logger})

	gdb, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "title-http.db")+"?_busy_timeout=10000&_txlock=immediate"), &gorm.Config{
		Logger: gormlogger.Default.LogMode(gormlogger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, gdb.AutoMigrate(&dbmodels.ProductUser{}, &dbmodels.ScheduledMeeting{}, &dbmodels.MeetingMinutes{}))
	createSQLiteRoomTitleRoomInfoTable(t, gdb)
	for _, ddl := range []string{
		`CREATE TABLE ` + (&dbmodels.Recording{}).TableName() + ` (id INTEGER PRIMARY KEY AUTOINCREMENT, record_id TEXT, room_id TEXT, file_path TEXT, published INTEGER DEFAULT 1, size TEXT, created DATETIME DEFAULT CURRENT_TIMESTAMP)`,
		`CREATE TABLE ` + (&dbmodels.RoomArtifact{}).TableName() + ` (id INTEGER PRIMARY KEY AUTOINCREMENT, artifact_id TEXT, room_id TEXT, type TEXT, created DATETIME DEFAULT CURRENT_TIMESTAMP)`,
	} {
		require.NoError(t, gdb.Exec(ddl).Error)
	}

	ds := dbservice.New(dbservice.Args{Ctx: ctx, Db: gdb, Logger: logger})
	roomModel := models.NewRoomModel(models.RoomModelArgs{
		Ctx: ctx, App: appCfg, DB: gdb, Ds: ds, NatsService: natsSvc, Logger: logger,
	})
	authModel := models.NewAuthModel(models.AuthModelArgs{App: appCfg, NatsService: natsSvc, Logger: logger})
	authCtrl := NewAuthController(AuthControllerArgs{AppConfig: appCfg, AuthModel: authModel, RoomModel: roomModel, NatsService: natsSvc})
	roomCtrl := NewRoomController(RoomControllerArgs{RoomModel: roomModel})

	app := fiber.New()
	api := app.Group("/api", authCtrl.HandleVerifyHeaderToken)
	api.Post(UpdateRoomTitlePath, roomCtrl.HandleUpdateRoomTitle)

	// Test-only hooks to exercise session/instance locals directly, mirroring
	// the production handler when middleware locals are stale or incomplete.
	app.Post("/test/staleTitle", func(c fiber.Ctx) error {
		c.Locals("isAdmin", true)
		c.Locals("roomId", "room-title-http-a")
		c.Locals("roomSid", "sid-stale")
		c.Locals("roomDbTableId", uint64(999))
		c.Locals("requestedUserId", "admin-room-title-http-a")
		return roomCtrl.HandleUpdateRoomTitle(c)
	})
	app.Post("/test/missingLocalsTitle", func(c fiber.Ctx) error {
		c.Locals("isAdmin", true)
		return roomCtrl.HandleUpdateRoomTitle(c)
	})

	return &roomTitleHTTPFixture{
		t: t, ctx: ctx, app: app, db: gdb, nc: nc, js: js, natsSvc: natsSvc,
		roomModel: roomModel, roomCtrl: roomCtrl, logger: logger, publicPrefix: publicPrefix,
	}
}

func createSQLiteRoomTitleRoomInfoTable(t *testing.T, gdb *gorm.DB) {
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

func (f *roomTitleHTTPFixture) addUser(roomID, userID string, isAdmin bool) {
	f.t.Helper()
	require.NoError(f.t, f.natsSvc.AddUser(roomID, userID, userID, isAdmin, false, &plugnmeet.UserMetadata{IsAdmin: isAdmin}, plugnmeet.ClientType_WEB))
	require.NoError(f.t, f.natsSvc.UpdateUserStatus(roomID, userID, natsservice.UserStatusOnline))
}

func (f *roomTitleHTTPFixture) issueToken(roomID, userID string, isAdmin bool) string {
	f.t.Helper()
	tok, err := auth.GeneratePlugNmeetJWTAccessToken(roomTitleTestAPIKey, roomTitleTestSecret, userID, time.Hour, &plugnmeet.PlugNmeetTokenClaims{
		Name: userID, UserId: userID, RoomId: roomID, IsAdmin: isAdmin,
	})
	require.NoError(f.t, err)
	return tok
}

func (f *roomTitleHTTPFixture) seedRoom(roomID, sid string, tableID uint64, title string, ended bool) seededHTTPTitleRoom {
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
		JoinedParticipants: 3,
		IsRunning:          1,
		WebhookUrl:         "https://example.invalid/webhook/" + roomID,
		CreationTime:       67890,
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
	_, err := f.natsSvc.AddRoom(tableID, roomID, sid, nil, nil, &plugnmeet.RoomMetadata{
		RoomTitle:      title,
		WelcomeMessage: &welcome,
		RoomFeatures:   &plugnmeet.RoomCreateFeatures{AllowWebcams: true},
		ExtraData:      map[string]string{"room": roomID},
	})
	require.NoError(f.t, err)
	f.t.Cleanup(func() {
		_ = f.js.DeleteKeyValue(context.Background(), natsservice.ConsolidatedRoomBucketPrefix+roomID)
	})
	status := natsservice.RoomStatusActive
	if ended {
		status = natsservice.RoomStatusEnded
	}
	require.NoError(f.t, f.natsSvc.UpdateRoomStatus(roomID, status))

	adminID := "admin-" + roomID
	memberID := "member-" + roomID
	f.addUser(roomID, adminID, true)
	f.addUser(roomID, memberID, false)

	return seededHTTPTitleRoom{
		roomID:      roomID,
		sid:         sid,
		tableID:     tableID,
		adminID:     adminID,
		memberID:    memberID,
		host:        host,
		scheduledID: mtg.ID,
		adminToken:  f.issueToken(roomID, adminID, true),
		memberToken: f.issueToken(roomID, memberID, false),
	}
}

func (f *roomTitleHTTPFixture) subscribe(roomID string) chan *nats.Msg {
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

func (f *roomTitleHTTPFixture) postTitle(token, body string) (*http.Response, map[string]any) {
	f.t.Helper()
	return f.postPath("/api/room/updateTitle", token, body)
}

func (f *roomTitleHTTPFixture) postPath(path, token, body string) (*http.Response, map[string]any) {
	f.t.Helper()
	req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", token)
	}
	resp, err := f.app.Test(req, fiber.TestConfig{Timeout: 10 * time.Second})
	require.NoError(f.t, err)
	var out map[string]any
	require.NoError(f.t, json.NewDecoder(resp.Body).Decode(&out))
	return resp, out
}

func requireTitleHTTPBroadcast(t *testing.T, ch chan *nats.Msg, wantTitle, oldMetadataID string) *plugnmeet.RoomMetadata {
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

func requireNoTitleHTTPBroadcast(t *testing.T, ch chan *nats.Msg, wait time.Duration) {
	t.Helper()
	select {
	case msg := <-ch:
		payload := new(plugnmeet.NatsMsgServerToClient)
		_ = proto.Unmarshal(msg.Data, payload)
		t.Fatalf("unexpected broadcast event=%v msg=%s", payload.GetEvent(), payload.GetMsg())
	case <-time.After(wait):
	}
}

func TestUpdateRoomTitleHTTPAuthorizationAndRoomIsolation(t *testing.T) {
	f := newRoomTitleHTTPFixture(t)
	roomA := f.seedRoom("room-title-http-a", "sid-http-a", 501, "原主题-A", false)
	roomB := f.seedRoom("room-title-http-b", "sid-http-b", 502, "原主题-B", false)
	ended := f.seedRoom("room-title-http-ended", "sid-http-ended", 503, "已结束主题", true)

	demotedID := "demoted-" + roomA.roomID
	f.addUser(roomA.roomID, demotedID, false)
	demotedToken := f.issueToken(roomA.roomID, demotedID, true)

	chA := f.subscribe(roomA.roomID)
	oldMeta, err := f.natsSvc.GetRoomMetadataStruct(roomA.roomID)
	require.NoError(t, err)

	t.Run("missing token", func(t *testing.T) {
		resp, body := f.postTitle("", `{"title":"无 token"}`)
		require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
		require.Equal(t, false, body["status"])
	})
	t.Run("invalid token", func(t *testing.T) {
		resp, body := f.postTitle("not-a-jwt", `{"title":"坏 token"}`)
		require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
		require.Equal(t, false, body["status"])
	})
	t.Run("normal member forbidden", func(t *testing.T) {
		resp, body := f.postTitle(roomA.memberToken, `{"title":"成员改标题"}`)
		require.Equal(t, http.StatusForbidden, resp.StatusCode)
		require.Equal(t, false, body["status"])
		require.Equal(t, "room_title_forbidden", body["code"])
		require.Equal(t, "only room admin can change room title", body["msg"])
	})
	t.Run("ended room rejected", func(t *testing.T) {
		resp, body := f.postTitle(ended.adminToken, `{"title":"结束后修改"}`)
		require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
		require.Equal(t, false, body["status"])
	})
	t.Run("demoted admin rejected by current NATS role", func(t *testing.T) {
		resp, body := f.postTitle(demotedToken, `{"title":"降权后修改"}`)
		require.Equal(t, http.StatusForbidden, resp.StatusCode)
		require.Equal(t, false, body["status"])
		require.Equal(t, "room_title_forbidden", body["code"])
	})
	t.Run("stale room instance locals rejected", func(t *testing.T) {
		resp, body := f.postPath("/test/staleTitle", "", `{"title":"旧实例修改"}`)
		require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
		require.Equal(t, false, body["status"])
		require.Equal(t, "room_title_room_inactive", body["code"])
	})
	t.Run("missing session locals rejected", func(t *testing.T) {
		resp, body := f.postPath("/test/missingLocalsTitle", "", `{"title":"无会话修改"}`)
		require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
		require.Equal(t, false, body["status"])
		require.Equal(t, "room_title_room_inactive", body["code"])
	})
	t.Run("other room token cannot change room A and room_id is ignored", func(t *testing.T) {
		resp, body := f.postTitle(roomB.adminToken, `{"room_id":"`+roomA.roomID+`","title":"B 的新主题"}`)
		require.Equal(t, http.StatusOK, resp.StatusCode)
		require.Equal(t, true, body["status"])
		require.Equal(t, roomB.roomID, body["room_id"])
		require.Equal(t, "B 的新主题", body["title"])
	})

	requireNoTitleHTTPBroadcast(t, chA, 250*time.Millisecond)
	aMeta, err := f.natsSvc.GetRoomMetadataStruct(roomA.roomID)
	require.NoError(t, err)
	require.Equal(t, "原主题-A", aMeta.GetRoomTitle())
	require.Equal(t, oldMeta.GetMetadataId(), aMeta.GetMetadataId())

	var dbRoomA dbmodels.RoomInfo
	require.NoError(t, f.db.First(&dbRoomA, roomA.tableID).Error)
	require.Equal(t, "原主题-A", dbRoomA.RoomTitle)
	var dbMeetingA dbmodels.ScheduledMeeting
	require.NoError(t, f.db.First(&dbMeetingA, roomA.scheduledID).Error)
	require.Equal(t, "原主题-A", dbMeetingA.Title)

	var dbRoomEnded dbmodels.RoomInfo
	require.NoError(t, f.db.First(&dbRoomEnded, ended.tableID).Error)
	require.Equal(t, "已结束主题", dbRoomEnded.RoomTitle)
	endedMeta, err := f.natsSvc.GetRoomMetadataStruct(ended.roomID)
	require.NoError(t, err)
	require.Equal(t, "已结束主题", endedMeta.GetRoomTitle())

	bMeta, err := f.natsSvc.GetRoomMetadataStruct(roomB.roomID)
	require.NoError(t, err)
	require.Equal(t, "B 的新主题", bMeta.GetRoomTitle())
	var dbRoomB dbmodels.RoomInfo
	require.NoError(t, f.db.First(&dbRoomB, roomB.tableID).Error)
	require.Equal(t, "B 的新主题", dbRoomB.RoomTitle)
	var dbMeetingB dbmodels.ScheduledMeeting
	require.NoError(t, f.db.First(&dbMeetingB, roomB.scheduledID).Error)
	require.Equal(t, "B 的新主题", dbMeetingB.Title)
}

func TestUpdateRoomTitleHTTPValidationSuccessAndPersistence(t *testing.T) {
	f := newRoomTitleHTTPFixture(t)
	room := f.seedRoom("room-title-http-main", "sid-http-main", 601, "原会议主题", false)
	ch := f.subscribe(room.roomID)
	oldMeta, err := f.natsSvc.GetRoomMetadataStruct(room.roomID)
	require.NoError(t, err)

	for _, tc := range []struct {
		name       string
		body       string
		wantStatus int
		wantCode   string
		wantMsg    string
	}{
		{name: "malformed json", body: `{"title":`, wantStatus: http.StatusBadRequest, wantCode: "invalid_request"},
		{name: "missing title", body: `{}`, wantStatus: http.StatusBadRequest, wantCode: "room_title_empty", wantMsg: "请输入会议主题"},
		{name: "empty title", body: `{"title":""}`, wantStatus: http.StatusBadRequest, wantCode: "room_title_empty", wantMsg: "请输入会议主题"},
		{name: "whitespace title", body: `{"title":"   \t\n "}`, wantStatus: http.StatusBadRequest, wantCode: "room_title_empty", wantMsg: "请输入会议主题"},
		{name: "over 200 runes", body: `{"title":"` + strings.Repeat("会", 201) + `"}`, wantStatus: http.StatusBadRequest, wantCode: "room_title_too_long", wantMsg: "会议主题最多 200 个字符"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			resp, body := f.postTitle(room.adminToken, tc.body)
			require.Equal(t, tc.wantStatus, resp.StatusCode)
			require.Equal(t, false, body["status"])
			if tc.wantCode != "" {
				require.Equal(t, tc.wantCode, body["code"])
			}
			if tc.wantMsg != "" {
				require.Equal(t, tc.wantMsg, body["msg"])
			}
		})
	}

	requireNoTitleHTTPBroadcast(t, ch, 200*time.Millisecond)
	unchanged, err := f.natsSvc.GetRoomMetadataStruct(room.roomID)
	require.NoError(t, err)
	require.Equal(t, "原会议主题", unchanged.GetRoomTitle())
	require.Equal(t, oldMeta.GetMetadataId(), unchanged.GetMetadataId())

	resp, body := f.postTitle(room.adminToken, `{"title":"  产品周会 · 方案评审  "}`)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Contains(t, resp.Header.Get("Cache-Control"), "no-store")
	require.Equal(t, true, body["status"])
	require.Equal(t, "room title updated", body["msg"])
	require.Equal(t, room.roomID, body["room_id"])
	require.Equal(t, "产品周会 · 方案评审", body["title"])

	broadcast := requireTitleHTTPBroadcast(t, ch, "产品周会 · 方案评审", oldMeta.GetMetadataId())
	require.Equal(t, oldMeta.GetWelcomeMessage(), broadcast.GetWelcomeMessage())
	require.Equal(t, map[string]string{"room": room.roomID}, broadcast.GetExtraData())
	require.True(t, broadcast.GetRoomFeatures().GetAllowWebcams())
	require.Equal(t, "产品周会 · 方案评审", broadcast.GetRoomTitle())

	current, err := f.natsSvc.GetRoomMetadataStruct(room.roomID)
	require.NoError(t, err)
	require.Equal(t, "产品周会 · 方案评审", current.GetRoomTitle())
	require.Equal(t, oldMeta.GetWelcomeMessage(), current.GetWelcomeMessage())

	var dbRoom dbmodels.RoomInfo
	require.NoError(t, f.db.First(&dbRoom, room.tableID).Error)
	require.Equal(t, "产品周会 · 方案评审", dbRoom.RoomTitle)
	require.Equal(t, room.sid, dbRoom.Sid)
	require.Equal(t, room.roomID, dbRoom.RoomId)
	require.EqualValues(t, 3, dbRoom.JoinedParticipants)
	require.EqualValues(t, 1, dbRoom.IsRunning)

	var dbMeeting dbmodels.ScheduledMeeting
	require.NoError(t, f.db.First(&dbMeeting, room.scheduledID).Error)
	require.Equal(t, "产品周会 · 方案评审", dbMeeting.Title)
	require.Equal(t, room.sid, dbMeeting.RoomSID)

	history := models.NewProductHistoryModel(f.db, f.logger)
	items, err := history.ListHistory(f.ctx, room.host, false)
	require.NoError(t, err)
	require.Len(t, items, 1)
	require.Equal(t, "产品周会 · 方案评审", items[0].Title)

	// Idempotent repeat of the same title still succeeds and refreshes metadata_id.
	resp, body = f.postTitle(room.adminToken, `{"title":"产品周会 · 方案评审"}`)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, true, body["status"])
	repeated := requireTitleHTTPBroadcast(t, ch, "产品周会 · 方案评审", broadcast.GetMetadataId())
	require.NotEqual(t, broadcast.GetMetadataId(), repeated.GetMetadataId())

	// A second distinct modification is persisted and broadcast too.
	resp, body = f.postTitle(room.adminToken, `{"title":"第二次修改后的主题"}`)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, "第二次修改后的主题", body["title"])
	updated := requireTitleHTTPBroadcast(t, ch, "第二次修改后的主题", repeated.GetMetadataId())
	require.NoError(t, f.db.First(&dbRoom, room.tableID).Error)
	require.Equal(t, "第二次修改后的主题", dbRoom.RoomTitle)
	require.NoError(t, f.db.First(&dbMeeting, room.scheduledID).Error)
	require.Equal(t, "第二次修改后的主题", dbMeeting.Title)

	// Exactly 200 runes is accepted; 201 is rejected without changing the title.
	title200 := strings.Repeat("会", 200)
	resp, body = f.postTitle(room.adminToken, `{"title":"`+title200+`"}`)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, title200, body["title"])
	requireTitleHTTPBroadcast(t, ch, title200, updated.GetMetadataId())

	resp, body = f.postTitle(room.adminToken, `{"title":"`+strings.Repeat("会", 201)+`"}`)
	require.Equal(t, http.StatusBadRequest, resp.StatusCode)
	require.Equal(t, "room_title_too_long", body["code"])
	requireNoTitleHTTPBroadcast(t, ch, 200*time.Millisecond)
	final, err := f.natsSvc.GetRoomMetadataStruct(room.roomID)
	require.NoError(t, err)
	require.Equal(t, title200, final.GetRoomTitle())
}

func TestUpdateRoomTitleHTTPQuickAndScheduledHistory(t *testing.T) {
	f := newRoomTitleHTTPFixture(t)
	quick := f.seedRoom("room-title-http-quick", "sid-http-quick", 801, "快速旧标题", false)
	scheduled := f.seedRoom("room-title-http-scheduled", "sid-http-scheduled", 802, "预定旧标题", false)
	require.NoError(t, f.db.Model(&dbmodels.ScheduledMeeting{}).
		Where("id = ?", scheduled.scheduledID).
		Update("kind", dbmodels.MeetingKindScheduled).Error)
	legacyQuick := f.seedRoom("room-title-http-legacy-quick", "sid-http-legacy-quick", 803, "旧快速旧标题", false)
	require.NoError(t, f.db.Model(&dbmodels.ScheduledMeeting{}).
		Where("id = ?", legacyQuick.scheduledID).
		Update("room_sid", "").Error)

	history := models.NewProductHistoryModel(f.db, f.logger)
	for _, tc := range []struct {
		room     seededHTTPTitleRoom
		newTitle string
	}{
		{room: quick, newTitle: "快速新标题"},
		{room: scheduled, newTitle: "预定新标题"},
		{room: legacyQuick, newTitle: "旧快速会议新标题"},
	} {
		ch := f.subscribe(tc.room.roomID)
		oldMeta, err := f.natsSvc.GetRoomMetadataStruct(tc.room.roomID)
		require.NoError(t, err)

		resp, body := f.postTitle(tc.room.adminToken, `{"title":"`+tc.newTitle+`"}`)
		require.Equal(t, http.StatusOK, resp.StatusCode)
		require.Equal(t, true, body["status"])
		require.Equal(t, "room title updated", body["msg"])
		require.Equal(t, tc.room.roomID, body["room_id"])
		require.Equal(t, tc.newTitle, body["title"])
		requireTitleHTTPBroadcast(t, ch, tc.newTitle, oldMeta.GetMetadataId())

		var row dbmodels.ScheduledMeeting
		require.NoError(t, f.db.First(&row, tc.room.scheduledID).Error)
		require.Equal(t, tc.newTitle, row.Title)
		items, err := history.ListHistory(f.ctx, tc.room.host, false)
		require.NoError(t, err)
		require.Len(t, items, 1)
		require.Equal(t, tc.newTitle, items[0].Title)
	}
}

// Sanity: the response body must never contain the room access token.
func TestUpdateRoomTitleHTTPResponseNeverEchoesToken(t *testing.T) {
	f := newRoomTitleHTTPFixture(t)
	room := f.seedRoom("room-title-http-token", "sid-http-token", 701, "原主题", false)
	var buf bytes.Buffer
	req := httptest.NewRequest(http.MethodPost, "/api/room/updateTitle", strings.NewReader(`{"title":"新主题"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", room.adminToken)
	resp, err := f.app.Test(req, fiber.TestConfig{Timeout: 10 * time.Second})
	require.NoError(t, err)
	_, err = buf.ReadFrom(resp.Body)
	require.NoError(t, err)
	require.NotContains(t, buf.String(), room.adminToken)
}
