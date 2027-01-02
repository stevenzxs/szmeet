package models

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode"

	"github.com/google/uuid"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights/providers/bailian"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights/providers/management"
	insightsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/insights"
	"github.com/redis/go-redis/v9"
	"github.com/sirupsen/logrus"
)

var (
	ErrSummaryRoomChanged  = errors.New("meeting room session is no longer active")
	ErrSummaryNoTranscript = errors.New("no finalized transcript is available")
	ErrSummaryBusy         = errors.New("meeting summary generation is already in progress")
	ErrSummaryTooLarge     = errors.New("meeting transcript is too large to summarize")
	ErrSummaryTimeout      = errors.New("meeting summary generation timed out")
	ErrSummaryGeneration   = errors.New("meeting summary generation failed")
	ErrSummaryUnavailable  = errors.New("meeting summary is temporarily unavailable")
)

const (
	meetingSummaryTimeout = minutesSummaryTimeout
	meetingSummaryBusyTTL = meetingSummaryTimeout + 10*time.Second
)

var meetingSummaryUnlockScript = redis.NewScript(`
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`)

func (m meetingSnapshot) acquireSummaryRequest(ctx context.Context) (string, error) {
	token := uuid.NewString()
	acquired, err := m.redis.SetNX(ctx, m.key("busy"), token, meetingSummaryBusyTTL).Result()
	if err != nil {
		return "", err
	}
	if !acquired {
		return "", ErrSummaryBusy
	}
	return token, nil
}

func (m meetingSnapshot) releaseSummaryRequest(token string) {
	if token == "" || m.redis == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_ = meetingSummaryUnlockScript.Run(ctx, m.redis, []string{m.key("busy")}, token).Err()
}

func meetingSummaryDependencyError(ctx context.Context) error {
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		return ErrSummaryTimeout
	}
	if errors.Is(ctx.Err(), context.Canceled) {
		return context.Canceled
	}
	return ErrSummaryUnavailable
}

func validateMeetingSummaryFeatures(app *config.AppConfig, meta *plugnmeet.RoomMetadata) error {
	features := meta.GetRoomFeatures().GetInsightsFeatures()
	if meta.GetRoomFeatures().GetEndToEndEncryptionFeatures().GetEnabledSelfInsertEncryptionKey() || features == nil {
		return ErrMinutesForbidden
	}
	if app == nil || app.Insights == nil || !app.Insights.Enabled || !features.GetIsAllow() {
		return ErrMinutesForbidden
	}
	transcription := features.GetTranscriptionFeatures()
	ai := features.GetAiFeatures()
	summary := ai.GetMeetingSummarizationFeatures()
	if transcription == nil || !transcription.GetIsAllow() || ai == nil || !ai.GetIsAllow() || summary == nil || !summary.GetIsAllow() {
		return ErrMinutesForbidden
	}
	return nil
}

