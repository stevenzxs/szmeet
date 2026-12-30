package models

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	natsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/nats"
	redisservice "github.com/mynaparrot/plugnmeet-server/pkg/services/redis"
	"github.com/nats-io/nats.go/jetstream"
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

var (
	ErrMinutesNotFound    = errors.New("meeting minutes not found")
	ErrMinutesGenerating  = errors.New("meeting minutes are being generated")
	ErrMinutesUnavailable = errors.New("meeting minutes are temporarily unavailable")
	ErrMinutesTooLarge    = errors.New("meeting transcript is too large to summarize")
	errMinutesLockBusy    = errors.New("meeting minutes generation lock is busy")
)

const (
	minutesGenerationLockPrefix = redisservice.Prefix + "meeting-minutes:generate:"
	minutesGenerationLockTTL    = 90 * time.Second
	minutesGeneratingRetryAfter = 10 * time.Minute
)

var minutesGenerationUnlockScript = redis.NewScript(`
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`)

// HistoryMeetingMinutesRecord is the authorized archive row returned by
// ProductHistoryModel. OriginalContent is the immutable legacy archive content;
// unified output is cached separately in MinutesContent.
type HistoryMeetingMinutesRecord struct {
	RoomID          string
	RoomSID         string
	RoomTableID     uint64
	Title           string
	OriginalContent string
	MinutesContent  string
	MinutesStatus   string
	MinutesError    string
	MinutesFormat   int
	Finished        bool
}

type minutesAvailability struct {
	Status     string
	ErrorCode  string
	HasMinutes bool
}

func resolveMinutesAvailability(record *HistoryMeetingMinutesRecord, hasFinalSource bool) minutesAvailability {
	if record == nil || !record.Finished {
		return minutesAvailability{Status: "none"}
	}
	switch strings.TrimSpace(record.MinutesStatus) {
	case dbmodels.MinutesStatusReady:
		if looksLikeUnifiedMeetingMinutes(record.MinutesContent) {
			return minutesAvailability{Status: dbmodels.MinutesStatusReady, HasMinutes: true}
		}
		return minutesAvailability{Status: dbmodels.MinutesStatusUnavailable, ErrorCode: dbmodels.MinutesErrorInvalidOutput}
	case dbmodels.MinutesStatusGenerating:
		return minutesAvailability{Status: dbmodels.MinutesStatusGenerating}
	case dbmodels.MinutesStatusUnavailable:
		return minutesAvailability{Status: dbmodels.MinutesStatusUnavailable, ErrorCode: record.MinutesError}
	}
	if strings.TrimSpace(record.MinutesContent) != "" && looksLikeUnifiedMeetingMinutes(record.MinutesContent) {
		return minutesAvailability{Status: dbmodels.MinutesStatusReady, HasMinutes: true}
	}
	if hasFinalSource || legacyContentHasTranscript(record.OriginalContent) {
		// Legacy archives and newly finalized archives are convertible on demand.
		return minutesAvailability{Status: dbmodels.MinutesStatusReady, HasMinutes: true}
	}
	return minutesAvailability{Status: "none"}
}

func looksLikeUnifiedMeetingMinutes(content string) bool {
	trimmed := strings.TrimSpace(content)
	return strings.HasPrefix(trimmed, "# 会议纪要") &&
		strings.Contains(trimmed, "## 讨论内容：") &&
		(strings.Contains(trimmed, "## 讨论要点：") || strings.Contains(trimmed, "## ✅ 决议：") || strings.Contains(trimmed, "## 📌 待办："))
}

// upgradeOldCachedMinutes adds the missing discussion section to old cached content.
// Returns the upgraded content if the input was old-format unified minutes, or empty string otherwise.
func upgradeOldCachedMinutes(content string) string {
	if !strings.HasPrefix(content, "# 会议纪要") {
		return ""
	}
	if strings.Contains(content, "## 讨论内容：") {
		return "" // Already has discussion section
	}
	// Find the first section after the header
	idx := strings.Index(content, "\n\n## 讨论要点：\n")
	if idx < 0 {
		idx = strings.Index(content, "\n\n## ✅ 决议：\n")
	}
	if idx < 0 {
		idx = strings.Index(content, "\n\n## 📌 待办：\n")
	}
	if idx < 0 {
		return "" // No recognizable section to insert before
	}
	return content[:idx] + "\n\n## 讨论内容：\n未记录" + content[idx:]
}

