package models

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	// Permission code constants are aliases of the canonical catalog in
	// dbmodels so the startup seeder and the RBAC model cannot drift apart.
	PermissionUsersRead          = dbmodels.PermissionUsersRead
	PermissionUsersCreate        = dbmodels.PermissionUsersCreate
	PermissionUsersUpdate        = dbmodels.PermissionUsersUpdate
	PermissionUsersResetPassword = dbmodels.PermissionUsersResetPassword
	PermissionScheduledRead      = dbmodels.PermissionScheduledRead
	PermissionScheduledCancel    = dbmodels.PermissionScheduledCancel
	PermissionHistoryRead        = dbmodels.PermissionHistoryRead
	PermissionHistoryRecDownload = dbmodels.PermissionHistoryRecDownload
	PermissionRolesRead          = dbmodels.PermissionRolesRead
	PermissionRolesCreate        = dbmodels.PermissionRolesCreate
	PermissionRolesUpdate        = dbmodels.PermissionRolesUpdate
	PermissionRolesDelete        = dbmodels.PermissionRolesDelete
	PermissionMenusRead          = dbmodels.PermissionMenusRead
	PermissionMenusCreate        = dbmodels.PermissionMenusCreate
	PermissionMenusUpdate        = dbmodels.PermissionMenusUpdate
	PermissionMenusDelete        = dbmodels.PermissionMenusDelete
	PermissionSettingsRead       = dbmodels.PermissionSettingsRead
	PermissionSettingsUpdate     = dbmodels.PermissionSettingsUpdate
	roleCodeMaxLen               = 64
	roleNameMaxLen               = 128
	roleDescriptionMaxLen        = 512
	roleMenuKeyMaxLen            = 64
	rolePermissionCodeMaxLen     = 64
	roleCustomCodePrefix         = "role_"
)

// RoleDescription is the admin role name/description limits.
// PermissionItem describes one operation permission in the catalog.
type PermissionItem struct {
	Code        string `json:"code"`
	Name        string `json:"name"`
	Description string `json:"description"`
}

// PermissionGroup groups operation permissions for the admin UI.
type PermissionGroup struct {
	Group string           `json:"group"`
	Items []PermissionItem `json:"items"`
}

// PermissionCatalog is the fixed operation permission catalog (spec §3.3).
// It lives in code, not in a table, and is returned by GET /admin/permissions.
func PermissionCatalog() []PermissionGroup {
	return []PermissionGroup{
		{Group: "用户管理", Items: []PermissionItem{
			{Code: PermissionUsersRead, Name: "查看用户", Description: "查看用户列表与详情"},
			{Code: PermissionUsersCreate, Name: "新增用户", Description: "创建新的用户账号"},
			{Code: PermissionUsersUpdate, Name: "编辑用户", Description: "编辑用户信息、启停账号与调整角色"},
			{Code: PermissionUsersResetPassword, Name: "重置密码", Description: "重置用户登录密码"},
		}},
		{Group: "会议预定", Items: []PermissionItem{
			{Code: PermissionScheduledRead, Name: "查看预定", Description: "查看会议预定列表"},
			{Code: PermissionScheduledCancel, Name: "取消预定", Description: "取消已预定的会议"},
		}},
		{Group: "会议历史", Items: []PermissionItem{
			{Code: PermissionHistoryRead, Name: "查看历史", Description: "查看会议历史记录"},
			{Code: PermissionHistoryRecDownload, Name: "下载录制", Description: "下载会议录制文件"},
		}},
		{Group: "权限管理", Items: []PermissionItem{
			{Code: PermissionRolesRead, Name: "查看角色", Description: "查看角色列表与操作权限目录"},
			{Code: PermissionRolesCreate, Name: "新增角色", Description: "创建自定义角色"},
			{Code: PermissionRolesUpdate, Name: "编辑角色", Description: "编辑角色信息与授权"},
			{Code: PermissionRolesDelete, Name: "删除角色", Description: "删除未被使用的自定义角色"},
		}},
		{Group: "菜单管理", Items: []PermissionItem{
			{Code: PermissionMenusRead, Name: "查看菜单", Description: "查看管理后台菜单"},
			{Code: PermissionMenusCreate, Name: "新增菜单", Description: "创建后台菜单"},
			{Code: PermissionMenusUpdate, Name: "编辑菜单", Description: "编辑后台菜单"},
			{Code: PermissionMenusDelete, Name: "删除菜单", Description: "删除后台菜单"},
		}},
		{Group: "系统管理", Items: []PermissionItem{
			{Code: PermissionSettingsRead, Name: "查看设置", Description: "查看系统设置（主题/邮箱/会议纪要）"},
			{Code: PermissionSettingsUpdate, Name: "修改设置", Description: "修改系统设置（主题/邮箱/会议纪要）"},
		}},
	}
}

