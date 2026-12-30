package controllers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
)

type minutesErrorContractFixture struct {
	InMeetingEmptyTranscript struct {
		HTTPStatus int            `json:"http_status"`
		Body       map[string]any `json:"body"`
	} `json:"in_meeting_empty_transcript"`
	HistoryEmptyStates struct {
		HTTPStatus int            `json:"http_status"`
		Scenarios  []string       `json:"scenarios"`
		Body       map[string]any `json:"body"`
	} `json:"history_empty_states"`
	HistoryErrors map[string]map[string]any `json:"history_errors"`
}

func loadMinutesErrorContractFixture(t *testing.T) minutesErrorContractFixture {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("testdata", "minutes_error_contract.json"))
	if err != nil {
		t.Fatalf("read minutes error contract fixture: %v", err)
	}
	var fixture minutesErrorContractFixture
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatalf("decode minutes error contract fixture: %v", err)
	}
	return fixture
}

func TestHistoryMinutesDownloadContractStatesAndLegacyConversion(t *testing.T) {
	fixture := loadMinutesErrorContractFixture(t)
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"code":0,"message":"success","minutes":{"title":"上游标题","summary":"早期讨论了降噪耳机采购\n后期讨论了ISO27001审核","decisions":"周五发布 1.0 版本\nISO27001资料仅提供资产清单","risks":"风险X不能当成疑问"},"todos":[{"content":"准备发布说明","owner":"测试主持人","due":"2026-12-30"},{"content":"确认机房设备清单","owner":"","due":"周五"}]}`))
	}))
	defer srv.Close()

	env := newProductControllerTestApp(t)
	env.cfg.Insights = &config.InsightsConfig{
		Enabled: true,
		Providers: map[config.ProviderType][]config.ProviderAccount{
			config.ProviderManagementPlatform: {{
				ID:          "management-summary",
				Credentials: config.CredentialsConfig{APIKey: ""},
				Options: map[string]interface{}{
					"platform_url": "wss://example.invalid/asr",
					"summary_url":  "http://example.invalid/summary",
					"minutes_url":  srv.URL + "/v1/ai/minutes",
				},
			}},
		},
		Services: map[insights.ServiceType]*config.ServiceConfig{
			insights.ServiceTypeMeetingSummarizing: {
				Provider: config.ProviderManagementPlatform,
				ID:       "management-summary",
			},
		},
	}
	admin := mustRegister(t, env, "minutescadmin", "minutescadmin@example.com")
	owner := mustRegister(t, env, "minutescowner", "minutescowner@example.com")
	other := mustRegister(t, env, "minutescother", "minutescother@example.com")
	rooms := mustScheduleN(t, env, owner, 6, "契约验收")
	for i, roomID := range rooms {
		if err := env.db.Model(&dbmodels.ScheduledMeeting{}).Where("room_id = ?", roomID).Updates(map[string]any{
			"room_sid": "sid-" + roomID, "status": dbmodels.MeetingStatusEnded,
		}).Error; err != nil {
			t.Fatal(err)
		}
		_ = i
	}
	legacy := "# 会议纪要\n\n## 小结 (05:36:00–05:41:00)\n\n旧卡片不应成为转写。\n\n## 完整转写（UTC）\n\n[05:37:03] 测试甲(u-1): 早期讨论了降噪耳机采购。\n[05:55:00] 测试乙(u-2): 后期讨论了ISO27001审核。\n"
	requireNo := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	requireNo(env.db.Create(&dbmodels.MeetingMinutes{
		RoomID: rooms[0], RoomSID: "sid-" + rooms[0], RoomTableID: uint64(time.Now().UnixNano()%1000000 + 1000),
		Finished: true, Content: legacy,
	}).Error)
	requireNo(env.db.Create(&[]dbmodels.MeetingMinutesEntry{
		{RoomSID: "sid-" + rooms[0], EntryKey: uuid.NewString(), At: time.Now().UTC(), SpeakerID: "u-1", SpeakerName: "测试甲", Text: "早期讨论了降噪耳机采购。"},
		{RoomSID: "sid-" + rooms[0], EntryKey: uuid.NewString(), At: time.Now().UTC().Add(time.Second), SpeakerID: "u-2", SpeakerName: "测试乙", Text: "后期讨论了ISO27001审核。"},
	}).Error)
	requireNo(env.db.Create(&dbmodels.MeetingMinutes{
		RoomID: rooms[1], RoomSID: "sid-" + rooms[1], RoomTableID: 2002, Finished: true,
		MinutesStatus: dbmodels.MinutesStatusGenerating,
	}).Error)
	requireNo(env.db.Create(&dbmodels.MeetingMinutes{
		RoomID: rooms[2], RoomSID: "sid-" + rooms[2], RoomTableID: 2003, Finished: true,
		MinutesStatus: dbmodels.MinutesStatusUnavailable, MinutesError: dbmodels.MinutesErrorProviderFailed,
	}).Error)
	requireNo(env.db.Create(&dbmodels.MeetingMinutes{
		RoomID: rooms[3], RoomSID: "sid-" + rooms[3], RoomTableID: 2004, Finished: true,
		Content: "# 会议纪要\n\n## 小结 (05:36:00–05:41:00)\n\n只有卡片。\n",
	}).Error)
	longBody := "首段" + strings.Repeat("长", 12000)
	const finalBody = "末尾定稿。"
	largeLegacy := "# 会议纪要\n\n## 完整转写（UTC）\n\n[05:37:03] 测试甲(u-1): " + longBody + "\n[05:55:00] 测试乙(u-2): " + finalBody + "\n"
	requireNo(env.db.Create(&dbmodels.MeetingMinutes{
		RoomID: rooms[4], RoomSID: "sid-" + rooms[4], RoomTableID: 2005, Finished: true,
		Content: largeLegacy,
	}).Error)
	requireNo(env.db.Create(&dbmodels.MeetingMinutes{
		RoomID: rooms[5], RoomSID: "sid-" + rooms[5], RoomTableID: 2006, Finished: true,
		Content:       largeLegacy,
		MinutesStatus: dbmodels.MinutesStatusUnavailable, MinutesError: dbmodels.MinutesErrorTooLarge,
	}).Error)
	// Authorized legacy conversion returns the new unified template without
	// touching the original archive content.
	resp, body := doJSON(env.app, http.MethodGet, "/api/v1/meetings/"+rooms[0]+"/minutes-download", owner, nil)
	if resp.StatusCode != http.StatusOK || body["status"] != true {
		t.Fatalf("legacy conversion: %d %+v", resp.StatusCode, body)
	}
	content := body["content"].(string)
	if body["room_id"] != rooms[0] || body["filename"] != "meeting-minutes-"+rooms[0]+".md" {
		t.Fatalf("unexpected response metadata: %+v", body)
	}
	if !strings.HasPrefix(content, "# 会议纪要\n主题：契约验收-00\n时间：") || !strings.Contains(content, "（UTC）\n参会：测试甲、测试乙\n") {
		t.Fatalf("unexpected unified header: %s", content)
	}
	for _, want := range []string{
		"## 讨论要点：\n- 早期讨论了降噪耳机采购\n- 后期讨论了ISO27001审核\n",
		"## ✅ 决议：\n- 周五发布 1.0 版本\n- ISO27001资料仅提供资产清单\n",
		"## 📌 待办：\n【】准备发布说明｜测试主持人｜2026-12-30\n【】确认机房设备清单｜未记录｜未记录\n",
		"## ⚠️ 待跟进疑问：\n未记录\n",
		"## 📅 下次会议：\n时间：未记录\n议题：未记录\n",
	} {
		if !strings.Contains(content, want) {
			t.Fatalf("content missing %q: %s", want, content)
		}
	}
	if strings.Contains(content, "风险X不能当成疑问") || strings.Contains(content, "## 完整转写") {
		t.Fatalf("legacy or risks leaked: %s", content)
	}
	var stored dbmodels.MeetingMinutes
	requireNo(env.db.First(&stored, "room_sid = ?", "sid-"+rooms[0]).Error)
	if stored.Content != legacy || stored.MinutesStatus != dbmodels.MinutesStatusReady || stored.MinutesContent != content {
		t.Fatalf("original archive must remain untouched and cache separate: %+v", stored)
	}

	beforeLongDownload := calls.Load()
	resp, body = doJSON(env.app, http.MethodGet, "/api/v1/meetings/"+rooms[4]+"/minutes-download", owner, nil)
	if resp.StatusCode != http.StatusOK || body["status"] != true {
		t.Fatalf("over-budget download: wanted 200, got %d", resp.StatusCode)
	}
	longContent, _ := body["content"].(string)
	_, discussion, hasHeading := strings.Cut(longContent, "\n## 讨论内容：\n")
	discussion, _, hasAnalysis := strings.Cut(discussion, "\n\n## 讨论要点：\n")
	if !hasHeading || !hasAnalysis || discussion != "    "+longBody+"\n    "+finalBody {
		t.Fatal("over-budget download did not return the complete ordered transcript through the final entry")
	}
	if !strings.Contains(longContent, "转写超过 32 KiB 分析输入上限，分析未生成") || calls.Load() != beforeLongDownload {
		t.Fatal("over-budget download must explain and skip analysis")
	}

	// Admin/owner permission matrix; non-owner gets the same no-minutes shape.
	for _, tc := range []struct {
		roomID, token string
		status        int
	}{
		{rooms[0], admin, 200},
		{rooms[0], other, 404},
		{rooms[0], "", 401},
		{rooms[1], owner, 409},
		{rooms[2], owner, 503},
		{rooms[3], owner, 404},
		{rooms[5], owner, 422},
		{"missing-room", owner, 404},
		{"missing-room", admin, 404},
	} {
		resp, body := doJSON(env.app, http.MethodGet, "/api/v1/meetings/"+tc.roomID+"/minutes-download", tc.token, nil)
		if resp.StatusCode != tc.status {
			t.Fatalf("%s: wanted %d, got %d %+v", tc.roomID, tc.status, resp.StatusCode, body)
		}
		if tc.status == 200 {
			continue
		}
		if tc.status == 401 {
			continue
		}
		code := map[int]string{
			404: "minutes_not_found",
			409: "minutes_generating",
			422: "transcript_too_large",
			503: "minutes_unavailable",
		}[tc.status]
		contractBody := fixture.HistoryErrors[strconv.Itoa(tc.status)]
		if body["status"] != false || body["code"] != code || body["error"] != code || body["msg"] == nil ||
			body["code"] != contractBody["code"] || body["error"] != contractBody["error"] || body["msg"] != contractBody["msg"] {
			t.Fatalf("%s: unexpected portal error shape: %+v (fixture=%+v)", tc.roomID, body, contractBody)
		}
		if tc.status == 409 && resp.Header.Get("Retry-After") != "5" {
			t.Fatalf("expected Retry-After header, got %v", resp.Header)
		}
	}
	// Non-owner, nonexistent room and no-minutes (including cards-only) all
	// return the exact same portal-readable 404 body. Portal ApiError reads
	// data.error; code is kept in sync for clients reading data.code.
	expected404 := fixture.HistoryEmptyStates.Body
	for _, tc := range []struct {
		name, roomID, token string
	}{
		{"non-owner", rooms[0], other},
		{"nonexistent owned", "missing-room", owner},
		{"nonexistent admin", "missing-room", admin},
		{"no-minutes cards-only", rooms[3], owner},
	} {
		resp, body := doJSON(env.app, http.MethodGet, "/api/v1/meetings/"+tc.roomID+"/minutes-download", tc.token, nil)
		if resp.StatusCode != fixture.HistoryEmptyStates.HTTPStatus || len(body) != len(expected404) {
			t.Fatalf("%s: expected unified 404 contract, got %d %+v", tc.name, resp.StatusCode, body)
		}
		for k, want := range expected404 {
			if body[k] != want {
				t.Fatalf("%s: 404 contract field %q = %v, want %v (body=%+v)", tc.name, k, body[k], want, body)
			}
		}
		if body["content"] != nil || !strings.Contains(resp.Header.Get("Cache-Control"), "no-store") {
			t.Fatalf("%s: 404 must be body-free/no-store: %d %+v %v", tc.name, resp.StatusCode, body, resp.Header)
		}
	}

	// List availability mirrors download eligibility for both history APIs.
	for path, token := range map[string]string{"/api/v1/meetings/history": owner, "/api/v1/admin/meetings/history": admin} {
		resp, body := doJSON(env.app, http.MethodGet, path, token, nil)
		if resp.StatusCode != 200 {
			t.Fatalf("%s: %d %+v", path, resp.StatusCode, body)
		}
		statusByRoom := make(map[string]map[string]any)
		for _, raw := range body["meetings"].([]any) {
			item := raw.(map[string]any)
			statusByRoom[item["room_id"].(string)] = item
		}
		checks := map[string]struct {
			hasMinutes bool
			status     string
		}{
			rooms[0]: {true, dbmodels.MinutesStatusReady},
			rooms[1]: {false, dbmodels.MinutesStatusGenerating},
			rooms[2]: {false, dbmodels.MinutesStatusUnavailable},
			rooms[3]: {false, "none"},
			rooms[4]: {true, dbmodels.MinutesStatusReady},
			rooms[5]: {false, dbmodels.MinutesStatusUnavailable},
		}
		for roomID, want := range checks {
			item, ok := statusByRoom[roomID]
			if !ok {
				t.Fatalf("%s: missing room %s", path, roomID)
			}
			if item["has_minutes"] != want.hasMinutes || item["minutes_status"] != want.status {
				t.Fatalf("%s room %s: got has_minutes=%v minutes_status=%v want %+v", path, roomID, item["has_minutes"], item["minutes_status"], want)
			}
		}
	}
	if calls.Load() != 1 {
		t.Fatalf("expected exactly one provider conversion call, got %d", calls.Load())
	}
	// Successful conversion freezes the full output in a separate cache.
	stored = dbmodels.MeetingMinutes{}
	requireNo(env.db.First(&stored, "room_sid = ?", "sid-"+rooms[4]).Error)
	if stored.MinutesStatus != dbmodels.MinutesStatusReady || stored.MinutesError != "" ||
		stored.Content != largeLegacy || stored.MinutesContent != longContent {
		t.Fatal("over-budget download did not freeze the complete output separately from its original archive")
	}
}