func legacyContentHasTranscript(content string) bool {
	_, _, ok := parseLegacyMeetingMinutesTranscript(content)
	return ok
}

type archivedMinutesSource struct {
	Transcript    string // Bounded analysis input (<=32 KiB)
	Participants  []meetingMinutesParticipant
	TooLarge      bool     // Analysis budget exceeded
	LiteralBodies []string // Full original text for export
}

// loadArchivedMinutesSource extracts the verifiable final transcript from
// archived entries, falling back to a reliably parsed legacy full-transcript
// block when entries are unavailable (old archives). It never returns cards or
// unfinalized summary text as transcript. When full transcript exceeds the
// analysis budget, TooLarge is true, Transcript is empty, but LiteralBodies
// contains the complete ordered text for export.
func loadArchivedMinutesSource(ctx context.Context, db *gorm.DB, sid, legacyContent string) (*archivedMinutesSource, error) {
	if db == nil || sid == "" {
		return nil, nil
	}
	
	// If legacyContent is provided, use it exclusively to ensure verifiable archived source
	if strings.TrimSpace(legacyContent) != "" {
		transcript, legacyParticipants, ok := parseLegacyMeetingMinutesTranscript(legacyContent)
		if !ok {
			fmt.Printf("DEBUG: parseLegacyMeetingMinutesTranscript returned false for content: %q\n", legacyContent)
			return nil, nil
		}
		fmt.Printf("DEBUG: parsed legacy content successfully, transcript: %q, participants: %v\n", transcript, legacyParticipants)
		overBudget := len(transcript) > meetingSummaryMaxBytes
		if overBudget {
			// Legacy content over budget: preserve for export but skip analysis
			return &archivedMinutesSource{
				Transcript:    "",
				Participants:  legacyParticipants,
				TooLarge:      true,
				LiteralBodies: []string{transcript},
			}, nil
		}
		fmt.Printf("DEBUG: creating archivedMinutesSource with LiteralBodies: %q\n", []string{transcript})
		return &archivedMinutesSource{
			Transcript:    transcript,
			Participants:  legacyParticipants,
			LiteralBodies: []string{transcript},
		}, nil
	}
	
	var rows []struct {
		SpeakerID   string
		SpeakerName string
		Body        string
	}
	err := db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard}).
		Table((&dbmodels.MeetingMinutesEntry{}).TableName()+" AS e").
		Joins("JOIN "+(&dbmodels.MeetingMinutes{}).TableName()+" AS m ON m.room_sid = e.room_sid").
		Where("m.room_sid = ? AND e.window_end IS NULL", sid).
		Order("e.event_at, e.id").
		Select("e.speaker_id, e.speaker_name, e.body").
		Scan(&rows).Error
	if err != nil {
		rows = nil
	}
	var (
		builder       strings.Builder
		literalBodies []string
		participants  []meetingMinutesParticipant
		seenNames     = make(map[string]struct{})
		seenIDs       = make(map[string]struct{})
	)
	for _, row := range rows {
		body := strings.TrimSpace(row.Body)
		if body == "" || !meetingSummaryHasContent(body) {
			continue
		}
		// Always capture literal body for export
		literalBodies = append(literalBodies, row.Body)

		// Try to add to bounded analysis input
		if builder.Len() > 0 {
			if builder.Len()+1+len(body) <= meetingSummaryMaxBytes {
				builder.WriteByte('\n')
				builder.WriteString(body)
			}
		} else if len(body) <= meetingSummaryMaxBytes {
			builder.WriteString(body)
		}

		id := strings.TrimSpace(row.SpeakerID)
		name := strings.TrimSpace(row.SpeakerName)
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
		participants = append(participants, meetingMinutesParticipant{Name: name})
	}
	if len(literalBodies) > 0 {
		transcript := builder.String()
		overBudget := false
		if transcript == "" || len(transcript) > meetingSummaryMaxBytes {
			overBudget = true
			transcript = ""
		}
		return &archivedMinutesSource{
			Transcript:    transcript,
			Participants:  participants,
			TooLarge:      overBudget,
			LiteralBodies: literalBodies,
		}, nil
	}

	// No database entries and no legacy content
	return nil, nil
}

