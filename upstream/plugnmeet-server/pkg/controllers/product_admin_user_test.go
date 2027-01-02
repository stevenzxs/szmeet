package controllers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
)

func newAdminTestApp(t *testing.T) (*fiber.App, string, string) {
	t.Helper()
	app := newProductControllerTestApp(t).app
	_, c1 := doJSON(app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "root@example.com"})
	_, r1 := doJSON(app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": "rootadmin", "password": "Password123!", "email": "root@example.com", "email_code": c1["dev_code"],
	})
	_, c2 := doJSON(app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "member@example.com"})
	_, r2 := doJSON(app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": "member1", "password": "Password123!", "email": "member@example.com", "email_code": c2["dev_code"],
	})
	return app, r1["token"].(string), r2["token"].(string)
}

func doJSONRaw(app *fiber.App, method, path, token string, body string) (*http.Response, map[string]any) {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := app.Test(req, fiber.TestConfig{Timeout: 10 * time.Second})
	if err != nil {
		panic(err)
	}
	var out map[string]any
	_ = json.NewDecoder(resp.Body).Decode(&out)
	return resp, out
}

func TestProductAdminUserRBACAndCreate(t *testing.T) {
	app, adminTok, userTok := newAdminTestApp(t)

	for _, tc := range []struct{ method, path, body string }{
		{"GET", "/api/v1/admin/users", ""},
		{"POST", "/api/v1/admin/users", `{"username":"x1","email":"x1@example.com","generate_password":true}`},
		{"PATCH", "/api/v1/admin/users/1", `{"status":"disabled"}`},
	} {
		if resp, _ := doJSONRaw(app, tc.method, tc.path, userTok, tc.body); resp.StatusCode != 403 {
			t.Fatalf("expected 403 for normal user %s %s, got %d", tc.method, tc.path, resp.StatusCode)
		}
	}

	resp, listRes := doJSON(app, "GET", "/api/v1/admin/users", adminTok, nil)
	if resp.StatusCode != 200 || listRes["total"].(float64) != 2 {
		t.Fatalf("admin list failed: %d %+v", resp.StatusCode, listRes)
	}
	rawList, _ := json.Marshal(listRes)
	if strings.Contains(string(rawList), "password_hash") || strings.Contains(string(rawList), "Password123!") {
		t.Fatalf("user list leaked credential material: %s", rawList)
	}

	// Unknown role code is rejected with 400 (architecture §3.1 keeps the
	// legacy superuser rejection).
	if resp, _ := doJSON(app, "POST", "/api/v1/admin/users", adminTok, map[string]any{
		"username": "superuser1", "email": "superuser1@example.com", "generate_password": true, "role": "superuser",
	}); resp.StatusCode != 400 {
		t.Fatalf("expected 400 when requesting unknown role=superuser, got %d", resp.StatusCode)
	}

	// Default role stays the built-in normal user.
	resp, createRes := doJSON(app, "POST", "/api/v1/admin/users", adminTok, map[string]any{
		"username": "generated1", "email": "gen1@example.com", "generate_password": true,
	})
	if resp.StatusCode != 200 {
		t.Fatalf("admin create failed: %d %+v", resp.StatusCode, createRes)
	}
	initPwd, _ := createRes["initial_password"].(string)
	if len(initPwd) != 16 {
		t.Fatalf("expected 16-char initial_password, got %q", initPwd)
	}
	if createRes["user"].(map[string]any)["role"] != "user" {
		t.Fatalf("default created user role must be user: %+v", createRes["user"])
	}
	if respLogin, _ := doJSON(app, "POST", "/api/v1/auth/login", "", map[string]any{"username": "generated1", "password": initPwd}); respLogin.StatusCode != 200 {
		t.Fatalf("new user could not login with generated password: %d", respLogin.StatusCode)
	}

	// Creating a built-in admin user is allowed (architecture §3.1 role must
	// be an existing enabled role code; UI new-user dialog lists admin too).
	resp, adminCreate := doJSON(app, "POST", "/api/v1/admin/users", adminTok, map[string]any{
		"username": "generatedadmin1", "email": "genadmin1@example.com", "generate_password": true, "role": "admin",
	})
	if resp.StatusCode != 200 {
		t.Fatalf("expected 200 when creating role=admin user, got %d %+v", resp.StatusCode, adminCreate)
	}
	adminPwd, _ := adminCreate["initial_password"].(string)
	if len(adminPwd) != 16 {
		t.Fatalf("expected 16-char initial_password for new admin, got %q", adminPwd)
	}
	if adminCreate["user"].(map[string]any)["role"] != "admin" {
		t.Fatalf("created user should carry role=admin: %+v", adminCreate["user"])
	}
	adminLoginResp, adminLogin := doJSON(app, "POST", "/api/v1/auth/login", "", map[string]any{"username": "generatedadmin1", "password": adminPwd})
	if adminLoginResp.StatusCode != 200 {
		t.Fatalf("new admin could not login with generated password: %d %+v", adminLoginResp.StatusCode, adminLogin)
	}
	if resp, me := doJSON(app, "GET", "/api/v1/auth/me", adminLogin["token"].(string), nil); resp.StatusCode != 200 || len(me["permissions"].([]any)) != 18 {
		t.Fatalf("new admin must have full admin access: %d %+v", resp.StatusCode, me)
	}

	// Custom enabled role can also be assigned on create; a disabled role is
	// rejected with 400.
	if resp, body := doJSON(app, "POST", "/api/v1/admin/roles", adminTok, map[string]any{
		"name": "创建用角色", "permissionCodes": []string{"users:read"},
	}); resp.StatusCode != 200 {
		t.Fatalf("create custom role failed: %d %+v", resp.StatusCode, body)
	}
	_, rolesRes := doJSON(app, "GET", "/api/v1/admin/roles", adminTok, nil)
	var customRoleID, customRoleCode string
	for _, raw := range rolesRes["roles"].([]any) {
		r := raw.(map[string]any)
		if r["name"] == "创建用角色" {
			customRoleID = strconv.FormatUint(uint64(r["id"].(float64)), 10)
			customRoleCode = r["code"].(string)
		}
	}
	if customRoleCode == "" {
		t.Fatalf("custom role not found in list: %+v", rolesRes)
	}
	resp, customCreate := doJSON(app, "POST", "/api/v1/admin/users", adminTok, map[string]any{
		"username": "customroleuser1", "email": "customroleuser1@example.com", "generate_password": true, "role": customRoleCode,
	})
	if resp.StatusCode != 200 || customCreate["user"].(map[string]any)["role"] != customRoleCode {
		t.Fatalf("expected custom role create success, got %d %+v", resp.StatusCode, customCreate)
	}
	_, roleDetail := doJSON(app, "GET", "/api/v1/admin/roles", adminTok, nil)
	for _, raw := range roleDetail["roles"].([]any) {
		r := raw.(map[string]any)
		if r["code"] == customRoleCode {
			customRoleID = strconv.FormatUint(uint64(r["id"].(float64)), 10)
		}
	}
	if resp, body := doJSON(app, "PATCH", "/api/v1/admin/roles/"+customRoleID, adminTok, map[string]any{"name": "停用角色", "status": "disabled"}); resp.StatusCode != 200 {
		t.Fatalf("disable custom role failed: %d %+v", resp.StatusCode, body)
	}
	if resp, body := doJSON(app, "POST", "/api/v1/admin/users", adminTok, map[string]any{
		"username": "disabledroleuser1", "email": "disabledroleuser1@example.com", "generate_password": true, "role": customRoleCode,
	}); resp.StatusCode != 400 {
		t.Fatalf("expected 400 when creating user with disabled role, got %d %+v", resp.StatusCode, body)
	}
}

