package insights

import (
	"strings"
	"testing"
)

func TestParseMeetingMinutesExtractionStrictJSON(t *testing.T) {
	raw := `{
		"discussion_points": ["讨论了平台限制"],
		"decisions": ["周五发布"],
		"todos": [{"content":"准备说明","owner":"测试主持人","due":"2026-12-30"}],
		"follow_up_questions": ["是否二次确认"],
		"next_meeting": {"time":"2026-12-29 10:00","agenda":"复盘"}
	}`
	got, err := ParseMeetingMinutesExtraction(raw)
	if err != nil {
		t.Fatalf("parse valid extraction: %v", err)
	}
	if len(got.DiscussionPoints) != 1 || got.DiscussionPoints[0] != "讨论了平台限制" ||
		len(got.Decisions) != 1 || got.Decisions[0] != "周五发布" ||
		len(got.Todos) != 1 || got.Todos[0].Content != "准备说明" || got.Todos[0].Owner != "测试主持人" || got.Todos[0].Due != "2026-12-30" ||
		len(got.FollowUpQuestions) != 1 || got.FollowUpQuestions[0] != "是否二次确认" ||
		got.NextMeeting.Time != "2026-12-29 10:00" || got.NextMeeting.Agenda != "复盘" {
		t.Fatalf("unexpected extraction: %+v", got)
	}
	if !got.HasContent() {
		t.Fatal("expected content")
	}

	empty := &MeetingMinutesExtraction{}
	if empty.HasContent() {
		t.Fatal("empty extraction must not report content")
	}
}

func TestParseMeetingMinutesExtractionRejectsInvalidShapes(t *testing.T) {
	for _, raw := range []string{
		"",
		"   ",
		"```json\n{}\n```",
		"# 会议纪要\n讨论内容",
		`[]`,
		`"text"`,
		`null`,
		`{"unexpected":[]}`,
		`{"decisions":"不是数组"}`,
		`{"todos":[{"content":"事项","owner":1,"due":""}]}`,
		`{"todos":[{"content":"事项","extra":true}]}`,
		`{"decisions":["a"]} trailing`,
	} {
		if got, err := ParseMeetingMinutesExtraction(raw); err == nil {
			t.Fatalf("expected validation error for %q, got %+v", raw, got)
		}
	}
	if _, err := ParseMeetingMinutesExtraction(strings.Repeat("x", 100)); err == nil {
		t.Fatal("expected error for plain text")
	}
}