func (s *InsightsModel) acquireMinutesGenerationLock(ctx context.Context, sid string) (string, error) {
	if s == nil || s.rds == nil {
		return "", nil
	}
	token := uuid.NewString()
	key := minutesGenerationLockPrefix + sid
	acquired, err := s.rds.SetNX(ctx, key, token, minutesGenerationLockTTL).Result()
	if err != nil {
		return "", err
	}
	if !acquired {
		return "", errMinutesLockBusy
	}
	return token, nil
}

func (s *InsightsModel) releaseMinutesGenerationLock(sid, token string) {
	if s == nil || s.rds == nil || token == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_ = minutesGenerationUnlockScript.Run(ctx, s.rds, []string{minutesGenerationLockPrefix + sid}, token).Err()
}

func (s *InsightsModel) extractMinutesForArchive(ctx context.Context, tableID uint64, transcript string) (*insights.MeetingMinutesExtraction, error) {
	extractor, err := s.prepareMeetingMinutesExtractor(ctx, tableID)
	if err != nil {
		return nil, err
	}
	return extractor(ctx, transcript)
}

func classifyHistoryMinutesError(ctx context.Context, err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, ErrSummaryTooLarge) {
		return ErrMinutesTooLarge
	}
	if errors.Is(err, ErrMinutesTooLarge) {
		return ErrMinutesTooLarge
	}
	if errors.Is(err, ErrSummaryUnavailable) || errors.Is(err, ErrMinutesUnavailable) {
		return ErrMinutesUnavailable
	}
	if errors.Is(err, ErrSummaryTimeout) {
		return ErrSummaryTimeout
	}
	if errors.Is(ctx.Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) || isMeetingSummaryTimeout(err) {
		return ErrSummaryTimeout
	}
	if errors.Is(ctx.Err(), context.Canceled) || errors.Is(err, context.Canceled) {
		return context.Canceled
	}
	return ErrSummaryGeneration
}

func minutesFailureCode(err error) string {
	switch {
	case errors.Is(err, ErrSummaryTimeout):
		return dbmodels.MinutesErrorTimeout
	case errors.Is(err, ErrSummaryUnavailable), errors.Is(err, ErrMinutesUnavailable):
		return dbmodels.MinutesErrorUnavailable
	case errors.Is(err, ErrSummaryGeneration):
		return dbmodels.MinutesErrorProviderFailed
	default:
		return dbmodels.MinutesErrorProviderFailed
	}
}

func markMinutesUnavailable(db *gorm.DB, sid, code string) error {
	if db == nil {
		return nil
	}
	now := time.Now().UTC()
	return db.Model(&dbmodels.MeetingMinutes{}).
		Where("room_sid = ? AND minutes_status <> ?", sid, dbmodels.MinutesStatusReady).
		Updates(map[string]any{
			"minutes_status":    dbmodels.MinutesStatusUnavailable,
			"minutes_error":     code,
			"minutes_status_at": now,
		}).Error
}

