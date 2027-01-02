package controllers

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/mynaparrot/plugnmeet-protocol/auth"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	systemsettingshttp "github.com/mynaparrot/plugnmeet-server/pkg/http/systemsettings"
	"github.com/mynaparrot/plugnmeet-server/pkg/internal/smtptest"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
	"github.com/mynaparrot/plugnmeet-server/pkg/services/mailer"
	systemsettingsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/systemsettings"
	systemsettingscrypto "github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/crypto"
	"github.com/sirupsen/logrus"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	gormlogger "gorm.io/gorm/logger"
)

type fakeRoomService struct {
	activeRooms   map[string]bool
	createCalls   int
	collideOnNext bool
}

func (f *fakeRoomService) CreateRoom(ctx context.Context, r *plugnmeet.CreateRoomReq) (*plugnmeet.ActiveRoomInfo, error) {
	if f.activeRooms == nil {
		f.activeRooms = map[string]bool{}
	}
	f.createCalls++
	f.activeRooms[r.RoomId] = true
	return &plugnmeet.ActiveRoomInfo{RoomId: r.RoomId, Sid: "session-" + r.RoomId}, nil
}

func (f *fakeRoomService) IsRoomActive(r *plugnmeet.IsRoomActiveReq) (*plugnmeet.IsRoomActiveRes, *plugnmeet.NatsKvRoomInfo, *plugnmeet.RoomMetadata) {
	if f.collideOnNext && !f.activeRooms[r.RoomId] {
		f.collideOnNext = false
		return &plugnmeet.IsRoomActiveRes{IsActive: true}, nil, nil
	}
	return &plugnmeet.IsRoomActiveRes{IsActive: f.activeRooms[r.RoomId]}, nil, nil
}

func (f *fakeRoomService) EndRoom(ctx context.Context, r *plugnmeet.RoomEndReq) (bool, string, plugnmeet.StatusCode) {
	delete(f.activeRooms, r.RoomId)
	return true, "success", plugnmeet.StatusCode_SUCCESS
}

func (f *fakeRoomService) GetPNMJoinToken(ctx context.Context, g *plugnmeet.GenerateTokenReq, backToMainRoom bool) (string, error) {
	return auth.GeneratePlugNmeetJWTAccessToken("plugnmeet", "test-api-secret-0123456789abcdefgh", g.UserInfo.UserId, 600000000000, &plugnmeet.PlugNmeetTokenClaims{
		RoomId:  g.RoomId,
		UserId:  g.UserInfo.UserId,
		Name:    g.UserInfo.Name,
		IsAdmin: g.UserInfo.IsAdmin,
	})
}

type productTestEnv struct {
	app           *fiber.App
	cfg           *config.AppConfig
	rooms         *fakeRoomService
	db            *gorm.DB
	recordings    *fakeRecordingIssuer
	adminMeetCtrl *ProductAdminMeetingController
	scheduleModel *models.ProductScheduleModel
	settingsModel *systemsettingsservice.ProductAdminSystemSettingsModel
	insightsModel *models.InsightsModel
}

const productTestServerSecret = "test-api-secret-0123456789abcdefgh"

func newProductControllerTestApp(t *testing.T) *productTestEnv {
	return newProductControllerTestAppWithConfig(t, fiber.Config{})
}

