package systemsettings

import (
	"github.com/gofiber/fiber/v3"
)

// RegisterRoutes registers system settings routes under the provided admin
// group. For backward compatibility it accepts either:
//   - a single middleware list (no read/update distinction), or
//   - two lists: the first guards reads (GET) and the second guards every
//     mutation route.
//
// Fiber runs every handler in order, so route-level middlewares must be
// registered before the controller handler.
func RegisterRoutes(admin fiber.Router, ctrl *ProductAdminSystemSettingsController, mw ...[]fiber.Handler) {
	var readMW, updateMW []fiber.Handler
	switch len(mw) {
	case 0:
	case 1:
		readMW, updateMW = mw[0], mw[0]
	default:
		readMW, updateMW = mw[0], mw[1]
	}
	first := func(guards []fiber.Handler, handler fiber.Handler) (any, []any) {
		if len(guards) == 0 {
			return handler, nil
		}
		rest := make([]any, 0, len(guards))
		for _, g := range guards[1:] {
			rest = append(rest, g)
		}
		rest = append(rest, handler)
		return guards[0], rest
	}
	h, rest := first(readMW, ctrl.HandleGetSettings)
	admin.Get("/system-settings", h, rest...)
	h, rest = first(updateMW, ctrl.HandleUpdateTheme)
	admin.Put("/system-settings/theme", h, rest...)
	h, rest = first(updateMW, ctrl.HandleUpdateSMTP)
	admin.Put("/system-settings/smtp", h, rest...)
	h, rest = first(updateMW, ctrl.HandleSendTestEmail)
	admin.Post("/system-settings/smtp/test", h, rest...)
	h, rest = first(updateMW, ctrl.HandleUpdateMeetingNotes)
	admin.Put("/system-settings/meeting-notes", h, rest...)
	h, rest = first(updateMW, ctrl.HandleDeleteRoomNotesSettings)
	admin.Delete("/system-settings/migration/room-notes", h, rest...)
}
