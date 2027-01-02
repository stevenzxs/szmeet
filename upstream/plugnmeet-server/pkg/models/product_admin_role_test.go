package models

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
)

func newRoleTestModel(t *testing.T) (*ProductAdminRoleModel, *ProductAdminUserModel, *ProductAdminMenuModel, *ProductAuthModel, *ProductEmailCodeModel) {
	t.Helper()
	auth, codes, gdb := newProductAuthTestEnv(t)
	ctx := context.Background()
	if err := gdb.AutoMigrate(&dbmodels.AdminMenu{}, &dbmodels.AdminRole{}, &dbmodels.AdminRoleMenu{}, &dbmodels.AdminRolePermission{}); err != nil {
		t.Fatalf("migrate rbac tables: %v", err)
	}
	if err := SeedDefaultAdminMenus(ctx, gdb); err != nil {
		t.Fatalf("seed menus: %v", err)
	}
	if err := SeedDefaultAdminRoles(ctx, gdb); err != nil {
		t.Fatalf("seed roles: %v", err)
	}
	logger := logrus.New()
	logger.SetLevel(logrus.PanicLevel)
	return NewProductAdminRoleModel(gdb, logger), NewProductAdminUserModel(gdb, auth, logger), NewProductAdminMenuModel(gdb, logger), auth, codes
}

func listRoleByCode(t *testing.T, m *ProductAdminRoleModel, code string) *RoleDTO {
	t.Helper()
	roles, err := m.ListRoles(context.Background())
	if err != nil {
		t.Fatalf("list roles: %v", err)
	}
	for i := range roles {
		if roles[i].Code == code {
			return &roles[i]
		}
	}
	return nil
}

func TestSeedDefaultAdminRolesIdempotent(t *testing.T) {
	m, _, _, _, _ := newRoleTestModel(t)
	ctx := context.Background()
	if err := SeedDefaultAdminRoles(ctx, m.DB); err != nil {
		t.Fatalf("second seed: %v", err)
	}
	roles, err := m.ListRoles(ctx)
	if err != nil {
		t.Fatalf("list roles: %v", err)
	}
	if len(roles) != 2 {
		t.Fatalf("expected exactly 2 built-in roles, got %d", len(roles))
	}
	admin := listRoleByCode(t, m, dbmodels.RoleBuiltinAdmin)
	user := listRoleByCode(t, m, dbmodels.RoleBuiltinUser)
	if admin == nil || user == nil {
		t.Fatalf("built-in roles missing: %+v", roles)
	}
	if !admin.IsBuiltin || !user.IsBuiltin {
		t.Fatalf("built-in flags missing: %+v", roles)
	}
	if len(admin.PermissionCodes) != len(AllPermissionCodes()) || len(admin.MenuKeys) != 6 {
		t.Fatalf("admin must resolve all menus/permissions, got %+v", admin)
	}
	if len(user.PermissionCodes) != 0 || len(user.MenuKeys) != 0 {
		t.Fatalf("user must have no admin access, got %+v", user)
	}
}