func newProductControllerTestAppWithConfig(t *testing.T, fiberCfg fiber.Config) *productTestEnv {
	t.Helper()
	gdb, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "ctrl.db")+"?_busy_timeout=10000&_txlock=immediate"), &gorm.Config{Logger: gormlogger.Default.LogMode(gormlogger.Silent)})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := gdb.AutoMigrate(&dbmodels.ProductUser{}, &dbmodels.SystemState{}, &dbmodels.EmailVerificationCode{}, &dbmodels.ScheduledMeeting{}, &dbmodels.MeetingMinutes{}, &dbmodels.MeetingMinutesEntry{}, &dbmodels.SystemSettings{}, &dbmodels.AdminMenu{}, &dbmodels.AdminRole{}, &dbmodels.AdminRoleMenu{}, &dbmodels.AdminRolePermission{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	if err := models.SeedDefaultAdminMenus(context.Background(), gdb); err != nil {
		t.Fatalf("seed admin menus: %v", err)
	}
	if err := models.SeedDefaultAdminRoles(context.Background(), gdb); err != nil {
		t.Fatalf("seed admin roles: %v", err)
	}
	if err := gdb.Exec(`CREATE TABLE IF NOT EXISTS pnm_system_settings (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		theme TEXT NOT NULL DEFAULT 'light',
		smtp_config TEXT,
		meeting_notes_config TEXT,
		updated_at DATETIME NOT NULL,
		updated_by INTEGER NOT NULL DEFAULT 0
	)`).Error; err != nil {
		t.Fatalf("create system settings table: %v", err)
	}
	for _, ddl := range []string{
		`CREATE TABLE ` + (&dbmodels.Recording{}).TableName() + ` (id INTEGER PRIMARY KEY AUTOINCREMENT, record_id TEXT, room_id TEXT, file_path TEXT, published INTEGER DEFAULT 1, size TEXT, created DATETIME DEFAULT CURRENT_TIMESTAMP)`,
		`CREATE TABLE ` + (&dbmodels.RoomArtifact{}).TableName() + ` (id INTEGER PRIMARY KEY AUTOINCREMENT, artifact_id TEXT, room_id TEXT, type TEXT, created DATETIME DEFAULT CURRENT_TIMESTAMP)`,
	} {
		if err := gdb.Exec(ddl).Error; err != nil {
			t.Fatalf("create sqlite recording table: %v", err)
		}
	}
	if err := gdb.Clauses(clause.OnConflict{DoNothing: true}).Create(&dbmodels.SystemState{ID: 1}).Error; err != nil {
		t.Fatalf("seed system_state: %v", err)
	}
	logger := logrus.New()
	logger.SetLevel(logrus.PanicLevel)
	appCfg := &config.AppConfig{
		Client:      config.ClientInfo{ApiKey: "plugnmeet", Secret: productTestServerSecret},
		ProductAuth: &config.ProductAuthConfig{JWTSecret: "product-secret", Email: config.EmailConfig{Provider: "log", ReturnDevCode: true}},
	}
	codes := models.NewProductEmailCodeModel(gdb, mailer.New(appCfg, logger), appCfg, logger)
	authModel := models.NewProductAuthModel(gdb, codes, appCfg, logger)
	rooms := &fakeRoomService{activeRooms: map[string]bool{}}

	roleModel := models.NewProductAdminRoleModel(gdb, logger)
	authCtrl := NewProductAuthController(ProductAuthControllerArgs{AuthModel: authModel, CodeModel: codes, RoleModel: roleModel})
	meetCtrl := newProductMeetingController(rooms, rooms)

	app := fiber.New(fiberCfg)
	adminModel := models.NewProductAdminUserModel(gdb, authModel, logger)
	adminCtrl := NewProductAdminUserController(ProductAdminUserControllerArgs{AdminModel: adminModel})
	menuModel := models.NewProductAdminMenuModel(gdb, logger)
	menuCtrl := NewProductAdminMenuController(ProductAdminMenuControllerArgs{MenuModel: menuModel})
	scheduleModel := models.NewProductScheduleModel(gdb, logger)
	historyModel := models.NewProductHistoryModel(gdb, logger)
	meetCtrl.SetScheduleAndHistory(scheduleModel, historyModel)
	scheduleCtrl := NewProductScheduleController(ProductScheduleControllerArgs{ScheduleModel: scheduleModel})
	recIssuer := &fakeRecordingIssuer{tokens: map[string]string{}}
	insightsModel := models.NewInsightsModel(models.InsightsModelArgs{
		Ctx: context.Background(), AppConfig: appCfg, DB: gdb, Logger: logger,
	})
	adminMeetCtrl := newProductAdminMeetingController(gdb, scheduleModel, historyModel, recIssuer, rooms, insightsModel)
	roleCtrl := NewProductAdminRoleController(ProductAdminRoleControllerArgs{RoleModel: roleModel})
	RegisterProductRoutes(app, authCtrl, meetCtrl, adminCtrl, menuCtrl, scheduleCtrl, adminMeetCtrl, roleCtrl)
	settingsModel := systemsettingsservice.NewProductAdminSystemSettingsModel(gdb, appCfg, logger)
	meetCtrl.SetSettings(settingsModel)
	settingsCtrl := systemsettingshttp.NewProductAdminSystemSettingsController(systemsettingshttp.ProductAdminSystemSettingsControllerArgs{SettingsModel: settingsModel})
	settingsRead := []fiber.Handler{authCtrl.RequirePermission(models.PermissionSettingsRead)}
	settingsUpdate := []fiber.Handler{authCtrl.RequirePermission(models.PermissionSettingsUpdate)}
	systemsettingshttp.RegisterRoutes(app.Group("/api/v1", authCtrl.RequireProductAuth).Group("/admin"), settingsCtrl, settingsRead, settingsUpdate)
	return &productTestEnv{app: app, cfg: appCfg, rooms: rooms, db: gdb, recordings: recIssuer, adminMeetCtrl: adminMeetCtrl, scheduleModel: scheduleModel, settingsModel: settingsModel, insightsModel: insightsModel}
}

func doJSON(app *fiber.App, method, path, token string, body any) (*http.Response, map[string]any) {
	return doJSONWithHeaders(app, method, path, token, body, nil)
}

func doJSONWithHeaders(app *fiber.App, method, path, token string, body any, headers map[string]string) (*http.Response, map[string]any) {
	var buf bytes.Buffer
	if raw, ok := body.([]byte); ok {
		buf.Write(raw)
	} else if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := app.Test(req, fiber.TestConfig{Timeout: 10 * time.Second})
	if err != nil {
		panic(err)
	}
	var out map[string]any
	_ = json.NewDecoder(resp.Body).Decode(&out)
	return resp, out
}

func setControllerSMTPConfig(t *testing.T, gdb *gorm.DB, raw string) {
	t.Helper()
	if err := gdb.Exec(`DELETE FROM pnm_system_settings`).Error; err != nil {
		t.Fatalf("clear system settings: %v", err)
	}
	if raw == "" {
		return
	}
	if err := gdb.Exec(`INSERT INTO pnm_system_settings (id, theme, smtp_config, updated_at, updated_by) VALUES (1, 'light', ?, CURRENT_TIMESTAMP, 0)`, raw).Error; err != nil {
		t.Fatalf("insert system settings: %v", err)
	}
}

func controllerSMTPConfigJSON(t *testing.T, host string, port int, username, password, encryption string) string {
	t.Helper()
	storedPassword := ""
	if password != "" {
		encrypted, err := systemsettingscrypto.EncryptSecret(productTestServerSecret, password)
		if err != nil {
			t.Fatalf("encrypt SMTP password: %v", err)
		}
		storedPassword = encrypted
	}
	raw, err := json.Marshal(map[string]any{
		"server":      host,
		"port":        port,
		"encryption":  encryption,
		"username":    username,
		"password":    storedPassword,
		"fromAddress": "noreply@example.invalid",
		"fromName":    "会聚会议",
	})
	if err != nil {
		t.Fatalf("marshal SMTP config: %v", err)
	}
	return string(raw)
}

func hasCJK(s string) bool {
	for _, r := range s {
		if r >= 0x4e00 && r <= 0x9fff {
			return true
		}
	}
	return false
}

func TestProductAuthHTTPFlow(t *testing.T) {
	app := newProductControllerTestApp(t).app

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

func TestBootstrapStatusAndRegisterAdminHTTP(t *testing.T) {
	env := newProductControllerTestApp(t)
	app := env.app

	resp, statusRes := doJSON(app, "GET", "/api/v1/auth/bootstrap-status", "", nil)
	if resp.StatusCode != 200 || statusRes["status"] != true || statusRes["needs_admin_setup"] != true {
		t.Fatalf("expected initial needs_admin_setup=true, got %d %+v", resp.StatusCode, statusRes)
	}

	resp, regRes := doJSON(app, "POST", "/api/v1/auth/register-admin", "", map[string]any{
		"username": "RootAdmin", "password": "Password123!", "email": "root@example.com",
	})
	if resp.StatusCode != 200 || regRes["status"] != true {
		t.Fatalf("register-admin failed: %d %+v", resp.StatusCode, regRes)
	}
	userObj, ok := regRes["user"].(map[string]any)
	if !ok || userObj["role"] != "admin" || userObj["username"] != "rootadmin" {
		t.Fatalf("expected admin user DTO, got %+v", regRes["user"])
	}
	token, ok := regRes["token"].(string)
	if !ok || token == "" {
		t.Fatalf("expected session token, got %+v", regRes)
	}
	meResp, meRes := doJSON(app, "GET", "/api/v1/auth/me", token, nil)
	meUser, ok := meRes["user"].(map[string]any)
	if meResp.StatusCode != 200 || !ok || meUser["role"] != "admin" {
		t.Fatalf("issued admin token failed /me: %d %+v", meResp.StatusCode, meRes)
	}

	resp, dupRes := doJSON(app, "POST", "/api/v1/auth/register-admin", "", map[string]any{
		"username": "secondadmin", "password": "Password123!", "email": "second@example.com",
	})
	if resp.StatusCode != 403 || dupRes["status"] != false || dupRes["msg"] != "administrator already initialized" {
		t.Fatalf("expected 403 administrator already initialized, got %d %+v", resp.StatusCode, dupRes)
	}

	resp, statusRes = doJSON(app, "GET", "/api/v1/auth/bootstrap-status", "", nil)
	if resp.StatusCode != 200 || statusRes["needs_admin_setup"] != false {
		t.Fatalf("expected needs_admin_setup=false after init, got %d %+v", resp.StatusCode, statusRes)
	}

	var userCount int64
	if err := env.db.Model(&dbmodels.ProductUser{}).Count(&userCount).Error; err != nil || userCount != 1 {
		t.Fatalf("expected exactly 1 user after rejected replay, got count=%d err=%v", userCount, err)
	}
}

func TestRegisterAdminValidationAndNormalRegisterStillRequiresCode(t *testing.T) {
	env := newProductControllerTestApp(t)
	app := env.app

	for _, tc := range []struct {
		name string
		body map[string]any
	}{
		{"invalid email", map[string]any{"username": "admin1", "password": "Password123!", "email": "not-an-email"}},
		{"short password", map[string]any{"username": "admin1", "password": "short", "email": "admin1@example.com"}},
		{"short username", map[string]any{"username": "ab", "password": "Password123!", "email": "admin1@example.com"}},
	} {
		resp, body := doJSON(app, "POST", "/api/v1/auth/register-admin", "", tc.body)
		if resp.StatusCode != 400 || body["status"] != false {
			t.Fatalf("%s: expected 400, got %d %+v", tc.name, resp.StatusCode, body)
		}
	}

	if err := env.db.Create(&dbmodels.ProductUser{
		Username: "existing", Email: "taken@example.com", PasswordHash: "unused", Role: dbmodels.RoleUser, Status: dbmodels.UserStatusActive,
	}).Error; err != nil {
		t.Fatalf("seed existing user: %v", err)
	}
	resp, dupRes := doJSON(app, "POST", "/api/v1/auth/register-admin", "", map[string]any{
		"username": "newadmin", "password": "Password123!", "email": "TAKEN@example.com",
	})
	if resp.StatusCode != 409 || dupRes["msg"] != "email already registered" {
		t.Fatalf("expected 409 for duplicate email, got %d %+v", resp.StatusCode, dupRes)
	}

	resp, statusRes := doJSON(app, "GET", "/api/v1/auth/bootstrap-status", "", nil)
	if resp.StatusCode != 200 || statusRes["needs_admin_setup"] != true {
		t.Fatalf("rejected attempts must not consume admin claim, got %d %+v", resp.StatusCode, statusRes)
	}

	resp, noCodeRes := doJSON(app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": "normaluser", "password": "Password123!", "email": "normal@example.com",
	})
	if resp.StatusCode != 400 || noCodeRes["status"] != false {
		t.Fatalf("expected normal register without email_code to return 400, got %d %+v", resp.StatusCode, noCodeRes)
	}
}

func TestRegisterAdminHTTPAfterInitWithTakenEmailReturns403(t *testing.T) {
	app := newProductControllerTestApp(t).app

	resp, _ := doJSON(app, "POST", "/api/v1/auth/register-admin", "", map[string]any{
		"username": "rootadmin", "password": "Password123!", "email": "root@example.com",
	})
	if resp.StatusCode != 200 {
		t.Fatalf("init first admin failed: %d", resp.StatusCode)
	}

	resp, body := doJSON(app, "POST", "/api/v1/auth/register-admin", "", map[string]any{
		"username": "rootadmin", "password": "Password123!", "email": "root@example.com",
	})
	if resp.StatusCode != 403 || body["msg"] != "administrator already initialized" {
		t.Fatalf("expected 403 with taken email after init, got %d %+v", resp.StatusCode, body)
	}
}

func TestRegisterAdminHTTPConcurrent(t *testing.T) {
	env := newProductControllerTestApp(t)
	app := env.app

	const n = 8
	var wg sync.WaitGroup
	statuses := make([]int, n)
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			resp, _ := doJSON(app, "POST", "/api/v1/auth/register-admin", "", map[string]any{
				"username": fmt.Sprintf("httpadmin%d", i),
				"password": "Password123!",
				"email":    fmt.Sprintf("httpadmin%d@example.com", i),
			})
			statuses[i] = resp.StatusCode
		}(i)
	}
	wg.Wait()

	var okCount, forbiddenCount int
	for _, code := range statuses {
		switch code {
		case 200:
			okCount++
		case 403:
			forbiddenCount++
		}
	}
	if okCount != 1 || forbiddenCount != n-1 {
		t.Fatalf("expected 1x200 and %dx403, got statuses=%v", n-1, statuses)
	}
	var adminCount int64
	if err := env.db.Model(&dbmodels.ProductUser{}).Where("role = ?", dbmodels.RoleAdmin).Count(&adminCount).Error; err != nil || adminCount != 1 {
		t.Fatalf("expected 1 admin in DB, got %d err=%v", adminCount, err)
	}
}

