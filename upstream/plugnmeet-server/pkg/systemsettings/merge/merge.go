package merge

import (
	"errors"

	"github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/types"
)

var (
	ErrInvalidProvider = errors.New("invalid meeting notes provider")
	ErrInvalidPrompt   = errors.New("invalid meeting notes prompt")
)

// ValidateProvider validates meeting notes provider value.
func ValidateProvider(provider string) error {
	if provider == "" {
		return nil
	}
	if provider != "bailian" && provider != "management-platform" {
		return ErrInvalidProvider
	}
	return nil
}

// ValidatePrompt validates prompt length.
func ValidatePrompt(prompt string) error {
	if prompt == "" {
		return nil
	}
	if len(prompt) < 1 || len(prompt) > 500 {
		return ErrInvalidPrompt
	}
	return nil
}

// MergeBailianConfig merges patch into existing config.
// Empty fields in patch keep existing values.
func MergeBailianConfig(existing, patch *types.BailianConfig) *types.BailianConfig {
	if existing == nil {
		existing = &types.BailianConfig{}
	}
	if patch == nil {
		return existing
	}

	if patch.AsrApiKey != "" {
		existing.AsrApiKey = patch.AsrApiKey
	}
	if patch.AsrAppKey != "" {
		existing.AsrAppKey = patch.AsrAppKey
	}
	if patch.SummaryEndpoint != "" {
		existing.SummaryEndpoint = patch.SummaryEndpoint
	}
	if patch.WorkspaceId != "" {
		existing.WorkspaceId = patch.WorkspaceId
	}
	if patch.LlmApiKey != "" {
		existing.LlmApiKey = patch.LlmApiKey
	}
	if patch.LlmModelId != "" {
		existing.LlmModelId = patch.LlmModelId
	}
	return existing
}

// MergeManagementPlatformConfig merges patch into existing config.
// Empty fields in patch keep existing values.
func MergeManagementPlatformConfig(existing, patch *types.ManagementPlatformConfig) *types.ManagementPlatformConfig {
	if existing == nil {
		existing = &types.ManagementPlatformConfig{}
	}
	if patch == nil {
		return existing
	}

	if patch.PlatformUrl != "" {
		existing.PlatformUrl = patch.PlatformUrl
	}
	if patch.SummaryUrl != "" {
		existing.SummaryUrl = patch.SummaryUrl
	}
	if patch.MinutesUrl != "" {
		existing.MinutesUrl = patch.MinutesUrl
	}
	if patch.ApiKey != "" {
		existing.ApiKey = patch.ApiKey
	}
	return existing
}

// MergeMeetingNotesConfig merges global fields and provider-specific config.
func MergeMeetingNotesConfig(existing, patch types.MeetingNotesConfig, configProvider string, providerConfig interface{}) types.MeetingNotesConfig {
	merged := existing

	merged.Enabled = patch.Enabled
	if patch.Provider != "" {
		merged.Provider = patch.Provider
	}
	if patch.Prompt != "" {
		merged.Prompt = patch.Prompt
	}

	switch configProvider {
	case "bailian":
		if cfg, ok := providerConfig.(*types.BailianConfig); ok {
			merged.Configs.Bailian = MergeBailianConfig(merged.Configs.Bailian, cfg)
		}
	case "management-platform":
		if cfg, ok := providerConfig.(*types.ManagementPlatformConfig); ok {
			merged.Configs.ManagementPlatform = MergeManagementPlatformConfig(merged.Configs.ManagementPlatform, cfg)
		}
	}

	return merged
}
