package models

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"gorm.io/gorm/logger"
)

func (s *InsightsModel) minutesFinalPublisher(info *plugnmeet.NatsKvRoomInfo, archiveEnabled bool) func(insights.MinutesFinalEvent) {
	archive := minutesArchive{s.db, info.RoomId, info.DbTableId, info.RoomSid}
	return func(event insights.MinutesFinalEvent) {
		event.RoomSID = archive.sid
		if archiveEnabled {
			ctx, cancel := context.WithTimeout(context.WithoutCancel(s.ctx), 5*time.Second)
			err := s.archiveSummaryFinal(ctx, archive, event)
			cancel()
			if err != nil {
				s.logger.WithField("room_sid", archive.sid).Error("failed to archive meeting transcription")
			}
		}
		if payload, err := json.Marshal(event); err == nil {
			if err := s.natsConn.Publish(insights.MinutesFinalSubject, payload); err != nil {
				s.logger.WithError(err).Warn("failed to publish final for meeting summary")
			}
		}
	}
}

func (s *InsightsModel) finishMinutesRoom(roomID string, tableID uint64, sid string) {
	s.closeMinutesRoom(roomID, tableID, sid)
	archive := minutesArchive{s.db, roomID, tableID, sid}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(s.ctx), 5*time.Second)
	err := archive.finish(ctx)
	if err != nil {
		s.logger.WithField("room_sid", sid).Error("failed to finalize meeting minutes; archive entries retained for retry")
	} else {
		if schedErr := scheduleMeetingMinutesJob(ctx, s.db, s.js, s.natsService, sid); schedErr != nil {
			s.logger.WithField("room_sid", sid).WithError(schedErr).Warn("failed to enqueue meeting minutes generation")
		}
	}
	cancel()
}

func (s *InsightsModel) closeMinutesRoom(roomID string, tableID uint64, sid string) {
	if value, ok := s.minutesRooms.Load(roomID); ok {
		room := value.(*minutesRoom)
		room.control.Lock()
		defer room.control.Unlock()
		if room.roomTableID.Load() == tableID && room.roomSID == sid {
			room.mu.Lock()
			room.closing = true
			done := room.inFlight
			room.mu.Unlock()
			// Existing work can finish and update the durable document after
			// finalization, without blocking the room cleanup on the provider.
			s.minutesRooms.CompareAndDelete(roomID, room)
			go func() {
				if done != nil {
					<-done
				}
				room.stopSummary()
			}()
		}
	}
}

type minutesArchive struct {
	db      *gorm.DB
	roomID  string
	tableID uint64
	sid     string
}

func (a minutesArchive) addFinal(ctx context.Context, event insights.MinutesFinalEvent) error {
	return a.update(ctx, finalArchiveEntry(a.sid, event))
}

func finalArchiveEntry(sid string, event insights.MinutesFinalEvent) *dbmodels.MeetingMinutesEntry {
	return &dbmodels.MeetingMinutesEntry{
		RoomSID: sid, EntryKey: uuid.NewString(), At: event.At.UTC(), Text: event.Text, SpeakerID: event.SpeakerID, SpeakerName: event.SpeakerName,
	}
}

func (a minutesArchive) addCard(ctx context.Context, card MinutesCard) error {
	return a.update(ctx, &dbmodels.MeetingMinutesEntry{
		RoomSID: a.sid, EntryKey: card.ID, At: card.StartTime, End: &card.EndTime, Text: card.Text,
	})
}

func (a minutesArchive) finish(ctx context.Context) error {
	return a.update(ctx, nil)
}

func (a minutesArchive) update(ctx context.Context, entry *dbmodels.MeetingMinutesEntry) error {
	if a.sid == "" || a.roomID == "" || a.tableID == 0 {
		return fmt.Errorf("missing meeting minutes archive identity")
	}
	// Retry transient failures using the same input key, including when a
	// connection failure leaves the outcome of COMMIT unknown.
	attempt, cancel := context.WithTimeout(ctx, 2*time.Second)
	err := a.write(attempt, entry)
	cancel()
	if err == nil || ctx.Err() != nil {
		return err
	}
	return a.write(ctx, entry)
}

func (a minutesArchive) write(ctx context.Context, entry *dbmodels.MeetingMinutesEntry) error {
	// GORM's interpolated SQL can contain the entire transcript on errors.
	return a.db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard}).Transaction(func(tx *gorm.DB) error {
		doc := dbmodels.MeetingMinutes{RoomSID: a.sid, RoomID: a.roomID, RoomTableID: a.tableID}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&doc).Error; err != nil {
			return err
		}
		// Lock the parent before inserting input and rendering. A late input
		// cannot race a finalization or overwrite a more complete document.
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&doc, "room_sid = ?", a.sid).Error; err != nil {
			return err
		}
		if doc.RoomID != a.roomID || doc.RoomTableID != a.tableID {
			return fmt.Errorf("meeting minutes archive does not match room instance")
		}
		if entry != nil {
			// GORM can populate the generated ID even if this transaction rolls back.
			input := *entry
			if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&input).Error; err != nil {
				return err
			}
			if !doc.Finished {
				return nil
			}
		} else if doc.Finished {
			return nil
		}
		var entries []dbmodels.MeetingMinutesEntry
		if err := tx.Where("room_sid = ?", a.sid).Order("event_at, id").Find(&entries).Error; err != nil {
			return err
		}
		updates := map[string]any{"finished": true, "content": renderMinutesMarkdown(entries)}
		if entry == nil && hasFinalMeetingMinutesEntries(entries) && strings.TrimSpace(doc.MinutesContent) == "" && doc.MinutesStatus != dbmodels.MinutesStatusReady {
			now := time.Now().UTC()
			updates["minutes_status"] = dbmodels.MinutesStatusGenerating
			updates["minutes_error"] = ""
			updates["minutes_status_at"] = now
		}
		return tx.Model(&doc).Updates(updates).Error
	})
}

