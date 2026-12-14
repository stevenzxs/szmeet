package models

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var (
	ErrCannotDisableSelf = errors.New("cannot disable your own account")
	ErrLastActiveAdmin   = errors.New("cannot disable the last active admin")
	ErrUserNotFound      = errors.New("user not found")
	ErrInvalidUserInput  = errors.New("invalid user parameters")
)

type ProductAdminUserModel struct {
	db     *gorm.DB
	logger *logrus.Entry
}

func NewProductAdminUserModel(db *gorm.DB, auth *ProductAuthModel, logger *logrus.Logger) *ProductAdminUserModel {
	return &ProductAdminUserModel{db: db, logger: logger.WithField("model", "product_admin_user")}
}

func (m *ProductAdminUserModel) ListUsers(ctx context.Context, keyword, status, role string, page, pageSize int) ([]dbmodels.ProductUser, int64, error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 || pageSize > 100 {
		pageSize = 20
	}
	q := m.db.WithContext(ctx).Model(&dbmodels.ProductUser{})
	keyword = strings.TrimSpace(keyword)
	if keyword != "" {
		like := "%" + strings.ToLower(keyword) + "%"
		q = q.Where("LOWER(username) LIKE ? OR LOWER(email) LIKE ?", like, like)
	}
	if status == dbmodels.UserStatusActive || status == dbmodels.UserStatusDisabled {
		q = q.Where("status = ?", status)
	}
	if role == dbmodels.RoleAdmin || role == dbmodels.RoleUser {
		q = q.Where("role = ?", role)
	}
	var total int64
	if err := q.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var users []dbmodels.ProductUser
	err := q.Order("id DESC").Offset((page - 1) * pageSize).Limit(pageSize).Find(&users).Error
	return users, total, err
}

func (m *ProductAdminUserModel) CreateUser(ctx context.Context, username, email, password string, generate bool) (*dbmodels.ProductUser, string, error) {
	username = strings.ToLower(strings.TrimSpace(username))
	email = strings.ToLower(strings.TrimSpace(email))
	if !usernamePattern.MatchString(username) || !emailPattern.MatchString(email) {
		return nil, "", ErrInvalidUserInput
	}
	plain := password
	if generate || plain == "" {
		var err error
		plain, err = GenerateRandomPassword(16)
		if err != nil {
			return nil, "", err
		}
	}
	if len(plain) < 8 || len(plain) > 72 {
		return nil, "", ErrInvalidUserInput
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(plain), bcryptCost)
	if err != nil {
		return nil, "", err
	}
	now := time.Now()
	user := &dbmodels.ProductUser{
		Username:        username,
		Email:           email,
		PasswordHash:    string(hash),
		Role:            dbmodels.RoleUser,
		Status:          dbmodels.UserStatusActive,
		EmailVerifiedAt: &now,
	}
	if err := m.db.WithContext(ctx).Create(user).Error; err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") || strings.Contains(strings.ToLower(err.Error()), "duplicate") {
			return nil, "", ErrUsernameTaken
		}
		return nil, "", err
	}
	m.logger.WithFields(logrus.Fields{
		"audit_action": "admin_create_user",
		"target_id":    user.ID,
		"target_name":  user.Username,
		"generated_pw": generate || password == "",
	}).Info("admin user audit")
	return user, plain, nil
}

func (m *ProductAdminUserModel) UpdateUser(ctx context.Context, actorID, targetID uint64, status, newPassword string) error {
	if status != "" && status != dbmodels.UserStatusActive && status != dbmodels.UserStatusDisabled {
		return ErrInvalidUserInput
	}
	if newPassword != "" && (len(newPassword) < 8 || len(newPassword) > 72) {
		return ErrInvalidUserInput
	}
	return m.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var target dbmodels.ProductUser
		if err := tx.First(&target, targetID).Error; err != nil {
			return ErrUserNotFound
		}
		updates := map[string]any{}
		if status != "" && status != target.Status {
			if status == dbmodels.UserStatusDisabled {
				if targetID == actorID {
					return ErrCannotDisableSelf
				}
				if target.Role == dbmodels.RoleAdmin && target.Status == dbmodels.UserStatusActive {
					// Serialize admin-status changes on the system_state singleton row so
					// two admins cannot concurrently disable each other on InnoDB.
					var state dbmodels.SystemState
					if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&state, systemStateSingleton).Error; err != nil {
						return err
					}
					var otherAdmins int64
					if err := tx.Model(&dbmodels.ProductUser{}).
						Where("role = ? AND status = ? AND id <> ?", dbmodels.RoleAdmin, dbmodels.UserStatusActive, targetID).
						Count(&otherAdmins).Error; err != nil {
						return err
					}
					if otherAdmins == 0 {
						return ErrLastActiveAdmin
					}
				}
			}
			updates["status"] = status
		}
		if newPassword != "" {
			hash, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcryptCost)
			if err != nil {
				return err
			}
			updates["password_hash"] = string(hash)
		}
		if len(updates) == 0 {
			return nil
		}
		if err := tx.Model(&dbmodels.ProductUser{}).Where("id = ?", targetID).Updates(updates).Error; err != nil {
			return err
		}
		fields := logrus.Fields{
			"audit_action": "admin_update_user",
			"actor_id":     actorID,
			"target_id":    targetID,
			"target_name":  target.Username,
		}
		if s, ok := updates["status"].(string); ok {
			fields["new_status"] = s
		}
		if _, ok := updates["password_hash"]; ok {
			fields["password_reset"] = true
		}
		m.logger.WithFields(fields).Info("admin user audit")
		return nil
	})
}
