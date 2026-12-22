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
