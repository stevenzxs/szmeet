package controllers

import (
	"fmt"
	"testing"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
)

func registerTimeboxUser(t *testing.T, env *productTestEnv, username string) (string, uint64) {
	t.Helper()
	email := username + "@timebox.invalid"
	_, code := doJSON(env.app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": email})
	resp, reg := doJSON(env.app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": username, "password": "Password123!", "email": email, "email_code": code["dev_code"],
	})
	if resp.StatusCode != 200 {
		t.Fatalf("register %s failed: %d", username, resp.StatusCode)
	}
	user := reg["user"].(map[string]any)
	return reg["token"].(string), uint64(user["id"].(float64))
}

func seedTimeboxMeeting(t *testing.T, env *productTestEnv, roomID, kind string, start time.Time, duration int, status string, hostID uint64) {
	t.Helper()
	mtg := &dbmodels.ScheduledMeeting{
		RoomID: roomID, Title: "timebox", HostUserID: hostID, HostUsername: "host",
		StartTime: start.UTC(), DurationMinutes: duration, Status: status, Kind: kind,
	}
	if err := env.db.Create(mtg).Error; err != nil {
		t.Fatalf("seed meeting %s: %v", roomID, err)
	}
	env.rooms.activeRooms[roomID] = true
}

func TestProductJoinRejectsCredentialAfterScheduledDeadline(t *testing.T) {
	now := time.Now().UTC().Truncate(time.Second)
	for i, tc := range []struct {
		name     string
		kind     string
		start    time.Time
		duration int
		want     int
	}{
		{name: "scheduled past end", kind: dbmodels.MeetingKindScheduled, start: now.Add(-2 * time.Minute), duration: 1, want: 400},
		{name: "scheduled within window", kind: dbmodels.MeetingKindScheduled, start: now.Add(-10 * time.Second), duration: 5, want: 200},
		{name: "quick row not time-boxed", kind: dbmodels.MeetingKindQuick, start: now.Add(-2 * time.Hour), duration: 60, want: 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			env := newProductControllerTestApp(t)
			tok, id := registerTimeboxUser(t, env, fmt.Sprintf("tbuser%d", i))
			roomID := fmt.Sprintf("91%07d", i)
			seedTimeboxMeeting(t, env, roomID, tc.kind, tc.start, tc.duration, dbmodels.MeetingStatusActive, id)

			resp, body := doJSON(env.app, "POST", "/api/v1/meetings/join", tok, map[string]any{"room_id": roomID})
			if resp.StatusCode != tc.want {
				t.Fatalf("join status=%d want=%d statusField=%v hasToken=%v", resp.StatusCode, tc.want, body["status"], body["token"] != nil)
			}
			if tc.want != 200 {
				if _, hasToken := body["token"]; hasToken {
					t.Fatal("expired scheduled meeting must not issue a join credential")
				}
				if body["status"] != false {
					t.Fatalf("expected status=false, got %v", body["status"])
				}
			} else if body["token"] == nil {
				t.Fatal("expected a join credential within the active window")
			}
		})
	}
}

func TestProductJoinDoesNotRecreateInactiveQuickMeeting(t *testing.T) {
	env := newProductControllerTestApp(t)
	token, hostID := registerTimeboxUser(t, env, "quicktimeout")
	const roomID = "910000010"
	seedTimeboxMeeting(t, env, roomID, dbmodels.MeetingKindQuick, time.Now(), 60, dbmodels.MeetingStatusActive, hostID)
	if err := env.db.Model(&dbmodels.ScheduledMeeting{}).Where("room_id = ?", roomID).Update("room_sid", "original-session").Error; err != nil {
		t.Fatalf("seed room SID: %v", err)
	}
	// LiveKit has closed the room and NATS no longer reports it as active,
	// but the asynchronous cleanup has not marked the meeting row ended yet.
	delete(env.rooms.activeRooms, roomID)

	response, body := doJSON(env.app, "POST", "/api/v1/meetings/join", token, map[string]any{"room_id": roomID})
	if response.StatusCode != 404 || body["token"] != nil || env.rooms.createCalls != 0 {
		t.Fatalf("join must reject without creating a room: status=%d, hasToken=%v, room creations=%d", response.StatusCode, body["token"] != nil, env.rooms.createCalls)
	}

	if err := env.scheduleModel.MarkEnded(t.Context(), roomID); err != nil {
		t.Fatalf("mark meeting ended: %v", err)
	}
	response, body = doJSON(env.app, "POST", "/api/v1/meetings/join", token, map[string]any{"room_id": roomID})
	if response.StatusCode != 400 || body["token"] != nil || env.rooms.createCalls != 0 {
		t.Fatalf("join after cleanup must reject without creating a room: status=%d, hasToken=%v, room creations=%d", response.StatusCode, body["token"] != nil, env.rooms.createCalls)
	}
}
