package systemsettings

import (
	"errors"
	"fmt"

	"github.com/gofiber/fiber/v3"
	systemsettingservice "github.com/mynaparrot/plugnmeet-server/pkg/services/systemsettings"
	systemsettingsmerge "github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/merge"

	"go.uber.org/fx"
)

type ProductAdminSystemSettingsController struct {
	SettingsModel *systemsettingservice.ProductAdminSystemSettingsModel
}

type ProductAdminSystemSettingsControllerArgs struct {
	fx.In
	SettingsModel *systemsettingservice.ProductAdminSystemSettingsModel
}

func NewProductAdminSystemSettingsController(args ProductAdminSystemSettingsControllerArgs) *ProductAdminSystemSettingsController {
	return &ProductAdminSystemSettingsController{SettingsModel: args.SettingsModel}
}

// HandleGetSettings gets system settings with sanitized secrets
func (c *ProductAdminSystemSettingsController) HandleGetSettings(ctx fiber.Ctx) error {
	settings, err := c.SettingsModel.GetSettings(ctx.Context())
	if err != nil {
		return ctx.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"error":   "INTERNAL_ERROR",
			"message": "Failed to retrieve system settings",
		})
	}

	return ctx.JSON(settings)
}

// HandleUpdateTheme updates the global theme
func (c *ProductAdminSystemSettingsController) HandleUpdateTheme(ctx fiber.Ctx) error {
	actor := fiber.Locals[actorIdentity](ctx, "productUser")

	var req struct {
		Theme string `json:"theme"`
	}
	if err := ctx.Bind().JSON(&req); err != nil {
		return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error":   "INVALID_REQUEST",
			"message": "Invalid request body",
		})
	}

	err := c.SettingsModel.UpdateTheme(ctx.Context(), actor.GetID(), req.Theme)
	if err != nil {
		if errors.Is(err, systemsettingservice.ErrInvalidTheme) {
			return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
				"error":   "INVALID_THEME",
				"message": "Theme must be 'light' or 'dark'",
			})
		}
		return ctx.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"error":   "INTERNAL_ERROR",
			"message": "Failed to update theme",
		})
	}

	return ctx.JSON(fiber.Map{
		"success": true,
		"theme":   req.Theme,
	})
}

// HandleUpdateSMTP updates SMTP configuration
func (c *ProductAdminSystemSettingsController) HandleUpdateSMTP(ctx fiber.Ctx) error {
	actor := fiber.Locals[actorIdentity](ctx, "productUser")

	var req systemsettingservice.SmtpConfig
	if err := ctx.Bind().JSON(&req); err != nil {
		return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error":   "INVALID_REQUEST",
			"message": "Invalid request body",
		})
	}

	err := c.SettingsModel.UpdateSMTP(ctx.Context(), actor.GetID(), req)
	if err != nil {
		switch {
		case errors.Is(err, systemsettingservice.ErrInvalidSMTPConfig):
			return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
				"error":   "INVALID_SMTP_CONFIG",
				"message": "Invalid server address or port",
			})
		case errors.Is(err, systemsettingservice.ErrInvalidSMTPFromName):
			return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
				"error":   "INVALID_SMTP_CONFIG",
				"message": "Invalid sender name: at most 128 characters and no control characters",
			})
		case errors.Is(err, systemsettingservice.ErrSMTPConnectionFailed):
			return ctx.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
				"error":   "SMTP_CONNECTION_FAILED",
				"message": "Cannot connect to SMTP server",
				"details": err.Error(),
			})
		default:
			return ctx.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
				"error":   "INTERNAL_ERROR",
				"message": "Failed to update SMTP configuration",
			})
		}
	}

	// Return the actual saved password configuration state
	configured := req.Password != ""
	passwordNeedsReentry := false
	if settings, err := c.SettingsModel.GetSettings(ctx.Context()); err == nil {
		if smtpMap, ok := settings["smtp"].(map[string]interface{}); ok {
			if saved, ok := smtpMap["passwordConfigured"].(bool); ok {
				configured = saved
			}
			if needsReentry, ok := smtpMap["passwordNeedsReentry"].(bool); ok {
				passwordNeedsReentry = needsReentry
			}
		}
	}
	return ctx.JSON(fiber.Map{
		"success":              true,
		"passwordConfigured":   configured,
		"passwordNeedsReentry": passwordNeedsReentry,
	})
}

