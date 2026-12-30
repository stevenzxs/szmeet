package models

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights/providers/management"
)

const meetingMinutesMissingValue = "未记录"

type meetingMinutesParticipant struct {
	Name string
	Role string
}

type meetingMinutesRenderInput struct {
	Topic                string
	StartAt              *time.Time
	EndAt                *time.Time
	Participants         []meetingMinutesParticipant
	Extraction           *insights.MeetingMinutesExtraction
	Discussion           []string
	UnverifiedDiscussion bool
	OverBudget           bool
}

func cleanMeetingMinutesText(text string) string {
	text = strings.ReplaceAll(text, "\r\n", "\n")
	text = strings.ReplaceAll(text, "\r", "\n")
	return strings.Join(strings.Fields(text), " ")
}

func stripMeetingMinutesListMarker(text string) string {
	text = strings.TrimSpace(text)
	for _, prefix := range []string{"- ", "* ", "• ", "· "} {
		if strings.HasPrefix(text, prefix) {
			return strings.TrimSpace(strings.TrimPrefix(text, prefix))
		}
	}
	if len(text) > 2 && text[0] >= '0' && text[0] <= '9' {
		i := 0
		for i < len(text) && text[i] >= '0' && text[i] <= '9' {
			i++
		}
		if i < len(text) && (text[i] == '.' || text[i] == ')') {
			rest := strings.TrimSpace(text[i+1:])
			if rest != "" {
				return rest
			}
		} else if strings.HasPrefix(text[i:], "、") {
			rest := strings.TrimSpace(strings.TrimPrefix(text[i:], "、"))
			if rest != "" {
				return rest
			}
		}
	}
	return text
}

func normalizeMeetingMinutesItem(text string) string {
	text = stripMeetingMinutesListMarker(cleanMeetingMinutesText(text))
	if text == "" || !meetingSummaryHasContent(text) {
		return ""
	}
	return text
}

func normalizeMeetingMinutesList(items []string) []string {
	out := make([]string, 0, len(items))
	seen := make(map[string]struct{}, len(items))
	for _, raw := range items {
		item := normalizeMeetingMinutesItem(raw)
		if item == "" {
			continue
		}
		if _, ok := seen[item]; ok {
			continue
		}
		seen[item] = struct{}{}
		out = append(out, item)
	}
	return out
}

func validMeetingMinutesDate(raw string) bool {
	if len(raw) != 10 {
		return false
	}
	parsed, err := time.Parse("2006-01-02", raw)
	return err == nil && parsed.Format("2006-01-02") == raw
}

func normalizeMeetingMinutesTodos(todos []insights.MeetingMinutesTodo) []insights.MeetingMinutesTodo {
	out := make([]insights.MeetingMinutesTodo, 0, len(todos))
	index := make(map[string]int, len(todos))
	for _, raw := range todos {
		content := normalizeMeetingMinutesItem(raw.Content)
		if content == "" {
			continue
		}
		owner := cleanMeetingMinutesText(raw.Owner)
		due := cleanMeetingMinutesText(raw.Due)
		if !validMeetingMinutesDate(due) {
			due = ""
		}
		if pos, ok := index[content]; ok {
			if out[pos].Owner == "" && owner != "" {
				out[pos].Owner = owner
			}
			if out[pos].Due == "" && due != "" {
				out[pos].Due = due
			}
			continue
		}
		index[content] = len(out)
		out = append(out, insights.MeetingMinutesTodo{Content: content, Owner: owner, Due: due})
	}
	return out
}

func meetingMinutesExtractionHasContent(ext *insights.MeetingMinutesExtraction) bool {
	if ext == nil {
		return false
	}
	for _, list := range [][]string{ext.DiscussionPoints, ext.Decisions, ext.FollowUpQuestions} {
		for _, item := range list {
			if meetingSummaryHasContent(item) {
				return true
			}
		}
	}
	for _, todo := range ext.Todos {
		if meetingSummaryHasContent(todo.Content) {
			return true
		}
	}
	return meetingSummaryHasContent(ext.NextMeeting.Time) || meetingSummaryHasContent(ext.NextMeeting.Agenda)
}

