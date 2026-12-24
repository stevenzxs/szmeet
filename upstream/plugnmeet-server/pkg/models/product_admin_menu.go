package models

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"strings"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var (
	ErrMenuNotFound            = errors.New("menu not found")
	ErrInvalidMenuInput        = errors.New("invalid menu parameters")
	ErrCannotDisableMenuManage = errors.New("cannot disable the menu management entry")
	ErrMenuNameTaken           = errors.New("menu name already exists")
	errInvalidMenuIDorKey      = errors.New("failed to allocate a unique menu id")
)

type ProductAdminMenuModel struct {
	db     *gorm.DB
	logger *logrus.Entry
}

func NewProductAdminMenuModel(db *gorm.DB, logger *logrus.Logger) *ProductAdminMenuModel {
	return &ProductAdminMenuModel{db: db, logger: logger.WithField("model", "product_admin_menu")}
}

// SeedDefaultAdminMenus inserts the six built-in admin navigation entries
// when the menu table is empty. It never runs when any row exists, so
// repeated migrations or restarts never overwrite admin customizations.
func SeedDefaultAdminMenus(ctx context.Context, db *gorm.DB) error {
	var count int64
	if err := db.WithContext(ctx).Model(&dbmodels.AdminMenu{}).Count(&count).Error; err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	menus := dbmodels.DefaultAdminMenus()
	return db.WithContext(ctx).Clauses(clause.OnConflict{DoNothing: true}).Create(&menus).Error
}

func (m *ProductAdminMenuModel) ListMenus(ctx context.Context) ([]dbmodels.AdminMenu, error) {
	var menus []dbmodels.AdminMenu
	err := m.db.WithContext(ctx).Order("sort ASC, id ASC").Find(&menus).Error
	if menus == nil {
		menus = []dbmodels.AdminMenu{}
	}
	return menus, err
}

type AdminMenuUpdateInput struct {
	Name   *string
	Sort   *int
	Status *string
	Path   *string
}

func (m *ProductAdminMenuModel) UpdateMenu(ctx context.Context, id string, in AdminMenuUpdateInput) (*dbmodels.AdminMenu, error) {
	if in.Name == nil && in.Sort == nil && in.Status == nil && in.Path == nil {
		return nil, ErrInvalidMenuInput
	}
	name := ""
	if in.Name != nil {
		name = strings.TrimSpace(*in.Name)
		if name == "" {
			return nil, ErrInvalidMenuInput
		}
	}
	status := ""
	if in.Status != nil {
		status = strings.TrimSpace(*in.Status)
		if status != dbmodels.AdminMenuStatusNormal && status != dbmodels.AdminMenuStatusDisabled {
			return nil, ErrInvalidMenuInput
		}
	}
	path := ""
	if in.Path != nil {
		path = strings.TrimSpace(*in.Path)
		if path == "" {
			return nil, ErrInvalidMenuInput
		}
	}
	if in.Sort != nil && *in.Sort < 1 {
		return nil, ErrInvalidMenuInput
	}

	var updated dbmodels.AdminMenu
	err := m.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var target dbmodels.AdminMenu
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&target, "id = ?", id).Error; err != nil {
			return ErrMenuNotFound
		}
		// Built-in "菜单管理" entry must stay enabled, otherwise admins lose
		// access to the only page that could re-enable it.
		if target.Key == dbmodels.AdminMenuManagementKey && status == dbmodels.AdminMenuStatusDisabled {
			return ErrCannotDisableMenuManage
		}
		updates := map[string]any{}
		if in.Name != nil && name != target.Name {
			var clash int64
			if err := tx.Model(&dbmodels.AdminMenu{}).Where("name = ? AND id <> ?", name, id).Count(&clash).Error; err != nil {
				return err
			}
			if clash > 0 {
				return ErrMenuNameTaken
			}
			updates["name"] = name
		}
		if in.Path != nil && path != target.Path {
			updates["path"] = path
		}
		if in.Sort != nil && *in.Sort != target.Sort {
			updates["sort"] = *in.Sort
		}
		if in.Status != nil && status != target.Status {
			updates["status"] = status
		}
		if len(updates) > 0 {
			if err := tx.Model(&dbmodels.AdminMenu{}).Where("id = ?", id).Updates(updates).Error; err != nil {
				return err
			}
		}
		return tx.First(&updated, "id = ?", id).Error
	})
	if err != nil {
		return nil, err
	}
	m.logger.WithFields(logrus.Fields{
		"audit_action": "admin_update_menu",
		"menu_id":      id,
	}).Info("admin menu audit")
	return &updated, nil
}

