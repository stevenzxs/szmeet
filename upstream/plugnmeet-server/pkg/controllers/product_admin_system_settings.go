package controllers

import (
	"errors"
	"fmt"

	"github.com/gofiber/fiber/v3"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
	"go.uber.org/fx"
)

type ProductAdminSystemSettingsController struct {
	SettingsModel *models.ProductAdminSystemSettingsModel
}

type ProductAdminSystemSettingsControllerArgs struct {
	fx.In
	SettingsModel *models.ProductAdminSystemSettingsModel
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
		if errors.Is(err, models.ErrInvalidTheme) {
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

	var req models.SmtpConfig
	if err := ctx.Bind().JSON(&req); err != nil {
		return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error":   "INVALID_REQUEST",
			"message": "Invalid request body",
		})
	}

	err := c.SettingsModel.UpdateSMTP(ctx.Context(), actor.ID, req)
	if err != nil {
		switch {
		case errors.Is(err, models.ErrInvalidSMTPConfig):
			return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
				"error":   "INVALID_SMTP_CONFIG",
				"message": "Invalid server address or port",
			})
		case errors.Is(err, models.ErrSMTPConnectionFailed):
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

	configured := req.Password != ""
	return ctx.JSON(fiber.Map{
		"success":    true,
		"configured": configured,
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
		case errors.Is(err, models.ErrSMTPNotConfigured):
			return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
				"error":   "SMTP_NOT_CONFIGURED",
				"message": "SMTP settings are not configured. Please save valid settings first.",
			})
		case errors.Is(err, models.ErrEmailSendFailed):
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

	var req models.MeetingNotesConfig
	if err := ctx.Bind().JSON(&req); err != nil {
		return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"error":   "INVALID_REQUEST",
			"message": "Invalid request body",
		})
	}

	err := c.SettingsModel.UpdateMeetingNotes(ctx.Context(), actor.ID, req)
	if err != nil {
		switch {
		case errors.Is(err, models.ErrInvalidNotesConfig):
			return ctx.Status(fiber.StatusBadRequest).JSON(fiber.Map{
				"error":   "INVALID_NOTES_CONFIG",
				"message": "Invalid configuration for provider '" + req.Provider + "'",
			})
		case errors.Is(err, models.ErrProviderValidationFailed):
			return ctx.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
				"error":   "PROVIDER_VALIDATION_FAILED",
				"message": "Cannot validate " + req.Provider + " configuration",
				"details": err.Error(),
			})
		default:
			return ctx.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
				"error":   "INTERNAL_ERROR",
				"message": "Failed to update meeting notes configuration",
			})
		}
	}

	return ctx.JSON(fiber.Map{
		"success":  true,
		"provider": req.Provider,
		"enabled":  req.Enabled,
	})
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
