package controllers

import (
	"context"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
	systemsettingsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/systemsettings"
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
	schedule      *models.ProductScheduleModel
	history       *models.ProductHistoryModel
	settings      *systemsettingsservice.ProductAdminSystemSettingsModel
	tokenValidity time.Duration
}

type ProductMeetingControllerArgs struct {
	fx.In
	App      *config.AppConfig
	Rooms    *models.RoomModel
	Tokens   *models.UserModel
	Schedule *models.ProductScheduleModel
	History  *models.ProductHistoryModel
	Settings *systemsettingsservice.ProductAdminSystemSettingsModel
}

func NewProductMeetingController(args ProductMeetingControllerArgs) *ProductMeetingController {
	validity := 10 * time.Minute
	if args.App != nil && args.App.Client.TokenValidity != nil && *args.App.Client.TokenValidity > 0 {
		validity = *args.App.Client.TokenValidity
	}
	return &ProductMeetingController{
		rooms: args.Rooms, tokens: args.Tokens,
		schedule: args.Schedule, history: args.History, settings: args.Settings,
		tokenValidity: validity,
	}
}

// SetSettings injects the system settings model (used by tests and optional
// wiring) so join responses can report the global meeting-notes switch.
func (mc *ProductMeetingController) SetSettings(settings *systemsettingsservice.ProductAdminSystemSettingsModel) {
	mc.settings = settings
}

// meetingNotesEnabled reports whether meeting notes are globally enabled for
// this request. Without a settings model it reports false.
func (mc *ProductMeetingController) meetingNotesEnabled(c fiber.Ctx) bool {
	if mc == nil || mc.settings == nil {
		return false
	}
	return mc.settings.IsMeetingNotesEnabled(c.RequestCtx())
}

func (mc *ProductMeetingController) SetScheduleAndHistory(schedule *models.ProductScheduleModel, history *models.ProductHistoryModel) {
	mc.schedule = schedule
	mc.history = history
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

	room, err := mc.allocateRoomID(c.RequestCtx(), title, true)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to create meeting room"})
	}
	if mc.schedule != nil {
		// Persist the quick meeting so it appears in history. A failure here
		// must not break the join flow; RecordQuickMeeting logs the failure.
		_ = mc.schedule.RecordQuickMeeting(c.RequestCtx(), user, room.GetRoomId(), title, nickname, room.GetSid())
	}
	return mc.issueJoinToken(c, user, room.GetRoomId(), nickname, true)
}

func (mc *ProductMeetingController) HandleJoinMeeting(c fiber.Ctx) error {
	user := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	var req struct {
		RoomId   string `json:"room_id"`
		Nickname string `json:"nickname"`
		Password string `json:"password"`
		HostKey  string `json:"host_key"`
	}
	if err := c.Bind().JSON(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid request body"})
	}
	roomID := strings.TrimSpace(req.RoomId)
	if roomID == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "room_id is required"})
	}

	isHost := false
	var scheduled *dbmodels.ScheduledMeeting
	if mc.schedule != nil {
		mtg, err := mc.schedule.GetByRoomID(c.RequestCtx(), roomID)
		if err == nil {
			scheduled = mtg
			if mtg.Status == dbmodels.MeetingStatusCancelled {
				return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": models.ErrMeetingCancelled.Error()})
			}
			if mtg.Status == dbmodels.MeetingStatusEnded {
				return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": models.ErrMeetingEnded.Error()})
			}
			// Hard deadline: no join credential may be issued at or after the
			// scheduled end, even before the janitor flips the row to ended.
			if models.ScheduledMeetingWindowExpired(mtg, time.Now().UTC()) {
				return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": models.ErrMeetingEnded.Error()})
			}
			if req.HostKey != "" {
				if !mc.schedule.VerifyHostKey(mtg, req.HostKey) {
					return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"status": false, "msg": models.ErrInvalidHostKey.Error()})
				}
				isHost = true
			} else if !mc.schedule.VerifyPassword(mtg, req.Password) {
				return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"status": false, "msg": models.ErrMeetingPasswordRequired.Error()})
			}
			if mtg.HostUserID == user.ID {
				isHost = true
			}
		}
	}

	active, _, _ := mc.rooms.IsRoomActive(&plugnmeet.IsRoomActiveReq{RoomId: roomID})
	if active == nil || !active.GetIsActive() {
		// Quick meetings can only be rejoined while active. Their meeting row may
		// still be active while the room's timeout cleanup is running.
		if scheduled == nil || scheduled.Kind == dbmodels.MeetingKindQuick || !isHost {
			return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"status": false, "msg": "room is not active"})
		}
		room, err := mc.createRoom(c.RequestCtx(), roomID, scheduled.Title, false, &scheduled.StartTime, &scheduled.DurationMinutes)
		if err != nil {
			return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to start scheduled meeting"})
		}
		if err = mc.schedule.BindStartedRoom(c.RequestCtx(), scheduled.ID, room.GetSid()); err != nil {
			return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to associate scheduled meeting room"})
		}
	}
	nickname := truncateRunes(strings.TrimSpace(req.Nickname), 64)
	if nickname == "" {
		nickname = truncateRunes(user.Username, 64)
	}
	return mc.issueJoinToken(c, user, roomID, nickname, isHost)
}