// AllPermissionCodes returns every operation permission code in catalog order.
func AllPermissionCodes() []string {
	groups := PermissionCatalog()
	out := make([]string, 0, 20)
	for _, g := range groups {
		for _, item := range g.Items {
			out = append(out, item.Code)
		}
	}
	return out
}

var permissionCodeSet = func() map[string]struct{} {
	set := map[string]struct{}{}
	for _, code := range AllPermissionCodes() {
		set[code] = struct{}{}
	}
	return set
}()

// IsKnownPermissionCode reports whether code belongs to the catalog.
func IsKnownPermissionCode(code string) bool {
	_, ok := permissionCodeSet[code]
	return ok
}

var (
	ErrRoleNotFound         = errors.New("role not found")
	ErrRoleNameTaken        = errors.New("role name already exists")
	ErrInvalidRoleInput     = errors.New("invalid role parameters")
	ErrBuiltinRoleImmutable = errors.New("built-in roles cannot be deleted")
	ErrRoleInUse            = errors.New("role is still assigned to users")
	ErrRoleCodeTaken        = errors.New("role code already exists")
	ErrInvalidRoleStatus    = errors.New("role status must be active or disabled")
	// Built-in admin protections (spec TC-FB-002 §2.1): the admin role may
	// be edited but must remain active and keep the core role-management
	// permissions so administrators cannot lock themselves out.
	ErrBuiltinAdminCannotDisable          = errors.New("built-in admin role cannot be disabled")
	ErrBuiltinAdminRequiresCorePermission = errors.New("built-in admin role must retain roles:read and roles:update permissions")
	errCustomRoleCode                     = errors.New("invalid role code")
)

type ProductAdminRoleModel struct {
	DB     *gorm.DB
	logger *logrus.Entry
}

func NewProductAdminRoleModel(db *gorm.DB, logger *logrus.Logger) *ProductAdminRoleModel {
	return &ProductAdminRoleModel{DB: db, logger: logger.WithField("model", "product_admin_role")}
}

// fallbackLogger is used when a model is constructed without New (tests).
func (m *ProductAdminRoleModel) log() *logrus.Entry {
	if m.logger != nil {
		return m.logger
	}
	return logrus.New().WithField("model", "product_admin_role")
}

// ensureLogger fills a nil logger (models built as struct literals in tests).
func (m *ProductAdminRoleModel) ensureLogger() *ProductAdminRoleModel {
	if m.logger == nil {
		m.logger = m.log()
	}
	return m
}

// SeedDefaultAdminRoles inserts the built-in admin/user roles when missing and
// initializes their default grants exactly once. Existing roles and their
// grants (including manual edits) are never overwritten on later startups.
func SeedDefaultAdminRoles(ctx context.Context, db *gorm.DB) error {
	return dbmodels.SeedDefaultAdminRoles(ctx, db)
}

// RoleDTO is the admin-facing role shape from §3.4.
type RoleDTO struct {
	ID              uint64   `json:"id"`
	Code            string   `json:"code"`
	Name            string   `json:"name"`
	Description     string   `json:"description"`
	IsBuiltin       bool     `json:"isBuiltin"`
	Status          string   `json:"status"`
	UserCount       int64    `json:"userCount"`
	MenuKeys        []string `json:"menuKeys"`
	PermissionCodes []string `json:"permissionCodes"`
}

