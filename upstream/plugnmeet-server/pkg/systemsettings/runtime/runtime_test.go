package runtime

import (
	"encoding/json"
	"errors"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/types"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBuildRuntimeConfig_EmptyJSON(t *testing.T) {
	cfg, err := BuildRuntimeConfig("", func(string) (string, error) { return "", nil })
	require.NoError(t, err)
	require.NotNil(t, cfg)
	assert.False(t, cfg.Enabled)
	assert.Empty(t, cfg.Provider)
}

func TestBuildRuntimeConfig_BailianDecryptsSelectedProviderOnly(t *testing.T) {
	notes := types.MeetingNotesConfig{
		Enabled:  true,
		Provider: "bailian",
		Prompt:   "请生成本次会议纪要",
		Configs: types.MeetingNotesConfigs{
			Bailian: &types.BailianConfig{
				AsrApiKey:       "enc-asr",
				AsrAppKey:       "qwen-audio",
				SummaryEndpoint: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
				WorkspaceId:     "ws-123",
				LlmApiKey:       "enc-llm",
				LlmModelId:      "qwen3.7-flash",
			},
			ManagementPlatform: &types.ManagementPlatformConfig{
				PlatformUrl: "wss://example.com/asr",
				SummaryUrl:  "https://example.com/summary",
				MinutesUrl:  "https://example.com/minutes",
				ApiKey:      "enc-mp",
			},
		},
	}
	data, err := json.Marshal(notes)
	require.NoError(t, err)

	decrypt := func(in string) (string, error) {
		switch in {
		case "enc-asr":
			return "plain-asr", nil
		case "enc-llm":
			return "plain-llm", nil
		case "enc-mp":
			return "plain-mp", nil
		default:
			return "", errors.New("unexpected ciphertext")
		}
	}

	cfg, err := BuildRuntimeConfig(string(data), decrypt)
	require.NoError(t, err)
	assert.True(t, cfg.Enabled)
	assert.Equal(t, "bailian", cfg.Provider)
	assert.Equal(t, "plain-asr", cfg.BailianAsrApiKey)
	assert.Equal(t, "plain-llm", cfg.BailianLlmApiKey)
	assert.Equal(t, "qwen-audio", cfg.BailianAsrAppKey)
	assert.Equal(t, "ws-123", cfg.BailianWorkspaceId)
	assert.Equal(t, "qwen3.7-flash", cfg.BailianLlmModelId)
	assert.Empty(t, cfg.MgmtApiKey)
}

func TestBuildRuntimeConfig_ManagementPlatformDecryptsSelectedProviderOnly(t *testing.T) {
	notes := types.MeetingNotesConfig{
		Enabled:  true,
		Provider: "management-platform",
		Prompt:   "请生成本次会议纪要",
		Configs: types.MeetingNotesConfigs{
			Bailian: &types.BailianConfig{
				AsrApiKey:   "enc-asr",
				AsrAppKey:   "qwen-audio",
				WorkspaceId: "ws-123",
				LlmApiKey:   "enc-llm",
				LlmModelId:  "qwen3.7-flash",
			},
			ManagementPlatform: &types.ManagementPlatformConfig{
				PlatformUrl: "wss://example.com/asr",
				SummaryUrl:  "https://example.com/summary",
				MinutesUrl:  "https://example.com/minutes",
				ApiKey:      "enc-mp",
			},
		},
	}
	data, err := json.Marshal(notes)
	require.NoError(t, err)

	decrypt := func(in string) (string, error) {
		if in == "enc-mp" {
			return "plain-mp", nil
		}
		return "", errors.New("should not decrypt other provider")
	}

	cfg, err := BuildRuntimeConfig(string(data), decrypt)
	require.NoError(t, err)
	assert.Equal(t, "plain-mp", cfg.MgmtApiKey)
	assert.Equal(t, "wss://example.com/asr", cfg.MgmtPlatformUrl)
	assert.Equal(t, "https://example.com/summary", cfg.MgmtSummaryUrl)
	assert.Equal(t, "https://example.com/minutes", cfg.MgmtMinutesUrl)
	assert.Empty(t, cfg.BailianAsrApiKey)
	assert.Empty(t, cfg.BailianLlmApiKey)
}

func TestBuildRuntimeConfig_ProviderOffForcesDisabled(t *testing.T) {
	raw := `{"enabled":true,"provider":"off","prompt":"p","configs":{"bailian":{"asrAppKey":"k","workspaceId":"ws"}}}`
	cfg, err := BuildRuntimeConfig(raw, func(string) (string, error) { return "", nil })
	require.NoError(t, err)
	require.NotNil(t, cfg)
	assert.False(t, cfg.Enabled)
	assert.Equal(t, "off", cfg.Provider)
	// Provider configs must not be decrypted or surfaced while off.
	assert.Empty(t, cfg.BailianAsrAppKey)
	assert.Empty(t, cfg.BailianWorkspaceId)
}
