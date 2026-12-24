package dbservice

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
)

func newTestDatabaseService(t *testing.T) *DatabaseService {
	t.Helper()
	gdb, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "svc.db")+"?_busy_timeout=10000&_txlock=immediate"), &gorm.Config{
		Logger: gormlogger.Default.LogMode(gormlogger.Silent),
	})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	logger := logrus.New()
	logger.SetLevel(logrus.PanicLevel)
	return New(Args{Ctx: context.Background(), Db: gdb, Logger: logger})
}

func TestSeedInitialDataCreatesAndPreservesAdminMenus(t *testing.T) {
	s := newTestDatabaseService(t)

	// Simulate an existing data volume that predates the menu feature: only
	// the product tables exist, pnm_admin_menus is created on "restart".
	if err := s.db.AutoMigrate(&dbmodels.ProductUser{}, &dbmodels.SystemState{}, &dbmodels.AdminMenu{}); err != nil {
		t.Fatalf("migrate product tables: %v", err)
	}
	log := logrus.NewEntry(logrus.New())

	// First boot creates the table and seeds the six built-in menus.
	if err := s.seedInitialData(log); err != nil {
		t.Fatalf("first seedInitialData: %v", err)
	}
	var menus []dbmodels.AdminMenu
	if err := s.db.Order("sort ASC").Find(&menus).Error; err != nil {
		t.Fatalf("list menus: %v", err)
	}
	if len(menus) != 6 {
		t.Fatalf("expected 6 seeded menus, got %d", len(menus))
	}
	want := map[string]string{
		"menu-users": "用户管理", "menu-scheduled": "会议预定", "menu-permissions": "权限管理",
		"menu-menus": "菜单管理", "menu-history": "会议历史", "menu-settings": "系统管理",
	}
	for i, m := range menus {
		if m.Sort != i+1 || m.Status != dbmodels.AdminMenuStatusNormal || m.Type != dbmodels.AdminMenuTypeMenu {
			t.Fatalf("seeded menu #%d wrong: %+v", i, m)
		}
		if want[m.ID] != m.Name {
			t.Fatalf("seeded menu %s name wrong: %+v", m.ID, m)
		}
		if m.ParentID != nil {
			t.Fatalf("seeded menu %s parent should be null: %+v", m.ID, m)
		}
	}

	// Customize, then simulate another restart: table stays, customizations
	// intact, no duplicate rows.
	if err := s.db.Model(&dbmodels.AdminMenu{}).Where("id = ?", "menu-history").
		Updates(map[string]any{"status": dbmodels.AdminMenuStatusDisabled, "sort": 9}).Error; err != nil {
		t.Fatalf("customize: %v", err)
	}
	if err := s.seedInitialData(log); err != nil {
		t.Fatalf("second seedInitialData: %v", err)
	}
	if err := s.db.Find(&menus).Error; err != nil {
		t.Fatalf("re-list menus: %v", err)
	}
	if len(menus) != 6 {
		t.Fatalf("second seed must not duplicate menus, got %d", len(menus))
	}
	var history dbmodels.AdminMenu
	if err := s.db.First(&history, "id = ?", "menu-history").Error; err != nil {
		t.Fatalf("reload history: %v", err)
	}
	if history.Status != dbmodels.AdminMenuStatusDisabled || history.Sort != 9 {
		t.Fatalf("second seed overwrote customization: %+v", history)
	}
}
