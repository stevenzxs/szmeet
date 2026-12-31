package models

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/services/mailer"
	systemsettingsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/systemsettings"
	"github.com/sirupsen/logrus"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
)

const (
	emailCodeTTL       = 10 * time.Minute
	emailCodeCooldown  = 60 * time.Second
	emailCodeMaxTryCnt = 5
)

var (
	ErrEmailCodeCooldown = errors.New("验证码发送过于频繁，请稍后再试")
	ErrEmailCodeInvalid  = errors.New("invalid or expired verification code")
	ErrInvalidEmail      = errors.New("invalid email address")
)

// EmailCodeCooldownError carries the remaining cooldown so HTTP callers can
// return Retry-After while errors.Is(err, ErrEmailCodeCooldown) still works.
type EmailCodeCooldownError struct {
	RetryAfter time.Duration
}

func (e *EmailCodeCooldownError) Error() string {
	return ErrEmailCodeCooldown.Error()
}

func (e *EmailCodeCooldownError) Unwrap() error {
	return ErrEmailCodeCooldown
}

type ProductEmailCodeModel struct {
	db       *gorm.DB
	mailer   mailer.Mailer
	app      *config.AppConfig
	logger   *logrus.Entry
	settings *systemsettingsservice.ProductAdminSystemSettingsModel
}

func NewProductEmailCodeModel(db *gorm.DB, m mailer.Mailer, app *config.AppConfig, logger *logrus.Logger) *ProductEmailCodeModel {
	var settings *systemsettingsservice.ProductAdminSystemSettingsModel
	if db != nil && logger != nil {
		// Registration diagnostics omit SQL, parameters and raw database errors.
		settings = systemsettingsservice.NewProductAdminSystemSettingsModel(db.Session(&gorm.Session{Logger: gormlogger.Discard}), app, logger)
	}
	return &ProductEmailCodeModel{
		db:       db,
		mailer:   m,
		app:      app,
		logger:   logger.WithField("model", "product_email_code"),
		settings: settings,
	}
}

func hashEmailCode(email, code string) string {
	sum := sha256.Sum256([]byte(email + ":" + code))
	return hex.EncodeToString(sum[:])
}

func generateSixDigitCode() (string, error) {
	var b [4]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	n := (uint32(b[0])<<24 | uint32(b[1])<<16 | uint32(b[2])<<8 | uint32(b[3])) % 1000000
	return fmt.Sprintf("%06d", n), nil
}

func (m *ProductEmailCodeModel) SendCode(ctx context.Context, email string) (string, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	if !emailPattern.MatchString(email) || len(email) > 255 {
		return "", ErrInvalidEmail
	}

	var latest dbmodels.EmailVerificationCode
	db := m.db.Session(&gorm.Session{Context: ctx, Logger: gormlogger.Discard})
	err := db.Where("email = ?", email).Order("id DESC").First(&latest).Error
	if err == nil {
		if elapsed := time.Since(latest.CreatedAt); elapsed < emailCodeCooldown {
			remaining := emailCodeCooldown - elapsed
			if remaining <= 0 {
				remaining = time.Second
			}
			return "", &EmailCodeCooldownError{RetryAfter: remaining}
		}
	}
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		m.logSendCodeFailure("precheck", "database_error", 0)
		return "", err
	}

	code, err := generateSixDigitCode()
	if err != nil {
		m.logSendCodeFailure("generate", "random_source_error", 0)
		return "", err
	}
	usedDBSMTP, err := m.sendVerificationCode(ctx, email, code)
	if err != nil {
		// A failed send must not create a verification record or start the
		// 60-second cooldown; the same address can retry immediately.
		return "", err
	}
	rec := &dbmodels.EmailVerificationCode{
		Email:     email,
		CodeHash:  hashEmailCode(email, code),
		ExpiresAt: time.Now().Add(emailCodeTTL),
	}
	if err := db.Create(rec).Error; err != nil {
		m.logSendCodeFailure("persist", "database_error", 0)
		return "", err
	}
	if !usedDBSMTP && m.app != nil && m.app.ProductAuth != nil &&
		m.app.ProductAuth.Email.Provider == "log" && m.app.ProductAuth.Email.ReturnDevCode {
		return code, nil
	}
	return "", nil
}

