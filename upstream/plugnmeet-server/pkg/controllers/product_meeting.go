package controllers

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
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
	rooms         productRoomCreator
	tokens        productJoinTokenIssuer
	tokenValidity time.Duration
}

type ProductMeetingControllerArgs struct {
	fx.In
	App    *config.AppConfig
	Rooms  *models.RoomModel
	Tokens *models.UserModel
}

func NewProductMeetingController(args ProductMeetingControllerArgs) *ProductMeetingController {
	validity := 10 * time.Minute
	if args.App != nil && args.App.Client.TokenValidity != nil && *args.App.Client.TokenValidity > 0 {
		validity = *args.App.Client.TokenValidity
	}
	return &ProductMeetingController{rooms: args.Rooms, tokens: args.Tokens, tokenValidity: validity}
}

func newProductMeetingController(rooms productRoomCreator, tokens productJoinTokenIssuer) *ProductMeetingController {
	return &ProductMeetingController{rooms: rooms, tokens: tokens, tokenValidity: 10 * time.Minute}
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
	title := truncateRunes(strings.TrimSpace(req.Title), 200)
	if title == "" {
		title = fmt.Sprintf("%s 的快速会议", user.Username)
	}
	nickname := truncateRunes(strings.TrimSpace(req.Nickname), 64)
	if nickname == "" {
		nickname = truncateRunes(user.Username, 64)
	}

	roomID, err := mc.allocateRoomID(c.RequestCtx(), title)
	if err != nil {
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
	nickname := truncateRunes(strings.TrimSpace(req.Nickname), 64)
	if nickname == "" {
		nickname = truncateRunes(user.Username, 64)
	}
	return mc.issueJoinToken(c, user, roomID, nickname, false)
}

func truncateRunes(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max])
}

func (mc *ProductMeetingController) allocateRoomID(ctx context.Context, title string) (string, error) {
	for attempt := 0; attempt < 5; attempt++ {
		roomID := newProductRoomID()
		active, _, _ := mc.rooms.IsRoomActive(&plugnmeet.IsRoomActiveReq{RoomId: roomID})
		if active != nil && active.GetIsActive() {
			continue
		}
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
		if _, err := mc.rooms.CreateRoom(ctx, reqRoom); err != nil {
			return "", err
		}
		return roomID, nil
	}
	return "", fmt.Errorf("could not allocate unique room id")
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
		"expires_in": int(mc.tokenValidity.Seconds()),
	})
}
