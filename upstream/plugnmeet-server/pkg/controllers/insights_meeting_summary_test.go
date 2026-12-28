package controllers

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
	natsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/nats"
	redisservice "github.com/mynaparrot/plugnmeet-server/pkg/services/redis"
	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"
	"github.com/redis/go-redis/v9"
	"github.com/sirupsen/logrus"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestMeetingSummaryHTTPEndToEnd(t *testing.T) {
	fixture := loadMinutesErrorContractFixture(t)
	natsURL, redisAddr := os.Getenv("TEST_NATS_URL"), os.Getenv("TEST_REDIS_HOST")
	if natsURL == "" || redisAddr == "" {
		t.Skip("requires disposable JetStream and Redis fixtures (TEST_NATS_URL and TEST_REDIS_HOST)")
	}
	var gotBody struct {
		MeetingID int64  `json:"meetingId"`
		Text      string `json:"text"`
	}
	var gotAuth string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		if r.Method != http.MethodPost || r.URL.Path != "/v1/ai/minutes" || json.NewDecoder(r.Body).Decode(&gotBody) != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"code":0,"minutes":{"title":"发布会","summary":"- 发布新版本","decisions":"- 周五发布"}}`))
	}))
	defer upstream.Close()

	ctx := t.Context()
	nc, err := nats.Connect(natsURL, nats.Timeout(2*time.Second))
	if err != nil {
		t.Fatal(err)
	}
	defer nc.Close()
	js, err := jetstream.New(nc)
	if err != nil {
		t.Fatal(err)
	}
	rds := redis.NewClient(&redis.Options{Addr: redisAddr})
	defer rds.Close()
	if err := rds.Ping(ctx).Err(); err != nil {
		t.Fatal(err)
	}
	db, err := gorm.Open(sqlite.Open(t.TempDir()+"/summary-http.db?_txlock=immediate"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&dbmodels.MeetingMinutes{}, &dbmodels.MeetingMinutesEntry{}, &dbmodels.SystemSettings{}); err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(`CREATE TABLE pnm_system_settings (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		theme TEXT NOT NULL DEFAULT 'light',
		smtp_config TEXT,
		meeting_notes_config TEXT,
		updated_at DATETIME NOT NULL,
		updated_by INTEGER NOT NULL DEFAULT 0
	)`).Error; err != nil {
		t.Fatal(err)
	}

	roomID, sid, tableID := "summary-http-"+uuid.NewString(), "sid-"+uuid.NewString(), uint64(42)
	ttl := time.Minute
	appConfig := &config.AppConfig{
		Client: config.ClientInfo{Secret: "test-secret"},
		Insights: &config.InsightsConfig{
			Enabled: true,
			Providers: map[config.ProviderType][]config.ProviderAccount{
				config.ProviderManagementPlatform: {
					{
						ID:          "management-summary",
						Credentials: config.CredentialsConfig{APIKey: "test-key"},
						Options: map[string]interface{}{
							"platform_url": "wss://example.invalid/asr",
							"summary_url":  "http://example.invalid/summary",
							"minutes_url":  upstream.URL + "/v1/ai/minutes",
						},
					},
				},
			},
			Services: map[insights.ServiceType]*config.ServiceConfig{
				insights.ServiceTypeMeetingSummarizing: {
					Provider: config.ProviderManagementPlatform,
					ID:       "management-summary",
					Options:  map[string]interface{}{"summarize_model": "qwen-plus"},
				},
			},
		},
		NatsInfo:  config.NatsInfo{DefaultTTL: &ttl, RoomStreamName: roomID, Subjects: config.NatsSubjects{SystemPublic: "test.public"}},
		RedisInfo: config.RedisInfo{DefaultTTL: &ttl},
	}
	logger := logrus.New()
	logger.SetOutput(io.Discard)
	roomStore := natsservice.New(natsservice.Args{Ctx: ctx, App: appConfig, Nc: nc, Js: js, Logger: logger})
	meta := &plugnmeet.RoomMetadata{
		RoomTitle: "会议总结 HTTP 测试",
		RoomFeatures: &plugnmeet.RoomCreateFeatures{
			InsightsFeatures: &plugnmeet.InsightsFeatures{
				IsAllow:               true,
				TranscriptionFeatures: &plugnmeet.InsightsTranscriptionFeatures{IsAllow: true},
				AiFeatures: &plugnmeet.InsightsAIFeatures{
					IsAllow: true,
					MeetingSummarizationFeatures: &plugnmeet.InsightsAIMeetingSummarizationFeatures{
						IsAllow: true,
					},
				},
			},
		},
	}
	if _, err := roomStore.AddRoom(tableID, roomID, sid, nil, nil, meta); err != nil {
		t.Fatal(err)
	}
	defer js.DeleteKeyValue(context.Background(), natsservice.ConsolidatedRoomBucketPrefix+roomID)
	for _, suffix := range []string{"clock", "pending", "busy"} {
		key := fmt.Sprintf("%smeeting-summary:{%d:%s}:%s", redisservice.Prefix, tableID, sid, suffix)
		defer rds.Del(context.Background(), key)
	}

	model := models.NewInsightsModel(models.InsightsModelArgs{
		Ctx: ctx, AppConfig: appConfig, DB: db, RDS: rds, NatsConn: nc, JS: js,
		RedisService: redisservice.New(redisservice.Args{Ctx: ctx, App: appConfig, Rc: rds, Logger: logger}),
		NatsService:  roomStore, Logger: logger,
	})
	if err := db.Create(&dbmodels.MeetingMinutes{RoomSID: sid, RoomID: roomID, RoomTableID: tableID}).Error; err != nil {
		t.Fatal(err)
	}

	ctrl := &InsightsController{insightsModel: model, logger: logger.WithField("controller", "insights")}
	app := fiber.New()
	ctrl.RegisterMinutesRoutes(app.Group("/api/insights", func(c fiber.Ctx) error {
		c.Locals("isAdmin", true)
		c.Locals("roomId", roomID)
		c.Locals("roomSid", sid)
		c.Locals("roomDbTableId", tableID)
		return c.Next()
	}))

	// Empty in-meeting state is authoritative from the backend: the client
	// requests directly when authorized/idle and maps 409 no_transcript.
	// Empty in-meeting state is authoritative from the backend: the client
	// requests directly when authorized/idle and maps 409 no_transcript.
	req := httptest.NewRequest(http.MethodPost, "/api/insights/minutes/meeting-summary", strings.NewReader(`{"room_id":"other-room","transcript":"ignored"}`))
	req.Header.Set("Content-Type", "application/json")
	res, err := app.Test(req)
	if err != nil {
		t.Fatal(err)
	}
	var emptyBody map[string]any
	if err := json.NewDecoder(res.Body).Decode(&emptyBody); err != nil {
		res.Body.Close()
		t.Fatal(err)
	}
	res.Body.Close()
	emptyContract := fixture.InMeetingEmptyTranscript
	if res.StatusCode != emptyContract.HTTPStatus ||
		emptyBody["status"] != false ||
		emptyBody["code"] != emptyContract.Body["code"] ||
		emptyBody["msg"] != emptyContract.Body["msg"] ||
		emptyBody["msg"] == nil ||
		emptyBody["content"] != nil ||
		!strings.Contains(res.Header.Get("Cache-Control"), "no-store") {
		t.Fatalf("unexpected empty in-meeting summary contract: %d %+v %v", res.StatusCode, emptyBody, res.Header)
	}
	// A failed no-transcript request must not leak a generation lock/clock.
	_ = rds.Del(ctx, fmt.Sprintf("%smeeting-summary:{%d:%s}:clock", redisservice.Prefix, tableID, sid)).Err()

	seq := int64(1)
	if err := db.Create(&dbmodels.MeetingMinutesEntry{
		RoomSID: sid, EntryKey: uuid.NewString(), At: time.Now().UTC(), AcceptedSeq: &seq, Text: "张经理：周五发布新版本。",
	}).Error; err != nil {
		t.Fatal(err)
	}

	req = httptest.NewRequest(http.MethodPost, "/api/insights/minutes/meeting-summary", strings.NewReader(`{"room_id":"other-room","transcript":"ignored"}`))
	req.Header.Set("Content-Type", "application/json")
	res, err = app.Test(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var body map[string]any
	if err := json.NewDecoder(res.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != http.StatusOK || body["status"] != true || body["room_id"] != roomID ||
		body["filename"] != "meeting-summary-"+roomID+".md" || !strings.HasPrefix(body["content"].(string), "# 会议纪要\n") ||
		!strings.Contains(body["content"].(string), "发布新版本") || strings.Contains(body["content"].(string), "发布会") {
		t.Fatalf("unexpected meeting summary response: %d %+v", res.StatusCode, body)
	}
	if !strings.Contains(res.Header.Get("Cache-Control"), "no-store") {
		t.Fatalf("successful summary must not be cached: %v", res.Header)
	}
	if gotAuth != "Bearer test-key" || gotBody.MeetingID != int64(tableID) || gotBody.Text != "张经理：周五发布新版本。" {
		t.Fatalf("unexpected provider request: auth=%q body=%+v", gotAuth, gotBody)
	}
}
