package models

import (
	"context"
	"sort"
	"strings"
	"time"

	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	natsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/nats"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

type meetingMinutesMetadata struct {
	Topic        string
	StartAt      *time.Time
	EndAt        *time.Time
	Participants []meetingMinutesParticipant
}

func loadMinutesRoomInfo(ctx context.Context, db *gorm.DB, tableID uint64, roomID, sid string) *dbmodels.RoomInfo {
	if db == nil {
		return nil
	}
	var row dbmodels.RoomInfo
	q := db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard}).
		Select("room_title, created, ended").
		Where("id = ? AND roomId = ? AND sid = ?", tableID, roomID, sid)
	if err := q.Take(&row).Error; err != nil {
		return nil
	}
	return &row
}

func loadMinutesScheduledMeeting(ctx context.Context, db *gorm.DB, roomID, sid string) *dbmodels.ScheduledMeeting {
	if db == nil || roomID == "" {
		return nil
	}
	var row dbmodels.ScheduledMeeting
	q := db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard}).
		Select("title, host_username, nickname, start_time, duration_minutes").
		Where("room_id = ?", roomID)
	if sid != "" {
		q = q.Where("room_sid = ?", sid)
	}
	if err := q.Take(&row).Error; err != nil {
		return nil
	}
	return &row
}

// buildInMeetingMinutesMetadata derives topic/time/participants only from
// trusted room records and the frozen snapshot. An active meeting has no
// actual end time: ended/planned/generation timestamps are never substituted.
func buildInMeetingMinutesMetadata(
	ctx context.Context,
	db *gorm.DB,
	meta *plugnmeet.RoomMetadata,
	info *plugnmeet.NatsKvRoomInfo,
	entries []snapshotTranscriptEntry,
	natsService *natsservice.NatsService,
) (meetingMinutesMetadata, error) {
	if err := ctx.Err(); err != nil {
		return meetingMinutesMetadata{}, err
	}
	var out meetingMinutesMetadata
	roomID := ""
	if info != nil {
		roomID = info.RoomId
	}
	row := loadMinutesRoomInfo(ctx, db, info.GetDbTableId(), roomID, info.GetRoomSid())
	if meta != nil {
		out.Topic = strings.TrimSpace(meta.GetRoomTitle())
	}
	if out.Topic == "" && row != nil {
		out.Topic = strings.TrimSpace(row.RoomTitle)
	}
	if out.Topic == "" {
		if scheduled := loadMinutesScheduledMeeting(ctx, db, roomID, info.GetRoomSid()); scheduled != nil {
			out.Topic = strings.TrimSpace(scheduled.Title)
		}
	}

	switch {
	case info != nil && info.CreatedAt > 0:
		t := time.Unix(int64(info.CreatedAt), 0).UTC()
		out.StartAt = &t
	case row != nil && !row.Created.IsZero():
		t := row.Created.UTC()
		out.StartAt = &t
	case len(entries) > 0 && !entries[0].At.IsZero():
		t := entries[0].At.UTC()
		out.StartAt = &t
	}

	seenNames := make(map[string]struct{})
	seenIDs := make(map[string]struct{})
	roleByID := make(map[string]string)
	if natsService != nil && roomID != "" {
		if users, err := natsService.GetOnlineUsersList(roomID); err == nil {
			sort.SliceStable(users, func(i, j int) bool {
				if users[i].GetJoinedAt() != users[j].GetJoinedAt() {
					return users[i].GetJoinedAt() < users[j].GetJoinedAt()
				}
				return users[i].GetUserId() < users[j].GetUserId()
			})
			for _, user := range users {
				if user == nil {
					continue
				}
				name := strings.TrimSpace(user.GetName())
				if name == "" {
					name = strings.TrimSpace(user.GetUserId())
				}
				if name == "" {
					continue
				}
				role := ""
				if user.GetIsAdmin() {
					role = "主持人"
				}
				roleByID[user.GetUserId()] = role
				seenIDs[user.GetUserId()] = struct{}{}
				if _, ok := seenNames[name]; ok {
					continue
				}
				seenNames[name] = struct{}{}
				out.Participants = append(out.Participants, meetingMinutesParticipant{Name: name, Role: role})
			}
		}
	}
	for _, entry := range entries {
		id := strings.TrimSpace(entry.SpeakerID)
		name := strings.TrimSpace(entry.SpeakerName)
		if name == "" {
			name = id
		}
		if name == "" {
			continue
		}
		if id != "" {
			if _, ok := seenIDs[id]; ok {
				continue
			}
			seenIDs[id] = struct{}{}
		}
		if _, ok := seenNames[name]; ok {
			continue
		}
		seenNames[name] = struct{}{}
		out.Participants = append(out.Participants, meetingMinutesParticipant{Name: name, Role: roleByID[id]})
	}
	return out, nil
}

func buildHistoryMinutesMetadata(
	ctx context.Context,
	db *gorm.DB,
	roomID, sid string,
	tableID uint64,
	entryParticipants []meetingMinutesParticipant,
	fallbackTitle string,
) (meetingMinutesMetadata, error) {
	if err := ctx.Err(); err != nil {
		return meetingMinutesMetadata{}, err
	}
	var out meetingMinutesMetadata
	row := loadMinutesRoomInfo(ctx, db, tableID, roomID, sid)
	scheduled := loadMinutesScheduledMeeting(ctx, db, roomID, sid)

	switch {
	case scheduled != nil && strings.TrimSpace(scheduled.Title) != "":
		out.Topic = strings.TrimSpace(scheduled.Title)
	case row != nil && strings.TrimSpace(row.RoomTitle) != "":
		out.Topic = strings.TrimSpace(row.RoomTitle)
	default:
		out.Topic = strings.TrimSpace(fallbackTitle)
	}

	if row != nil && !row.Created.IsZero() {
		t := row.Created.UTC()
		out.StartAt = &t
	} else if scheduled != nil && !scheduled.StartTime.IsZero() {
		t := scheduled.StartTime.UTC()
		out.StartAt = &t
	}
	if row != nil && !row.Ended.IsZero() {
		t := row.Ended.UTC()
		if out.StartAt == nil || !t.Before(*out.StartAt) {
			out.EndAt = &t
		}
	} else if scheduled != nil && !scheduled.StartTime.IsZero() && scheduled.DurationMinutes > 0 {
		t := scheduled.StartTime.UTC().Add(time.Duration(scheduled.DurationMinutes) * time.Minute)
		out.EndAt = &t
	}

	hostName := ""
	hostNickname := ""
	if scheduled != nil {
		hostName = strings.TrimSpace(scheduled.HostUsername)
		hostNickname = strings.TrimSpace(scheduled.Nickname)
	}
	for _, participant := range entryParticipants {
		name := strings.TrimSpace(participant.Name)
		if name == "" {
			continue
		}
		role := strings.TrimSpace(participant.Role)
		if role == "" && hostName != "" && strings.EqualFold(name, hostName) {
			role = "主持人"
		}
		if role == "" && hostNickname != "" && strings.EqualFold(name, hostNickname) {
			role = "主持人"
		}
		out.Participants = append(out.Participants, meetingMinutesParticipant{Name: name, Role: role})
	}
	return out, nil
}
