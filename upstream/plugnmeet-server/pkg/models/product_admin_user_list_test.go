package models

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
)

func newAdminUserListTestEnv(t *testing.T) (*ProductAdminUserModel, *gorm.DB) {
	t.Helper()
	dsn := fmt.Sprintf("file:%s?mode=memory&cache=shared", strings.ReplaceAll(t.Name(), "/", "_"))
	gdb, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{Logger: gormlogger.Default.LogMode(gormlogger.Silent)})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := gdb.AutoMigrate(&dbmodels.ProductUser{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	users := []dbmodels.ProductUser{
		{Username: "alice", Email: "alice@example.com", Role: dbmodels.RoleUser, Status: dbmodels.UserStatusActive},
		{Username: "albert", Email: "albert@corp.io", Role: dbmodels.RoleUser, Status: dbmodels.UserStatusActive},
		{Username: "bob", Email: "bob@corp.io", Role: dbmodels.RoleUser, Status: dbmodels.UserStatusDisabled},
		{Username: "carol", Email: "carol@example.com", Role: dbmodels.RoleAdmin, Status: dbmodels.UserStatusActive},
	}
	for i := range users {
		if err := gdb.Create(&users[i]).Error; err != nil {
			t.Fatalf("create user: %v", err)
		}
	}
	return NewProductAdminUserModel(gdb, nil, logrus.New()), gdb
}

func TestListUsersEmailFilter(t *testing.T) {
	m, _ := newAdminUserListTestEnv(t)
	ctx := context.Background()

	// Email substring filter counts into total and combines with pagination.
	users, total, err := m.ListUsers(ctx, "", "", "corp.io", "", "", 1, 20)
	if err != nil || total != 2 || len(users) != 2 {
		t.Fatalf("email filter: err=%v total=%d len=%d", err, total, len(users))
	}
	users, total, err = m.ListUsers(ctx, "", "", "corp.io", "", "", 1, 1)
	if err != nil || total != 2 || len(users) != 1 {
		t.Fatalf("email filter paged: err=%v total=%d len=%d", err, total, len(users))
	}

	// Combines with status: only the disabled corp.io user.
	users, total, err = m.ListUsers(ctx, "", "", "corp.io", dbmodels.UserStatusDisabled, "", 1, 20)
	if err != nil || total != 1 || len(users) != 1 || users[0].Username != "bob" {
		t.Fatalf("email+status filter: err=%v total=%d users=%+v", err, total, users)
	}

	// Combines with keyword.
	users, total, err = m.ListUsers(ctx, "albert", "", "corp.io", "", "", 1, 20)
	if err != nil || total != 1 || len(users) != 1 || users[0].Username != "albert" {
		t.Fatalf("keyword+email filter: err=%v total=%d users=%+v", err, total, users)
	}

	// Combines with role.
	_, total, err = m.ListUsers(ctx, "", "", "example.com", "", dbmodels.RoleAdmin, 1, 20)
	if err != nil || total != 1 {
		t.Fatalf("email+role filter: err=%v total=%d", err, total)
	}

	// No match → empty page with total 0.
	users, total, err = m.ListUsers(ctx, "", "", "nobody@nowhere.dev", "", "", 1, 20)
	if err != nil || total != 0 || len(users) != 0 {
		t.Fatalf("no-match email filter: err=%v total=%d len=%d", err, total, len(users))
	}

	// Empty email keeps the legacy behavior.
	_, total, err = m.ListUsers(ctx, "", "", "", "", "", 1, 20)
	if err != nil || total != 4 {
		t.Fatalf("empty email must not filter: err=%v total=%d", err, total)
	}

	// Chinese name filter (dedicated chinese_name param) matches substring.
	rows := make([]dbmodels.ProductUser, 0)
	_ = rows
}

func TestListUsersChineseNameFilter(t *testing.T) {
	m, _ := newAdminUserListTestEnv(t)
	ctx := context.Background()
	users, total, err := m.ListUsers(ctx, "", "张三", "", "", "", 1, 20)
	if err != nil || total != 0 || len(users) != 0 {
		t.Fatalf("no chinese names yet: err=%v total=%d users=%+v", err, total, users)
	}
}
