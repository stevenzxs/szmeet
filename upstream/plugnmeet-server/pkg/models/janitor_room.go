package models

import (
	"context"
	"time"

	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	natsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/nats"
	"github.com/sirupsen/logrus"
)

func (m *JanitorModel) checkRoomWithDuration() {
	rooms := m.rm.GetRoomsWithDurationMap()
	for i, r := range rooms {
		now := uint64(time.Now().Unix())
		valid := r.StartedAt + (r.Duration * 60)
		if now > valid {
			_, _, _ = m.rm.EndRoom(context.Background(), &plugnmeet.RoomEndReq{
				RoomId: i,
			})
		}
	}
}

// shouldEmptyCloseByCreationTimeout reports whether the generic active-room
// reconciliation may end a room purely from its creation-time empty budget.
// Only rooms that never started are eligible: once a room has been started,
// LiveKit's departure timeout (and room_finished) and, for scheduled product
// meetings, the scheduled expiry janitor govern its end. Comparing createdAt
// for a quick meeting occupied longer than 300s would otherwise close it
// immediately when the last participant leaves instead of keeping the
// five-minute recovery window.
func shouldEmptyCloseByCreationTimeout(status string, onlineUsers int, nowUnix, createdAt, emptyTimeout uint64) bool {
	if onlineUsers > 0 {
		return false
	}
	if status != natsservice.RoomStatusCreated {
		return false
	}
	return nowUnix > createdAt+emptyTimeout
}

// activeRoomChecker will check & do reconciliation between DB & livekit
func (m *JanitorModel) activeRoomChecker() {
	log := m.logger.WithField("task", "activeRoomChecker")

	activeRooms, err := m.ds.GetActiveRoomsInfo(m.ctx)
	if err != nil {
		return
	}

	if len(activeRooms) == 0 {
		return
	}

	for _, room := range activeRooms {
		if room.Sid == "" {
			// if room RoomSid is empty then we won't do anything
			// because may be the session is creating
			// if we don't consider this, then it will unnecessarily create empty field
			continue
		}

		rInfo, err := m.natsService.GetRoomInfo(room.RoomId)
		if err != nil {
			log.WithError(err).Errorln("error getting room info")
			continue
		}

		// we did not find the room,
		// so, we're closing it
		if rInfo == nil {
			_, err = m.ds.UpdateRoomStatus(&dbmodels.RoomInfo{
				ID:        room.ID,
				IsRunning: 0,
			})
			if err != nil {
				log.WithError(err).Errorln("error updating room status")
			}
			continue
		}

		userIds, err := m.natsService.GetOnlineUsersId(room.RoomId)
		if err != nil {
			log.WithError(err).Errorln("error getting online users")
			continue
		}

		if shouldEmptyCloseByCreationTimeout(rInfo.Status, len(userIds), uint64(time.Now().UTC().Unix()), rInfo.CreatedAt, rInfo.EmptyTimeout) {
			// no user online and the room never started: safe to close from its
			// creation-time empty budget
			valid := rInfo.CreatedAt + rInfo.EmptyTimeout
			// Parent rooms with active breakout rooms must not be
			// empty-closed by the janitor. The same applies to breakout
			// child rooms whose parent still has active breakouts (they may
			// legitimately sit empty under self-select).
			if meta, mErr := m.natsService.GetRoomMetadataStruct(room.RoomId); mErr == nil && meta != nil {
				if isParentWithActiveBreakouts(meta) {
					log.Info("skipping empty-close of parent room with active breakout rooms — pausing, session data preserved")
					continue
				}
				if breakoutChildOfActiveParent(m.natsService, meta) {
					log.Info("skipping empty-close of breakout child room with active parent breakouts")
					continue
				}
			}

			log.WithFields(logrus.Fields{
				"emptyTimeout": rInfo.EmptyTimeout,
				"createdAt":    rInfo.CreatedAt,
				"validUntil":   valid,
				"secondsOver":  uint64(time.Now().UTC().Unix()) - valid,
			}).Info("closing empty room as it reached empty timeout")

			// end room by proper channel
			m.rm.EndRoom(context.Background(), &plugnmeet.RoomEndReq{RoomId: room.RoomId})
			continue
		}

		var count = int64(len(userIds))
		if room.JoinedParticipants != count {
			_, _ = m.ds.UpdateNumParticipants(room.Sid, count)
		}
	}
}
