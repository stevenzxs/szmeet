package models

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"sync"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	gormlogger "gorm.io/gorm/logger"
)

func newProductAuthTestEnv(t *testing.T) (*ProductAuthModel, *ProductEmailCodeModel, *gorm.DB) {
	t.Helper()
	dsn := fmt.Sprintf("%s?_busy_timeout=10000&_txlock=immediate", filepath.Join(t.TempDir(), "auth.db"))
	gdb, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{Logger: gormlogger.Default.LogMode(gormlogger.Silent)})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := gdb.AutoMigrate(&dbmodels.ProductUser{}, &dbmodels.SystemState{}, &dbmodels.EmailVerificationCode{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	if err := gdb.Exec(`CREATE TABLE IF NOT EXISTS pnm_system_settings (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		theme TEXT NOT NULL DEFAULT 'light',
		smtp_config TEXT,
		meeting_notes_config TEXT,
		updated_at DATETIME NOT NULL,
		updated_by INTEGER NOT NULL DEFAULT 0
	)`).Error; err != nil {
		t.Fatalf("create system settings table: %v", err)
	}
	if err := gdb.Clauses(clause.OnConflict{DoNothing: true}).Create(&dbmodels.SystemState{ID: 1}).Error; err != nil {
		t.Fatalf("seed system_state: %v", err)
	}
	logger := logrus.New()
	logger.SetLevel(logrus.PanicLevel)
	app := &config.AppConfig{ProductAuth: &config.ProductAuthConfig{
		JWTSecret: "test-product-secret",
		Email:     config.EmailConfig{Provider: "log", ReturnDevCode: true},
	}}
	codes := NewProductEmailCodeModel(gdb, &fakeMailer{}, app, logger)
	return NewProductAuthModel(gdb, codes, app, logger), codes, gdb
}

func registerTestUser(t *testing.T, auth *ProductAuthModel, codes *ProductEmailCodeModel, username, email string) (*dbmodels.ProductUser, error) {
	t.Helper()
	ctx := context.Background()
	code, err := codes.SendCode(ctx, email)
	if err != nil {
		t.Fatalf("SendCode(%s): %v", email, err)
	}
	return auth.Register(ctx, ProductRegisterInput{
		Username:  username,
		Password:  "Password123!",
		Email:     email,
		EmailCode: code,
	})
}

func TestProductAuthRegisterLoginAndSession(t *testing.T) {
	auth, codes, _ := newProductAuthTestEnv(t)
	ctx := context.Background()

	first, err := registerTestUser(t, auth, codes, "Alice", "alice@example.com")
	if err != nil {
		t.Fatalf("register first: %v", err)
	}
	if first.Role != dbmodels.RoleAdmin || first.Username != "alice" || first.EmailVerifiedAt == nil {
		t.Fatalf("unexpected first user: %+v", first)
	}
	second, err := registerTestUser(t, auth, codes, "bob", "bob@example.com")
	if err != nil {
		t.Fatalf("register second: %v", err)
	}
	if second.Role != dbmodels.RoleUser {
		t.Fatalf("expected second user role=user, got %s", second.Role)
	}

	logged, err := auth.Login(ctx, "ALICE", "Password123!")
	if err != nil || logged.ID != first.ID {
		t.Fatalf("Login failed: %v", err)
	}
	tok, err := auth.IssueSession(logged)
	if err != nil {
		t.Fatalf("IssueSession failed: %v", err)
	}
	fromSession, err := auth.VerifySession(ctx, tok)
	if err != nil || fromSession.Username != "alice" {
		t.Fatalf("VerifySession failed: %v", err)
	}
	if _, err := auth.Login(ctx, "alice", "wrong-password"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("expected ErrInvalidCredentials for wrong password, got %v", err)
	}
	if _, err := auth.Login(ctx, "nobody", "Password123!"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("expected ErrInvalidCredentials for unknown user, got %v", err)
	}
}

func TestRegisterConcurrentFirstAdmin(t *testing.T) {
	auth, codes, gdb := newProductAuthTestEnv(t)
	ctx := context.Background()

	const n = 16
	var wg sync.WaitGroup
	errs := make([]error, n)
	users := make([]*dbmodels.ProductUser, n)
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			email := fmt.Sprintf("user%d@example.com", i)
			code, err := codes.SendCode(ctx, email)
			if err != nil {
				errs[i] = err
				return
			}
			users[i], errs[i] = auth.Register(ctx, ProductRegisterInput{
				Username:  fmt.Sprintf("user%d", i),
				Password:  "Password123!",
				Email:     email,
				EmailCode: code,
			})
		}(i)
	}
	wg.Wait()
	for i, err := range errs {
		if err != nil {
			t.Fatalf("concurrent register %d failed: %v", i, err)
		}
	}
	var adminCount int64
	if err := gdb.Model(&dbmodels.ProductUser{}).Where("role = ?", dbmodels.RoleAdmin).Count(&adminCount).Error; err != nil {
		t.Fatalf("count admins: %v", err)
	}
	if adminCount != 1 {
		t.Fatalf("expected exactly 1 admin, got %d", adminCount)
	}
}

