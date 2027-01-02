package controllers

import (
	"errors"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/models"
	"go.uber.org/fx"
	"gorm.io/gorm"
)

type ProductAuthController struct {
	AuthModel *models.ProductAuthModel
	CodeModel *models.ProductEmailCodeModel
	RoleModel *models.ProductAdminRoleModel
	DB        *gorm.DB
}

type ProductAuthControllerArgs struct {
	fx.In
	AuthModel *models.ProductAuthModel
	CodeModel *models.ProductEmailCodeModel
	RoleModel *models.ProductAdminRoleModel `optional:"true"`
	DB        *gorm.DB                      `optional:"true"`
}

func NewProductAuthController(args ProductAuthControllerArgs) *ProductAuthController {
	return &ProductAuthController{AuthModel: args.AuthModel, CodeModel: args.CodeModel, RoleModel: args.RoleModel, DB: args.DB}
}

// roleModel resolves the RBAC model, falling back to the injected DB handle
// for tests that construct the controller without a role model.
func (pc *ProductAuthController) roleModel() *models.ProductAdminRoleModel {
	if pc.RoleModel != nil {
		return pc.RoleModel
	}
	if pc.DB != nil {
		return &models.ProductAdminRoleModel{DB: pc.DB}
	}
	return nil
}

type productUserDTO struct {
	ID          uint64 `json:"id"`
	Username    string `json:"username"`
	Email       string `json:"email"`
	Role        string `json:"role"`
	ChineseName string `json:"chineseName"`
	Status      string `json:"status,omitempty"`
	CreatedAt   string `json:"created_at,omitempty"`
}

func toProductUserDTO(u *dbmodels.ProductUser) productUserDTO {
	dto := productUserDTO{ID: u.ID, Username: u.Username, Email: u.Email, Role: u.Role, ChineseName: u.ChineseName, Status: u.Status}
	if !u.CreatedAt.IsZero() {
		dto.CreatedAt = u.CreatedAt.UTC().Format(time.RFC3339)
	}
	return dto
}

func (pc *ProductAuthController) HandleSendEmailCode(c fiber.Ctx) error {
	var req struct {
		Email string `json:"email"`
	}
	if err := c.Bind().JSON(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid request body"})
	}
	devCode, err := pc.CodeModel.SendCode(c.RequestCtx(), req.Email)
	if err != nil {
		if errors.Is(err, models.ErrInvalidEmail) {
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": err.Error()})
		}
		if errors.Is(err, models.ErrEmailCodeCooldown) {
			retryAfter := 60
			var cooldownErr *models.EmailCodeCooldownError
			if errors.As(err, &cooldownErr) && cooldownErr.RetryAfter > 0 {
				retryAfter = int(math.Ceil(cooldownErr.RetryAfter.Seconds()))
				if retryAfter < 1 {
					retryAfter = 1
				}
				if retryAfter > 60 {
					retryAfter = 60
				}
			}
			c.Set(fiber.HeaderRetryAfter, strconv.Itoa(retryAfter))
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{
				"status":              false,
				"msg":                 err.Error(),
				"code":                "email_code_cooldown",
				"retry_after_seconds": retryAfter,
			})
		}
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"status": false,
			"msg":    "验证码发送失败，请稍后重试",
			"code":   "email_code_send_failed",
		})
	}
	resp := fiber.Map{"status": true}
	if devCode != "" {
		resp["dev_code"] = devCode
	}
	return c.JSON(resp)
}

func (pc *ProductAuthController) HandleRegister(c fiber.Ctx) error {
	var req struct {
		Username  string `json:"username"`
		Password  string `json:"password"`
		Email     string `json:"email"`
		EmailCode string `json:"email_code"`
	}
	if err := c.Bind().JSON(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid request body"})
	}
	user, err := pc.AuthModel.Register(c.RequestCtx(), models.ProductRegisterInput{
		Username: req.Username, Password: req.Password, Email: req.Email, EmailCode: req.EmailCode,
	})
	if err != nil {
		return writeProductAuthError(c, err)
	}
	token, err := pc.AuthModel.IssueSession(user)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to issue session"})
	}
	return c.Status(fiber.StatusOK).JSON(fiber.Map{"status": true, "user": toProductUserDTO(user), "token": token})
}

func (pc *ProductAuthController) HandleBootstrapStatus(c fiber.Ctx) error {
	needs, err := pc.AuthModel.NeedsAdminSetup(c.RequestCtx())
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to load bootstrap status"})
	}
	return c.JSON(fiber.Map{"status": true, "needs_admin_setup": needs})
}