// normalizeMeetingMinutesExtraction enforces strict section separation:
// discussion points never duplicate decisions/todos/follow-up questions, and
// follow-up questions never duplicate decisions/todos. Dates are accepted only
// as explicit calendar dates, never inferred from relative phrases.
func normalizeMeetingMinutesExtraction(ext *insights.MeetingMinutesExtraction) (*insights.MeetingMinutesExtraction, error) {
	if ext == nil {
		return nil, ErrSummaryGeneration
	}
	decisions := normalizeMeetingMinutesList(ext.Decisions)
	todos := normalizeMeetingMinutesTodos(ext.Todos)
	followUps := normalizeMeetingMinutesList(ext.FollowUpQuestions)
	discussion := normalizeMeetingMinutesList(ext.DiscussionPoints)

	decisionSet := make(map[string]struct{}, len(decisions))
	for _, item := range decisions {
		decisionSet[item] = struct{}{}
	}
	filteredTodos := make([]insights.MeetingMinutesTodo, 0, len(todos))
	for _, todo := range todos {
		if _, decided := decisionSet[todo.Content]; decided {
			continue
		}
		filteredTodos = append(filteredTodos, todo)
	}
	todos = filteredTodos

	decisionOrTodo := make(map[string]struct{}, len(decisions)+len(todos))
	for item := range decisionSet {
		decisionOrTodo[item] = struct{}{}
	}
	for _, todo := range todos {
		decisionOrTodo[todo.Content] = struct{}{}
	}
	filteredDiscussion := make([]string, 0, len(discussion))
	for _, item := range discussion {
		if _, used := decisionOrTodo[item]; used {
			continue
		}
		if containsString(followUps, item) {
			continue
		}
		filteredDiscussion = append(filteredDiscussion, item)
	}
	filteredFollowUps := make([]string, 0, len(followUps))
	for _, item := range followUps {
		if _, used := decisionOrTodo[item]; used {
			continue
		}
		filteredFollowUps = append(filteredFollowUps, item)
	}

	out := &insights.MeetingMinutesExtraction{
		DiscussionPoints:  filteredDiscussion,
		Decisions:         decisions,
		Todos:             todos,
		FollowUpQuestions: filteredFollowUps,
		NextMeeting: insights.MeetingMinutesNextMeeting{
			Time:   cleanMeetingMinutesText(ext.NextMeeting.Time),
			Agenda: cleanMeetingMinutesText(ext.NextMeeting.Agenda),
		},
	}
	if !meetingMinutesExtractionHasContent(out) {
		return nil, ErrSummaryGeneration
	}
	return out, nil
}

func containsString(items []string, target string) bool {
	for _, item := range items {
		if item == target {
			return true
		}
	}
	return false
}

func formatMeetingMinutesParticipants(participants []meetingMinutesParticipant) string {
	order := make([]string, 0, len(participants))
	roles := make(map[string]string, len(participants))
	for _, participant := range participants {
		name := cleanMeetingMinutesText(participant.Name)
		if name == "" {
			continue
		}
		role := cleanMeetingMinutesText(participant.Role)
		existing, ok := roles[name]
		if !ok {
			order = append(order, name)
			roles[name] = role
			continue
		}
		if existing == "" && role != "" {
			roles[name] = role
		}
	}
	if len(order) == 0 {
		return meetingMinutesMissingValue
	}
	parts := make([]string, 0, len(order))
	for _, name := range order {
		if role := roles[name]; role != "" {
			parts = append(parts, name+"（"+role+"）")
		} else {
			parts = append(parts, name)
		}
	}
	return strings.Join(parts, "、")
}

func formatMeetingMinutesTime(start, end *time.Time) string {
	if start != nil && start.IsZero() {
		start = nil
	}
	if end != nil && end.IsZero() {
		end = nil
	}
	if start != nil && end != nil && end.Before(*start) {
		end = nil
	}
	switch {
	case start == nil && end == nil:
		return meetingMinutesMissingValue
	case start == nil:
		return meetingMinutesMissingValue + "–" + end.UTC().Format("2006-01-02 15:04") + "（UTC）"
	case end == nil:
		return start.UTC().Format("2006-01-02 15:04") + "–" + meetingMinutesMissingValue + "（UTC）"
	default:
		s, e := start.UTC(), end.UTC()
		if s.Format("2006-01-02") == e.Format("2006-01-02") {
			return s.Format("2006-01-02 15:04") + "–" + e.Format("15:04") + "（UTC）"
		}
		return s.Format("2006-01-02 15:04") + "–" + e.Format("2006-01-02 15:04") + "（UTC）"
	}
}

func writeMeetingMinutesBulletSection(out *strings.Builder, heading string, items []string) {
	out.WriteString("\n## " + heading + "：\n")
	if len(items) == 0 {
		out.WriteString(meetingMinutesMissingValue + "\n")
		return
	}
	for _, item := range items {
		out.WriteString("- " + item + "\n")
	}
}

