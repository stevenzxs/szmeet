package controllers

import (
	"fmt"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
)

// mustScheduleN schedules n meetings for the token owner with sequential
// start times and returns their room IDs in creation order.
func mustScheduleN(t *testing.T, env *productTestEnv, token string, n int, titlePrefix string) []string {
	t.Helper()
	roomIDs := make([]string, 0, n)
	for i := 0; i < n; i++ {
		start := time.Now().Add(time.Duration(i+1) * time.Hour).UTC().Format(time.RFC3339)
		resp, res := doJSON(env.app, "POST", "/api/v1/meetings/schedule", token, map[string]any{
			"title": fmt.Sprintf("%s-%02d", titlePrefix, i), "start_time": start, "duration_minutes": 45,
		})
		if resp.StatusCode != 200 || res["status"] != true {
			t.Fatalf("schedule %s-%02d failed: %d %+v", titlePrefix, i, resp.StatusCode, res)
		}
		roomIDs = append(roomIDs, res["meeting"].(map[string]any)["room_id"].(string))
	}
	return roomIDs
}

func numberField(t *testing.T, body map[string]any, key string) float64 {
	t.Helper()
	v, ok := body[key].(float64)
	if !ok {
		t.Fatalf("response missing numeric field %q: %+v", key, body)
	}
	return v
}

func TestScheduledListPaginationContract(t *testing.T) {
	env := newProductControllerTestApp(t)
	// Admin scheduled list honors the same pagination shape. The first
	// registered user in a fresh DB becomes admin.
	adminTok := mustRegister(t, env, "pagefirst", "pagefirst@example.com")
	userTok := mustRegister(t, env, "pageuser", "pageuser@example.com")
	mustScheduleN(t, env, userTok, 12, "分页会议")

	// Paged request: page_size honored, total is the real filtered total.
	resp, body := doJSON(env.app, "GET", "/api/v1/meetings/scheduled?page=1&page_size=10", userTok, nil)
	if resp.StatusCode != 200 {
		t.Fatalf("paged scheduled list: %d %+v", resp.StatusCode, body)
	}
	if got := numberField(t, body, "total"); got != 12 {
		t.Fatalf("total = %v, want 12", got)
	}
	if got := numberField(t, body, "page"); got != 1 {
		t.Fatalf("page = %v, want 1", got)
	}
	if got := numberField(t, body, "page_size"); got != 10 {
		t.Fatalf("page_size = %v, want 10", got)
	}
	if got := len(body["meetings"].([]any)); got != 10 {
		t.Fatalf("len(meetings) = %d, want 10", got)
	}

	// Second page gets the remaining 2.
	_, body = doJSON(env.app, "GET", "/api/v1/meetings/scheduled?page=2&page_size=10", userTok, nil)
	if got := len(body["meetings"].([]any)); got != 2 {
		t.Fatalf("page 2 len = %d, want 2", got)
	}
	if got := numberField(t, body, "page"); got != 2 {
		t.Fatalf("page = %v, want 2", got)
	}

	// Out-of-range page clamps to the last page and reports it.
	_, body = doJSON(env.app, "GET", "/api/v1/meetings/scheduled?page=99&page_size=10", userTok, nil)
	if got := numberField(t, body, "page"); got != 2 {
		t.Fatalf("clamped page = %v, want 2", got)
	}
	if got := len(body["meetings"].([]any)); got != 2 {
		t.Fatalf("clamped page len = %d, want 2", got)
	}

	// page < 1 normalizes to 1.
	_, body = doJSON(env.app, "GET", "/api/v1/meetings/scheduled?page=0&page_size=5", userTok, nil)
	if got := numberField(t, body, "page"); got != 1 {
		t.Fatalf("normalized page = %v, want 1", got)
	}

	// Unpaged keeps backward compatibility: full list, total=12, page=1,
	// page_size equals the returned count.
	_, body = doJSON(env.app, "GET", "/api/v1/meetings/scheduled", userTok, nil)
	if got := len(body["meetings"].([]any)); got != 12 {
		t.Fatalf("unpaged len = %d, want 12", got)
	}
	if got := numberField(t, body, "total"); got != 12 {
		t.Fatalf("unpaged total = %v, want 12", got)
	}
	if got := numberField(t, body, "page"); got != 1 {
		t.Fatalf("unpaged page = %v, want 1", got)
	}
	if got := numberField(t, body, "page_size"); got != 12 {
		t.Fatalf("unpaged page_size = %v, want 12", got)
	}

	resp, body = doJSON(env.app, "GET", "/api/v1/admin/meetings/scheduled?page_size=5", adminTok, nil)
	if resp.StatusCode != 200 || numberField(t, body, "total") != 12 || numberField(t, body, "page_size") != 5 {
		t.Fatalf("admin paged scheduled: %d %+v", resp.StatusCode, body)
	}
}

