package controllers

import (
	"errors"
	"strconv"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
	"go.uber.org/fx"
)

type ProductScheduleController struct {
	ScheduleModel *models.ProductScheduleModel
}

type ProductScheduleControllerArgs struct {
	fx.In
	ScheduleModel *models.ProductScheduleModel
}

func NewProductScheduleController(args ProductScheduleControllerArgs) *ProductScheduleController {
	return &ProductScheduleController{ScheduleModel: args.ScheduleModel}
}

type scheduledMeetingDTO struct {
	ID              uint64 `json:"id"`
	RoomID          string `json:"room_id"`
	Title           string `json:"title"`
	HostUsername    string `json:"host_username"`
	Nickname        string `json:"nickname"`
	StartTime       string `json:"start_time"`
	EndTime         string `json:"end_time"`
	DurationMinutes int    `json:"duration_minutes"`
	HasPassword     bool   `json:"has_password"`
	Status          string `json:"status"`
}

func toScheduledMeetingDTO(m *dbmodels.ScheduledMeeting) scheduledMeetingDTO {
	start := m.StartTime.UTC()
	return scheduledMeetingDTO{
		ID:              m.ID,
		RoomID:          m.RoomID,
		Title:           m.Title,
		HostUsername:    m.HostUsername,
		Nickname:        m.Nickname,
		StartTime:       start.Format(time.RFC3339),
		EndTime:         start.Add(time.Duration(m.DurationMinutes) * time.Minute).Format(time.RFC3339),
		DurationMinutes: m.DurationMinutes,
		HasPassword:     m.PasswordHash != "",
		Status:          m.Status,
	}
}

func (sc *ProductScheduleController) HandleSchedule(c fiber.Ctx) error {
	user := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	var req struct {
		Title           string `json:"title"`
		Nickname        string `json:"nickname"`
		StartTime       string `json:"start_time"`
		DurationMinutes int    `json:"duration_minutes"`
		Password        string `json:"password"`
	}
	if err := c.Bind().JSON(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid request body"})
	}
	start, err := time.Parse(time.RFC3339, req.StartTime)
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid start_time (RFC3339 required)"})
	}
	mtg, hostKey, err := sc.ScheduleModel.Schedule(c.RequestCtx(), user, models.ScheduleInput{
		Title: req.Title, Nickname: req.Nickname, StartTime: start,
		DurationMinutes: req.DurationMinutes, Password: req.Password,
	})
	if err != nil {
		if errors.Is(err, models.ErrInvalidSchedule) {
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": err.Error()})
		}
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to schedule meeting"})
	}
	return c.JSON(fiber.Map{
		"status":   true,
		"meeting":  toScheduledMeetingDTO(mtg),
		"host_key": hostKey,
	})
}

func (sc *ProductScheduleController) HandleListScheduled(c fiber.Ctx) error {
	setNoStoreHeaders(c)
	user := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	includeAll := user.Role == dbmodels.RoleAdmin && c.Query("scope") == "all"
	p := parseListPagination(c)
	list, total, page, err := sc.ScheduleModel.ListScheduledPage(c.RequestCtx(), user, includeAll, models.ScheduledListOptions{
		Keyword:  c.Query("keyword"),
		Status:   c.Query("status"),
		Page:     p.Page,
		PageSize: p.PageSize,
		Paged:    p.Paged,
	})
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to list scheduled meetings"})
	}
	out := make([]scheduledMeetingDTO, 0, len(list))
	for i := range list {
		out = append(out, toScheduledMeetingDTO(&list[i]))
	}
	resp := fiber.Map{"status": true, "meetings": out}
	for k, v := range listMeta(p, total, len(out)) {
		resp[k] = v
	}
	// Report the effective page: the model clamps out-of-range requests to
	// the last page; unpaged requests report page 1.
	resp["page"] = page
	return c.JSON(resp)
}

func (sc *ProductScheduleController) HandleCancelScheduled(c fiber.Ctx) error {
	user := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	id, err := strconv.ParseUint(c.Params("id"), 10, 64)
	if err != nil || id == 0 {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid meeting id"})
	}
	if err := sc.ScheduleModel.Cancel(c.RequestCtx(), user, id); err != nil {
		switch {
		case errors.Is(err, models.ErrMeetingNotFound):
			return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"status": false, "msg": err.Error()})
		case errors.Is(err, models.ErrMeetingForbidden):
			return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"status": false, "msg": err.Error()})
		case errors.Is(err, models.ErrMeetingNotCancellable):
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": err.Error()})
		default:
			return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to cancel meeting"})
		}
	}
	return c.JSON(fiber.Map{"status": true})
}
