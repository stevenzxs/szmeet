package controllers

import (
	"testing"

	"github.com/gofiber/fiber/v3"
)

func menuByID(t *testing.T, app *fiber.App, adminTok, id string) map[string]any {
	t.Helper()
	_, res := doJSON(app, "GET", "/api/v1/admin/menus", adminTok, nil)
	if res["status"] != true {
		t.Fatalf("list menus failed: %+v", res)
	}
	for _, m := range res["menus"].([]any) {
		mm := m.(map[string]any)
		if mm["id"] == id {
			return mm
		}
	}
	t.Fatalf("menu %s not found in %+v", id, res["menus"])
	return nil
}

func TestAdminMenusSeededAndSorted(t *testing.T) {
	app, adminTok, userTok := newAdminTestApp(t)

	// Normal user and anonymous are locked out.
	if resp, _ := doJSON(app, "GET", "/api/v1/admin/menus", userTok, nil); resp.StatusCode != 403 {
		t.Fatalf("normal user menus should be 403, got %d", resp.StatusCode)
	}
	if resp, _ := doJSON(app, "GET", "/api/v1/admin/menus", "", nil); resp.StatusCode == 200 {
		t.Fatalf("anonymous menus should not be 200, got %d", resp.StatusCode)
	}

	_, res := doJSON(app, "GET", "/api/v1/admin/menus", adminTok, nil)
	if res["status"] != true {
		t.Fatalf("list menus failed: %+v", res)
	}
	menus := res["menus"].([]any)
	if len(menus) != 6 {
		t.Fatalf("expected 6 seeded menus, got %d: %+v", len(menus), menus)
	}
	want := []struct {
		id     string
		key    string
		name   string
		path   string
		sort   float64
		status string
	}{
		{"menu-users", "users", "用户管理", "/admin/users", 1, "正常"},
		{"menu-scheduled", "scheduled", "会议预定", "/admin/scheduled", 2, "正常"},
		{"menu-permissions", "permissions", "权限管理", "/admin/permissions", 3, "正常"},
		{"menu-menus", "menus", "菜单管理", "/admin/menus", 4, "正常"},
		{"menu-history", "history", "会议历史", "/admin/history", 5, "正常"},
		{"menu-settings", "settings", "系统管理", "/admin/settings", 6, "正常"},
	}
	for i, w := range want {
		m := menus[i].(map[string]any)
		if m["id"] != w.id || m["key"] != w.key || m["name"] != w.name || m["path"] != w.path || m["sort"] != w.sort || m["status"] != w.status {
			t.Fatalf("menu #%d mismatch, want %+v got %+v", i, w, m)
		}
		if m["type"] != "菜单" {
			t.Fatalf("menu #%d type mismatch: %+v", i, m)
		}
		if pid, exists := m["parent_id"]; !exists || pid != nil {
			t.Fatalf("menu #%d parent_id should exist and be null: %+v", i, m)
		}
	}
}

func TestAdminMenuUpdateContract(t *testing.T) {
	app, adminTok, _ := newAdminTestApp(t)

	// Allow disabling a non-management built-in menu; persists across requests.
	resp, upd := doJSON(app, "PATCH", "/api/v1/admin/menus/menu-history", adminTok, map[string]any{"status": "停用", "sort": 9})
	if resp.StatusCode != 200 || upd["status"] != true {
		t.Fatalf("disable history failed: %d %+v", resp.StatusCode, upd)
	}
	m := upd["menu"].(map[string]any)
	if m["status"] != "停用" || m["sort"] != float64(9) || m["key"] != "history" {
		t.Fatalf("updated menu mismatch: %+v", m)
	}
	if got := menuByID(t, app, adminTok, "menu-history"); got["status"] != "停用" || got["sort"] != float64(9) {
		t.Fatalf("update not persisted: %+v", got)
	}
	// Renaming works too.
	if resp, upd := doJSON(app, "PATCH", "/api/v1/admin/menus/menu-history", adminTok, map[string]any{"name": "历史记录"}); resp.StatusCode != 200 {
		t.Fatalf("rename failed: %d %+v", resp.StatusCode, upd)
	}

	// The menu-management entry can never be disabled.
	if resp, body := doJSON(app, "PATCH", "/api/v1/admin/menus/menu-menus", adminTok, map[string]any{"status": "停用"}); resp.StatusCode != 400 || body["status"] != false {
		t.Fatalf("disabling menu-management should be 400, got %d %+v", resp.StatusCode, body)
	}
	if got := menuByID(t, app, adminTok, "menu-menus"); got["status"] != "正常" {
		t.Fatalf("menu-management status changed: %+v", got)
	}

	// key is immutable via PATCH (silently ignored), other fields still apply.
	if resp, upd := doJSON(app, "PATCH", "/api/v1/admin/menus/menu-history", adminTok, map[string]any{"key": "hijacked", "sort": 7}); resp.StatusCode != 200 {
		t.Fatalf("patch with key should still succeed: %d %+v", resp.StatusCode, upd)
	}
	if got := menuByID(t, app, adminTok, "menu-history"); got["key"] != "history" || got["sort"] != float64(7) {
		t.Fatalf("key must stay immutable: %+v", got)
	}

	// Invalid values -> 400 and no change.
	for _, body := range []map[string]any{
		{"sort": 0}, {"sort": -3}, {"sort": "abc"}, {"sort": 1.5},
		{"status": "disabled"}, {"status": "启用"}, {"name": "   "}, {"path": ""},
	} {
		if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/menus/menu-users", adminTok, body); resp.StatusCode != 400 {
			t.Fatalf("patch %+v should be 400, got %d", body, resp.StatusCode)
		}
	}
	if got := menuByID(t, app, adminTok, "menu-users"); got["status"] != "正常" || got["sort"] != float64(1) || got["name"] != "用户管理" {
		t.Fatalf("invalid patches mutated menu-users: %+v", got)
	}

	// Empty body and nonexistent id.
	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/menus/menu-users", adminTok, map[string]any{}); resp.StatusCode != 400 {
		t.Fatalf("empty patch should be 400, got %d", resp.StatusCode)
	}
	if resp, body := doJSON(app, "PATCH", "/api/v1/admin/menus/no-such-menu", adminTok, map[string]any{"sort": 3}); resp.StatusCode != 404 || body["status"] != false {
		t.Fatalf("unknown menu should be 404, got %d %+v", resp.StatusCode, body)
	}
}