func (pc *ProductAuthController) HandleRegisterAdmin(c fiber.Ctx) error {
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
		Email    string `json:"email"`
	}
	if err := c.Bind().JSON(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid request body"})
	}
	user, err := pc.AuthModel.RegisterFirstAdmin(c.RequestCtx(), models.ProductAdminRegisterInput{
		Username: req.Username, Password: req.Password, Email: req.Email,
	})
	if err != nil {
		return writeProductAuthError(c, err)
	}
	token, err := pc.AuthModel.IssueSession(user)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to issue session"})
	}
	return c.Status(fiber.StatusOK).JSON(fiber.Map{"status": true, "user": toProductUserDTO(user), "token": token})
}

func (pc *ProductAuthController) HandleLogin(c fiber.Ctx) error {
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := c.Bind().JSON(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": "invalid request body"})
	}
	user, err := pc.AuthModel.Login(c.RequestCtx(), req.Username, req.Password)
	if err != nil {
		return writeProductAuthError(c, err)
	}
	token, err := pc.AuthModel.IssueSession(user)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to issue session"})
	}
	return c.JSON(fiber.Map{"status": true, "user": toProductUserDTO(user), "token": token})
}

func (pc *ProductAuthController) HandleMe(c fiber.Ctx) error {
	user := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	if user == nil {
		return c.Status(fiber.StatusUnauthorized).JSON(fiber.Map{"status": false, "msg": "unauthorized"})
	}
	menus := []adminMenuDTO{}
	permissions := []string{}
	if rm := pc.roleModel(); rm != nil {
		accessMenus, accessPerms, err := rm.ResolveAccess(c.RequestCtx(), user.Role)
		if err != nil {
			return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to resolve access"})
		}
		for i := range accessMenus {
			menus = append(menus, toAdminMenuDTO(&accessMenus[i]))
		}
		if accessPerms != nil {
			permissions = accessPerms
		}
	}
	return c.JSON(fiber.Map{
		"status":      true,
		"user":        toProductUserDTO(user),
		"menus":       menus,
		"permissions": permissions,
	})
}

func (pc *ProductAuthController) RequireProductAuth(c fiber.Ctx) error {
	header := strings.TrimSpace(c.Get("Authorization"))
	if !strings.HasPrefix(header, "Bearer ") {
		return c.Status(fiber.StatusUnauthorized).JSON(fiber.Map{"status": false, "msg": "unauthorized"})
	}
	token := strings.TrimSpace(strings.TrimPrefix(header, "Bearer "))
	user, err := pc.AuthModel.VerifySession(c.RequestCtx(), token)
	if err != nil {
		return c.Status(fiber.StatusUnauthorized).JSON(fiber.Map{"status": false, "msg": "unauthorized"})
	}
	c.Locals("productUser", user)
	return c.Next()
}

func (pc *ProductAuthController) RequireAdmin(c fiber.Ctx) error {
	user := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
	if user == nil || user.Role != dbmodels.RoleAdmin {
		return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"status": false, "msg": "forbidden", "error": "FORBIDDEN"})
	}
	return c.Next()
}

// RequirePermission enforces an operation permission code from the RBAC
// catalog. The built-in admin role always passes. Every other role (including
// custom roles and the built-in user role) is checked against the grants
// stored in the database on each request, so role edits take effect
// immediately without re-login.
func (pc *ProductAuthController) RequirePermission(code string) fiber.Handler {
	return func(c fiber.Ctx) error {
		user := fiber.Locals[*dbmodels.ProductUser](c, "productUser")
		if user == nil {
			return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"status": false, "msg": "forbidden", "error": "FORBIDDEN"})
		}
		if user.Role == dbmodels.RoleAdmin {
			return c.Next()
		}
		rm := pc.roleModel()
		if rm == nil {
			return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"status": false, "msg": "forbidden", "error": "FORBIDDEN"})
		}
		allowed, err := rm.RoleHasPermission(c.RequestCtx(), user.Role, code)
		if err != nil {
			return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "failed to verify permission"})
		}
		if !allowed {
			return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"status": false, "msg": "forbidden", "error": "FORBIDDEN"})
		}
		return c.Next()
	}
}

func writeProductAuthError(c fiber.Ctx, err error) error {
	switch {
	case errors.Is(err, models.ErrInvalidCredentials):
		return c.Status(fiber.StatusUnauthorized).JSON(fiber.Map{"status": false, "msg": models.ErrInvalidCredentials.Error()})
	case errors.Is(err, models.ErrUsernameTaken), errors.Is(err, models.ErrEmailTaken):
		return c.Status(fiber.StatusConflict).JSON(fiber.Map{"status": false, "msg": err.Error()})
	case errors.Is(err, models.ErrAdminAlreadyInitialized):
		return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"status": false, "msg": models.ErrAdminAlreadyInitialized.Error()})
	case errors.Is(err, models.ErrInvalidRegister), errors.Is(err, models.ErrEmailCodeInvalid):
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"status": false, "msg": err.Error()})
	default:
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"status": false, "msg": "internal server error"})
	}
}
