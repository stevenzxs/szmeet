package dbmodels

import (
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
)

// MeetingMinutes is scoped to the immutable room session SID. A room ID or
// even a room_info row can be reused when an upstream room is recovered.
type MeetingMinutes struct {
	RoomSID     string `gorm:"column:room_sid;type:varchar(64);primaryKey"`
	RoomID      string `gorm:"column:room_id;type:varchar(64);not null"`
	RoomTableID uint64 `gorm:"column:room_table_id;not null;index"`
	Finished    bool   `gorm:"column:finished;not null;index"`
	Content     string `gorm:"column:content;type:longtext;not null"`
}

func (*MeetingMinutes) TableName() string {
	return config.FormatDBTable("meeting_minutes")
}

// MeetingMinutesEntry is the durable input to the Markdown document. Finals
// and cards have independent lifetimes from the live summary window.
type MeetingMinutesEntry struct {
	ID          uint64     `gorm:"column:id;primaryKey;autoIncrement"`
	RoomSID     string     `gorm:"column:room_sid;type:varchar(64);not null;index"`
	EntryKey    string     `gorm:"column:entry_key;type:varchar(36);not null;uniqueIndex"`
	At          time.Time  `gorm:"column:event_at;precision:6;not null"`
	End         *time.Time `gorm:"column:window_end;precision:6"`
	AcceptedSeq *int64     `gorm:"column:accepted_seq"`
	SpeakerID   string     `gorm:"column:speaker_id;type:text;not null"`
	SpeakerName string     `gorm:"column:speaker_name;type:text;not null"`
	Text        string     `gorm:"column:body;type:longtext;not null"`
}

func (*MeetingMinutesEntry) TableName() string {
	return config.FormatDBTable("meeting_minutes_entries")
}
