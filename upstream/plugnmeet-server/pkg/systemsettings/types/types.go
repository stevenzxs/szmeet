package types

// Theme values supported by system settings.
const (
	ThemeLight = "light"
	ThemeDark  = "dark"
)

// SmtpConfig stores SMTP settings.
type SmtpConfig struct {
	Server      string `json:"server"`
	Port        int    `json:"port"`
	Encryption  string `json:"encryption"`
	Username    string `json:"username"`
	Password    string `json:"password"`
	FromAddress string `json:"fromAddress"`
	FromName    string `json:"fromName"`
}

// BailianConfig stores Bailian meeting notes settings.
type BailianConfig struct {
	AsrApiKey       string `json:"asrApiKey"`
	AsrAppKey       string `json:"asrAppKey"`
	SummaryEndpoint string `json:"summaryEndpoint"`
	WorkspaceId     string `json:"workspaceId"`
	LlmApiKey       string `json:"llmApiKey"`
	LlmModelId      string `json:"llmModelId"`
}

// ManagementPlatformConfig stores management platform meeting notes settings.
type ManagementPlatformConfig struct {
	PlatformUrl string `json:"platformUrl"`
	SummaryUrl  string `json:"summaryUrl"`
	MinutesUrl  string `json:"minutesUrl"`
	ApiKey      string `json:"apiKey"`
}

// MeetingNotesConfigs stores both provider configurations independently.
type MeetingNotesConfigs struct {
	Bailian            *BailianConfig            `json:"bailian,omitempty"`
	ManagementPlatform *ManagementPlatformConfig `json:"management-platform,omitempty"`
}

// MeetingNotesConfig stores global meeting notes settings.
type MeetingNotesConfig struct {
	Enabled  bool                `json:"enabled"`
	Provider string              `json:"provider"`
	Prompt   string              `json:"prompt"`
	Configs  MeetingNotesConfigs `json:"configs"`
}

// MeetingNotesRuntimeConfig contains decrypted runtime configuration.
// It must only be used on the server side.
type MeetingNotesRuntimeConfig struct {
	Enabled  bool
	Provider string
	Prompt   string

	BailianAsrApiKey   string
	BailianAsrAppKey   string
	BailianWorkspaceId string
	BailianLlmApiKey   string
	BailianLlmModelId  string

	MgmtApiKey      string
	MgmtPlatformUrl string
	MgmtSummaryUrl  string
	MgmtMinutesUrl  string
}
