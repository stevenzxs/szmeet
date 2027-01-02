package controllers

import (
	"encoding/json"
	"errors"
	"strconv"
	"strings"

	"github.com/gofiber/fiber/v3"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
	"go.uber.org/fx"
)

type ProductAdminRoleController struct {
	RoleModel *models.ProductAdminRoleModel
}

type ProductAdminRoleControllerArgs struct {
	fx.In
	RoleModel *models.ProductAdminRoleModel
}

func NewProductAdminRoleController(args ProductAdminRoleControllerArgs) *ProductAdminRoleController {
	return &ProductAdminRoleController{RoleModel: args.RoleModel}
}

func writeAdminRoleError(c fiber.Ctx, err error) error {
	switch {
	case errors.Is(err, models.ErrRoleNotFound):
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"status": false, "msg": err.Error()})
	case errors.Is(err, models.ErrRoleNameTaken), errors.Is(err, models.ErrRoleCodeTaken):
		// Spec §3.4 lists duplicate role names as 400 (client error).
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": err.Error()})
	case errors.Is(err, models.ErrInvalidRoleInput),
		errors.Is(err, models.ErrInvalidRoleStatus),
		errors.Is(err, models.ErrBuiltinRoleImmutable),
		errors.Is(err, models.ErrBuiltinAdminCannotDisable),
		errors.Is(err, models.ErrBuiltinAdminRequiresCorePermission),
		errors.Is(err, models.ErrRoleInUse):
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": err.Error()})
	default:
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to process role"})
	}
}

// roleRequest accepts both camelCase (contract) and snake_case aliases for
// the grant lists.
type roleRequest struct {
	Code            string   `json:"code"`
	Name            *string  `json:"name"`
	Description     *string  `json:"description"`
	Status          *string  `json:"status"`
	MenuKeys        []string `json:"menuKeys"`
	MenuKeysSnake   []string `json:"menu_keys"`
	PermissionCodes []string `json:"permissionCodes"`
	PermCodesSnake  []string `json:"permission_codes"`
	// presence tracking for list fields so `[]` clears grants while an
	// omitted field leaves them unchanged on PATCH
	hasMenuKeys bool
	hasPerms    bool
}

func (r *roleRequest) UnmarshalJSON(data []byte) error {
	type alias roleRequest
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	if err := json.Unmarshal(data, (*alias)(r)); err != nil {
		return err
	}
	_, hasCamelMenus := raw["menuKeys"]
	_, hasSnakeMenus := raw["menu_keys"]
	_, hasCamelPerms := raw["permissionCodes"]
	_, hasSnakePerms := raw["permission_codes"]
	r.hasMenuKeys = hasCamelMenus || hasSnakeMenus
	r.hasPerms = hasCamelPerms || hasSnakePerms
	if !hasCamelMenus && hasSnakeMenus {
		r.MenuKeys = r.MenuKeysSnake
	}
	if !hasCamelPerms && hasSnakePerms {
		r.PermissionCodes = r.PermCodesSnake
	}
	if !r.hasMenuKeys {
		r.MenuKeys = nil
	}
	if !r.hasPerms {
		r.PermissionCodes = nil
	}
	return nil
}

func (rc *ProductAdminRoleController) HandleListRoles(c fiber.Ctx) error {
	roles, err := rc.RoleModel.ListRoles(c.RequestCtx())
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to list roles"})
	}
	return c.JSON(fiber.Map{"status": true, "roles": roles})
}

func (rc *ProductAdminRoleController) HandlePermissions(c fiber.Ctx) error {
	return c.JSON(fiber.Map{"status": true, "groups": models.PermissionCatalog()})
}

func (rc *ProductAdminRoleController) HandleCreateRole(c fiber.Ctx) error {
	var req roleRequest
	if err := c.Bind().JSON(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid request body"})
	}
	if req.Name == nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": models.ErrInvalidRoleInput.Error()})
	}
	status := ""
	if req.Status != nil {
		status = *req.Status
	}
	desc := ""
	if req.Description != nil {
		desc = *req.Description
	}
	role, err := rc.RoleModel.CreateRole(c.RequestCtx(), models.RoleCreateInput{
		Code:            req.Code,
		Name:            *req.Name,
		Description:     desc,
		Status:          status,
		MenuKeys:        req.MenuKeys,
		PermissionCodes: req.PermissionCodes,
	})
	if err != nil {
		return writeAdminRoleError(c, err)
	}
	return c.Status(fiber.StatusOK).JSON(fiber.Map{"status": true, "role": role})
}

func (rc *ProductAdminRoleController) HandleUpdateRole(c fiber.Ctx) error {
	id, err := strconv.ParseUint(strings.TrimSpace(c.Params("id")), 10, 64)
	if err != nil || id == 0 {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid role id"})
	}
	var req roleRequest
	if err := c.Bind().JSON(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid request body"})
	}
	in := models.RoleUpdateInput{
		Name:        req.Name,
		Description: req.Description,
		Status:      req.Status,
	}
	if req.hasMenuKeys {
		keys := req.MenuKeys
		if keys == nil {
			keys = []string{}
		}
		in.MenuKeys = &keys
	}
	if req.hasPerms {
		codes := req.PermissionCodes
		if codes == nil {
			codes = []string{}
		}
		in.PermissionCodes = &codes
	}
	role, err := rc.RoleModel.UpdateRole(c.RequestCtx(), id, in)
	if err != nil {
		return writeAdminRoleError(c, err)
	}
	return c.JSON(fiber.Map{"status": true, "role": role})
}

func (rc *ProductAdminRoleController) HandleDeleteRole(c fiber.Ctx) error {
	id, err := strconv.ParseUint(strings.TrimSpace(c.Params("id")), 10, 64)
	if err != nil || id == 0 {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid role id"})
	}
	if err := rc.RoleModel.DeleteRole(c.RequestCtx(), id); err != nil {
		return writeAdminRoleError(c, err)
	}
	return c.JSON(fiber.Map{"status": true})
}