func TestProductAuthDuplicateDisabledAndValidation(t *testing.T) {
	auth, codes, gdb := newProductAuthTestEnv(t)
	ctx := context.Background()

	u, err := registerTestUser(t, auth, codes, "Alice", "alice@example.com")
	if err != nil {
		t.Fatalf("register: %v", err)
	}
	if _, err := registerTestUser(t, auth, codes, "ALICE", "other@example.com"); !errors.Is(err, ErrUsernameTaken) {
		t.Fatalf("expected ErrUsernameTaken, got %v", err)
	}
	if _, err := auth.Register(ctx, ProductRegisterInput{Username: "a", Password: "short", Email: "bad", EmailCode: "1"}); err == nil {
		t.Fatal("expected validation error for short username/password")
	}

	tok, _ := auth.IssueSession(u)
	if err := gdb.Model(&dbmodels.ProductUser{}).Where("id = ?", u.ID).Update("status", dbmodels.UserStatusDisabled).Error; err != nil {
		t.Fatalf("disable user: %v", err)
	}
	if _, err := auth.Login(ctx, "alice", "Password123!"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("expected disabled login to return ErrInvalidCredentials, got %v", err)
	}
	if _, err := auth.VerifySession(ctx, tok); !errors.Is(err, ErrUserDisabled) {
		t.Fatalf("expected disabled VerifySession to return ErrUserDisabled, got %v", err)
	}

	pwd, err := GenerateRandomPassword(16)
	if err != nil || len(pwd) != 16 {
		t.Fatalf("GenerateRandomPassword failed: %v %q", err, pwd)
	}
}

func TestRegisterAttemptLockoutSurvivesRollback(t *testing.T) {
	auth, codes, gdb := newProductAuthTestEnv(t)
	ctx := context.Background()
	email := "brute@example.com"
	code, err := codes.SendCode(ctx, email)
	if err != nil {
		t.Fatalf("SendCode: %v", err)
	}
	for i := 0; i < 5; i++ {
		_, err := auth.Register(ctx, ProductRegisterInput{
			Username: fmt.Sprintf("brute%d", i), Password: "Password123!", Email: email, EmailCode: "999999",
		})
		if !errors.Is(err, ErrEmailCodeInvalid) {
			t.Fatalf("attempt %d: expected ErrEmailCodeInvalid, got %v", i+1, err)
		}
	}
	var rec dbmodels.EmailVerificationCode
	if err := gdb.Where("email = ?", email).First(&rec).Error; err != nil {
		t.Fatalf("load code: %v", err)
	}
	if rec.Attempts != 5 {
		t.Fatalf("expected 5 persisted attempts after failed Register rollbacks, got %d", rec.Attempts)
	}
	if _, err := auth.Register(ctx, ProductRegisterInput{
		Username: "bruteok", Password: "Password123!", Email: email, EmailCode: code,
	}); !errors.Is(err, ErrEmailCodeInvalid) {
		t.Fatalf("expected 6th attempt with correct code to be locked out, got %v", err)
	}
}

func TestDummyBcryptHashIsValidCost12(t *testing.T) {
	err := bcrypt.CompareHashAndPassword(dummyPasswordHash, []byte("not-the-password"))
	if !errors.Is(err, bcrypt.ErrMismatchedHashAndPassword) {
		t.Fatalf("dummy hash must be valid bcrypt (ErrMismatchedHashAndPassword), got %v", err)
	}
}

func TestBootstrapStatusAndRegisterFirstAdmin(t *testing.T) {
	auth, _, gdb := newProductAuthTestEnv(t)
	ctx := context.Background()

	needs, err := auth.NeedsAdminSetup(ctx)
	if err != nil || !needs {
		t.Fatalf("expected NeedsAdminSetup=true on fresh DB, got %v, %v", needs, err)
	}

	admin, err := auth.RegisterFirstAdmin(ctx, ProductAdminRegisterInput{
		Username: "RootAdmin",
		Password: "Password123!",
		Email:    "Root@Example.com",
	})
	if err != nil {
		t.Fatalf("RegisterFirstAdmin failed: %v", err)
	}
	if admin.Role != dbmodels.RoleAdmin || admin.Username != "rootadmin" || admin.Email != "root@example.com" {
		t.Fatalf("unexpected admin user: %+v", admin)
	}
	if admin.EmailVerifiedAt != nil {
		t.Fatalf("expected EmailVerifiedAt to be nil, got %v", admin.EmailVerifiedAt)
	}
	var persisted dbmodels.ProductUser
	if err := gdb.First(&persisted, admin.ID).Error; err != nil {
		t.Fatalf("load persisted admin: %v", err)
	}
	if persisted.EmailVerifiedAt != nil {
		t.Fatalf("expected persisted email_verified_at to be NULL, got %v", persisted.EmailVerifiedAt)
	}
	if err := bcrypt.CompareHashAndPassword([]byte(persisted.PasswordHash), []byte("Password123!")); err != nil {
		t.Fatalf("expected valid bcrypt password hash: %v", err)
	}

	needs, err = auth.NeedsAdminSetup(ctx)
	if err != nil || needs {
		t.Fatalf("expected NeedsAdminSetup=false after init, got %v, %v", needs, err)
	}

	_, err = auth.RegisterFirstAdmin(ctx, ProductAdminRegisterInput{
		Username: "secondadmin",
		Password: "Password123!",
		Email:    "second@example.com",
	})
	if !errors.Is(err, ErrAdminAlreadyInitialized) {
		t.Fatalf("expected ErrAdminAlreadyInitialized on second call, got %v", err)
	}
}