func renderMeetingMinutesDocument(input meetingMinutesRenderInput) (string, error) {
	ext := &insights.MeetingMinutesExtraction{}
	if !input.OverBudget {
		if input.Extraction != nil {
			var err error
			ext, err = normalizeMeetingMinutesExtraction(input.Extraction)
			if err != nil {
				return "", err
			}
		}
		// If extraction is nil, use empty extraction (no AI analysis available)
	}
	topic := cleanMeetingMinutesText(input.Topic)
	if topic == "" {
		topic = meetingMinutesMissingValue
	}

	var out strings.Builder
	out.WriteString("# 会议纪要\n")
	out.WriteString("主题：" + topic + "\n")
	out.WriteString("时间：" + formatMeetingMinutesTime(input.StartAt, input.EndAt) + "\n")
	out.WriteString("参会：" + formatMeetingMinutesParticipants(input.Participants) + "\n")
	if input.Discussion != nil || input.UnverifiedDiscussion {
		writeMeetingDiscussion(&out, input.Discussion, input.UnverifiedDiscussion)
	}

	if input.OverBudget {
		out.WriteString("\n## 讨论要点：\n转写超过 32 KiB 分析输入上限，分析未生成。\n")
	} else {
		writeMeetingMinutesBulletSection(&out, "讨论要点", ext.DiscussionPoints)
	}
	writeMeetingMinutesBulletSection(&out, "✅ 决议", ext.Decisions)
	out.WriteString("\n## 📌 待办：\n")
	if len(ext.Todos) == 0 {
		out.WriteString(meetingMinutesMissingValue + "\n")
	} else {
		for _, todo := range ext.Todos {
			owner := todo.Owner
			if owner == "" {
				owner = meetingMinutesMissingValue
			}
			due := todo.Due
			if due == "" {
				due = meetingMinutesMissingValue
			}
			out.WriteString("【】" + todo.Content + "｜" + owner + "｜" + due + "\n")
		}
	}
	writeMeetingMinutesBulletSection(&out, "⚠️ 待跟进疑问", ext.FollowUpQuestions)
	out.WriteString("\n## 📅 下次会议：\n")
	nextTime := ext.NextMeeting.Time
	if nextTime == "" {
		nextTime = meetingMinutesMissingValue
	}
	nextAgenda := ext.NextMeeting.Agenda
	if nextAgenda == "" {
		nextAgenda = meetingMinutesMissingValue
	}
	out.WriteString("时间：" + nextTime + "\n")
	out.WriteString("议题：" + nextAgenda + "\n")
	return out.String(), nil
}

const meetingDiscussionHeading = "\n## 讨论内容：\n"

func writeMeetingDiscussion(out *strings.Builder, bodies []string, unverified bool) {
	out.WriteString(meetingDiscussionHeading)
	if unverified {
		out.WriteString("未记录（无法核实完整旧档转写）\n")
		return
	}
	if len(bodies) == 0 {
		out.WriteString("未记录\n")
		return
	}
	// Indentation keeps original transcript text from becoming headings, links,
	// HTML, or closing fences. Do not normalize, deduplicate, or filter speech.
	for _, body := range bodies {
		lines := strings.Split(body, "\n")
		for _, line := range lines {
			out.WriteString("    " + line + "\n")
		}
	}
}

const legacyFullTranscriptHeading = "\n## 完整转写（UTC）\n\n"

// The archive writer emits a final, EOF-terminated transcript section, one
// timed speaker prefix per final, and one framing newline after each body.
// All other lines in that section belong to the body, including headings.
// This is separate from the historical provider input normalization below.
func legacyDiscussionBodies(content string) ([]string, bool) {
	_, section, found := strings.Cut(content, legacyFullTranscriptHeading)
	if !found {
		return nil, strings.Contains(content, "\n## 完整转写")
	}
	section, ended := strings.CutSuffix(section, "\n")
	if !ended || !strings.HasPrefix(content, "# 会议纪要\n") {
		return nil, true
	}
	var bodies []string
	var body strings.Builder
	for _, line := range strings.Split(section, "\n") {
		if strings.HasPrefix(line, "[") && len(line) >= len("[00:00:00]") && line[9] == ']' {
			if _, err := time.Parse("15:04:05", line[1:9]); err == nil {
				_, text, prefixOK := strings.Cut(line[10:], ": ")
				if !strings.HasPrefix(line[10:], " ") || !prefixOK {
					return nil, true
				}
				if bodies != nil {
					bodies[len(bodies)-1] = body.String()
				}
				bodies = append(bodies, "")
				body.Reset()
				body.WriteString(text)
				continue
			}
		}
		if bodies == nil {
			return nil, true
		}
		body.WriteByte('\n')
		body.WriteString(line)
	}
	bodies[len(bodies)-1] = body.String()
	return bodies, false
}