func TestRoleCRUDAndValidation(t *testing.T) {
	m, _, _, _, _ := newRoleTestModel(t)
	ctx := context.Background()

	role, err := m.CreateRole(ctx, RoleCreateInput{
		Name:            "运营专员",
		Description:     "查看用户与会议历史",
		MenuKeys:        []string{"users", "history"},
		PermissionCodes: []string{PermissionUsersRead, PermissionHistoryRead},
	})
	if err != nil {
		t.Fatalf("create role: %v", err)
	}
	if role.Code == "" || role.IsBuiltin || role.Status != dbmodels.AdminRoleStatusActive {
		t.Fatalf("unexpected created role: %+v", role)
	}
	if len(role.MenuKeys) != 2 || len(role.PermissionCodes) != 2 {
		t.Fatalf("unexpected grants: %+v", role)
	}

	// Duplicate name → ErrRoleNameTaken.
	if _, err := m.CreateRole(ctx, RoleCreateInput{Name: "运营专员"}); !errors.Is(err, ErrRoleNameTaken) {
		t.Fatalf("duplicate name: want ErrRoleNameTaken, got %v", err)
	}
	// Illegal keys / codes / status → ErrInvalidRoleInput / ErrInvalidRoleStatus.
	if _, err := m.CreateRole(ctx, RoleCreateInput{Name: "r1", MenuKeys: []string{"nope"}}); !errors.Is(err, ErrInvalidRoleInput) {
		t.Fatalf("unknown menu key: %v", err)
	}
	if _, err := m.CreateRole(ctx, RoleCreateInput{Name: "r2", PermissionCodes: []string{"bogus:perm"}}); !errors.Is(err, ErrInvalidRoleInput) {
		t.Fatalf("unknown permission: %v", err)
	}
	if _, err := m.CreateRole(ctx, RoleCreateInput{Name: "r3", Status: "weird"}); !errors.Is(err, ErrInvalidRoleStatus) {
		t.Fatalf("bad status: %v", err)
	}
	// Built-in codes can never be reused by a custom role.
	if _, err := m.CreateRole(ctx, RoleCreateInput{Name: "r4", Code: dbmodels.RoleBuiltinAdmin}); !errors.Is(err, ErrInvalidRoleInput) {
		t.Fatalf("builtin code: %v", err)
	}

	// Update: grant change is reflected immediately.
	newName := "运营主管"
	newPerms := []string{PermissionUsersRead, PermissionUsersUpdate, PermissionSettingsRead}
	updated, err := m.UpdateRole(ctx, role.ID, RoleUpdateInput{Name: &newName, PermissionCodes: &newPerms})
	if err != nil {
		t.Fatalf("update role: %v", err)
	}
	if updated.Name != newName || len(updated.PermissionCodes) != 3 || len(updated.MenuKeys) != 2 {
		t.Fatalf("unexpected updated role: %+v", updated)
	}
	allowed, err := m.RoleHasPermission(ctx, role.Code, PermissionUsersUpdate)
	if err != nil || !allowed {
		t.Fatalf("updated permission not effective: %v %v", allowed, err)
	}
	if allowed, _ := m.RoleHasPermission(ctx, role.Code, PermissionUsersCreate); allowed {
		t.Fatalf("ungranted permission should be denied")
	}
	// Duplicate name on update.
	if _, err := m.UpdateRole(ctx, role.ID, RoleUpdateInput{Name: &newName, Description: strPtr("d")}); err != nil {
		t.Fatalf("same name update should be allowed: %v", err)
	}
	if _, err := m.UpdateRole(ctx, role.ID, RoleUpdateInput{Name: strPtr("管理员")}); !errors.Is(err, ErrRoleNameTaken) {
		t.Fatalf("rename to builtin name: %v", err)
	}
	// Unknown id.
	if _, err := m.UpdateRole(ctx, 9999, RoleUpdateInput{Name: &newName}); !errors.Is(err, ErrRoleNotFound) {
		t.Fatalf("missing role: %v", err)
	}
	// Bad status.
	if _, err := m.UpdateRole(ctx, role.ID, RoleUpdateInput{Status: strPtr("bad")}); !errors.Is(err, ErrInvalidRoleStatus) {
		t.Fatalf("bad status: %v", err)
	}
	// Empty patch.
	if _, err := m.UpdateRole(ctx, role.ID, RoleUpdateInput{}); !errors.Is(err, ErrInvalidRoleInput) {
		t.Fatalf("empty patch: %v", err)
	}

	// Delete unused role works.
	if err := m.DeleteRole(ctx, role.ID); err != nil {
		t.Fatalf("delete role: %v", err)
	}
	if err := m.DeleteRole(ctx, role.ID); !errors.Is(err, ErrRoleNotFound) {
		t.Fatalf("second delete: %v", err)
	}
}