type AdminMenuCreateInput struct {
	Name     string
	Path     string
	Type     string
	Sort     *int
	Status   string
	ParentID *string
}

func (m *ProductAdminMenuModel) CreateMenu(ctx context.Context, in AdminMenuCreateInput) (*dbmodels.AdminMenu, error) {
	name := strings.TrimSpace(in.Name)
	path := strings.TrimSpace(in.Path)
	if name == "" || path == "" {
		return nil, ErrInvalidMenuInput
	}
	typeName := strings.TrimSpace(in.Type)
	if typeName == "" {
		typeName = dbmodels.AdminMenuTypeMenu
	}
	switch typeName {
	case dbmodels.AdminMenuTypeCatalog, dbmodels.AdminMenuTypeMenu, dbmodels.AdminMenuTypeButton:
	default:
		return nil, ErrInvalidMenuInput
	}
	status := strings.TrimSpace(in.Status)
	if status == "" {
		status = dbmodels.AdminMenuStatusNormal
	}
	if status != dbmodels.AdminMenuStatusNormal && status != dbmodels.AdminMenuStatusDisabled {
		return nil, ErrInvalidMenuInput
	}
	var sort int
	if in.Sort != nil {
		if *in.Sort < 1 {
			return nil, ErrInvalidMenuInput
		}
		sort = *in.Sort
	}

	menu := &dbmodels.AdminMenu{
		Name:     name,
		Path:     path,
		Type:     typeName,
		Sort:     sort,
		Status:   status,
		ParentID: in.ParentID,
	}
	err := m.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var clash int64
		if err := tx.Model(&dbmodels.AdminMenu{}).Where("name = ?", name).Count(&clash).Error; err != nil {
			return err
		}
		if clash > 0 {
			return ErrMenuNameTaken
		}
		if menu.Sort == 0 {
			var maxSort *int
			if err := tx.Model(&dbmodels.AdminMenu{}).Select("MAX(sort)").Scan(&maxSort).Error; err != nil {
				return err
			}
			menu.Sort = 1
			if maxSort != nil && *maxSort >= 1 {
				menu.Sort = *maxSort + 1
			}
		}
		for i := 0; i < 5; i++ {
			menu.ID = "menu-" + randomMenuSuffix(6)
			menu.Key = "custom-" + randomMenuSuffix(8)
			var cnt int64
			if err := tx.Model(&dbmodels.AdminMenu{}).Where("id = ? OR `key` = ?", menu.ID, menu.Key).Count(&cnt).Error; err != nil {
				return err
			}
			if cnt == 0 {
				break
			}
			if i == 4 {
				return errInvalidMenuIDorKey
			}
		}
		return tx.Create(menu).Error
	})
	if err != nil {
		return nil, err
	}
	m.logger.WithFields(logrus.Fields{
		"audit_action": "admin_create_menu",
		"menu_id":      menu.ID,
		"menu_name":    menu.Name,
	}).Info("admin menu audit")
	return menu, nil
}

func randomMenuSuffix(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		// crypto/rand failure is practically impossible; fall back to a
		// deterministic but unique-enough value via hex of time is overkill.
		panic(err)
	}
	return hex.EncodeToString(b)
}