func TestBootstrapStatusRateLimitIndependent(t *testing.T) {
	app := newProductControllerTestApp(t).app

	for i := 0; i < 30; i++ {
		resp, _ := doJSON(app, "POST", "/api/v1/auth/register", "", map[string]any{
			"username": "a", "password": "short", "email": "bad",
		})
		if resp.StatusCode != 400 {
			t.Fatalf("register %d: expected 400, got %d", i+1, resp.StatusCode)
		}
	}
	resp, _ := doJSON(app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": "a", "password": "short", "email": "bad",
	})
	if resp.StatusCode != 429 {
		t.Fatalf("expected 31st register to hit credentialLimiter (429), got %d", resp.StatusCode)
	}

	for i := 0; i < 60; i++ {
		resp, body := doJSON(app, "GET", "/api/v1/auth/bootstrap-status", "", nil)
		if resp.StatusCode != 200 || body["needs_admin_setup"] != true {
			t.Fatalf("bootstrap-status %d: expected independent 200, got %d %+v", i+1, resp.StatusCode, body)
		}
	}
	resp, _ = doJSON(app, "GET", "/api/v1/auth/bootstrap-status", "", nil)
	if resp.StatusCode != 429 {
		t.Fatalf("expected 61st bootstrap-status to return 429, got %d", resp.StatusCode)
	}
}