func splitManagementMinutesLines(raw string) []string {
	raw = strings.ReplaceAll(raw, "\r\n", "\n")
	raw = strings.ReplaceAll(raw, "\r", "\n")
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	lines := strings.Split(raw, "\n")
	out := make([]string, 0, len(lines))
	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line != "" {
			out = append(out, line)
		}
	}
	return out
}

func parseManagementMinutesTodos(raw json.RawMessage) []insights.MeetingMinutesTodo {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" {
		return nil
	}
	var items []struct {
		Content string `json:"content"`
		Owner   string `json:"owner"`
		Due     string `json:"due"`
	}
	if err := json.Unmarshal([]byte(trimmed), &items); err != nil {
		return nil
	}
	out := make([]insights.MeetingMinutesTodo, 0, len(items))
	for _, item := range items {
		out = append(out, insights.MeetingMinutesTodo{Content: item.Content, Owner: item.Owner, Due: item.Due})
	}
	return out
}

// normalizeManagementMinutesResponse maps the management-platform response to
// the shared extraction model. The platform currently exposes no dedicated
// discussion_points, follow_up_questions or next_meeting fields: its summary is
// used as discussion points (exact duplicates of decisions/todos are removed),
// while risks is intentionally NOT mapped to follow-up questions. Those field
// gaps remain 未记录 in the rendered document.
func normalizeManagementMinutesResponse(result *management.MinutesResponse) (*insights.MeetingMinutesExtraction, error) {
	if result == nil || result.Minutes == nil {
		return nil, ErrSummaryGeneration
	}
	ext := &insights.MeetingMinutesExtraction{
		DiscussionPoints: splitManagementMinutesLines(result.Minutes.Summary),
		Decisions:        splitManagementMinutesLines(result.Minutes.Decisions),
		Todos:            parseManagementMinutesTodos(result.Todos),
	}
	return normalizeMeetingMinutesExtraction(ext)
}

func parseLegacyMeetingMinutesTranscript(content string) (string, []meetingMinutesParticipant, bool) {
	content = strings.ReplaceAll(content, "\r\n", "\n")
	content = strings.ReplaceAll(content, "\r", "\n")
	lines := strings.Split(content, "\n")
	start := -1
	for i, line := range lines {
		if strings.HasPrefix(strings.TrimSpace(line), "## 完整转写") {
			start = i + 1
			break
		}
	}
	if start < 0 {
		return "", nil, false
	}
	var (
		texts        []string
		participants []meetingMinutesParticipant
		seen         = make(map[string]struct{})
	)
	for _, line := range lines[start:] {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		if strings.HasPrefix(trimmed, "## ") {
			break
		}
		if !strings.HasPrefix(trimmed, "[") {
			if len(texts) > 0 {
				texts[len(texts)-1] = strings.TrimSpace(texts[len(texts)-1] + " " + trimmed)
			}
			continue
		}
		end := strings.Index(trimmed, "]")
		if end <= 1 {
			continue
		}
		if _, err := time.Parse("15:04:05", trimmed[1:end]); err != nil {
			continue
		}
		// Use original line to preserve exact spacing in text
		origRest := line[strings.Index(line, "]")+1:]
		rest := strings.TrimSpace(origRest)
		speaker, text := "", origRest
		if idx := strings.Index(rest, ": "); idx >= 0 {
			speaker = strings.TrimSpace(rest[:idx])
			// Find ": " in original to preserve spacing after it
			origIdx := strings.Index(origRest, ": ")
			if origIdx >= 0 {
				text = origRest[origIdx+2:] // Preserve exact spacing in legacy transcript text
			}
		} else if strings.HasPrefix(rest, ":") {
			origIdx := strings.Index(origRest, ":")
			if origIdx >= 0 {
				text = origRest[origIdx+1:] // Preserve exact spacing
			}
		}
		if text == "" || !meetingSummaryHasContent(text) {
			continue
		}
		texts = append(texts, text)
		if speaker != "" {
			name := speaker
			if open := strings.LastIndex(speaker, "("); open > 0 && strings.HasSuffix(speaker, ")") {
				inner := strings.TrimSpace(speaker[open+1 : len(speaker)-1])
				outer := strings.TrimSpace(speaker[:open])
				if outer != "" {
					name = outer
				} else if inner != "" {
					name = inner
				}
			}
			if _, ok := seen[name]; !ok {
				seen[name] = struct{}{}
				participants = append(participants, meetingMinutesParticipant{Name: name})
			}
		}
	}
	if len(texts) == 0 {
		return "", nil, false
	}
	return strings.Join(texts, "\n"), participants, true
}
