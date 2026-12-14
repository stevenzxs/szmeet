package controllers

import "github.com/gofiber/fiber/v3"

func RegisterProductRoutes(app *fiber.App, authCtrl *ProductAuthController, meetCtrl *ProductMeetingController) {
	v1 := app.Group("/api/v1")
	v1.Post("/auth/email-code", authCtrl.HandleSendEmailCode)
	v1.Post("/auth/register", authCtrl.HandleRegister)
	v1.Post("/auth/login", authCtrl.HandleLogin)

	protected := v1.Group("", authCtrl.RequireProductAuth)
	protected.Get("/auth/me", authCtrl.HandleMe)
	protected.Post("/meetings/quick", meetCtrl.HandleQuickMeeting)
	protected.Post("/meetings/join", meetCtrl.HandleJoinMeeting)
}
