package models

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/go-jose/go-jose/v4"
	"github.com/go-jose/go-jose/v4/jwt"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

const (
	bcryptCost           = 12
	productSessionIss    = "szmeet-product"
	systemStateSingleton = uint64(1)
)

var (
	ErrInvalidCredentials      = errors.New("invalid username or password")
	ErrUsernameTaken           = errors.New("username already exists")
	ErrEmailTaken              = errors.New("email already registered")
	ErrUserDisabled            = errors.New("user account is disabled")
	ErrInvalidSession          = errors.New("invalid or expired session")
	ErrInvalidRegister         = errors.New("invalid registration parameters")
	ErrAdminAlreadyInitialized = errors.New("administrator already initialized")

	usernamePattern = regexp.MustCompile(`^[a-zA-Z0-9_-]{3,32}$`)
	emailPattern    = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)
)

type ProductRegisterInput struct {
	Username  string
	Password  string
	Email     string
	EmailCode string
}

type ProductAdminRegisterInput struct {
	Username string
	Password string
	Email    string
}

type productSessionClaims struct {
	Username string `json:"username"`
	Role     string `json:"role"`
}

type ProductAuthModel struct {
	db     *gorm.DB
	codes  *ProductEmailCodeModel
	app    *config.AppConfig
	logger *logrus.Entry
}

func NewProductAuthModel(db *gorm.DB, codes *ProductEmailCodeModel, app *config.AppConfig, logger *logrus.Logger) *ProductAuthModel {
	return &ProductAuthModel{
		db:     db,
		codes:  codes,
		app:    app,
		logger: logger.WithField("model", "product_auth"),
	}
}

