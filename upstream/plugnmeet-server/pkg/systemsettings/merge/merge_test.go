package merge

import (
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/types"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestValidateProvider(t *testing.T) {
	assert.NoError(t, ValidateProvider(""))
	assert.NoError(t, ValidateProvider("bailian"))
	assert.NoError(t, ValidateProvider("management-platform"))
	assert.NoError(t, ValidateProvider("off"))
	assert.Error(t, ValidateProvider("azure"))
}

func TestValidatePrompt(t *testing.T) {
	assert.NoError(t, ValidatePrompt(""))
	assert.NoError(t, ValidatePrompt("请生成本次会议纪要"))
	assert.Error(t, ValidatePrompt(string(make([]byte, 501))))
}

func TestMergeBailianConfig_KeepsExistingOnEmptyPatchFields(t *testing.T) {
	existing := &types.BailianConfig{
		AsrApiKey:       "old-asr",
		AsrAppKey:       "old-app",
		SummaryEndpoint: "https://old.example.com",
		WorkspaceId:     "ws-old",
		LlmApiKey:       "old-llm",
		LlmModelId:      "old-model",
	}
	patch := &types.BailianConfig{
		LlmModelId: "new-model",
	}

	merged := MergeBailianConfig(existing, patch)
	require.NotNil(t, merged)
	assert.Equal(t, "old-asr", merged.AsrApiKey)
	assert.Equal(t, "old-app", merged.AsrAppKey)
	assert.Equal(t, "https://old.example.com", merged.SummaryEndpoint)
	assert.Equal(t, "ws-old", merged.WorkspaceId)
	assert.Equal(t, "old-llm", merged.LlmApiKey)
	assert.Equal(t, "new-model", merged.LlmModelId)
}

func TestMergeManagementPlatformConfig_KeepsExistingOnEmptyPatchFields(t *testing.T) {
	existing := &types.ManagementPlatformConfig{
		PlatformUrl: "wss://old.example.com",
		SummaryUrl:  "https://old.example.com/summary",
		MinutesUrl:  "https://old.example.com/minutes",
		ApiKey:      "old-key",
	}
	patch := &types.ManagementPlatformConfig{
		MinutesUrl: "https://new.example.com/minutes",
	}

	merged := MergeManagementPlatformConfig(existing, patch)
	require.NotNil(t, merged)
	assert.Equal(t, "wss://old.example.com", merged.PlatformUrl)
	assert.Equal(t, "https://old.example.com/summary", merged.SummaryUrl)
	assert.Equal(t, "https://new.example.com/minutes", merged.MinutesUrl)
	assert.Equal(t, "old-key", merged.ApiKey)
}

func boolPtr(v bool) *bool    { return &v }
func strPtr(v string) *string { return &v }

func seededMeetingNotesConfig() types.MeetingNotesConfig {
	return types.MeetingNotesConfig{
		Enabled:  true,
		Provider: "bailian",
		Prompt:   "请生成本次会议纪要",
		Configs: types.MeetingNotesConfigs{
			Bailian: &types.BailianConfig{
				AsrApiKey:   "enc-asr",
				AsrAppKey:   "qwen3-asr-flash-realtime",
				WorkspaceId: "ws-1",
				LlmApiKey:   "enc-llm",
				LlmModelId:  "qwen3.7-flash",
			},
			ManagementPlatform: &types.ManagementPlatformConfig{
				PlatformUrl: "wss://mp.example.com/asr",
				SummaryUrl:  "https://mp.example.com/summary",
				MinutesUrl:  "https://mp.example.com/minutes",
				ApiKey:      "enc-mp-key",
			},
		},
	}
}

func TestApplyMeetingNotesPatch_ProviderOnlySwitchesAndPreservesEverything(t *testing.T) {
	existing := seededMeetingNotesConfig()

	got, err := ApplyMeetingNotesPatch(existing, MeetingNotesPatch{Provider: strPtr("management-platform")})
	require.NoError(t, err)

	assert.Equal(t, "management-platform", got.Provider)
	assert.True(t, got.Enabled)
	assert.Equal(t, "请生成本次会议纪要", got.Prompt)
	assert.NotNil(t, got.Configs.Bailian)
	assert.NotNil(t, got.Configs.ManagementPlatform)
	assert.Equal(t, existing.Configs.Bailian, got.Configs.Bailian)
	assert.Equal(t, existing.Configs.ManagementPlatform, got.Configs.ManagementPlatform)
}

