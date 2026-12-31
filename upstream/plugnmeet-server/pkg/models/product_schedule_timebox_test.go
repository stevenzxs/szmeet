package models

import (
	"testing"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
)

func TestScheduledMeetingTimeBoxHelpers(t *testing.T) {
	now := time.Date(2026, 12, 31, 12, 0, 0, 0, time.UTC)
	start := now.Add(-30 * time.Minute)
	base := func() dbmodels.ScheduledMeeting {
		return dbmodels.ScheduledMeeting{
			StartTime:       start,
			DurationMinutes: 60,
			Status:          dbmodels.MeetingStatusActive,
			Kind:            dbmodels.MeetingKindScheduled,
		}
	}

	active := base()
	if ScheduledMeetingWindowExpired(&active, now) {
		t.Fatal("scheduled meeting before its end must not be expired")
	}
	if !ShouldPreserveScheduledMeetingForReentry(&active, now) {
		t.Fatal("active scheduled meeting before its end must be preserved on early LiveKit close")
	}
	atEnd := now.Add(30 * time.Minute)
	if !ScheduledMeetingWindowExpired(&active, atEnd) {
		t.Fatal("scheduled meeting exactly at its end must be expired")
	}
	if ShouldPreserveScheduledMeetingForReentry(&active, atEnd) {
		t.Fatal("scheduled meeting at its end must not be preserved for re-entry")
	}

	quick := base()
	quick.Kind = dbmodels.MeetingKindQuick
	if ScheduledMeetingWindowExpired(&quick, atEnd) {
		t.Fatal("quick meeting rows are not time-boxed by their synthetic duration")
	}
	if ShouldPreserveScheduledMeetingForReentry(&quick, now) {
		t.Fatal("quick meeting room close must run normal end cleanup")
	}

	for _, status := range []string{dbmodels.MeetingStatusCancelled, dbmodels.MeetingStatusEnded} {
		mtg := base()
		mtg.Status = status
		if ShouldPreserveScheduledMeetingForReentry(&mtg, now) {
			t.Fatalf("status %q before end must not be preserved for re-entry", status)
		}
	}
	if ShouldPreserveScheduledMeetingForReentry(nil, now) {
		t.Fatal("nil meeting must not be preserved")
	}
}
