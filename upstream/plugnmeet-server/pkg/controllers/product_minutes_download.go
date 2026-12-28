package controllers

import (
	"context"
	"errors"
	"strings"

	"github.com/gofiber/fiber/v3"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
	"gorm.io/gorm"
)

func (ac *ProductAdminMeetingController) HandleMinutesDownload(c fiber.Ctx) error {
	setNoStoreHeaders(c)
	roomID := strings.TrimSpace(c.Params("roomId"))
	if roomID == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "room_id is required"})
	}
	user := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	download, err := ac.history.MeetingMinutesDownload(c.RequestCtx(), roomID, user)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return historyMinutesError(c, fiber.StatusNotFound, "minutes_not_found", "暂无会议纪要")
	}
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"status": false, "code": "minutes_unavailable", "error": "minutes_unavailable",
			"msg": "failed to load meeting minutes",
		})
	}
	var content string
	if ac.minutes != nil {
		content, err = ac.minutes.ResolveHistoryMeetingMinutes(c.RequestCtx(), download)
	} else {
		content, err = resolveHistoryMinutesWithoutService(download)
	}
	if err != nil {
		switch {
		case errors.Is(err, models.ErrMinutesNotFound):
			return historyMinutesError(c, fiber.StatusNotFound, "minutes_not_found", "暂无会议纪要")
		case errors.Is(err, models.ErrMinutesGenerating):
			c.Set("Retry-After", "5")
			return historyMinutesError(c, fiber.StatusConflict, "minutes_generating", "会议纪要正在生成中，请稍后重试")
		case errors.Is(err, models.ErrMinutesTooLarge):
			return historyMinutesError(c, fiber.StatusUnprocessableEntity, "transcript_too_large", "转写内容超出可生成会议纪要的长度")
		case errors.Is(err, models.ErrSummaryTimeout):
			return historyMinutesError(c, fiber.StatusGatewayTimeout, "summary_timeout", "会议纪要生成超时，请稍后重试")
		case errors.Is(err, models.ErrSummaryGeneration):
			return historyMinutesError(c, fiber.StatusBadGateway, "summary_generation_failed", "会议纪要生成失败，请重试")
		case errors.Is(err, context.Canceled):
			return historyMinutesError(c, fiber.StatusServiceUnavailable, "minutes_unavailable", "会议纪要暂不可用，请稍后重试")
		default:
			return historyMinutesError(c, fiber.StatusServiceUnavailable, "minutes_unavailable", "会议纪要暂不可用，请稍后重试")
		}
	}
	return c.JSON(fiber.Map{
		"status": true, "room_id": download.RoomID, "title": download.Title,
		"filename": "meeting-minutes-" + download.RoomID + ".md", "content": content,
	})
}

func historyMinutesError(c fiber.Ctx, status int, code, msg string) error {
	return c.Status(status).JSON(fiber.Map{
		"status": false, "code": code, "error": code, "msg": msg,
	})
}

// resolveHistoryMinutesWithoutService supports cached-ready reads in tests or
// degraded deployments without provider dependencies; it never returns legacy
// format and never fabricates a document.
func resolveHistoryMinutesWithoutService(record models.HistoryMeetingMinutesRecord) (string, error) {
	if !record.Finished {
		return "", models.ErrMinutesNotFound
	}
	switch record.MinutesStatus {
	case dbmodels.MinutesStatusReady:
		if content := strings.TrimSpace(record.MinutesContent); strings.HasPrefix(content, "# 会议纪要") && strings.Contains(content, "## ") {
			return record.MinutesContent, nil
		}
		return "", models.ErrMinutesUnavailable
	case dbmodels.MinutesStatusGenerating:
		return "", models.ErrMinutesGenerating
	case dbmodels.MinutesStatusUnavailable:
		if record.MinutesError == dbmodels.MinutesErrorTooLarge {
			return "", models.ErrMinutesTooLarge
		}
		return "", models.ErrMinutesUnavailable
	}
	if content := strings.TrimSpace(record.MinutesContent); strings.HasPrefix(content, "# 会议纪要") && strings.Contains(content, "## ") {
		return record.MinutesContent, nil
	}
	return "", models.ErrMinutesUnavailable
}