func TestSeedDefaultAdminRolesPreservesEditedBuiltinGrants(t *testing.T) {
	m, _, _, _, _ := newRoleTestModel(t)
	ctx := context.Background()

	admin := listRoleByCode(t, m, dbmodels.RoleBuiltinAdmin)
	if admin == nil {
		t.Fatal("seeded admin role missing")
	}
	newName := "已编辑管理员"
	newMenus := []string{"permissions"}
	newPerms := []string{PermissionRolesRead, PermissionRolesUpdate}
	updated, err := m.UpdateRole(ctx, admin.ID, RoleUpdateInput{
		Name:            &newName,
		MenuKeys:        &newMenus,
		PermissionCodes: &newPerms,
	})
	if err != nil {
		t.Fatalf("edit built-in admin: %v", err)
	}
	if updated.Name != newName || len(updated.MenuKeys) != 1 || len(updated.PermissionCodes) != 2 {
		t.Fatalf("unexpected edited admin: %+v", updated)
	}

	// Simulate a server restart re-running the startup seed: the edited
	// metadata and grants (a strict subset of the defaults) must survive.
	if err := SeedDefaultAdminRoles(ctx, m.DB); err != nil {
		t.Fatalf("re-seed roles: %v", err)
	}
	after := listRoleByCode(t, m, dbmodels.RoleBuiltinAdmin)
	if after == nil || after.Name != newName {
		t.Fatalf("re-seed overwrote edited admin name: %+v", after)
	}
	if len(after.MenuKeys) != 1 || after.MenuKeys[0] != "permissions" || len(after.PermissionCodes) != 2 ||
		!containsString(after.PermissionCodes, PermissionRolesRead) ||
		!containsString(after.PermissionCodes, PermissionRolesUpdate) {
		t.Fatalf("re-seed overwrote edited admin grants: %+v", after)
	}
}

