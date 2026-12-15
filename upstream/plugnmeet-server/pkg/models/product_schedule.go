package models

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"gorm.io/gorm"
)

var (
	ErrInvalidSchedule         = errors.New("invalid schedule parameters")
	ErrMeetingForbidden        = errors.New("not allowed to manage this meeting")
	ErrMeetingNotFound         = errors.New("meeting not found")
	ErrMeetingNotCancellable   = errors.New("meeting cannot be cancelled")
	ErrMeetingCancelled        = errors.New("meeting has been cancelled")
	ErrMeetingEnded            = errors.New("meeting has ended")
	ErrMeetingPasswordRequired = errors.New("meeting password required or incorrect")
	ErrInvalidHostKey          = errors.New("invalid host key")
)

type ScheduleInput struct {
	Title           string
	Nickname        string
	StartTime       time.Time
	DurationMinutes int
	Password        string
}

type ProductScheduleModel struct {
	db     *gorm.DB
	logger *logrus.Entry
}

func NewProductScheduleModel(db *gorm.DB, logger *logrus.Logger) *ProductScheduleModel {
	return &ProductScheduleModel{db: db, logger: logger.WithField("model", "product_schedule")}
}

func GenerateNineDigitRoomID() string {
	u := uuid.New()
	n := uint64(0)
	for _, v := range u[:5] {
		n = (n << 8) | uint64(v)
	}
	return fmt.Sprintf("%09d", n%1000000000)
}

func GenerateHostKey() (string, error) {
	const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	var raw [16]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	out := make([]byte, 0, 19)
	for i, b := range raw {
		if i > 0 && i%4 == 0 {
			out = append(out, '-')
		}
		out = append(out, alphabet[int(b)%len(alphabet)])
	}
	return string(out), nil
}

func HashSecret(secret string) string {
	sum := sha256.Sum256([]byte(secret))
	return hex.EncodeToString(sum[:])
}

func matchHash(hash, secret string) bool {
	if hash == "" || secret == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(hash), []byte(HashSecret(secret))) == 1
}

func (m *ProductScheduleModel) Schedule(ctx context.Context, host *dbmodels.ProductUser, in ScheduleInput) (*dbmodels.ScheduledMeeting, string, error) {
	title := truncateRunes(strings.TrimSpace(in.Title), 200)
	if title == "" || in.DurationMinutes <= 0 || in.DurationMinutes > 1440 {
		return nil, "", ErrInvalidSchedule
	}
	startUTC := in.StartTime.UTC()
	if startUTC.Before(time.Now().UTC().Add(-30 * time.Second)) {
		return nil, "", ErrInvalidSchedule
	}
	nickname := truncateRunes(strings.TrimSpace(in.Nickname), 64)
	if nickname == "" {
		nickname = host.Username
	}
	hostKey, err := GenerateHostKey()
	if err != nil {
		return nil, "", err
	}
	pwdHash := ""
	if in.Password != "" {
		if len(in.Password) > 64 {
			return nil, "", ErrInvalidSchedule
		}
		pwdHash = HashSecret(in.Password)
	}

	for attempt := 0; attempt < 5; attempt++ {
		mtg := &dbmodels.ScheduledMeeting{
			RoomID:          GenerateNineDigitRoomID(),
			Title:           title,
			HostUserID:      host.ID,
			HostUsername:    host.Username,
			Nickname:        nickname,
			StartTime:       startUTC,
			DurationMinutes: in.DurationMinutes,
			PasswordHash:    pwdHash,
			HostKeyHash:     HashSecret(hostKey),
			Status:          dbmodels.MeetingStatusScheduled,
		}
		err := m.db.WithContext(ctx).Create(mtg).Error
		if err == nil {
			m.logger.WithFields(logrus.Fields{
				"audit_action": "schedule_meeting",
				"actor_id":     host.ID,
				"room_id":      mtg.RoomID,
				"meeting_id":   mtg.ID,
			}).Info("meeting audit")
			return mtg, hostKey, nil
		}
		if !strings.Contains(strings.ToLower(err.Error()), "unique") && !strings.Contains(strings.ToLower(err.Error()), "duplicate") {
			return nil, "", err
		}
	}
	return nil, "", fmt.Errorf("could not allocate unique meeting number")
}

