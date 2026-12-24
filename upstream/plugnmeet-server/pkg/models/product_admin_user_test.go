package models

import (
	"context"
	"sync"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
)

func TestConcurrentAdminDisableLeavesActiveAdmin(t *testing.T) {
	auth, codes, gdb := newProductAuthTestEnv(t)
	ctx := context.Background()
	a, err := registerTestUser(t, auth, codes, "admina", "admina@example.com")
	if err != nil {
		t.Fatalf("register A: %v", err)
	}
	b, err := registerTestUser(t, auth, codes, "adminb", "adminb@example.com")
	if err != nil {
		t.Fatalf("register B: %v", err)
	}
	if err := gdb.Model(&dbmodels.ProductUser{}).Where("id = ?", b.ID).Update("role", dbmodels.RoleAdmin).Error; err != nil {
		t.Fatalf("promote B: %v", err)
	}

	adminModel := NewProductAdminUserModel(gdb, auth, logrus.New())
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		_, _ = adminModel.UpdateUser(ctx, a.ID, b.ID, ProductUserUpdateInput{Status: dbmodels.UserStatusDisabled})
	}()
	go func() {
		defer wg.Done()
		_, _ = adminModel.UpdateUser(ctx, b.ID, a.ID, ProductUserUpdateInput{Status: dbmodels.UserStatusDisabled})
	}()
	wg.Wait()

	var activeAdmins int64
	if err := gdb.Model(&dbmodels.ProductUser{}).Where("role = ? AND status = ?", dbmodels.RoleAdmin, dbmodels.UserStatusActive).Count(&activeAdmins).Error; err != nil {
		t.Fatalf("count active admins: %v", err)
	}
	if activeAdmins != 1 {
		t.Fatalf("expected exactly 1 active admin after concurrent disable, got %d", activeAdmins)
	}
}