func TestBuiltinRolesEditableAndProtected(t *testing.T) {
	m, users, _, auth, codes := newRoleTestModel(t)
	ctx := context.Background()
	roles, _ := m.ListRoles(ctx)
	var adminID, userID uint64
	for _, r := range roles {
		switch r.Code {
		case dbmodels.RoleBuiltinAdmin:
			adminID = r.ID
		case dbmodels.RoleBuiltinUser:
			userID = r.ID
		}
	}

	// Built-in admin can edit name/description/status/menu/permission as long
	// as it stays active and keeps roles:read + roles:update.
	newName := "系统管理员"
	newDesc := "可编辑的内置管理员"
	newMenus := []string{"users", "permissions"}
	newPerms := []string{PermissionRolesRead, PermissionRolesUpdate, PermissionUsersRead}
	updated, err := m.UpdateRole(ctx, adminID, RoleUpdateInput{
		Name:            &newName,
		Description:     &newDesc,
		Status:          strPtr(dbmodels.AdminRoleStatusActive),
		MenuKeys:        &newMenus,
		PermissionCodes: &newPerms,
	})
	if err != nil {
		t.Fatalf("edit built-in admin: %v", err)
	}
	if updated.Name != newName || updated.Description != newDesc || !updated.IsBuiltin ||
		len(updated.PermissionCodes) != 3 || len(updated.MenuKeys) != 2 {
		t.Fatalf("unexpected edited admin: %+v", updated)
	}
	if allowed, _ := m.RoleHasPermission(ctx, dbmodels.RoleBuiltinAdmin, PermissionUsersRead); !allowed {
		t.Fatal("granted admin permission must apply immediately")
	}
	if allowed, _ := m.RoleHasPermission(ctx, dbmodels.RoleBuiltinAdmin, PermissionUsersCreate); allowed {
		t.Fatal("removed admin permission must be denied immediately")
	}
	adminMenus, adminPerms, err := m.ResolveAccess(ctx, dbmodels.RoleBuiltinAdmin)
	if err != nil || len(adminMenus) != 2 || len(adminPerms) != 3 {
		t.Fatalf("admin ResolveAccess must use stored grants: menus=%+v perms=%v err=%v", adminMenus, adminPerms, err)
	}

	// Omitting permissionCodes keeps the stored grants and remains valid.
	renamed := "系统管理员二号"
	if _, err := m.UpdateRole(ctx, adminID, RoleUpdateInput{Name: &renamed}); err != nil {
		t.Fatalf("admin metadata edit with omitted permissions: %v", err)
	}

	// Admin safety guards.
	if _, err := m.UpdateRole(ctx, adminID, RoleUpdateInput{Status: strPtr(dbmodels.AdminRoleStatusDisabled)}); !errors.Is(err, ErrBuiltinAdminCannotDisable) {
		t.Fatalf("disabling built-in admin: want ErrBuiltinAdminCannotDisable, got %v", err)
	}
	missingRead := []string{PermissionRolesUpdate, PermissionUsersRead}
	if _, err := m.UpdateRole(ctx, adminID, RoleUpdateInput{PermissionCodes: &missingRead}); !errors.Is(err, ErrBuiltinAdminRequiresCorePermission) {
		t.Fatalf("admin missing roles:read: want core-permission error, got %v", err)
	}
	missingUpdate := []string{PermissionRolesRead, PermissionUsersRead}
	if _, err := m.UpdateRole(ctx, adminID, RoleUpdateInput{PermissionCodes: &missingUpdate}); !errors.Is(err, ErrBuiltinAdminRequiresCorePermission) {
		t.Fatalf("admin missing roles:update: want core-permission error, got %v", err)
	}
	emptyPerms := []string{}
	if _, err := m.UpdateRole(ctx, adminID, RoleUpdateInput{PermissionCodes: &emptyPerms}); !errors.Is(err, ErrBuiltinAdminRequiresCorePermission) {
		t.Fatalf("admin empty permissions: want core-permission error, got %v", err)
	}
	if _, err := m.UpdateRole(ctx, adminID, RoleUpdateInput{Name: strPtr("普通用户")}); !errors.Is(err, ErrRoleNameTaken) {
		t.Fatalf("duplicate built-in name: want ErrRoleNameTaken, got %v", err)
	}
	if err := m.DeleteRole(ctx, adminID); !errors.Is(err, ErrBuiltinRoleImmutable) {
		t.Fatalf("admin role delete: %v", err)
	}

	// Built-in user is fully editable and its grants resolve immediately.
	userName := "普通成员"
	userDesc := "可查看用户"
	userMenus := []string{"users"}
	userPerms := []string{PermissionUsersRead}
	userUpdated, err := m.UpdateRole(ctx, userID, RoleUpdateInput{
		Name:            &userName,
		Description:     &userDesc,
		MenuKeys:        &userMenus,
		PermissionCodes: &userPerms,
	})
	if err != nil {
		t.Fatalf("edit built-in user: %v", err)
	}
	if userUpdated.Name != userName || userUpdated.Description != userDesc || len(userUpdated.PermissionCodes) != 1 || len(userUpdated.MenuKeys) != 1 {
		t.Fatalf("unexpected edited user role: %+v", userUpdated)
	}
	if allowed, _ := m.RoleHasPermission(ctx, dbmodels.RoleBuiltinUser, PermissionUsersRead); !allowed {
		t.Fatal("user role grant must apply immediately")
	}
	userMenusResolved, userPermsResolved, err := m.ResolveAccess(ctx, dbmodels.RoleBuiltinUser)
	if err != nil || len(userMenusResolved) != 1 || len(userPermsResolved) != 1 || userPermsResolved[0] != PermissionUsersRead {
		t.Fatalf("user ResolveAccess must use stored grants: menus=%+v perms=%v err=%v", userMenusResolved, userPermsResolved, err)
	}
	// Revoke everything: access disappears immediately.
	noMenus := []string{}
	noPerms := []string{}
	if _, err := m.UpdateRole(ctx, userID, RoleUpdateInput{MenuKeys: &noMenus, PermissionCodes: &noPerms}); err != nil {
		t.Fatalf("revoke user grants: %v", err)
	}
	if allowed, _ := m.RoleHasPermission(ctx, dbmodels.RoleBuiltinUser, PermissionUsersRead); allowed {
		t.Fatal("revoked user permission must be denied immediately")
	}
	if menusResolved, permsResolved, _ := m.ResolveAccess(ctx, dbmodels.RoleBuiltinUser); len(menusResolved) != 0 || len(permsResolved) != 0 {
		t.Fatalf("revoked user grants must resolve empty: %+v %v", menusResolved, permsResolved)
	}
	// Disabled built-in user resolves empty even if grants exist.
	userPermsAgain := []string{PermissionUsersRead}
	if _, err := m.UpdateRole(ctx, userID, RoleUpdateInput{PermissionCodes: &userPermsAgain, Status: strPtr(dbmodels.AdminRoleStatusDisabled)}); err != nil {
		t.Fatalf("disable user role: %v", err)
	}
	if menusResolved, permsResolved, _ := m.ResolveAccess(ctx, dbmodels.RoleBuiltinUser); len(menusResolved) != 0 || len(permsResolved) != 0 {
		t.Fatalf("disabled built-in user must resolve empty: %+v %v", menusResolved, permsResolved)
	}
	if err := m.DeleteRole(ctx, userID); !errors.Is(err, ErrBuiltinRoleImmutable) {
		t.Fatalf("user role delete: %v", err)
	}

	// In-use custom role cannot be deleted.
	role, err := m.CreateRole(ctx, RoleCreateInput{Name: "在岗角色", PermissionCodes: []string{PermissionUsersRead}})
	if err != nil {
		t.Fatalf("create role: %v", err)
	}
	adminUser, err := registerTestUser(t, auth, codes, "roleadmin", "roleadmin@example.com")
	if err != nil {
		t.Fatalf("register admin: %v", err)
	}
	target, err := registerTestUser(t, auth, codes, "rolemember", "rolemember@example.com")
	if err != nil {
		t.Fatalf("register target: %v", err)
	}
	if _, err := users.UpdateUser(ctx, adminUser.ID, target.ID, ProductUserUpdateInput{Role: role.Code}); err != nil {
		t.Fatalf("assign custom role: %v", err)
	}
	if err := m.DeleteRole(ctx, role.ID); !errors.Is(err, ErrRoleInUse) {
		t.Fatalf("in-use delete: want ErrRoleInUse, got %v", err)
	}
	roles, _ = m.ListRoles(ctx)
	for _, r := range roles {
		if r.Code == role.Code && r.UserCount != 1 {
			t.Fatalf("expected userCount=1 for custom role, got %d", r.UserCount)
		}
	}
}