func TestAdminMenuCreateContract(t *testing.T) {
	app, adminTok, userTok := newAdminTestApp(t)

	// RBAC
	if resp, _ := doJSON(app, "POST", "/api/v1/admin/menus", userTok, map[string]any{"name": "n", "path": "/x"}); resp.StatusCode != 403 {
		t.Fatalf("normal user create menu should be 403, got %d", resp.StatusCode)
	}

	// Validation failures.
	for _, body := range []map[string]any{
		{"name": "", "path": "/admin/x"},
		{"name": "  ", "path": "/admin/x"},
		{"path": "/admin/x"},
		{"name": "新菜单"},
		{"name": "新菜单", "path": " ", "type": "菜单"},
		{"name": "新菜单", "path": "/admin/x", "type": "radio"},
		{"name": "新菜单", "path": "/admin/x", "sort": 0},
		{"name": "新菜单", "path": "/admin/x", "status": "active"},
	} {
		if resp, _ := doJSON(app, "POST", "/api/v1/admin/menus", adminTok, body); resp.StatusCode != 400 {
			t.Fatalf("create %+v should be 400, got %d", body, resp.StatusCode)
		}
	}

	// Happy path with defaults: sort = max+1, status = 正常, type = 菜单.
	resp, res := doJSON(app, "POST", "/api/v1/admin/menus", adminTok, map[string]any{"name": "审计日志", "path": "/admin/audit"})
	if resp.StatusCode != 200 || res["status"] != true {
		t.Fatalf("create menu failed: %d %+v", resp.StatusCode, res)
	}
	created := res["menu"].(map[string]any)
	if created["sort"] != float64(7) || created["status"] != "正常" || created["type"] != "菜单" || created["parent_id"] != nil {
		t.Fatalf("created menu defaults wrong: %+v", created)
	}
	id, _ := created["id"].(string)
	key, _ := created["key"].(string)
	if len(id) == 0 || len(key) == 0 {
		t.Fatalf("created menu missing id/key: %+v", created)
	}
	if got := menuByID(t, app, adminTok, id); got["name"] != "审计日志" {
		t.Fatalf("created menu not visible via GET: %+v", got)
	}

	// Explicit options incl. camelCase parentId.
	resp, res = doJSON(app, "POST", "/api/v1/admin/menus", adminTok, map[string]any{
		"name": "子按钮", "path": "/admin/audit/btn", "type": "按钮", "sort": 3, "status": "停用", "parentId": id,
	})
	if resp.StatusCode != 200 {
		t.Fatalf("create child menu failed: %d %+v", resp.StatusCode, res)
	}
	child := res["menu"].(map[string]any)
	if child["type"] != "按钮" || child["status"] != "停用" || child["sort"] != float64(3) || child["parent_id"] != id {
		t.Fatalf("child menu mismatch: %+v", child)
	}

	// Duplicate name -> 4xx conflict.
	if resp, _ := doJSON(app, "POST", "/api/v1/admin/menus", adminTok, map[string]any{"name": "审计日志", "path": "/admin/audit2"}); resp.StatusCode < 400 || resp.StatusCode >= 500 {
		t.Fatalf("duplicate name should be 4xx, got %d", resp.StatusCode)
	}

	// New menus appear in GET list with correct sort position (sort=3 sorts early).
	_, listRes := doJSON(app, "GET", "/api/v1/admin/menus", adminTok, nil)
	menus := listRes["menus"].([]any)
	if menus[2].(map[string]any)["id"] != child["id"] {
		t.Fatalf("sort order wrong after create: %+v", menus)
	}
}
