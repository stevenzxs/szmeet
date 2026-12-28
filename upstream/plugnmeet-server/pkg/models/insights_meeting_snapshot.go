package models

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	redisservice "github.com/mynaparrot/plugnmeet-server/pkg/services/redis"
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// One Redis operation orders admissions and request fences across replicas.
// Redis TIME is in exact microseconds at current epoch values. Advance past
// the last position even when two operations share a clock tick.
var meetingSnapshotFence = redis.NewScript(`
local t = redis.call('TIME')
local seq = tonumber(t[1]) * 1000000 + tonumber(t[2])
local last = tonumber(redis.call('GET', KEYS[1]) or '0')
if seq <= last then seq = last + 1 end
local value = string.format('%.0f', seq)
redis.call('SET', KEYS[1], value, 'EX', 604800)
if ARGV[1] ~= '' then
  redis.call('ZADD', KEYS[2], value, ARGV[1])
  redis.call('EXPIRE', KEYS[2], 604800)
end
return value
`)

type meetingSnapshot struct {
	archive minutesArchive
	redis   *redis.Client
}

func (m meetingSnapshot) key(suffix string) string {
	return fmt.Sprintf("%smeeting-summary:{%d:%s}:%s", redisservice.Prefix, m.archive.tableID, m.archive.sid, suffix)
}

func (m meetingSnapshot) fence(ctx context.Context, pending string) (int64, error) {
	return meetingSnapshotFence.Run(ctx, m.redis, []string{m.key("clock"), m.key("pending")}, pending).Int64()
}

func (s *InsightsModel) archiveSummaryFinal(ctx context.Context, archive minutesArchive, event insights.MinutesFinalEvent) error {
	entry := finalArchiveEntry(archive.sid, event)
	snapshot := meetingSnapshot{archive: archive, redis: s.rds}
	seq, err := snapshot.fence(ctx, entry.EntryKey)
	if err != nil {
		// Preserve history during a coordination outage, but do not treat an
		// unordered final as part of any whole-meeting snapshot.
		entry.AcceptedSeq = new(int64(-1))
		return errors.Join(err, archive.update(ctx, entry))
	}
	entry.AcceptedSeq = &seq
	if err := archive.update(ctx, entry); err != nil {
		// Leave the marker so requests cannot silently omit a failed write.
		return err
	}
	return snapshot.redis.ZRem(ctx, snapshot.key("pending"), entry.EntryKey).Err()
}

func (m meetingSnapshot) waitForFinals(ctx context.Context, cutoff int64) error {
	ticker := time.NewTicker(25 * time.Millisecond)
	defer ticker.Stop()
	for {
		keys, err := m.redis.ZRangeByScore(ctx, m.key("pending"), &redis.ZRangeBy{
			Min: "-inf", Max: fmt.Sprint(cutoff), Count: 100,
		}).Result()
		if err != nil || len(keys) == 0 {
			return err
		}
		// A writer may have committed and disconnected before clearing its
		// marker. The durable entries are authoritative in that case.
		var committed []string
		err = m.archive.db.WithContext(ctx).Model(&dbmodels.MeetingMinutesEntry{}).
			Where("room_sid = ? AND entry_key IN ? AND accepted_seq > 0 AND window_end IS NULL", m.archive.sid, keys).
			Pluck("entry_key", &committed).Error
		if err != nil {
			return err
		}
		if len(committed) > 0 {
			members := make([]any, len(committed))
			for i, key := range committed {
				members[i] = key
			}
			if err := m.redis.ZRem(ctx, m.key("pending"), members...).Err(); err != nil {
				return err
			}
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
		}
	}
}

// meetingSummaryMaxBytes bounds the provider prompt size. Larger snapshots are
// rejected with transcript_too_large instead of being silently truncated.
const meetingSummaryMaxBytes = 32 * 1024

type snapshotTranscriptEntry struct {
	At          time.Time
	SpeakerID   string
	SpeakerName string
	Text        string
}

func (m meetingSnapshot) transcript(ctx context.Context, cutoff int64) (string, error) {
	text, _, err := m.transcriptSnapshot(ctx, cutoff)
	return text, err
}

func (m meetingSnapshot) transcriptSnapshot(ctx context.Context, cutoff int64) (string, []snapshotTranscriptEntry, error) {
	var text strings.Builder
	var entries []snapshotTranscriptEntry
	query := m.archive.db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard}).
		Table((&dbmodels.MeetingMinutesEntry{}).TableName()+" AS e").
		Joins("JOIN "+(&dbmodels.MeetingMinutes{}).TableName()+" AS m ON m.room_sid = e.room_sid").
		Where("m.room_sid = ? AND m.room_id = ? AND m.room_table_id = ? AND e.window_end IS NULL", m.archive.sid, m.archive.roomID, m.archive.tableID).
		Where("e.accepted_seq IS NULL OR e.accepted_seq <= ?", cutoff).
		Order("e.event_at, e.id").Select("e.accepted_seq, e.event_at, e.speaker_id, e.speaker_name, e.body")
	rows, err := query.Rows()
	if err != nil {
		return "", nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var acceptedSeq *int64
		var eventAt time.Time
		var speakerID, speakerName, body string
		if err := rows.Scan(&acceptedSeq, &eventAt, &speakerID, &speakerName, &body); err != nil {
			return "", nil, err
		}
		if acceptedSeq != nil && *acceptedSeq < 0 {
			return "", nil, errors.New("unordered transcript entry")
		}
		body = strings.TrimSpace(body)
		if strings.IndexFunc(body, func(r rune) bool { return unicode.IsLetter(r) || unicode.IsNumber(r) }) < 0 {
			continue
		}
		if text.Len()+len(body) > meetingSummaryMaxBytes {
			return "", nil, ErrSummaryTooLarge
		}
		if text.Len() != 0 {
			text.WriteByte('\n')
		}
		if text.Len()+len(body) > meetingSummaryMaxBytes {
			return "", nil, ErrSummaryTooLarge
		}
		text.WriteString(body)
		entries = append(entries, snapshotTranscriptEntry{
			At: eventAt.UTC(), SpeakerID: speakerID, SpeakerName: speakerName, Text: body,
		})
	}
	if err := rows.Err(); err != nil {
		return "", nil, err
	}
	return text.String(), entries, nil
}
