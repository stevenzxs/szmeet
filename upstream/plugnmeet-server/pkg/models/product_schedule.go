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

// ScheduledListOptions carries pagination and filter parameters for scheduled
// meeting listings. Paged=false keeps the legacy behavior of returning the
// full filtered result set.
type ScheduledListOptions struct {
	Keyword  string
	Status   string // "", "all", "upcoming" → active set; "ended" → historical set
	Page     int
	PageSize int
	Paged    bool
}

func normalizeScheduledPage(opts ScheduledListOptions) (page, pageSize int) {
	page = opts.Page
	if page < 1 {
		page = 1
	}
	pageSize = opts.PageSize
	if pageSize < 1 || pageSize > 100 {
		pageSize = 10
	}
	return page, pageSize
}

// ListScheduledPage returns the requested slice, the filtered total, and the
// effective page after out-of-range clamping.
func (m *ProductScheduleModel) ListScheduledPage(ctx context.Context, user *dbmodels.ProductUser, includeAll bool, opts ScheduledListOptions) ([]dbmodels.ScheduledMeeting, int64, int, error) {
	q := m.db.WithContext(ctx).Model(&dbmodels.ScheduledMeeting{}).
		Where("status IN ?", scheduledStatusSet(opts.Status)).
		Where("(kind = ? OR kind IS NULL)", dbmodels.MeetingKindScheduled)
	if !includeAll {
		q = q.Where("host_user_id = ?", user.ID)
	}
	if kw := strings.TrimSpace(opts.Keyword); kw != "" {
		like := "%" + kw + "%"
		q = q.Where("(title LIKE ? OR room_id LIKE ?)", like, like)
	}

	var total int64
	if err := q.Count(&total).Error; err != nil {
		return nil, 0, 0, err
	}

	page, pageSize := normalizeScheduledPage(opts)
	if opts.Paged && total > 0 {
		maxPage := int((total + int64(pageSize) - 1) / int64(pageSize))
		if page > maxPage {
			page = maxPage
		}
	}

	q = q.Order("start_time ASC, id ASC")
	if opts.Paged {
		q = q.Limit(pageSize).Offset((page - 1) * pageSize)
	}

	var out []dbmodels.ScheduledMeeting
	if err := q.Find(&out).Error; err != nil {
		return nil, 0, 0, err
	}
	return out, total, page, nil
}

// scheduledStatusSet maps the public status filter to the SQL status set.
func scheduledStatusSet(status string) []string {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "ended":
		return []string{dbmodels.MeetingStatusEnded, dbmodels.MeetingStatusCancelled}
	default:
		// "", "all", "upcoming" and unknown values keep the legacy default set.
		return []string{dbmodels.MeetingStatusScheduled, dbmodels.MeetingStatusActive}
	}
}

func (m *ProductScheduleModel) ListScheduled(ctx context.Context, user *dbmodels.ProductUser, includeAll bool) ([]dbmodels.ScheduledMeeting, error) {
	out, _, _, err := m.ListScheduledPage(ctx, user, includeAll, ScheduledListOptions{})
	return out, err
}

// RecordQuickMeeting persists a quick meeting row so it appears in meeting
// history. Failure is logged by the caller path and must not break the join
// token flow, so callers may ignore the returned error.
func (m *ProductScheduleModel) RecordQuickMeeting(ctx context.Context, host *dbmodels.ProductUser, roomID, title, nickname string, roomSID ...string) error {
	mtg := &dbmodels.ScheduledMeeting{
		RoomID:          roomID,
		Title:           title,
		HostUserID:      host.ID,
		HostUsername:    host.Username,
		Nickname:        nickname,
		StartTime:       time.Now().UTC(),
		DurationMinutes: 60,
		PasswordHash:    "",
		Status:          dbmodels.MeetingStatusActive,
		Kind:            dbmodels.MeetingKindQuick,
	}
	if len(roomSID) > 0 {
		mtg.RoomSID = roomSID[0]
	}
	if err := m.db.WithContext(ctx).Create(mtg).Error; err != nil {
		m.logger.WithError(err).WithFields(logrus.Fields{
			"audit_action": "quick_meeting_record_failed",
			"actor_id":     host.ID,
			"room_id":      roomID,
		}).Error("failed to record quick meeting")
		return err
	}
	m.logger.WithFields(logrus.Fields{
		"audit_action": "quick_meeting",
		"actor_id":     host.ID,
		"room_id":      roomID,
		"meeting_id":   mtg.ID,
	}).Info("meeting audit")
	return nil
}