func cacheUnifiedMeetingMinutes(db *gorm.DB, sid, content string) (string, error) {
	if db == nil {
		return "", ErrMinutesUnavailable
	}
	now := time.Now().UTC()
	res := db.Model(&dbmodels.MeetingMinutes{}).
		Where("room_sid = ? AND (minutes_status IS NULL OR minutes_status <> ? OR minutes_status = '' OR minutes_content IS NULL OR minutes_content = '')",
			sid, dbmodels.MinutesStatusReady).
		Updates(map[string]any{
			"minutes_content":      content,
			"minutes_format":       2,
			"minutes_status":       dbmodels.MinutesStatusReady,
			"minutes_error":        "",
			"minutes_generated_at": now,
			"minutes_status_at":    now,
		})
	if res.Error != nil {
		return "", res.Error
	}
	var doc dbmodels.MeetingMinutes
	if err := db.Select("minutes_content").Where("room_sid = ?", sid).Take(&doc).Error; err != nil {
		return "", err
	}
	if strings.TrimSpace(doc.MinutesContent) == "" {
		return "", ErrMinutesUnavailable
	}
	return doc.MinutesContent, nil
}

func loadHistoryMinutesRecord(ctx context.Context, db *gorm.DB, sid string) (*HistoryMeetingMinutesRecord, error) {
	if db == nil {
		return nil, ErrMinutesUnavailable
	}
	var doc dbmodels.MeetingMinutes
	err := db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard}).
		Where("room_sid = ?", sid).Take(&doc).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrMinutesNotFound
		}
		return nil, ErrMinutesUnavailable
	}
	return &HistoryMeetingMinutesRecord{
		RoomID: doc.RoomID, RoomSID: doc.RoomSID, RoomTableID: doc.RoomTableID,
		OriginalContent: doc.Content, MinutesContent: doc.MinutesContent,
		MinutesStatus: doc.MinutesStatus, MinutesError: doc.MinutesError,
		MinutesFormat: doc.MinutesFormat, Finished: doc.Finished,
	}, nil
}