func TestProductMeetingBridgeHTTP(t *testing.T) {
	env := newProductControllerTestApp(t)
	app, appCfg, rooms := env.app, env.cfg, env.rooms
	_, codeRes := doJSON(app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "u@example.com"})
	respReg, regRes := doJSON(app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": "user1", "password": "Password123!", "email": "u@example.com", "email_code": codeRes["dev_code"],
	})
	tok, ok := regRes["token"].(string)
	if !ok {
		t.Fatalf("register failed: status=%d body=%+v codeRes=%+v", respReg.StatusCode, regRes, codeRes)
	}

	rooms.collideOnNext = true
	longUTF8Title := strings.Repeat("会", 80) // 240 bytes > 200 bytes; must truncate on rune boundary.
	resp, quickRes := doJSON(app, "POST", "/api/v1/meetings/quick", tok, map[string]any{"title": longUTF8Title})
	if resp.StatusCode != 200 || quickRes["status"] != true {
		t.Fatalf("quick meeting failed: %d %+v", resp.StatusCode, quickRes)
	}
	if rooms.createCalls != 1 {
		t.Fatalf("expected CreateRoom to be called once for non-colliding ID, got %d", rooms.createCalls)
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
	// Since quick meetings are now tracked in pnm_scheduled_meetings, the
	// creator re-joining through /meetings/join is recognized as the host via
	// host_user_id and receives an admin token (previously the untracked
	// quick room produced a non-admin token here).
	if err != nil || guestClaims.RoomId != roomID || !guestClaims.IsAdmin {
		t.Fatalf("owner re-join token invalid: %+v %v", guestClaims, err)
	}
}

