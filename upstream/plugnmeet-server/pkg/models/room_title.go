package models

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	natsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/nats"
	"github.com/sirupsen/logrus"
	"gorm.io/gorm"
)

const MaxRoomTitleRunes = 200

var (
	ErrRoomTitleEmpty        = errors.New("请输入会议主题")
	ErrRoomTitleTooLong      = errors.New("会议主题最多 200 个字符")
	ErrRoomTitleForbidden    = errors.New("only room admin can change room title")
	ErrRoomTitleRoomInactive = errors.New("meeting room session is no longer active")
	ErrRoomTitleUpdateFailed = errors.New("会议主题更新失败，请重试")
)

// NormalizeRoomTitle trims surrounding whitespace and enforces the same
// non-empty / 200-character rules used by the frontend title input and the
// existing backend title helpers.
func NormalizeRoomTitle(raw string) (string, error) {
	title := strings.TrimSpace(raw)
	if title == "" {
		return "", ErrRoomTitleEmpty
	}
	if utf8.RuneCountInString(title) > MaxRoomTitleRunes {
		return "", ErrRoomTitleTooLong
	}
	return title, nil
}

// UpdateRoomTitle updates the title of the current running room instance:
//   - NATS RoomMetadata.RoomTitle, persisted and broadcast to every online
//     participant via the existing ROOM_METADATA_UPDATE event (new joiners
//     read the same metadata from NATS room info);
//   - the matching pnm_room_info row for the current room SID/table ID;
//   - the matching pnm_scheduled_meetings history row, only when it belongs
//     to the exact current room SID (never a reused room ID's old instance).
//
// Database writes happen before the metadata broadcast so an online title can
// never be changed without persistence; if the NATS update/broadcast fails,
// both the metadata and the database writes are rolled back best-effort.
func (m *RoomModel) UpdateRoomTitle(ctx context.Context, roomID, roomSid string, roomTableID uint64, userID, rawTitle string) (string, error) {
	log := m.logger.WithFields(logrus.Fields{
		"room_id": roomID,
		"user_id": userID,
		"method":  "UpdateRoomTitle",
	})

	title, err := NormalizeRoomTitle(rawTitle)
	if err != nil {
		return "", err
	}
	if roomID == "" || roomSid == "" || roomTableID == 0 || userID == "" {
		return "", ErrRoomTitleRoomInactive
	}
	if m.natsService == nil || m.db == nil {
		log.Errorln("room title update dependencies are not configured")
		return "", ErrRoomTitleUpdateFailed
	}

	info, meta, err := m.natsService.GetRoomInfoWithMetadata(roomID)
	if err != nil {
		log.WithError(err).Errorln("failed to read room info for title update")
		return "", ErrRoomTitleUpdateFailed
	}
	if info == nil || meta == nil || info.RoomId != roomID || info.RoomSid != roomSid || info.DbTableId != roomTableID || !m.natsService.IsRoomStatusActive(info.Status) {
		return "", ErrRoomTitleRoomInactive
	}

	// Re-check the current role from the room's live user record instead of
	// trusting only the JWT claim, so demoted/deleted users cannot edit.
	userInfo, err := m.natsService.GetUserInfo(roomID, userID)
	if err != nil {
		log.WithError(err).Errorln("failed to read user info for title update")
		return "", ErrRoomTitleUpdateFailed
	}
	if userInfo == nil || userInfo.UserId == "" || userInfo.RoomId != roomID {
		return "", ErrRoomTitleRoomInactive
	}
	if !userInfo.IsAdmin {
		return "", ErrRoomTitleForbidden
	}
	userStatus, err := m.natsService.GetRoomUserStatus(roomID, userID)
	if err != nil {
		log.WithError(err).Errorln("failed to read user status for title update")
		return "", ErrRoomTitleUpdateFailed
	}
	if userStatus != natsservice.UserStatusOnline {
		return "", ErrRoomTitleRoomInactive
	}

	var oldRoomTitle string
	var oldScheduledTitle string
	var matchedScheduledID uint64
	txErr := m.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var room dbmodels.RoomInfo
		res := tx.Where("id = ? AND sid = ? AND roomId = ? AND is_running = ?", roomTableID, roomSid, roomID, 1).Take(&room)
		if errors.Is(res.Error, gorm.ErrRecordNotFound) {
			return ErrRoomTitleRoomInactive
		}
		if res.Error != nil {
			return res.Error
		}
		oldRoomTitle = room.RoomTitle
		if err := tx.Model(&dbmodels.RoomInfo{}).
			Where("id = ? AND sid = ?", room.ID, roomSid).
			Update("room_title", title).Error; err != nil {
			return err
		}

		var mtg dbmodels.ScheduledMeeting
		res = tx.Where("room_id = ? AND room_sid = ?", roomID, roomSid).Take(&mtg)
		if errors.Is(res.Error, gorm.ErrRecordNotFound) {
			// Legacy/quick rows created before SID binding may have an empty
			// room_sid. Only fall back while that row still represents the
			// current running instance; other-SID or ended/cancelled rows are
			// never touched so reused room IDs keep their old history title.
			res = tx.Where("room_id = ? AND (room_sid IS NULL OR room_sid = '') AND status IN ?", roomID, []string{
				dbmodels.MeetingStatusActive, dbmodels.MeetingStatusScheduled,
			}).Take(&mtg)
		}
		if res.Error != nil && !errors.Is(res.Error, gorm.ErrRecordNotFound) {
			return res.Error
		}
		if res.Error == nil {
			oldScheduledTitle = mtg.Title
			matchedScheduledID = mtg.ID
			if err := tx.Model(&dbmodels.ScheduledMeeting{}).
				Where("id = ? AND room_id = ?", mtg.ID, roomID).
				Update("title", title).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if txErr != nil {
		if errors.Is(txErr, ErrRoomTitleRoomInactive) {
			return "", ErrRoomTitleRoomInactive
		}
		log.WithError(txErr).Errorln("failed to persist room title")
		return "", ErrRoomTitleUpdateFailed
	}

	rollbackDB := func() {
		rbCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = m.db.WithContext(rbCtx).Transaction(func(tx *gorm.DB) error {
			if err := tx.Model(&dbmodels.RoomInfo{}).
				Where("id = ? AND sid = ? AND room_title = ?", roomTableID, roomSid, title).
				Update("room_title", oldRoomTitle).Error; err != nil {
				return err
			}
			if matchedScheduledID > 0 {
				if err := tx.Model(&dbmodels.ScheduledMeeting{}).
					Where("id = ? AND room_id = ? AND title = ?", matchedScheduledID, roomID, title).
					Update("title", oldScheduledTitle).Error; err != nil {
					return err
				}
			}
			return nil
		})
	}

	// Re-read metadata right before updating so concurrent metadata changes are
	// preserved, and re-verify the room instance after the DB transaction.
	latestInfo, latestMeta, err := m.natsService.GetRoomInfoWithMetadata(roomID)
	if err != nil {
		rollbackDB()
		log.WithError(err).Errorln("failed to re-read room metadata for title update")
		return "", ErrRoomTitleUpdateFailed
	}
	if latestInfo == nil || latestMeta == nil || latestInfo.RoomId != roomID || latestInfo.RoomSid != roomSid || latestInfo.DbTableId != roomTableID || !m.natsService.IsRoomStatusActive(latestInfo.Status) {
		rollbackDB()
		return "", ErrRoomTitleRoomInactive
	}

	previousTitle := latestMeta.GetRoomTitle()
	latestMeta.RoomTitle = title
	if err := m.natsService.UpdateAndBroadcastRoomMetadata(roomID, latestMeta); err != nil {
		latestMeta.RoomTitle = previousTitle
		_ = m.natsService.UpdateAndBroadcastRoomMetadata(roomID, latestMeta)
		rollbackDB()
		log.WithError(err).Errorln("failed to update and broadcast room metadata")
		return "", ErrRoomTitleUpdateFailed
	}

	log.Infoln("Room title updated")
	return title, nil
}
