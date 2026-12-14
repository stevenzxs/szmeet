package models

import (
	"context"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"gorm.io/gorm"
)

type MeetingHistoryItem struct {
	RoomID       string
	Title        string
	StartTime    time.Time
	EndTime      time.Time
	Status       string
	HasRecording bool
	HasSummary   bool
}

type ProductHistoryModel struct {
	db     *gorm.DB
	logger *logrus.Entry
}

func NewProductHistoryModel(db *gorm.DB, logger *logrus.Logger) *ProductHistoryModel {
	return &ProductHistoryModel{db: db, logger: logger.WithField("model", "product_history")}
}

func (m *ProductHistoryModel) ListHistory(ctx context.Context, user *dbmodels.ProductUser, includeAll bool) ([]MeetingHistoryItem, error) {
	recTable := (&dbmodels.Recording{}).TableName()
	artTable := (&dbmodels.RoomArtifact{}).TableName()
	// Compute EndTime in Go from start_time + duration_minutes for DB portability.
	q := m.db.WithContext(ctx).Table((&dbmodels.ScheduledMeeting{}).TableName()+" AS sm").
		Select(`sm.room_id, sm.title, sm.start_time, sm.duration_minutes, sm.status,
			EXISTS (SELECT 1 FROM `+recTable+` r WHERE r.room_id = sm.room_id AND r.published = 1 AND r.file_path <> '') AS has_recording,
			EXISTS (SELECT 1 FROM `+artTable+` s WHERE s.room_id = sm.room_id AND s.type = 'MEETING_SUMMARY') AS has_summary`).
		Where("sm.status IN ?", []string{dbmodels.MeetingStatusEnded, dbmodels.MeetingStatusCancelled, dbmodels.MeetingStatusActive})
	if !includeAll {
		q = q.Where("sm.host_user_id = ?", user.ID)
	}

	var rows []struct {
		RoomID          string
		Title           string
		StartTime       time.Time
		DurationMinutes int
		Status          string
		HasRecording    bool
		HasSummary      bool
	}
	if err := q.Order("sm.start_time DESC").Scan(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]MeetingHistoryItem, 0, len(rows))
	for _, r := range rows {
		out = append(out, MeetingHistoryItem{
			RoomID:       r.RoomID,
			Title:        r.Title,
			StartTime:    r.StartTime.UTC(),
			EndTime:      r.StartTime.UTC().Add(time.Duration(r.DurationMinutes) * time.Minute),
			Status:       r.Status,
			HasRecording: r.HasRecording,
			HasSummary:   r.HasSummary,
		})
	}
	return out, nil
}