func (m *ProductEmailCodeModel) logSendCodeFailure(stage, category string, smtpStatus int) {
	fields := logrus.Fields{"stage": stage, "error_category": category}
	if smtpStatus != 0 {
		fields["smtp_status"] = smtpStatus
	}
	m.logger.WithFields(fields).Warn("registration email code send failed")
}

// sendVerificationCode prefers the admin-saved SMTP configuration. When saved
// configuration exists it is authoritative and any JSON/decryption/delivery
// error fails closed; only an absent/empty saved configuration falls back to
// the startup mailer (startup SMTP or explicit log provider).
func (m *ProductEmailCodeModel) sendVerificationCode(ctx context.Context, email, code string) (bool, error) {
	if m.settings != nil {
		smtpCfg, err := m.settings.GetSMTPRuntimeConfig(ctx)
		if err == nil {
			if err := mailer.SendSMTPMessage(*smtpCfg, email, "Verification Code",
				fmt.Sprintf("Your verification code is: %s (valid for 10 minutes)", code),
				10*time.Second); err != nil {
				m.logSendCodeFailure(mailer.SMTPFailureDetails(err))
				return true, err
			}
			return true, nil
		}
		if !errors.Is(err, systemsettingsservice.ErrSMTPNotConfigured) {
			switch {
			case errors.Is(err, systemsettingsservice.ErrInvalidSMTPConfig):
				m.logSendCodeFailure("smtp_config_validate", "invalid_config", 0)
			case errors.Is(err, systemsettingsservice.ErrServerSecretMissing):
				m.logSendCodeFailure("smtp_config_validate", "credential_secret_missing", 0)
			case errors.Is(err, systemsettingsservice.ErrSecretNeedsReentry):
				m.logSendCodeFailure("smtp_config_validate", "credential_decryption_failed", 0)
			default:
				m.logSendCodeFailure("smtp_config_read", "database_error", 0)
			}
			return false, err
		}
	}
	if m.mailer == nil {
		m.logSendCodeFailure("smtp_config_validate", "mailer_not_configured", 0)
		return false, errors.New("mailer is not configured")
	}
	if err := m.mailer.SendVerificationCode(ctx, email, code); err != nil {
		m.logSendCodeFailure(mailer.SMTPFailureDetails(err))
		return false, err
	}
	return false, nil
}

func (m *ProductEmailCodeModel) VerifyAndConsume(ctx context.Context, email, code string) error {
	rec, err := m.CheckCode(ctx, email, code)
	if err != nil {
		return err
	}
	return m.ConsumeCode(ctx, m.db, rec.ID)
}

// CheckCode validates the latest unconsumed code for email. Failed attempts are
// incremented in autocommit mode so a subsequent caller transaction rollback
// cannot undo the lockout counter.
func (m *ProductEmailCodeModel) CheckCode(ctx context.Context, email, code string) (*dbmodels.EmailVerificationCode, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	code = strings.TrimSpace(code)
	var rec dbmodels.EmailVerificationCode
	err := m.db.WithContext(ctx).
		Where("email = ? AND consumed_at IS NULL", email).
		Order("id DESC").
		First(&rec).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrEmailCodeInvalid
		}
		return nil, err
	}
	if time.Now().After(rec.ExpiresAt) || rec.Attempts >= emailCodeMaxTryCnt {
		return nil, ErrEmailCodeInvalid
	}
	if subtle.ConstantTimeCompare([]byte(rec.CodeHash), []byte(hashEmailCode(email, code))) != 1 {
		m.db.WithContext(ctx).Model(&dbmodels.EmailVerificationCode{}).
			Where("id = ? AND consumed_at IS NULL AND attempts < ?", rec.ID, emailCodeMaxTryCnt).
			UpdateColumn("attempts", gorm.Expr("attempts + 1"))
		return nil, ErrEmailCodeInvalid
	}
	return &rec, nil
}

// ConsumeCode atomically marks a previously checked code as consumed within db
// (which may be a caller-managed transaction).
func (m *ProductEmailCodeModel) ConsumeCode(ctx context.Context, db *gorm.DB, id uint64) error {
	res := db.Model(&dbmodels.EmailVerificationCode{}).
		Where("id = ? AND consumed_at IS NULL AND attempts < ?", id, emailCodeMaxTryCnt).
		Update("consumed_at", time.Now())
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected != 1 {
		return ErrEmailCodeInvalid
	}
	return nil
}
