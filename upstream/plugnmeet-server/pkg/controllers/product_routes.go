package controllers

import (
	"encoding/json"
	"net"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/gofiber/fiber/v3/middleware/limiter"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
)

const rateLimitMessage = "请求过于频繁，请稍后再试"

func RegisterProductRoutes(app *fiber.App, authCtrl *ProductAuthController, meetCtrl *ProductMeetingController, adminCtrl *ProductAdminUserController, menuCtrl *ProductAdminMenuController, scheduleCtrl *ProductScheduleController, adminMeetCtrl *ProductAdminMeetingController, extra ...any) {
	var roleCtrl *ProductAdminRoleController
	for _, v := range extra {
		if rc, ok := v.(*ProductAdminRoleController); ok {
			roleCtrl = rc
		}
	}
	v1 := app.Group("/api/v1")

	proxyHeader := ""
	var trustedProxies trustedProxySet
	if appCfg := app.Config(); appCfg.TrustProxy && strings.TrimSpace(appCfg.ProxyHeader) != "" {
		proxyHeader = appCfg.ProxyHeader
		trustedProxies = newTrustedProxySet(appCfg.TrustProxyConfig)
	}

	emailLimiter := limiter.New(limiter.Config{
		Max:                20,
		Expiration:         time.Minute,
		SkipFailedRequests: true,
		KeyGenerator:       emailCodeLimiterKey(proxyHeader, trustedProxies),
		LimitReached: func(c fiber.Ctx) error {
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{"status": false, "msg": rateLimitMessage, "code": "rate_limit_exceeded"})
		},
	})
	credentialLimiter := limiter.New(limiter.Config{
		Max:        30,
		Expiration: time.Minute,
		LimitReached: func(c fiber.Ctx) error {
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{"status": false, "msg": rateLimitMessage, "code": "rate_limit_exceeded"})
		},
	})
	bootstrapLimiter := limiter.New(limiter.Config{
		Max:        60,
		Expiration: time.Minute,
		LimitReached: func(c fiber.Ctx) error {
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{"status": false, "msg": rateLimitMessage, "code": "rate_limit_exceeded"})
		},
	})

	v1.Get("/auth/bootstrap-status", bootstrapLimiter, authCtrl.HandleBootstrapStatus)
	v1.Post("/auth/register-admin", credentialLimiter, authCtrl.HandleRegisterAdmin)
	v1.Post("/auth/email-code", emailLimiter, authCtrl.HandleSendEmailCode)
	v1.Post("/auth/register", credentialLimiter, authCtrl.HandleRegister)
	v1.Post("/auth/login", credentialLimiter, authCtrl.HandleLogin)

	protected := v1.Group("", authCtrl.RequireProductAuth)
	protected.Get("/auth/me", authCtrl.HandleMe)
	protected.Post("/meetings/quick", meetCtrl.HandleQuickMeeting)
	protected.Post("/meetings/join", meetCtrl.HandleJoinMeeting)
	protected.Post("/meetings/schedule", scheduleCtrl.HandleSchedule)
	protected.Get("/meetings/scheduled", scheduleCtrl.HandleListScheduled)
	protected.Delete("/meetings/scheduled/:id", scheduleCtrl.HandleCancelScheduled)
	protected.Get("/meetings/history", meetCtrl.HandleHistory)
	protected.Get("/meetings/:roomId/invite-info", meetCtrl.HandleInviteInfo)
	protected.Get("/meetings/:roomId/recording-download", adminMeetCtrl.HandleOwnerRecordingDownload)
	protected.Get("/meetings/:roomId/minutes-download", adminMeetCtrl.HandleMinutesDownload)

	// Every admin route carries its own operation permission from the RBAC
	// catalog (spec §3.3); the built-in admin role always passes.
	admin := protected.Group("/admin")
	admin.Get("/users", authCtrl.RequirePermission(models.PermissionUsersRead), adminCtrl.HandleListUsers)
	admin.Post("/users", authCtrl.RequirePermission(models.PermissionUsersCreate), adminCtrl.HandleCreateUser)
	admin.Patch("/users/:id", authCtrl.RequirePermission(models.PermissionUsersUpdate), adminCtrl.HandleUpdateUser)
	admin.Delete("/users/:id", authCtrl.RequirePermission(models.PermissionUsersUpdate), adminCtrl.HandleDeleteUser)
	admin.Get("/menus", authCtrl.RequirePermission(models.PermissionMenusRead), menuCtrl.HandleListMenus)
	admin.Post("/menus", authCtrl.RequirePermission(models.PermissionMenusCreate), menuCtrl.HandleCreateMenu)
	admin.Patch("/menus/:id", authCtrl.RequirePermission(models.PermissionMenusUpdate), menuCtrl.HandleUpdateMenu)
	admin.Get("/meetings/scheduled", authCtrl.RequirePermission(models.PermissionScheduledRead), adminMeetCtrl.HandleListScheduled)
	admin.Delete("/meetings/scheduled/:id", authCtrl.RequirePermission(models.PermissionScheduledCancel), adminMeetCtrl.HandleCancelScheduled)
	admin.Get("/meetings/history", authCtrl.RequirePermission(models.PermissionHistoryRead), adminMeetCtrl.HandleHistory)
	admin.Get("/meetings/:roomId/recording-download", authCtrl.RequirePermission(models.PermissionHistoryRecDownload), adminMeetCtrl.HandleRecordingDownload)

	// System settings routes are registered by systemsettingshttp.RegisterRoutes
	// with the same RequirePermission middleware.

	if roleCtrl != nil {
		admin.Get("/permissions", authCtrl.RequirePermission(models.PermissionRolesRead), roleCtrl.HandlePermissions)
		admin.Get("/roles", authCtrl.RequirePermission(models.PermissionRolesRead), roleCtrl.HandleListRoles)
		admin.Post("/roles", authCtrl.RequirePermission(models.PermissionRolesCreate), roleCtrl.HandleCreateRole)
		admin.Patch("/roles/:id", authCtrl.RequirePermission(models.PermissionRolesUpdate), roleCtrl.HandleUpdateRole)
		admin.Delete("/roles/:id", authCtrl.RequirePermission(models.PermissionRolesDelete), roleCtrl.HandleDeleteRole)
	}
}

