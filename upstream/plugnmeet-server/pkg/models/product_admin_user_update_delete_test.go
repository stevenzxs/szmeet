package models

import (
	"context"
	"errors"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"gorm.io/gorm"
)

func newAdminUserTestModel(t *testing.T) (*ProductAdminUserModel, *gorm.DB, uint64, uint64) {
	t.Helper()
	auth, codes, gdb := newProductAuthTestEnv(t)
	a, err := registerTestUser(t, auth, codes, "modeladmin", "modeladmin@example.com")
	if err != nil {
		t.Fatalf("register admin: %v", err)
	}
	b, err := registerTestUser(t, auth, codes, "modeluser", "modeluser@example.com")
	if err != nil {
		t.Fatalf("register user: %v", err)
	}
	if err := gdb.Model(&dbmodels.ProductUser{}).Where("id = ?", a.ID).Update("role", dbmodels.RoleAdmin).Error; err != nil {
		t.Fatalf("promote admin: %v", err)
	}
	return NewProductAdminUserModel(gdb, auth, logrus.New()), gdb, a.ID, b.ID
}

func TestUpdateUserEmailRoleAndAtomicity(t *testing.T) {
	m, gdb, adminID, userID := newAdminUserTestModel(t)
	ctx := context.Background()

	// Happy path: email + role persisted.
	updated, err := m.UpdateUser(ctx, adminID, userID, ProductUserUpdateInput{
		Email: "modeluser.new@example.com", Role: dbmodels.RoleAdmin,
	})
	if err != nil {
		t.Fatalf("update email+role: %v", err)
	}
	if updated.Email != "modeluser.new@example.com" || updated.Role != dbmodels.RoleAdmin {
		t.Fatalf("updated user mismatch: %+v", updated)
	}

	// Demotion to 'user' must persist (map updates, not struct zero-skip).
	updated, err = m.UpdateUser(ctx, adminID, userID, ProductUserUpdateInput{Role: dbmodels.RoleUser})
	if err != nil {
		t.Fatalf("demote: %v", err)
	}
	if updated.Role != dbmodels.RoleUser {
		t.Fatalf("demotion not persisted: %+v", updated)
	}
	var stored dbmodels.ProductUser
	if err := gdb.First(&stored, userID).Error; err != nil {
		t.Fatalf("reload: %v", err)
	}
	if stored.Role != dbmodels.RoleUser || stored.Email != "modeluser.new@example.com" {
		t.Fatalf("stored mismatch: %+v", stored)
	}

	// Empty input rejected.
	if _, err := m.UpdateUser(ctx, adminID, userID, ProductUserUpdateInput{}); !errors.Is(err, ErrInvalidUserInput) {
		t.Fatalf("empty update should be ErrInvalidUserInput, got %v", err)
	}
	// Invalid enum values rejected.
	if _, err := m.UpdateUser(ctx, adminID, userID, ProductUserUpdateInput{Role: "superuser"}); !errors.Is(err, ErrInvalidUserInput) {
		t.Fatalf("invalid role should be ErrInvalidUserInput, got %v", err)
	}
	if _, err := m.UpdateUser(ctx, adminID, userID, ProductUserUpdateInput{Email: "bad-email"}); !errors.Is(err, ErrInvalidUserInput) {
		t.Fatalf("invalid email should be ErrInvalidUserInput, got %v", err)
	}
	// Duplicate email of another user -> ErrEmailTaken.
	if _, err := m.UpdateUser(ctx, adminID, userID, ProductUserUpdateInput{Email: "MODELADMIN@example.com"}); !errors.Is(err, ErrEmailTaken) {
		t.Fatalf("duplicate email should be ErrEmailTaken, got %v", err)
	}
	// Unknown target.
	if _, err := m.UpdateUser(ctx, adminID, 999999999, ProductUserUpdateInput{Role: dbmodels.RoleUser}); !errors.Is(err, ErrUserNotFound) {
		t.Fatalf("unknown user should be ErrUserNotFound, got %v", err)
	}
	// Atomicity: valid email + invalid role writes nothing.
	if _, err := m.UpdateUser(ctx, adminID, userID, ProductUserUpdateInput{
		Email: "modeluser.atomic@example.com", Role: "superuser",
	}); !errors.Is(err, ErrInvalidUserInput) {
		t.Fatalf("mixed update should be rejected, got %v", err)
	}
	if err := gdb.First(&stored, userID).Error; err != nil {
		t.Fatalf("reload after atomic reject: %v", err)
	}
	if stored.Email != "modeluser.new@example.com" {
		t.Fatalf("atomic reject still wrote email: %+v", stored)
	}

	// Self-demote blocked; self email change allowed.
	if _, err := m.UpdateUser(ctx, adminID, adminID, ProductUserUpdateInput{Role: dbmodels.RoleUser}); !errors.Is(err, ErrCannotDemoteSelf) {
		t.Fatalf("self-demote should be ErrCannotDemoteSelf, got %v", err)
	}
	if _, err := m.UpdateUser(ctx, adminID, adminID, ProductUserUpdateInput{Email: "modeladmin.new@example.com"}); err != nil {
		t.Fatalf("self email change should be allowed: %v", err)
	}
	// Old semantics: password + status still enforced.
	if _, err := m.UpdateUser(ctx, adminID, userID, ProductUserUpdateInput{NewPassword: "short"}); !errors.Is(err, ErrInvalidUserInput) {
		t.Fatalf("short password should be rejected, got %v", err)
	}
	if _, err := m.UpdateUser(ctx, adminID, userID, ProductUserUpdateInput{Status: "bogus"}); !errors.Is(err, ErrInvalidUserInput) {
		t.Fatalf("bad status should be rejected, got %v", err)
	}
}

func TestDeleteUserRules(t *testing.T) {
	m, gdb, adminID, userID := newAdminUserTestModel(t)
	ctx := context.Background()

	if err := m.DeleteUser(ctx, adminID, 999999999); !errors.Is(err, ErrUserNotFound) {
		t.Fatalf("delete unknown should be ErrUserNotFound, got %v", err)
	}
	if err := m.DeleteUser(ctx, adminID, adminID); !errors.Is(err, ErrCannotDeleteSelf) {
		t.Fatalf("self-delete should be ErrCannotDeleteSelf, got %v", err)
	}
	var adminCount int64
	if err := gdb.Model(&dbmodels.ProductUser{}).Count(&adminCount).Error; err != nil {
		t.Fatalf("count: %v", err)
	}
	if adminCount != 2 {
		t.Fatalf("users must survive failed deletes, got %d", adminCount)
	}

	if err := m.DeleteUser(ctx, adminID, userID); err != nil {
		t.Fatalf("delete user: %v", err)
	}
	var cnt int64
	if err := gdb.Model(&dbmodels.ProductUser{}).Where("id = ?", userID).Count(&cnt).Error; err != nil {
		t.Fatalf("count deleted: %v", err)
	}
	if cnt != 0 {
		t.Fatalf("user row not hard-deleted")
	}
	// Repeated delete of the same id reports not found.
	if err := m.DeleteUser(ctx, adminID, userID); !errors.Is(err, ErrUserNotFound) {
		t.Fatalf("repeated delete should be ErrUserNotFound, got %v", err)
	}
}
