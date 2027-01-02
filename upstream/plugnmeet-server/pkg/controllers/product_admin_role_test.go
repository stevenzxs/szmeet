package controllers

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
)

func registerMember(t *testing.T, app *fiber.App, username, email string) string {
	t.Helper()
	_, codeRes := doJSON(app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": email})
	resp, regRes := doJSON(app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": username, "password": "Password123!", "email": email, "email_code": codeRes["dev_code"],
	})
	if resp.StatusCode != 200 {
		t.Fatalf("register %s failed: %d %+v", username, resp.StatusCode, regRes)
	}
	return regRes["token"].(string)
}

func roleByName(t *testing.T, app *fiber.App, adminTok, name string) map[string]any {
	t.Helper()
	_, res := doJSON(app, "GET", "/api/v1/admin/roles", adminTok, nil)
	if res["status"] != true {
		t.Fatalf("list roles failed: %+v", res)
	}
	for _, r := range res["roles"].([]any) {
		rm := r.(map[string]any)
		if rm["name"] == name {
			return rm
		}
	}
	t.Fatalf("role %q not found in %+v", name, res["roles"])
	return nil
}

func builtinRole(t *testing.T, app *fiber.App, adminTok, code string) map[string]any {
	t.Helper()
	_, res := doJSON(app, "GET", "/api/v1/admin/roles", adminTok, nil)
	for _, r := range res["roles"].([]any) {
		rm := r.(map[string]any)
		if rm["code"] == code {
			return rm
		}
	}
	t.Fatalf("built-in role %q not found: %+v", code, res)
	return nil
}

func userIDByUsername(t *testing.T, app *fiber.App, actorTok, username string) string {
	t.Helper()
	// Resolve the search token from the caller: only admins (or users:read)
	// can list users, so tests pass the admin token explicitly where the
	// current user is a custom role. Here we keep it simple: the admin token
	// is passed by callers.
	_, res := doJSON(app, "GET", "/api/v1/admin/users?keyword="+username, actorTok, nil)
	for _, u := range res["users"].([]any) {
		um := u.(map[string]any)
		if um["username"] == username {
			return fmt.Sprintf("%.0f", um["id"].(float64))
		}
	}
	t.Fatalf("user %q not found: %+v", username, res)
	return ""
}

func permissionsOf(t *testing.T, body map[string]any) []string {
	t.Helper()
	raw, ok := body["permissions"].([]any)
	if !ok {
		t.Fatalf("permissions must be an array, got %+v", body)
	}
	out := make([]string, 0, len(raw))
	for _, v := range raw {
		out = append(out, v.(string))
	}
	return out
}

func menuKeysOf(t *testing.T, body map[string]any) []string {
	t.Helper()
	raw, ok := body["menus"].([]any)
	if !ok {
		t.Fatalf("menus must be an array, got %+v", body)
	}
	out := make([]string, 0, len(raw))
	for _, v := range raw {
		out = append(out, v.(map[string]any)["key"].(string))
	}
	return out
}

func hasString(list []string, want string) bool {
	for _, s := range list {
		if s == want {
			return true
		}
	}
	return false
}

