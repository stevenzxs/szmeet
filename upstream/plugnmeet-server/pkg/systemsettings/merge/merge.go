package merge

import (
	"encoding/json"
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
	if provider != "bailian" && provider != "management-platform" && provider != "off" {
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

// MeetingNotesPatch is a partial update to the global meeting notes settings.
// Pointer fields distinguish "field not provided" (nil) from "explicit value"
// (e.g. enabled=false or provider=""). A nil Provider is equivalent to an empty
// provider: both leave the active provider unchanged.
type MeetingNotesPatch struct {
	Enabled        *bool       `json:"enabled"`
	Provider       *string     `json:"provider"`
	Prompt         *string     `json:"prompt"`
	ConfigProvider string      `json:"configProvider"`
	Config         interface{} `json:"config"`
}

// ApplyMeetingNotesPatch returns a new MeetingNotesConfig with the patch applied,
// following the partial-update contract:
//
//   - Enabled nil → keep existing value; otherwise overwrite (true or false).
//   - Provider nil or empty → keep existing value; otherwise validate and switch.
//   - Prompt nil → keep existing value; otherwise overwrite (empty string clears).
//   - ConfigProvider empty or Config nil → no provider config is touched.
//   - ConfigProvider + Config → only that provider's config is merged; the other
//     provider, the active provider and enabled stay unchanged. Empty keys in the
//     patch keep their existing values (secrets are never cleared via empty).
//
// The returned config contains the merged, not-yet-encrypted secret values; the
// caller is responsible for encrypting newly provided plaintext keys.
func ApplyMeetingNotesPatch(existing types.MeetingNotesConfig, patch MeetingNotesPatch) (types.MeetingNotesConfig, error) {
	out := existing

	if patch.Enabled != nil {
		out.Enabled = *patch.Enabled
	}
	if patch.Provider != nil && *patch.Provider != "" {
		out.Provider = *patch.Provider
	}
	// "off" is a hard disable: the effective state can never be enabled while
	// the provider is off, even if the patch also carries enabled=true. Stored
	// provider configs are left untouched so switching back restores them.
	if out.Provider == "off" {
		out.Enabled = false
	}
	if patch.Prompt != nil {
		out.Prompt = *patch.Prompt
	}

	if patch.ConfigProvider == "" || patch.Config == nil {
		return out, nil
	}

	configBytes, err := json.Marshal(patch.Config)
	if err != nil {
		return out, err
	}

	switch patch.ConfigProvider {
	case "bailian":
		var cfg types.BailianConfig
		if err := json.Unmarshal(configBytes, &cfg); err != nil {
			return out, err
		}
		out.Configs.Bailian = MergeBailianConfig(out.Configs.Bailian, &cfg)
	case "management-platform":
		var cfg types.ManagementPlatformConfig
		if err := json.Unmarshal(configBytes, &cfg); err != nil {
			return out, err
		}
		out.Configs.ManagementPlatform = MergeManagementPlatformConfig(out.Configs.ManagementPlatform, &cfg)
	}

	return out, nil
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
