package controllers

import (
	"errors"
	"strings"

	"github.com/gofiber/fiber/v3"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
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
	if errors.Is(err, gorm.ErrRecordNotFound) || (err == nil && download.Content == nil) {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"status": false, "msg": "meeting minutes not found"})
	}
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to load meeting minutes"})
	}
	return c.JSON(fiber.Map{
		"status": true, "room_id": download.RoomID, "title": download.Title,
		"filename": "meeting-minutes-" + download.RoomID + ".md", "content": *download.Content,
	})
}
