package controllers

import (
	"context"
	"errors"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
	"github.com/sirupsen/logrus"
	"go.uber.org/fx"
	"gorm.io/gorm"
)

type productRecordingTokenIssuer interface {
	GetDownloadToken(r *plugnmeet.GetDownloadTokenReq) (string, error)
}

type productRoomEnder interface {
	EndRoom(ctx context.Context, r *plugnmeet.RoomEndReq) (bool, string, plugnmeet.StatusCode)
}

type productMinutesResolver interface {
	ResolveHistoryMeetingMinutes(ctx context.Context, record models.HistoryMeetingMinutesRecord) (string, error)
}

type ProductAdminMeetingController struct {
	db          *gorm.DB
	schedule    *models.ProductScheduleModel
	history     *models.ProductHistoryModel
	minutes     productMinutesResolver
	recordings  productRecordingTokenIssuer
	roomEnder   productRoomEnder
	joinBaseURL string
	logger      *logrus.Entry
}

type ProductAdminMeetingControllerArgs struct {
	fx.In
	DB         *gorm.DB
	App        *config.AppConfig
	Schedule   *models.ProductScheduleModel
	History    *models.ProductHistoryModel
	Insights   *models.InsightsModel
	Recordings *models.RecordingModel
	Rooms      *models.RoomModel
	Logger     *logrus.Logger
}

func NewProductAdminMeetingController(args ProductAdminMeetingControllerArgs) *ProductAdminMeetingController {
	base := "http://localhost:8080"
	if args.App != nil && args.App.Client.BBBJoinHost != nil && *args.App.Client.BBBJoinHost != "" {
		base = strings.TrimRight(*args.App.Client.BBBJoinHost, "/")
	}
	return &ProductAdminMeetingController{
		db: args.DB, schedule: args.Schedule, history: args.History,
		minutes:    args.Insights,
		recordings: args.Recordings, roomEnder: args.Rooms,
		joinBaseURL: base, logger: args.Logger.WithField("controller", "product_admin_meeting"),
	}
}

func newProductAdminMeetingController(
	db *gorm.DB,
	schedule *models.ProductScheduleModel,
	history *models.ProductHistoryModel,
	recordings productRecordingTokenIssuer,
	ender productRoomEnder,
	minutes ...productMinutesResolver,
) *ProductAdminMeetingController {
	ctrl := &ProductAdminMeetingController{
		db: db, schedule: schedule, history: history,
		recordings: recordings, roomEnder: ender,
		joinBaseURL: "http://localhost:8080", logger: logrus.NewEntry(logrus.New()),
	}
	if len(minutes) > 0 {
		ctrl.minutes = minutes[0]
	}
	return ctrl
}

func (ac *ProductAdminMeetingController) HandleListScheduled(c fiber.Ctx) error {
	setNoStoreHeaders(c)
	admin := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	p := parseListPagination(c)
	list, total, page, err := ac.schedule.ListScheduledPage(c.RequestCtx(), admin, true, models.ScheduledListOptions{
		Keyword:  c.Query("keyword"),
		Status:   c.Query("status"),
		Page:     p.Page,
		PageSize: p.PageSize,
		Paged:    p.Paged,
	})
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to list meetings"})
	}
	out := make([]fiber.Map, 0, len(list))
	for i := range list {
		dto := toScheduledMeetingDTO(&list[i])
		out = append(out, fiber.Map{
			"id": dto.ID, "room_id": dto.RoomID, "title": dto.Title,
			"host_username": dto.HostUsername, "nickname": dto.Nickname,
			"start_time": dto.StartTime, "end_time": dto.EndTime,
			"duration_minutes": dto.DurationMinutes, "has_password": dto.HasPassword,
			"status": dto.Status, "meeting_link": ac.joinBaseURL + "/portal.html#/join/" + dto.RoomID,
		})
	}
	resp := fiber.Map{"status": true, "meetings": out}
	for k, v := range listMeta(p, total, len(out)) {
		resp[k] = v
	}
	resp["page"] = page
	return c.JSON(resp)
}