func (m *ProductAdminRoleModel) roleDTOs(ctx context.Context, roles []dbmodels.AdminRole) ([]RoleDTO, error) {
	out := make([]RoleDTO, 0, len(roles))
	if len(roles) == 0 {
		return out, nil
	}
	ids := make([]uint64, 0, len(roles))
	codes := make([]string, 0, len(roles))
	for i := range roles {
		ids = append(ids, roles[i].ID)
		codes = append(codes, roles[i].Code)
	}
	var roleMenus []dbmodels.AdminRoleMenu
	if err := m.DB.WithContext(ctx).Where("role_id IN ?", ids).Find(&roleMenus).Error; err != nil && !isMissingTableErr(err) {
		return nil, err
	}
	// Map menu id -> key so link rows can be translated into menu keys.
	var menus []dbmodels.AdminMenu
	if err := m.DB.WithContext(ctx).Find(&menus).Error; err != nil && !isMissingTableErr(err) {
		return nil, err
	}
	menuKeyByID := make(map[string]string, len(menus))
	for _, mn := range menus {
		menuKeyByID[mn.ID] = mn.Key
	}
	menusByRole := map[uint64][]string{}
	for _, rm := range roleMenus {
		if key, ok := menuKeyByID[rm.MenuID]; ok {
			menusByRole[rm.RoleID] = append(menusByRole[rm.RoleID], key)
		}
	}

	var perms []dbmodels.AdminRolePermission
	if err := m.DB.WithContext(ctx).Where("role_id IN ?", ids).Find(&perms).Error; err != nil && !isMissingTableErr(err) {
		return nil, err
	}
	permsByRole := map[uint64][]string{}
	for _, p := range perms {
		permsByRole[p.RoleID] = append(permsByRole[p.RoleID], p.PermissionCode)
	}

	type countRow struct {
		Role  string
		Count int64
	}
	var counts []countRow
	if err := m.DB.WithContext(ctx).Model(&dbmodels.ProductUser{}).
		Select("role, COUNT(*) AS count").
		Where("role IN ?", codes).
		Group("role").Scan(&counts).Error; err != nil && !isMissingTableErr(err) {
		return nil, err
	}
	userCountByCode := map[string]int64{}
	for _, c := range counts {
		userCountByCode[c.Role] = c.Count
	}

	for i := range roles {
		role := roles[i]
		dto := RoleDTO{
			ID:              role.ID,
			Code:            role.Code,
			Name:            role.Name,
			Description:     role.Description,
			IsBuiltin:       role.IsBuiltin,
			Status:          role.Status,
			UserCount:       userCountByCode[role.Code],
			MenuKeys:        []string{},
			PermissionCodes: []string{},
		}
		// Built-in roles are stored like any other role: their grants come
		// from admin_role_menus/admin_role_permissions, not hardcoded defaults.
		if keys := menusByRole[role.ID]; len(keys) > 0 {
			dto.MenuKeys = normalizeStrings(keys)
		}
		if codes := permsByRole[role.ID]; len(codes) > 0 {
			dto.PermissionCodes = normalizePermissionCodes(codes)
		}
		out = append(out, dto)
	}
	return out, nil
}

func normalizeStrings(in []string) []string {
	seen := map[string]struct{}{}
	out := make([]string, 0, len(in))
	for _, s := range in {
		if _, ok := seen[s]; ok {
			continue
		}
		seen[s] = struct{}{}
		out = append(out, s)
	}
	return out
}

func normalizePermissionCodes(in []string) []string {
	set := make(map[string]struct{}, len(in))
	for _, code := range in {
		if IsKnownPermissionCode(code) {
			set[code] = struct{}{}
		}
	}
	// Preserve catalog order for stable output.
	out := make([]string, 0, len(set))
	for _, code := range AllPermissionCodes() {
		if _, ok := set[code]; ok {
			out = append(out, code)
		}
	}
	return out
}

func isMissingTableErr(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "no such table") || strings.Contains(msg, "doesn't exist") || strings.Contains(msg, "unknown table")
}

// ListRoles returns all roles (built-in included) with user counts and grants.
func (m *ProductAdminRoleModel) ListRoles(ctx context.Context) ([]RoleDTO, error) {
	m.ensureLogger()
	var roles []dbmodels.AdminRole
	if err := m.DB.WithContext(ctx).Order("is_builtin DESC, id ASC").Find(&roles).Error; err != nil {
		return nil, err
	}
	return m.roleDTOs(ctx, roles)
}

func validateRoleName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" || utf8.RuneCountInString(name) > roleNameMaxLen {
		return "", ErrInvalidRoleInput
	}
	return name, nil
}

