package controllers

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
)

type fakeRecordingIssuer struct {
	tokens map[string]string
}

type fakeAdminRoomEnder struct {
	status bool
	msg    string
	code   plugnmeet.StatusCode
}

func (f *fakeAdminRoomEnder) EndRoom(_ context.Context, _ *plugnmeet.RoomEndReq) (bool, string, plugnmeet.StatusCode) {
	return f.status, f.msg, f.code
}

func (f *fakeRecordingIssuer) GetDownloadToken(r *plugnmeet.GetDownloadTokenReq) (string, error) {
	return f.tokens[r.RecordId], nil
}

func TestAdminCancelActiveMeetingDoesNotCancelWhenRoomEndFails(t *testing.T) {
	env := newProductControllerTestApp(t)
	_, code := doJSON(env.app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "endfail@example.com"})
	_, registered := doJSON(env.app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": "endfail", "password": "Password123!", "email": "endfail@example.com", "email_code": code["dev_code"],
	})
	adminToken := registered["token"].(string)
	start := time.Now().Add(time.Hour).UTC().Format(time.RFC3339)
	_, scheduled := doJSON(env.app, "POST", "/api/v1/meetings/schedule", adminToken, map[string]any{
		"title": "房间结束失败", "start_time": start, "duration_minutes": 45,
	})
	meetingID := int(scheduled["meeting"].(map[string]any)["id"].(float64))
	meeting := scheduled["meeting"].(map[string]any)
	roomID := meeting["room_id"].(string)
	if err := env.db.Model(&dbmodels.ScheduledMeeting{}).Where("id = ?", meetingID).Update("status", dbmodels.MeetingStatusActive).Error; err != nil {
		t.Fatalf("mark meeting active: %v", err)
	}
	env.rooms.activeRooms[roomID] = true
	env.adminMeetCtrl.roomEnder = &fakeAdminRoomEnder{status: false, msg: "room still has users", code: plugnmeet.StatusCode_INTERNAL_SERVER_ERROR}

	resp, body := doJSON(env.app, "DELETE", fmt.Sprintf("/api/v1/admin/meetings/scheduled/%d", meetingID), adminToken, nil)
	if resp.StatusCode != 500 || body["status"] != false {
		t.Fatalf("expected failed cancellation when room end fails, got %d %+v", resp.StatusCode, body)
	}
	var stored dbmodels.ScheduledMeeting
	if err := env.db.First(&stored, meetingID).Error; err != nil {
		t.Fatalf("load meeting: %v", err)
	}
	if stored.Status != dbmodels.MeetingStatusActive {
		t.Fatalf("meeting must remain active when room ending fails, got %q", stored.Status)
	}
}

