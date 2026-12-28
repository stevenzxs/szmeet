package controllers

import (
	"errors"

	"github.com/gofiber/fiber/v3"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
)

// UpdateRoomTitlePath is the room-token authenticated route, mounted under /api
// so the external contract is POST /api/room/updateTitle.
const UpdateRoomTitlePath = "/room/updateTitle"

type updateRoomTitleReq struct {
	Title string `json:"title"`
}

// HandleUpdateRoomTitle updates the title of the current running meeting for
// room admins. The target room is always derived from the authenticated room
// token locals; any client-supplied room_id is ignored.
func (rc *RoomController) HandleUpdateRoomTitle(c fiber.Ctx) error {
	c.Set(fiber.HeaderCacheControl, "no-store")

	isAdmin := fiber.Locals[bool](c, "isAdmin")
	if !isAdmin {
		return writeRoomTitleError(c, fiber.StatusForbidden, "room_title_forbidden", models.ErrRoomTitleForbidden.Error())
	}

	roomId := fiber.Locals[string](c, "roomId")
	roomSid := fiber.Locals[string](c, "roomSid")
	roomDbTableId := fiber.Locals[uint64](c, "roomDbTableId")
	requestedUserId := fiber.Locals[string](c, "requestedUserId")
	if roomId == "" || roomSid == "" || roomDbTableId == 0 || requestedUserId == "" {
		return writeRoomTitleError(c, fiber.StatusUnauthorized, "room_title_room_inactive", models.ErrRoomTitleRoomInactive.Error())
	}

	req := new(updateRoomTitleReq)
	if err := c.Bind().JSON(req); err != nil {
		return writeRoomTitleError(c, fiber.StatusBadRequest, "invalid_request", "invalid request body")
	}

	title, err := rc.RoomModel.UpdateRoomTitle(c.Context(), roomId, roomSid, roomDbTableId, requestedUserId, req.Title)
	if err != nil {
		switch {
		case errors.Is(err, models.ErrRoomTitleEmpty):
			return writeRoomTitleError(c, fiber.StatusBadRequest, "room_title_empty", err.Error())
		case errors.Is(err, models.ErrRoomTitleTooLong):
			return writeRoomTitleError(c, fiber.StatusBadRequest, "room_title_too_long", err.Error())
		case errors.Is(err, models.ErrRoomTitleForbidden):
			return writeRoomTitleError(c, fiber.StatusForbidden, "room_title_forbidden", err.Error())
		case errors.Is(err, models.ErrRoomTitleRoomInactive):
			return writeRoomTitleError(c, fiber.StatusUnauthorized, "room_title_room_inactive", err.Error())
		default:
			return writeRoomTitleError(c, fiber.StatusInternalServerError, "room_title_update_failed", models.ErrRoomTitleUpdateFailed.Error())
		}
	}

	return c.JSON(fiber.Map{
		"status":  true,
		"msg":     "room title updated",
		"room_id": roomId,
		"title":   title,
	})
}

func writeRoomTitleError(c fiber.Ctx, status int, code, msg string) error {
	return c.Status(status).JSON(fiber.Map{"status": false, "code": code, "msg": msg})
}
