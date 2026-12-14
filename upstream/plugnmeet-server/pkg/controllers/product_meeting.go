package controllers

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
	"go.uber.org/fx"
)

type productRoomCreator interface {
	CreateRoom(userCtx context.Context, r *plugnmeet.CreateRoomReq) (*plugnmeet.ActiveRoomInfo, error)
	IsRoomActive(r *plugnmeet.IsRoomActiveReq) (*plugnmeet.IsRoomActiveRes, *plugnmeet.NatsKvRoomInfo, *plugnmeet.RoomMetadata)
}

type productJoinTokenIssuer interface {
	GetPNMJoinToken(ctx context.Context, g *plugnmeet.GenerateTokenReq, backToMainRoom bool) (string, error)
}

type ProductMeetingController struct {
	rooms  productRoomCreator
	tokens productJoinTokenIssuer
}

type ProductMeetingControllerArgs struct {
	fx.In
	Rooms  *models.RoomModel
	Tokens *models.UserModel
}

func NewProductMeetingController(args ProductMeetingControllerArgs) *ProductMeetingController {
	return newProductMeetingController(args.Rooms, args.Tokens)
}

func newProductMeetingController(rooms productRoomCreator, tokens productJoinTokenIssuer) *ProductMeetingController {
	return &ProductMeetingController{rooms: rooms, tokens: tokens}
}

func newProductRoomID() string {
	var b [5]byte
	u := uuid.New()
	copy(b[:], u[:5])
	n := uint64(0)
	for _, v := range b {
		n = (n << 8) | uint64(v)
	}
	return fmt.Sprintf("%09d", n%1000000000)
}

func (mc *ProductMeetingController) HandleQuickMeeting(c fiber.Ctx) error {
	user := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	var req struct {
		Title    string `json:"title"`
		Nickname string `json:"nickname"`
	}
	_ = c.Bind().JSON(&req)
	title := strings.TrimSpace(req.Title)
	if title == "" {
		title = fmt.Sprintf("%s 的快速会议", user.Username)
	}
	if len(title) > 200 {
		title = title[:200]
	}
	nickname := strings.TrimSpace(req.Nickname)
	if nickname == "" {
		nickname = user.Username
	}

	roomID := newProductRoomID()
	reqRoom := &plugnmeet.CreateRoomReq{
		RoomId: roomID,
		Metadata: &plugnmeet.RoomMetadata{
			RoomTitle:   title,
			IsRecording: false,
			RoomFeatures: &plugnmeet.RoomCreateFeatures{
				AllowWebcams:            true,
				AllowScreenShare:        true,
				AllowViewOtherWebcams:   true,
				AllowViewOtherUsersList: true,
				RoomDuration:            new(uint64(0)),
			},
		},
	}
	if _, err := mc.rooms.CreateRoom(c.RequestCtx(), reqRoom); err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to create meeting room"})
	}
	return mc.issueJoinToken(c, user, roomID, nickname, true)
}

func (mc *ProductMeetingController) HandleJoinMeeting(c fiber.Ctx) error {
	user := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	var req struct {
		RoomId   string `json:"room_id"`
		Nickname string `json:"nickname"`
	}
	if err := c.Bind().JSON(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid request body"})
	}
	roomID := strings.TrimSpace(req.RoomId)
	if roomID == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "room_id is required"})
	}
	active, _, _ := mc.rooms.IsRoomActive(&plugnmeet.IsRoomActiveReq{RoomId: roomID})
	if active == nil || !active.GetIsActive() {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"status": false, "msg": "room is not active"})
	}
	nickname := strings.TrimSpace(req.Nickname)
	if nickname == "" {
		nickname = user.Username
	}
	return mc.issueJoinToken(c, user, roomID, nickname, false)
}

func (mc *ProductMeetingController) issueJoinToken(c fiber.Ctx, user *dbmodels.ProductUser, roomID, nickname string, isHost bool) error {
	// Prefix product user IDs so they cannot collide with upstream internal identities.
	userID := fmt.Sprintf("u-%d-%s", user.ID, uuid.NewString()[:8])
	tok, err := mc.tokens.GetPNMJoinToken(c.RequestCtx(), &plugnmeet.GenerateTokenReq{
		RoomId: roomID,
		UserInfo: &plugnmeet.UserInfo{
			Name:    nickname,
			UserId:  userID,
			IsAdmin: isHost,
		},
	}, false)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to issue meeting token"})
	}
	return c.JSON(fiber.Map{
		"status":     true,
		"room_id":    roomID,
		"token":      tok,
		"expires_in": int((10 * time.Minute).Seconds()),
	})
}
