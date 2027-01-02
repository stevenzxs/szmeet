package merge

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/types"
	"gorm.io/gorm"
)

// meetingNotesSettingsTable mirrors what the settings service persists.
func meetingNotesSettingsTable() string {
	return config.FormatDBTable("system_settings")
}

type meetingNotesRow struct {
	MeetingNotesConfig string `gorm:"column:meeting_notes_config"`
}

// IsMeetingNotesEnabled reads the meeting notes switch from the
// system_settings singleton row (id=1). known is false when the table or row
// cannot be read (fresh database / legacy unit tests). enabled is true only
// when enabled=true and provider != "off".
//
// The settings service persists to pnm_system_settings (a fixed table name),
// so this always reads that exact table; additional candidate names
// (unprefixed / prefixed variants) are tried only when the configured table
// has no row.
func IsMeetingNotesEnabled(ctx context.Context, db *gorm.DB) (enabled bool, known bool, err error) {
	if db == nil {
		return false, false, nil
	}
	seen := map[string]bool{}
	candidates := []string{
		"pnm_system_settings",
		meetingNotesSettingsTable(),
		"system_settings",
		"pnm_system_settings",
	}
	for _, table := range candidates {
		if table == "" || seen[table] {
			continue
		}
		seen[table] = true
		enabled, known, err = readMeetingNotesRow(ctx, db, table)
		if err != nil || known {
			return enabled, known, err
		}
	}
	return false, false, nil
}

func readMeetingNotesRow(ctx context.Context, db *gorm.DB, table string) (enabled bool, known bool, err error) {
	var row meetingNotesRow
	q := db.WithContext(ctx).Table(table).
		Select("meeting_notes_config").
		Where("id = ?", 1).Limit(1).Find(&row)
	if q.Error != nil {
		msg := strings.ToLower(q.Error.Error())
		if strings.Contains(msg, "no such table") || strings.Contains(msg, "doesn't exist") || strings.Contains(msg, "unknown table") {
			return false, false, nil
		}
		return false, false, q.Error
	}
	if q.RowsAffected == 0 {
		return false, true, nil
	}
	cfgJSON := strings.TrimSpace(row.MeetingNotesConfig)
	if cfgJSON == "" {
		return false, true, nil
	}
	var cfg types.MeetingNotesConfig
	if err := json.Unmarshal([]byte(cfgJSON), &cfg); err != nil {
		return false, true, nil
	}
	if cfg.Provider == "off" {
		return false, true, nil
	}
	return cfg.Enabled, true, nil
}