func TestRoleAndPermissionCatalogHTTP(t *testing.T) {
	app, adminTok, userTok := newAdminTestApp(t)

	// Normal user cannot read roles or the permission catalog.
	for _, path := range []string{"/api/v1/admin/roles", "/api/v1/admin/permissions"} {
		if resp, _ := doJSON(app, "GET", path, userTok, nil); resp.StatusCode != 403 {
			t.Fatalf("user %s: want 403 got %d", path, resp.StatusCode)
		}
		if resp, _ := doJSON(app, "GET", path, "", nil); resp.StatusCode != 401 {
			t.Fatalf("anonymous %s: want 401 got %d", path, resp.StatusCode)
		}
	}

	// Built-in roles seeded, admin cannot be deleted or edited.
	resp, res := doJSON(app, "GET", "/api/v1/admin/roles", adminTok, nil)
	if resp.StatusCode != 200 || res["status"] != true {
		t.Fatalf("list roles: %d %+v", resp.StatusCode, res)
	}
	roles := res["roles"].([]any)
	if len(roles) != 2 {
		t.Fatalf("expected 2 built-in roles, got %+v", roles)
	}
	adminRole := builtinRole(t, app, adminTok, "admin")
	userRole := builtinRole(t, app, adminTok, "user")
	if adminRole["isBuiltin"] != true || userRole["isBuiltin"] != true {
		t.Fatalf("isBuiltin flags missing: %+v", roles)
	}
	if int(adminRole["userCount"].(float64)) != 1 || int(userRole["userCount"].(float64)) != 1 {
		t.Fatalf("unexpected user counts: admin=%v user=%v", adminRole["userCount"], userRole["userCount"])
	}
	if len(adminRole["permissionCodes"].([]any)) != 18 || len(adminRole["menuKeys"].([]any)) != 6 {
		t.Fatalf("admin must show all permissions and menus: %+v", adminRole)
	}
	if len(userRole["permissionCodes"].([]any)) != 0 || len(userRole["menuKeys"].([]any)) != 0 {
		t.Fatalf("user must show no admin grants: %+v", userRole)
	}
	adminRoleID := fmt.Sprintf("%.0f", adminRole["id"].(float64))
	// Built-in admin protection: cannot be disabled, cannot drop roles:read or
	// roles:update, cannot collide with another role name, cannot be deleted.
	for _, tc := range []struct {
		method, path string
		body         map[string]any
	}{
		{"PATCH", "/api/v1/admin/roles/" + adminRoleID, map[string]any{"status": "disabled"}},
		{"PATCH", "/api/v1/admin/roles/" + adminRoleID, map[string]any{"permissionCodes": []string{}}},
		{"PATCH", "/api/v1/admin/roles/" + adminRoleID, map[string]any{"permissionCodes": []string{"roles:update"}}},
		{"PATCH", "/api/v1/admin/roles/" + adminRoleID, map[string]any{"permissionCodes": []string{"roles:read"}}},
		{"PATCH", "/api/v1/admin/roles/" + adminRoleID, map[string]any{"name": "普通用户"}},
		{"DELETE", "/api/v1/admin/roles/" + adminRoleID, nil},
	} {
		if resp, body := doJSON(app, tc.method, tc.path, adminTok, tc.body); resp.StatusCode != 400 || body["status"] != false {
			t.Fatalf("built-in admin protection %s %s: want 400, got %d %+v", tc.method, tc.path, resp.StatusCode, body)
		}
	}

	// Built-in admin is editable for name/description/status/menus/permissions
	// within the safety guards, and changes take effect immediately.
	resp, upd := doJSON(app, "PATCH", "/api/v1/admin/roles/"+adminRoleID, adminTok, map[string]any{
		"name": "系统管理员", "description": "可编辑的内置管理员", "status": "active",
		"menuKeys": []string{"permissions"}, "permissionCodes": []string{"roles:read", "roles:update"},
	})
	if resp.StatusCode != 200 || upd["status"] != true {
		t.Fatalf("edit built-in admin: %d %+v", resp.StatusCode, upd)
	}
	updRole := upd["role"].(map[string]any)
	if updRole["name"] != "系统管理员" || updRole["description"] != "可编辑的内置管理员" ||
		updRole["isBuiltin"] != true || len(updRole["permissionCodes"].([]any)) != 2 ||
		len(updRole["menuKeys"].([]any)) != 1 {
		t.Fatalf("unexpected edited admin role: %+v", updRole)
	}
	if resp, _ := doJSON(app, "GET", "/api/v1/admin/users", adminTok, nil); resp.StatusCode != 403 {
		t.Fatalf("removed admin users:read must deny immediately, got %d", resp.StatusCode)
	}

	// Permission catalog shape.
	resp, cat := doJSON(app, "GET", "/api/v1/admin/permissions", adminTok, nil)
	if resp.StatusCode != 200 || cat["status"] != true {
		t.Fatalf("permissions catalog: %d %+v", resp.StatusCode, cat)
	}
	groups := cat["groups"].([]any)
	if len(groups) != 6 {
		t.Fatalf("expected 6 permission groups, got %d", len(groups))
	}
	var codes []string
	for _, g := range groups {
		gm := g.(map[string]any)
		if gm["group"] == "" {
			t.Fatalf("group name missing: %+v", gm)
		}
		for _, item := range gm["items"].([]any) {
			im := item.(map[string]any)
			codes = append(codes, im["code"].(string))
			if im["name"] == "" || im["description"] == "" {
				t.Fatalf("permission item incomplete: %+v", im)
			}
		}
	}
	for _, want := range []string{
		"users:read", "users:create", "users:update", "users:reset-password",
		"scheduled:read", "scheduled:cancel", "history:read", "history:recording-download",
		"roles:read", "roles:create", "roles:update", "roles:delete",
		"menus:read", "menus:create", "menus:update", "menus:delete",
		"settings:read", "settings:update",
	} {
		if !hasString(codes, want) {
			t.Fatalf("permission catalog missing %q: %v", want, codes)
		}
	}
	if len(codes) != 18 {
		t.Fatalf("expected 18 permission codes, got %d: %v", len(codes), codes)
	}
}

