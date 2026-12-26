package controllers

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"
)

func TestMinutesHTTPAuthorizationAndActionValidation(t *testing.T) {
	ctrl := new(InsightsController)
	auth := new(AuthController)
	app := fiber.New()
	ctrl.RegisterMinutesRoutes(app.Group("/api/insights", auth.HandleVerifyHeaderToken))
	for _, route := range []struct{ method, path string }{{"POST", "session"}, {"GET", "status"}, {"GET", "summary-cards"}} {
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