func TestScheduledListKeywordAndStatusFilters(t *testing.T) {
	env := newProductControllerTestApp(t)
	userTok := mustRegister(t, env, "filtuser", "filtuser@example.com")
	roomIDs := mustScheduleN(t, env, userTok, 5, "筛选会议")

	// keyword on title.
	_, body := doJSON(env.app, "GET", "/api/v1/meetings/scheduled?keyword="+url.QueryEscape("筛选会议-03"), userTok, nil)
	if got := numberField(t, body, "total"); got != 1 {
		t.Fatalf("keyword total = %v, want 1", got)
	}
	// keyword on room_id.
	_, body = doJSON(env.app, "GET", "/api/v1/meetings/scheduled?keyword="+roomIDs[0], userTok, nil)
	if got := numberField(t, body, "total"); got != 1 {
		t.Fatalf("room_id keyword total = %v, want 1", got)
	}

	// Cancel one meeting: default/upcoming/all subsets exclude it, ended
	// subset includes it.
	meetingID, _ := mustSchedule(t, env, userTok, "将被取消")
	resp, _ := doJSON(env.app, "DELETE", fmt.Sprintf("/api/v1/meetings/scheduled/%d", meetingID), userTok, nil)
	if resp.StatusCode != 200 {
		t.Fatalf("cancel failed: %d", resp.StatusCode)
	}
	_, body = doJSON(env.app, "GET", "/api/v1/meetings/scheduled?status=ended", userTok, nil)
	if got := numberField(t, body, "total"); got != 1 {
		t.Fatalf("status=ended total = %v, want 1", got)
	}
	for _, st := range []string{"upcoming", "all"} {
		_, body = doJSON(env.app, "GET", "/api/v1/meetings/scheduled?status="+st, userTok, nil)
		if got := numberField(t, body, "total"); got != 5 {
			t.Fatalf("status=%s total = %v, want 5", st, got)
		}
	}
}

func TestQuickMeetingAppearsInHistoryButNotScheduled(t *testing.T) {
	env := newProductControllerTestApp(t)
	// First registration becomes admin; quick meetings belong to a normal user.
	adminTok := mustRegister(t, env, "quickadmin", "quickadmin@example.com")
	userTok := mustRegister(t, env, "quickuser", "quickuser@example.com")

	resp, quick := doJSON(env.app, "POST", "/api/v1/meetings/quick", userTok, map[string]any{"title": "我的快速会议"})
	if resp.StatusCode != 200 || quick["status"] != true {
		t.Fatalf("quick meeting failed: %d %+v", resp.StatusCode, quick)
	}
	roomID := quick["room_id"].(string)

	// Quick meetings never appear in the scheduled list.
	_, body := doJSON(env.app, "GET", "/api/v1/meetings/scheduled", userTok, nil)
	if containsString(meetingRoomIDs(t, body), roomID) {
		t.Fatalf("quick meeting %s must not appear in scheduled list", roomID)
	}
	// ...including the admin scheduled list.
	_, body = doJSON(env.app, "GET", "/api/v1/admin/meetings/scheduled", adminTok, nil)
	if containsString(meetingRoomIDs(t, body), roomID) {
		t.Fatalf("quick meeting %s must not appear in admin scheduled list", roomID)
	}

	// While active it already shows up in history (is_owner=true).
	_, body = doJSON(env.app, "GET", "/api/v1/meetings/history", userTok, nil)
	item := findMeetingByRoomID(t, body, roomID)
	if item == nil {
		t.Fatalf("quick meeting %s must appear in history, got %v", roomID, meetingRoomIDs(t, body))
	}
	if item["is_owner"] != true {
		t.Fatalf("quick meeting history item must have is_owner=true: %+v", item)
	}
	if item["status"] != "active" {
		t.Fatalf("quick meeting history status = %v, want active", item["status"])
	}

	// After the room ends (janitor/leave), MarkEnded flips it to ended and it
	// stays in history.
	if err := env.scheduleModel.MarkEnded(t.Context(), roomID); err != nil {
		t.Fatalf("mark ended: %v", err)
	}
	_, body = doJSON(env.app, "GET", "/api/v1/meetings/history", userTok, nil)
	item = findMeetingByRoomID(t, body, roomID)
	if item == nil || item["status"] != "ended" {
		t.Fatalf("quick meeting must remain in history as ended: %+v", item)
	}
}