func TestRoleCRUDAndAssignmentHTTP(t *testing.T) {
	app, adminTok, _ := newAdminTestApp(t)

	// Create custom role.
	resp, created := doJSON(app, "POST", "/api/v1/admin/roles", adminTok, map[string]any{
		"name": "用户查看员", "description": "只看用户",
		"menuKeys": []string{"users"}, "permissionCodes": []string{"users:read"},
	})
	if resp.StatusCode != 200 || created["status"] != true {
		t.Fatalf("create role: %d %+v", resp.StatusCode, created)
	}
	role := created["role"].(map[string]any)
	roleID := fmt.Sprintf("%.0f", role["id"].(float64))
	roleCode := role["code"].(string)
	if roleCode == "" || role["isBuiltin"] != false || role["status"] != "active" {
		t.Fatalf("unexpected created role: %+v", role)
	}

	// Duplicate name → 400 (spec §3.4).
	if resp, body := doJSON(app, "POST", "/api/v1/admin/roles", adminTok, map[string]any{"name": "用户查看员"}); resp.StatusCode != 400 || body["status"] != false {
		t.Fatalf("duplicate name: want 400, got %d %+v", resp.StatusCode, body)
	}
	// Duplicate code → 400.
	_, codeRole := doJSON(app, "POST", "/api/v1/admin/roles", adminTok, map[string]any{"name": "带编码角色1", "code": "ops_one"})
	if codeRole["status"] != true {
		t.Fatalf("create with explicit code failed: %+v", codeRole)
	}
	if resp, body := doJSON(app, "POST", "/api/v1/admin/roles", adminTok, map[string]any{"name": "带编码角色2", "code": "ops_one"}); resp.StatusCode != 400 || body["status"] != false {
		t.Fatalf("duplicate code: want 400, got %d %+v", resp.StatusCode, body)
	}
	// Illegal menu key / permission code → 400.
	for _, body := range []map[string]any{
		{"name": "非法菜单", "menuKeys": []string{"does-not-exist"}},
		{"name": "非法权限", "permissionCodes": []string{"users:everything"}},
		{"name": "非法状态", "status": "weird"},
		{"name": "   "},
	} {
		if resp, res := doJSON(app, "POST", "/api/v1/admin/roles", adminTok, body); resp.StatusCode != 400 || res["status"] != false {
			t.Fatalf("invalid create %+v: want 400, got %d %+v", body, resp.StatusCode, res)
		}
	}
	// snake_case aliases accepted.
	resp, snake := doJSON(app, "POST", "/api/v1/admin/roles", adminTok, map[string]any{
		"name": "别名角色", "menu_keys": []string{"history"}, "permission_codes": []string{"history:read"},
	})
	if resp.StatusCode != 200 {
		t.Fatalf("snake_case create failed: %d %+v", resp.StatusCode, snake)
	}
	snakeRole := snake["role"].(map[string]any)
	if len(snakeRole["menuKeys"].([]any)) != 1 || len(snakeRole["permissionCodes"].([]any)) != 1 {
		t.Fatalf("snake_case aliases not applied: %+v", snakeRole)
	}

	// Assign custom role to a member, then verify access enforcement.
	memberTok := registerMember(t, app, "operator1", "operator1@example.com")
	memberID := userIDByUsername(t, app, adminTok, "operator1")
	if resp, body := doJSON(app, "PATCH", "/api/v1/admin/users/"+memberID, adminTok, map[string]any{"role": roleCode}); resp.StatusCode != 200 {
		t.Fatalf("assign custom role: %d %+v", resp.StatusCode, body)
	}

	// /auth/me reflects menus + permissions; reads allowed, writes denied.
	_, me := doJSON(app, "GET", "/api/v1/auth/me", memberTok, nil)
	if got := permissionsOf(t, me); len(got) != 1 || got[0] != "users:read" {
		t.Fatalf("unexpected permissions in /auth/me: %+v", me)
	}
	if got := menuKeysOf(t, me); len(got) != 1 || got[0] != "users" {
		t.Fatalf("unexpected menus in /auth/me: %+v", me)
	}
	if resp, _ := doJSON(app, "GET", "/api/v1/admin/users", memberTok, nil); resp.StatusCode != 200 {
		t.Fatalf("granted users:read should allow list, got %d", resp.StatusCode)
	}
	if resp, body := doJSON(app, "POST", "/api/v1/admin/users", memberTok, map[string]any{
		"username": "blocked1", "email": "blocked1@example.com", "generate_password": true,
	}); resp.StatusCode != 403 || body["error"] != "FORBIDDEN" {
		t.Fatalf("missing users:create must be 403 FORBIDDEN, got %d %+v", resp.StatusCode, body)
	}
	for _, tc := range []struct{ method, path string }{
		{"GET", "/api/v1/admin/roles"},
		{"GET", "/api/v1/admin/permissions"},
		{"POST", "/api/v1/admin/roles"},
		{"PATCH", "/api/v1/admin/roles/" + roleID},
		{"DELETE", "/api/v1/admin/roles/" + roleID},
		{"GET", "/api/v1/admin/menus"},
		{"GET", "/api/v1/admin/meetings/scheduled"},
		{"GET", "/api/v1/admin/meetings/history"},
		{"GET", "/api/v1/admin/system-settings"},
		{"PUT", "/api/v1/admin/system-settings/theme"},
		{"PUT", "/api/v1/admin/system-settings/meeting-notes"},
	} {
		if resp, _ := doJSONRaw(app, tc.method, tc.path, memberTok, `{}`); resp.StatusCode != 403 {
			t.Fatalf("%s %s without permission: want 403 got %d", tc.method, tc.path, resp.StatusCode)
		}
	}

	// Grant takes effect immediately (same token, no re-login).
	resp, updated := doJSON(app, "PATCH", "/api/v1/admin/roles/"+roleID, adminTok, map[string]any{
		"name": "用户编辑员", "status": "active",
		"menuKeys": []string{"users", "menus"}, "permissionCodes": []string{"users:read", "users:update", "menus:read"},
	})
	if resp.StatusCode != 200 || updated["role"].(map[string]any)["name"] != "用户编辑员" {
		t.Fatalf("update role: %d %+v", resp.StatusCode, updated)
	}
	if resp, body := doJSONRaw(app, "PATCH", "/api/v1/admin/users/"+memberID, memberTok, `{"chineseName":"改不了自己也没关系"}`); resp.StatusCode != 200 {
		t.Fatalf("newly granted users:update should work immediately, got %d %+v", resp.StatusCode, body)
	}
	if resp, _ := doJSON(app, "GET", "/api/v1/admin/menus", memberTok, nil); resp.StatusCode != 200 {
		t.Fatalf("newly granted menus:read should work immediately, got %d", resp.StatusCode)
	}
	_, me = doJSON(app, "GET", "/api/v1/auth/me", memberTok, nil)
	if got := menuKeysOf(t, me); len(got) != 2 || !hasString(got, "users") || !hasString(got, "menus") {
		t.Fatalf("menus not refreshed immediately: %v", got)
	}

	// User count reflects assignment; in-use delete → 400.
	listed := roleByName(t, app, adminTok, "用户编辑员")
	if int(listed["userCount"].(float64)) != 1 {
		t.Fatalf("expected userCount=1, got %v", listed["userCount"])
	}
	if resp, body := doJSON(app, "DELETE", "/api/v1/admin/roles/"+roleID, adminTok, nil); resp.StatusCode != 400 || body["status"] != false {
		t.Fatalf("in-use role delete: want 400, got %d %+v", resp.StatusCode, body)
	}

	// Disable role → member loses access immediately.
	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/roles/"+roleID, adminTok, map[string]any{"status": "disabled"}); resp.StatusCode != 200 {
		t.Fatalf("disable role failed")
	}
	if resp, _ := doJSON(app, "GET", "/api/v1/admin/users", memberTok, nil); resp.StatusCode != 403 {
		t.Fatalf("disabled role must lose access immediately, got %d", resp.StatusCode)
	}
	_, me = doJSON(app, "GET", "/api/v1/auth/me", memberTok, nil)
	if got := permissionsOf(t, me); len(got) != 0 {
		t.Fatalf("disabled role must resolve no permissions: %v", got)
	}

	// Unknown role id → 404.
	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/roles/999999", adminTok, map[string]any{"name": "x"}); resp.StatusCode != 404 {
		t.Fatalf("unknown role update: want 404 got %d", resp.StatusCode)
	}
	if resp, _ := doJSON(app, "DELETE", "/api/v1/admin/roles/999999", adminTok, nil); resp.StatusCode != 404 {
		t.Fatalf("unknown role delete: want 404 got %d", resp.StatusCode)
	}

	// Delete unused role works.
	snakeID := fmt.Sprintf("%.0f", snakeRole["id"].(float64))
	if resp, _ := doJSON(app, "DELETE", "/api/v1/admin/roles/"+snakeID, adminTok, nil); resp.StatusCode != 200 {
		t.Fatalf("delete unused role failed: %d", resp.StatusCode)
	}

	// PATCH /users/:id role must be an existing enabled role code.
	if resp, body := doJSON(app, "PATCH", "/api/v1/admin/users/"+memberID, adminTok, map[string]any{"role": "superuser"}); resp.StatusCode != 400 || body["status"] != false {
		t.Fatalf("unknown role assignment must be 400, got %d %+v", resp.StatusCode, body)
	}
	if resp, body := doJSON(app, "PATCH", "/api/v1/admin/users/"+memberID, adminTok, map[string]any{"role": roleCode}); resp.StatusCode != 400 {
		t.Fatalf("disabled role assignment must be 400, got %d %+v", resp.StatusCode, body)
	}

	// POST /users accepts any existing enabled role code, including built-in
	// admin and custom roles (architecture §3.1).
	resp, customUser := doJSON(app, "POST", "/api/v1/admin/users", adminTok, map[string]any{
		"username": "customcreate", "email": "customcreate@example.com", "generate_password": true, "role": "user",
		"chineseName": "自定义创建",
	})
	if resp.StatusCode != 200 || customUser["user"].(map[string]any)["chineseName"] != "自定义创建" {
		t.Fatalf("create with chinese name failed: %d %+v", resp.StatusCode, customUser)
	}
	resp, adminCreate := doJSON(app, "POST", "/api/v1/admin/users", adminTok, map[string]any{
		"username": "admincreate", "email": "admincreate@example.com", "generate_password": true, "role": "admin",
	})
	if resp.StatusCode != 200 || adminCreate["user"].(map[string]any)["role"] != "admin" {
		t.Fatalf("create with admin role must succeed, got %d %+v", resp.StatusCode, adminCreate)
	}
	if resp, body := doJSON(app, "POST", "/api/v1/admin/users", adminTok, map[string]any{
		"username": "superusercreate", "email": "superusercreate@example.com", "generate_password": true, "role": "superuser",
	}); resp.StatusCode != 400 || body["status"] != false {
		t.Fatalf("create with unknown access role must be 400, got %d %+v", resp.StatusCode, body)
	}
}

