package models

import (
	"context"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
)

type fakeMailer struct {
	mu        sync.Mutex
	lastEmail string
	lastCode  string
}

func (f *fakeMailer) SendVerificationCode(ctx context.Context, toEmail, code string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.lastEmail = toEmail
	f.lastCode = code
	return nil
}

func newEmailCodeTestModel(t *testing.T) (*ProductEmailCodeModel, *gorm.DB, *fakeMailer) {
	t.Helper()
	gdb, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "test.db")), &gorm.Config{Logger: gormlogger.Default.LogMode(gormlogger.Silent)})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := gdb.AutoMigrate(&dbmodels.EmailVerificationCode{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	fm := &fakeMailer{}
	logger := logrus.New()
	logger.SetLevel(logrus.PanicLevel)
	app := &config.AppConfig{ProductAuth: &config.ProductAuthConfig{Email: config.EmailConfig{Provider: "log", ReturnDevCode: true}}}
	return NewProductEmailCodeModel(gdb, fm, app, logger), gdb, fm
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