func TestProductAdminMeetingRBACAndRecordingDownload(t *testing.T) {
	env := newProductControllerTestApp(t)
	app := env.app
	_, c1 := doJSON(app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "adm@example.com"})
	_, r1 := doJSON(app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": "adminm", "password": "Password123!", "email": "adm@example.com", "email_code": c1["dev_code"],
	})
	adminTok := r1["token"].(string)
	_, c2 := doJSON(app, "POST", "/api/v1/auth/email-code", "", map[string]any{"email": "usr@example.com"})
	_, r2 := doJSON(app, "POST", "/api/v1/auth/register", "", map[string]any{
		"username": "usrm", "password": "Password123!", "email": "usr@example.com", "email_code": c2["dev_code"],
	})
	userTok := r2["token"].(string)

	start := time.Now().Add(time.Hour).UTC().Format(time.RFC3339)
	_, sch := doJSON(app, "POST", "/api/v1/meetings/schedule", adminTok, map[string]any{
		"title": "后台预定会", "start_time": start, "duration_minutes": 45,
	})
	meetingID := int(sch["meeting"].(map[string]any)["id"].(float64))
	roomID := sch["meeting"].(map[string]any)["room_id"].(string)

	for _, tc := range []struct{ method, path string }{
		{"GET", "/api/v1/admin/meetings/scheduled"},
		{"DELETE", "/api/v1/admin/meetings/scheduled/1"},
		{"GET", "/api/v1/admin/meetings/history"},
		{"GET", "/api/v1/admin/meetings/" + roomID + "/recording-download"},
	} {
		if resp, _ := doJSON(app, tc.method, tc.path, userTok, nil); resp.StatusCode != 403 {
			t.Fatalf("expected 403 for normal user %s %s, got %d", tc.method, tc.path, resp.StatusCode)
		}
	}

	resp, schedRes := doJSON(app, "GET", "/api/v1/admin/meetings/scheduled", adminTok, nil)
	if resp.StatusCode != 200 || len(schedRes["meetings"].([]any)) != 1 {
		t.Fatalf("admin scheduled list failed: %d %+v", resp.StatusCode, schedRes)
	}
	first := schedRes["meetings"].([]any)[0].(map[string]any)
	if !strings.Contains(first["meeting_link"].(string), roomID) {
		t.Fatalf("expected meeting_link to contain roomID: %+v", first)
	}

	if resp, _ := doJSON(app, "GET", "/api/v1/admin/meetings/"+roomID+"/recording-download", adminTok, nil); resp.StatusCode != 404 {
		t.Fatalf("expected 404 when no recording exists, got %d", resp.StatusCode)
	}

	// Insert an unpublished recording first (must still be 404), then a published one.
	if err := env.db.Table((&dbmodels.Recording{}).TableName()).Create(map[string]any{
		"record_id": "rec-draft", "room_id": roomID, "file_path": "rec/draft.mp4", "published": 0,
	}).Error; err != nil {
		t.Fatalf("insert draft recording: %v", err)
	}
	if resp, _ := doJSON(app, "GET", "/api/v1/admin/meetings/"+roomID+"/recording-download", adminTok, nil); resp.StatusCode != 404 {
		t.Fatalf("expected 404 for unpublished recording, got %d", resp.StatusCode)
	}
	if err := env.db.Table((&dbmodels.Recording{}).TableName()).Create(map[string]any{
		"record_id": "rec-pub", "room_id": roomID, "file_path": "rec/final.mp4", "published": 1,
	}).Error; err != nil {
		t.Fatalf("insert published recording: %v", err)
	}
	env.recordings.tokens["rec-pub"] = "signed-download-token"
	env.recordings.tokens["rec-other"] = "other-room-token"
	if err := env.db.Table((&dbmodels.Recording{}).TableName()).Create(map[string]any{
		"record_id": "rec-other", "room_id": "999999999", "file_path": "rec/other.mp4", "published": 1,
	}).Error; err != nil {
		t.Fatalf("insert other recording: %v", err)
	}

	resp, dlRes := doJSON(app, "GET", "/api/v1/admin/meetings/"+roomID+"/recording-download", adminTok, nil)
	if resp.StatusCode != 200 || !strings.Contains(dlRes["download_url"].(string), "signed-download-token") {
		t.Fatalf("expected signed download URL, got %d %+v", resp.StatusCode, dlRes)
	}
	if strings.Contains(dlRes["download_url"].(string), "other-room-token") {
		t.Fatal("must not issue token for another room's recording")
	}

	resp, endRes := doJSON(app, "DELETE", fmt.Sprintf("/api/v1/admin/meetings/scheduled/%d", meetingID), adminTok, nil)
	if resp.StatusCode != 200 || endRes["status"] != true {
		t.Fatalf("admin cancel failed: %d %+v", resp.StatusCode, endRes)
	}
	var mtg dbmodels.ScheduledMeeting
	if err := env.db.First(&mtg, meetingID).Error; err != nil || mtg.Status != dbmodels.MeetingStatusCancelled {
		t.Fatalf("expected cancelled meeting, got %+v err=%v", mtg, err)
	}
}