func TestMeAndBuiltinRolesAccess(t *testing.T) {
	app, adminTok, userTok := newAdminTestApp(t)

	// Admin sees all seeded menus and all 18 permissions.
	resp, me := doJSON(app, "GET", "/api/v1/auth/me", adminTok, nil)
	if resp.StatusCode != 200 || me["status"] != true {
		t.Fatalf("/auth/me admin: %d %+v", resp.StatusCode, me)
	}
	if _, ok := me["user"].(map[string]any); !ok {
		t.Fatalf("/auth/me must keep user: %+v", me)
	}
	if perms := permissionsOf(t, me); len(perms) != 18 || !hasString(perms, "settings:update") {
		t.Fatalf("admin must have all permissions: %v", perms)
	}
	if menus := menuKeysOf(t, me); len(menus) != 6 || !hasString(menus, "permissions") {
		t.Fatalf("admin must have all menus: %v", menus)
	}
	// Admin full access through middleware on every admin area.
	for _, tc := range []struct{ method, path string }{
		{"GET", "/api/v1/admin/users"},
		{"GET", "/api/v1/admin/roles"},
		{"GET", "/api/v1/admin/permissions"},
		{"GET", "/api/v1/admin/menus"},
		{"GET", "/api/v1/admin/meetings/scheduled"},
		{"GET", "/api/v1/admin/meetings/history"},
		{"GET", "/api/v1/admin/system-settings"},
	} {
		if resp, _ := doJSONRaw(app, tc.method, tc.path, adminTok, ""); resp.StatusCode != 200 {
			t.Fatalf("built-in admin %s %s: want 200 got %d", tc.method, tc.path, resp.StatusCode)
		}
	}

	// Normal user: empty menus + permissions, 403 on admin routes.
	_, meUser := doJSON(app, "GET", "/api/v1/auth/me", userTok, nil)
	if perms := permissionsOf(t, meUser); len(perms) != 0 {
		t.Fatalf("user must have no permissions: %v", perms)
	}
	if menus := menuKeysOf(t, meUser); len(menus) != 0 {
		t.Fatalf("user must have no menus: %v", menus)
	}
	for _, tc := range []struct{ method, path string }{
		{"GET", "/api/v1/admin/users"},
		{"GET", "/api/v1/admin/roles"},
		{"GET", "/api/v1/admin/permissions"},
		{"POST", "/api/v1/admin/roles"},
		{"GET", "/api/v1/admin/menus"},
		{"GET", "/api/v1/admin/meetings/scheduled"},
		{"GET", "/api/v1/admin/meetings/history"},
		{"GET", "/api/v1/admin/system-settings"},
	} {
		if resp, body := doJSONRaw(app, tc.method, tc.path, userTok, `{}`); resp.StatusCode != 403 || body["error"] != "FORBIDDEN" {
			t.Fatalf("user %s %s: want 403 FORBIDDEN got %d %+v", tc.method, tc.path, resp.StatusCode, body)
		}
	}
}

