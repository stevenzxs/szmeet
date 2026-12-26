package models

import (
	"context"
	"strings"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"gorm.io/gorm"
)

type MeetingHistoryItem struct {
	RoomID       string
	Title        string
	HostUserID   uint64
	StartTime    time.Time
	EndTime      time.Time
	Status       string
	HasRecording bool
	HasSummary   bool
	HasMinutes   bool
}

// HistoryListOptions carries pagination and filter parameters for meeting
// history listings. Paged=false keeps the legacy behavior of returning the
// full filtered result set.
type HistoryListOptions struct {
	Keyword   string
	Recording string // "", "all" → no filter; "recorded" → published recording exists; "none" → no recording
	Page      int
	PageSize  int
	Paged     bool
}

type ProductHistoryModel struct {
	db     *gorm.DB
	logger *logrus.Entry
}

func NewProductHistoryModel(db *gorm.DB, logger *logrus.Logger) *ProductHistoryModel {
	return &ProductHistoryModel{db: db, logger: logger.WithField("model", "product_history")}
}

func (m *ProductHistoryModel) historyBaseQuery(opts HistoryListOptions) *gorm.DB {
	recTable := (&dbmodels.Recording{}).TableName()
	artTable := (&dbmodels.RoomArtifact{}).TableName()
	recordingExists := `EXISTS (SELECT 1 FROM ` + recTable + ` r WHERE r.room_id = sm.room_id AND r.published = 1 AND r.file_path <> '')`
	summaryExists := `EXISTS (SELECT 1 FROM ` + artTable + ` s WHERE s.room_id = sm.room_id AND s.type = 'MEETING_SUMMARY')`
	minutesExists := `EXISTS (SELECT 1 FROM ` + (&dbmodels.MeetingMinutes{}).TableName() + ` mm WHERE ` + minutesHistoryJoin + `)`
	// Compute EndTime in Go from start_time + duration_minutes for DB portability.
	q := m.db.Table((&dbmodels.ScheduledMeeting{}).TableName()+" AS sm").
		Select(`sm.room_id, sm.title, sm.host_user_id, sm.start_time, sm.duration_minutes, sm.status,
			`+recordingExists+` AS has_recording,
			`+summaryExists+` AS has_summary,
			`+minutesExists+` AS has_minutes`).
		Where("sm.status IN ?", []string{dbmodels.MeetingStatusEnded, dbmodels.MeetingStatusCancelled, dbmodels.MeetingStatusActive})

	if kw := strings.TrimSpace(opts.Keyword); kw != "" {
		like := "%" + kw + "%"
		q = q.Where("(sm.title LIKE ? OR sm.room_id LIKE ?)", like, like)
	}
	switch strings.ToLower(strings.TrimSpace(opts.Recording)) {
	case "recorded":
		q = q.Where(recordingExists)
	case "none":
		q = q.Where("NOT " + recordingExists)
	}
	return q
}

const minutesHistoryJoin = `mm.room_sid = sm.room_sid AND mm.room_id = sm.room_id AND mm.finished = TRUE AND mm.content <> ''`

type meetingMinutesDownload struct {
	RoomID  string
	Title   string
	Content *string
}

// MeetingMinutesDownload reads authorization and content from the same row
// snapshot. Matching a room ID alone is never enough to expose the archive.
func (m *ProductHistoryModel) MeetingMinutesDownload(ctx context.Context, roomID string, user *dbmodels.ProductUser) (meetingMinutesDownload, error) {
	var result meetingMinutesDownload
	q := m.db.WithContext(ctx).Table((&dbmodels.ScheduledMeeting{}).TableName()+" AS sm").
		Select("sm.room_id, sm.title, mm.content").
		Joins("LEFT JOIN "+(&dbmodels.MeetingMinutes{}).TableName()+" mm ON "+minutesHistoryJoin).
		Where("sm.room_id = ?", roomID)
	if user.Role != dbmodels.RoleAdmin {
		q = q.Where("sm.host_user_id = ?", user.ID)
	}
	err := q.Take(&result).Error
	return result, err
}

// ListHistoryPage returns the requested slice, the filtered total, and the
// effective page after out-of-range clamping.
func (m *ProductHistoryModel) ListHistoryPage(ctx context.Context, user *dbmodels.ProductUser, includeAll bool, opts HistoryListOptions) ([]MeetingHistoryItem, int64, int, error) {
	q := m.historyBaseQuery(opts)
	if !includeAll {
		q = q.Where("sm.host_user_id = ?", user.ID)
	}

	var total int64
	if err := q.Count(&total).Error; err != nil {
		return nil, 0, 0, err
	}

	page := opts.Page
	if page < 1 {
		page = 1
	}
	pageSize := opts.PageSize
	if pageSize < 1 || pageSize > 100 {
		pageSize = 10
	}
	if opts.Paged && total > 0 {
		maxPage := int((total + int64(pageSize) - 1) / int64(pageSize))
		if page > maxPage {
			page = maxPage
		}
	}

	q = q.Order("sm.start_time DESC, sm.id DESC")
	if opts.Paged {
		q = q.Limit(pageSize).Offset((page - 1) * pageSize)
	}

	var rows []struct {
		RoomID          string
		Title           string
		HostUserID      uint64
		StartTime       time.Time
		DurationMinutes int
		Status          string
		HasRecording    bool
		HasSummary      bool
		HasMinutes      bool
	}
	if err := q.Scan(&rows).Error; err != nil {
		return nil, 0, 0, err
	}
	out := make([]MeetingHistoryItem, 0, len(rows))
	for _, r := range rows {
		out = append(out, MeetingHistoryItem{
			RoomID:       r.RoomID,
			Title:        r.Title,
			HostUserID:   r.HostUserID,
			StartTime:    r.StartTime.UTC(),
			EndTime:      r.StartTime.UTC().Add(time.Duration(r.DurationMinutes) * time.Minute),
			Status:       r.Status,
			HasRecording: r.HasRecording,
			HasSummary:   r.HasSummary,
			HasMinutes:   r.HasMinutes,
		})
	}
	return out, total, page, nil
}

func (m *ProductHistoryModel) ListHistory(ctx context.Context, user *dbmodels.ProductUser, includeAll bool) ([]MeetingHistoryItem, error) {
	out, _, _, err := m.ListHistoryPage(ctx, user, includeAll, HistoryListOptions{})
	return out, err
}
