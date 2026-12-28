package models

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights/providers/management"
	"github.com/stretchr/testify/require"
)

func utcTime(t *testing.T, raw string) time.Time {
	t.Helper()
	parsed, err := time.Parse(time.RFC3339, raw)
	require.NoError(t, err)
	return parsed.UTC()
}

func TestRenderMeetingMinutesDocumentCompleteFixture(t *testing.T) {
	start := utcTime(t, "2026-12-28T05:36:00Z")
	end := utcTime(t, "2026-12-28T06:01:00Z")
	content, err := renderMeetingMinutesDocument(meetingMinutesRenderInput{
		Topic:   "合成测试会议：发布与验收",
		StartAt: &start,
		EndAt:   &end,
		Participants: []meetingMinutesParticipant{
			{Name: "测试主持人", Role: "主持人"},
			{Name: "测试成员甲"},
		},
		Extraction: &insights.MeetingMinutesExtraction{
			DiscussionPoints: []string{"讨论了平台修改限制的验收范围，尚未形成正式决议"},
			Decisions:        []string{"周五发布 1.0 版本", "ISO27001 资料仅提供资产清单", "采用带盒子版本投票助手"},
			Todos: []insights.MeetingMinutesTodo{
				{Content: "准备发布说明", Owner: "测试主持人", Due: "2026-12-30"},
				{Content: "确认机房设备清单"},
			},
			FollowUpQuestions: []string{"平台修改限制是否仍需二次确认"},
			NextMeeting:       insights.MeetingMinutesNextMeeting{Time: "2026-12-29 10:00", Agenda: "复盘发布会与验收"},
		},
	})
	require.NoError(t, err)
	expected := `# 会议纪要
主题：合成测试会议：发布与验收
时间：2026-12-28 05:36–06:01（UTC）
参会：测试主持人（主持人）、测试成员甲

## 讨论要点：
- 讨论了平台修改限制的验收范围，尚未形成正式决议

## ✅ 决议：
- 周五发布 1.0 版本
- ISO27001 资料仅提供资产清单
- 采用带盒子版本投票助手

## 📌 待办：
【】准备发布说明｜测试主持人｜2026-12-30
【】确认机房设备清单｜未记录｜未记录

## ⚠️ 待跟进疑问：
- 平台修改限制是否仍需二次确认

## 📅 下次会议：
时间：2026-12-29 10:00
议题：复盘发布会与验收
`
	require.Equal(t, expected, content)
	require.Equal(t, 1, countLevelOneHeadings(content))
}

func TestRenderMeetingMinutesDocumentMissingFieldsUsePlaceholder(t *testing.T) {
	content, err := renderMeetingMinutesDocument(meetingMinutesRenderInput{
		Extraction: &insights.MeetingMinutesExtraction{Decisions: []string{"确定上线"}},
	})
	require.NoError(t, err)
	expected := `# 会议纪要
主题：未记录
时间：未记录
参会：未记录

## 讨论要点：
未记录

## ✅ 决议：
- 确定上线

## 📌 待办：
未记录

## ⚠️ 待跟进疑问：
未记录

## 📅 下次会议：
时间：未记录
议题：未记录
`
	require.Equal(t, expected, content)
	for _, forbidden := range []string{"可核实的主题", "姓名（角色）", "示例", "张三", "2026-12-31"} {
		require.NotContains(t, content, forbidden)
	}
}

func TestRenderMeetingMinutesDocumentTimeIsUTCAndActiveMeetingEndUnknown(t *testing.T) {
	start := utcTime(t, "2026-12-28T05:36:00Z")
	content, err := renderMeetingMinutesDocument(meetingMinutesRenderInput{
		StartAt:    &start,
		Extraction: &insights.MeetingMinutesExtraction{Decisions: []string{"继续讨论"}},
	})
	require.NoError(t, err)
	require.Contains(t, content, "\n时间：2026-12-28 05:36–未记录（UTC）\n")
	require.NotContains(t, content, "06:01")

	end := utcTime(t, "2026-12-29T00:10:00Z")
	crossDay, err := renderMeetingMinutesDocument(meetingMinutesRenderInput{
		StartAt:    &start,
		EndAt:      &end,
		Extraction: &insights.MeetingMinutesExtraction{Decisions: []string{"跨日"}},
	})
	require.NoError(t, err)
	require.Contains(t, crossDay, "\n时间：2026-12-28 05:36–2026-12-29 00:10（UTC）\n")
}