func TestSendEmailCodeUsesSavedSMTPAndNeverReturnsDevCode(t *testing.T) {
	env := newProductControllerTestApp(t)
	srv, err := smtptest.New("smtp-user", "smtp-pass")
	if err != nil {
		t.Fatalf("start fake SMTP: %v", err)
	}
	defer srv.Close()
	host, port := srv.Addr()
	setControllerSMTPConfig(t, env.db, controllerSMTPConfigJSON(t, host, port, "smtp-user", "smtp-pass", "NONE"))

	resp, body := doJSON(env.app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "saved@example.com"})
	if resp.StatusCode != 200 || body["status"] != true {
		t.Fatalf("saved SMTP send failed: %d %+v", resp.StatusCode, body)
	}
	if _, ok := body["dev_code"]; ok {
		t.Fatalf("response must not contain dev_code when saved SMTP is effective: %+v", body)
	}
	if msgs := srv.Messages(); len(msgs) != 1 || !strings.Contains(msgs[0].To, "saved@example.com") {
		t.Fatalf("expected saved SMTP delivery, got %+v", msgs)
	} else {
		for _, want := range []string{
			"Subject: " + mailer.VerificationCodeSubject,
			"您正在使用云会议（szmeet.whclaw.top）进行邮箱验证，本次验证码为：",
			"验证码 10 分钟内有效。请勿将验证码泄露给他人。",
			"如非本人操作，请忽略本邮件。",
		} {
			if !strings.Contains(msgs[0].Data, want) {
				t.Fatalf("saved SMTP verification mail missing %q: %q", want, msgs[0].Data)
			}
		}
	}

	resp, body = doJSON(env.app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "saved@example.com"})
	if resp.StatusCode != 429 {
		t.Fatalf("expected 429 cooldown, got %d %+v", resp.StatusCode, body)
	}
	if resp.Header.Get("Retry-After") == "" || body["code"] != "email_code_cooldown" {
		t.Fatalf("expected cooldown Retry-After header and stable code, got header=%q body=%+v", resp.Header.Get("Retry-After"), body)
	}
	if seconds, ok := body["retry_after_seconds"].(float64); !ok || seconds < 1 || seconds > 60 {
		t.Fatalf("expected retry_after_seconds in 1..60, got %+v", body["retry_after_seconds"])
	}
	msg, _ := body["msg"].(string)
	if !hasCJK(msg) || strings.Contains(strings.ToLower(msg), "please wait") {
		t.Fatalf("cooldown message must be readable Chinese: %q", msg)
	}
}