func TestApplyMeetingNotesPatch_ConfigOnlyDoesNotTouchOtherProviderOrEnabled(t *testing.T) {
	existing := seededMeetingNotesConfig()

	got, err := ApplyMeetingNotesPatch(existing, MeetingNotesPatch{
		ConfigProvider: "management-platform",
		Config: map[string]interface{}{
			"summaryUrl": "https://mp.example.com/summary-v2",
		},
	})
	require.NoError(t, err)

	assert.Equal(t, "bailian", got.Provider)
	assert.True(t, got.Enabled)
	assert.Equal(t, "https://mp.example.com/summary-v2", got.Configs.ManagementPlatform.SummaryUrl)
	// untouched fields on the same provider keep their existing values
	assert.Equal(t, "wss://mp.example.com/asr", got.Configs.ManagementPlatform.PlatformUrl)
	assert.Equal(t, "enc-mp-key", got.Configs.ManagementPlatform.ApiKey)
	// the other provider is completely untouched
	assert.Equal(t, existing.Configs.Bailian, got.Configs.Bailian)
}

func TestApplyMeetingNotesPatch_OmittedEnabledKeepsTrue(t *testing.T) {
	existing := seededMeetingNotesConfig()

	got, err := ApplyMeetingNotesPatch(existing, MeetingNotesPatch{Provider: strPtr("management-platform")})
	require.NoError(t, err)
	assert.True(t, got.Enabled)

	// Config-only patch must not flip enabled either.
	got2, err := ApplyMeetingNotesPatch(existing, MeetingNotesPatch{
		ConfigProvider: "bailian",
		Config:         map[string]interface{}{"llmModelId": "qwen-plus"},
	})
	require.NoError(t, err)
	assert.True(t, got2.Enabled)
}

func TestApplyMeetingNotesPatch_ExplicitEnabledFalseAndTrue(t *testing.T) {
	existing := seededMeetingNotesConfig()

	off, err := ApplyMeetingNotesPatch(existing, MeetingNotesPatch{Enabled: boolPtr(false)})
	require.NoError(t, err)
	assert.False(t, off.Enabled)
	assert.Equal(t, "bailian", off.Provider)

	on, err := ApplyMeetingNotesPatch(off, MeetingNotesPatch{Enabled: boolPtr(true)})
	require.NoError(t, err)
	assert.True(t, on.Enabled)
}

func TestApplyMeetingNotesPatch_ExplicitEmptyPromptClears(t *testing.T) {
	existing := seededMeetingNotesConfig()

	got, err := ApplyMeetingNotesPatch(existing, MeetingNotesPatch{Prompt: strPtr("")})
	require.NoError(t, err)
	assert.Empty(t, got.Prompt)
	assert.Equal(t, "bailian", got.Provider)
	assert.True(t, got.Enabled)
}

func TestApplyMeetingNotesPatch_EmptyProviderKeepsExisting(t *testing.T) {
	existing := seededMeetingNotesConfig()

	got, err := ApplyMeetingNotesPatch(existing, MeetingNotesPatch{Provider: strPtr("")})
	require.NoError(t, err)
	assert.Equal(t, "bailian", got.Provider)
}

func TestApplyMeetingNotesPatch_EmptyPatchIsIdentity(t *testing.T) {
	existing := seededMeetingNotesConfig()

	got, err := ApplyMeetingNotesPatch(existing, MeetingNotesPatch{})
	require.NoError(t, err)
	assert.Equal(t, existing, got)
}

func TestApplyMeetingNotesPatch_ProviderOffForcesDisabledAndPreservesConfigs(t *testing.T) {
	existing := seededMeetingNotesConfig()

	// Even if the patch also carries enabled=true, "off" must win.
	got, err := ApplyMeetingNotesPatch(existing, MeetingNotesPatch{
		Provider: strPtr("off"),
		Enabled:  boolPtr(true),
	})
	require.NoError(t, err)
	assert.Equal(t, "off", got.Provider)
	assert.False(t, got.Enabled)
	assert.Equal(t, "请生成本次会议纪要", got.Prompt)
	assert.NotNil(t, got.Configs.Bailian)
	assert.NotNil(t, got.Configs.ManagementPlatform)
	assert.Equal(t, existing.Configs.Bailian, got.Configs.Bailian)
	assert.Equal(t, existing.Configs.ManagementPlatform, got.Configs.ManagementPlatform)
}

func TestApplyMeetingNotesPatch_EnabledFalseKeepsProvider(t *testing.T) {
	existing := seededMeetingNotesConfig()

	got, err := ApplyMeetingNotesPatch(existing, MeetingNotesPatch{Enabled: boolPtr(false)})
	require.NoError(t, err)
	assert.Equal(t, "bailian", got.Provider)
	assert.False(t, got.Enabled)

	// Switching back to the same provider with enabled=true restores it.
	back, err := ApplyMeetingNotesPatch(got, MeetingNotesPatch{Provider: strPtr("bailian"), Enabled: boolPtr(true)})
	require.NoError(t, err)
	assert.True(t, back.Enabled)
	assert.Equal(t, "bailian", back.Provider)
	assert.Equal(t, existing.Configs.Bailian, back.Configs.Bailian)
}
