package systemsettings

import (
	"github.com/gofiber/fiber/v3"
)

// RegisterRoutes registers system settings routes under the provided admin group.
func RegisterRoutes(admin fiber.Router, ctrl *ProductAdminSystemSettingsController) {
	admin.Get("/system-settings", ctrl.HandleGetSettings)
	admin.Put("/system-settings/theme", ctrl.HandleUpdateTheme)
	admin.Put("/system-settings/smtp", ctrl.HandleUpdateSMTP)
	admin.Post("/system-settings/smtp/test", ctrl.HandleSendTestEmail)
	admin.Put("/system-settings/meeting-notes", ctrl.HandleUpdateMeetingNotes)
	admin.Delete("/system-settings/migration/room-notes", ctrl.HandleDeleteRoomNotesSettings)
}