func validateRoleDescription(desc string) (string, error) {
	desc = strings.TrimSpace(desc)
	if utf8.RuneCountInString(desc) > roleDescriptionMaxLen {
		return "", ErrInvalidRoleInput
	}
	return desc, nil
}

// validateMenuKeys translates menu keys into admin_menus IDs. Unknown keys
// are rejected with ErrInvalidRoleInput.
func (m *ProductAdminRoleModel) validateMenuKeys(ctx context.Context, keys []string) ([]string, error) {
	normalized := normalizeStrings(keys)
	if len(normalized) == 0 {
		return nil, nil
	}
	var menus []dbmodels.AdminMenu
	if err := m.DB.WithContext(ctx).Find(&menus).Error; err != nil {
		if isMissingTableErr(err) {
			return nil, ErrInvalidRoleInput
		}
		return nil, err
	}
	keyToID := make(map[string]string, len(menus))
	for _, mn := range menus {
		keyToID[mn.Key] = mn.ID
	}
	ids := make([]string, 0, len(normalized))
	for _, key := range normalized {
		if len(key) == 0 || len(key) > roleMenuKeyMaxLen {
			return nil, ErrInvalidRoleInput
		}
		id, ok := keyToID[key]
		if !ok {
			return nil, ErrInvalidRoleInput
		}
		ids = append(ids, id)
	}
	return ids, nil
}

func validatePermissionCodes(codes []string) ([]string, error) {
	normalized := normalizeStrings(codes)
	for _, code := range normalized {
		if !IsKnownPermissionCode(code) {
			return nil, ErrInvalidRoleInput
		}
	}
	return normalized, nil
}

func generateRoleCode() string {
	var b [4]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "role_" + strings.ToLower(hex.EncodeToString(b[:]))
	}
	return roleCustomCodePrefix + hex.EncodeToString(b[:])
}

type RoleCreateInput struct {
	Code            string
	Name            string
	Description     string
	Status          string
	MenuKeys        []string
	PermissionCodes []string
}

// CreateRole creates a custom role with menu and operation permission grants.
func (m *ProductAdminRoleModel) CreateRole(ctx context.Context, in RoleCreateInput) (*RoleDTO, error) {
	m.ensureLogger()
	name, err := validateRoleName(in.Name)
	if err != nil {
		return nil, err
	}
	desc, err := validateRoleDescription(in.Description)
	if err != nil {
		return nil, err
	}
	status := strings.TrimSpace(in.Status)
	if status == "" {
		status = dbmodels.AdminRoleStatusActive
	}
	if status != dbmodels.AdminRoleStatusActive && status != dbmodels.AdminRoleStatusDisabled {
		return nil, ErrInvalidRoleStatus
	}
	code := strings.TrimSpace(in.Code)
	if code != "" {
		if code == dbmodels.RoleBuiltinAdmin || code == dbmodels.RoleBuiltinUser || len(code) > roleCodeMaxLen || strings.ContainsAny(code, " \t\r\n") {
			return nil, ErrInvalidRoleInput
		}
	}
	menuIDs, err := m.validateMenuKeys(ctx, in.MenuKeys)
	if err != nil {
		return nil, err
	}
	perms, err := validatePermissionCodes(in.PermissionCodes)
	if err != nil {
		return nil, err
	}

	var created dbmodels.AdminRole
	err = m.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var clash int64
		if err := tx.Model(&dbmodels.AdminRole{}).Where("name = ?", name).Count(&clash).Error; err != nil {
			return err
		}
		if clash > 0 {
			return ErrRoleNameTaken
		}
		if code != "" {
			if err := tx.Model(&dbmodels.AdminRole{}).Where("code = ?", code).Count(&clash).Error; err != nil {
				return err
			}
			if clash > 0 {
				return ErrRoleCodeTaken
			}
		}
		if code == "" {
			for attempt := 0; attempt < 5; attempt++ {
				candidate := generateRoleCode()
				var existing int64
				if err := tx.Model(&dbmodels.AdminRole{}).Where("code = ?", candidate).Count(&existing).Error; err != nil {
					return err
				}
				if existing == 0 {
					code = candidate
					break
				}
			}
			if code == "" {
				return ErrRoleCodeTaken
			}
		}
		created = dbmodels.AdminRole{
			Code:        code,
			Name:        name,
			Description: desc,
			IsBuiltin:   false,
			Status:      status,
		}
		if err := tx.Create(&created).Error; err != nil {
			msg := strings.ToLower(err.Error())
			if strings.Contains(msg, "unique") || strings.Contains(msg, "duplicate") {
				// Distinguish which unique index collided (name vs code).
				var byCode int64
				if tx.Model(&dbmodels.AdminRole{}).Where("code = ?", created.Code).Count(&byCode).Error == nil && byCode > 0 && in.Code != "" {
					return ErrRoleCodeTaken
				}
				return ErrRoleNameTaken
			}
			return err
		}
		if err := replaceRoleGrants(tx, created.ID, menuIDs, perms); err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	m.log().WithFields(logrus.Fields{
		"audit_action": "admin_create_role",
		"role_id":      created.ID,
		"role_code":    created.Code,
		"role_name":    created.Name,
	}).Info("admin role audit")
	dtos, err := m.roleDTOs(ctx, []dbmodels.AdminRole{created})
	if err != nil {
		return nil, err
	}
	return &dtos[0], nil
}