func TestProductAdminUserProtectionsSearchAndReset(t *testing.T) {
	app, adminTok, _ := newAdminTestApp(t)

	_, meRes := doJSON(app, "GET", "/api/v1/auth/me", adminTok, nil)
	adminID := strconv.FormatUint(uint64(meRes["user"].(map[string]any)["id"].(float64)), 10)

	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/users/"+adminID, adminTok, map[string]any{"status": "disabled"}); resp.StatusCode != 400 {
		t.Fatalf("expected 400 when disabling self/last admin, got %d", resp.StatusCode)
	}

	_, filtered := doJSON(app, "GET", "/api/v1/admin/users?keyword=member&status=active", adminTok, nil)
	if filtered["total"].(float64) != 1 {
		t.Fatalf("expected keyword+status filter to return 1 user, got %+v", filtered)
	}
	memberID := fmt.Sprintf("%.0f", filtered["users"].([]any)[0].(map[string]any)["id"].(float64))

	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/users/"+memberID, adminTok, map[string]any{"new_password": "NewPassword456!"}); resp.StatusCode != 200 {
		t.Fatalf("reset password failed: %d", resp.StatusCode)
	}
	if resp, _ := doJSON(app, "POST", "/api/v1/auth/login", "", map[string]any{"username": "member1", "password": "Password123!"}); resp.StatusCode != 401 {
		t.Fatalf("old password should fail after reset, got %d", resp.StatusCode)
	}
	if resp, _ := doJSON(app, "POST", "/api/v1/auth/login", "", map[string]any{"username": "member1", "password": "NewPassword456!"}); resp.StatusCode != 200 {
		t.Fatalf("new password should succeed after reset, got %d", resp.StatusCode)
	}

	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/users/"+memberID, adminTok, map[string]any{"status": "disabled"}); resp.StatusCode != 200 {
		t.Fatalf("disable member failed: %d", resp.StatusCode)
	}
	_, disabledList := doJSON(app, "GET", "/api/v1/admin/users?status=disabled", adminTok, nil)
	if disabledList["total"].(float64) != 1 {
		t.Fatalf("expected 1 disabled user, got %+v", disabledList)
	}
}

