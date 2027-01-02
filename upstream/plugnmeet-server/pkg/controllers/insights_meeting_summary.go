package controllers

import (
	"errors"

	"github.com/gofiber/fiber/v3"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
)

func (i *InsightsController) handleMeetingSummary(c fiber.Ctx) error {
	setNoStoreHeaders(c)
	if !fiber.Locals[bool](c, "isAdmin") {
		return meetingSummaryError(c, 403, "summary_forbidden", "only room admins can generate a meeting summary")
	}
	roomID := fiber.Locals[string](c, "roomId")
	sid := fiber.Locals[string](c, "roomSid")
	tableID := fiber.Locals[uint64](c, "roomDbTableId")
	if roomID == "" || sid == "" || tableID == 0 {
		return meetingSummaryError(c, 401, "summary_room_inactive", "meeting room session is no longer active")
	}
	if i.insightsModel == nil {
		return meetingSummaryError(c, 503, "summary_unavailable", "meeting summary is temporarily unavailable")
	}
	content, err := i.insightsModel.GenerateMeetingSummary(c.Context(), roomID, sid, tableID)
	if err != nil {
		status, code, msg := meetingSummaryErrorResponse(err)
		if status >= 500 && i.logger != nil {
			i.logger.WithField("code", code).Warn("meeting summary request failed")
		}
		return meetingSummaryError(c, status, code, msg)
	}
	return c.JSON(fiber.Map{
		"status": true, "room_id": roomID, "filename": "meeting-summary-" + roomID + ".md", "content": content,
	})
}

func meetingSummaryErrorResponse(err error) (status int, code, msg string) {
	switch {
	case errors.Is(err, models.ErrMeetingNotesDisabled):
		return 403, "MEETING_NOTES_DISABLED", "会议纪要已关闭，请联系管理员"
	case errors.Is(err, models.ErrSummaryRoomChanged):
		return 401, "summary_room_inactive", "meeting room session is no longer active"
	case errors.Is(err, models.ErrMinutesForbidden):
		return 403, "summary_forbidden", "meeting summary is not allowed in this room"
	case errors.Is(err, models.ErrSummaryNoTranscript):
		return 409, "no_transcript", "no finalized transcript is available"
	case errors.Is(err, models.ErrSummaryBusy):
		return 429, "summary_in_progress", "a meeting summary is already being generated"
	case errors.Is(err, models.ErrSummaryTooLarge):
		return 422, "transcript_too_large", "the finalized transcript is too large to summarize"
	case errors.Is(err, models.ErrSummaryTimeout):
		return 504, "summary_timeout", "meeting summary generation timed out"
	case errors.Is(err, models.ErrSummaryGeneration):
		return 502, "summary_generation_failed", "meeting summary generation failed"
	default:
		return 503, "summary_unavailable", "meeting summary is temporarily unavailable"
	}
}

func meetingSummaryError(c fiber.Ctx, status int, code, msg string) error {
	return c.Status(status).JSON(fiber.Map{"status": false, "code": code, "msg": msg})
}
