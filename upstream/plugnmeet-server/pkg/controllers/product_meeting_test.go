package controllers

import (
	"strconv"
	"testing"
	"time"

	"github.com/mynaparrot/plugnmeet-protocol/auth"
)

func TestProductScheduledHostStartsInactiveRoom(t *testing.T) {
	env := newProductControllerTestApp(t)
	app, rooms := env.app, env.rooms
	_, c1 := doJSON(app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "sh@example.com"})
	_, r1 := doJSON(app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": "starthost", "password": "Password123!", "email": "sh@example.com", "email_code": c1["dev_code"],
	})
	hostTok := r1["token"].(string)
	_, c2 := doJSON(app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "sg@example.com"})
	_, r2 := doJSON(app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": "startguest", "password": "Password123!", "email": "sg@example.com", "email_code": c2["dev_code"],
	})
	guestTok := r2["token"].(string)

	start := time.Now().Add(time.Hour).UTC().Format(time.RFC3339)
	resp, sch := doJSON(app, "POST", "/api/v1/meetings/schedule", hostTok, map[string]any{
		"title": "未开始评审会", "start_time": start, "duration_minutes": 60, "password": "pw-123",
	})
	if resp.StatusCode != 200 {
		t.Fatalf("schedule failed: %d %+v", resp.StatusCode, sch)
	}
	roomID := sch["meeting"].(map[string]any)["room_id"].(string)
	hostKey := sch["host_key"].(string)

	// Guest with valid password cannot start an inactive scheduled room.
	if resp, _ := doJSON(app, "POST", "/api/v1/meetings/join", guestTok, map[string]any{"room_id": roomID, "password": "pw-123"}); resp.StatusCode != 404 {
		t.Fatalf("expected 404 for guest joining inactive scheduled room, got %d", resp.StatusCode)
	}
	// Host key starts the room and grants admin.
	resp, hostRes := doJSON(app, "POST", "/api/v1/meetings/join", hostTok, map[string]any{"room_id": roomID, "host_key": hostKey})
	if resp.StatusCode != 200 {
		t.Fatalf("host start scheduled room failed: %d %+v", resp.StatusCode, hostRes)
	}
	if !rooms.activeRooms[roomID] {
		t.Fatal("expected host join to create the LiveKit room")
	}
	// Guest with password can now join as non-admin.
	resp, guestRes := doJSON(app, "POST", "/api/v1/meetings/join", guestTok, map[string]any{"room_id": roomID, "password": "pw-123"})
	if resp.StatusCode != 200 {
		t.Fatalf("guest join after host start failed: %d %+v", resp.StatusCode, guestRes)
	}
}

func TestProductJoinAuthPasswordHostKeyAndCancel(t *testing.T) {
	env := newProductControllerTestApp(t)
	app, appCfg, rooms := env.app, env.cfg, env.rooms
	_, c1 := doJSON(app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "h@example.com"})
	_, r1 := doJSON(app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": "hostuser", "password": "Password123!", "email": "h@example.com", "email_code": c1["dev_code"],
	})
	hostTok := r1["token"].(string)
	_, c2 := doJSON(app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "g@example.com"})
	_, r2 := doJSON(app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": "guestuser", "password": "Password123!", "email": "g@example.com", "email_code": c2["dev_code"],
	})
	guestTok := r2["token"].(string)

	start := time.Now().Add(time.Hour).UTC().Format(time.RFC3339)
	resp, sch := doJSON(app, "POST", "/api/v1/meetings/schedule", hostTok, map[string]any{
		"title": "加密评审会", "start_time": start, "duration_minutes": 60, "password": "secret-pw",
	})
	if resp.StatusCode != 200 {
		t.Fatalf("schedule failed: %d %+v", resp.StatusCode, sch)
	}
	roomID := sch["meeting"].(map[string]any)["room_id"].(string)
	hostKey := sch["host_key"].(string)
	rooms.activeRooms[roomID] = true

	if resp, _ := doJSON(app, "POST", "/api/v1/meetings/join", guestTok, map[string]any{"room_id": roomID}); resp.StatusCode != 403 {
		t.Fatalf("expected 403 without password, got %d", resp.StatusCode)
	}
	if resp, _ := doJSON(app, "POST", "/api/v1/meetings/join", guestTok, map[string]any{"room_id": roomID, "password": "wrong"}); resp.StatusCode != 403 {
		t.Fatalf("expected 403 with wrong password, got %d", resp.StatusCode)
	}
	resp, okRes := doJSON(app, "POST", "/api/v1/meetings/join", guestTok, map[string]any{"room_id": roomID, "password": "secret-pw"})
	if resp.StatusCode != 200 {
		t.Fatalf("join with correct password failed: %d %+v", resp.StatusCode, okRes)
	}
	claims, _ := auth.VerifyPlugNmeetAccessToken(appCfg.Client.ApiKey, appCfg.Client.Secret, okRes["token"].(string), 0)
	if claims.IsAdmin {
		t.Fatal("guest with password must not be room admin")
	}

	if resp, _ := doJSON(app, "POST", "/api/v1/meetings/join", guestTok, map[string]any{"room_id": roomID, "host_key": "WRON-KEY1-XXXX-YYYY"}); resp.StatusCode != 403 {
		t.Fatalf("expected 403 with wrong host key, got %d", resp.StatusCode)
	}
	resp, hostRes := doJSON(app, "POST", "/api/v1/meetings/join", guestTok, map[string]any{"room_id": roomID, "host_key": hostKey})
	if resp.StatusCode != 200 {
		t.Fatalf("join with host key failed: %d %+v", resp.StatusCode, hostRes)
	}
	hostClaims, _ := auth.VerifyPlugNmeetAccessToken(appCfg.Client.ApiKey, appCfg.Client.Secret, hostRes["token"].(string), 0)
	if !hostClaims.IsAdmin {
		t.Fatal("valid host key must grant room admin")
	}

	_, info := doJSON(app, "GET", "/api/v1/meetings/"+roomID+"/invite-info", guestTok, nil)
	if info["has_password"] != true || info["is_host"] != false {
		t.Fatalf("unexpected invite-info for guest: %+v", info)
	}

	resp, cancelRes := doJSON(app, "POST", "/api/v1/meetings/schedule", hostTok, map[string]any{
		"title": "待取消", "start_time": start, "duration_minutes": 30,
	})
	cancelID := int(cancelRes["meeting"].(map[string]any)["id"].(float64))
	cancelRoom := cancelRes["meeting"].(map[string]any)["room_id"].(string)
	rooms.activeRooms[cancelRoom] = true
	doJSON(app, "DELETE", "/api/v1/meetings/scheduled/"+strconv.Itoa(cancelID), hostTok, nil)
	if resp, _ := doJSON(app, "POST", "/api/v1/meetings/join", guestTok, map[string]any{"room_id": cancelRoom}); resp.StatusCode != 400 {
		t.Fatalf("expected 400 joining cancelled meeting, got %d", resp.StatusCode)
	}
}