func TestDisabledUserJWTRejectedOnProtectedRoutes(t *testing.T) {
	app, adminTok, userTok := newAdminTestApp(t)
	_, listRes := doJSON(app, "GET", "/api/v1/admin/users?keyword=member1", adminTok, nil)
	memberID := fmt.Sprintf("%.0f", listRes["users"].([]any)[0].(map[string]any)["id"].(float64))
	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/users/"+memberID, adminTok, map[string]any{"status": "disabled"}); resp.StatusCode != 200 {
		t.Fatalf("disable failed: %d", resp.StatusCode)
	}
	if resp, _ := doJSON(app, "GET", "/api/v1/auth/me", userTok, nil); resp.StatusCode != 401 {
		t.Fatalf("expected 401 for disabled user JWT on /auth/me, got %d", resp.StatusCode)
	}
	if resp, _ := doJSON(app, "POST", "/api/v1/meetings/quick", userTok, map[string]any{}); resp.StatusCode != 401 {
		t.Fatalf("expected 401 for disabled user JWT on /meetings/quick, got %d", resp.StatusCode)
	}
}

func memberIDOf(t *testing.T, app *fiber.App, adminTok, keyword string) string {
	t.Helper()
	_, listRes := doJSON(app, "GET", "/api/v1/admin/users?keyword="+keyword, adminTok, nil)
	users := listRes["users"].([]any)
	if len(users) == 0 {
		t.Fatalf("no user found for keyword %q", keyword)
	}
	return fmt.Sprintf("%.0f", users[0].(map[string]any)["id"].(float64))
}

func TestProductAdminUserUpdateEmailAndRole(t *testing.T) {
	app, adminTok, _ := newAdminTestApp(t)
	memberID := memberIDOf(t, app, adminTok, "member1")

	// Happy path: update email + promote role, response carries new values.
	resp, upd := doJSON(app, "PATCH", "/api/v1/admin/users/"+memberID, adminTok, map[string]any{
		"email": "member1.new@example.com", "role": "admin",
	})
	if resp.StatusCode != 200 || upd["status"] != true {
		t.Fatalf("email+role update failed: %d %+v", resp.StatusCode, upd)
	}
	u := upd["user"].(map[string]any)
	if u["email"] != "member1.new@example.com" || u["role"] != "admin" {
		t.Fatalf("response user not updated: %+v", u)
	}

	// Persisted: re-read via keyword search returns the new values.
	_, got := doJSON(app, "GET", "/api/v1/admin/users?keyword=member1", adminTok, nil)
	gu := got["users"].([]any)[0].(map[string]any)
	if gu["email"] != "member1.new@example.com" || gu["role"] != "admin" {
		t.Fatalf("persisted user mismatch: %+v", gu)
	}

	// Demote back to normal user — role='user' must really be persisted
	// (regression guard for struct-zero-value Updates swallowing it).
	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/users/"+memberID, adminTok, map[string]any{"role": "user"}); resp.StatusCode != 200 {
		t.Fatalf("demote failed: %d", resp.StatusCode)
	}
	_, got = doJSON(app, "GET", "/api/v1/admin/users?keyword=member1", adminTok, nil)
	if gu = got["users"].([]any)[0].(map[string]any); gu["role"] != "user" {
		t.Fatalf("demote not persisted: %+v", gu)
	}
}

