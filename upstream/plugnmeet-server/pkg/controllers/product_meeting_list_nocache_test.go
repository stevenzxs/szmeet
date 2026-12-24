package controllers

import (
	"fmt"
	"testing"
	"time"
)

// mustRegister registers a user through the real HTTP flow and returns its
// bearer token. The first registered user in a fresh test DB becomes admin.
func mustRegister(t *testing.T, env *productTestEnv, username, email string) string {
	t.Helper()
	_, codeRes := doJSON(env.app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": email})
	resp, regRes := doJSON(env.app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": username, "password": "Password123!", "email": email, "email_code": codeRes["dev_code"],
	})
	if resp.StatusCode != 200 || regRes["status"] != true {
		t.Fatalf("register %s failed: %d %+v", username, resp.StatusCode, regRes)
	}
	token, ok := regRes["token"].(string)
	if !ok || token == "" {
		t.Fatalf("register %s returned no token: %+v", username, regRes)
	}
	return token
}

func mustSchedule(t *testing.T, env *productTestEnv, token, title string) (int, string) {
	t.Helper()
	start := time.Now().Add(time.Hour).UTC().Format(time.RFC3339)
	resp, res := doJSON(env.app, "POST", "/api/v1/meetings/schedule", token, map[string]any{
		"title": title, "start_time": start, "duration_minutes": 45,
	})
	if resp.StatusCode != 200 || res["status"] != true {
		t.Fatalf("schedule %s failed: %d %+v", title, resp.StatusCode, res)
	}
	meeting := res["meeting"].(map[string]any)
	return int(meeting["id"].(float64)), meeting["room_id"].(string)
}

func meetingRoomIDs(t *testing.T, res map[string]any) []string {
	t.Helper()
	raw, ok := res["meetings"].([]any)
	if !ok {
		t.Fatalf("expected meetings array, got %+v", res)
	}
	ids := make([]string, 0, len(raw))
	for _, item := range raw {
		m, ok := item.(map[string]any)
		if !ok {
			t.Fatalf("unexpected meeting item: %+v", item)
		}
		ids = append(ids, m["room_id"].(string))
	}
	return ids
}

func containsString(list []string, want string) bool {
	for _, v := range list {
		if v == want {
			return true
		}
	}
	return false
}

func findMeetingByRoomID(t *testing.T, res map[string]any, roomID string) map[string]any {
	t.Helper()
	raw, ok := res["meetings"].([]any)
	if !ok {
		t.Fatalf("expected meetings array, got %+v", res)
	}
	for _, item := range raw {
		m := item.(map[string]any)
		if m["room_id"] == roomID {
			return m
		}
	}
	return nil
}

const wantCacheControl = "no-store, no-cache, must-revalidate"

func TestMeetingListEndpointsSendNoStoreHeaders(t *testing.T) {
	env := newProductControllerTestApp(t)
	adminTok := mustRegister(t, env, "adminuser", "adminuser@example.com")
	userTok := mustRegister(t, env, "plainuser", "plainuser@example.com")
	_, adminRoom := mustSchedule(t, env, adminTok, "管理端预定会")
	_, userRoom := mustSchedule(t, env, userTok, "用户预定会")

	endpoints := []struct {
		name  string
		path  string
		token string
	}{
		{"user scheduled", "/api/v1/meetings/scheduled", userTok},
		{"user history", "/api/v1/meetings/history", userTok},
		{"admin scheduled", "/api/v1/admin/meetings/scheduled", adminTok},
		{"admin history", "/api/v1/admin/meetings/history", adminTok},
	}
	for _, ep := range endpoints {
		resp, body := doJSON(env.app, "GET", ep.path, ep.token, nil)
		if resp.StatusCode != 200 || body["status"] != true {
			t.Fatalf("%s: expected 200 with status=true, got %d %+v", ep.name, resp.StatusCode, body)
		}
		if got := resp.Header.Get("Cache-Control"); got != wantCacheControl {
			t.Fatalf("%s: Cache-Control = %q, want %q", ep.name, got, wantCacheControl)
		}
		if got := resp.Header.Get("Pragma"); got != "no-cache" {
			t.Fatalf("%s: Pragma = %q, want no-cache", ep.name, got)
		}
		if _, ok := body["meetings"].([]any); !ok {
			t.Fatalf("%s: expected meetings array in body, got %+v", ep.name, body)
		}
	}

	// Each list must actually serve the freshly seeded meetings.
	if _, body := doJSON(env.app, "GET", "/api/v1/meetings/scheduled", userTok, nil); !containsString(meetingRoomIDs(t, body), userRoom) {
		t.Fatalf("user scheduled list must contain own meeting %s", userRoom)
	}
	if _, body := doJSON(env.app, "GET", "/api/v1/admin/meetings/scheduled", adminTok, nil); !containsString(meetingRoomIDs(t, body), userRoom) || !containsString(meetingRoomIDs(t, body), adminRoom) {
		t.Fatalf("admin scheduled list must contain both meetings, got %v", meetingRoomIDs(t, body))
	}

	// Auth behavior must not regress: no token -> 401, user token on admin routes -> 403.
	for _, ep := range endpoints {
		if resp, _ := doJSON(env.app, "GET", ep.path, "", nil); resp.StatusCode != 401 {
			t.Fatalf("%s without token: expected 401, got %d", ep.name, resp.StatusCode)
		}
	}
	for _, path := range []string{"/api/v1/admin/meetings/scheduled", "/api/v1/admin/meetings/history"} {
		if resp, _ := doJSON(env.app, "GET", path, userTok, nil); resp.StatusCode != 403 {
			t.Fatalf("user token %s: expected 403, got %d", path, resp.StatusCode)
		}
	}
}

