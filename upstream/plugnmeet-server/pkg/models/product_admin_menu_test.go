package models

import (
	"context"
	"errors"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
)

func newMenuTestModel(t *testing.T) *ProductAdminMenuModel {
	t.Helper()
	_, _, gdb := newProductAuthTestEnv(t)
	ctx := context.Background()
	if err := gdb.AutoMigrate(&dbmodels.AdminMenu{}); err != nil {
		t.Fatalf("migrate admin menus: %v", err)
	}
	if err := SeedDefaultAdminMenus(ctx, gdb); err != nil {
		t.Fatalf("seed admin menus: %v", err)
	}
	return NewProductAdminMenuModel(gdb, logrus.New())
}

func TestSeedDefaultAdminMenusIdempotent(t *testing.T) {
	m := newMenuTestModel(t)
	ctx := context.Background()

	menus, err := m.ListMenus(ctx)
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if len(menus) != 6 {
		t.Fatalf("expected 6 seeded menus, got %d", len(menus))
	}
	wantIDs := []string{"menu-users", "menu-scheduled", "menu-permissions", "menu-menus", "menu-history", "menu-settings"}
	for i, w := range wantIDs {
		if menus[i].ID != w || menus[i].Sort != i+1 || menus[i].Status != dbmodels.AdminMenuStatusNormal {
			t.Fatalf("seed mismatch at %d: %+v", i, menus[i])
		}
	}

	// Admin customization must survive a re-seed (table non-empty => no-op).
	if _, err := m.UpdateMenu(ctx, "menu-history", AdminMenuUpdateInput{Status: statusPtr(dbmodels.AdminMenuStatusDisabled)}); err != nil {
		t.Fatalf("disable history: %v", err)
	}
	if err := SeedDefaultAdminMenus(ctx, m.db); err != nil {
		t.Fatalf("reseed: %v", err)
	}
	menus, err = m.ListMenus(ctx)
	if err != nil {
		t.Fatalf("list after reseed: %v", err)
	}
	if len(menus) != 6 {
		t.Fatalf("reseed inserted duplicates: %d menus", len(menus))
	}
	for i := range menus {
		if menus[i].ID == "menu-history" && menus[i].Status != dbmodels.AdminMenuStatusDisabled {
			t.Fatalf("reseed overwrote customization: %+v", menus[i])
		}
	}
}

func statusPtr(s string) *string { return &s }
func intPtr(i int) *int          { return &i }

func TestAdminMenuModelUpdateRules(t *testing.T) {
	m := newMenuTestModel(t)
	ctx := context.Background()

	// Built-in management menu can never be disabled.
	if _, err := m.UpdateMenu(ctx, "menu-menus", AdminMenuUpdateInput{Status: statusPtr(dbmodels.AdminMenuStatusDisabled)}); !errors.Is(err, ErrCannotDisableMenuManage) {
		t.Fatalf("disable management menu should fail, got %v", err)
	}
	// Other built-ins can be disabled and re-sorted.
	updated, err := m.UpdateMenu(ctx, "menu-history", AdminMenuUpdateInput{
		Status: statusPtr(dbmodels.AdminMenuStatusDisabled), Sort: intPtr(9),
	})
	if err != nil {
		t.Fatalf("disable history: %v", err)
	}
	if updated.Status != dbmodels.AdminMenuStatusDisabled || updated.Sort != 9 {
		t.Fatalf("update mismatch: %+v", updated)
	}
	// Persistence across reads.
	menus, _ := m.ListMenus(ctx)
	var found *dbmodels.AdminMenu
	for i := range menus {
		if menus[i].ID == "menu-history" {
			found = &menus[i]
		}
	}
	if found == nil || found.Status != dbmodels.AdminMenuStatusDisabled {
		t.Fatalf("update not persisted: %+v", menus)
	}

	// Invalid inputs.
	if _, err := m.UpdateMenu(ctx, "menu-history", AdminMenuUpdateInput{}); !errors.Is(err, ErrInvalidMenuInput) {
		t.Fatalf("empty update should be invalid, got %v", err)
	}
	if _, err := m.UpdateMenu(ctx, "menu-history", AdminMenuUpdateInput{Sort: intPtr(0)}); !errors.Is(err, ErrInvalidMenuInput) {
		t.Fatalf("sort 0 should be invalid, got %v", err)
	}
	if _, err := m.UpdateMenu(ctx, "menu-history", AdminMenuUpdateInput{Status: statusPtr("disabled")}); !errors.Is(err, ErrInvalidMenuInput) {
		t.Fatalf("english status should be invalid, got %v", err)
	}
	if _, err := m.UpdateMenu(ctx, "menu-history", AdminMenuUpdateInput{Name: statusPtr("  ")}); !errors.Is(err, ErrInvalidMenuInput) {
		t.Fatalf("blank name should be invalid, got %v", err)
	}
	if _, err := m.UpdateMenu(ctx, "no-such", AdminMenuUpdateInput{Sort: intPtr(2)}); !errors.Is(err, ErrMenuNotFound) {
		t.Fatalf("unknown menu should be not found, got %v", err)
	}
	// Duplicate rename rejected.
	if _, err := m.UpdateMenu(ctx, "menu-history", AdminMenuUpdateInput{Name: statusPtr("用户管理")}); !errors.Is(err, ErrMenuNameTaken) {
		t.Fatalf("duplicate name should be taken, got %v", err)
	}
}

