package controllers

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/mynaparrot/plugnmeet-protocol/auth"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
	"github.com/mynaparrot/plugnmeet-server/pkg/services/mailer"
	"github.com/sirupsen/logrus"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
)

type fakeRoomService struct {
	activeRooms map[string]bool
}

func (f *fakeRoomService) CreateRoom(ctx context.Context, r *plugnmeet.CreateRoomReq) (*plugnmeet.ActiveRoomInfo, error) {
	if f.activeRooms == nil {
		f.activeRooms = map[string]bool{}
	}
	f.activeRooms[r.RoomId] = true
	return &plugnmeet.ActiveRoomInfo{RoomId: r.RoomId}, nil
}

func (f *fakeRoomService) IsRoomActive(r *plugnmeet.IsRoomActiveReq) (*plugnmeet.IsRoomActiveRes, *plugnmeet.NatsKvRoomInfo, *plugnmeet.RoomMetadata) {
	return &plugnmeet.IsRoomActiveRes{IsActive: f.activeRooms[r.RoomId]}, nil, nil
}

func (f *fakeRoomService) GetPNMJoinToken(ctx context.Context, g *plugnmeet.GenerateTokenReq, backToMainRoom bool) (string, error) {
	return auth.GeneratePlugNmeetJWTAccessToken("plugnmeet", "test-api-secret-0123456789abcdefgh", g.UserInfo.UserId, 600000000000, &plugnmeet.PlugNmeetTokenClaims{
		RoomId:  g.RoomId,
		UserId:  g.UserInfo.UserId,
		Name:    g.UserInfo.Name,
		IsAdmin: g.UserInfo.IsAdmin,
	})
}

func newProductControllerTestApp(t *testing.T) (*fiber.App, *config.AppConfig) {
	t.Helper()
	gdb, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "ctrl.db")), &gorm.Config{Logger: gormlogger.Default.LogMode(gormlogger.Silent)})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := gdb.AutoMigrate(&dbmodels.ProductUser{}, &dbmodels.SystemState{}, &dbmodels.EmailVerificationCode{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	logger := logrus.New()
	logger.SetLevel(logrus.PanicLevel)
	appCfg := &config.AppConfig{
		Client:      config.ClientInfo{ApiKey: "plugnmeet", Secret: "test-api-secret-0123456789abcdefgh"},
		ProductAuth: &config.ProductAuthConfig{JWTSecret: "product-secret", Email: config.EmailConfig{Provider: "log"}},
	}
	codes := models.NewProductEmailCodeModel(gdb, mailer.New(appCfg, logger), appCfg, logger)
	authModel := models.NewProductAuthModel(gdb, codes, appCfg, logger)
	rooms := &fakeRoomService{activeRooms: map[string]bool{}}

	authCtrl := NewProductAuthController(ProductAuthControllerArgs{AuthModel: authModel, CodeModel: codes})
	meetCtrl := newProductMeetingController(rooms, rooms)

	app := fiber.New()
	adminModel := models.NewProductAdminUserModel(gdb, authModel, logger)
	adminCtrl := NewProductAdminUserController(ProductAdminUserControllerArgs{AdminModel: adminModel})
	RegisterProductRoutes(app, authCtrl, meetCtrl, adminCtrl)
	return app, appCfg
}

func doJSON(app *fiber.App, method, path, token string, body any) (*http.Response, map[string]any) {
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := app.Test(req)
	if err != nil {
		panic(err)
	}
	var out map[string]any
	_ = json.NewDecoder(resp.Body).Decode(&out)
	return resp, out
}

func TestProductAuthHTTPFlow(t *testing.T) {
	app, _ := newProductControllerTestApp(t)

	if resp, _ := doJSON(app, "GET", "/api/v1/auth/me", "", nil); resp.StatusCode != 401 {
		t.Fatalf("expected 401 without token, got %d", resp.StatusCode)
	}
	if resp, _ := doJSON(app, "POST", "/api/v1/meetings/quick", "forged.token.value", map[string]any{}); resp.StatusCode != 401 {
		t.Fatalf("expected 401 with forged token, got %d", resp.StatusCode)
	}

	_, codeRes := doJSON(app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "admin@example.com"})
	devCode, _ := codeRes["dev_code"].(string)
	if devCode == "" {
		t.Fatalf("expected dev_code in log mode, got %+v", codeRes)
	}
	resp, regRes := doJSON(app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": "admin", "password": "Password123!", "email": "admin@example.com", "email_code": devCode,
	})
	if resp.StatusCode != 200 || regRes["status"] != true {
		t.Fatalf("register failed: %d %+v", resp.StatusCode, regRes)
	}
	adminToken := regRes["token"].(string)

	if resp, loginRes := doJSON(app, "POST", "/api/v1/auth/login", "", map[string]any{"username": "admin", "password": "wrong"}); resp.StatusCode != 401 || loginRes["msg"] != "invalid username or password" {
		t.Fatalf("expected 401 invalid credentials, got %d %+v", resp.StatusCode, loginRes)
	}

	_, codeRes2 := doJSON(app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "user@example.com"})
	_, regRes2 := doJSON(app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": "user1", "password": "Password123!", "email": "user@example.com", "email_code": codeRes2["dev_code"],
	})
	userObj := regRes2["user"].(map[string]any)
	if userObj["role"] != "user" {
		t.Fatalf("expected second user role=user, got %+v", userObj)
	}
	userToken := regRes2["token"].(string)

	resp, meRes := doJSON(app, "GET", "/api/v1/auth/me", userToken, nil)
	if resp.StatusCode != 200 || meRes["user"].(map[string]any)["username"] != "user1" {
		t.Fatalf("me failed: %d %+v", resp.StatusCode, meRes)
	}
	_ = adminToken
}