func TestBuiltinUserRoleEditableAndImmediateEffectHTTP(t *testing.T) {
	app, adminTok, userTok := newAdminTestApp(t)
	userRole := builtinRole(t, app, adminTok, "user")
	userRoleID := fmt.Sprintf("%.0f", userRole["id"].(float64))

	// Built-in user role is fully editable (name/description/status/menus/perms).
	resp, updated := doJSON(app, "PATCH", "/api/v1/admin/roles/"+userRoleID, adminTok, map[string]any{
		"name": "普通成员", "description": "可查看用户", "status": "active",
		"menuKeys": []string{"users"}, "permissionCodes": []string{"users:read"},
	})
	if resp.StatusCode != 200 || updated["status"] != true {
		t.Fatalf("edit built-in user role: %d %+v", resp.StatusCode, updated)
	}
	role := updated["role"].(map[string]any)
	if role["name"] != "普通成员" || role["description"] != "可查看用户" || role["isBuiltin"] != true ||
		len(role["permissionCodes"].([]any)) != 1 || len(role["menuKeys"].([]any)) != 1 {
		t.Fatalf("unexpected edited user role: %+v", role)
	}

	// The built-in user immediately gains the granted endpoint and /auth/me data.
	if resp, body := doJSON(app, "GET", "/api/v1/admin/users", userTok, nil); resp.StatusCode != 200 {
		t.Fatalf("granted built-in user users:read: want 200, got %d %+v", resp.StatusCode, body)
	}
	_, me := doJSON(app, "GET", "/api/v1/auth/me", userTok, nil)
	if got := permissionsOf(t, me); len(got) != 1 || got[0] != "users:read" {
		t.Fatalf("built-in user permissions not refreshed immediately: %v", got)
	}
	if got := menuKeysOf(t, me); len(got) != 1 || got[0] != "users" {
		t.Fatalf("built-in user menus not refreshed immediately: %v", got)
	}

	// Revoking the grant takes effect immediately (same token).
	resp, revoked := doJSON(app, "PATCH", "/api/v1/admin/roles/"+userRoleID, adminTok, map[string]any{
		"menuKeys": []string{}, "permissionCodes": []string{},
	})
	if resp.StatusCode != 200 || revoked["status"] != true {
		t.Fatalf("revoke built-in user grants: %d %+v", resp.StatusCode, revoked)
	}
	if resp, body := doJSON(app, "GET", "/api/v1/admin/users", userTok, nil); resp.StatusCode != 403 || body["error"] != "FORBIDDEN" {
		t.Fatalf("revoked built-in user users:read: want 403 FORBIDDEN, got %d %+v", resp.StatusCode, body)
	}
	_, me = doJSON(app, "GET", "/api/v1/auth/me", userTok, nil)
	if got := permissionsOf(t, me); len(got) != 0 {
		t.Fatalf("revoked built-in user permissions must be empty: %v", got)
	}

	// Disabling the built-in user role removes any remaining access immediately.
	resp, disabled := doJSON(app, "PATCH", "/api/v1/admin/roles/"+userRoleID, adminTok, map[string]any{"status": "disabled"})
	if resp.StatusCode != 200 || disabled["role"].(map[string]any)["status"] != "disabled" {
		t.Fatalf("disable built-in user role: %d %+v", resp.StatusCode, disabled)
	}
	_, me = doJSON(app, "GET", "/api/v1/auth/me", userTok, nil)
	if got := permissionsOf(t, me); len(got) != 0 {
		t.Fatalf("disabled built-in user role must resolve no permissions: %v", got)
	}

	// Built-in user role still cannot be deleted; duplicate name is rejected.
	if resp, body := doJSON(app, "DELETE", "/api/v1/admin/roles/"+userRoleID, adminTok, nil); resp.StatusCode != 400 || body["status"] != false {
		t.Fatalf("delete built-in user role: want 400, got %d %+v", resp.StatusCode, body)
	}
	if resp, body := doJSON(app, "PATCH", "/api/v1/admin/roles/"+userRoleID, adminTok, map[string]any{"name": "管理员"}); resp.StatusCode != 400 || body["status"] != false {
		t.Fatalf("duplicate built-in role name: want 400, got %d %+v", resp.StatusCode, body)
	}
}

