package controllers

import (
	"net/http"
	"strings"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
)

func TestProductMeetingStartBindsHistoryToCreatedSID(t *testing.T) {
	env := newProductControllerTestApp(t)
	owner := mustRegister(t, env, "minuteshost", "minuteshost@example.com")
	scheduled := mustScheduleN(t, env, owner, 1, "预定会议")[0]
	resp, quick := doJSON(env.app, http.MethodPost, "/api/v1/meetings/quick", owner, map[string]any{"title": "快速会议"})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("quick create: %d %+v", resp.StatusCode, quick)
	}
	resp, joined := doJSON(env.app, http.MethodPost, "/api/v1/meetings/join", owner, map[string]any{"room_id": scheduled})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("scheduled start: %d %+v", resp.StatusCode, joined)
	}
	for _, roomID := range []string{quick["room_id"].(string), scheduled} {
		meeting, err := env.scheduleModel.GetByRoomID(t.Context(), roomID)
		if err != nil || meeting.RoomSID != "session-"+roomID || meeting.Status != dbmodels.MeetingStatusActive {
			t.Fatalf("history is not bound to the created room session: %+v (%v)", meeting, err)
		}
	}
}

func TestProductMinutesHistoryAndDownload(t *testing.T) {
	env := newProductControllerTestApp(t)
	admin := mustRegister(t, env, "minutesadmin", "minutesadmin@example.com")
	owner := mustRegister(t, env, "minutesowner", "minutesowner@example.com")
	other := mustRegister(t, env, "minutesother", "minutesother@example.com")
	rooms := mustScheduleN(t, env, owner, 2, "纪要验收")
	for i, sid := range []string{"expected-session", "new-session"} {
		if err := env.db.Model(&dbmodels.ScheduledMeeting{}).Where("room_id = ?", rooms[i]).Updates(map[string]any{
			"room_sid": sid, "status": dbmodels.MeetingStatusEnded,
		}).Error; err != nil {
			t.Fatal(err)
		}
	}
	const oldMarkdown = "# 会议纪要\n\n## 小结 (10:00:00–10:00:10)\n\n已确认验收范围。\n\n## 完整转写（UTC）\n\n[10:00:05] 小王(u-7): 大家好！\n"
	const markdown = "# 会议纪要\n主题：纪要验收-00\n时间：2026-12-28 10:00–10:10（UTC）\n参会：小王\n\n## 讨论要点：\n- 已确认验收范围\n\n## ✅ 决议：\n未记录\n\n## 📌 待办：\n未记录\n\n## ⚠️ 待跟进疑问：\n未记录\n\n## 📅 下次会议：\n时间：未记录\n议题：未记录\n"
	wantDownload := strings.Replace(markdown, "\n\n## 讨论要点：\n", "\n\n## 讨论内容：\n    大家好！\n\n## 讨论要点：\n", 1)
	if err := env.db.Create(&[]dbmodels.MeetingMinutes{
		{RoomID: rooms[0], RoomSID: "expected-session", RoomTableID: 1, Finished: true, Content: oldMarkdown, MinutesStatus: dbmodels.MinutesStatusReady, MinutesContent: markdown, MinutesFormat: 2},
		{RoomID: rooms[1], RoomSID: "old-session", RoomTableID: 2, Finished: true, Content: "another owner's transcript"},
		{RoomID: rooms[1], RoomSID: "new-session", RoomTableID: 2, Finished: true},
	}).Error; err != nil {
		t.Fatal(err)
	}
	for path, token := range map[string]string{"/api/v1/meetings/history": owner, "/api/v1/admin/meetings/history": admin} {
		resp, body := doJSON(env.app, http.MethodGet, path, token, nil)
		if resp.StatusCode != 200 || len(body["meetings"].([]any)) != 2 {
			t.Fatalf("%s: %d %+v", path, resp.StatusCode, body)
		}
		for _, raw := range body["meetings"].([]any) {
			item := raw.(map[string]any)
			if item["has_minutes"] != (item["room_id"] == rooms[0]) || item["has_summary"] != false {
				t.Fatalf("%s: unexpected availability %+v", path, item)
			}
			if item["minutes_status"] != map[bool]string{true: dbmodels.MinutesStatusReady, false: "none"}[item["room_id"] == rooms[0]] {
				t.Fatalf("%s: unexpected minutes_status %+v", path, item)
			}
		}
	}
	for _, tc := range []struct {
		roomID, token string
		status        int
	}{
		{rooms[0], owner, 200}, {rooms[0], admin, 200}, {rooms[0], other, 404}, {rooms[0], "", 401},
		{rooms[1], owner, 404}, {rooms[1], admin, 404}, {"missing", admin, 404},
	} {
		resp, body := doJSON(env.app, http.MethodGet, "/api/v1/meetings/"+tc.roomID+"/minutes-download", tc.token, nil)
		if resp.StatusCode != tc.status || body["status"] != (tc.status == 200) {
			t.Fatalf("wanted HTTP %d, got %d %+v", tc.status, resp.StatusCode, body)
		}
		if tc.status == 200 {
			if body["room_id"] != tc.roomID || body["title"] != "纪要验收-00" || body["filename"] != "meeting-minutes-"+tc.roomID+".md" || body["content"] != wantDownload || resp.Header.Get("Cache-Control") == "" {
				t.Fatalf("unexpected response %+v", body)
			}
		} else if body["msg"] == nil || body["content"] != nil {
			t.Fatalf("unexpected error body %+v", body)
		}
	}
	var stored dbmodels.MeetingMinutes
	if err := env.db.First(&stored, "room_sid = ?", "expected-session").Error; err != nil {
		t.Fatal(err)
	}
	if stored.MinutesContent != markdown || stored.Content != oldMarkdown {
		t.Fatal("downloading an old ready cache must leave the saved documents untouched")
	}
}