func hasFinalMeetingMinutesEntries(entries []dbmodels.MeetingMinutesEntry) bool {
	for _, entry := range entries {
		if entry.End == nil && strings.TrimSpace(entry.Text) != "" && meetingSummaryHasContent(entry.Text) {
			return true
		}
	}
	return false
}

// Retry documents whose room ended while finalization was unavailable.
func (m *JanitorModel) finalizeEndedMeetingMinutes() {
	rooms := (&dbmodels.RoomInfo{}).TableName()
	var documents []dbmodels.MeetingMinutes
	err := m.db.WithContext(m.ctx).Select("room_sid", "room_id", "room_table_id").
		Where("finished = ? AND EXISTS (SELECT 1 FROM "+rooms+" r WHERE r.id = mm.room_table_id AND r.sid = mm.room_sid AND r.is_running = 0)", false).
		Table((&dbmodels.MeetingMinutes{}).TableName() + " AS mm").
		Limit(50).Find(&documents).Error
	if err != nil {
		m.logger.WithError(err).Warn("failed to scan unfinished meeting minutes")
		return
	}
	for _, doc := range documents {
		archive := minutesArchive{m.db, doc.RoomID, doc.RoomTableID, doc.RoomSID}
		ctx, cancel := context.WithTimeout(m.ctx, 5*time.Second)
		err := archive.finish(ctx)
		if err != nil {
			m.logger.WithField("room_sid", doc.RoomSID).Warn("failed to retry meeting minutes finalization")
		} else if schedErr := scheduleMeetingMinutesJob(ctx, m.db, m.js, m.natsService, doc.RoomSID); schedErr != nil {
			m.logger.WithField("room_sid", doc.RoomSID).WithError(schedErr).Warn("failed to enqueue meeting minutes generation")
		}
		cancel()
	}
}

// reconcilePendingMeetingMinutesJobs retries frozen archives whose async
// generation job could not be published or whose worker acknowledgement was
// lost. Legacy archives (empty minutes_status) are converted on demand only and
// are intentionally not picked up here.
func (m *JanitorModel) reconcilePendingMeetingMinutesJobs() {
	if m.db == nil || m.js == nil || m.natsService == nil {
		return
	}
	cutoff := time.Now().UTC().Add(-minutesGeneratingRetryAfter)
	var documents []dbmodels.MeetingMinutes
	err := m.db.WithContext(m.ctx).
		Select("room_sid").
		Where("finished = ? AND minutes_content = ? AND minutes_status = ? AND (minutes_status_at IS NULL OR minutes_status_at < ?)",
			true, "", dbmodels.MinutesStatusGenerating, cutoff).
		Limit(50).Find(&documents).Error
	if err != nil {
		m.logger.WithError(err).Warn("failed to scan pending meeting minutes generation jobs")
		return
	}
	for _, doc := range documents {
		ctx, cancel := context.WithTimeout(m.ctx, 5*time.Second)
		err := scheduleMeetingMinutesJob(ctx, m.db, m.js, m.natsService, doc.RoomSID)
		cancel()
		if err != nil {
			m.logger.WithField("room_sid", doc.RoomSID).WithError(err).Warn("failed to re-enqueue meeting minutes generation")
		}
	}
}

func renderMinutesMarkdown(entries []dbmodels.MeetingMinutesEntry) string {
	if len(entries) == 0 {
		return ""
	}
	const clock = "15:04:05"
	var text strings.Builder
	text.WriteString("# 会议纪要\n")
	for _, entry := range entries {
		if entry.End != nil {
			fmt.Fprintf(&text, "\n## 小结 (%s–%s)\n\n%s\n", entry.At.UTC().Format(clock), entry.End.UTC().Format(clock), entry.Text)
		}
	}
	transcript := false
	for _, entry := range entries {
		if entry.End != nil {
			continue
		}
		if !transcript {
			text.WriteString("\n## 完整转写（UTC）\n\n")
			transcript = true
		}
		speaker := entry.SpeakerID
		if name := strings.TrimSpace(entry.SpeakerName); name != "" && name != speaker {
			speaker = name + "(" + speaker + ")"
		}
		fmt.Fprintf(&text, "[%s] %s: %s\n", entry.At.UTC().Format(clock), speaker, entry.Text)
	}
	return text.String()
}
