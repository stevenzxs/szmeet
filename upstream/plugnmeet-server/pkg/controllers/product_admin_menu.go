package controllers

import (
	"errors"

	"github.com/gofiber/fiber/v3"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
	"go.uber.org/fx"
)

type ProductAdminMenuController struct {
	MenuModel *models.ProductAdminMenuModel
}

type ProductAdminMenuControllerArgs struct {
	fx.In
	MenuModel *models.ProductAdminMenuModel
}

func NewProductAdminMenuController(args ProductAdminMenuControllerArgs) *ProductAdminMenuController {
	return &ProductAdminMenuController{MenuModel: args.MenuModel}
}

// adminMenuDTO is the fixed contract shape shared with the admin frontend.
// Field names and enum values are part of the public API — do not rename.
type adminMenuDTO struct {
	ID       string  `json:"id"`
	Key      string  `json:"key"`
	Name     string  `json:"name"`
	Path     string  `json:"path"`
	Type     string  `json:"type"`
	Sort     int     `json:"sort"`
	Status   string  `json:"status"`
	ParentID *string `json:"parent_id"`
}

func toAdminMenuDTO(m *dbmodels.AdminMenu) adminMenuDTO {
	return adminMenuDTO{
		ID:       m.ID,
		Key:      m.Key,
		Name:     m.Name,
		Path:     m.Path,
		Type:     m.Type,
		Sort:     m.Sort,
		Status:   m.Status,
		ParentID: m.ParentID,
	}
}

func writeAdminMenuError(c fiber.Ctx, err error) error {
	switch {
	case errors.Is(err, models.ErrMenuNotFound):
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"status": false, "msg": err.Error()})
	case errors.Is(err, models.ErrMenuNameTaken):
		return c.Status(fiber.StatusConflict).JSON(fiber.Map{"status": false, "msg": err.Error()})
	case errors.Is(err, models.ErrInvalidMenuInput), errors.Is(err, models.ErrCannotDisableMenuManage):
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": err.Error()})
	default:
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to process menu"})
	}
}

func (mc *ProductAdminMenuController) HandleListMenus(c fiber.Ctx) error {
	menus, err := mc.MenuModel.ListMenus(c.RequestCtx())
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to list menus"})
	}
	out := make([]adminMenuDTO, 0, len(menus))
	for i := range menus {
		out = append(out, toAdminMenuDTO(&menus[i]))
	}
	return c.JSON(fiber.Map{"status": true, "menus": out})
}

func (mc *ProductAdminMenuController) HandleUpdateMenu(c fiber.Ctx) error {
	id := c.Params("id")
	var req struct {
		Name   *string `json:"name"`
		Sort   *int    `json:"sort"`
		Status *string `json:"status"`
		Path   *string `json:"path"`
	}
	if err := c.Bind().JSON(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid request body"})
	}
	// `key` and `id` are immutable: a client-supplied key is ignored by design.
	menu, err := mc.MenuModel.UpdateMenu(c.RequestCtx(), id, models.AdminMenuUpdateInput{
		Name:   req.Name,
		Sort:   req.Sort,
		Status: req.Status,
		Path:   req.Path,
	})
	if err != nil {
		return writeAdminMenuError(c, err)
	}
	return c.JSON(fiber.Map{"status": true, "menu": toAdminMenuDTO(menu)})
}

func (mc *ProductAdminMenuController) HandleCreateMenu(c fiber.Ctx) error {
	var req struct {
		Name          string  `json:"name"`
		Path          string  `json:"path"`
		Type          string  `json:"type"`
		Sort          *int    `json:"sort"`
		Status        string  `json:"status"`
		ParentID      *string `json:"parent_id"`
		ParentIDCamel *string `json:"parentId"`
	}
	if err := c.Bind().JSON(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid request body"})
	}
	parentID := req.ParentID
	if parentID == nil {
		parentID = req.ParentIDCamel
	}
	menu, err := mc.MenuModel.CreateMenu(c.RequestCtx(), models.AdminMenuCreateInput{
		Name:     req.Name,
		Path:     req.Path,
		Type:     req.Type,
		Sort:     req.Sort,
		Status:   req.Status,
		ParentID: parentID,
	})
	if err != nil {
		return writeAdminMenuError(c, err)
	}
	return c.JSON(fiber.Map{"status": true, "menu": toAdminMenuDTO(menu)})
}