func TestHistoryListPaginationFiltersAndIsOwner(t *testing.T) {
	env := newProductControllerTestApp(t)
	adminTok := mustRegister(t, env, "histadmin", "histadmin@example.com")
	userTok := mustRegister(t, env, "histuser", "histuser@example.com")
	otherTok := mustRegister(t, env, "histother", "histother@example.com")

	mustScheduleN(t, env, userTok, 6, "历史分页")
	// Other user's meeting is ended too, so it belongs to history and should
	// report is_owner=false to the admin.
	otherRoom := mustScheduleN(t, env, otherTok, 1, "他人历史")
	if err := env.scheduleModel.MarkStatus(t.Context(), otherRoom[0], dbmodels.MeetingStatusActive); err != nil {
		t.Fatal(err)
	}
	if err := env.scheduleModel.MarkEnded(t.Context(), otherRoom[0]); err != nil {
		t.Fatal(err)
	}

	// End all of the user's meetings so they move into history: activate then
	// MarkEnded exercises the real active→ended transition.
	var mine []dbmodels.ScheduledMeeting
	if err := env.db.Where("title LIKE ?", "历史分页%").Find(&mine).Error; err != nil {
		t.Fatal(err)
	}
	for i := range mine {
		if err := env.scheduleModel.MarkStatus(t.Context(), mine[i].RoomID, dbmodels.MeetingStatusActive); err != nil {
			t.Fatal(err)
		}
		if err := env.scheduleModel.MarkEnded(t.Context(), mine[i].RoomID); err != nil {
			t.Fatal(err)
		}
	}

	// Paged history with stable DESC ordering and correct total.
	resp, body := doJSON(env.app, "GET", "/api/v1/meetings/history?page=2&page_size=4", userTok, nil)
	if resp.StatusCode != 200 {
		t.Fatalf("paged history: %d %+v", resp.StatusCode, body)
	}
	if got := numberField(t, body, "total"); got != 6 {
		t.Fatalf("history total = %v, want 6", got)
	}
	if got := numberField(t, body, "page"); got != 2 {
		t.Fatalf("history page = %v, want 2", got)
	}
	items := body["meetings"].([]any)
	if got := len(items); got != 2 {
		t.Fatalf("history page 2 len = %d, want 2", got)
	}
	for _, raw := range items {
		if raw.(map[string]any)["is_owner"] != true {
			t.Fatalf("own history item must have is_owner=true: %+v", raw)
		}
	}

	// recording filter totals.
	if err := env.db.Table((&dbmodels.Recording{}).TableName()).Create(map[string]any{
		"record_id": "hist-rec-1", "room_id": mine[0].RoomID, "file_path": "rec/h.mp4", "published": 1,
	}).Error; err != nil {
		t.Fatal(err)
	}
	_, body = doJSON(env.app, "GET", "/api/v1/meetings/history?recording=recorded", userTok, nil)
	if got := numberField(t, body, "total"); got != 1 {
		t.Fatalf("recording=recorded total = %v, want 1", got)
	}
	_, body = doJSON(env.app, "GET", "/api/v1/meetings/history?recording=none", userTok, nil)
	if got := numberField(t, body, "total"); got != 5 {
		t.Fatalf("recording=none total = %v, want 5", got)
	}

	// Admin history (scope all) sees both users; is_owner is false for the
	// other user's meeting and pagination fields are present.
	_, body = doJSON(env.app, "GET", "/api/v1/admin/meetings/history?page_size=100", adminTok, nil)
	if got := numberField(t, body, "total"); got != 7 {
		t.Fatalf("admin history total = %v, want 7", got)
	}
	otherItem := findMeetingByRoomID(t, body, otherRoom[0])
	if otherItem == nil {
		t.Fatalf("admin history must contain other's meeting %s", otherRoom[0])
	}
	if otherItem["is_owner"] != false {
		t.Fatalf("other user's meeting must report is_owner=false to admin: %+v", otherItem)
	}
}