func TestUserCancelReflectsImmediatelyInLists(t *testing.T) {
	env := newProductControllerTestApp(t)
	adminTok := mustRegister(t, env, "adminuser", "adminuser@example.com")
	userTok := mustRegister(t, env, "plainuser", "plainuser@example.com")
	meetingID, roomID := mustSchedule(t, env, userTok, "取消联动用户视角")

	resp, _ := doJSON(env.app, "DELETE", fmt.Sprintf("/api/v1/meetings/scheduled/%d", meetingID), userTok, nil)
	if resp.StatusCode != 200 {
		t.Fatalf("user cancel failed: %d", resp.StatusCode)
	}

	resp, scheduled := doJSON(env.app, "GET", "/api/v1/meetings/scheduled", userTok, nil)
	if resp.StatusCode != 200 {
		t.Fatalf("user scheduled list after cancel: %d", resp.StatusCode)
	}
	if containsString(meetingRoomIDs(t, scheduled), roomID) {
		t.Fatalf("cancelled meeting %s must disappear from user scheduled list immediately", roomID)
	}

	resp, history := doJSON(env.app, "GET", "/api/v1/meetings/history", userTok, nil)
	if resp.StatusCode != 200 {
		t.Fatalf("user history after cancel: %d", resp.StatusCode)
	}
	item := findMeetingByRoomID(t, history, roomID)
	if item == nil {
		t.Fatalf("cancelled meeting %s must appear in user history immediately, got %v", roomID, meetingRoomIDs(t, history))
	}
	if item["status"] != "cancelled" {
		t.Fatalf("history status = %v, want cancelled", item["status"])
	}

	resp, adminScheduled := doJSON(env.app, "GET", "/api/v1/admin/meetings/scheduled", adminTok, nil)
	if resp.StatusCode != 200 {
		t.Fatalf("admin scheduled list after cancel: %d", resp.StatusCode)
	}
	if containsString(meetingRoomIDs(t, adminScheduled), roomID) {
		t.Fatalf("cancelled meeting %s must disappear from admin scheduled list immediately", roomID)
	}
}

func TestAdminCancelReflectsImmediatelyInUserLists(t *testing.T) {
	env := newProductControllerTestApp(t)
	adminTok := mustRegister(t, env, "adminuser", "adminuser@example.com")
	userTok := mustRegister(t, env, "plainuser", "plainuser@example.com")
	meetingID, roomID := mustSchedule(t, env, userTok, "管理员代取消联动")

	resp, _ := doJSON(env.app, "DELETE", fmt.Sprintf("/api/v1/admin/meetings/scheduled/%d", meetingID), adminTok, nil)
	if resp.StatusCode != 200 {
		t.Fatalf("admin cancel failed: %d", resp.StatusCode)
	}

	resp, scheduled := doJSON(env.app, "GET", "/api/v1/meetings/scheduled", userTok, nil)
	if resp.StatusCode != 200 {
		t.Fatalf("user scheduled list after admin cancel: %d", resp.StatusCode)
	}
	if containsString(meetingRoomIDs(t, scheduled), roomID) {
		t.Fatalf("meeting %s cancelled by admin must disappear from owner scheduled list immediately", roomID)
	}

	resp, history := doJSON(env.app, "GET", "/api/v1/meetings/history", userTok, nil)
	if resp.StatusCode != 200 {
		t.Fatalf("user history after admin cancel: %d", resp.StatusCode)
	}
	item := findMeetingByRoomID(t, history, roomID)
	if item == nil {
		t.Fatalf("meeting %s cancelled by admin must appear in owner history immediately, got %v", roomID, meetingRoomIDs(t, history))
	}
	if item["status"] != "cancelled" {
		t.Fatalf("history status = %v, want cancelled", item["status"])
	}

	// A normal user must not be able to cancel another user's meeting (403 stays).
	otherTok := mustRegister(t, env, "otheruser", "otheruser@example.com")
	meetingID2, roomID2 := mustSchedule(t, env, userTok, "他人会议不可取消")
	if resp, body := doJSON(env.app, "DELETE", fmt.Sprintf("/api/v1/meetings/scheduled/%d", meetingID2), otherTok, nil); resp.StatusCode != 403 || body["status"] != false {
		t.Fatalf("cross-user cancel: expected 403, got %d %+v", resp.StatusCode, body)
	}
	resp, scheduled2 := doJSON(env.app, "GET", "/api/v1/meetings/scheduled", userTok, nil)
	if resp.StatusCode != 200 || !containsString(meetingRoomIDs(t, scheduled2), roomID2) {
		t.Fatalf("forbidden cancel must not remove the meeting from the owner list: %d %+v", resp.StatusCode, scheduled2)
	}
}
