package dbmodels

import (
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
)

// Admin menu type & status enums. The Chinese enum values are part of the
// public API contract with the admin frontend — do not localize them.
const (
	AdminMenuTypeCatalog = "目录"
	AdminMenuTypeMenu    = "菜单"
	AdminMenuTypeButton  = "按钮"

	AdminMenuStatusNormal   = "正常"
	AdminMenuStatusDisabled = "停用"

	// AdminMenuManagementKey is the well-known key of the built-in
	// "菜单管理" entry. It may never be disabled, otherwise admins could
	// lock themselves out of the menu management page.
	AdminMenuManagementKey = "menus"
)

type AdminMenu struct {
	ID        string    `gorm:"column:id;type:varchar(64);primaryKey"`
	Key       string    `gorm:"column:key;type:varchar(64);not null;uniqueIndex:idx_admin_menus_key"`
	Name      string    `gorm:"column:name;type:varchar(128);not null"`
	Path      string    `gorm:"column:path;type:varchar(255);not null"`
	Type      string    `gorm:"column:type;type:varchar(16);not null;default:'菜单'"`
	Sort      int       `gorm:"column:sort;type:int;not null;default:1"`
	Status    string    `gorm:"column:status;type:varchar(16);not null;default:'正常'"`
	ParentID  *string   `gorm:"column:parent_id;type:varchar(64)"`
	CreatedAt time.Time `gorm:"column:created_at;not null;autoCreateTime"`
	UpdatedAt time.Time `gorm:"column:updated_at;not null;autoUpdateTime"`
}

func (t *AdminMenu) TableName() string {
	return config.FormatDBTable("admin_menus")
}

// DefaultAdminMenus returns the six built-in admin navigation entries in
// their canonical order. Used for the idempotent first-run seed.
func DefaultAdminMenus() []AdminMenu {
	return []AdminMenu{
		{ID: "menu-users", Key: "users", Name: "用户管理", Path: "/admin/users", Type: AdminMenuTypeMenu, Sort: 1, Status: AdminMenuStatusNormal},
		{ID: "menu-scheduled", Key: "scheduled", Name: "会议预定", Path: "/admin/scheduled", Type: AdminMenuTypeMenu, Sort: 2, Status: AdminMenuStatusNormal},
		{ID: "menu-permissions", Key: "permissions", Name: "权限管理", Path: "/admin/permissions", Type: AdminMenuTypeMenu, Sort: 3, Status: AdminMenuStatusNormal},
		{ID: "menu-menus", Key: AdminMenuManagementKey, Name: "菜单管理", Path: "/admin/menus", Type: AdminMenuTypeMenu, Sort: 4, Status: AdminMenuStatusNormal},
		{ID: "menu-history", Key: "history", Name: "会议历史", Path: "/admin/history", Type: AdminMenuTypeMenu, Sort: 5, Status: AdminMenuStatusNormal},
		{ID: "menu-settings", Key: "settings", Name: "系统管理", Path: "/admin/settings", Type: AdminMenuTypeMenu, Sort: 6, Status: AdminMenuStatusNormal},
	}
}