func TestValidateAssignableRoleRules(t *testing.T) {
	m, _, _, _, _ := newRoleTestModel(t)
	ctx := context.Background()
	for _, code := range []string{"admin", "user"} {
		got, err := m.ValidateAssignableRole(ctx, code)
		if err != nil || got != code {
			t.Fatalf("%s should be assignable: %q %v", code, got, err)
		}
	}
	if _, err := m.ValidateAssignableRole(ctx, "superuser"); !errors.Is(err, ErrInvalidUserInput) {
		t.Fatalf("superuser: %v", err)
	}
	role, err := m.CreateRole(ctx, RoleCreateInput{Name: "停用角色", Status: dbmodels.AdminRoleStatusDisabled})
	if err != nil {
		t.Fatalf("create disabled role: %v", err)
	}
	if _, err := m.ValidateAssignableRole(ctx, role.Code); !errors.Is(err, ErrInvalidUserInput) {
		t.Fatalf("disabled role must not be assignable: %v", err)
	}
	if allowed, _ := m.RoleHasPermission(ctx, role.Code, PermissionUsersRead); allowed {
		t.Fatalf("disabled role must have no permissions")
	}
}

func TestResolveAccessReflectsMenuStatusAndRoleChanges(t *testing.T) {
	m, _, menus, _, _ := newRoleTestModel(t)
	ctx := context.Background()
	role, err := m.CreateRole(ctx, RoleCreateInput{
		Name:            "HR",
		MenuKeys:        []string{"users", "settings"},
		PermissionCodes: []string{PermissionUsersRead},
	})
	if err != nil {
		t.Fatalf("create role: %v", err)
	}
	menusList, perms, err := m.ResolveAccess(ctx, role.Code)
	if err != nil || len(menusList) != 2 || len(perms) != 1 || perms[0] != PermissionUsersRead {
		t.Fatalf("unexpected access: menus=%+v perms=%v err=%v", menusList, perms, err)
	}
	// Disable the settings menu → it disappears from resolved menus.
	disabled := dbmodels.AdminMenuStatusDisabled
	if _, err := menus.UpdateMenu(ctx, "menu-settings", AdminMenuUpdateInput{Status: &disabled}); err != nil {
		t.Fatalf("disable menu: %v", err)
	}
	menusList, _, err = m.ResolveAccess(ctx, role.Code)
	if err != nil || len(menusList) != 1 || menusList[0].Key != "users" {
		t.Fatalf("disabled menu must be filtered: %+v err=%v", menusList, err)
	}
	// Disable the role → no access.
	if _, err := m.UpdateRole(ctx, role.ID, RoleUpdateInput{Status: strPtr(dbmodels.AdminRoleStatusDisabled)}); err != nil {
		t.Fatalf("disable role: %v", err)
	}
	menusList, perms, _ = m.ResolveAccess(ctx, role.Code)
	if len(menusList) != 0 || len(perms) != 0 {
		t.Fatalf("disabled role must resolve empty: %+v %v", menusList, perms)
	}
}