func TestProductAdminUserUpdateValidationAndAtomicity(t *testing.T) {
	app, adminTok, _ := newAdminTestApp(t)
	memberID := memberIDOf(t, app, adminTok, "member1")
	origEmail := "member@example.com"

	// Invalid role rejected, nothing changed.
	if resp, body := doJSON(app, "PATCH", "/api/v1/admin/users/"+memberID, adminTok, map[string]any{"role": "superuser"}); resp.StatusCode != 400 || body["status"] != false {
		t.Fatalf("invalid role should be 400/status:false, got %d %+v", resp.StatusCode, body)
	}
	// Invalid email rejected.
	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/users/"+memberID, adminTok, map[string]any{"email": "not-an-email"}); resp.StatusCode != 400 {
		t.Fatalf("invalid email should be 400, got %d", resp.StatusCode)
	}
	// Duplicate email (case-different) from another user rejected with 4xx.
	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/users/"+memberID, adminTok, map[string]any{"email": "ROOT@example.com"}); resp.StatusCode < 400 || resp.StatusCode >= 500 {
		t.Fatalf("duplicate email should be 4xx, got %d", resp.StatusCode)
	}
	// Atomicity: one invalid field among valid ones rejects the whole request.
	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/users/"+memberID, adminTok, map[string]any{
		"email": "member1.partial@example.com", "role": "superuser",
	}); resp.StatusCode != 400 {
		t.Fatalf("mixed valid/invalid should be 400, got %d", resp.StatusCode)
	}
	// Empty update object rejected.
	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/users/"+memberID, adminTok, map[string]any{}); resp.StatusCode != 400 {
		t.Fatalf("empty update should be 400, got %d", resp.StatusCode)
	}
	// Malformed JSON rejected.
	if resp, _ := doJSONRaw(app, "PATCH", "/api/v1/admin/users/"+memberID, adminTok, `{"role":`); resp.StatusCode != 400 {
		t.Fatalf("malformed JSON should be 400, got %d", resp.StatusCode)
	}

	// Nothing from the rejected attempts landed.
	_, got := doJSON(app, "GET", "/api/v1/admin/users?keyword=member1", adminTok, nil)
	gu := got["users"].([]any)[0].(map[string]any)
	if gu["email"] != origEmail || gu["role"] != "user" {
		t.Fatalf("rejected requests mutated the user: %+v", gu)
	}

	// Old semantics still work: status + new_password round trip.
	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/users/"+memberID, adminTok, map[string]any{"new_password": "Changed789!xyz"}); resp.StatusCode != 200 {
		t.Fatalf("password reset regressed: %d", resp.StatusCode)
	}
	if resp, _ := doJSON(app, "POST", "/api/v1/auth/login", "", map[string]any{"username": "member1", "password": "Changed789!xyz"}); resp.StatusCode != 200 {
		t.Fatalf("login with new password failed: %d", resp.StatusCode)
	}
}

func TestProductAdminUserSelfProtectionRules(t *testing.T) {
	app, adminTok, _ := newAdminTestApp(t)
	_, meRes := doJSON(app, "GET", "/api/v1/auth/me", adminTok, nil)
	adminID := fmt.Sprintf("%.0f", meRes["user"].(map[string]any)["id"].(float64))

	// Self-demote to 'user' must fail and keep role=admin.
	if resp, body := doJSON(app, "PATCH", "/api/v1/admin/users/"+adminID, adminTok, map[string]any{"role": "user"}); resp.StatusCode != 400 || body["status"] != false {
		t.Fatalf("self-demote should be 400, got %d %+v", resp.StatusCode, body)
	}
	_, got := doJSON(app, "GET", "/api/v1/admin/users?keyword=rootadmin", adminTok, nil)
	if gu := got["users"].([]any)[0].(map[string]any); gu["role"] != "admin" {
		t.Fatalf("self-demote changed role: %+v", gu)
	}

	// Self email change with a valid, unused email is allowed.
	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/users/"+adminID, adminTok, map[string]any{"email": "rootadmin.new@example.com"}); resp.StatusCode != 200 {
		t.Fatalf("self email change rejected: %d", resp.StatusCode)
	}

	// Self-disable still blocked.
	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/users/"+adminID, adminTok, map[string]any{"status": "disabled"}); resp.StatusCode != 400 {
		t.Fatalf("self-disable should be 400, got %d", resp.StatusCode)
	}

	// Unknown target id -> 404.
	if resp, _ := doJSON(app, "PATCH", "/api/v1/admin/users/999999999", adminTok, map[string]any{"role": "user"}); resp.StatusCode != 404 {
		t.Fatalf("unknown user should be 404, got %d", resp.StatusCode)
	}
}

