package models

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/smtp"
	"strings"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"gorm.io/gorm"
)

const (
	systemSettingsSingleton = uint64(1)
)

var (
	ErrSMTPNotConfigured        = errors.New("SMTP settings are not configured")
	ErrInvalidTheme             = errors.New("theme must be 'light' or 'dark'")
	ErrInvalidSMTPConfig        = errors.New("invalid SMTP configuration")
	ErrSMTPConnectionFailed     = errors.New("cannot connect to SMTP server")
	ErrEmailSendFailed          = errors.New("failed to send test email")
	ErrInvalidNotesConfig       = errors.New("invalid meeting notes configuration")
	ErrProviderValidationFailed = errors.New("provider validation failed")
)

type SmtpConfig struct {
	Server      string `json:"server"`
	Port        int    `json:"port"`
	Encryption  string `json:"encryption"` // "NONE", "STARTTLS", "SSL/TLS"
	Username    string `json:"username"`
	Password    string `json:"password"`
	FromAddress string `json:"fromAddress"`
	FromName    string `json:"fromName"`
}

type BailianConfig struct {
	AsrApiKey       string `json:"asrApiKey"`       // 加密存储
	AsrAppKey       string `json:"asrAppKey"`       // ASR 模型/App Key
	SummaryEndpoint string `json:"summaryEndpoint"` // 总结服务 Endpoint
	WorkspaceId     string `json:"workspaceId"`     // 北京 Workspace ID
	LlmApiKey       string `json:"llmApiKey"`       // 加密存储
	LlmModelId      string `json:"llmModelId"`      // 总结模型
}

type ManagementPlatformConfig struct {
	PlatformUrl string `json:"platformUrl"` // ASR WebSocket URL
	SummaryUrl  string `json:"summaryUrl"`  // 会议总结 URL
	MinutesUrl  string `json:"minutesUrl"`  // 会议纪要 URL
	ApiKey      string `json:"apiKey"`      // 加密存储
}

// MeetingNotesConfigs stores both provider configurations independently
type MeetingNotesConfigs struct {
	Bailian            *BailianConfig            `json:"bailian,omitempty"`
	ManagementPlatform *ManagementPlatformConfig `json:"management-platform,omitempty"`
}

type MeetingNotesConfig struct {
	Enabled  bool                `json:"enabled"`
	Provider string              `json:"provider"` // "bailian", "management-platform"
	Prompt   string              `json:"prompt"`
	Configs  MeetingNotesConfigs `json:"configs"` // Both provider configs
}

type ProductAdminSystemSettingsModel struct {
	db        *gorm.DB
	appConfig *config.AppConfig
	logger    *logrus.Entry
}

func NewProductAdminSystemSettingsModel(db *gorm.DB, appConfig *config.AppConfig, logger *logrus.Logger) *ProductAdminSystemSettingsModel {
	return &ProductAdminSystemSettingsModel{
		db:        db,
		appConfig: appConfig,
		logger:    logger.WithField("model", "product_admin_system_settings"),
	}
}