// BindStartedRoom associates history with the exact room created by the
// product start path, never with a room matched by its reusable room ID alone.
func (m *ProductScheduleModel) BindStartedRoom(ctx context.Context, id uint64, sid string) error {
	if sid == "" {
		return fmt.Errorf("missing started room SID")
	}
	q := m.db.WithContext(ctx).Model(&dbmodels.ScheduledMeeting{}).
		Where("id = ? AND status IN ? AND (room_sid = '' OR room_sid = ?)", id, []string{dbmodels.MeetingStatusScheduled, dbmodels.MeetingStatusActive}, sid)
	result := q.Session(&gorm.Session{}).Updates(map[string]any{"status": dbmodels.MeetingStatusActive, "room_sid": sid})
	if result.Error != nil || result.RowsAffected > 0 {
		return result.Error
	}
	// MySQL can report zero changed rows for an idempotent update.
	var bound dbmodels.ScheduledMeeting
	return q.Where("status = ? AND room_sid = ?", dbmodels.MeetingStatusActive, sid).Take(&bound).Error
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

// ScheduledMeetingWindowExpired reports whether now has reached the hard end
// of a scheduled product meeting. Quick meetings are history rows with a
// synthetic duration and are not constrained by a scheduled time window.
func ScheduledMeetingWindowExpired(mtg *dbmodels.ScheduledMeeting, now time.Time) bool {
	if mtg == nil || mtg.Kind == dbmodels.MeetingKindQuick {
		return false
	}
	return scheduledMeetingExpired(*mtg, now)
}

// ShouldPreserveScheduledMeetingForReentry reports whether a LiveKit room
// close for this row is an early close that must not end the scheduled meeting.
// Only live scheduled rows before their hard end are preserved for re-entry;
// quick meetings, cancelled/ended rows, and rows at/after their end use the
// normal room-end cleanup.
func ShouldPreserveScheduledMeetingForReentry(mtg *dbmodels.ScheduledMeeting, now time.Time) bool {
	if mtg == nil || mtg.Kind == dbmodels.MeetingKindQuick {
		return false
	}
	if mtg.Status != dbmodels.MeetingStatusScheduled && mtg.Status != dbmodels.MeetingStatusActive {
		return false
	}
	return !scheduledMeetingExpired(*mtg, now)
}

func (m *ProductScheduleModel) MarkStatus(ctx context.Context, roomID, status string) error {
	return m.db.WithContext(ctx).Model(&dbmodels.ScheduledMeeting{}).
		Where("room_id = ? AND status <> ?", roomID, dbmodels.MeetingStatusCancelled).
		Update("status", status).Error
}

// MarkEnded transitions only an active scheduled meeting after its room lifecycle ends.
func (m *ProductScheduleModel) MarkEnded(ctx context.Context, roomID string) error {
	return m.markRoomInstanceEnded(ctx, roomID, "")
}

func (m *ProductScheduleModel) markRoomInstanceEnded(ctx context.Context, roomID, sid string) error {
	q := m.db.WithContext(ctx).Model(&dbmodels.ScheduledMeeting{}).
		Where("room_id = ? AND status = ?", roomID, dbmodels.MeetingStatusActive)
	if sid != "" {
		q = q.Where("room_sid IN ?", []string{"", sid})
	}
	return q.Update("status", dbmodels.MeetingStatusEnded).Error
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
