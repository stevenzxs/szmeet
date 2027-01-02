package controllers

import (
	"encoding/json"
	"errors"
	"strconv"

	"github.com/gofiber/fiber/v3"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
)

func (i *InsightsController) RegisterMinutesRoutes(router fiber.Router) {
	minutes := router.Group("/minutes")
	minutes.Post("/session", i.handleMinutesSession)
	minutes.Get("/status", i.handleMinutesStatus)
	minutes.Get("/summary-cards", i.handleMinutesCards)
	minutes.Post("/meeting-summary", i.handleMeetingSummary)
}

func (i *InsightsController) handleMinutesSession(c fiber.Ctx) error {
	if !fiber.Locals[bool](c, "isAdmin") {
		return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"status": false, "msg": "only admin can manage meeting minutes"})
	}
	var req models.MinutesRequest
	if err := json.Unmarshal(c.Body(), &req); err != nil || !req.Valid() {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid meeting minutes request"})
	}
	result, err := i.insightsModel.ControlMinutes(fiber.Locals[string](c, "roomId"), req)
	if err != nil {
		return i.minutesError(c, err)
	}
	return c.JSON(result)
}

func (i *InsightsController) handleMinutesStatus(c fiber.Ctx) error {
	result, err := i.insightsModel.ReadMinutes(fiber.Locals[string](c, "roomId"), 0, false)
	if err != nil {
		return i.minutesError(c, err)
	}
	return c.JSON(result.MinutesStatus)
}

func (i *InsightsController) handleMinutesCards(c fiber.Ctx) error {
	seq, err := strconv.ParseInt(c.Query("since_seq", "0"), 10, 64)
	if err != nil || seq < 0 {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid since_seq"})
	}
	result, err := i.insightsModel.ReadMinutes(fiber.Locals[string](c, "roomId"), seq, true)
	if err != nil {
		return i.minutesError(c, err)
	}
	return c.JSON(result)
}

func (i *InsightsController) minutesError(c fiber.Ctx, err error) error {
	if errors.Is(err, models.ErrMeetingNotesDisabled) {
		return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"status": false, "code": "MEETING_NOTES_DISABLED", "msg": "会议纪要已关闭，请联系管理员"})
	}
	if errors.Is(err, models.ErrMinutesForbidden) {
		return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"status": false, "msg": err.Error()})
	}
	i.logger.WithError(err).Warn("meeting minutes request failed")
	return c.Status(fiber.StatusServiceUnavailable).JSON(fiber.Map{"status": false, "msg": "meeting minutes temporarily unavailable"})
}
