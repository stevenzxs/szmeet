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
	ErrCannotDeleteSelf  = errors.New("cannot delete your own account")
	ErrCannotDemoteSelf  = errors.New("cannot demote your own account")
)

type ProductAdminUserModel struct {
	db     *gorm.DB
	logger *logrus.Entry
}

func NewProductAdminUserModel(db *gorm.DB, auth *ProductAuthModel, logger *logrus.Logger) *ProductAdminUserModel {
	return &ProductAdminUserModel{db: db, logger: logger.WithField("model", "product_admin_user")}
}

// ListUsers returns one page of users together with the total count after
// keyword/email/status/role filtering. An empty email keeps the legacy
// behavior (no email condition).
func (m *ProductAdminUserModel) ListUsers(ctx context.Context, keyword, email, status, role string, page, pageSize int) ([]dbmodels.ProductUser, int64, error) {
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
	if email = strings.TrimSpace(email); email != "" {
		q = q.Where("LOWER(email) LIKE ?", "%"+strings.ToLower(email)+"%")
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

type ProductUserUpdateInput struct {
	Status      string
	NewPassword string
	Email       string
	Role        string
}

// UpdateUser applies an atomic partial update to a product user. All fields
// are optional, but at least one must be provided; every provided value is
// validated before anything is written, so a request containing one invalid
// field never persists any of its other (valid) fields.
func (m *ProductAdminUserModel) UpdateUser(ctx context.Context, actorID, targetID uint64, in ProductUserUpdateInput) (*dbmodels.ProductUser, error) {
	status := strings.TrimSpace(in.Status)
	role := strings.TrimSpace(in.Role)
	email := strings.ToLower(strings.TrimSpace(in.Email))
	password := in.NewPassword

	if status == "" && role == "" && email == "" && password == "" {
		return nil, ErrInvalidUserInput
	}
	if status != "" && status != dbmodels.UserStatusActive && status != dbmodels.UserStatusDisabled {
		return nil, ErrInvalidUserInput
	}
	if role != "" && role != dbmodels.RoleAdmin && role != dbmodels.RoleUser {
		return nil, ErrInvalidUserInput
	}
	if email != "" && !emailPattern.MatchString(email) {
		return nil, ErrInvalidUserInput
	}
	if password != "" && (len(password) < 8 || len(password) > 72) {
		return nil, ErrInvalidUserInput
	}

	var updated dbmodels.ProductUser
	err := m.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var target dbmodels.ProductUser
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&target, targetID).Error; err != nil {
			return ErrUserNotFound
		}
		if email != "" && email != target.Email {
			var emailClash int64
			if err := tx.Model(&dbmodels.ProductUser{}).
				Where("LOWER(email) = ? AND id <> ?", email, targetID).
				Count(&emailClash).Error; err != nil {
				return err
			}
			if emailClash > 0 {
				return ErrEmailTaken
			}
		}
		if role == dbmodels.RoleUser && target.Role == dbmodels.RoleAdmin && targetID == actorID {
			return ErrCannotDemoteSelf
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
		if role != "" && role != target.Role {
			updates["role"] = role
		}
		if email != "" && email != target.Email {
			updates["email"] = email
		}
		if password != "" {
			hash, err := bcrypt.GenerateFromPassword([]byte(password), bcryptCost)
			if err != nil {
				return err
			}
			updates["password_hash"] = string(hash)
		}
		if len(updates) > 0 {
			if err := tx.Model(&dbmodels.ProductUser{}).Where("id = ?", targetID).Updates(updates).Error; err != nil {
				return err
			}
		}
		if err := tx.First(&updated, targetID).Error; err != nil {
			return err
		}
		fields := logrus.Fields{
			"audit_action": "admin_update_user",
			"actor_id":     actorID,
			"target_id":    targetID,
			"target_name":  updated.Username,
		}
		if s, ok := updates["status"].(string); ok {
			fields["new_status"] = s
		}
		if r, ok := updates["role"].(string); ok {
			fields["new_role"] = r
		}
		if _, ok := updates["email"]; ok {
			fields["email_changed"] = true
		}
		if _, ok := updates["password_hash"]; ok {
			fields["password_reset"] = true
		}
		m.logger.WithFields(fields).Info("admin user audit")
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &updated, nil
}

// DeleteUser hard-deletes a product user row. The actor may never delete
// their own account, and deleting a nonexistent user reports ErrUserNotFound
// (the routes turn it into a 404, including for repeated deletions).
func (m *ProductAdminUserModel) DeleteUser(ctx context.Context, actorID, targetID uint64) error {
	return m.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var target dbmodels.ProductUser
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&target, targetID).Error; err != nil {
			return ErrUserNotFound
		}
		if targetID == actorID {
			return ErrCannotDeleteSelf
		}
		if err := tx.Where("id = ?", targetID).Delete(&dbmodels.ProductUser{}).Error; err != nil {
			return err
		}
		m.logger.WithFields(logrus.Fields{
			"audit_action": "admin_delete_user",
			"actor_id":     actorID,
			"target_id":    targetID,
			"target_name":  target.Username,
		}).Info("admin user audit")
		return nil
	})
}
