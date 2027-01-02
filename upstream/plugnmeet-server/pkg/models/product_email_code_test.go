package models

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/internal/smtptest"
	"github.com/mynaparrot/plugnmeet-server/pkg/services/mailer"
	systemsettingscrypto "github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/crypto"
	"github.com/sirupsen/logrus"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
)

const testEmailCodeSecret = "0123456789abcdef0123456789abcdef"

type fakeMailer struct {
	mu        sync.Mutex
	lastEmail string
	lastCode  string
	calls     int
	err       error
}

func (f *fakeMailer) SendVerificationCode(ctx context.Context, toEmail, code string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls++
	f.lastEmail = toEmail
	f.lastCode = code
	return f.err
}

func newEmailCodeTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	gdb, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "test.db")), &gorm.Config{Logger: gormlogger.Default.LogMode(gormlogger.Silent)})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := gdb.AutoMigrate(&dbmodels.EmailVerificationCode{}); err != nil {
		t.Fatalf("migrate: %v", err)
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
	return gdb
}

func newEmailCodeTestModel(t *testing.T) (*ProductEmailCodeModel, *gorm.DB, *fakeMailer) {
	t.Helper()
	gdb := newEmailCodeTestDB(t)
	fm := &fakeMailer{}
	logger := logrus.New()
	logger.SetLevel(logrus.PanicLevel)
	app := &config.AppConfig{
		Client:      config.ClientInfo{Secret: testEmailCodeSecret},
		ProductAuth: &config.ProductAuthConfig{Email: config.EmailConfig{Provider: "log", ReturnDevCode: true}},
	}
	return NewProductEmailCodeModel(gdb, fm, app, logger), gdb, fm
}

func testLogger() *logrus.Logger {
	logger := logrus.New()
	logger.SetLevel(logrus.PanicLevel)
	return logger
}