func replaceRoleGrants(tx *gorm.DB, roleID uint64, menuIDs, perms []string) error {
	if err := tx.Where("role_id = ?", roleID).Delete(&dbmodels.AdminRoleMenu{}).Error; err != nil {
		return err
	}
	if err := tx.Where("role_id = ?", roleID).Delete(&dbmodels.AdminRolePermission{}).Error; err != nil {
		return err
	}
	for _, menuID := range menuIDs {
		row := dbmodels.AdminRoleMenu{RoleID: roleID, MenuID: menuID}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
			return err
		}
	}
	for _, code := range perms {
		row := dbmodels.AdminRolePermission{RoleID: roleID, PermissionCode: code}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
			return err
		}
	}
	return nil
}

// RoleUpdateInput carries optional fields for PATCH /admin/roles/:id.
type RoleUpdateInput struct {
	Name            *string
	Description     *string
	Status          *string
	MenuKeys        *[]string
	PermissionCodes *[]string
}

// UpdateRole updates a role. Built-in admin/user roles may edit
// name/description/status/menuKeys/permissionCodes (code is never mutable),
// subject to the admin safety guards: the built-in admin role cannot be
// disabled and must keep roles:read and roles:update.
func (m *ProductAdminRoleModel) UpdateRole(ctx context.Context, id uint64, in RoleUpdateInput) (*RoleDTO, error) {
	m.ensureLogger()
	if in.Name == nil && in.Description == nil && in.Status == nil && in.MenuKeys == nil && in.PermissionCodes == nil {
		return nil, ErrInvalidRoleInput
	}
	var name, desc, status string
	var err error
	if in.Name != nil {
		name, err = validateRoleName(*in.Name)
		if err != nil {
			return nil, err
		}
	}
	if in.Description != nil {
		desc, err = validateRoleDescription(*in.Description)
		if err != nil {
			return nil, err
		}
	}
	if in.Status != nil {
		status = strings.TrimSpace(*in.Status)
		if status != dbmodels.AdminRoleStatusActive && status != dbmodels.AdminRoleStatusDisabled {
			return nil, ErrInvalidRoleStatus
		}
	}
	var menuIDs []string
	if in.MenuKeys != nil {
		menuIDs, err = m.validateMenuKeys(ctx, *in.MenuKeys)
		if err != nil {
			return nil, err
		}
	}
	var perms []string
	if in.PermissionCodes != nil {
		perms, err = validatePermissionCodes(*in.PermissionCodes)
		if err != nil {
			return nil, err
		}
	}

	var updated dbmodels.AdminRole
	err = m.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var target dbmodels.AdminRole
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&target, id).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrRoleNotFound
			}
			return err
		}
		if target.Code == dbmodels.RoleBuiltinAdmin {
			if in.Status != nil && status == dbmodels.AdminRoleStatusDisabled {
				return ErrBuiltinAdminCannotDisable
			}
			finalPerms := perms
			if in.PermissionCodes == nil {
				// Permission codes omitted: the stored grants are retained and
				// must still satisfy the admin safety requirement.
				var rows []dbmodels.AdminRolePermission
				if err := tx.Where("role_id = ?", id).Find(&rows).Error; err != nil {
					return err
				}
				finalPerms = make([]string, 0, len(rows))
				for _, row := range rows {
					finalPerms = append(finalPerms, row.PermissionCode)
				}
			}
			finalPerms = normalizeStrings(finalPerms)
			hasRolesRead, hasRolesUpdate := false, false
			for _, code := range finalPerms {
				switch code {
				case dbmodels.PermissionRolesRead:
					hasRolesRead = true
				case dbmodels.PermissionRolesUpdate:
					hasRolesUpdate = true
				}
			}
			if !hasRolesRead || !hasRolesUpdate {
				return ErrBuiltinAdminRequiresCorePermission
			}
		}
		updates := map[string]any{}
		if in.Name != nil && name != target.Name {
			var clash int64
			if err := tx.Model(&dbmodels.AdminRole{}).Where("name = ? AND id <> ?", name, id).Count(&clash).Error; err != nil {
				return err
			}
			if clash > 0 {
				return ErrRoleNameTaken
			}
			updates["name"] = name
		}
		if in.Description != nil && desc != target.Description {
			updates["description"] = desc
		}
		if in.Status != nil && status != target.Status {
			updates["status"] = status
		}
		if len(updates) > 0 {
			if err := tx.Model(&dbmodels.AdminRole{}).Where("id = ?", id).Updates(updates).Error; err != nil {
				return err
			}
		}
		if in.MenuKeys != nil || in.PermissionCodes != nil {
			// Replace only the grant type supplied; the other stays intact.
			if in.MenuKeys != nil {
				if err := tx.Where("role_id = ?", id).Delete(&dbmodels.AdminRoleMenu{}).Error; err != nil {
					return err
				}
				for _, menuID := range menuIDs {
					row := dbmodels.AdminRoleMenu{RoleID: id, MenuID: menuID}
					if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
						return err
					}
				}
			}
			if in.PermissionCodes != nil {
				if err := tx.Where("role_id = ?", id).Delete(&dbmodels.AdminRolePermission{}).Error; err != nil {
					return err
				}
				for _, code := range perms {
					row := dbmodels.AdminRolePermission{RoleID: id, PermissionCode: code}
					if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
						return err
					}
				}
			}
		}
		return tx.First(&updated, id).Error
	})
	if err != nil {
		return nil, err
	}
	m.log().WithFields(logrus.Fields{
		"audit_action": "admin_update_role",
		"role_id":      id,
		"role_code":    updated.Code,
	}).Info("admin role audit")
	dtos, err := m.roleDTOs(ctx, []dbmodels.AdminRole{updated})
	if err != nil {
		return nil, err
	}
	return &dtos[0], nil
}