func TestProductMeetingBridgeHTTP(t *testing.T) {
	app, appCfg := newProductControllerTestApp(t)
	_, codeRes := doJSON(app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "u@example.com"})
	respReg, regRes := doJSON(app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": "user1", "password": "Password123!", "email": "u@example.com", "email_code": codeRes["dev_code"],
	})
	tok, ok := regRes["token"].(string)
	if !ok {
		t.Fatalf("register failed: status=%d body=%+v codeRes=%+v", respReg.StatusCode, regRes, codeRes)
	}

	resp, quickRes := doJSON(app, "POST", "/api/v1/meetings/quick", tok, map[string]any{"title": "Quick Sync"})
	if resp.StatusCode != 200 || quickRes["status"] != true {
		t.Fatalf("quick meeting failed: %d %+v", resp.StatusCode, quickRes)
	}
	roomID := quickRes["room_id"].(string)
	joinToken := quickRes["token"].(string)
	claims, err := auth.VerifyPlugNmeetAccessToken(appCfg.Client.ApiKey, appCfg.Client.Secret, joinToken, 0)
	if err != nil || claims.RoomId != roomID || !claims.IsAdmin {
		t.Fatalf("host join token invalid: %+v %v", claims, err)
	}

	if resp, _ := doJSON(app, "POST", "/api/v1/meetings/join", tok, map[string]any{"room_id": "missing-room"}); resp.StatusCode != 404 && resp.StatusCode != 400 {
		t.Fatalf("expected 400/404 for missing room, got %d", resp.StatusCode)
	}
	resp, joinRes := doJSON(app, "POST", "/api/v1/meetings/join", tok, map[string]any{"room_id": roomID})
	if resp.StatusCode != 200 {
		t.Fatalf("join active room failed: %d %+v", resp.StatusCode, joinRes)
	}
	guestClaims, err := auth.VerifyPlugNmeetAccessToken(appCfg.Client.ApiKey, appCfg.Client.Secret, joinRes["token"].(string), 0)
	if err != nil || guestClaims.RoomId != roomID || guestClaims.IsAdmin {
		t.Fatalf("guest join token invalid: %+v %v", guestClaims, err)
	}
}