func TestAdminUsersEmailFilter(t *testing.T) {
	env := newProductControllerTestApp(t)
	adminTok := mustRegister(t, env, "mailadmin", "mailadmin@example.com")
	userTok := mustRegister(t, env, "mailuser", "mailuser@example.com")

	_, body := doJSON(env.app, "GET", "/api/v1/admin/users?email="+url.QueryEscape("mailuser@example.com"), adminTok, nil)
	if got := numberField(t, body, "total"); got != 1 {
		t.Fatalf("email filter total = %v, want 1", got)
	}
	if got := len(body["users"].([]any)); got != 1 {
		t.Fatalf("email filter len = %d, want 1", got)
	}
	// Combined with keyword on a different field still intersects.
	_, body = doJSON(env.app, "GET", "/api/v1/admin/users?keyword=mailadmin&email=example.com", adminTok, nil)
	if got := numberField(t, body, "total"); got != 1 {
		t.Fatalf("keyword+email total = %v, want 1", got)
	}
	// RBAC unchanged: normal users cannot use the admin endpoint.
	if resp, _ := doJSON(env.app, "GET", "/api/v1/admin/users?email=x", userTok, nil); resp.StatusCode != 403 {
		t.Fatalf("normal user admin users must be 403, got %d", resp.StatusCode)
	}
}

func TestOwnerRecordingDownloadPermissionMatrix(t *testing.T) {
	env := newProductControllerTestApp(t)
	hostTok := mustRegister(t, env, "dlhost", "dlhost@example.com")
	otherTok := mustRegister(t, env, "dlother", "dlother@example.com")

	_, roomID := mustSchedule(t, env, hostTok, "录制下载会议")

	userPath := "/api/v1/meetings/" + roomID + "/recording-download"

	// Anonymous: 401.
	if resp, _ := doJSON(env.app, "GET", userPath, "", nil); resp.StatusCode != 401 {
		t.Fatalf("anonymous download must be 401, got %d", resp.StatusCode)
	}
	// Non-host logged-in user: 403 and no download_url leaked.
	resp, body := doJSON(env.app, "GET", userPath, otherTok, nil)
	if resp.StatusCode != 403 {
		t.Fatalf("non-host download must be 403, got %d", resp.StatusCode)
	}
	if _, leaked := body["download_url"]; leaked {
		t.Fatalf("non-host response must not contain download_url: %+v", body)
	}
	// Host without a published recording: 404.
	resp, body = doJSON(env.app, "GET", userPath, hostTok, nil)
	if resp.StatusCode != 404 || body["status"] != false {
		t.Fatalf("host without recording must get 404, got %d %+v", resp.StatusCode, body)
	}
	// Unpublished recording still 404.
	if err := env.db.Table((&dbmodels.Recording{}).TableName()).Create(map[string]any{
		"record_id": "dl-draft", "room_id": roomID, "file_path": "rec/draft.mp4", "published": 0,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if resp, _ := doJSON(env.app, "GET", userPath, hostTok, nil); resp.StatusCode != 404 {
		t.Fatalf("unpublished recording must be 404, got %d", resp.StatusCode)
	}
	// Published recording: 200 with relative download URL and file name.
	if err := env.db.Table((&dbmodels.Recording{}).TableName()).Create(map[string]any{
		"record_id": "dl-pub", "room_id": roomID, "file_path": "rec/final.mp4", "published": 1,
	}).Error; err != nil {
		t.Fatal(err)
	}
	env.recordings.tokens["dl-pub"] = "owner-token"
	resp, body = doJSON(env.app, "GET", userPath, hostTok, nil)
	if resp.StatusCode != 200 || body["status"] != true {
		t.Fatalf("host download failed: %d %+v", resp.StatusCode, body)
	}
	if url, _ := body["download_url"].(string); !strings.HasPrefix(url, "/download/recording/") || !strings.Contains(url, "owner-token") {
		t.Fatalf("download_url wrong: %+v", body)
	}
	if name, _ := body["file_name"].(string); name != "final.mp4" {
		t.Fatalf("file_name = %v, want final.mp4", name)
	}
	// Admin endpoint still works for admins (regression guard). Note: the
	// first registered user (dlhost) is the admin in this fresh DB.
	if resp, _ := doJSON(env.app, "GET", "/api/v1/admin/meetings/"+roomID+"/recording-download", hostTok, nil); resp.StatusCode != 200 {
		t.Fatalf("admin download regressed: %d", resp.StatusCode)
	}
	// Normal user still cannot use the admin endpoint.
	if resp, _ := doJSON(env.app, "GET", "/api/v1/admin/meetings/"+roomID+"/recording-download", otherTok, nil); resp.StatusCode != 403 {
		t.Fatalf("normal user admin download must be 403, got %d", resp.StatusCode)
	}
}