// GetSettings retrieves system settings with sanitized sensitive fields
func (m *ProductAdminSystemSettingsModel) GetSettings(ctx context.Context) (map[string]interface{}, error) {
	var settings dbmodels.SystemSettings
	err := m.db.WithContext(ctx).FirstOrCreate(&settings, dbmodels.SystemSettings{ID: systemSettingsSingleton}).Error
	if err != nil {
		return nil, err
	}

	result := map[string]interface{}{
		"theme": settings.Theme,
	}

	// Parse and sanitize SMTP config
	if settings.SmtpConfig != "" {
		var smtpCfg SmtpConfig
		if err := json.Unmarshal([]byte(settings.SmtpConfig), &smtpCfg); err == nil {
			configured := smtpCfg.Password != ""
			result["smtp"] = map[string]interface{}{
				"server":             smtpCfg.Server,
				"port":               smtpCfg.Port,
				"encryption":         smtpCfg.Encryption,
				"username":           smtpCfg.Username,
				"fromAddress":        smtpCfg.FromAddress,
				"fromName":           smtpCfg.FromName,
				"passwordConfigured": configured,
			}
		}
	}

	// Parse and sanitize meeting notes config
	if settings.MeetingNotesConfig != "" {
		var notesCfg MeetingNotesConfig
		if err := json.Unmarshal([]byte(settings.MeetingNotesConfig), &notesCfg); err == nil {
			configs := map[string]interface{}{}

			// Always return both provider configs
			if notesCfg.Configs.Bailian != nil {
				configs["bailian"] = map[string]interface{}{
					"asrApiKeyConfigured": notesCfg.Configs.Bailian.AsrApiKey != "",
					"asrAppKey":           notesCfg.Configs.Bailian.AsrAppKey,
					"summaryEndpoint":     notesCfg.Configs.Bailian.SummaryEndpoint,
					"workspaceId":         notesCfg.Configs.Bailian.WorkspaceId,
					"llmApiKeyConfigured": notesCfg.Configs.Bailian.LlmApiKey != "",
					"llmModelId":          notesCfg.Configs.Bailian.LlmModelId,
				}
			}

			if notesCfg.Configs.ManagementPlatform != nil {
				configs["management-platform"] = map[string]interface{}{
					"platformUrl":      notesCfg.Configs.ManagementPlatform.PlatformUrl,
					"summaryUrl":       notesCfg.Configs.ManagementPlatform.SummaryUrl,
					"minutesUrl":       notesCfg.Configs.ManagementPlatform.MinutesUrl,
					"apiKeyConfigured": notesCfg.Configs.ManagementPlatform.ApiKey != "",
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

	return result, nil
}

// UpdateTheme updates the global theme setting
func (m *ProductAdminSystemSettingsModel) UpdateTheme(ctx context.Context, actorID uint64, theme string) error {
	if theme != "light" && theme != "dark" {
		return ErrInvalidTheme
	}

	// Use field-level update to avoid overwriting other fields
	result := m.db.WithContext(ctx).Model(&dbmodels.SystemSettings{}).
		Where("id = ?", systemSettingsSingleton).
		Updates(map[string]interface{}{
			"theme":      theme,
			"updated_by": actorID,
		})

	if result.Error != nil {
		return result.Error
	}

	// Create record if it doesn't exist
	if result.RowsAffected == 0 {
		settings := dbmodels.SystemSettings{
			ID:        systemSettingsSingleton,
			Theme:     theme,
			UpdatedBy: actorID,
		}
		if err := m.db.WithContext(ctx).Create(&settings).Error; err != nil {
			return err
		}
	}

	m.logger.WithFields(logrus.Fields{
		"audit_action": "update_theme",
		"actor_id":     actorID,
		"theme":        theme,
	}).Info("system settings audit")

	return nil
}

// UpdateSMTP updates SMTP configuration with connection test
func (m *ProductAdminSystemSettingsModel) UpdateSMTP(ctx context.Context, actorID uint64, cfg SmtpConfig) error {
	// Validate encryption type
	if cfg.Encryption != "NONE" && cfg.Encryption != "STARTTLS" && cfg.Encryption != "SSL/TLS" {
		return ErrInvalidSMTPConfig
	}

	// Validate server and port
	if cfg.Server == "" || cfg.Port < 1 || cfg.Port > 65535 {
		return ErrInvalidSMTPConfig
	}

	// Get existing settings to preserve password if not provided
	var settings dbmodels.SystemSettings
	err := m.db.WithContext(ctx).FirstOrCreate(&settings, dbmodels.SystemSettings{ID: systemSettingsSingleton}).Error
	if err != nil {
		return err
	}

	// If password is empty, preserve existing password
	if cfg.Password == "" && settings.SmtpConfig != "" {
		var existingCfg SmtpConfig
		if err := json.Unmarshal([]byte(settings.SmtpConfig), &existingCfg); err == nil {
			cfg.Password = existingCfg.Password
		}
	}

	// Test connection with decrypted password
	testCfg := cfg
	if testCfg.Password != "" && m.isEncrypted(testCfg.Password) {
		decrypted, err := m.decryptSecret(testCfg.Password)
		if err != nil {
			return err
		}
		testCfg.Password = decrypted
	}

	// Quick connection test (3 seconds timeout)
	if err := m.testSMTPConnection(testCfg, 3*time.Second); err != nil {
		m.logger.WithError(err).Error("SMTP connection test failed")
		return ErrSMTPConnectionFailed
	}

	// Encrypt password only if it's not already encrypted
	if cfg.Password != "" && !m.isEncrypted(cfg.Password) {
		encrypted, err := m.encryptSecret(cfg.Password)
		if err != nil {
			return err
		}
		cfg.Password = encrypted
	}

	configJSON, err := json.Marshal(cfg)
	if err != nil {
		return err
	}

	// Use field-level update to avoid overwriting other fields
	result := m.db.WithContext(ctx).Model(&dbmodels.SystemSettings{}).
		Where("id = ?", systemSettingsSingleton).
		Updates(map[string]interface{}{
			"smtp_config": string(configJSON),
			"updated_by":  actorID,
		})

	if result.Error != nil {
		return result.Error
	}

	m.logger.WithFields(logrus.Fields{
		"audit_action": "update_smtp",
		"actor_id":     actorID,
		"smtp_server":  cfg.Server,
	}).Info("system settings audit")

	return nil
}

// SendTestEmail sends a test email using saved SMTP configuration
func (m *ProductAdminSystemSettingsModel) SendTestEmail(ctx context.Context, toEmail string) error {
	var settings dbmodels.SystemSettings
	err := m.db.WithContext(ctx).First(&settings, systemSettingsSingleton).Error
	if err != nil {
		return ErrSMTPNotConfigured
	}

	if settings.SmtpConfig == "" {
		return ErrSMTPNotConfigured
	}

	var cfg SmtpConfig
	if err := json.Unmarshal([]byte(settings.SmtpConfig), &cfg); err != nil {
		return ErrSMTPNotConfigured
	}

	// Decrypt password
	if cfg.Password != "" {
		decrypted, err := m.decryptSecret(cfg.Password)
		if err != nil {
			return err
		}
		cfg.Password = decrypted
	}

	// Send test email (10 seconds timeout)
	if err := m.sendSMTPEmail(cfg, toEmail, 10*time.Second); err != nil {
		m.logger.WithError(err).Error("Failed to send test email")
		return ErrEmailSendFailed
	}

	m.logger.WithFields(logrus.Fields{
		"audit_action": "send_test_email",
		"to_email":     toEmail,
	}).Info("system settings audit")

	return nil
}

// UpdateMeetingNotes updates meeting notes configuration
func (m *ProductAdminSystemSettingsModel) UpdateMeetingNotes(ctx context.Context, actorID uint64, enabled bool, provider string, prompt string, configProvider string, config interface{}) error {
	// Validate provider
	if provider != "" && provider != "bailian" && provider != "management-platform" {
		return ErrInvalidNotesConfig
	}

	// Validate prompt length if provided
	if prompt != "" && (len(prompt) < 1 || len(prompt) > 500) {
		return ErrInvalidNotesConfig
	}

	// Get existing settings
	var settings dbmodels.SystemSettings
	err := m.db.WithContext(ctx).FirstOrCreate(&settings, dbmodels.SystemSettings{ID: systemSettingsSingleton}).Error
	if err != nil {
		return err
	}

	// Parse existing config
	var notesCfg MeetingNotesConfig
	if settings.MeetingNotesConfig != "" {
		if err := json.Unmarshal([]byte(settings.MeetingNotesConfig), &notesCfg); err != nil {
			// Initialize empty config if parse fails
			notesCfg = MeetingNotesConfig{
				Configs: MeetingNotesConfigs{},
			}
		}
	} else {
		notesCfg = MeetingNotesConfig{
			Configs: MeetingNotesConfigs{},
		}
	}

	// Update global fields
	notesCfg.Enabled = enabled
	if provider != "" {
		notesCfg.Provider = provider
	}
	if prompt != "" {
		notesCfg.Prompt = prompt
	}

	// Update specific provider config if provided
	if configProvider != "" && config != nil {
		configBytes, _ := json.Marshal(config)

		if configProvider == "bailian" {
			var newCfg BailianConfig
			if err := json.Unmarshal(configBytes, &newCfg); err != nil {
				return err
			}

			// Preserve existing config and merge with new values
			if notesCfg.Configs.Bailian == nil {
				notesCfg.Configs.Bailian = &BailianConfig{}
			}

			// Preserve encrypted keys if not provided or empty
			if newCfg.AsrApiKey != "" {
				if !m.isEncrypted(newCfg.AsrApiKey) {
					encrypted, err := m.encryptSecret(newCfg.AsrApiKey)
					if err != nil {
						return err
					}
					notesCfg.Configs.Bailian.AsrApiKey = encrypted
				} else {
					notesCfg.Configs.Bailian.AsrApiKey = newCfg.AsrApiKey
				}
			}

			if newCfg.AsrAppKey != "" {
				notesCfg.Configs.Bailian.AsrAppKey = newCfg.AsrAppKey
			}

			if newCfg.LlmApiKey != "" {
				if !m.isEncrypted(newCfg.LlmApiKey) {
					encrypted, err := m.encryptSecret(newCfg.LlmApiKey)
					if err != nil {
						return err
					}
					notesCfg.Configs.Bailian.LlmApiKey = encrypted
				} else {
					notesCfg.Configs.Bailian.LlmApiKey = newCfg.LlmApiKey
				}
			}

			if newCfg.LlmModelId != "" {
				notesCfg.Configs.Bailian.LlmModelId = newCfg.LlmModelId
			}

		} else if configProvider == "management-platform" {
			var newCfg ManagementPlatformConfig
			if err := json.Unmarshal(configBytes, &newCfg); err != nil {
				return err
			}

			// Preserve existing config and merge with new values
			if notesCfg.Configs.ManagementPlatform == nil {
				notesCfg.Configs.ManagementPlatform = &ManagementPlatformConfig{}
			}

			if newCfg.PlatformUrl != "" {
				notesCfg.Configs.ManagementPlatform.PlatformUrl = newCfg.PlatformUrl
			}

			if newCfg.SummaryUrl != "" {
				notesCfg.Configs.ManagementPlatform.SummaryUrl = newCfg.SummaryUrl
			}

			if newCfg.MinutesUrl != "" {
				notesCfg.Configs.ManagementPlatform.MinutesUrl = newCfg.MinutesUrl
			}

			if newCfg.ApiKey != "" {
				if !m.isEncrypted(newCfg.ApiKey) {
					encrypted, err := m.encryptSecret(newCfg.ApiKey)
					if err != nil {
						return err
					}
					notesCfg.Configs.ManagementPlatform.ApiKey = encrypted
				} else {
					notesCfg.Configs.ManagementPlatform.ApiKey = newCfg.ApiKey
				}
			}
		}
	}

	configJSON, err := json.Marshal(notesCfg)
	if err != nil {
		return err
	}

	// Use field-level update to avoid overwriting other fields
	result := m.db.WithContext(ctx).Model(&dbmodels.SystemSettings{}).
		Where("id = ?", systemSettingsSingleton).
		Updates(map[string]interface{}{
			"meeting_notes_config": string(configJSON),
			"updated_by":           actorID,
		})

	if result.Error != nil {
		return result.Error
	}

	m.logger.WithFields(logrus.Fields{
		"audit_action":    "update_meeting_notes",
		"actor_id":        actorID,
		"provider":        notesCfg.Provider,
		"enabled":         notesCfg.Enabled,
		"config_provider": configProvider,
	}).Info("system settings audit")

	return nil
}

// DeleteRoomNotesSettings removes old room-level notes configuration
func (m *ProductAdminSystemSettingsModel) DeleteRoomNotesSettings(ctx context.Context, actorID uint64) (int64, error) {
	// This would update room metadata to remove summaryEnabled and summaryPrompt fields
	// For now, return 0 as this requires room metadata access
	m.logger.WithFields(logrus.Fields{
		"audit_action": "delete_room_notes_migration",
		"actor_id":     actorID,
	}).Info("system settings audit")

	return 0, nil
}

// Helper functions

func (m *ProductAdminSystemSettingsModel) isEncrypted(text string) bool {
	// Check if the text is base64 encoded and has reasonable length for encrypted data
	if len(text) < 20 {
		return false
	}
	// Try to decode as base64
	_, err := base64.StdEncoding.DecodeString(text)
	if err != nil {
		return false
	}
	// Additional heuristic: encrypted data shouldn't contain spaces or common password characters
	return !strings.ContainsAny(text, " !@#$%^&*()_+-=[]{}|;:',.<>?/")
}

func (m *ProductAdminSystemSettingsModel) encryptSecret(plaintext string) (string, error) {
	key := []byte(m.appConfig.Client.Secret)
	if len(key) < 32 {
		// Pad key to 32 bytes for AES-256
		padded := make([]byte, 32)
		copy(padded, key)
		key = padded
	} else if len(key) > 32 {
		key = key[:32]
	}

	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}

	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}

	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}

	ciphertext := gcm.Seal(nonce, nonce, []byte(plaintext), nil)
	return base64.StdEncoding.EncodeToString(ciphertext), nil
}

func (m *ProductAdminSystemSettingsModel) decryptSecret(ciphertext string) (string, error) {
	key := []byte(m.appConfig.Client.Secret)
	if len(key) < 32 {
		padded := make([]byte, 32)
		copy(padded, key)
		key = padded
	} else if len(key) > 32 {
		key = key[:32]
	}

	data, err := base64.StdEncoding.DecodeString(ciphertext)
	if err != nil {
		return "", err
	}

	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}

	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}

	nonceSize := gcm.NonceSize()
	if len(data) < nonceSize {
		return "", errors.New("ciphertext too short")
	}

	nonce, ciphertextBytes := data[:nonceSize], data[nonceSize:]
	plaintext, err := gcm.Open(nil, nonce, ciphertextBytes, nil)
	if err != nil {
		return "", err
	}

	return string(plaintext), nil
}