// GenerateMeetingSummary freezes one snapshot of finalized room-wide
// transcripts at request arrival and asks the configured meeting-summarizing
// provider for one consolidated Markdown document. Provider I/O never holds a
// resident room lock.
func (s *InsightsModel) GenerateMeetingSummary(ctx context.Context, roomID, sid string, tableID uint64) (string, error) {
	if s == nil || s.db == nil {
		return "", ErrSummaryUnavailable
	}
	// The admin switch is authoritative and must win even when live
	// dependencies are unavailable: a disabled deployment always reports
	// MEETING_NOTES_DISABLED instead of a transient dependency error.
	if IsMeetingNotesDisabled(ctx, s.db) {
		return "", ErrMeetingNotesDisabled
	}
	if s.rds == nil || s.natsService == nil || s.appConfig == nil || s.appConfig.Insights == nil {
		return "", ErrSummaryUnavailable
	}
	if s.logger == nil {
		s.logger = logrus.NewEntry(logrus.New())
	}
	if roomID == "" || sid == "" || tableID == 0 {
		return "", ErrSummaryRoomChanged
	}
	requestCtx, cancel := context.WithTimeout(ctx, meetingSummaryTimeout)
	defer cancel()

	archive := minutesArchive{db: s.db, roomID: roomID, tableID: tableID, sid: sid}
	snapshot := meetingSnapshot{archive: archive, redis: s.rds}

	// Freeze the admission cutoff before any network or provider I/O, so finals
	// accepted after the request can never enter this snapshot.
	cutoff, err := snapshot.fence(requestCtx, "")
	if err != nil {
		return "", meetingSummaryDependencyError(requestCtx)
	}

	info, meta, err := s.natsService.GetRoomInfoWithMetadata(roomID)
	if err != nil {
		return "", meetingSummaryDependencyError(requestCtx)
	}
	if info == nil || meta == nil || info.RoomId != roomID || info.RoomSid != sid || info.DbTableId != tableID ||
		!s.natsService.IsRoomStatusActive(info.Status) {
		return "", ErrSummaryRoomChanged
	}
	if err := validateMeetingSummaryFeatures(s.appConfig, meta); err != nil {
		return "", err
	}

	busyToken, err := snapshot.acquireSummaryRequest(requestCtx)
	if err != nil {
		if errors.Is(err, ErrSummaryBusy) {
			return "", ErrSummaryBusy
		}
		return "", meetingSummaryDependencyError(requestCtx)
	}
	defer snapshot.releaseSummaryRequest(busyToken)

	// Finals accepted at or before the cutoff may still be durably archiving.
	// Wait for them instead of silently omitting the tail of the meeting.
	if err := snapshot.waitForFinals(requestCtx, cutoff); err != nil {
		if errors.Is(requestCtx.Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) {
			return "", ErrSummaryTimeout
		}
		if errors.Is(requestCtx.Err(), context.Canceled) || errors.Is(err, context.Canceled) {
			return "", context.Canceled
		}
		return "", ErrSummaryUnavailable
	}

	capture, err := snapshot.transcriptCapture(requestCtx, cutoff)
	if err != nil {
		if errors.Is(requestCtx.Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) {
			return "", ErrSummaryTimeout
		}
		if errors.Is(requestCtx.Err(), context.Canceled) || errors.Is(err, context.Canceled) {
			return "", context.Canceled
		}
		return "", ErrSummaryUnavailable
	}
	if capture.normalizedInput == "" && !capture.overBudget {
		return "", ErrSummaryNoTranscript
	}

	// Extract entries for participant metadata (preserve existing behavior)
	entries, err := snapshot.transcriptSnapshot(requestCtx, cutoff)
	if err != nil {
		if errors.Is(requestCtx.Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) {
			return "", ErrSummaryTimeout
		}
		if errors.Is(requestCtx.Err(), context.Canceled) || errors.Is(err, context.Canceled) {
			return "", context.Canceled
		}
		return "", ErrSummaryUnavailable
	}

	metadata, err := buildInMeetingMinutesMetadata(requestCtx, s.db, meta, info, entries, s.natsService)
	if err != nil {
		if errors.Is(requestCtx.Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) {
			return "", ErrSummaryTimeout
		}
		if errors.Is(requestCtx.Err(), context.Canceled) {
			return "", context.Canceled
		}
		return "", ErrSummaryUnavailable
	}

	var extraction *insights.MeetingMinutesExtraction
	if !capture.overBudget && capture.normalizedInput != "" {
		extractor, err := s.prepareMeetingMinutesExtractor(requestCtx, tableID)
		if err != nil {
			if errors.Is(err, context.DeadlineExceeded) {
				return "", ErrSummaryTimeout
			}
			return "", meetingSummaryDependencyError(requestCtx)
		}
		extraction, err = extractor(requestCtx, capture.normalizedInput)
		if err != nil {
			return "", classifyMeetingSummaryError(requestCtx, err)
		}
	}
	content, err := renderMeetingMinutesDocument(meetingMinutesRenderInput{
		Topic:        metadata.Topic,
		StartAt:      metadata.StartAt,
		EndAt:        metadata.EndAt,
		Participants: metadata.Participants,
		Extraction:   extraction,
		Discussion:   capture.literalBodies,
		OverBudget:   capture.overBudget,
	})
	if err != nil {
		return "", classifyMeetingSummaryError(requestCtx, err)
	}
	content = strings.TrimSpace(content)
	if !meetingSummaryHasContent(content) {
		return "", ErrSummaryGeneration
	}
	return content, nil
}