func TestProductAdminUserDelete(t *testing.T) {
	app, adminTok, _ := newAdminTestApp(t)

	// Create a disposable user directly (avoids the register flow) then delete it.
	resp, createRes := doJSON(app, "POST", "/api/v1/admin/users", adminTok, map[string]any{
		"username": "todelete1", "email": "todelete1@example.com", "password": "DeleteMe123!",
	})
	if resp.StatusCode != 200 {
		t.Fatalf("create disposable user failed: %d %+v", resp.StatusCode, createRes)
	}
	targetID := fmt.Sprintf("%.0f", createRes["user"].(map[string]any)["id"].(float64))

	// RBAC: anonymous gets 401/403 and the target survives.
	if resp, _ := doJSONRaw(app, "DELETE", "/api/v1/admin/users/"+targetID, "", ""); resp.StatusCode == 200 || resp.StatusCode == 404 {
		t.Fatalf("anonymous delete should be 401/403, got %d", resp.StatusCode)
	}

	// Nonexistent id -> 404 (also covers repeated deletion).
	if resp, body := doJSON(app, "DELETE", "/api/v1/admin/users/999999999", adminTok, nil); resp.StatusCode != 404 || body["status"] != false {
		t.Fatalf("delete nonexistent should be 404/status:false, got %d %+v", resp.StatusCode, body)
	}
	// Non-numeric id -> 404 per contract.
	if resp, _ := doJSON(app, "DELETE", "/api/v1/admin/users/abc", adminTok, nil); resp.StatusCode != 404 {
		t.Fatalf("delete non-numeric id should be 404, got %d", resp.StatusCode)
	}

	// Self-delete blocked, account survives.
	_, meRes := doJSON(app, "GET", "/api/v1/auth/me", adminTok, nil)
	adminID := fmt.Sprintf("%.0f", meRes["user"].(map[string]any)["id"].(float64))
	if resp, body := doJSON(app, "DELETE", "/api/v1/admin/users/"+adminID, adminTok, nil); resp.StatusCode != 400 || body["status"] != false {
		t.Fatalf("self-delete should be 400, got %d %+v", resp.StatusCode, body)
	}
	if resp, _ := doJSON(app, "GET", "/api/v1/auth/me", adminTok, nil); resp.StatusCode != 200 {
		t.Fatalf("admin account must survive self-delete attempt: %d", resp.StatusCode)
	}

	// Happy path: admin deletes the disposable user.
	if resp, body := doJSON(app, "DELETE", "/api/v1/admin/users/"+targetID, adminTok, nil); resp.StatusCode != 200 || body["status"] != true {
		t.Fatalf("delete failed: %d %+v", resp.StatusCode, body)
	}
	// Repeated delete of the same id -> 404.
	if resp, _ := doJSON(app, "DELETE", "/api/v1/admin/users/"+targetID, adminTok, nil); resp.StatusCode != 404 {
		t.Fatalf("repeated delete should be 404, got %d", resp.StatusCode)
	}

	// Gone from the list.
	_, listRes := doJSON(app, "GET", "/api/v1/admin/users?keyword=todelete1", adminTok, nil)
	if listRes["total"].(float64) != 0 {
		t.Fatalf("deleted user still listed: %+v", listRes)
	}
	// Password login now fails.
	if resp, body := doJSON(app, "POST", "/api/v1/auth/login", "", map[string]any{"username": "todelete1", "password": "DeleteMe123!"}); resp.StatusCode == 200 && body["status"] == true && body["token"] != nil {
		t.Fatalf("deleted user could still login: %d %+v", resp.StatusCode, body)
	}
}

func TestProductAdminUserDeleteForbiddenForNormalUser(t *testing.T) {
	app, adminTok, userTok := newAdminTestApp(t)
	memberID := memberIDOf(t, app, adminTok, "member1")
	if resp, _ := doJSON(app, "DELETE", "/api/v1/admin/users/"+memberID, userTok, nil); resp.StatusCode != 403 {
		t.Fatalf("normal user delete should be 403, got %d", resp.StatusCode)
	}
	if resp, _ := doJSON(app, "GET", "/api/v1/admin/users?keyword=member1", adminTok, nil); resp.StatusCode != 200 {
		t.Fatalf("list after forbidden delete failed: %d", resp.StatusCode)
	}
}