// MeetingNotesRuntimeConfig holds the decrypted runtime configuration for meeting notes.
// This is ONLY used server-side to create Insights provider instances.
// It must NEVER be exposed to HTTP responses, room metadata, logs, or client-visible fields.
type MeetingNotesRuntimeConfig struct {
	Enabled  bool
	Provider string // "bailian" or "management-platform"
	Prompt   string

	// Bailian-specific (decrypted)
	BailianAsrApiKey   string
	BailianAsrAppKey   string
	BailianWorkspaceId string
	BailianLlmApiKey   string
	BailianLlmModelId  string

	// Management-platform-specific (decrypted)
	MgmtApiKey      string
	MgmtPlatformUrl string
	MgmtSummaryUrl  string
	MgmtMinutesUrl  string
}

// GetMeetingNotesRuntimeConfig reads the meeting notes configuration from the database
// and decrypts the credentials for the SELECTED provider only.
//
// SECURITY: This method returns plaintext credentials and must ONLY be called
// in server-side runtime paths (e.g., before creating an Insights provider).
// The result must never be:
//   - serialized into HTTP responses
//   - stored in room metadata
//   - written to logs
//   - sent to any client
//
// The sanitized GetSettings() method (which returns *Configured flags) is the
// correct source for admin UI and other non-runtime consumers.
func (m *ProductAdminSystemSettingsModel) GetMeetingNotesRuntimeConfig(ctx context.Context) (*MeetingNotesRuntimeConfig, error) {
	var settings dbmodels.SystemSettings
	err := m.db.WithContext(ctx).FirstOrCreate(&settings, dbmodels.SystemSettings{ID: systemSettingsSingleton}).Error
	if err != nil {
		return nil, err
	}

	cfg := &MeetingNotesRuntimeConfig{
		Enabled:  false,
		Provider: "",
	}

	if settings.MeetingNotesConfig == "" {
		return cfg, nil
	}

	var notesCfg MeetingNotesConfig
	if err := json.Unmarshal([]byte(settings.MeetingNotesConfig), &notesCfg); err != nil {
		return nil, fmt.Errorf("failed to parse meeting notes config: %w", err)
	}

	cfg.Enabled = notesCfg.Enabled
	cfg.Provider = notesCfg.Provider
	cfg.Prompt = notesCfg.Prompt

	// Only decrypt credentials for the SELECTED provider.
	// The other provider's credentials remain encrypted and untouched.
	switch notesCfg.Provider {
	case "bailian":
		if notesCfg.Configs.Bailian != nil {
			bc := notesCfg.Configs.Bailian
			cfg.BailianAsrAppKey = bc.AsrAppKey
			cfg.BailianWorkspaceId = bc.WorkspaceId
			cfg.BailianLlmModelId = bc.LlmModelId

			// Decrypt ASR API key if present
			if bc.AsrApiKey != "" {
				decrypted, err := m.decryptSecret(bc.AsrApiKey)
				if err != nil {
					return nil, fmt.Errorf("failed to decrypt bailian asrApiKey: %w", err)
				}
				cfg.BailianAsrApiKey = decrypted
			}

			// Decrypt LLM API key if present
			if bc.LlmApiKey != "" {
				decrypted, err := m.decryptSecret(bc.LlmApiKey)
				if err != nil {
					return nil, fmt.Errorf("failed to decrypt bailian llmApiKey: %w", err)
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

			if mp.ApiKey != "" {
				decrypted, err := m.decryptSecret(mp.ApiKey)
				if err != nil {
					return nil, fmt.Errorf("failed to decrypt management-platform apiKey: %w", err)
				}
				cfg.MgmtApiKey = decrypted
			}
		}
	}

	return cfg, nil
}

func (m *ProductAdminSystemSettingsModel) testSMTPConnection(cfg SmtpConfig, timeout time.Duration) error {
	addr := net.JoinHostPort(cfg.Server, fmt.Sprintf("%d", cfg.Port))
	dialer := &net.Dialer{Timeout: timeout}

	if cfg.Encryption == "SSL/TLS" || cfg.Port == 465 {
		conn, err := tls.DialWithDialer(dialer, "tcp", addr, &tls.Config{ServerName: cfg.Server, MinVersion: tls.VersionTLS12})
		if err != nil {
			return err
		}
		defer conn.Close()
		return nil
	}

	conn, err := dialer.Dial("tcp", addr)
	if err != nil {
		return err
	}
	defer conn.Close()
	return nil
}

func (m *ProductAdminSystemSettingsModel) sendSMTPEmail(cfg SmtpConfig, toEmail string, timeout time.Duration) error {
	addr := net.JoinHostPort(cfg.Server, fmt.Sprintf("%d", cfg.Port))
	from := cfg.FromAddress
	if from == "" {
		from = "noreply@localhost"
	}

	subject := "[会聚会议] SMTP 配置测试"
	body := "这是一封测试邮件，用于验证 SMTP 配置是否正确。如果您收到此邮件，说明配置成功。"

	msg := []byte(fmt.Sprintf(
		"From: %s <%s>\r\nTo: %s\r\nSubject: %s\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n%s\r\n",
		cfg.FromName, from, toEmail, subject, body,
	))

	var auth smtp.Auth
	if cfg.Username != "" {
		auth = smtp.PlainAuth("", cfg.Username, cfg.Password, cfg.Server)
	}

	dialer := &net.Dialer{Timeout: timeout}

	if cfg.Encryption == "SSL/TLS" || cfg.Port == 465 {
		conn, err := tls.DialWithDialer(dialer, "tcp", addr, &tls.Config{ServerName: cfg.Server, MinVersion: tls.VersionTLS12})
		if err != nil {
			return err
		}
		c, err := smtp.NewClient(conn, cfg.Server)
		if err != nil {
			return err
		}
		defer c.Close()
		if auth != nil {
			if err := c.Auth(auth); err != nil {
				return err
			}
		}
		if err := c.Mail(from); err != nil {
			return err
		}
		if err := c.Rcpt(toEmail); err != nil {
			return err
		}
		w, err := c.Data()
		if err != nil {
			return err
		}
		if _, err := w.Write(msg); err != nil {
			return err
		}
		if err := w.Close(); err != nil {
			return err
		}
		return c.Quit()
	}

	return smtp.SendMail(addr, auth, from, []string{toEmail}, msg)
}