func TestSendEmailCodeSavedSMTPFailureNoCooldownAndChinese(t *testing.T) {
	env := newProductControllerTestApp(t)
	setControllerSMTPConfig(t, env.db, `{"server":`)

	for attempt := 1; attempt <= 2; attempt++ {
		resp, body := doJSON(env.app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "fail@example.com"})
		if resp.StatusCode != 500 {
			t.Fatalf("attempt %d: expected 500, got %d %+v", attempt, resp.StatusCode, body)
		}
		if body["status"] != false {
			t.Fatalf("attempt %d: expected status=false, got %+v", attempt, body)
		}
		if body["code"] != "email_code_send_failed" {
			t.Fatalf("attempt %d: expected stable failure code, got %+v", attempt, body)
		}
		if _, ok := body["dev_code"]; ok {
			t.Fatalf("attempt %d: failed saved SMTP response must not contain dev_code", attempt)
		}
		msg, _ := body["msg"].(string)
		if !hasCJK(msg) || strings.Contains(strings.ToLower(msg), "failed to send") {
			t.Fatalf("attempt %d: expected Chinese failure message, got %q", attempt, msg)
		}
	}
	var recordCount int64
	if err := env.db.Model(&dbmodels.EmailVerificationCode{}).Where("email = ?", "fail@example.com").Count(&recordCount).Error; err != nil {
		t.Fatalf("count verification codes: %v", err)
	}
	if recordCount != 0 {
		t.Fatalf("failed sends must not create verification records, got %d", recordCount)
	}

	resp, body := doJSON(env.app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "not-an-email"})
	if resp.StatusCode != 400 || body["msg"] != "invalid email address" {
		t.Fatalf("invalid email behavior changed: %d %+v", resp.StatusCode, body)
	}

	// With no saved SMTP config, explicit log-provider dev mode remains intact.
	setControllerSMTPConfig(t, env.db, "")
	resp, body = doJSON(env.app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "logmode@example.com"})
	if resp.StatusCode != 200 || body["status"] != true {
		t.Fatalf("log mode send failed: %d %+v", resp.StatusCode, body)
	}
	devCode, _ := body["dev_code"].(string)
	if len(devCode) != 6 {
		t.Fatalf("expected 6-digit dev_code in explicit log mode, got %+v", body)
	}
	resp, body = doJSON(env.app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "logmode@example.com"})
	if resp.StatusCode != 429 {
		t.Fatalf("expected 429 cooldown in log mode, got %d %+v", resp.StatusCode, body)
	}
	msg, _ := body["msg"].(string)
	if !hasCJK(msg) || strings.Contains(strings.ToLower(msg), "please wait") {
		t.Fatalf("cooldown message must be Chinese: %q", msg)
	}
}