func TestRegisterFirstAdminConcurrent(t *testing.T) {
	auth, _, gdb := newProductAuthTestEnv(t)
	ctx := context.Background()

	const n = 16
	var wg sync.WaitGroup
	errs := make([]error, n)
	users := make([]*dbmodels.ProductUser, n)
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			users[i], errs[i] = auth.RegisterFirstAdmin(ctx, ProductAdminRegisterInput{
				Username: fmt.Sprintf("admin%d", i),
				Password: "Password123!",
				Email:    fmt.Sprintf("admin%d@example.com", i),
			})
		}(i)
	}
	wg.Wait()

	var succeeded, alreadyInitialized int
	for i, err := range errs {
		switch {
		case err == nil:
			succeeded++
			if users[i] == nil || users[i].Role != dbmodels.RoleAdmin {
				t.Fatalf("goroutine %d succeeded without admin role: %+v", i, users[i])
			}
		case errors.Is(err, ErrAdminAlreadyInitialized):
			alreadyInitialized++
		default:
			t.Fatalf("goroutine %d unexpected error: %v", i, err)
		}
	}
	if succeeded != 1 || alreadyInitialized != n-1 {
		t.Fatalf("expected 1 success and %d ErrAdminAlreadyInitialized, got %d and %d", n-1, succeeded, alreadyInitialized)
	}

	var adminCount int64
	if err := gdb.Model(&dbmodels.ProductUser{}).Where("role = ?", dbmodels.RoleAdmin).Count(&adminCount).Error; err != nil {
		t.Fatalf("count admins: %v", err)
	}
	if adminCount != 1 {
		t.Fatalf("expected exactly 1 admin in DB, got %d", adminCount)
	}
	if needs, err := auth.NeedsAdminSetup(ctx); err != nil || needs {
		t.Fatalf("expected NeedsAdminSetup=false after concurrent claim, got %v, %v", needs, err)
	}
}

func TestRegisterFirstAdminRejectsDuplicateBeforeInit(t *testing.T) {
	auth, _, gdb := newProductAuthTestEnv(t)
	ctx := context.Background()

	preexisting := dbmodels.ProductUser{
		Username:     "takenname",
		Email:        "dup@example.com",
		PasswordHash: "unused",
		Role:         dbmodels.RoleUser,
		Status:       dbmodels.UserStatusActive,
	}
	if err := gdb.Create(&preexisting).Error; err != nil {
		t.Fatalf("seed preexisting user: %v", err)
	}

	if _, err := auth.RegisterFirstAdmin(ctx, ProductAdminRegisterInput{
		Username: "newadmin", Password: "Password123!", Email: "DUP@example.com",
	}); !errors.Is(err, ErrEmailTaken) {
		t.Fatalf("expected ErrEmailTaken, got %v", err)
	}
	if _, err := auth.RegisterFirstAdmin(ctx, ProductAdminRegisterInput{
		Username: "TAKENNAME", Password: "Password123!", Email: "fresh@example.com",
	}); !errors.Is(err, ErrUsernameTaken) {
		t.Fatalf("expected ErrUsernameTaken, got %v", err)
	}
	if _, err := auth.RegisterFirstAdmin(ctx, ProductAdminRegisterInput{
		Username: "ab", Password: "short", Email: "not-an-email",
	}); !errors.Is(err, ErrInvalidRegister) {
		t.Fatalf("expected ErrInvalidRegister, got %v", err)
	}

	if needs, err := auth.NeedsAdminSetup(ctx); err != nil || !needs {
		t.Fatalf("failed attempts must not initialize admin state, got needs=%v err=%v", needs, err)
	}

	admin, err := auth.RegisterFirstAdmin(ctx, ProductAdminRegisterInput{
		Username: "realadmin", Password: "Password123!", Email: "real@example.com",
	})
	if err != nil || admin.Role != dbmodels.RoleAdmin {
		t.Fatalf("expected valid RegisterFirstAdmin to succeed after rejected attempts, got %+v, %v", admin, err)
	}
}

