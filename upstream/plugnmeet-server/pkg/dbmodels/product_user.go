package dbmodels

import (
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
)

const (
	RoleAdmin = "admin"
	RoleUser  = "user"

	UserStatusActive   = "active"
	UserStatusDisabled = "disabled"
)

type ProductUser struct {
	ID              uint64     `gorm:"column:id;primaryKey;autoIncrement"`
	Username        string     `gorm:"column:username;type:varchar(64);not null;uniqueIndex:idx_product_users_username"`
	Email           string     `gorm:"column:email;type:varchar(255);not null;uniqueIndex:idx_product_users_email"`
	PasswordHash    string     `gorm:"column:password_hash;type:varchar(255);not null"`
	Role            string     `gorm:"column:role;type:varchar(32);not null;default:'user'"`
	ChineseName     string     `gorm:"column:chinese_name;type:varchar(64);not null;default:''"`
	Status          string     `gorm:"column:status;type:varchar(32);not null;default:'active'"`
	EmailVerifiedAt *time.Time `gorm:"column:email_verified_at"`
	CreatedAt       time.Time  `gorm:"column:created_at;not null;autoCreateTime"`
	UpdatedAt       time.Time  `gorm:"column:updated_at;not null;autoUpdateTime"`
}

func (t *ProductUser) TableName() string {
	return config.FormatDBTable("product_users")
}

// GetID returns the user ID.
func (t *ProductUser) GetID() uint64 {
	return t.ID
}

type SystemState struct {
	ID               uint64 `gorm:"column:id;primaryKey"`
	AdminInitialized bool   `gorm:"column:admin_initialized;not null;default:false"`
}

func (t *SystemState) TableName() string {
	return config.FormatDBTable("system_state")
}