func TestEmailCodeLimiterIsolatesByEmailWhenProxyUntrusted(t *testing.T) {
	env := newProductControllerTestApp(t)
	for i := 0; i < 21; i++ {
		resp, body := doJSONWithHeaders(env.app, "POST", "/api/v1/auth/email-code", "", map[string]any{
			"email": fmt.Sprintf("untrusted-%d@example.com", i),
		}, map[string]string{"X-Forwarded-For": "203.0.113.99"})
		if resp.StatusCode != 200 || body["status"] != true {
			t.Fatalf("request %d: untrusted X-Forwarded-For must not share an IP bucket, got %d %+v", i+1, resp.StatusCode, body)
		}
	}
}

func TestEmailCodeLimiterUsesTrustedProxyClientIP(t *testing.T) {
	env := newProductControllerTestAppWithConfig(t, fiber.Config{
		TrustProxy:       true,
		ProxyHeader:      "X-Forwarded-For",
		TrustProxyConfig: fiber.TrustProxyConfig{Proxies: []string{"0.0.0.0"}},
	})
	const clientA = "203.0.113.50"
	for i := 0; i < 21; i++ {
		resp, body := doJSONWithHeaders(env.app, "POST", "/api/v1/auth/email-code", "", map[string]any{
			"email": fmt.Sprintf("proxy-%d@example.com", i),
		}, map[string]string{"X-Forwarded-For": clientA})
		if i < 20 {
			if resp.StatusCode != 200 || body["status"] != true {
				t.Fatalf("request %d: expected 200 for trusted client A, got %d %+v", i+1, resp.StatusCode, body)
			}
			continue
		}
		if resp.StatusCode != 429 {
			t.Fatalf("request 21: expected trusted client A to hit limiter, got %d %+v", resp.StatusCode, body)
		}
		if resp.Header.Get("Retry-After") == "" || body["code"] != "rate_limit_exceeded" {
			t.Fatalf("expected limiter Retry-After header and stable code, got header=%q body=%+v", resp.Header.Get("Retry-After"), body)
		}
		msg, _ := body["msg"].(string)
		if !hasCJK(msg) {
			t.Fatalf("rate-limit message must be Chinese: %q", msg)
		}
	}
	resp, body := doJSONWithHeaders(env.app, "POST", "/api/v1/auth/email-code", "", map[string]any{
		"email": "proxy-other@example.com",
	}, map[string]string{"X-Forwarded-For": "203.0.113.51"})
	if resp.StatusCode != 200 {
		t.Fatalf("different trusted client IP must have its own bucket, got %d %+v", resp.StatusCode, body)
	}
}