func classifyMeetingSummaryError(ctx context.Context, err error) error {
	if err == nil {
		return nil
	}
	for _, known := range []error{ErrSummaryTimeout, ErrSummaryGeneration, ErrSummaryTooLarge, ErrSummaryBusy, ErrSummaryNoTranscript, ErrMinutesForbidden, ErrSummaryRoomChanged} {
		if errors.Is(err, known) {
			return known
		}
	}
	if errors.Is(ctx.Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) || isMeetingSummaryTimeout(err) {
		return ErrSummaryTimeout
	}
	if errors.Is(ctx.Err(), context.Canceled) || errors.Is(err, context.Canceled) {
		return context.Canceled
	}
	return ErrSummaryGeneration
}

func isMeetingSummaryTimeout(err error) bool {
	var timeout interface{ Timeout() bool }
	return errors.As(err, &timeout) && timeout.Timeout()
}

type meetingMinutesExtractor func(context.Context, string) (*insights.MeetingMinutesExtraction, error)

func (s *InsightsModel) prepareMeetingMinutesExtractor(ctx context.Context, meetingID uint64) (meetingMinutesExtractor, error) {
	account, service, err := s.appConfig.Insights.GetProviderAccountForService(insights.ServiceTypeMeetingSummarizing)
	if err != nil || service == nil {
		return nil, ErrSummaryUnavailable
	}
	account, providerType, err := s.applySystemSettingsCredentialsForService(ctx, service, account)
	if err != nil {
		return nil, err
	}
	if account == nil {
		return nil, ErrSummaryUnavailable
	}

	switch providerType {
	case config.ProviderManagementPlatform:
		minutesURL := account.GetOptionsString("minutes_url", "")
		if minutesURL == "" {
			return nil, ErrSummaryUnavailable
		}
		apiKey := account.Credentials.APIKey
		return func(ctx context.Context, text string) (*insights.MeetingMinutesExtraction, error) {
			result, err := management.GenerateMinutes(ctx, minutesURL, apiKey, int64(meetingID), text)
			if err != nil {
				return nil, err
			}
			return normalizeManagementMinutesResponse(result)
		}, nil

	default:
		model := service.GetOptionsString("summarize_model", "")
		if model == "" {
			return nil, ErrSummaryUnavailable
		}
		provider, err := insightsservice.NewProvider(&insightsservice.ProviderArgs{
			Ctx: s.ctx, ProviderType: providerType, ProviderAccount: account, ServiceConfig: service, Logger: s.logger, RDS: s.rds,
		})
		if err != nil {
			return nil, ErrSummaryUnavailable
		}
		return func(ctx context.Context, text string) (*insights.MeetingMinutesExtraction, error) {
			extraction, err := bailian.ExtractMeetingMinutes(ctx, provider, model, text)
			if err != nil {
				return nil, err
			}
			return normalizeMeetingMinutesExtraction(extraction)
		}, nil
	}
}

// prepareMeetingSummaryGenerator is kept as a thin compatibility wrapper for
// callers that only need the rendered Markdown without room metadata.
func (s *InsightsModel) prepareMeetingSummaryGenerator(ctx context.Context, meetingID uint64) (minutesSummarizer, error) {
	extractor, err := s.prepareMeetingMinutesExtractor(ctx, meetingID)
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, text string) (string, error) {
		extraction, err := extractor(ctx, text)
		if err != nil {
			return "", classifyMeetingSummaryError(ctx, err)
		}
		return renderMeetingMinutesDocument(meetingMinutesRenderInput{Extraction: extraction})
	}, nil
}

func renderBailianMeetingSummary(text string) (string, error) {
	extraction, err := insights.ParseMeetingMinutesExtraction(text)
	if err != nil {
		return "", ErrSummaryGeneration
	}
	normalized, err := normalizeMeetingMinutesExtraction(extraction)
	if err != nil {
		return "", ErrSummaryGeneration
	}
	return renderMeetingMinutesDocument(meetingMinutesRenderInput{Extraction: normalized})
}

func renderManagementMinutesMarkdown(result *management.MinutesResponse) (string, error) {
	extraction, err := normalizeManagementMinutesResponse(result)
	if err != nil {
		return "", ErrSummaryGeneration
	}
	return renderMeetingMinutesDocument(meetingMinutesRenderInput{Extraction: extraction})
}

func meetingSummaryHasContent(text string) bool {
	return strings.IndexFunc(text, func(r rune) bool { return unicode.IsLetter(r) || unicode.IsNumber(r) }) >= 0
}