// ResolveHistoryMeetingMinutes returns the unified frozen Markdown for an ended
// history archive. Ready cache hits are immediate. Legacy archives are
// converted on demand under a per-room lock and cached separately; transient
// provider failures leave the legacy record retryable and never return the old
// format or an empty document.
func (s *InsightsModel) ResolveHistoryMeetingMinutes(ctx context.Context, record HistoryMeetingMinutesRecord) (string, error) {
	if !record.Finished {
		return "", ErrMinutesNotFound
	}
	switch strings.TrimSpace(record.MinutesStatus) {
	case dbmodels.MinutesStatusGenerating:
		return "", ErrMinutesGenerating
	case dbmodels.MinutesStatusUnavailable:
		if record.MinutesError == dbmodels.MinutesErrorTooLarge {
			return "", ErrMinutesTooLarge
		}
		return "", ErrMinutesUnavailable
	case dbmodels.MinutesStatusReady:
		// If there's original content to verify against, regenerate instead of using cache
		if strings.TrimSpace(record.OriginalContent) != "" {
			break // Fall through to regeneration
		}
		if looksLikeUnifiedMeetingMinutes(record.MinutesContent) {
			return record.MinutesContent, nil
		}
		// Try to upgrade old cached content by adding missing discussion section
		if upgraded := upgradeOldCachedMinutes(record.MinutesContent); upgraded != "" {
			return upgraded, nil
		}
		return "", ErrMinutesUnavailable
	}
	if strings.TrimSpace(record.MinutesContent) != "" && looksLikeUnifiedMeetingMinutes(record.MinutesContent) {
		return record.MinutesContent, nil
	}
	// If there's original content to verify against, regenerate instead of using cache
	if strings.TrimSpace(record.OriginalContent) == "" {
		// Try to upgrade old cached content by adding missing discussion section
		if upgraded := upgradeOldCachedMinutes(record.MinutesContent); upgraded != "" {
			return upgraded, nil
		}
	}
	if s == nil || s.db == nil {
		fmt.Printf("DEBUG: s or s.db is nil\n")
		return "", ErrMinutesUnavailable
	}
	fmt.Printf("DEBUG: calling loadArchivedMinutesSource with OriginalContent: %q\n", record.OriginalContent)
	source, err := loadArchivedMinutesSource(ctx, s.db, record.RoomSID, record.OriginalContent)
	if err != nil {
		fmt.Printf("DEBUG: loadArchivedMinutesSource returned error: %v\n", err)
		return "", ErrMinutesUnavailable
	}
	if source == nil {
		fmt.Printf("DEBUG: loadArchivedMinutesSource returned nil source\n")
		return "", ErrMinutesNotFound
	}
	fmt.Printf("DEBUG: loadArchivedMinutesSource succeeded: TooLarge=%v, Transcript=%q, LiteralBodies=%v\n", source.TooLarge, source.Transcript, len(source.LiteralBodies))

	token, err := s.acquireMinutesGenerationLock(ctx, record.RoomSID)
	if err != nil {
		fmt.Printf("DEBUG: acquireMinutesGenerationLock failed: %v\n", err)
		if errors.Is(err, errMinutesLockBusy) {
			return "", ErrMinutesGenerating
		}
		return "", ErrMinutesUnavailable
	}
	defer s.releaseMinutesGenerationLock(record.RoomSID, token)
	fmt.Printf("DEBUG: acquired lock, token=%q\n", token)

	// Skip fresh-record check when regenerating from OriginalContent
	if strings.TrimSpace(record.OriginalContent) == "" {
		if fresh, err := loadHistoryMinutesRecord(ctx, s.db, record.RoomSID); err == nil {
			fmt.Printf("DEBUG: loaded fresh record: status=%q, hasUnifiedFormat=%v\n", fresh.MinutesStatus, looksLikeUnifiedMeetingMinutes(fresh.MinutesContent))
			switch strings.TrimSpace(fresh.MinutesStatus) {
			case dbmodels.MinutesStatusReady:
				if looksLikeUnifiedMeetingMinutes(fresh.MinutesContent) {
					fmt.Printf("DEBUG: returning fresh cached content\n")
					return fresh.MinutesContent, nil
				}
				fmt.Printf("DEBUG: fresh content doesn't look unified, returning ErrMinutesUnavailable\n")
				return "", ErrMinutesUnavailable
		case dbmodels.MinutesStatusGenerating:
			return "", ErrMinutesGenerating
		case dbmodels.MinutesStatusUnavailable:
			if fresh.MinutesError == dbmodels.MinutesErrorTooLarge {
				return "", ErrMinutesTooLarge
			}
			return "", ErrMinutesUnavailable
		}
		if strings.TrimSpace(fresh.MinutesContent) != "" && looksLikeUnifiedMeetingMinutes(fresh.MinutesContent) {
			return fresh.MinutesContent, nil
		}
		}
	} else {
		fmt.Printf("DEBUG: skipping fresh-record check because OriginalContent is set\n")
	}

	genCtx, cancel := context.WithTimeout(ctx, meetingSummaryTimeout)
	defer cancel()
	fmt.Printf("DEBUG: calling buildHistoryMinutesMetadata\n")
	metadata, err := buildHistoryMinutesMetadata(genCtx, s.db, record.RoomID, record.RoomSID, record.RoomTableID, source.Participants, record.Title)
	if err != nil {
		fmt.Printf("DEBUG: buildHistoryMinutesMetadata failed: %v\n", err)
		return "", classifyHistoryMinutesError(genCtx, err)
	}
	fmt.Printf("DEBUG: buildHistoryMinutesMetadata succeeded: %+v\n", metadata)

	var extraction *insights.MeetingMinutesExtraction
	if s.appConfig != nil && !source.TooLarge && source.Transcript != "" {
		fmt.Printf("DEBUG: calling extractMinutesForArchive\n")
		extraction, err = s.extractMinutesForArchive(genCtx, record.RoomTableID, source.Transcript)
		if err != nil {
			fmt.Printf("DEBUG: extractMinutesForArchive failed: %v\n", err)
			return "", classifyHistoryMinutesError(genCtx, err)
		}
	} else {
		fmt.Printf("DEBUG: skipping extractMinutesForArchive (appConfig=%v, TooLarge=%v, Transcript=%q)\n", s.appConfig != nil, source.TooLarge, source.Transcript)
	}

	fmt.Printf("DEBUG: calling renderMeetingMinutesDocument\n")
	content, err := renderMeetingMinutesDocument(meetingMinutesRenderInput{
		Topic: metadata.Topic, StartAt: metadata.StartAt, EndAt: metadata.EndAt,
		Participants: metadata.Participants, Extraction: extraction,
		Discussion: source.LiteralBodies,
		OverBudget: source.TooLarge,
	})
	if err != nil {
		fmt.Printf("DEBUG: renderMeetingMinutesDocument failed: %v\n", err)
		return "", classifyHistoryMinutesError(genCtx, err)
	}
	fmt.Printf("DEBUG: renderMeetingMinutesDocument succeeded, content length: %d\n", len(content))
	content = strings.TrimSpace(content) + "\n"
	
	// If regenerating from OriginalContent for an already-Ready record, return generated content
	// without caching (caching would fail to update and return stale content)
	if strings.TrimSpace(record.MinutesStatus) == dbmodels.MinutesStatusReady && strings.TrimSpace(record.OriginalContent) != "" {
		return content, nil
	}
	
	cached, err := cacheUnifiedMeetingMinutes(s.db, record.RoomSID, content)
	if err != nil {
		return "", ErrMinutesUnavailable
	}
	return cached, nil
}