// HandleSendTestEmail sends a test email using saved SMTP configuration
func (c *ProductAdminSystemSettingsController) HandleSendTestEmail(ctx fiber.Ctx) error {
	var req struct {
		ToEmail string `json:"toEmail"`
	}
	if err := ctx.Bind().JSON(&req); err != nil {
		return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error":   "INVALID_REQUEST",
			"message": "Invalid request body",
		})
	}

	if req.ToEmail == "" {
		return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error":   "INVALID_EMAIL",
			"message": "Email address is required",
		})
	}

	err := c.SettingsModel.SendTestEmail(ctx.Context(), req.ToEmail)
	if err != nil {
		switch {
		case errors.Is(err, systemsettingservice.ErrSMTPNotConfigured):
			return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
				"error":   "SMTP_NOT_CONFIGURED",
				"message": "SMTP settings are not configured. Please save valid settings first.",
			})
		case errors.Is(err, systemsettingservice.ErrEmailSendFailed):
			return ctx.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
				"error":   "EMAIL_SEND_FAILED",
				"message": "Failed to send test email",
				"details": err.Error(),
			})
		case errors.Is(err, systemsettingservice.ErrSecretNeedsReentry):
			return ctx.Status(fiber.StatusConflict).JSON(fiber.Map{
				"error":   "CREDENTIALS_NEED_REENTRY",
				"message": "Stored SMTP credential cannot be decrypted with the current server secret. Re-enter and save it in system settings.",
			})
		default:
			return ctx.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
				"error":   "INTERNAL_ERROR",
				"message": "Failed to send test email",
			})
		}
	}

	return ctx.JSON(fiber.Map{
		"success": true,
		"message": "Test email sent successfully to " + req.ToEmail,
	})
}

// HandleUpdateMeetingNotes updates meeting notes configuration using a partial
// patch. Fields that are absent from the JSON body (enabled/provider/prompt) are
// left unchanged, so switching provider or editing one provider's config never
// silently disables meeting notes or wipes another provider's settings.
func (c *ProductAdminSystemSettingsController) HandleUpdateMeetingNotes(ctx fiber.Ctx) error {
	actor := fiber.Locals[actorIdentity](ctx, "productUser")

	var req systemsettingsmerge.MeetingNotesPatch
	if err := ctx.Bind().JSON(&req); err != nil {
		return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error":   "INVALID_REQUEST",
			"message": "Invalid request body",
		})
	}

	err := c.SettingsModel.UpdateMeetingNotes(ctx.Context(), actor.GetID(), req)
	if err != nil {
		switch {
		case errors.Is(err, systemsettingservice.ErrInvalidNotesConfig):
			providerMsg := ""
			if req.Provider != nil && *req.Provider != "" {
				providerMsg = " for provider '" + *req.Provider + "'"
			}
			return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
				"error":   "INVALID_NOTES_CONFIG",
				"message": "Invalid configuration" + providerMsg,
			})
		case errors.Is(err, systemsettingservice.ErrProviderValidationFailed):
			providerMsg := ""
			if req.Provider != nil {
				providerMsg = *req.Provider
			}
			return ctx.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
				"error":   "PROVIDER_VALIDATION_FAILED",
				"message": "Cannot validate " + providerMsg + " configuration",
				"details": err.Error(),
			})
		default:
			return ctx.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
				"error":   "INTERNAL_ERROR",
				"message": "Failed to update meeting notes configuration",
			})
		}
	}

	// Get updated settings to return complete meetingNotes configuration
	settings, err := c.SettingsModel.GetSettings(ctx.Context())
	if err != nil {
		return ctx.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"error":   "INTERNAL_ERROR",
			"message": "Updated successfully but failed to retrieve settings",
		})
	}

	response := fiber.Map{
		"success": true,
	}

	// Include complete meetingNotes configuration in response
	if meetingNotes, ok := settings["meetingNotes"]; ok {
		response["meetingNotes"] = meetingNotes
	}

	return ctx.JSON(response)
}

// HandleDeleteRoomNotesSettings deletes old room-level notes configuration
func (c *ProductAdminSystemSettingsController) HandleDeleteRoomNotesSettings(ctx fiber.Ctx) error {
	actor := fiber.Locals[actorIdentity](ctx, "productUser")

	deletedCount, err := c.SettingsModel.DeleteRoomNotesSettings(ctx.Context(), actor.GetID())
	if err != nil {
		return ctx.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"error":   "INTERNAL_ERROR",
			"message": "Failed to delete room notes settings",
		})
	}

	return ctx.JSON(fiber.Map{
		"success":      true,
		"deletedRooms": deletedCount,
		"message":      fmt.Sprintf("Deleted room-level notes settings from %d rooms", deletedCount),
	})
}
