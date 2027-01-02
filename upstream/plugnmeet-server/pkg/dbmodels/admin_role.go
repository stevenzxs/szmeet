package dbmodels

import (
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
)

const (
	AdminRoleStatusActive   = "active"
	AdminRoleStatusDisabled = "disabled"

	// Built-in role codes. They are part of the public API contract and the
	// product_users.role column stores these codes directly.
	RoleBuiltinAdmin = RoleAdmin
	RoleBuiltinUser  = RoleUser
)

// AdminRole is a management-console role. Built-in roles (admin/user) can
// never be deleted or have their permissions/menus edited.
type AdminRole struct {
	ID          uint64    `gorm:"column:id;primaryKey;autoIncrement"`
	Code        string    `gorm:"column:code;type:varchar(64);not null;uniqueIndex:idx_admin_roles_code"`
	Name        string    `gorm:"column:name;type:varchar(128);not null;uniqueIndex:idx_admin_roles_name"`
	Description string    `gorm:"column:description;type:varchar(512);not null;default:''"`
	IsBuiltin   bool      `gorm:"column:is_builtin;not null;default:false"`
	Status      string    `gorm:"column:status;type:varchar(16);not null;default:'active'"`
	CreatedAt   time.Time `gorm:"column:created_at;not null;autoCreateTime"`
	UpdatedAt   time.Time `gorm:"column:updated_at;not null;autoUpdateTime"`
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

// DefaultAdminRoles returns the two built-in roles. admin always has full
// access (resolved at runtime, never stored in link tables); user has no
// admin-console access at all.
func DefaultAdminRoles() []AdminRole {
	return []AdminRole{
		{Code: RoleBuiltinAdmin, Name: "管理员", Description: "内置管理员角色，拥有全部菜单与操作权限", IsBuiltin: true, Status: AdminRoleStatusActive},
		{Code: RoleBuiltinUser, Name: "普通用户", Description: "内置普通用户角色，无管理后台访问权限", IsBuiltin: true, Status: AdminRoleStatusActive},
	}
}