// DeleteRole removes a custom role that is not referenced by any user.
func (m *ProductAdminRoleModel) DeleteRole(ctx context.Context, id uint64) error {
	m.ensureLogger()
	err := m.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var target dbmodels.AdminRole
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&target, id).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrRoleNotFound
			}
			return err
		}
		if target.IsBuiltin || target.Code == dbmodels.RoleBuiltinAdmin || target.Code == dbmodels.RoleBuiltinUser {
			return ErrBuiltinRoleImmutable
		}
		var users int64
		if err := tx.Model(&dbmodels.ProductUser{}).Where("role = ?", target.Code).Count(&users).Error; err != nil {
			return err
		}
		if users > 0 {
			return ErrRoleInUse
		}
		if err := tx.Where("role_id = ?", id).Delete(&dbmodels.AdminRoleMenu{}).Error; err != nil {
			return err
		}
		if err := tx.Where("role_id = ?", id).Delete(&dbmodels.AdminRolePermission{}).Error; err != nil {
			return err
		}
		return tx.Where("id = ?", id).Delete(&dbmodels.AdminRole{}).Error
	})
	if err != nil {
		return err
	}
	m.log().WithFields(logrus.Fields{
		"audit_action": "admin_delete_role",
		"role_id":      id,
	}).Info("admin role audit")
	return nil
}