func (m *ProductScheduleModel) ListScheduled(ctx context.Context, user *dbmodels.ProductUser, includeAll bool) ([]dbmodels.ScheduledMeeting, error) {
	q := m.db.WithContext(ctx).Model(&dbmodels.ScheduledMeeting{}).
		Where("status IN ?", []string{dbmodels.MeetingStatusScheduled, dbmodels.MeetingStatusActive})
	if !includeAll {
		q = q.Where("host_user_id = ?", user.ID)
	}
	var out []dbmodels.ScheduledMeeting
	err := q.Order("start_time ASC").Find(&out).Error
	return out, err
}

func (m *ProductScheduleModel) GetByID(ctx context.Context, id uint64) (*dbmodels.ScheduledMeeting, error) {
	var mtg dbmodels.ScheduledMeeting
	if err := m.db.WithContext(ctx).First(&mtg, id).Error; err != nil {
		return nil, ErrMeetingNotFound
	}
	return &mtg, nil
}

func (m *ProductScheduleModel) GetByRoomID(ctx context.Context, roomID string) (*dbmodels.ScheduledMeeting, error) {
	var mtg dbmodels.ScheduledMeeting
	if err := m.db.WithContext(ctx).Where("room_id = ?", roomID).First(&mtg).Error; err != nil {
		return nil, ErrMeetingNotFound
	}
	return &mtg, nil
}

func (m *ProductScheduleModel) MarkStatus(ctx context.Context, roomID, status string) error {
	return m.db.WithContext(ctx).Model(&dbmodels.ScheduledMeeting{}).
		Where("room_id = ? AND status <> ?", roomID, dbmodels.MeetingStatusCancelled).
		Update("status", status).Error
}

// MarkEnded transitions only an active scheduled meeting after its room lifecycle ends.
func (m *ProductScheduleModel) MarkEnded(ctx context.Context, roomID string) error {
	return m.db.WithContext(ctx).Model(&dbmodels.ScheduledMeeting{}).
		Where("room_id = ? AND status = ?", roomID, dbmodels.MeetingStatusActive).
		Update("status", dbmodels.MeetingStatusEnded).Error
}

func (m *ProductScheduleModel) VerifyPassword(mtg *dbmodels.ScheduledMeeting, password string) bool {
	if mtg.PasswordHash == "" {
		return true
	}
	return matchHash(mtg.PasswordHash, password)
}

func (m *ProductScheduleModel) VerifyHostKey(mtg *dbmodels.ScheduledMeeting, hostKey string) bool {
	return matchHash(mtg.HostKeyHash, hostKey)
}

func (m *ProductScheduleModel) Cancel(ctx context.Context, actor *dbmodels.ProductUser, id uint64) error {
	var mtg dbmodels.ScheduledMeeting
	if err := m.db.WithContext(ctx).First(&mtg, id).Error; err != nil {
		return ErrMeetingNotFound
	}
	if actor.Role != dbmodels.RoleAdmin && mtg.HostUserID != actor.ID {
		return ErrMeetingForbidden
	}
	if mtg.Status == dbmodels.MeetingStatusCancelled || mtg.Status == dbmodels.MeetingStatusEnded {
		return ErrMeetingNotCancellable
	}
	res := m.db.WithContext(ctx).Model(&dbmodels.ScheduledMeeting{}).
		Where("id = ? AND status IN ?", id, []string{dbmodels.MeetingStatusScheduled, dbmodels.MeetingStatusActive}).
		Update("status", dbmodels.MeetingStatusCancelled)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected != 1 {
		return ErrMeetingNotCancellable
	}
	m.logger.WithFields(logrus.Fields{
		"audit_action": "cancel_meeting",
		"actor_id":     actor.ID,
		"room_id":      mtg.RoomID,
		"meeting_id":   mtg.ID,
	}).Info("meeting audit")
	return nil
}

func truncateRunes(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max])
}
