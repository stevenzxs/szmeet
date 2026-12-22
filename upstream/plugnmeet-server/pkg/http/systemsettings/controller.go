package systemsettings

import (
	"errors"
	"fmt"

	"github.com/gofiber/fiber/v3"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	systemsettingservice "github.com/mynaparrot/plugnmeet-server/pkg/services/systemsettings"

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
	actor := fiber.Locals[*dbmodels.ProductUser](ctx, "productUser")

	var req struct {
		Theme string `json:"theme"`
	}
	if err := ctx.Bind().JSON(&req); err != nil {
		return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error":   "INVALID_REQUEST",
			"message": "Invalid request body",
		})
	}

	err := c.SettingsModel.UpdateTheme(ctx.Context(), actor.ID, req.Theme)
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
	actor := fiber.Locals[*dbmodels.ProductUser](ctx, "productUser")

	var req systemsettingservice.SmtpConfig
	if err := ctx.Bind().JSON(&req); err != nil {
		return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error":   "INVALID_REQUEST",
			"message": "Invalid request body",
		})
	}

	err := c.SettingsModel.UpdateSMTP(ctx.Context(), actor.ID, req)
	if err != nil {
		switch {
		case errors.Is(err, systemsettingservice.ErrInvalidSMTPConfig):
			return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
				"error":   "INVALID_SMTP_CONFIG",
				"message": "Invalid server address or port",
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
	if settings, err := c.SettingsModel.GetSettings(ctx.Context()); err == nil {
		if smtpMap, ok := settings["smtp"].(map[string]interface{}); ok {
			if saved, ok := smtpMap["passwordConfigured"].(bool); ok {
				configured = saved
			}
		}
	}
	return ctx.JSON(fiber.Map{
		"success":            true,
		"passwordConfigured": configured,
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

// HandleUpdateMeetingNotes updates meeting notes configuration
func (c *ProductAdminSystemSettingsController) HandleUpdateMeetingNotes(ctx fiber.Ctx) error {
	actor := fiber.Locals[*dbmodels.ProductUser](ctx, "productUser")

	var req struct {
		Enabled        bool        `json:"enabled"`
		Provider       string      `json:"provider,omitempty"`
		Prompt         string      `json:"prompt,omitempty"`
		ConfigProvider string      `json:"configProvider,omitempty"`
		Config         interface{} `json:"config,omitempty"`
	}
	if err := ctx.Bind().JSON(&req); err != nil {
		return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error":   "INVALID_REQUEST",
			"message": "Invalid request body",
		})
	}

	err := c.SettingsModel.UpdateMeetingNotes(
		ctx.Context(),
		actor.ID,
		req.Enabled,
		req.Provider,
		req.Prompt,
		req.ConfigProvider,
		req.Config,
	)
	if err != nil {
		switch {
		case errors.Is(err, systemsettingservice.ErrInvalidNotesConfig):
			providerMsg := ""
			if req.Provider != "" {
				providerMsg = " for provider '" + req.Provider + "'"
			}
			return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
				"error":   "INVALID_NOTES_CONFIG",
				"message": "Invalid configuration" + providerMsg,
			})
		case errors.Is(err, systemsettingservice.ErrProviderValidationFailed):
			providerMsg := ""
			if req.Provider != "" {
				providerMsg = req.Provider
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
	actor := fiber.Locals[*dbmodels.ProductUser](ctx, "productUser")

	deletedCount, err := c.SettingsModel.DeleteRoomNotesSettings(ctx.Context(), actor.ID)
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