func testSMTPConfigJSON(t *testing.T, server string, port int, username, password, encryption string) string {
	t.Helper()
	storedPassword := ""
	if password != "" {
		encrypted, err := systemsettingscrypto.EncryptSecret(testEmailCodeSecret, password)
		if err != nil {
			t.Fatalf("encrypt SMTP password: %v", err)
		}
		storedPassword = encrypted
	}
	raw, err := json.Marshal(map[string]any{
		"server":      server,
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

func saveTestSMTPConfig(t *testing.T, gdb *gorm.DB, raw string) {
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

func countEmailCodeRecords(t *testing.T, gdb *gorm.DB, email string) int64 {
	t.Helper()
	var count int64
	if err := gdb.Model(&dbmodels.EmailVerificationCode{}).Where("email = ?", email).Count(&count).Error; err != nil {
		t.Fatalf("count verification codes: %v", err)
	}
	return count
}

func extractVerificationCode(t *testing.T, data string) string {
	t.Helper()
	const marker = "本次验证码为："
	idx := strings.Index(data, marker)
	if idx < 0 || idx+len(marker)+6 > len(data) {
		t.Fatalf("verification code marker missing in mail: %q", data)
	}
	code := data[idx+len(marker) : idx+len(marker)+6]
	for _, ch := range code {
		if ch < '0' || ch > '9' {
			t.Fatalf("expected 6-digit verification code, got %q", code)
		}
	}
	return code
}

func TestProductEmailCodeSendAndConsume(t *testing.T) {
	m, gdb, fm := newEmailCodeTestModel(t)
	ctx := context.Background()

	devCode, err := m.SendCode(ctx, "Alice@Example.com")
	if err != nil {
		t.Fatalf("SendCode failed: %v", err)
	}
	if len(devCode) != 6 || devCode != fm.lastCode {
		t.Fatalf("expected 6-digit dev code matching mailer, got %q vs %q", devCode, fm.lastCode)
	}
	var stored dbmodels.EmailVerificationCode
	if err := gdb.First(&stored).Error; err != nil {
		t.Fatalf("load stored code: %v", err)
	}
	if stored.Email != "alice@example.com" || stored.CodeHash == devCode || strings.Contains(stored.CodeHash, devCode) {
		t.Fatalf("code must be normalized and stored hashed: %+v", stored)
	}
	if _, err := m.SendCode(ctx, "alice@example.com"); err == nil {
		t.Fatal("expected cooldown error on immediate resend")
	}
	if err := m.VerifyAndConsume(ctx, "alice@example.com", devCode); err != nil {
		t.Fatalf("VerifyAndConsume failed: %v", err)
	}
	if err := gdb.First(&stored, stored.ID).Error; err != nil || stored.ConsumedAt == nil {
		t.Fatalf("expected ConsumedAt to be set: %v", err)
	}
	if err := m.VerifyAndConsume(ctx, "alice@example.com", devCode); err == nil {
		t.Fatal("expected replayed code to be rejected")
	}
}

func TestProductEmailCodeAttemptLimitAndExpiry(t *testing.T) {
	m, gdb, _ := newEmailCodeTestModel(t)
	ctx := context.Background()

	code, err := m.SendCode(ctx, "bob@example.com")
	if err != nil {
		t.Fatalf("SendCode failed: %v", err)
	}
	for i := 0; i < 5; i++ {
		if err := m.VerifyAndConsume(ctx, "bob@example.com", "000000"); err == nil {
			t.Fatalf("expected wrong attempt %d to fail", i+1)
		}
	}
	if err := m.VerifyAndConsume(ctx, "bob@example.com", code); err == nil {
		t.Fatal("expected code locked after 5 wrong attempts")
	}

	gdb.Model(&dbmodels.EmailVerificationCode{}).Where("1 = 1").Update("attempts", 0)
	gdb.Model(&dbmodels.EmailVerificationCode{}).Where("1 = 1").Update("expires_at", time.Now().Add(-time.Minute))
	if err := m.VerifyAndConsume(ctx, "bob@example.com", code); err == nil {
		t.Fatal("expected expired code to be rejected")
	}
}

func TestSendCodeHidesDevCodeUnlessExplicitlyEnabled(t *testing.T) {
	m, _, _ := newEmailCodeTestModel(t)
	m.app.ProductAuth.Email.ReturnDevCode = false
	devCode, err := m.SendCode(context.Background(), "nodev@example.com")
	if err != nil {
		t.Fatalf("SendCode failed: %v", err)
	}
	if devCode != "" {
		t.Fatalf("expected empty devCode when ReturnDevCode=false, got %q", devCode)
	}
}

func TestSendCodeUsesSavedSMTPOverStartupLog(t *testing.T) {
	m, gdb, fm := newEmailCodeTestModel(t)
	srv, err := smtptest.New("smtp-user", "smtp-pass")
	if err != nil {
		t.Fatalf("start fake SMTP: %v", err)
	}
	defer srv.Close()
	host, port := srv.Addr()
	saveTestSMTPConfig(t, gdb, testSMTPConfigJSON(t, host, port, "smtp-user", "smtp-pass", "NONE"))

	ctx := context.Background()
	devCode, err := m.SendCode(ctx, "saved@example.com")
	if err != nil {
		t.Fatalf("SendCode via saved SMTP failed: %v", err)
	}
	if devCode != "" {
		t.Fatalf("dev_code must not be returned when saved SMTP is effective, got %q", devCode)
	}
	if fm.calls != 0 {
		t.Fatalf("startup log mailer must not be used when saved SMTP exists (calls=%d)", fm.calls)
	}
	msgs := srv.Messages()
	if len(msgs) != 1 {
		t.Fatalf("expected 1 SMTP message, got %d", len(msgs))
	}
	if !strings.Contains(msgs[0].To, "saved@example.com") {
		t.Fatalf("unexpected recipient: %q", msgs[0].To)
	}
	if msgs[0].AuthUser != "smtp-user" || msgs[0].AuthPass != "smtp-pass" {
		t.Fatalf("SMTP credentials were not decrypted and used")
	}
	if !strings.Contains(msgs[0].Data, "From: 云会议 <noreply@example.invalid>") {
		t.Fatalf("legacy saved fromName must resolve to 云会议: %q", msgs[0].Data)
	}
	code := extractVerificationCode(t, msgs[0].Data)
	if err := m.VerifyAndConsume(ctx, "saved@example.com", code); err != nil {
		t.Fatalf("code delivered over SMTP did not verify: %v", err)
	}
}

func TestSendCodeSavedSMTPFailuresFailClosedWithoutCooldown(t *testing.T) {
	closedHost, closedPort := closedLocalPort(t)
	srv, err := smtptest.New("", "")
	if err != nil {
		t.Fatalf("start fake SMTP: %v", err)
	}
	defer srv.Close()
	srv.SetRejectRcpt(true)
	host, port := srv.Addr()

	legacyCipher, err := systemsettingscrypto.EncryptSecret("00000000000000000000000000000000", "smtp-pass")
	if err != nil {
		t.Fatalf("encrypt with wrong key: %v", err)
	}
	decryptFailJSON, _ := json.Marshal(map[string]any{
		"server": host, "port": port, "encryption": "NONE",
		"username": "smtp-user", "password": legacyCipher,
		"fromAddress": "noreply@example.invalid", "fromName": "会聚会议",
	})

	cases := []struct {
		name   string
		config string
	}{
		{"invalid JSON", `{"server":`},
		{"decrypt failure", string(decryptFailJSON)},
		{"connection failure", testSMTPConfigJSON(t, closedHost, closedPort, "", "", "NONE")},
		{"delivery failure", testSMTPConfigJSON(t, host, port, "", "", "NONE")},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			m, gdb, fm := newEmailCodeTestModel(t)
			saveTestSMTPConfig(t, gdb, tc.config)
			ctx := context.Background()
			for attempt := 1; attempt <= 2; attempt++ {
				_, err := m.SendCode(ctx, "fail@example.com")
				if err == nil {
					t.Fatalf("attempt %d: expected error, got nil", attempt)
				}
				if errors.Is(err, ErrEmailCodeCooldown) {
					t.Fatalf("attempt %d: failed send must not enter cooldown: %v", attempt, err)
				}
			}
			if got := countEmailCodeRecords(t, gdb, "fail@example.com"); got != 0 {
				t.Fatalf("failed send must not persist a verification record, got %d", got)
			}
			if fm.calls != 0 {
				t.Fatalf("startup log mailer must not be used for saved SMTP failures (calls=%d)", fm.calls)
			}
		})
	}
}

func TestSendCodeRetrySucceedsAfterSavedSMTPFailureWithoutCooldown(t *testing.T) {
	m, gdb, fm := newEmailCodeTestModel(t)
	srv, err := smtptest.New("", "")
	if err != nil {
		t.Fatalf("start fake SMTP: %v", err)
	}
	defer srv.Close()
	host, port := srv.Addr()
	ctx := context.Background()

	saveTestSMTPConfig(t, gdb, `{"server":`)
	if _, err := m.SendCode(ctx, "retry@example.com"); err == nil {
		t.Fatal("expected invalid saved config to fail")
	}
	if got := countEmailCodeRecords(t, gdb, "retry@example.com"); got != 0 {
		t.Fatalf("expected no record after failed send, got %d", got)
	}

	saveTestSMTPConfig(t, gdb, testSMTPConfigJSON(t, host, port, "", "", "NONE"))
	devCode, err := m.SendCode(ctx, "retry@example.com")
	if err != nil {
		t.Fatalf("immediate retry after failure should succeed, got %v", err)
	}
	if devCode != "" {
		t.Fatalf("expected no dev_code for saved SMTP, got %q", devCode)
	}
	if fm.calls != 0 {
		t.Fatalf("unexpected startup mailer fallback")
	}
	if got := countEmailCodeRecords(t, gdb, "retry@example.com"); got != 1 {
		t.Fatalf("expected 1 verification record, got %d", got)
	}
	if len(srv.Messages()) != 1 {
		t.Fatalf("expected 1 delivered message, got %d", len(srv.Messages()))
	}
}

func TestSendCodeResolvesSavedSMTPFromName(t *testing.T) {
	cases := []struct {
		name, saved, startup, want string
	}{
		{"saved current brand", "云会议", "启动自定义", "云会议"},
		{"saved legacy plugNmeet uses startup", "plugNmeet", "启动自定义", "启动自定义"},
		{"saved legacy 会聚会议 uses startup", "会聚会议", "启动自定义", "启动自定义"},
		{"saved empty uses startup", "", "启动自定义", "启动自定义"},
		{"custom saved value preserved", "我的会议", "启动自定义", "我的会议"},
		{"startup empty falls back to default", "plugNmeet", "", "云会议"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			gdb := newEmailCodeTestDB(t)
			srv, err := smtptest.New("", "")
			if err != nil {
				t.Fatalf("start fake SMTP: %v", err)
			}
			defer srv.Close()
			host, port := srv.Addr()
			app := &config.AppConfig{
				Client: config.ClientInfo{Secret: testEmailCodeSecret},
				ProductAuth: &config.ProductAuthConfig{Email: config.EmailConfig{
					Provider: "log",
					FromName: tc.startup,
				}},
			}
			logger := testLogger()
			m := NewProductEmailCodeModel(gdb, mailer.New(app, logger), app, logger)

			raw, err := json.Marshal(map[string]any{
				"server": host, "port": port, "encryption": "NONE",
				"fromAddress": "noreply@example.invalid", "fromName": tc.saved,
			})
			if err != nil {
				t.Fatalf("marshal config: %v", err)
			}
			saveTestSMTPConfig(t, gdb, string(raw))
			if _, err := m.SendCode(context.Background(), "fromname@example.com"); err != nil {
				t.Fatalf("SendCode failed: %v", err)
			}
			msgs := srv.Messages()
			if len(msgs) != 1 {
				t.Fatalf("expected 1 message, got %d", len(msgs))
			}
			wantHeader := "From: " + tc.want + " <noreply@example.invalid>"
			if !strings.Contains(msgs[0].Data, wantHeader) {
				t.Fatalf("want %q in mail, got %q", wantHeader, msgs[0].Data)
			}
		})
	}
}

func TestSendCodeFallsBackToStartupSMTPWithoutSavedConfig(t *testing.T) {
	gdb := newEmailCodeTestDB(t)
	srv, err := smtptest.New("", "")
	if err != nil {
		t.Fatalf("start fake SMTP: %v", err)
	}
	defer srv.Close()
	host, port := srv.Addr()
	app := &config.AppConfig{
		Client: config.ClientInfo{Secret: testEmailCodeSecret},
		ProductAuth: &config.ProductAuthConfig{Email: config.EmailConfig{
			Provider:      "smtp",
			ReturnDevCode: true,
			SMTPHost:      host,
			SMTPPort:      port,
			FromAddress:   "noreply@example.invalid",
			FromName:      "会聚会议",
		}},
	}
	logger := testLogger()
	m := NewProductEmailCodeModel(gdb, mailer.New(app, logger), app, logger)

	devCode, err := m.SendCode(context.Background(), "startup@example.com")
	if err != nil {
		t.Fatalf("SendCode via startup SMTP failed: %v", err)
	}
	if devCode != "" {
		t.Fatalf("startup SMTP must not return dev_code even when return_dev_code=true, got %q", devCode)
	}
	if len(srv.Messages()) != 1 {
		t.Fatalf("expected 1 message from startup SMTP, got %d", len(srv.Messages()))
	}
	if got := srv.Messages()[0].Data; !strings.Contains(got, "From: 云会议 <noreply@example.invalid>") {
		t.Fatalf("legacy startup fromName must resolve to 云会议: %q", got)
	}
	if got := countEmailCodeRecords(t, gdb, "startup@example.com"); got != 1 {
		t.Fatalf("expected 1 verification record, got %d", got)
	}
}

func TestSendCodeStartupSMTPFailureDoesNotStartCooldown(t *testing.T) {
	gdb := newEmailCodeTestDB(t)
	host, port := closedLocalPort(t)
	app := &config.AppConfig{
		Client: config.ClientInfo{Secret: testEmailCodeSecret},
		ProductAuth: &config.ProductAuthConfig{Email: config.EmailConfig{
			Provider: "smtp",
			SMTPHost: host,
			SMTPPort: port,
		}},
	}
	logger := testLogger()
	m := NewProductEmailCodeModel(gdb, mailer.New(app, logger), app, logger)
	ctx := context.Background()
	for attempt := 1; attempt <= 2; attempt++ {
		if _, err := m.SendCode(ctx, "startup-fail@example.com"); err == nil {
			t.Fatalf("attempt %d: expected startup SMTP failure", attempt)
		} else if errors.Is(err, ErrEmailCodeCooldown) {
			t.Fatalf("attempt %d: failure must not start cooldown: %v", attempt, err)
		}
	}
	if got := countEmailCodeRecords(t, gdb, "startup-fail@example.com"); got != 0 {
		t.Fatalf("expected no verification record after failed send, got %d", got)
	}
}

func TestSendCodeInvalidEmailAndCooldownMessageUnchanged(t *testing.T) {
	m, gdb, fm := newEmailCodeTestModel(t)
	ctx := context.Background()
	if _, err := m.SendCode(ctx, "not-an-email"); !errors.Is(err, ErrInvalidEmail) {
		t.Fatalf("expected ErrInvalidEmail, got %v", err)
	}
	if fm.calls != 0 {
		t.Fatalf("invalid email must not reach mailer")
	}

	if _, err := m.SendCode(ctx, "cooldown@example.com"); err != nil {
		t.Fatalf("first send failed: %v", err)
	}
	if got := countEmailCodeRecords(t, gdb, "cooldown@example.com"); got != 1 {
		t.Fatalf("expected 1 record after success, got %d", got)
	}
	_, err := m.SendCode(ctx, "cooldown@example.com")
	if !errors.Is(err, ErrEmailCodeCooldown) {
		t.Fatalf("expected ErrEmailCodeCooldown, got %v", err)
	}
	var cooldownErr *EmailCodeCooldownError
	if !errors.As(err, &cooldownErr) || cooldownErr.RetryAfter <= 0 || cooldownErr.RetryAfter > time.Minute {
		t.Fatalf("expected cooldown retry-after within 60s, got %+v", cooldownErr)
	}
	if msg := ErrEmailCodeCooldown.Error(); !hasCJKTest(msg) {
		t.Fatalf("cooldown message must be readable Chinese, got %q", msg)
	}
	if got := countEmailCodeRecords(t, gdb, "cooldown@example.com"); got != 1 {
		t.Fatalf("cooldown rejection must not add a record, got %d", got)
	}
}

func closedLocalPort(t *testing.T) (string, int) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen for closed port: %v", err)
	}
	host, portStr, err := net.SplitHostPort(ln.Addr().String())
	if err != nil {
		_ = ln.Close()
		t.Fatalf("split closed port: %v", err)
	}
	var port int
	if _, err := fmt.Sscanf(portStr, "%d", &port); err != nil {
		_ = ln.Close()
		t.Fatalf("parse closed port: %v", err)
	}
	_ = ln.Close()
	return host, port
}

func hasCJKTest(s string) bool {
	for _, r := range s {
		if r >= 0x4e00 && r <= 0x9fff {
			return true
		}
	}
	return false
}
