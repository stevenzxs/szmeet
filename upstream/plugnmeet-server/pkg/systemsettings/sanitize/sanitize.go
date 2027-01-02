package sanitize

import (
	"encoding/json"

	"github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/types"
)

// Snapshot contains the persisted fields needed to build a sanitized settings response.
type Snapshot struct {
	Theme            string
	SmtpConfigJSON   string
	MeetingNotesJSON string
	// ResolvedFromName is the effective outbound sender name resolved from the
	// saved smtp.fromName plus the startup config. When non-empty it overrides
	// the raw saved value in the admin response.
	ResolvedFromName                     string
	SmtpPasswordNeedsReentry             bool
	BailianAsrApiKeyNeedsReentry         bool
	BailianLlmApiKeyNeedsReentry         bool
	ManagementPlatformApiKeyNeedsReentry bool
}

// SettingsResponse builds the admin-facing sanitized response.
// It never returns secret values, only *Configured flags.
func SettingsResponse(snapshot Snapshot) map[string]interface{} {
	result := map[string]interface{}{
		"theme": snapshot.Theme,
	}

	if snapshot.SmtpConfigJSON != "" {
		var smtpCfg types.SmtpConfig
		if err := json.Unmarshal([]byte(snapshot.SmtpConfigJSON), &smtpCfg); err == nil {
			fromName := smtpCfg.FromName
			if snapshot.ResolvedFromName != "" {
				fromName = snapshot.ResolvedFromName
			}
			result["smtp"] = map[string]interface{}{
				"server":               smtpCfg.Server,
				"port":                 smtpCfg.Port,
				"encryption":           smtpCfg.Encryption,
				"username":             smtpCfg.Username,
				"fromAddress":          smtpCfg.FromAddress,
				"fromName":             fromName,
				"passwordConfigured":   smtpCfg.Password != "",
				"passwordNeedsReentry": snapshot.SmtpPasswordNeedsReentry,
			}
		}
	}

	if snapshot.MeetingNotesJSON != "" {
		var notesCfg types.MeetingNotesConfig
		if err := json.Unmarshal([]byte(snapshot.MeetingNotesJSON), &notesCfg); err == nil {
			configs := map[string]interface{}{}

			if notesCfg.Configs.Bailian != nil {
				configs["bailian"] = map[string]interface{}{
					"asrApiKeyConfigured":   notesCfg.Configs.Bailian.AsrApiKey != "",
					"asrApiKeyNeedsReentry": snapshot.BailianAsrApiKeyNeedsReentry,
					"asrAppKey":             notesCfg.Configs.Bailian.AsrAppKey,
					"summaryEndpoint":       notesCfg.Configs.Bailian.SummaryEndpoint,
					"workspaceId":           notesCfg.Configs.Bailian.WorkspaceId,
					"llmApiKeyConfigured":   notesCfg.Configs.Bailian.LlmApiKey != "",
					"llmApiKeyNeedsReentry": snapshot.BailianLlmApiKeyNeedsReentry,
					"llmModelId":            notesCfg.Configs.Bailian.LlmModelId,
				}
			}

			if notesCfg.Configs.ManagementPlatform != nil {
				configs["management-platform"] = map[string]interface{}{
					"platformUrl":        notesCfg.Configs.ManagementPlatform.PlatformUrl,
					"summaryUrl":         notesCfg.Configs.ManagementPlatform.SummaryUrl,
					"minutesUrl":         notesCfg.Configs.ManagementPlatform.MinutesUrl,
					"apiKeyConfigured":   notesCfg.Configs.ManagementPlatform.ApiKey != "",
					"apiKeyNeedsReentry": snapshot.ManagementPlatformApiKeyNeedsReentry,
				}
			}

			result["meetingNotes"] = map[string]interface{}{
				"enabled":  notesCfg.Enabled,
				"provider": notesCfg.Provider,
				"prompt":   notesCfg.Prompt,
				"configs":  configs,
			}
		}
	}

	return result
}