func TestRegisterFirstAdminAfterInitReturnsAlreadyInitialized(t *testing.T) {
	auth, _, _ := newProductAuthTestEnv(t)
	ctx := context.Background()

	if _, err := auth.RegisterFirstAdmin(ctx, ProductAdminRegisterInput{
		Username: "firstadmin", Password: "Password123!", Email: "first@example.com",
	}); err != nil {
		t.Fatalf("init first admin: %v", err)
	}

	for _, tc := range []struct {
		name string
		in   ProductAdminRegisterInput
	}{
		{"same username and email", ProductAdminRegisterInput{Username: "firstadmin", Password: "Password123!", Email: "first@example.com"}},
		{"taken email only", ProductAdminRegisterInput{Username: "otheradmin", Password: "Password123!", Email: "FIRST@example.com"}},
		{"taken username only", ProductAdminRegisterInput{Username: "FIRSTADMIN", Password: "Password123!", Email: "other@example.com"}},
	} {
		if _, err := auth.RegisterFirstAdmin(ctx, tc.in); !errors.Is(err, ErrAdminAlreadyInitialized) {
			t.Fatalf("%s: expected ErrAdminAlreadyInitialized after init, got %v", tc.name, err)
		}
	}
}

func TestNeedsAdminSetupMissingSingleton(t *testing.T) {
	auth, _, gdb := newProductAuthTestEnv(t)
	ctx := context.Background()

	if err := gdb.Where("id = ?", 1).Delete(&dbmodels.SystemState{}).Error; err != nil {
		t.Fatalf("delete system_state: %v", err)
	}
	if _, err := auth.NeedsAdminSetup(ctx); !errors.Is(err, gorm.ErrRecordNotFound) {
		t.Fatalf("expected gorm.ErrRecordNotFound when singleton missing, got %v", err)
	}
	if _, err := auth.RegisterFirstAdmin(ctx, ProductAdminRegisterInput{
		Username: "admin1", Password: "Password123!", Email: "admin1@example.com",
	}); err == nil {
		t.Fatal("expected RegisterFirstAdmin to fail when singleton missing")
	}
	var count int64
	if err := gdb.Model(&dbmodels.ProductUser{}).Count(&count).Error; err != nil || count != 0 {
		t.Fatalf("expected no users created when singleton missing, count=%d err=%v", count, err)
	}
}

func TestRegisterMixedConcurrentFirstAdmin(t *testing.T) {
	auth, codes, gdb := newProductAuthTestEnv(t)
	ctx := context.Background()

	const n = 8
	var wg sync.WaitGroup
	normalErrs := make([]error, n)
	adminErrs := make([]error, n)
	for i := 0; i < n; i++ {
		wg.Add(2)
		go func(i int) {
			defer wg.Done()
			email := fmt.Sprintf("mixed-normal%d@example.com", i)
			code, err := codes.SendCode(ctx, email)
			if err != nil {
				normalErrs[i] = err
				return
			}
			_, normalErrs[i] = auth.Register(ctx, ProductRegisterInput{
				Username:  fmt.Sprintf("mixednormal%d", i),
				Password:  "Password123!",
				Email:     email,
				EmailCode: code,
			})
		}(i)
		go func(i int) {
			defer wg.Done()
			_, adminErrs[i] = auth.RegisterFirstAdmin(ctx, ProductAdminRegisterInput{
				Username: fmt.Sprintf("mixedadmin%d", i),
				Password: "Password123!",
				Email:    fmt.Sprintf("mixedadmin%d@example.com", i),
			})
		}(i)
	}
	wg.Wait()

	for i := 0; i < n; i++ {
		if normalErrs[i] != nil {
			t.Fatalf("normal register %d failed: %v", i, normalErrs[i])
		}
		if adminErrs[i] != nil && !errors.Is(adminErrs[i], ErrAdminAlreadyInitialized) {
			t.Fatalf("RegisterFirstAdmin %d unexpected error: %v", i, adminErrs[i])
		}
	}
	var adminCount int64
	if err := gdb.Model(&dbmodels.ProductUser{}).Where("role = ?", dbmodels.RoleAdmin).Count(&adminCount).Error; err != nil {
		t.Fatalf("count admins: %v", err)
	}
	if adminCount != 1 {
		t.Fatalf("expected exactly 1 admin across mixed race, got %d", adminCount)
	}
	if needs, err := auth.NeedsAdminSetup(ctx); err != nil || needs {
		t.Fatalf("expected NeedsAdminSetup=false after mixed race, got %v, %v", needs, err)
	}
}
