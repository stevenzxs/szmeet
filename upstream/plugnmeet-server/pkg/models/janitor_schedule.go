package models

import (
	"context"
	"time"

	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
)

const expiredScheduledScanLimit = 100

// scheduledMeetingEndAt returns the UTC instant at which a scheduled meeting
// ends, computed from its start time and duration in Go to avoid SQL
// timezone pitfalls.
func scheduledMeetingEndAt(mtg dbmodels.ScheduledMeeting) time.Time {
	return mtg.StartTime.UTC().Add(time.Duration(mtg.DurationMinutes) * time.Minute)
}

// scheduledMeetingExpired reports whether the meeting has reached its end
// time. A meeting ending exactly at now is considered expired.
func scheduledMeetingExpired(mtg dbmodels.ScheduledMeeting, now time.Time) bool {
	return !scheduledMeetingEndAt(mtg).After(now.UTC())
}

// checkExpiredScheduledMeetings ends scheduled meetings whose duration has
// elapsed. It runs on the janitor's 5s tick next to checkRoomWithDuration and
// only touches scheduled-kind meetings, so quick meetings (kind='quick') are
// never force-closed by the duration they were recorded with.
func (m *JanitorModel) checkExpiredScheduledMeetings() {
	m.expireScheduledMeetings(func(roomID string) bool {
		active, _, _ := m.rm.IsRoomActive(&plugnmeet.IsRoomActiveReq{RoomId: roomID})
		return active != nil && active.GetIsActive()
	}, func(ctx context.Context, roomID string) (bool, string, error) {
		ended, msg, _ := m.rm.EndRoom(ctx, &plugnmeet.RoomEndReq{RoomId: roomID})
		return ended, msg, nil
	}, time.Now().UTC())
}

// expireScheduledMeetings contains the testable core of
// checkExpiredScheduledMeetings: scan expired scheduled meetings, end the
// room first when it is still running, and only after the room is no longer
// running flip the row status to 'ended'. Cancelled meetings are never
// touched, and a failed EndRoom leaves the status untouched so the next tick
// retries.
func (m *JanitorModel) expireScheduledMeetings(
	isRoomActive func(roomID string) bool,
	endRoom func(ctx context.Context, roomID string) (ended bool, msg string, err error),
	now time.Time,
) {
	log := m.logger.WithField("task", "checkExpiredScheduledMeetings")

	var candidates []dbmodels.ScheduledMeeting
	err := m.db.WithContext(m.ctx).
		Where("status IN ?", []string{dbmodels.MeetingStatusScheduled, dbmodels.MeetingStatusActive}).
		Where("(kind = ? OR kind IS NULL)", dbmodels.MeetingKindScheduled).
		Order("start_time ASC").
		Limit(expiredScheduledScanLimit).
		Find(&candidates).Error
	if err != nil {
		log.WithError(err).Errorln("error scanning expired scheduled meetings")
		return
	}

	for _, mtg := range candidates {
		if !scheduledMeetingExpired(mtg, now) {
			// start_time ASC ordering means every later row is also unexpired.
			continue
		}
		roomID := mtg.RoomID
		fields := logrus.Fields{"room_id": roomID, "meeting_id": mtg.ID}

		if isRoomActive(roomID) {
			ended, msg, endErr := endRoom(context.Background(), roomID)
			if endErr != nil || !ended {
				if msg == "" && endErr != nil {
					msg = endErr.Error()
				}
				log.WithFields(fields).WithError(endErr).Warnln("failed to end expired scheduled meeting room, will retry next round: " + msg)
				continue
			}
			if isRoomActive(roomID) {
				// Room still tearing down; retry status transition next round.
				continue
			}
			log.WithFields(fields).Infoln("ended expired scheduled meeting room")
		}

		res := m.db.WithContext(m.ctx).Model(&dbmodels.ScheduledMeeting{}).
			Where("room_id = ? AND status IN ?", roomID, []string{dbmodels.MeetingStatusScheduled, dbmodels.MeetingStatusActive}).
			Update("status", dbmodels.MeetingStatusEnded)
		if res.Error != nil {
			log.WithFields(fields).WithError(res.Error).Errorln("error marking expired scheduled meeting ended")
			continue
		}
		if res.RowsAffected > 0 {
			log.WithFields(fields).Infoln("marked expired scheduled meeting ended")
		}
	}
}