func (m *ProductAuthModel) Register(ctx context.Context, in ProductRegisterInput) (*dbmodels.ProductUser, error) {
	username := strings.ToLower(strings.TrimSpace(in.Username))
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if !usernamePattern.MatchString(username) || !emailPattern.MatchString(email) || len(in.Password) < 8 || len(in.Password) > 72 {
		return nil, ErrInvalidRegister
	}

	var existing int64
	if err := m.db.WithContext(ctx).Model(&dbmodels.ProductUser{}).Where("username = ?", username).Count(&existing).Error; err != nil {
		return nil, err
	}
	if existing > 0 {
		return nil, ErrUsernameTaken
	}
	if err := m.db.WithContext(ctx).Model(&dbmodels.ProductUser{}).Where("email = ?", email).Count(&existing).Error; err != nil {
		return nil, err
	}
	if existing > 0 {
		return nil, ErrEmailTaken
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcryptCost)
	if err != nil {
		return nil, err
	}
	now := time.Now()

	// Validate code and persist any failed-attempt increment before opening the
	// registration transaction so rollbacks cannot reset the lockout counter.
	checkedCode, err := m.codes.CheckCode(ctx, email, in.EmailCode)
	if err != nil {
		return nil, err
	}

	var user dbmodels.ProductUser
	err = m.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// system_state id=1 is seeded during AutoMigrate; avoid INSERT IGNORE in
		// the hot path to prevent InnoDB shared->exclusive lock-upgrade deadlocks.
		role := dbmodels.RoleUser
		res := tx.Model(&dbmodels.SystemState{}).
			Where("id = ? AND admin_initialized = ?", systemStateSingleton, false).
			Update("admin_initialized", true)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 1 {
			role = dbmodels.RoleAdmin
		}

		if err := m.codes.ConsumeCode(ctx, tx, checkedCode.ID); err != nil {
			return err
		}
		user = dbmodels.ProductUser{
			Username:        username,
			Email:           email,
			PasswordHash:    string(hash),
			Role:            role,
			Status:          dbmodels.UserStatusActive,
			EmailVerifiedAt: &now,
		}
		if err := tx.Create(&user).Error; err != nil {
			if strings.Contains(strings.ToLower(err.Error()), "unique") || strings.Contains(strings.ToLower(err.Error()), "duplicate") {
				return ErrUsernameTaken
			}
			return err
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &user, nil
}

func (m *ProductAuthModel) NeedsAdminSetup(ctx context.Context) (bool, error) {
	var state dbmodels.SystemState
	if err := m.db.WithContext(ctx).First(&state, systemStateSingleton).Error; err != nil {
		return false, err
	}
	return !state.AdminInitialized, nil
}

// RegisterFirstAdmin atomically claims the uninitialized system state and
// creates the first administrator without requiring an email verification code.
func (m *ProductAuthModel) RegisterFirstAdmin(ctx context.Context, in ProductAdminRegisterInput) (*dbmodels.ProductUser, error) {
	username := strings.ToLower(strings.TrimSpace(in.Username))
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if !usernamePattern.MatchString(username) || !emailPattern.MatchString(email) || len(in.Password) < 8 || len(in.Password) > 72 {
		return nil, ErrInvalidRegister
	}

	// Fast-path: once initialized, always return ErrAdminAlreadyInitialized
	// before uniqueness checks or bcrypt to avoid account enumeration and to
	// let clients reliably fall back to normal registration on 403.
	needs, err := m.NeedsAdminSetup(ctx)
	if err != nil {
		return nil, err
	}
	if !needs {
		return nil, ErrAdminAlreadyInitialized
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcryptCost)
	if err != nil {
		return nil, err
	}

	var user dbmodels.ProductUser
	err = m.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		res := tx.Model(&dbmodels.SystemState{}).
			Where("id = ? AND admin_initialized = ?", systemStateSingleton, false).
			Update("admin_initialized", true)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != 1 {
			return ErrAdminAlreadyInitialized
		}

		// Check uniqueness inside the transaction after claiming the state so
		// any conflict rolls back admin_initialized to false.
		var existing int64
		if err := tx.Model(&dbmodels.ProductUser{}).Where("username = ?", username).Count(&existing).Error; err != nil {
			return err
		}
		if existing > 0 {
			return ErrUsernameTaken
		}
		if err := tx.Model(&dbmodels.ProductUser{}).Where("email = ?", email).Count(&existing).Error; err != nil {
			return err
		}
		if existing > 0 {
			return ErrEmailTaken
		}

		user = dbmodels.ProductUser{
			Username:        username,
			Email:           email,
			PasswordHash:    string(hash),
			Role:            dbmodels.RoleAdmin,
			Status:          dbmodels.UserStatusActive,
			EmailVerifiedAt: nil,
		}
		if err := tx.Create(&user).Error; err != nil {
			if strings.Contains(strings.ToLower(err.Error()), "unique") || strings.Contains(strings.ToLower(err.Error()), "duplicate") {
				return ErrUsernameTaken
			}
			return err
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &user, nil
}

var dummyPasswordHash = func() []byte {
	h, err := bcrypt.GenerateFromPassword([]byte("plugnmeet-dummy-timing-equalizer"), bcryptCost)
	if err != nil {
		panic(err)
	}
	return h
}()

func (m *ProductAuthModel) Login(ctx context.Context, username, password string) (*dbmodels.ProductUser, error) {
	username = strings.ToLower(strings.TrimSpace(username))
	var user dbmodels.ProductUser
	err := m.db.WithContext(ctx).Where("username = ?", username).First(&user).Error
	if err != nil {
		// Perform a real cost-12 bcrypt comparison to reduce user-enumeration timing signal.
		_ = bcrypt.CompareHashAndPassword(dummyPasswordHash, []byte(password))
		return nil, ErrInvalidCredentials
	}
	if bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(password)) != nil {
		return nil, ErrInvalidCredentials
	}
	if user.Status != dbmodels.UserStatusActive {
		return nil, ErrInvalidCredentials
	}
	return &user, nil
}

func (m *ProductAuthModel) IssueSession(user *dbmodels.ProductUser) (string, error) {
	if user == nil || user.Status != dbmodels.UserStatusActive {
		return "", ErrInvalidSession
	}
	ttl := m.app.ProductAuth.JWTTTL
	if ttl <= 0 {
		ttl = 12 * time.Hour
	}
	key := sha256.Sum256([]byte(m.app.ProductAuth.JWTSecret))
	signer, err := jose.NewSigner(jose.SigningKey{Algorithm: jose.HS256, Key: key[:]}, (&jose.SignerOptions{}).WithType("JWT"))
	if err != nil {
		return "", err
	}
	now := time.Now().UTC()
	cl := &jwt.Claims{
		Issuer:    productSessionIss,
		Subject:   strconv.FormatUint(user.ID, 10),
		IssuedAt:  jwt.NewNumericDate(now),
		NotBefore: jwt.NewNumericDate(now),
		Expiry:    jwt.NewNumericDate(now.Add(ttl)),
	}
	return jwt.Signed(signer).Claims(cl).Claims(&productSessionClaims{Username: user.Username, Role: user.Role}).Serialize()
}

func (m *ProductAuthModel) VerifySession(ctx context.Context, token string) (*dbmodels.ProductUser, error) {
	tok, err := jwt.ParseSigned(token, []jose.SignatureAlgorithm{jose.HS256})
	if err != nil {
		return nil, ErrInvalidSession
	}
	var std jwt.Claims
	var custom productSessionClaims
	key := sha256.Sum256([]byte(m.app.ProductAuth.JWTSecret))
	if err := tok.Claims(key[:], &std, &custom); err != nil {
		return nil, ErrInvalidSession
	}
	if err := std.Validate(jwt.Expected{Issuer: productSessionIss, Time: time.Now().UTC()}); err != nil {
		return nil, ErrInvalidSession
	}
	id, err := strconv.ParseUint(std.Subject, 10, 64)
	if err != nil || id == 0 {
		return nil, ErrInvalidSession
	}
	var user dbmodels.ProductUser
	if err := m.db.WithContext(ctx).First(&user, id).Error; err != nil {
		return nil, ErrInvalidSession
	}
	if user.Status != dbmodels.UserStatusActive {
		return nil, ErrUserDisabled
	}
	return &user, nil
}

func GenerateRandomPassword(length int) (string, error) {
	if length < 8 {
		length = 16
	}
	const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ"
	const lower = "abcdefghijkmnopqrstuvwxyz"
	const digits = "23456789"
	const symbols = "!@#$%^&*"
	const all = upper + lower + digits + symbols
	pick := func(charset string) (byte, error) {
		var b [1]byte
		if _, err := rand.Read(b[:]); err != nil {
			return 0, err
		}
		return charset[int(b[0])%len(charset)], nil
	}
	out := make([]byte, length)
	for i, set := range []string{upper, lower, digits, symbols} {
		c, err := pick(set)
		if err != nil {
			return "", fmt.Errorf("generate password: %w", err)
		}
		out[i] = c
	}
	for i := 4; i < length; i++ {
		c, err := pick(all)
		if err != nil {
			return "", fmt.Errorf("generate password: %w", err)
		}
		out[i] = c
	}
	return string(out), nil
}
