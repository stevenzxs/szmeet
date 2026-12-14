package dbmodels

import (
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
)

type EmailVerificationCode struct {
	ID         uint64     `gorm:"column:id;primaryKey;autoIncrement"`
	Email      string     `gorm:"column:email;type:varchar(255);not null;index:idx_email_codes_email_created,priority:1"`
	CodeHash   string     `gorm:"column:code_hash;type:varchar(64);not null"`
	ExpiresAt  time.Time  `gorm:"column:expires_at;not null"`
	ConsumedAt *time.Time `gorm:"column:consumed_at"`
	Attempts   int        `gorm:"column:attempts;not null;default:0"`
	CreatedAt  time.Time  `gorm:"column:created_at;not null;autoCreateTime;index:idx_email_codes_email_created,priority:2"`
}

func (t *EmailVerificationCode) TableName() string {
	return config.FormatDBTable("email_verification_codes")
}
