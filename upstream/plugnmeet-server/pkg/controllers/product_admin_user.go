package controllers

import (
	"errors"
	"strconv"
	"strings"

	"github.com/gofiber/fiber/v3"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
	"go.uber.org/fx"
)

type ProductAdminUserController struct {
	AdminModel *models.ProductAdminUserModel
}

type ProductAdminUserControllerArgs struct {
	fx.In
	AdminModel *models.ProductAdminUserModel
}

func NewProductAdminUserController(args ProductAdminUserControllerArgs) *ProductAdminUserController {
	return &ProductAdminUserController{AdminModel: args.AdminModel}
}

func (ac *ProductAdminUserController) HandleListUsers(c fiber.Ctx) error {
	page, _ := strconv.Atoi(c.Query("page", "1"))
	pageSize, _ := strconv.Atoi(c.Query("page_size", "20"))
	if page < 1 {
		page = 1
	}
	if pageSize < 1 || pageSize > 100 {
		pageSize = 20
	}
	keyword := c.Query("keyword")
	// Architect contract: the admin portal filters by `chinese_name`; accept
	// both snake_case and camelCase aliases. The architecture doc specifies
	// matching through `keyword` (username/email/chinese_name); a dedicated
	// chinese_name filter narrows on the Chinese name only.
	chineseFilter := strings.TrimSpace(c.Query("chinese_name"))
	if chineseFilter == "" {
		chineseFilter = strings.TrimSpace(c.Query("chineseName"))
	}
	users, total, err := ac.AdminModel.ListUsers(c.RequestCtx(), keyword, chineseFilter, c.Query("email"), c.Query("status"), c.Query("role"), page, pageSize)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to list users"})
	}
	out := make([]productUserDTO, 0, len(users))
	for i := range users {
		out = append(out, toProductUserDTO(&users[i]))
	}
	return c.JSON(fiber.Map{
		"status":    true,
		"total":     total,
		"page":      page,
		"page_size": pageSize,
		"users":     out,
	})
}

func (ac *ProductAdminUserController) HandleCreateUser(c fiber.Ctx) error {
	var req struct {
		Username         string `json:"username"`
		Email            string `json:"email"`
		Password         string `json:"password"`
		GeneratePassword bool   `json:"generate_password"`
		Role             string `json:"role"`
		ChineseName      string `json:"chineseName"`
		ChineseNameSnake string `json:"chinese_name"`
	}
	if err := c.Bind().JSON(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid request body"})
	}
	if strings.TrimSpace(req.ChineseName) == "" {
		req.ChineseName = req.ChineseNameSnake
	}
	if role := strings.TrimSpace(req.Role); role == dbmodels.RoleBuiltinAdmin {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "admin can only create normal users"})
	}
	user, initialPassword, err := ac.AdminModel.CreateUser(c.RequestCtx(), req.Username, req.Email, req.Password, req.ChineseName, req.Role, req.GeneratePassword)
	if err != nil {
		if errors.Is(err, models.ErrUsernameTaken) {
			return c.Status(fiber.StatusConflict).JSON(fiber.Map{"status": false, "msg": err.Error()})
		}
		if errors.Is(err, models.ErrInvalidUserInput) {
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": err.Error()})
		}
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to create user"})
	}
	return c.JSON(fiber.Map{
		"status":           true,
		"user":             toProductUserDTO(user),
		"initial_password": initialPassword,
	})
}

func (ac *ProductAdminUserController) HandleUpdateUser(c fiber.Ctx) error {
	actor := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	targetID, err := strconv.ParseUint(c.Params("id"), 10, 64)
	if err != nil || targetID == 0 {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid user id"})
	}
	var req struct {
		Status           string  `json:"status"`
		NewPassword      string  `json:"new_password"`
		Email            string  `json:"email"`
		Role             string  `json:"role"`
		ChineseName      *string `json:"chineseName"`
		ChineseNameSnake *string `json:"chinese_name"`
	}
	if err := c.Bind().JSON(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid request body"})
	}
	if req.ChineseName == nil {
		req.ChineseName = req.ChineseNameSnake
	}
	user, err := ac.AdminModel.UpdateUser(c.RequestCtx(), actor.ID, targetID, models.ProductUserUpdateInput{
		Status:      req.Status,
		NewPassword: req.NewPassword,
		Email:       req.Email,
		Role:        req.Role,
		ChineseName: req.ChineseName,
	})
	if err != nil {
		switch {
		case errors.Is(err, models.ErrUserNotFound):
			return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"status": false, "msg": err.Error()})
		case errors.Is(err, models.ErrEmailTaken):
			return c.Status(fiber.StatusConflict).JSON(fiber.Map{"status": false, "msg": err.Error()})
		case errors.Is(err, models.ErrCannotDisableSelf), errors.Is(err, models.ErrLastActiveAdmin),
			errors.Is(err, models.ErrInvalidUserInput), errors.Is(err, models.ErrCannotDemoteSelf):
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": err.Error()})
		default:
			return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to update user"})
		}
	}
	return c.JSON(fiber.Map{"status": true, "user": toProductUserDTO(user)})
}

func (ac *ProductAdminUserController) HandleDeleteUser(c fiber.Ctx) error {
	actor := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	targetID, err := strconv.ParseUint(c.Params("id"), 10, 64)
	if err != nil || targetID == 0 {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"status": false, "msg": "user not found"})
	}
	if err := ac.AdminModel.DeleteUser(c.RequestCtx(), actor.ID, targetID); err != nil {
		switch {
		case errors.Is(err, models.ErrUserNotFound):
			return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"status": false, "msg": err.Error()})
		case errors.Is(err, models.ErrCannotDeleteSelf):
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": err.Error()})
		default:
			return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to delete user"})
		}
	}
	return c.JSON(fiber.Map{"status": true})
}
