package controllers

import (
	"encoding/json"
	"errors"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
)

func TestMinutesHTTPAuthorizationAndActionValidation(t *testing.T) {
	ctrl := new(InsightsController)
	auth := new(AuthController)
	app := fiber.New()
	ctrl.RegisterMinutesRoutes(app.Group("/api/insights", auth.HandleVerifyHeaderToken))
	for _, route := range []struct{ method, path string }{{"POST", "session"}, {"GET", "status"}, {"GET", "summary-cards"}, {"POST", "meeting-summary"}} {
		res, err := app.Test(httptest.NewRequest(route.method, "/api/insights/minutes/"+route.path, nil))
		if err != nil || res.StatusCode != 401 {
			t.Fatalf("%s %s: response=%v error=%v", route.method, route.path, res, err)
		}
		res.Body.Close()
	}
	for _, tc := range []struct {
		admin bool
		body  string
		want  int
	}{
		{false, `{"action":"start"}`, 403},
		{true, `{}`, 400},
		{true, `{"action":"unknown"}`, 400},
		{true, `{"action":"start","interval_seconds":15.5}`, 400},
	} {
		app := fiber.New()
		ctrl.RegisterMinutesRoutes(app.Group("/api/insights", func(c fiber.Ctx) error {
			c.Locals("isAdmin", tc.admin)
			return c.Next()
		}))
		req := httptest.NewRequest("POST", "/api/insights/minutes/session", strings.NewReader(tc.body))
		req.Header.Set("Content-Type", "application/json")
		res, err := app.Test(req)
		if err != nil || res.StatusCode != tc.want {
			t.Fatalf("%+v: response=%v error=%v", tc, res, err)
		}
		res.Body.Close()
	}
}

func TestMeetingSummaryHTTPRequiresRoomAdmin(t *testing.T) {
	ctrl := new(InsightsController)
	app := fiber.New()
	ctrl.RegisterMinutesRoutes(app.Group("/api/insights", func(c fiber.Ctx) error {
		c.Locals("isAdmin", false)
		return c.Next()
	}))
	res, err := app.Test(httptest.NewRequest("POST", "/api/insights/minutes/meeting-summary", nil))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var body map[string]any
	if err := json.NewDecoder(res.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != 403 || body["status"] != false || body["code"] != "summary_forbidden" || !strings.Contains(res.Header.Get("Cache-Control"), "no-store") {
		t.Fatalf("expected non-cacheable forbidden response, got %d %+v %v", res.StatusCode, body, res.Header)
	}
}

func TestMeetingSummaryHTTPRejectsMissingRoomLocalsWithoutReadingBody(t *testing.T) {
	ctrl := new(InsightsController)
	app := fiber.New()
	ctrl.RegisterMinutesRoutes(app.Group("/api/insights", func(c fiber.Ctx) error {
		c.Locals("isAdmin", true)
		return c.Next()
	}))
	req := httptest.NewRequest("POST", "/api/insights/minutes/meeting-summary", strings.NewReader(`{"room_id":"other-room","transcript":"client text","provider":"bailian","url":"http://example.invalid"}`))
	req.Header.Set("Content-Type", "application/json")
	res, err := app.Test(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var body map[string]any
	if err := json.NewDecoder(res.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != 401 || body["status"] != false || body["code"] != "summary_room_inactive" {
		t.Fatalf("expected 401 summary_room_inactive, got %d %+v", res.StatusCode, body)
	}
	if !strings.Contains(res.Header.Get("Cache-Control"), "no-store") {
		t.Fatalf("error response must not be cached: %v", res.Header)
	}
}

func TestMeetingSummaryHTTPErrorMapping(t *testing.T) {
	for _, tc := range []struct {
		err        error
		wantStatus int
		wantCode   string
	}{
		{models.ErrSummaryRoomChanged, 401, "summary_room_inactive"},
		{models.ErrMinutesForbidden, 403, "summary_forbidden"},
		{models.ErrSummaryNoTranscript, 409, "no_transcript"},
		{models.ErrSummaryBusy, 429, "summary_in_progress"},
		{models.ErrSummaryTooLarge, 422, "transcript_too_large"},
		{models.ErrSummaryTimeout, 504, "summary_timeout"},
		{models.ErrSummaryGeneration, 502, "summary_generation_failed"},
		{models.ErrSummaryUnavailable, 503, "summary_unavailable"},
		{errors.New("database secret http://internal"), 503, "summary_unavailable"},
	} {
		status, code, msg := meetingSummaryErrorResponse(tc.err)
		if status != tc.wantStatus || code != tc.wantCode || msg == "" {
			t.Fatalf("%v: got %d %q %q, want %d %q", tc.err, status, code, msg, tc.wantStatus, tc.wantCode)
		}
		if strings.Contains(msg, "secret") || strings.Contains(msg, "internal") {
			t.Fatalf("error response leaked internal details: %q", msg)
		}
	}
}
