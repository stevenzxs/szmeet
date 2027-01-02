package models

import (
	"context"
	"errors"

	"github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/merge"
	"gorm.io/gorm"
)

// ErrMeetingNotesDisabled is returned by meeting notes backend APIs when an
// administrator has turned meeting notes off (enabled=false or provider="off").
var ErrMeetingNotesDisabled = errors.New("meeting notes are disabled")

// MeetingNotesSettingState reports the effective meeting notes switch read
// from the system_settings singleton row.
//
// known is false when there is no DB/table/row to read (legacy unit tests or
// a fresh database); callers can then fall back to their historical behavior.
// A configured row is enabled only when enabled=true and provider != "off".
func MeetingNotesSettingState(ctx context.Context, db *gorm.DB) (enabled bool, known bool, err error) {
	return merge.IsMeetingNotesEnabled(ctx, db)
}

// MeetingNotesEnabled reports the effective meeting notes switch for runtime
// consumers (meeting room metadata, join responses). When the settings row
// cannot be determined (no DB configured) it reports false.
func MeetingNotesEnabled(ctx context.Context, db *gorm.DB) bool {
	enabled, _, err := MeetingNotesSettingState(ctx, db)
	if err != nil {
		return false
	}
	return enabled
}

// IsMeetingNotesDisabled reports whether meeting notes APIs must refuse to
// run. When the settings table/row is absent the historical behavior is
// preserved (not disabled) so existing capability-based flows keep working.
func IsMeetingNotesDisabled(ctx context.Context, db *gorm.DB) bool {
	enabled, known, err := MeetingNotesSettingState(ctx, db)
	if err != nil || !known {
		return false
	}
	return !enabled
}
