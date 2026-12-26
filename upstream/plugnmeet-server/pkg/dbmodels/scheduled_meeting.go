package dbmodels

import (
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
)

const (
	MeetingStatusScheduled = "scheduled"
	MeetingStatusActive    = "active"
	MeetingStatusEnded     = "ended"
	MeetingStatusCancelled = "cancelled"
)

const (
	MeetingKindScheduled = "scheduled"
	MeetingKindQuick     = "quick"
)

type ScheduledMeeting struct {
	ID              uint64    `gorm:"column:id;primaryKey;autoIncrement"`
	RoomID          string    `gorm:"column:room_id;type:varchar(64);not null;uniqueIndex:idx_scheduled_room_id"`
	RoomSID         string    `gorm:"column:room_sid;type:varchar(64);not null;default:''"`
	Title           string    `gorm:"column:title;type:varchar(255);not null"`
	HostUserID      uint64    `gorm:"column:host_user_id;not null;index:idx_scheduled_host"`
	HostUsername    string    `gorm:"column:host_username;type:varchar(64);not null"`
	Nickname        string    `gorm:"column:nickname;type:varchar(64);not null;default:''"`
	StartTime       time.Time `gorm:"column:start_time;not null;index:idx_scheduled_start"`
	DurationMinutes int       `gorm:"column:duration_minutes;not null;default:60"`
	PasswordHash    string    `gorm:"column:password_hash;type:varchar(64);not null;default:''"`
	HostKeyHash     string    `gorm:"column:host_key_hash;type:varchar(64);not null;default:''"`
	Status          string    `gorm:"column:status;type:varchar(32);not null;default:'scheduled';index:idx_scheduled_status"`
	Kind            string    `gorm:"column:kind;type:varchar(20);not null;default:'scheduled'"`
	CreatedAt       time.Time `gorm:"column:created_at;not null;autoCreateTime"`
	UpdatedAt       time.Time `gorm:"column:updated_at;not null;autoUpdateTime"`
}

func (t *ScheduledMeeting) TableName() string {
	return config.FormatDBTable("scheduled_meetings")
}
