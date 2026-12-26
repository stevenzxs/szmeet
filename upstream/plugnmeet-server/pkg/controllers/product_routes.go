package controllers

import (
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/gofiber/fiber/v3/middleware/limiter"
)

func RegisterProductRoutes(app *fiber.App, authCtrl *ProductAuthController, meetCtrl *ProductMeetingController, adminCtrl *ProductAdminUserController, menuCtrl *ProductAdminMenuController, scheduleCtrl *ProductScheduleController, adminMeetCtrl *ProductAdminMeetingController) {
	v1 := app.Group("/api/v1")

	emailLimiter := limiter.New(limiter.Config{
		Max:        20,
		Expiration: time.Minute,
		LimitReached: func(c fiber.Ctx) error {
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{"status": false, "msg": "too many requests, please try again later"})
		},
	})
	credentialLimiter := limiter.New(limiter.Config{
		Max:        30,
		Expiration: time.Minute,
		LimitReached: func(c fiber.Ctx) error {
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{"status": false, "msg": "too many requests, please try again later"})
		},
	})
	bootstrapLimiter := limiter.New(limiter.Config{
		Max:        60,
		Expiration: time.Minute,
		LimitReached: func(c fiber.Ctx) error {
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{"status": false, "msg": "too many requests, please try again later"})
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

	admin := protected.Group("/admin", authCtrl.RequireAdmin)
	admin.Get("/users", adminCtrl.HandleListUsers)
	admin.Post("/users", adminCtrl.HandleCreateUser)
	admin.Patch("/users/:id", adminCtrl.HandleUpdateUser)
	admin.Delete("/users/:id", adminCtrl.HandleDeleteUser)
	admin.Get("/menus", menuCtrl.HandleListMenus)
	admin.Post("/menus", menuCtrl.HandleCreateMenu)
	admin.Patch("/menus/:id", menuCtrl.HandleUpdateMenu)
	admin.Get("/meetings/scheduled", adminMeetCtrl.HandleListScheduled)
	admin.Delete("/meetings/scheduled/:id", adminMeetCtrl.HandleCancelScheduled)
	admin.Get("/meetings/history", adminMeetCtrl.HandleHistory)
	admin.Get("/meetings/:roomId/recording-download", adminMeetCtrl.HandleRecordingDownload)

	// System settings routes
}
