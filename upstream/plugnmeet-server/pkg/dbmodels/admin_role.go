package dbmodels

import (
	"context"
	"errors"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	AdminRoleStatusActive   = "active"
	AdminRoleStatusDisabled = "disabled"

	// Built-in role codes. They are part of the public API contract and the
	// product_users.role column stores these codes directly.
	RoleBuiltinAdmin = RoleAdmin
	RoleBuiltinUser  = RoleUser

	// Operation permission codes (canonical catalog lives here so both the
	// models layer and the startup seeder share one source of truth).
	PermissionUsersRead          = "users:read"
	PermissionUsersCreate        = "users:create"
	PermissionUsersUpdate        = "users:update"
	PermissionUsersResetPassword = "users:reset-password"
	PermissionScheduledRead      = "scheduled:read"
	PermissionScheduledCancel    = "scheduled:cancel"
	PermissionHistoryRead        = "history:read"
	PermissionHistoryRecDownload = "history:recording-download"
	PermissionRolesRead          = "roles:read"
	PermissionRolesCreate        = "roles:create"
	PermissionRolesUpdate        = "roles:update"
	PermissionRolesDelete        = "roles:delete"
	PermissionMenusRead          = "menus:read"
	PermissionMenusCreate        = "menus:create"
	PermissionMenusUpdate        = "menus:update"
	PermissionMenusDelete        = "menus:delete"
	PermissionSettingsRead       = "settings:read"
	PermissionSettingsUpdate     = "settings:update"
)

// DefaultAdminPermissionCodes returns all operation permission codes in
// catalog order. The admin built-in role is seeded with every code.
func DefaultAdminPermissionCodes() []string {
	return []string{
		PermissionUsersRead,
		PermissionUsersCreate,
		PermissionUsersUpdate,
		PermissionUsersResetPassword,
		PermissionScheduledRead,
		PermissionScheduledCancel,
		PermissionHistoryRead,
		PermissionHistoryRecDownload,
		PermissionRolesRead,
		PermissionRolesCreate,
		PermissionRolesUpdate,
		PermissionRolesDelete,
		PermissionMenusRead,
		PermissionMenusCreate,
		PermissionMenusUpdate,
		PermissionMenusDelete,
		PermissionSettingsRead,
		PermissionSettingsUpdate,
	}
}

// AdminRole is a management-console role. Built-in roles (admin/user) are
// editable (name/description/status/menus/permissions) but can never be
// deleted or have their code changed.
type AdminRole struct {
	ID          uint64 `gorm:"column:id;primaryKey;autoIncrement"`
	Code        string `gorm:"column:code;type:varchar(64);not null;uniqueIndex:idx_admin_roles_code"`
	Name        string `gorm:"column:name;type:varchar(128);not null;uniqueIndex:idx_admin_roles_name"`
	Description string `gorm:"column:description;type:varchar(512);not null;default:''"`
	IsBuiltin   bool   `gorm:"column:is_builtin;not null;default:false"`
	Status      string `gorm:"column:status;type:varchar(16);not null;default:'active'"`
	// GrantsInitialized marks that the default grant rows for a built-in role
	// have been written once. Legacy rows seeded before grants were stored
	// start as false and are backfilled exactly once; afterwards manual edits
	// (including clearing every grant) are never overwritten by restart seed.
	GrantsInitialized bool      `gorm:"column:grants_initialized;not null;default:false"`
	CreatedAt         time.Time `gorm:"column:created_at;not null;autoCreateTime"`
	UpdatedAt         time.Time `gorm:"column:updated_at;not null;autoUpdateTime"`
}

func (t *AdminRole) TableName() string {
	return config.FormatDBTable("admin_roles")
}

// AdminRoleMenu links a role to a menu from admin_menus.
type AdminRoleMenu struct {
	ID     uint64 `gorm:"column:id;primaryKey;autoIncrement"`
	RoleID uint64 `gorm:"column:role_id;not null;uniqueIndex:idx_admin_role_menus_role_menu"`
	MenuID string `gorm:"column:menu_id;type:varchar(64);not null;uniqueIndex:idx_admin_role_menus_role_menu"`
}

