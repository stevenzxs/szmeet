package models

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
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
	meetingSummaryTitle   = "# 会议纪要"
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
	if s == nil || s.db == nil || s.rds == nil || s.natsService == nil || s.appConfig == nil || s.appConfig.Insights == nil {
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

	transcript, err := snapshot.transcript(requestCtx, cutoff)
	if err != nil {
		if errors.Is(err, ErrSummaryTooLarge) {
			return "", ErrSummaryTooLarge
		}
		if errors.Is(requestCtx.Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) {
			return "", ErrSummaryTimeout
		}
		if errors.Is(requestCtx.Err(), context.Canceled) || errors.Is(err, context.Canceled) {
			return "", context.Canceled
		}
		return "", ErrSummaryUnavailable
	}
	if strings.TrimSpace(transcript) == "" {
		return "", ErrSummaryNoTranscript
	}

	generator, err := s.prepareMeetingSummaryGenerator(requestCtx, tableID)
	if err != nil {
		if errors.Is(requestCtx.Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) {
			return "", ErrSummaryTimeout
		}
		if errors.Is(requestCtx.Err(), context.Canceled) {
			return "", context.Canceled
		}
		return "", ErrSummaryUnavailable
	}
	content, err := generator(requestCtx, transcript)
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

func (s *InsightsModel) prepareMeetingSummaryGenerator(ctx context.Context, meetingID uint64) (minutesSummarizer, error) {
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
		return func(ctx context.Context, text string) (string, error) {
			result, err := management.GenerateMinutes(ctx, minutesURL, apiKey, int64(meetingID), text)
			if err != nil {
				return "", classifyMeetingSummaryError(ctx, err)
			}
			return renderManagementMinutesMarkdown(result)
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
		return func(ctx context.Context, text string) (string, error) {
			summary, err := bailian.SummarizeMeetingMarkdown(ctx, provider, model, text)
			if err != nil {
				return "", classifyMeetingSummaryError(ctx, err)
			}
			return renderBailianMeetingSummary(summary)
		}, nil
	}
}

func renderBailianMeetingSummary(text string) (string, error) {
	text = strings.TrimSpace(normalizeMeetingSummaryText(text))
	if !meetingSummaryHasContent(text) {
		return "", ErrSummaryGeneration
	}
	body := strings.TrimSpace(demoteLevelOneHeadings(stripLeadingLevelOneHeading(text)))
	if !meetingSummaryHasContent(body) {
		return "", ErrSummaryGeneration
	}
	return meetingSummaryTitle + "\n\n" + body, nil
}

func renderManagementMinutesMarkdown(result *management.MinutesResponse) (string, error) {
	if result == nil || result.Minutes == nil {
		return "", ErrSummaryGeneration
	}
	minutes := result.Minutes
	title := normalizeMeetingSummaryTitle(minutes.Title)
	summary := normalizeMeetingSummaryBody(minutes.Summary)
	decisions := normalizeMeetingSummaryBody(minutes.Decisions)
	risks := normalizeMeetingSummaryBody(minutes.Risks)
	todos := normalizeMeetingSummaryBody(formatMeetingMinutesTodos(result.Todos))
	if !meetingSummaryHasContent(title) {
		return "", ErrSummaryGeneration
	}
	if !meetingSummaryHasContent(summary + " " + decisions + " " + risks + " " + todos) {
		return "", ErrSummaryGeneration
	}

	var out strings.Builder
	fmt.Fprintf(&out, "%s\n", meetingSummaryTitle)
	writeMeetingSummarySection(&out, "会议总结", summary)
	writeMeetingSummarySection(&out, "关键决定", decisions)
	writeMeetingSummarySection(&out, "风险与待确认", risks)
	if todos != "" {
		fmt.Fprintf(&out, "\n## 待办事项\n\n%s\n", todos)
	}
	return strings.TrimSpace(out.String()) + "\n", nil
}

func normalizeMeetingSummaryTitle(title string) string {
	return strings.Join(strings.Fields(strings.TrimSpace(title)), " ")
}

// The in-meeting summary download always keeps one fixed top-level heading.
// Provider output is normalized so another H1 cannot appear in the document.
func normalizeMeetingSummaryText(text string) string {
	text = strings.ReplaceAll(text, "\r\n", "\n")
	return strings.ReplaceAll(text, "\r", "\n")
}

func levelOneHeadingContent(line string) (string, bool) {
	trimmed := strings.TrimSpace(line)
	if !strings.HasPrefix(trimmed, "#") || strings.HasPrefix(trimmed, "##") {
		return "", false
	}
	if len(trimmed) == 1 || (trimmed[1] != ' ' && trimmed[1] != '\t') {
		return "", false
	}
	return strings.TrimSpace(trimmed[2:]), true
}

func stripLeadingLevelOneHeading(text string) string {
	lines := strings.Split(text, "\n")
	first := 0
	for first < len(lines) && strings.TrimSpace(lines[first]) == "" {
		first++
	}
	if first >= len(lines) {
		return ""
	}
	if _, ok := levelOneHeadingContent(lines[first]); !ok {
		return text
	}
	rest := lines[first+1:]
	for len(rest) > 0 && strings.TrimSpace(rest[0]) == "" {
		rest = rest[1:]
	}
	return strings.Join(rest, "\n")
}

func demoteLevelOneHeadings(text string) string {
	text = normalizeMeetingSummaryText(text)
	lines := strings.Split(text, "\n")
	inFence := false
	for i, line := range lines {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "```") || strings.HasPrefix(trimmed, "~~~") {
			inFence = !inFence
			continue
		}
		if inFence {
			continue
		}
		if content, ok := levelOneHeadingContent(line); ok {
			if content == "" {
				lines[i] = "##"
			} else {
				lines[i] = "## " + content
			}
		}
	}
	return strings.Join(lines, "\n")
}

func normalizeMeetingSummaryBody(text string) string {
	text = strings.TrimSpace(normalizeMeetingSummaryText(text))
	if text == "" {
		return ""
	}
	return strings.TrimSpace(demoteLevelOneHeadings(text))
}

func writeMeetingSummarySection(out *strings.Builder, heading, content string) {
	if !meetingSummaryHasContent(content) {
		return
	}
	fmt.Fprintf(out, "\n## %s\n\n%s\n", heading, strings.TrimSpace(content))
}

func formatMeetingMinutesTodos(raw json.RawMessage) string {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || bytes.Equal(raw, []byte("null")) {
		return ""
	}
	var items []json.RawMessage
	if err := json.Unmarshal(raw, &items); err != nil {
		return ""
	}
	lines := make([]string, 0, len(items))
	for _, item := range items {
		var todo struct {
			Content  string `json:"content"`
			Owner    string `json:"owner"`
			Due      string `json:"due"`
			Priority int    `json:"priority"`
		}
		if err := json.Unmarshal(item, &todo); err != nil {
			continue
		}
		content := strings.TrimSpace(todo.Content)
		if content == "" {
			continue
		}
		meta := make([]string, 0, 2)
		if owner := strings.TrimSpace(todo.Owner); owner != "" {
			meta = append(meta, "负责人："+owner)
		}
		if due := strings.TrimSpace(todo.Due); due != "" {
			meta = append(meta, "截止："+due)
		}
		line := "- " + content
		if len(meta) > 0 {
			line += "（" + strings.Join(meta, "，") + "）"
		}
		lines = append(lines, line)
	}
	return strings.Join(lines, "\n")
}

func meetingSummaryHasContent(text string) bool {
	return strings.IndexFunc(text, func(r rune) bool { return unicode.IsLetter(r) || unicode.IsNumber(r) }) >= 0
}
