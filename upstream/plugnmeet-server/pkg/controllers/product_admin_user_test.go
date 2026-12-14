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
	app, _, _ := newProductControllerTestApp(t)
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

	if resp, _ := doJSON(app, "POST", "/api/v1/admin/users", adminTok, map[string]any{
		"username": "generated1", "email": "gen1@example.com", "generate_password": true, "role": "admin",
	}); resp.StatusCode != 400 {
		t.Fatalf("expected 400 when requesting role=admin, got %d", resp.StatusCode)
	}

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
		t.Fatalf("admin create must only create normal users: %+v", createRes["user"])
	}
	if respLogin, _ := doJSON(app, "POST", "/api/v1/auth/login", "", map[string]any{"username": "generated1", "password": initPwd}); respLogin.StatusCode != 200 {
		t.Fatalf("new user could not login with generated password: %d", respLogin.StatusCode)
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