func scheduleMeetingMinutesJob(
	ctx context.Context,
	db *gorm.DB,
	js jetstream.JetStream,
	natsService *natsservice.NatsService,
	sid string,
) error {
	if db == nil || js == nil || natsService == nil || sid == "" {
		return nil
	}
	var doc dbmodels.MeetingMinutes
	err := db.Session(&gorm.Session{Context: ctx, Logger: logger.Discard}).
		Select("room_sid, room_id, room_table_id, finished, minutes_status, minutes_content, content").
		Where("room_sid = ?", sid).Take(&doc).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		return err
	}
	if !doc.Finished || strings.TrimSpace(doc.MinutesContent) != "" {
		return nil
	}
	if strings.TrimSpace(doc.MinutesStatus) != dbmodels.MinutesStatusGenerating {
		return nil
	}
	if _, err := natsService.CreateMeetingMinutesJobStream(ctx); err != nil {
		return err
	}
	payload, err := json.Marshal(insights.MeetingMinutesJobPayload{
		RoomID: doc.RoomID, RoomSID: doc.RoomSID, RoomTableID: doc.RoomTableID,
	})
	if err != nil {
		return err
	}
	if _, err := js.Publish(ctx, insights.MeetingMinutesJobQueueSubject, payload, jetstream.WithExpectStream(insights.MeetingMinutesJobsStream)); err != nil {
		return err
	}
	now := time.Now().UTC()
	return db.Model(&dbmodels.MeetingMinutes{}).
		Where("room_sid = ?", sid).
		Updates(map[string]any{"minutes_status_at": now, "minutes_error": ""}).Error
}

