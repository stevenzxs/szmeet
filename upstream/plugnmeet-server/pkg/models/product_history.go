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
	RoomID        string
	Title         string
	HostUserID    uint64
	StartTime     time.Time
	EndTime       time.Time
	Status        string
	HasRecording  bool
	HasSummary    bool
	HasMinutes    bool
	MinutesStatus string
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
	mmTable := (&dbmodels.MeetingMinutes{}).TableName()
	recordingExists := `EXISTS (SELECT 1 FROM ` + recTable + ` r WHERE r.room_id = sm.room_id AND r.published = 1 AND r.file_path <> '')`
	summaryExists := `EXISTS (SELECT 1 FROM ` + artTable + ` s WHERE s.room_id = sm.room_id AND s.type = 'MEETING_SUMMARY')`
	// Compute EndTime in Go from start_time + duration_minutes for DB portability.
	q := m.db.Table((&dbmodels.ScheduledMeeting{}).TableName()+" AS sm").
		Select(`sm.room_id, sm.room_sid, sm.title, sm.host_user_id, sm.start_time, sm.duration_minutes, sm.status,
			`+recordingExists+` AS has_recording,
			`+summaryExists+` AS has_summary,
			CASE WHEN mm.room_sid IS NULL THEN 0 ELSE 1 END AS mm_present,
			COALESCE(mm.finished, 0) AS mm_finished,
			COALESCE(mm.minutes_status, '') AS mm_minutes_status,
			COALESCE(mm.minutes_content, '') AS mm_minutes_content,
			COALESCE(mm.minutes_error, '') AS mm_minutes_error,
			COALESCE(mm.content, '') AS mm_content`).
		Joins("LEFT JOIN "+mmTable+" mm ON "+minutesHistoryJoin).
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

const minutesHistoryJoin = `mm.room_sid = sm.room_sid AND mm.room_id = sm.room_id AND mm.finished = TRUE`