func TestChineseNameHTTPValidationAndSearch(t *testing.T) {
	app, adminTok, _ := newAdminTestApp(t)

	// Create with Chinese name (trimmed).
	resp, created := doJSON(app, "POST", "/api/v1/admin/users", adminTok, map[string]any{
		"username": "cnuser", "email": "cn@example.com", "generate_password": true, "chineseName": "  王小明  ",
	})
	if resp.StatusCode != 200 {
		t.Fatalf("create: %d %+v", resp.StatusCode, created)
	}
	user := created["user"].(map[string]any)
	if user["chineseName"] != "王小明" {
		t.Fatalf("expected trimmed chineseName, got %+v", user)
	}
	userID := fmt.Sprintf("%.0f", user["id"].(float64))

	// Overflow (>64 runes) rejected with 400.
	resp, _ = doJSON(app, "POST", "/api/v1/admin/users", adminTok, map[string]any{
		"username": "cnlong", "email": "cnlong@example.com", "generate_password": true, "chineseName": strings.Repeat("名", 65),
	})
	if resp.StatusCode != 400 {
		t.Fatalf("65-rune chineseName on create: want 400 got %d", resp.StatusCode)
	}

	// Keyword search matches chinese_name.
	_, list := doJSON(app, "GET", "/api/v1/admin/users?keyword=王小", adminTok, nil)
	if list["total"].(float64) != 1 || list["users"].([]any)[0].(map[string]any)["chineseName"] != "王小明" {
		t.Fatalf("keyword search by chineseName failed: %+v", list)
	}
	// Dedicated chinese_name filter (and camelCase alias) narrows to the name.
	for _, q := range []string{"chinese_name=", "chineseName="} {
		_, filtered := doJSON(app, "GET", "/api/v1/admin/users?"+q+"王小", adminTok, nil)
		if filtered["total"].(float64) != 1 || filtered["users"].([]any)[0].(map[string]any)["username"] != "cnuser" {
			t.Fatalf("chinese_name filter %q failed: %+v", q, filtered)
		}
	}
	_, filtered := doJSON(app, "GET", "/api/v1/admin/users?chinese_name=王小明", adminTok, nil)
	if filtered["total"].(float64) != 1 {
		t.Fatalf("exact chinese_name filter failed: %+v", filtered)
	}

	// snake_case alias accepted on create and update too.
	resp, snakeCreated := doJSON(app, "POST", "/api/v1/admin/users", adminTok, map[string]any{
		"username": "cnsnake", "email": "cnsnake@example.com", "generate_password": true, "chinese_name": "  陈晓  ",
	})
	if resp.StatusCode != 200 || snakeCreated["user"].(map[string]any)["chineseName"] != "陈晓" {
		t.Fatalf("snake_case chinese_name on create failed: %d %+v", resp.StatusCode, snakeCreated)
	}
	snakeID := fmt.Sprintf("%.0f", snakeCreated["user"].(map[string]any)["id"].(float64))
	resp, snakeUpd := doJSON(app, "PATCH", "/api/v1/admin/users/"+snakeID, adminTok, map[string]any{"chinese_name": "陈小晓"})
	if resp.StatusCode != 200 || snakeUpd["user"].(map[string]any)["chineseName"] != "陈小晓" {
		t.Fatalf("snake_case chinese_name on update failed: %d %+v", resp.StatusCode, snakeUpd)
	}
	resp, cleared := doJSON(app, "PATCH", "/api/v1/admin/users/"+snakeID, adminTok, map[string]any{"chinese_name": ""})
	if resp.StatusCode != 200 || cleared["user"].(map[string]any)["chineseName"] != "" {
		t.Fatalf("snake_case chinese_name clear failed: %d %+v", resp.StatusCode, cleared)
	}
	// Login and /auth/me carry chineseName.
	loginResp, login := doJSON(app, "POST", "/api/v1/auth/login", "", map[string]any{"username": "cnuser", "password": created["initial_password"].(string)})
	if loginResp.StatusCode != 200 || login["user"].(map[string]any)["chineseName"] != "王小明" {
		t.Fatalf("login response missing chineseName: %d %+v", loginResp.StatusCode, login)
	}
	tok := login["token"].(string)
	_, me := doJSON(app, "GET", "/api/v1/auth/me", tok, nil)
	if me["user"].(map[string]any)["chineseName"] != "王小明" {
		t.Fatalf("/auth/me missing chineseName: %+v", me)
	}

	// Update: set, then clear with empty string; overflow rejected.
	resp, upd := doJSON(app, "PATCH", "/api/v1/admin/users/"+userID, adminTok, map[string]any{"chineseName": "李华"})
	if resp.StatusCode != 200 || upd["user"].(map[string]any)["chineseName"] != "李华" {
		t.Fatalf("update chineseName: %d %+v", resp.StatusCode, upd)
	}
	resp, upd = doJSON(app, "PATCH", "/api/v1/admin/users/"+userID, adminTok, map[string]any{"chineseName": "  "})
	if resp.StatusCode != 200 || upd["user"].(map[string]any)["chineseName"] != "" {
		t.Fatalf("clear chineseName: %d %+v", resp.StatusCode, upd)
	}
	resp, _ = doJSON(app, "PATCH", "/api/v1/admin/users/"+userID, adminTok, map[string]any{"chineseName": strings.Repeat("名", 65)})
	if resp.StatusCode != 400 {
		t.Fatalf("65-rune chineseName on update: want 400 got %d", resp.StatusCode)
	}
	// Omitting chineseName leaves it intact.
	_, upd = doJSON(app, "PATCH", "/api/v1/admin/users/"+userID, adminTok, map[string]any{"chineseName": "张三"})
	resp, upd = doJSON(app, "PATCH", "/api/v1/admin/users/"+userID, adminTok, map[string]any{"email": "cn2@example.com"})
	if resp.StatusCode != 200 || upd["user"].(map[string]any)["chineseName"] != "张三" {
		t.Fatalf("email-only update cleared chineseName: %+v", upd)
	}
}

