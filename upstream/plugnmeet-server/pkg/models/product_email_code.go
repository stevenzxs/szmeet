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
	"github.com/sirupsen/logrus"
	"gorm.io/gorm"
)

const (
	emailCodeTTL       = 10 * time.Minute
	emailCodeCooldown  = 60 * time.Second
	emailCodeMaxTryCnt = 5
)

var (
	ErrEmailCodeCooldown = errors.New("please wait before requesting another code")
	ErrEmailCodeInvalid  = errors.New("invalid or expired verification code")
	ErrInvalidEmail      = errors.New("invalid email address")
)

type ProductEmailCodeModel struct {
	db     *gorm.DB
	mailer mailer.Mailer
	app    *config.AppConfig
	logger *logrus.Entry
}

func NewProductEmailCodeModel(db *gorm.DB, m mailer.Mailer, app *config.AppConfig, logger *logrus.Logger) *ProductEmailCodeModel {
	return &ProductEmailCodeModel{
		db:     db,
		mailer: m,
		app:    app,
		logger: logger.WithField("model", "product_email_code"),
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
	err := m.db.WithContext(ctx).Where("email = ?", email).Order("id DESC").First(&latest).Error
	if err == nil && time.Since(latest.CreatedAt) < emailCodeCooldown {
		return "", ErrEmailCodeCooldown
	}
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return "", err
	}

	code, err := generateSixDigitCode()
	if err != nil {
		return "", err
	}
	rec := &dbmodels.EmailVerificationCode{
		Email:     email,
		CodeHash:  hashEmailCode(email, code),
		ExpiresAt: time.Now().Add(emailCodeTTL),
	}
	if err := m.db.WithContext(ctx).Create(rec).Error; err != nil {
		return "", err
	}
	if err := m.mailer.SendVerificationCode(ctx, email, code); err != nil {
		return "", err
	}
	if m.app != nil && m.app.ProductAuth != nil &&
		m.app.ProductAuth.Email.Provider == "log" && m.app.ProductAuth.Email.ReturnDevCode {
		return code, nil
	}
	return "", nil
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