func TestEmailCodeLimiterSkipsFailedAndInvalidRequests(t *testing.T) {
	trustedCfg := fiber.Config{
		TrustProxy:       true,
		ProxyHeader:      "X-Forwarded-For",
		TrustProxyConfig: fiber.TrustProxyConfig{Proxies: []string{"0.0.0.0"}},
	}

	env := newProductControllerTestAppWithConfig(t, trustedCfg)
	setControllerSMTPConfig(t, env.db, `{"server":`)
	const clientIP = "203.0.113.60"
	for i := 0; i < 25; i++ {
		resp, body := doJSONWithHeaders(env.app, "POST", "/api/v1/auth/email-code", "", map[string]any{
			"email": fmt.Sprintf("failed-%d@example.com", i),
		}, map[string]string{"X-Forwarded-For": clientIP})
		if resp.StatusCode != 500 {
			t.Fatalf("failure %d: expected 500, got %d %+v", i+1, resp.StatusCode, body)
		}
	}
	setControllerSMTPConfig(t, env.db, "")
	resp, body := doJSONWithHeaders(env.app, "POST", "/api/v1/auth/email-code", "", map[string]any{
		"email": "after-failures@example.com",
	}, map[string]string{"X-Forwarded-For": clientIP})
	if resp.StatusCode != 200 {
		t.Fatalf("failed sends must not consume limiter bucket, got %d %+v", resp.StatusCode, body)
	}

	envInvalid := newProductControllerTestAppWithConfig(t, trustedCfg)
	const clientIPInvalid = "203.0.113.70"
	for i := 0; i < 25; i++ {
		resp, body := doJSONWithHeaders(envInvalid.app, "POST", "/api/v1/auth/email-code", "", []byte(`{"email":`),
			map[string]string{"X-Forwarded-For": clientIPInvalid})
		if resp.StatusCode != 400 {
			t.Fatalf("invalid request %d: expected 400, got %d %+v", i+1, resp.StatusCode, body)
		}
	}
	resp, body = doJSONWithHeaders(envInvalid.app, "POST", "/api/v1/auth/email-code", "", map[string]any{
		"email": "after-invalid@example.com",
	}, map[string]string{"X-Forwarded-For": clientIPInvalid})
	if resp.StatusCode != 200 {
		t.Fatalf("400 responses must not consume limiter bucket, got %d %+v", resp.StatusCode, body)
	}
}