func TestSystemSettingsPermissionsAndMeetingNotesOff(t *testing.T) {
	env := newProductControllerTestApp(t)
	app := env.app
	adminTok := registerMember(t, app, "rootadmin", "root@example.com")
	resp, meRes := doJSON(app, "GET", "/api/v1/auth/me", adminTok, nil)
	if resp.StatusCode != 200 || meRes["user"].(map[string]any)["role"] != "admin" {
		t.Fatalf("first registered user must be admin: %d %+v", resp.StatusCode, meRes)
	}

	// Save a bailian provider config first.
	resp, body := doJSON(app, "PUT", "/api/v1/admin/system-settings/meeting-notes", adminTok, map[string]any{
		"enabled": true, "provider": "bailian", "prompt": "原始提示词",
		"configProvider": "bailian", "config": map[string]any{"workspaceId": "ws-1", "llmModelId": "qwen"},
	})
	if resp.StatusCode != 200 || body["success"] != true {
		t.Fatalf("enable bailian: %d %+v", resp.StatusCode, body)
	}
	_, got := doJSON(app, "GET", "/api/v1/admin/system-settings", adminTok, nil)
	notes := got["meetingNotes"].(map[string]any)
	if notes["enabled"] != true || notes["provider"] != "bailian" {
		t.Fatalf("unexpected settings after enable: %+v", got)
	}
	cfg := notes["configs"].(map[string]any)["bailian"].(map[string]any)
	if cfg["workspaceId"] != "ws-1" {
		t.Fatalf("provider config not saved: %+v", cfg)
	}

	// Switch provider to off → enabled forced false, configs preserved.
	resp, body = doJSON(app, "PUT", "/api/v1/admin/system-settings/meeting-notes", adminTok, map[string]any{
		"provider": "off", "enabled": true,
	})
	if resp.StatusCode != 200 || body["success"] != true {
		t.Fatalf("set off: %d %+v", resp.StatusCode, body)
	}
	putNotes := body["meetingNotes"].(map[string]any)
	if putNotes["provider"] != "off" || putNotes["enabled"] != false {
		t.Fatalf("provider=off must force enabled=false: %+v", putNotes)
	}
	_, got = doJSON(app, "GET", "/api/v1/admin/system-settings", adminTok, nil)
	getNotes := got["meetingNotes"].(map[string]any)
	if getNotes["provider"] != "off" || getNotes["enabled"] != false || getNotes["prompt"] != "原始提示词" {
		t.Fatalf("GET after off mismatch: %+v", getNotes)
	}
	if cfg := getNotes["configs"].(map[string]any)["bailian"].(map[string]any); cfg["workspaceId"] != "ws-1" {
		t.Fatalf("off must preserve existing provider configs: %+v", cfg)
	}

	// Invalid provider still rejected.
	if resp, _ := doJSON(app, "PUT", "/api/v1/admin/system-settings/meeting-notes", adminTok, map[string]any{"provider": "azure"}); resp.StatusCode != 400 {
		t.Fatalf("invalid provider: want 400 got %d", resp.StatusCode)
	}

	// Meeting-notes backend APIs return explicit error when off.
	// (Insights controller with the same DB.)
	insightsCtrl := &InsightsController{insightsModel: env.insightsModel}
	insightsApp := fiber.New()
	insightsApp.Use(func(c fiber.Ctx) error {
		c.Locals("isAdmin", true)
		c.Locals("roomId", "room-x")
		c.Locals("roomSid", "sid-x")
		c.Locals("roomDbTableId", uint64(1))
		return c.Next()
	})
	insightsCtrl.RegisterMinutesRoutes(insightsApp.Group("/api/insights"))
	for _, tc := range []struct{ method, path, body string }{
		{"POST", "/api/insights/minutes/session", `{"action":"start"}`},
		{"GET", "/api/insights/minutes/status", ""},
		{"GET", "/api/insights/minutes/summary-cards", ""},
		{"POST", "/api/insights/minutes/meeting-summary", `{}`},
	} {
		req := httptest.NewRequest(tc.method, tc.path, strings.NewReader(tc.body))
		req.Header.Set("Content-Type", "application/json")
		r, err := insightsApp.Test(req, fiber.TestConfig{Timeout: 10 * time.Second})
		if err != nil {
			t.Fatalf("%s %s: %v", tc.method, tc.path, err)
		}
		var out map[string]any
		_ = json.NewDecoder(r.Body).Decode(&out)
		if r.StatusCode != 403 || out["code"] != "MEETING_NOTES_DISABLED" {
			t.Fatalf("%s %s with provider=off: want 403 MEETING_NOTES_DISABLED, got %d %+v", tc.method, tc.path, r.StatusCode, out)
		}
	}

	// Join response exposes meetingNotesEnabled=false while off.
	userTok := registerMember(t, app, "meeter", "meeter@example.com")
	_, quick := doJSON(app, "POST", "/api/v1/meetings/quick", userTok, map[string]any{"title": "测试"})
	if quick["meetingNotesEnabled"] != false {
		t.Fatalf("quick meeting must expose meetingNotesEnabled=false while off: %+v", quick)
	}
	roomID := quick["room_id"].(string)
	_, invite := doJSON(app, "GET", "/api/v1/meetings/"+roomID+"/invite-info", userTok, nil)
	if invite["meetingNotesEnabled"] != false {
		t.Fatalf("invite-info must expose meetingNotesEnabled=false while off: %+v", invite)
	}
	_, join := doJSON(app, "POST", "/api/v1/meetings/join", userTok, map[string]any{"room_id": roomID})
	if join["meetingNotesEnabled"] != false {
		t.Fatalf("join must expose meetingNotesEnabled=false while off: %+v", join)
	}

	// Switch back on → true and APIs no longer return disabled.
	resp, body = doJSON(app, "PUT", "/api/v1/admin/system-settings/meeting-notes", adminTok, map[string]any{
		"provider": "bailian", "enabled": true,
	})
	if resp.StatusCode != 200 {
		t.Fatalf("re-enable: %d %+v", resp.StatusCode, body)
	}
	if m := body["meetingNotes"].(map[string]any); m["enabled"] != true || m["provider"] != "bailian" {
		t.Fatalf("re-enable response mismatch: %+v", m)
	}
	_, join = doJSON(app, "POST", "/api/v1/meetings/join", userTok, map[string]any{"room_id": roomID})
	if join["meetingNotesEnabled"] != true {
		t.Fatalf("join must expose meetingNotesEnabled=true when enabled: %+v", join)
	}
	req := httptest.NewRequest("GET", "/api/insights/minutes/status", nil)
	r, err := insightsApp.Test(req, fiber.TestConfig{Timeout: 10 * time.Second})
	if err != nil {
		t.Fatalf("status after enable: %v", err)
	}
	var statusOut map[string]any
	_ = json.NewDecoder(r.Body).Decode(&statusOut)
	if r.StatusCode == 403 && statusOut["code"] == "MEETING_NOTES_DISABLED" {
		t.Fatalf("status must not report disabled after re-enable: %+v", statusOut)
	}
	if statusOut["code"] == "MEETING_NOTES_DISABLED" {
		t.Fatalf("summary/status must not carry MEETING_NOTES_DISABLED after re-enable: %+v", statusOut)
	}
	_ = bytes.MinRead
	// Custom role with settings:read only can read but not modify.
	resp, created := doJSON(app, "POST", "/api/v1/admin/roles", adminTok, map[string]any{
		"name": "设置查看员", "permissionCodes": []string{"settings:read"},
	})
	if resp.StatusCode != 200 {
		t.Fatalf("create settings role: %d %+v", resp.StatusCode, created)
	}
	settingsReaderTok := registerMember(t, app, "settingsreader", "settingsreader@example.com")
	readerID := userIDByUsername(t, app, adminTok, "settingsreader")
	roleCode := created["role"].(map[string]any)["code"].(string)
	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/users/"+readerID, adminTok, map[string]any{"role": roleCode}); resp.StatusCode != 200 {
		t.Fatalf("assign settings role failed: %d", resp.StatusCode)
	}
	if resp, _ := doJSON(app, "GET", "/api/v1/admin/system-settings", settingsReaderTok, nil); resp.StatusCode != 200 {
		t.Fatalf("settings:read should allow GET, got %d", resp.StatusCode)
	}
	if resp, _ := doJSON(app, "PUT", "/api/v1/admin/system-settings/theme", settingsReaderTok, map[string]any{"theme": "dark"}); resp.StatusCode != 403 {
		t.Fatalf("settings:read without settings:update must be 403, got %d", resp.StatusCode)
	}
	if resp, _ := doJSON(app, "PUT", "/api/v1/admin/system-settings/meeting-notes", settingsReaderTok, map[string]any{"enabled": false}); resp.StatusCode != 403 {
		t.Fatalf("settings:read must not modify meeting-notes, got %d", resp.StatusCode)
	}
	_ = strconv.Itoa
}

