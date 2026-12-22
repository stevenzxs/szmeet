package systemsettings

import "time"

// systemSettingsRecord mirrors the persisted system_settings row for this module.
type systemSettingsRecord struct {
	ID                 uint64    `gorm:"column:id;primaryKey;autoIncrement"`
	Theme              string    `gorm:"column:theme;type:varchar(32);not null;default:'light'"`
	SmtpConfig         string    `gorm:"column:smtp_config;type:text"`
	MeetingNotesConfig string    `gorm:"column:meeting_notes_config;type:text"`
	UpdatedAt          time.Time `gorm:"column:updated_at;not null;autoUpdateTime"`
	UpdatedBy          uint64    `gorm:"column:updated_by;not null;default:0"`
}

func (systemSettingsRecord) TableName() string {
	return "pnm_system_settings"
}