func (mc *ProductMeetingController) HandleInviteInfo(c fiber.Ctx) error {
	user := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	roomID := strings.TrimSpace(c.Params("roomId"))
	if roomID == "" || mc.schedule == nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "room_id is required"})
	}
	active, _, meta := mc.rooms.IsRoomActive(&plugnmeet.IsRoomActiveReq{RoomId: roomID})
	if active == nil || !active.GetIsActive() {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"status": false, "msg": "room is not active"})
	}
	title := ""
	hasPassword := false
	isHost := user.Role == dbmodels.RoleAdmin
	if mtg, err := mc.schedule.GetByRoomID(c.RequestCtx(), roomID); err == nil {
		title = mtg.Title
		hasPassword = mtg.PasswordHash != ""
		isHost = isHost || mtg.HostUserID == user.ID
	} else if meta != nil {
		title = meta.GetRoomTitle()
	}
	return c.JSON(fiber.Map{
		"status":              true,
		"room_id":             roomID,
		"title":               title,
		"has_password":        hasPassword,
		"is_host":             isHost,
		"meetingNotesEnabled": mc.meetingNotesEnabled(c),
	})
}

func (mc *ProductMeetingController) HandleHistory(c fiber.Ctx) error {
	setNoStoreHeaders(c)
	user := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	if mc.history == nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "history unavailable"})
	}
	p := parseListPagination(c)
	list, total, page, err := mc.history.ListHistoryPage(c.RequestCtx(), user, user.Role == dbmodels.RoleAdmin && c.Query("scope") == "all", models.HistoryListOptions{
		Keyword:   c.Query("keyword"),
		Recording: c.Query("recording"),
		Page:      p.Page,
		PageSize:  p.PageSize,
		Paged:     p.Paged,
	})
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to list history"})
	}
	out := make([]fiber.Map, 0, len(list))
	for _, item := range list {
		out = append(out, fiber.Map{
			"room_id":        item.RoomID,
			"title":          item.Title,
			"start_time":     item.StartTime.Format(time.RFC3339),
			"end_time":       item.EndTime.Format(time.RFC3339),
			"status":         item.Status,
			"has_recording":  item.HasRecording,
			"has_summary":    item.HasSummary,
			"has_minutes":    item.HasMinutes,
			"minutes_status": item.MinutesStatus,
			"is_owner":       item.HostUserID == user.ID,
		})
	}
	resp := fiber.Map{"status": true, "meetings": out}
	for k, v := range listMeta(p, total, len(out)) {
		resp[k] = v
	}
	resp["page"] = page
	return c.JSON(resp)
}

func truncateRunes(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max])
}

func (mc *ProductMeetingController) createRoom(ctx context.Context, roomID, title string, isQuickMeeting bool, scheduledStartTime *time.Time, durationMinutes *int) (*plugnmeet.ActiveRoomInfo, error) {
	req := &plugnmeet.CreateRoomReq{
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
	// Quick meetings use a fixed 5-minute empty timeout.
	if isQuickMeeting {
		emptyTimeout := uint32(300) // 5 minutes
		req.EmptyTimeout = &emptyTimeout
		log.Printf("[EMPTY_TIMEOUT_VERIFICATION] Room %s: isQuickMeeting=true, EmptyTimeout=%d seconds (5 minutes)", roomID, emptyTimeout)
	} else if scheduledStartTime != nil && durationMinutes != nil {
		// Scheduled meetings: empty_timeout = max(300, (scheduledEndTime - now) + 300)
		// This keeps the room alive until 5 minutes after the scheduled end time.
		scheduledEndTime := scheduledStartTime.Add(time.Duration(*durationMinutes) * time.Minute)
		remainingSeconds := int(scheduledEndTime.Sub(time.Now()).Seconds())
		emptyTimeoutSeconds := remainingSeconds + 300 // Add 5-minute buffer
		if emptyTimeoutSeconds < 300 {
			emptyTimeoutSeconds = 300 // Minimum 5 minutes
		}
		emptyTimeout := uint32(emptyTimeoutSeconds)
		req.EmptyTimeout = &emptyTimeout
		log.Printf("[EMPTY_TIMEOUT_VERIFICATION] Room %s: isQuickMeeting=false, scheduledStartTime=%v, durationMinutes=%d, EmptyTimeout=%d seconds (%.1f minutes)",
			roomID, scheduledStartTime.Format("2006-01-02 15:04:05"), *durationMinutes, emptyTimeout, float64(emptyTimeout)/60.0)
	} else {
		log.Printf("[EMPTY_TIMEOUT_VERIFICATION] Room %s: isQuickMeeting=false, no scheduled time info, EmptyTimeout=nil (will use default 1800 seconds)", roomID)
	}
	// If neither quick nor scheduled with time info, EmptyTimeout remains nil
	// and the application-layer default (1800 seconds / 30 minutes) will be used.
	return mc.rooms.CreateRoom(ctx, req)
}

func (mc *ProductMeetingController) allocateRoomID(ctx context.Context, title string, isQuickMeeting bool) (*plugnmeet.ActiveRoomInfo, error) {
	for attempt := 0; attempt < 5; attempt++ {
		roomID := newProductRoomID()
		active, _, _ := mc.rooms.IsRoomActive(&plugnmeet.IsRoomActiveReq{RoomId: roomID})
		if active != nil && active.GetIsActive() {
			continue
		}
		if mc.schedule != nil {
			if _, err := mc.schedule.GetByRoomID(ctx, roomID); err == nil {
				continue
			}
		}
		return mc.createRoom(ctx, roomID, title, isQuickMeeting, nil, nil)
	}
	return nil, fmt.Errorf("could not allocate unique room id")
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
		"status":              true,
		"room_id":             roomID,
		"token":               tok,
		"expires_in":          int(mc.tokenValidity.Seconds()),
		"meetingNotesEnabled": mc.meetingNotesEnabled(c),
	})
}