// MeetingMinutesDownload reads authorization and content from the same row
// snapshot. Matching a room ID alone is never enough to expose the archive.
func (m *ProductHistoryModel) MeetingMinutesDownload(ctx context.Context, roomID string, user *dbmodels.ProductUser) (HistoryMeetingMinutesRecord, error) {
	var result HistoryMeetingMinutesRecord
	var row struct {
		RoomID          string `gorm:"column:room_id"`
		Title           string `gorm:"column:title"`
		RoomSID         string `gorm:"column:room_sid"`
		RoomTableID     uint64 `gorm:"column:room_table_id"`
		Finished        int    `gorm:"column:finished"`
		OriginalContent string `gorm:"column:original_content"`
		MinutesContent  string `gorm:"column:minutes_content"`
		MinutesStatus   string `gorm:"column:minutes_status"`
		MinutesError    string `gorm:"column:minutes_error"`
		MinutesFormat   int    `gorm:"column:minutes_format"`
		MMPresent       int    `gorm:"column:mm_present"`
	}
	q := m.db.WithContext(ctx).Table((&dbmodels.ScheduledMeeting{}).TableName()+" AS sm").
		Select(`sm.room_id, sm.title, COALESCE(mm.room_sid, sm.room_sid) AS room_sid, sm.host_user_id,
			COALESCE(mm.room_table_id, 0) AS room_table_id, COALESCE(mm.finished, 0) AS finished,
			COALESCE(mm.content, '') AS original_content, COALESCE(mm.minutes_content, '') AS minutes_content,
			COALESCE(mm.minutes_status, '') AS minutes_status, COALESCE(mm.minutes_error, '') AS minutes_error,
			COALESCE(mm.minutes_format, 0) AS minutes_format,
			CASE WHEN mm.room_sid IS NULL THEN 0 ELSE 1 END AS mm_present`).
		Joins("LEFT JOIN "+(&dbmodels.MeetingMinutes{}).TableName()+" mm ON "+minutesHistoryJoin).
		Where("sm.room_id = ?", roomID)
	if user.Role != dbmodels.RoleAdmin {
		q = q.Where("sm.host_user_id = ?", user.ID)
	}
	err := q.Take(&row).Error
	if err != nil {
		return result, err
	}
	if row.MMPresent == 0 {
		return result, gorm.ErrRecordNotFound
	}
	result = HistoryMeetingMinutesRecord{
		RoomID: row.RoomID, RoomSID: row.RoomSID, RoomTableID: row.RoomTableID,
		Title: row.Title, OriginalContent: row.OriginalContent, MinutesContent: row.MinutesContent,
		MinutesStatus: row.MinutesStatus, MinutesError: row.MinutesError,
		MinutesFormat: row.MinutesFormat, Finished: row.Finished != 0,
	}
	return result, nil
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
		RoomID           string    `gorm:"column:room_id"`
		RoomSID          string    `gorm:"column:room_sid"`
		Title            string    `gorm:"column:title"`
		HostUserID       uint64    `gorm:"column:host_user_id"`
		StartTime        time.Time `gorm:"column:start_time"`
		DurationMinutes  int       `gorm:"column:duration_minutes"`
		Status           string    `gorm:"column:status"`
		HasRecording     bool      `gorm:"column:has_recording"`
		HasSummary       bool      `gorm:"column:has_summary"`
		MMPresent        int       `gorm:"column:mm_present"`
		MMFinished       int       `gorm:"column:mm_finished"`
		MMMinutesStatus  string    `gorm:"column:mm_minutes_status"`
		MMMinutesContent string    `gorm:"column:mm_minutes_content"`
		MMMinutesError   string    `gorm:"column:mm_minutes_error"`
		MMContent        string    `gorm:"column:mm_content"`
	}
	if err := q.Scan(&rows).Error; err != nil {
		return nil, 0, 0, err
	}
	out := make([]MeetingHistoryItem, 0, len(rows))
	var candidateSIDs []string
	for _, r := range rows {
		if r.MMPresent == 0 || r.MMFinished == 0 || strings.TrimSpace(r.MMMinutesContent) != "" || r.MMMinutesStatus == dbmodels.MinutesStatusGenerating || r.MMMinutesStatus == dbmodels.MinutesStatusUnavailable {
			continue
		}
		if r.RoomSID != "" && !legacyContentHasTranscript(r.MMContent) {
			candidateSIDs = append(candidateSIDs, r.RoomSID)
		}
	}
	hasFinalByRoom := make(map[string]bool)
	if len(candidateSIDs) > 0 {
		var finalSIDs []string
		if err := m.db.WithContext(ctx).
			Table((&dbmodels.MeetingMinutesEntry{}).TableName()).
			Where("room_sid IN ? AND window_end IS NULL AND TRIM(body) <> ''", candidateSIDs).
			Distinct().Pluck("room_sid", &finalSIDs).Error; err == nil {
			finalSet := make(map[string]struct{}, len(finalSIDs))
			for _, sid := range finalSIDs {
				finalSet[sid] = struct{}{}
			}
			for _, r := range rows {
				if _, ok := finalSet[r.RoomSID]; ok {
					hasFinalByRoom[r.RoomID] = true
				}
			}
		}
	}
	for _, r := range rows {
		record := HistoryMeetingMinutesRecord{
			RoomID: r.RoomID, Title: r.Title, Finished: r.MMFinished != 0,
			OriginalContent: r.MMContent, MinutesContent: r.MMMinutesContent,
			MinutesStatus: r.MMMinutesStatus, MinutesError: r.MMMinutesError,
		}
		if r.MMPresent == 0 {
			record.Finished = false
		}
		availability := resolveMinutesAvailability(&record, hasFinalByRoom[r.RoomID])
		out = append(out, MeetingHistoryItem{
			RoomID:        r.RoomID,
			Title:         r.Title,
			HostUserID:    r.HostUserID,
			StartTime:     r.StartTime.UTC(),
			EndTime:       r.StartTime.UTC().Add(time.Duration(r.DurationMinutes) * time.Minute),
			Status:        r.Status,
			HasRecording:  r.HasRecording,
			HasSummary:    r.HasSummary,
			HasMinutes:    availability.HasMinutes,
			MinutesStatus: availability.Status,
		})
	}
	return out, total, page, nil
}

func (m *ProductHistoryModel) ListHistory(ctx context.Context, user *dbmodels.ProductUser, includeAll bool) ([]MeetingHistoryItem, error) {
	out, _, _, err := m.ListHistoryPage(ctx, user, includeAll, HistoryListOptions{})
	return out, err
}