func TestCustomRolePermissionMatrix(t *testing.T) {
	app, adminTok, _ := newAdminTestApp(t)
	memberTok := registerMember(t, app, "scheduser", "scheduser@example.com")
	memberID := userIDByUsername(t, app, adminTok, "scheduser")

	resp, created := doJSON(app, "POST", "/api/v1/admin/roles", adminTok, map[string]any{
		"name":            "会议查看员",
		"menuKeys":        []string{"scheduled", "history"},
		"permissionCodes": []string{"scheduled:read", "scheduled:cancel", "history:read", "history:recording-download", "roles:read"},
	})
	if resp.StatusCode != 200 {
		t.Fatalf("create role: %d %+v", resp.StatusCode, created)
	}
	roleCode := created["role"].(map[string]any)["code"].(string)
	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/users/"+memberID, adminTok, map[string]any{"role": roleCode}); resp.StatusCode != 200 {
		t.Fatalf("assign role failed")
	}
	for _, tc := range []struct {
		method, path string
		want         int
	}{
		{"GET", "/api/v1/admin/meetings/scheduled", 200},
		{"GET", "/api/v1/admin/meetings/history", 200},
		{"GET", "/api/v1/admin/roles", 200},
		{"GET", "/api/v1/admin/permissions", 200},
		{"POST", "/api/v1/admin/roles", 403},
		{"GET", "/api/v1/admin/users", 403},
		{"GET", "/api/v1/admin/menus", 403},
		{"PATCH", "/api/v1/admin/roles/1", 403},
	} {
		resp, _ := doJSONRaw(app, tc.method, tc.path, memberTok, `{}`)
		if resp.StatusCode != tc.want {
			t.Fatalf("%s %s: want %d got %d", tc.method, tc.path, tc.want, resp.StatusCode)
		}
	}
}