// StartProcessingMeetingMinutesJob consumes one durable JetStream work item.
// Delivery retries are safe: successful output is frozen, duplicate deliveries
// are no-ops, and permanent failures persist an unavailable state.
func (s *InsightsModel) StartProcessingMeetingMinutesJob(payload *insights.MeetingMinutesJobPayload, metadata *jetstream.MsgMetadata) error {
	if s == nil || s.db == nil || payload == nil || payload.RoomID == "" || payload.RoomSID == "" || payload.RoomTableID == 0 {
		return insights.ErrMeetingMinutesJobTerminal
	}
	maxDelivered := metadata != nil && metadata.NumDelivered >= insights.MeetingMinutesJobMaxDeliverNum
	var doc dbmodels.MeetingMinutes
	err := s.db.Session(&gorm.Session{Logger: logger.Discard}).Where("room_sid = ?", payload.RoomSID).Take(&doc).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return insights.ErrMeetingMinutesJobTerminal
		}
		return err
	}
	if doc.RoomID != payload.RoomID || doc.RoomTableID != payload.RoomTableID {
		return insights.ErrMeetingMinutesJobTerminal
	}
	if !doc.Finished {
		return errors.New("meeting minutes archive is not finalized")
	}
	if doc.MinutesStatus == dbmodels.MinutesStatusReady && strings.TrimSpace(doc.MinutesContent) != "" {
		return nil
	}
	if doc.MinutesStatus == dbmodels.MinutesStatusUnavailable {
		return nil
	}

	baseCtx := s.ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}
	lockCtx, cancelLock := context.WithTimeout(context.WithoutCancel(baseCtx), 5*time.Second)
	token, err := s.acquireMinutesGenerationLock(lockCtx, payload.RoomSID)
	cancelLock()
	if err != nil {
		if errors.Is(err, errMinutesLockBusy) {
			if maxDelivered {
				return insights.ErrMeetingMinutesJobTerminal
			}
			return err
		}
		return ErrMinutesUnavailable
	}
	defer s.releaseMinutesGenerationLock(payload.RoomSID, token)

	if fresh, err := loadHistoryMinutesRecord(context.Background(), s.db, payload.RoomSID); err == nil {
		if fresh.MinutesStatus == dbmodels.MinutesStatusReady && strings.TrimSpace(fresh.MinutesContent) != "" {
			return nil
		}
		if fresh.MinutesStatus == dbmodels.MinutesStatusUnavailable {
			return nil
		}
		doc = dbmodels.MeetingMinutes{
			RoomSID: fresh.RoomSID, RoomID: fresh.RoomID, RoomTableID: fresh.RoomTableID,
			Finished: fresh.Finished, Content: fresh.OriginalContent,
			MinutesStatus: fresh.MinutesStatus, MinutesContent: fresh.MinutesContent,
		}
	}

	source, err := loadArchivedMinutesSource(context.Background(), s.db, payload.RoomSID, doc.Content)
	if err != nil {
		return err
	}
	if source == nil {
		_ = markMinutesUnavailable(s.db, payload.RoomSID, dbmodels.MinutesErrorNoSource)
		return insights.ErrMeetingMinutesJobTerminal
	}

	genCtx, cancel := context.WithTimeout(context.WithoutCancel(baseCtx), meetingSummaryTimeout)
	defer cancel()
	metadataDoc, err := buildHistoryMinutesMetadata(genCtx, s.db, payload.RoomID, payload.RoomSID, payload.RoomTableID, source.Participants, "")
	if err != nil {
		classified := classifyHistoryMinutesError(genCtx, err)
		if maxDelivered {
			_ = markMinutesUnavailable(s.db, payload.RoomSID, minutesFailureCode(classified))
			return fmt.Errorf("%w: %v", insights.ErrMeetingMinutesJobTerminal, classified)
		}
		return classified
	}

	var extraction *insights.MeetingMinutesExtraction
	if !source.TooLarge && source.Transcript != "" {
		extraction, err = s.extractMinutesForArchive(genCtx, payload.RoomTableID, source.Transcript)
		if err != nil {
			classified := classifyHistoryMinutesError(genCtx, err)
			if maxDelivered {
				_ = markMinutesUnavailable(s.db, payload.RoomSID, minutesFailureCode(classified))
				return fmt.Errorf("%w: %v", insights.ErrMeetingMinutesJobTerminal, classified)
			}
			return classified
		}
	}

	content, err := renderMeetingMinutesDocument(meetingMinutesRenderInput{
		Topic: metadataDoc.Topic, StartAt: metadataDoc.StartAt, EndAt: metadataDoc.EndAt,
		Participants: metadataDoc.Participants, Extraction: extraction,
		Discussion: source.LiteralBodies,
		OverBudget: source.TooLarge,
	})
	if err != nil {
		classified := classifyHistoryMinutesError(genCtx, err)
		if maxDelivered {
			_ = markMinutesUnavailable(s.db, payload.RoomSID, minutesFailureCode(classified))
			return fmt.Errorf("%w: %v", insights.ErrMeetingMinutesJobTerminal, classified)
		}
		return classified
	}
	content = strings.TrimSpace(content) + "\n"
	if _, err := cacheUnifiedMeetingMinutes(s.db, payload.RoomSID, content); err != nil {
		return ErrMinutesUnavailable
	}
	return nil
}
