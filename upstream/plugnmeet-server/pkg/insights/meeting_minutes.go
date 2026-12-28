package insights

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"unicode"
)

// MeetingMinutesTodo is one normalized action item. Due is only a calendar
// date when the provider explicitly supplied a YYYY-MM-DD value.
type MeetingMinutesTodo struct {
	Content string `json:"content"`
	Owner   string `json:"owner"`
	Due     string `json:"due"`
}

// MeetingMinutesNextMeeting carries only confirmed next-meeting facts.
type MeetingMinutesNextMeeting struct {
	Time   string `json:"time"`
	Agenda string `json:"agenda"`
}

// MeetingMinutesExtraction is the provider-neutral structured content used by
// the shared backend renderer. Metadata (topic/time/participants) is always
// derived from backend records rather than the provider.
type MeetingMinutesExtraction struct {
	DiscussionPoints  []string                  `json:"discussion_points"`
	Decisions         []string                  `json:"decisions"`
	Todos             []MeetingMinutesTodo      `json:"todos"`
	FollowUpQuestions []string                  `json:"follow_up_questions"`
	NextMeeting       MeetingMinutesNextMeeting `json:"next_meeting"`
}

// ParseMeetingMinutesExtraction strictly validates a provider JSON reply. It
// rejects non-object JSON, unknown fields, wrong field types, trailing data
// and code fences so malformed provider output is never rendered.
func ParseMeetingMinutesExtraction(raw string) (*MeetingMinutesExtraction, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || !strings.HasPrefix(trimmed, "{") {
		return nil, errors.New("meeting minutes extraction must be a JSON object")
	}
	dec := json.NewDecoder(bytes.NewBufferString(trimmed))
	dec.DisallowUnknownFields()
	var out MeetingMinutesExtraction
	if err := dec.Decode(&out); err != nil {
		return nil, errors.New("invalid meeting minutes extraction JSON")
	}
	var trailing any
	if err := dec.Decode(&trailing); !errors.Is(err, io.EOF) {
		return nil, errors.New("invalid trailing data in meeting minutes extraction")
	}
	return &out, nil
}

func meetingMinutesTextHasContent(text string) bool {
	return strings.IndexFunc(text, func(r rune) bool {
		return unicode.IsLetter(r) || unicode.IsNumber(r)
	}) >= 0
}

// HasContent reports whether the provider returned at least one factual value
// (not only whitespace/punctuation/empty arrays).
func (e *MeetingMinutesExtraction) HasContent() bool {
	if e == nil {
		return false
	}
	for _, item := range append(append(append([]string{}, e.DiscussionPoints...), e.Decisions...), e.FollowUpQuestions...) {
		if meetingMinutesTextHasContent(item) {
			return true
		}
	}
	for _, todo := range e.Todos {
		if meetingMinutesTextHasContent(todo.Content) {
			return true
		}
	}
	return meetingMinutesTextHasContent(e.NextMeeting.Time) || meetingMinutesTextHasContent(e.NextMeeting.Agenda)
}