func TestAdminMenuModelCreateRules(t *testing.T) {
	m := newMenuTestModel(t)
	ctx := context.Background()

	// Defaults: type=菜单, status=正常, sort=max+1=7.
	created, err := m.CreateMenu(ctx, AdminMenuCreateInput{Name: "审计日志", Path: "/admin/audit"})
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	if created.Sort != 7 || created.Status != dbmodels.AdminMenuStatusNormal || created.Type != dbmodels.AdminMenuTypeMenu {
		t.Fatalf("defaults wrong: %+v", created)
	}
	if created.ID == "" || created.Key == "" {
		t.Fatalf("id/key not allocated: %+v", created)
	}
	parent := created.ID

	// Explicit values incl. parent.
	child, err := m.CreateMenu(ctx, AdminMenuCreateInput{
		Name: "查看按钮", Path: "/admin/audit/view", Type: dbmodels.AdminMenuTypeButton,
		Sort: intPtr(3), Status: dbmodels.AdminMenuStatusDisabled, ParentID: &parent,
	})
	if err != nil {
		t.Fatalf("create child: %v", err)
	}
	if child.Sort != 3 || child.ParentID == nil || *child.ParentID != parent {
		t.Fatalf("child mismatch: %+v", child)
	}

	// Duplicate name.
	if _, err := m.CreateMenu(ctx, AdminMenuCreateInput{Name: "审计日志", Path: "/admin/audit2"}); !errors.Is(err, ErrMenuNameTaken) {
		t.Fatalf("duplicate name should be taken, got %v", err)
	}
	// Invalid type / status / sort / empty fields.
	if _, err := m.CreateMenu(ctx, AdminMenuCreateInput{Name: "x", Path: "/x", Type: "tab"}); !errors.Is(err, ErrInvalidMenuInput) {
		t.Fatalf("invalid type should be invalid, got %v", err)
	}
	if _, err := m.CreateMenu(ctx, AdminMenuCreateInput{Name: "x", Path: "/x", Status: "active"}); !errors.Is(err, ErrInvalidMenuInput) {
		t.Fatalf("invalid status should be invalid, got %v", err)
	}
	if _, err := m.CreateMenu(ctx, AdminMenuCreateInput{Name: "x", Path: "/x", Sort: intPtr(0)}); !errors.Is(err, ErrInvalidMenuInput) {
		t.Fatalf("invalid sort should be invalid, got %v", err)
	}
	if _, err := m.CreateMenu(ctx, AdminMenuCreateInput{Name: " ", Path: "/x"}); !errors.Is(err, ErrInvalidMenuInput) {
		t.Fatalf("blank name should be invalid, got %v", err)
	}
	if _, err := m.CreateMenu(ctx, AdminMenuCreateInput{Name: "y"}); !errors.Is(err, ErrInvalidMenuInput) {
		t.Fatalf("missing path should be invalid, got %v", err)
	}
}
