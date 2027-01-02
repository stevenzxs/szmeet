package runtime

import (
	"encoding/json"

	"github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/types"
)

// BuildRuntimeConfig builds a runtime config from the stored meeting notes JSON.
// decryptFn is injected by the caller and should only decrypt server-side secrets.
func BuildRuntimeConfig(meetingNotesJSON string, decryptFn func(string) (string, error)) (*types.MeetingNotesRuntimeConfig, error) {
	cfg := &types.MeetingNotesRuntimeConfig{
		Enabled:  false,
		Provider: "",
	}

	if meetingNotesJSON == "" {
		return cfg, nil
	}

	var notesCfg types.MeetingNotesConfig
	if err := json.Unmarshal([]byte(meetingNotesJSON), &notesCfg); err != nil {
		return nil, err
	}

	cfg.Enabled = notesCfg.Enabled
	cfg.Provider = notesCfg.Provider
	cfg.Prompt = notesCfg.Prompt
	// "off" is a hard disable regardless of any stale enabled flag.
	if notesCfg.Provider == "off" {
		cfg.Enabled = false
	}

	switch notesCfg.Provider {
	case "bailian":
		if notesCfg.Configs.Bailian != nil {
			bc := notesCfg.Configs.Bailian
			cfg.BailianAsrAppKey = bc.AsrAppKey
			cfg.BailianWorkspaceId = bc.WorkspaceId
			cfg.BailianLlmModelId = bc.LlmModelId

			if bc.AsrApiKey != "" && decryptFn != nil {
				decrypted, err := decryptFn(bc.AsrApiKey)
				if err != nil {
					return nil, err
				}
				cfg.BailianAsrApiKey = decrypted
			}

			if bc.LlmApiKey != "" && decryptFn != nil {
				decrypted, err := decryptFn(bc.LlmApiKey)
				if err != nil {
					return nil, err
				}
				cfg.BailianLlmApiKey = decrypted
			}
		}

	case "management-platform":
		if notesCfg.Configs.ManagementPlatform != nil {
			mp := notesCfg.Configs.ManagementPlatform
			cfg.MgmtPlatformUrl = mp.PlatformUrl
			cfg.MgmtSummaryUrl = mp.SummaryUrl
			cfg.MgmtMinutesUrl = mp.MinutesUrl

			if mp.ApiKey != "" && decryptFn != nil {
				decrypted, err := decryptFn(mp.ApiKey)
				if err != nil {
					return nil, err
				}
				cfg.MgmtApiKey = decrypted
			}
		}
	}

	return cfg, nil
}