func TestRenderMeetingMinutesDocumentSeparatesSectionsAndValidatesTodos(t *testing.T) {
	content, err := renderMeetingMinutesDocument(meetingMinutesRenderInput{
		Topic: "分离测试",
		Participants: []meetingMinutesParticipant{
			{Name: "甲", Role: "主持人"},
			{Name: "乙"},
			{Name: "甲"},
			{Name: "  "},
		},
		Extraction: &insights.MeetingMinutesExtraction{
			DiscussionPoints:  []string{"决定A", "待办B", "讨论C", "讨论C", "待问D"},
			Decisions:         []string{"决定A", "决定A"},
			Todos:             []insights.MeetingMinutesTodo{{Content: "待办B", Due: "周五"}, {Content: "待办C", Owner: "张三", Due: "2026-01-02"}, {Content: "待办B"}, {Content: "决定A"}},
			FollowUpQuestions: []string{"决定A", "待问D", "待问D"},
		},
	})
	require.NoError(t, err)
	require.Contains(t, content, "\n参会：甲（主持人）、乙\n")
	require.Contains(t, content, "## 讨论要点：\n- 讨论C\n")
	require.Contains(t, content, "## ✅ 决议：\n- 决定A\n")
	require.Contains(t, content, "## 📌 待办：\n【】待办B｜未记录｜未记录\n【】待办C｜张三｜2026-01-02\n")
	require.NotContains(t, content, "【】决定A｜")
	require.Contains(t, content, "## ⚠️ 待跟进疑问：\n- 待问D\n")
	require.NotContains(t, content, "## 讨论要点：\n- 决定A")
	require.NotContains(t, content, "## 讨论要点：\n- 待办B")
	require.NotContains(t, content, "## ⚠️ 待跟进疑问：\n- 决定A")
}

func TestNormalizeManagementMinutesResponseDocumentsFieldGaps(t *testing.T) {
	ext, err := normalizeManagementMinutesResponse(&management.MinutesResponse{
		Minutes: &management.MinutesResult{
			Title:     "会议转写内容整理",
			Summary:   "讨论A\n决定B",
			Decisions: "决定B\n决定C",
			Risks:     "风险X不应成为疑问",
		},
		Todos: json.RawMessage(`[{"content":"待办B","owner":"","due":"周五"},{"content":"发布","owner":"张三","due":"2026-12-30"}]`),
	})
	require.NoError(t, err)
	require.Equal(t, []string{"讨论A"}, ext.DiscussionPoints)
	require.Equal(t, []string{"决定B", "决定C"}, ext.Decisions)
	require.Equal(t, []insights.MeetingMinutesTodo{
		{Content: "待办B"}, {Content: "发布", Owner: "张三", Due: "2026-12-30"},
	}, ext.Todos)
	require.Empty(t, ext.FollowUpQuestions)
	require.Empty(t, ext.NextMeeting.Time)
	require.Empty(t, ext.NextMeeting.Agenda)
	require.NotContains(t, strings.Join(append(ext.DiscussionPoints, ext.Decisions...), "\n"), "风险X")

	// Provider title is not required by the output template; content is.
	ext, err = normalizeManagementMinutesResponse(&management.MinutesResponse{
		Minutes: &management.MinutesResult{Summary: "有内容的讨论"},
	})
	require.NoError(t, err)
	require.Equal(t, []string{"有内容的讨论"}, ext.DiscussionPoints)

	for _, res := range []*management.MinutesResponse{
		nil,
		{},
		{Minutes: &management.MinutesResult{Title: "标题"}},
		{Minutes: &management.MinutesResult{Title: "标题", Summary: "---", Risks: "只有风险"}},
	} {
		_, err := normalizeManagementMinutesResponse(res)
		require.ErrorIs(t, err, ErrSummaryGeneration)
	}
}

func TestRenderBailianMeetingSummaryRequiresStrictJSON(t *testing.T) {
	valid := `{"decisions":["周五发布"],"todos":[{"content":"准备材料","owner":"张三","due":"2026-12-30"}]}`
	got, err := renderBailianMeetingSummary(valid)
	require.NoError(t, err)
	require.True(t, strings.HasPrefix(got, "# 会议纪要\n主题：未记录\n时间：未记录\n参会：未记录\n"))
	require.Contains(t, got, "## ✅ 决议：\n- 周五发布\n")
	require.Contains(t, got, "【】准备材料｜张三｜2026-12-30")

	for _, invalid := range []string{
		"",
		"## 要点\n\n- 非结构化 Markdown",
		`{"decisions":"wrong type"}`,
		`{"unknown":[]}`,
		`{}`,
		`{"decisions":["---"]}`,
	} {
		_, err := renderBailianMeetingSummary(invalid)
		require.ErrorIs(t, err, ErrSummaryGeneration, "invalid input %q", invalid)
	}
}

func TestParseLegacyMeetingMinutesTranscriptFallback(t *testing.T) {
	legacy := `# 会议纪要

## 小结 (05:36:00–05:41:00)

阶段小结不应作为转写。

## 完整转写（UTC）

[05:37:03] 张三(u-1): 第一句。
[05:37:05] 李四(u-2): 第二句: 带冒号。
[05:37:06] : 无说话人。
`
	transcript, participants, ok := parseLegacyMeetingMinutesTranscript(legacy)
	require.True(t, ok)
	require.Equal(t, "第一句。\n第二句: 带冒号。\n无说话人。", transcript)
	require.Equal(t, []meetingMinutesParticipant{{Name: "张三"}, {Name: "李四"}}, participants)

	for _, cardsOnly := range []string{
		"",
		"# 会议纪要\n\n## 小结 (05:36:00–05:41:00)\n\n只有小结",
		"# 会议纪要\n\n## 完整转写（UTC）\n\n没有有效转写行",
	} {
		_, _, ok := parseLegacyMeetingMinutesTranscript(cardsOnly)
		require.False(t, ok)
	}
}