func (t *AdminRoleMenu) TableName() string {
	return config.FormatDBTable("admin_role_menus")
}

// AdminRolePermission links a role to an operation permission code defined in
// backend code (there is no permission table).
type AdminRolePermission struct {
	ID             uint64 `gorm:"column:id;primaryKey;autoIncrement"`
	RoleID         uint64 `gorm:"column:role_id;not null;uniqueIndex:idx_admin_role_permissions_role_code"`
	PermissionCode string `gorm:"column:permission_code;type:varchar(64);not null;uniqueIndex:idx_admin_role_permissions_role_code"`
}

func (t *AdminRolePermission) TableName() string {
	return config.FormatDBTable("admin_role_permissions")
}

// DefaultAdminRoles returns the two built-in roles. New roles are created with
// the default grants (admin = all menus + all permissions, user = none) by
// SeedDefaultAdminRoles; grants are stored in the link tables from then on.
func DefaultAdminRoles() []AdminRole {
	return []AdminRole{
		{Code: RoleBuiltinAdmin, Name: "管理员", Description: "内置管理员角色，拥有全部菜单与操作权限", IsBuiltin: true, Status: AdminRoleStatusActive},
		{Code: RoleBuiltinUser, Name: "普通用户", Description: "内置普通用户角色，无管理后台访问权限", IsBuiltin: true, Status: AdminRoleStatusActive},
	}
}

// SeedDefaultAdminRoles inserts the built-in admin/user roles when missing and
// initializes their default grants exactly once. Existing roles and their
// grants (including manual edits) are never overwritten on later startups.
func SeedDefaultAdminRoles(ctx context.Context, db *gorm.DB) error {
	for _, role := range DefaultAdminRoles() {
		if err := seedDefaultAdminRole(ctx, db, role); err != nil {
			return err
		}
	}
	return nil
}

func seedDefaultAdminRole(ctx context.Context, db *gorm.DB, role AdminRole) error {
	return db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var existing AdminRole
		err := tx.Where("code = ?", role.Code).First(&existing).Error
		if err == nil {
			if existing.GrantsInitialized {
				return nil
			}
			// Legacy row from an earlier version (no grant rows were stored):
			// initialize defaults once, then never touch grants again.
			if existing.Code == RoleBuiltinAdmin {
				if err := seedDefaultAdminGrants(tx, existing.ID); err != nil {
					return err
				}
			}
			return tx.Model(&AdminRole{}).Where("id = ?", existing.ID).Update("grants_initialized", true).Error
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}

		role.GrantsInitialized = true
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&role).Error; err != nil {
			return err
		}
		if role.ID == 0 {
			// Another instance inserted concurrently; reload and respect it.
			if err := tx.Where("code = ?", role.Code).First(&existing).Error; err != nil {
				return err
			}
			if existing.GrantsInitialized {
				return nil
			}
			if existing.Code == RoleBuiltinAdmin {
				if err := seedDefaultAdminGrants(tx, existing.ID); err != nil {
					return err
				}
			}
			return tx.Model(&AdminRole{}).Where("id = ?", existing.ID).Update("grants_initialized", true).Error
		}
		if role.Code == RoleBuiltinAdmin {
			if err := seedDefaultAdminGrants(tx, role.ID); err != nil {
				return err
			}
		}
		return nil
	})
}

func seedDefaultAdminGrants(tx *gorm.DB, roleID uint64) error {
	var menus []AdminMenu
	if err := tx.Find(&menus).Error; err != nil {
		return err
	}
	for _, menu := range menus {
		row := AdminRoleMenu{RoleID: roleID, MenuID: menu.ID}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
			return err
		}
	}
	for _, code := range DefaultAdminPermissionCodes() {
		row := AdminRolePermission{RoleID: roleID, PermissionCode: code}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
			return err
		}
	}
	return nil
}