// ResolveAccess returns the effective menus (non-disabled only) and
// operation permission codes for a user role. Every role, including built-in
// admin and user, is resolved uniformly from admin_roles.status and the
// grant tables; unknown or disabled roles get empty arrays. Results are read
// from the database on each call so permission changes take effect
// immediately without re-login.
func (m *ProductAdminRoleModel) ResolveAccess(ctx context.Context, roleCode string) ([]dbmodels.AdminMenu, []string, error) {
	m.ensureLogger()
	emptyMenus := []dbmodels.AdminMenu{}
	emptyPerms := []string{}

	var menus []dbmodels.AdminMenu
	menusQuery := m.DB.WithContext(ctx).Where("status = ?", dbmodels.AdminMenuStatusNormal).Order("sort ASC, id ASC")
	if err := menusQuery.Find(&menus).Error; err != nil && !isMissingTableErr(err) {
		return nil, nil, err
	}
	if menus == nil {
		menus = emptyMenus
	}

	if roleCode == "" {
		return emptyMenus, emptyPerms, nil
	}

	var role dbmodels.AdminRole
	if err := m.DB.WithContext(ctx).Where("code = ?", roleCode).First(&role).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) || isMissingTableErr(err) {
			return emptyMenus, emptyPerms, nil
		}
		return nil, nil, err
	}
	if role.Status != dbmodels.AdminRoleStatusActive {
		return emptyMenus, emptyPerms, nil
	}

	var roleMenus []dbmodels.AdminRoleMenu
	if err := m.DB.WithContext(ctx).Where("role_id = ?", role.ID).Find(&roleMenus).Error; err != nil && !isMissingTableErr(err) {
		return nil, nil, err
	}
	menuIDSet := make(map[string]struct{}, len(roleMenus))
	for _, rm := range roleMenus {
		menuIDSet[rm.MenuID] = struct{}{}
	}
	grantedMenus := make([]dbmodels.AdminMenu, 0, len(menuIDSet))
	for _, mn := range menus {
		if _, ok := menuIDSet[mn.ID]; ok {
			grantedMenus = append(grantedMenus, mn)
		}
	}

	var perms []dbmodels.AdminRolePermission
	if err := m.DB.WithContext(ctx).Where("role_id = ?", role.ID).Find(&perms).Error; err != nil && !isMissingTableErr(err) {
		return nil, nil, err
	}
	codes := make([]string, 0, len(perms))
	for _, p := range perms {
		codes = append(codes, p.PermissionCode)
	}
	return grantedMenus, normalizePermissionCodes(codes), nil
}

// RoleHasPermission reports whether a role is allowed a given permission code.
func (m *ProductAdminRoleModel) RoleHasPermission(ctx context.Context, roleCode, permission string) (bool, error) {
	m.ensureLogger()
	if roleCode == "" || !IsKnownPermissionCode(permission) {
		return false, nil
	}
	_, perms, err := m.ResolveAccess(ctx, roleCode)
	if err != nil {
		return false, err
	}
	for _, code := range perms {
		if code == permission {
			return true, nil
		}
	}
	return false, nil
}

// ValidateAssignableRole checks that roleCode exists and is active, and
// returns it trimmed. Built-in admin/user always exist even if the
// admin_roles table has not been migrated (legacy databases/tests).
func (m *ProductAdminRoleModel) ValidateAssignableRole(ctx context.Context, roleCode string) (string, error) {
	m.ensureLogger()
	roleCode = strings.TrimSpace(roleCode)
	if roleCode == "" {
		return "", ErrInvalidUserInput
	}
	if roleCode == dbmodels.RoleBuiltinAdmin || roleCode == dbmodels.RoleBuiltinUser {
		var role dbmodels.AdminRole
		err := m.DB.WithContext(ctx).Where("code = ?", roleCode).First(&role).Error
		if err == nil {
			if role.Status != dbmodels.AdminRoleStatusActive {
				return "", ErrInvalidUserInput
			}
			return roleCode, nil
		}
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return roleCode, nil
		}
		if isMissingTableErr(err) {
			return roleCode, nil
		}
		return "", err
	}
	var role dbmodels.AdminRole
	if err := m.DB.WithContext(ctx).Where("code = ?", roleCode).First(&role).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) || isMissingTableErr(err) {
			return "", ErrInvalidUserInput
		}
		return "", err
	}
	if role.Status != dbmodels.AdminRoleStatusActive {
		return "", ErrInvalidUserInput
	}
	return role.Code, nil
}