func TestChineseNameValidationAndSearch(t *testing.T) {
	_, users, _, _, _ := newRoleTestModel(t)
	ctx := context.Background()

	if _, err := NormalizeChineseName("  " + strings.Repeat("张", 65) + " "); !errors.Is(err, ErrInvalidUserInput) {
		t.Fatalf("65 runes must be rejected: %v", err)
	}
	ok, err := NormalizeChineseName("  " + strings.Repeat("张", 64) + " ")
	if err != nil || ok != strings.Repeat("张", 64) {
		t.Fatalf("64 runes should be trimmed and accepted: %q %v", ok, err)
	}

	u, pwd, err := users.CreateUser(ctx, "ZhangSan", "zhang@example.com", "", "  张三  ", "user", true)
	if err != nil {
		t.Fatalf("create user: %v", err)
	}
	if u.ChineseName != "张三" || u.Role != dbmodels.RoleUser || pwd == "" {
		t.Fatalf("unexpected created user: %+v", u)
	}
	// 65 runes on create → ErrInvalidUserInput.
	if _, _, err := users.CreateUser(ctx, "toolong", "toolong@example.com", "Password123!", strings.Repeat("名", 65), "user", false); !errors.Is(err, ErrInvalidUserInput) {
		t.Fatalf("long chinese name on create: %v", err)
	}
	// Create with unknown / disabled role → ErrInvalidUserInput; admin built-in is valid at model level.
	if _, _, err := users.CreateUser(ctx, "badrole", "badrole@example.com", "Password123!", "", "nope", false); !errors.Is(err, ErrInvalidUserInput) {
		t.Fatalf("unknown role on create: %v", err)
	}
	logger := logrus.New()
	logger.SetLevel(logrus.PanicLevel)
	roleModel := NewProductAdminRoleModel(users.DBHandle(), logger)
	role, _ := roleModel.CreateRole(ctx, RoleCreateInput{Name: "停用角色2", Status: dbmodels.AdminRoleStatusDisabled})
	if _, _, err := users.CreateUser(ctx, "disabledrole", "disabledrole@example.com", "Password123!", "", role.Code, false); !errors.Is(err, ErrInvalidUserInput) {
		t.Fatalf("disabled role on create: %v", err)
	}

	found, total, err := users.ListUsers(ctx, "张三", "", "", "", "", 1, 20)
	if err != nil || total != 1 || len(found) != 1 || found[0].ID != u.ID {
		t.Fatalf("keyword search by chinese name failed: total=%d err=%v", total, err)
	}
	// Update with pointer semantics: set then clear.
	name2 := " 李四 "
	updated, err := users.UpdateUser(ctx, 1, u.ID, ProductUserUpdateInput{ChineseName: &name2})
	if err != nil || updated.ChineseName != "李四" {
		t.Fatalf("update chinese name: %+v %v", updated, err)
	}
	empty := ""
	updated, err = users.UpdateUser(ctx, 1, u.ID, ProductUserUpdateInput{ChineseName: &empty})
	if err != nil || updated.ChineseName != "" {
		t.Fatalf("clear chinese name: %+v %v", updated, err)
	}
	// Overflow on update → ErrInvalidUserInput.
	tooLong := strings.Repeat("名", 65)
	if _, err := users.UpdateUser(ctx, 1, u.ID, ProductUserUpdateInput{ChineseName: &tooLong}); !errors.Is(err, ErrInvalidUserInput) {
		t.Fatalf("long chinese name on update: %v", err)
	}
	// Update role to custom active role works; unknown role rejected.
	active, _ := roleModel.CreateRole(ctx, RoleCreateInput{Name: "普通运营", PermissionCodes: []string{PermissionUsersRead}})
	updated, err = users.UpdateUser(ctx, 1, u.ID, ProductUserUpdateInput{Role: active.Code})
	if err != nil || updated.Role != active.Code {
		t.Fatalf("assign custom role: %+v %v", updated, err)
	}
	if _, err := users.UpdateUser(ctx, 1, u.ID, ProductUserUpdateInput{Role: "ghost"}); !errors.Is(err, ErrInvalidUserInput) {
		t.Fatalf("unknown role on update: %v", err)
	}
}

func strPtr(s string) *string { return &s }
