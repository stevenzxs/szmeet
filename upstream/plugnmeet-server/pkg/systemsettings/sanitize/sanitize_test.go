package sanitize

import (
	"encoding/json"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/types"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSettingsResponse_DoesNotExposeSecrets(t *testing.T) {
	smtpCfg := types.SmtpConfig{
		Server:      "smtp.example.com",
		Port:        587,
		Encryption:  "STARTTLS",
		Username:    "user@example.com",
		Password:    "super-secret",
		FromAddress: "noreply@example.com",
		FromName:    "会聚会议",
	}
	smtpJSON, err := json.Marshal(smtpCfg)
	require.NoError(t, err)

	notesCfg := types.MeetingNotesConfig{
		Enabled:  true,
		Provider: "bailian",
		Prompt:   "请生成本次会议纪要",
		Configs: types.MeetingNotesConfigs{
			Bailian: &types.BailianConfig{
				AsrApiKey:       "super-secret-asr",
				AsrAppKey:       "qwen-audio",
				SummaryEndpoint: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
				WorkspaceId:     "ws-123",
				LlmApiKey:       "super-secret-llm",
				LlmModelId:      "qwen3.7-flash",
			},
			ManagementPlatform: &types.ManagementPlatformConfig{
				PlatformUrl: "wss://example.com/asr",
				SummaryUrl:  "https://example.com/summary",
				MinutesUrl:  "https://example.com/minutes",
				ApiKey:      "super-secret-mp",
			},
		},
	}
	notesJSON, err := json.Marshal(notesCfg)
	require.NoError(t, err)

	resp := SettingsResponse(Snapshot{
		Theme:                                "dark",
		SmtpConfigJSON:                       string(smtpJSON),
		MeetingNotesJSON:                     string(notesJSON),
		SmtpPasswordNeedsReentry:             true,
		BailianAsrApiKeyNeedsReentry:         true,
		BailianLlmApiKeyNeedsReentry:         false,
		ManagementPlatformApiKeyNeedsReentry: true,
	})

	assert.Equal(t, "dark", resp["theme"])

	smtpResp, ok := resp["smtp"].(map[string]interface{})
	require.True(t, ok)
	assert.Equal(t, true, smtpResp["passwordConfigured"])
	assert.Equal(t, true, smtpResp["passwordNeedsReentry"])
	assert.NotContains(t, smtpResp, "password")

	notesResp, ok := resp["meetingNotes"].(map[string]interface{})
	require.True(t, ok)
	configs, ok := notesResp["configs"].(map[string]interface{})
	require.True(t, ok)

	bailian, ok := configs["bailian"].(map[string]interface{})
	require.True(t, ok)
	assert.Equal(t, true, bailian["asrApiKeyConfigured"])
	assert.Equal(t, true, bailian["llmApiKeyConfigured"])
	assert.Equal(t, true, bailian["asrApiKeyNeedsReentry"])
	assert.Equal(t, false, bailian["llmApiKeyNeedsReentry"])
	assert.NotContains(t, bailian, "asrApiKey")
	assert.NotContains(t, bailian, "llmApiKey")

	mp, ok := configs["management-platform"].(map[string]interface{})
	require.True(t, ok)
	assert.Equal(t, true, mp["apiKeyConfigured"])
	assert.Equal(t, true, mp["apiKeyNeedsReentry"])
	assert.NotContains(t, mp, "apiKey")
}