func (ac *ProductAdminMeetingController) HandleCancelScheduled(c fiber.Ctx) error {
	admin := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	id, err := strconv.ParseUint(c.Params("id"), 10, 64)
	if err != nil || id == 0 {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid meeting id"})
	}
	mtg, err := ac.schedule.GetByID(c.RequestCtx(), id)
	if err != nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"status": false, "msg": models.ErrMeetingNotFound.Error()})
	}
	if mtg.Status == dbmodels.MeetingStatusActive && ac.roomEnder != nil {
		ended, msg, _ := ac.roomEnder.EndRoom(c.RequestCtx(), &plugnmeet.RoomEndReq{RoomId: mtg.RoomID})
		if !ended {
			if msg == "" {
				msg = "failed to end active meeting room"
			}
			return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": msg})
		}
	}
	if err := ac.schedule.Cancel(c.RequestCtx(), admin, id); err != nil {
		if errors.Is(err, models.ErrMeetingNotCancellable) {
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": err.Error()})
		}
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to cancel meeting"})
	}
	ac.logger.WithFields(logrus.Fields{
		"audit_action": "admin_cancel_meeting",
		"actor_id":     admin.ID,
		"room_id":      mtg.RoomID,
		"meeting_id":   mtg.ID,
	}).Info("admin meeting audit")
	return c.JSON(fiber.Map{"status": true})
}

func (ac *ProductAdminMeetingController) HandleHistory(c fiber.Ctx) error {
	setNoStoreHeaders(c)
	admin := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	p := parseListPagination(c)
	list, total, page, err := ac.history.ListHistoryPage(c.RequestCtx(), admin, true, models.HistoryListOptions{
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
			"start_time":     item.StartTime.UTC().Format(time.RFC3339),
			"end_time":       item.EndTime.UTC().Format(time.RFC3339),
			"status":         item.Status,
			"has_recording":  item.HasRecording,
			"has_summary":    item.HasSummary,
			"has_minutes":    item.HasMinutes,
			"minutes_status": item.MinutesStatus,
			"is_owner":       item.HostUserID == admin.ID,
		})
	}
	resp := fiber.Map{"status": true, "meetings": out}
	for k, v := range listMeta(p, total, len(out)) {
		resp[k] = v
	}
	resp["page"] = page
	return c.JSON(resp)
}

// handleRecordingDownload is the shared implementation behind the admin and
// user recording-download endpoints. When requireOwner is set, the caller
// must be the meeting host (host_user_id == user.ID); admins who are not the
// host still need the admin endpoint.
func (ac *ProductAdminMeetingController) handleRecordingDownload(c fiber.Ctx, user *dbmodels.ProductUser, requireOwner bool) error {
	roomID := strings.TrimSpace(c.Params("roomId"))
	if roomID == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "room_id is required"})
	}
	if requireOwner {
		mtg, err := ac.schedule.GetByRoomID(c.RequestCtx(), roomID)
		if err != nil || mtg.HostUserID != user.ID {
			return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"status": false, "msg": "not allowed to download this recording"})
		}
	}
	var rec dbmodels.Recording
	err := ac.db.WithContext(c.RequestCtx()).
		Where("room_id = ? AND published = 1 AND file_path <> ''", roomID).
		Order("id DESC").
		First(&rec).Error
	if err != nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"status": false, "msg": "recording not found"})
	}
	tok, err := ac.recordings.GetDownloadToken(&plugnmeet.GetDownloadTokenReq{RecordId: rec.RecordID})
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to issue download token"})
	}
	ac.logger.WithFields(logrus.Fields{
		"audit_action": "download_recording",
		"actor_id":     user.ID,
		"room_id":      roomID,
		"record_id":    rec.RecordID,
	}).Info("meeting audit")
	return c.JSON(fiber.Map{
		"status":       true,
		"download_url": "/download/recording/" + tok,
		"file_name":    filepath.Base(rec.FilePath),
	})
}

func (ac *ProductAdminMeetingController) HandleRecordingDownload(c fiber.Ctx) error {
	admin := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	return ac.handleRecordingDownload(c, admin, false)
}

// HandleOwnerRecordingDownload serves GET /api/v1/meetings/:roomId/recording-download
// for regular product users. Only the meeting host may download; the route
// itself lives in the protected (RequireProductAuth) group, never RequireAdmin.
func (ac *ProductAdminMeetingController) HandleOwnerRecordingDownload(c fiber.Ctx) error {
	user := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	return ac.handleRecordingDownload(c, user, true)
}