// emailCodeLimiterKey isolates the per-minute email-code limit by trusted
// real client IP when the request actually arrived through a configured,
// trusted proxy, and by normalized email otherwise. Untrusted
// X-Forwarded-For headers are never used as keys.
func emailCodeLimiterKey(proxyHeader string, trusted trustedProxySet) func(fiber.Ctx) string {
	return func(c fiber.Ctx) string {
		if proxyHeader != "" && c.IsProxyTrusted() {
			if ip := trustedClientIP(c, proxyHeader, trusted); ip != "" {
				return "ip:" + ip
			}
		}
		if email := emailFromJSONBody(c); email != "" {
			return "email:" + email
		}
		if ip := c.RequestCtx().RemoteIP(); ip != nil {
			return "remote:" + ip.String()
		}
		return "remote:unknown"
	}
}

func trustedClientIP(c fiber.Ctx, proxyHeader string, trusted trustedProxySet) string {
	raw := strings.TrimSpace(c.Get(proxyHeader))
	if raw == "" {
		return ""
	}
	parts := strings.Split(raw, ",")
	for i := len(parts) - 1; i >= 0; i-- {
		candidate := strings.TrimSpace(parts[i])
		ip := net.ParseIP(candidate)
		if ip == nil {
			continue
		}
		if trusted.contains(ip) {
			continue
		}
		return ip.String()
	}
	return ""
}

func emailFromJSONBody(c fiber.Ctx) string {
	body := c.Body()
	if len(body) == 0 {
		return ""
	}
	var payload struct {
		Email string `json:"email"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return ""
	}
	return strings.ToLower(strings.TrimSpace(payload.Email))
}

type trustedProxySet struct {
	ips       map[string]struct{}
	ranges    []*net.IPNet
	loopback  bool
	private   bool
	linkLocal bool
}

func newTrustedProxySet(cfg fiber.TrustProxyConfig) trustedProxySet {
	set := trustedProxySet{
		ips:       map[string]struct{}{},
		loopback:  cfg.Loopback,
		private:   cfg.Private,
		linkLocal: cfg.LinkLocal,
	}
	for _, entry := range cfg.Proxies {
		entry = strings.TrimSpace(entry)
		if entry == "" {
			continue
		}
		if strings.Contains(entry, "/") {
			if _, network, err := net.ParseCIDR(entry); err == nil {
				set.ranges = append(set.ranges, network)
			}
			continue
		}
		if ip := net.ParseIP(entry); ip != nil {
			set.ips[ip.String()] = struct{}{}
			if ip4 := ip.To4(); ip4 != nil {
				set.ips["::ffff:"+ip4.String()] = struct{}{}
			}
		}
	}
	return set
}

func (s trustedProxySet) contains(ip net.IP) bool {
	if ip == nil {
		return false
	}
	if s.loopback && ip.IsLoopback() {
		return true
	}
	if s.private && ip.IsPrivate() {
		return true
	}
	if s.linkLocal && ip.IsLinkLocalUnicast() {
		return true
	}
	if _, ok := s.ips[ip.String()]; ok {
		return true
	}
	for _, network := range s.ranges {
		if network.Contains(ip) {
			return true
		}
	}
	return false
}
