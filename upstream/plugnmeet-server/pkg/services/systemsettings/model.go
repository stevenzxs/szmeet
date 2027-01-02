package systemsettings

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"strings"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/services/mailer"
	systemsettingscrypto "github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/crypto"
	systemsettingsmerge "github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/merge"
	systemsettingsruntime "github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/runtime"
	systemsettingssanitize "github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/sanitize"
	systemsettingstypes "github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/types"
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
	ErrInvalidSMTPFromName      = errors.New("invalid SMTP sender name: at most 128 characters and no control characters")
	ErrSMTPConnectionFailed     = errors.New("cannot connect to SMTP server")
	ErrEmailSendFailed          = errors.New("failed to send test email")
	ErrInvalidNotesConfig       = errors.New("invalid meeting notes configuration")
	ErrProviderValidationFailed = errors.New("provider validation failed")
	ErrSecretNeedsReentry       = errors.New("stored credential cannot be decrypted with the current server secret; re-enter and save it in admin system settings")
	ErrServerSecretMissing      = errors.New("system settings encryption secret is not configured")
)

type SmtpConfig = systemsettingstypes.SmtpConfig
type BailianConfig = systemsettingstypes.BailianConfig
type ManagementPlatformConfig = systemsettingstypes.ManagementPlatformConfig
type MeetingNotesConfigs = systemsettingstypes.MeetingNotesConfigs
type MeetingNotesConfig = systemsettingstypes.MeetingNotesConfig
type MeetingNotesRuntimeConfig = systemsettingstypes.MeetingNotesRuntimeConfig

type ProductAdminSystemSettingsModel struct {
	db              *gorm.DB
	secretKey       string
	startupFromName string
	logger          *logrus.Entry
}

func NewProductAdminSystemSettingsModel(db *gorm.DB, appConfig *config.AppConfig, logger *logrus.Logger) *ProductAdminSystemSettingsModel {
	secretKey := ""
	startupFromName := ""
	if appConfig != nil {
		secretKey = appConfig.Client.Secret
		if appConfig.ProductAuth != nil {
			startupFromName = appConfig.ProductAuth.Email.FromName
		}
	}
	return &ProductAdminSystemSettingsModel{
		db:              db,
		secretKey:       secretKey,
		startupFromName: startupFromName,
		logger:          logger.WithField("model", "product_admin_system_settings"),
	}
}

// GetSettings retrieves system settings with sanitized sensitive fields
func (m *ProductAdminSystemSettingsModel) GetSettings(ctx context.Context) (map[string]interface{}, error) {
	var settings systemSettingsRecord
	err := m.db.WithContext(ctx).FirstOrCreate(&settings, systemSettingsRecord{ID: systemSettingsSingleton}).Error
	if err != nil {
		return nil, err
	}

	reentry := m.inspectCredentialReentry(settings.SmtpConfig, settings.MeetingNotesConfig)
	resolvedFromName := ""
	if settings.SmtpConfig != "" {
		var smtpCfg SmtpConfig
		if err := json.Unmarshal([]byte(settings.SmtpConfig), &smtpCfg); err == nil {
			resolvedFromName = mailer.ResolveFromName(smtpCfg.FromName, m.startupFromName)
		}
	}
	return systemsettingssanitize.SettingsResponse(systemsettingssanitize.Snapshot{
		Theme:                                settings.Theme,
		SmtpConfigJSON:                       settings.SmtpConfig,
		MeetingNotesJSON:                     settings.MeetingNotesConfig,
		ResolvedFromName:                     resolvedFromName,
		SmtpPasswordNeedsReentry:             reentry.SmtpPassword,
		BailianAsrApiKeyNeedsReentry:         reentry.BailianAsr,
		BailianLlmApiKeyNeedsReentry:         reentry.BailianLlm,
		ManagementPlatformApiKeyNeedsReentry: reentry.ManagementPlatform,
	}), nil
}

type credentialReentryStatus struct {
	SmtpPassword       bool
	BailianAsr         bool
	BailianLlm         bool
	ManagementPlatform bool
}

// secretNeedsReentry only validates a stored credential against the current
// server secret. It deliberately never tries guessed keys (such as the config
// file path or old DI values): an unreadable ciphertext cannot be migrated
// cryptographically and must be re-entered by an authenticated administrator.
func (m *ProductAdminSystemSettingsModel) secretNeedsReentry(ciphertext string) bool {
	if strings.TrimSpace(ciphertext) == "" {
		return false
	}
	if !m.isEncrypted(ciphertext) {
		return true
	}
	_, err := m.decryptSecret(ciphertext)
	return err != nil
}

func (m *ProductAdminSystemSettingsModel) inspectCredentialReentry(smtpJSON, meetingNotesJSON string) credentialReentryStatus {
	var status credentialReentryStatus
	if smtpJSON != "" {
		var smtpCfg SmtpConfig
		if err := json.Unmarshal([]byte(smtpJSON), &smtpCfg); err == nil {
			status.SmtpPassword = m.secretNeedsReentry(smtpCfg.Password)
		}
	}
	if meetingNotesJSON != "" {
		var notesCfg MeetingNotesConfig
		if err := json.Unmarshal([]byte(meetingNotesJSON), &notesCfg); err == nil {
			if notesCfg.Configs.Bailian != nil {
				status.BailianAsr = m.secretNeedsReentry(notesCfg.Configs.Bailian.AsrApiKey)
				status.BailianLlm = m.secretNeedsReentry(notesCfg.Configs.Bailian.LlmApiKey)
			}
			if notesCfg.Configs.ManagementPlatform != nil {
				status.ManagementPlatform = m.secretNeedsReentry(notesCfg.Configs.ManagementPlatform.ApiKey)
			}
		}
	}
	return status
}

// UpdateTheme updates the global theme setting
func (m *ProductAdminSystemSettingsModel) UpdateTheme(ctx context.Context, actorID uint64, theme string) error {
	if theme != "light" && theme != "dark" {
		return ErrInvalidTheme
	}

	// Use field-level update to avoid overwriting other fields
	result := m.db.WithContext(ctx).Model(&systemSettingsRecord{}).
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
		settings := systemSettingsRecord{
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
	// Validate and normalize the sender display name. Empty is allowed and
	// resolved at runtime through product_auth.email.from_name / 云会议.
	fromName, ok := mailer.NormalizeFromName(cfg.FromName)
	if !ok {
		return ErrInvalidSMTPFromName
	}
	cfg.FromName = fromName

	// Validate encryption type
	if cfg.Encryption != "NONE" && cfg.Encryption != "STARTTLS" && cfg.Encryption != "SSL/TLS" {
		return ErrInvalidSMTPConfig
	}

	// Validate server and port
	if cfg.Server == "" || cfg.Port < 1 || cfg.Port > 65535 {
		return ErrInvalidSMTPConfig
	}

	// Get existing settings to preserve password if not provided
	var settings systemSettingsRecord
	err := m.db.WithContext(ctx).FirstOrCreate(&settings, systemSettingsRecord{ID: systemSettingsSingleton}).Error
	if err != nil {
		return err
	}

	var existingCfg SmtpConfig
	if settings.SmtpConfig != "" {
		_ = json.Unmarshal([]byte(settings.SmtpConfig), &existingCfg)
	}
	existingPassword := existingCfg.Password
	// Empty password keeps the stored value untouched. A newly supplied password
	// is always treated as plaintext and encrypted with the current server
	// secret, even if it happens to look like base64. Existing unreadable legacy
	// ciphertext is preserved until the administrator explicitly re-enters it.
	if cfg.Password == "" {
		cfg.Password = existingPassword
	} else if cfg.Password != existingPassword {
		encrypted, err := m.encryptSecret(cfg.Password)
		if err != nil {
			return err
		}
		cfg.Password = encrypted
	}

	// Quick connection test (3 seconds timeout)
	if err := m.testSMTPConnection(cfg, 3*time.Second); err != nil {
		m.logger.WithError(err).Error("SMTP connection test failed")
		return ErrSMTPConnectionFailed
	}

	configJSON, err := json.Marshal(cfg)
	if err != nil {
		return err
	}

	// Use field-level update to avoid overwriting other fields
	result := m.db.WithContext(ctx).Model(&systemSettingsRecord{}).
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
	cfg, err := m.GetSMTPRuntimeConfig(ctx)
	if err != nil {
		// Preserve the admin API's historical SMTP_NOT_CONFIGURED response for
		// malformed stored JSON; registration callers use the more specific
		// ErrInvalidSMTPConfig directly.
		if errors.Is(err, ErrInvalidSMTPConfig) {
			return ErrSMTPNotConfigured
		}
		return err
	}

	if err := m.sendSMTPEmail(*cfg, toEmail, 10*time.Second); err != nil {
		m.logger.WithError(err).Error("Failed to send test email")
		return ErrEmailSendFailed
	}

	m.logger.WithFields(logrus.Fields{
		"audit_action": "send_test_email",
		"to_email":     toEmail,
	}).Info("system settings audit")

	return nil
}

// GetSMTPRuntimeConfig loads the saved SMTP configuration from
// pnm_system_settings and decrypts its password for server-side delivery.
// ErrSMTPNotConfigured means no saved configuration exists; any other error
// means saved configuration is present but unusable and must fail closed.
func (m *ProductAdminSystemSettingsModel) GetSMTPRuntimeConfig(ctx context.Context) (*mailer.SMTPConfig, error) {
	var settings systemSettingsRecord
	err := m.db.WithContext(ctx).First(&settings, systemSettingsSingleton).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrSMTPNotConfigured
	}
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(settings.SmtpConfig) == "" {
		return nil, ErrSMTPNotConfigured
	}

	var cfg SmtpConfig
	if err := json.Unmarshal([]byte(settings.SmtpConfig), &cfg); err != nil {
		return nil, fmt.Errorf("%w: invalid stored SMTP JSON", ErrInvalidSMTPConfig)
	}
	if strings.TrimSpace(cfg.Server) == "" || cfg.Port < 1 || cfg.Port > 65535 {
		return nil, ErrInvalidSMTPConfig
	}

	// Decrypt password
	if cfg.Password != "" {
		decrypted, err := m.decryptSecret(cfg.Password)
		if err != nil {
			return nil, err
		}
		cfg.Password = decrypted
	}

	return &mailer.SMTPConfig{
		Server:      cfg.Server,
		Port:        cfg.Port,
		Encryption:  cfg.Encryption,
		Username:    cfg.Username,
		Password:    cfg.Password,
		FromAddress: cfg.FromAddress,
		FromName:    mailer.ResolveFromName(cfg.FromName, m.startupFromName),
	}, nil
}

// UpdateMeetingNotes updates meeting notes configuration using a partial patch.
// Only fields present in the patch are updated; omitted fields keep their stored
// values, so a request that only carries {provider} or {configProvider, config}
// never flips enabled to false or clears an unrelated provider's configuration.
func (m *ProductAdminSystemSettingsModel) UpdateMeetingNotes(ctx context.Context, actorID uint64, patch systemsettingsmerge.MeetingNotesPatch) error {
	if patch.Provider != nil && *patch.Provider != "" {
		if err := systemsettingsmerge.ValidateProvider(*patch.Provider); err != nil {
			return ErrInvalidNotesConfig
		}
	}

	if patch.Prompt != nil {
		if err := systemsettingsmerge.ValidatePrompt(*patch.Prompt); err != nil {
			return ErrInvalidNotesConfig
		}
	}

	// Get existing settings
	var settings systemSettingsRecord
	err := m.db.WithContext(ctx).FirstOrCreate(&settings, systemSettingsRecord{ID: systemSettingsSingleton}).Error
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

	// Snapshot existing secret ciphertexts before ApplyMeetingNotesPatch merges
	// into the pointer fields of notesCfg.Configs; otherwise a re-entered
	// plaintext would look identical to "existing" and be stored unencrypted.
	existingSecrets := storedMeetingNotesSecrets(notesCfg)
	merged, err := systemsettingsmerge.ApplyMeetingNotesPatch(notesCfg, patch)
	if err != nil {
		return err
	}
	if err := m.applyPatchedMeetingNotesSecrets(&merged, existingSecrets, patch); err != nil {
		return err
	}

	configJSON, err := json.Marshal(merged)
	if err != nil {
		return err
	}

	// Use field-level update to avoid overwriting other fields
	result := m.db.WithContext(ctx).Model(&systemSettingsRecord{}).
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
		"provider":        merged.Provider,
		"enabled":         merged.Enabled,
		"config_provider": patch.ConfigProvider,
	}).Info("system settings audit")

	return nil
}

// patchedMeetingNotesSecrets extracts only secret fields explicitly supplied in
// a provider patch. Values absent from the patch are never re-encrypted or
// decrypted; this keeps stored legacy ciphertext untouched until an admin
// deliberately re-enters it.
func patchedMeetingNotesSecrets(patch systemsettingsmerge.MeetingNotesPatch) map[string]string {
	out := make(map[string]string)
	if patch.ConfigProvider == "" || patch.Config == nil {
		return out
	}
	configBytes, err := json.Marshal(patch.Config)
	if err != nil {
		return out
	}
	var raw map[string]interface{}
	if err := json.Unmarshal(configBytes, &raw); err != nil {
		return out
	}
	field := func(key string) string {
		if value, ok := raw[key].(string); ok {
			return value
		}
		return ""
	}
	switch patch.ConfigProvider {
	case "bailian":
		if value := field("asrApiKey"); value != "" {
			out["bailian.asrApiKey"] = value
		}
		if value := field("llmApiKey"); value != "" {
			out["bailian.llmApiKey"] = value
		}
	case "management-platform":
		if value := field("apiKey"); value != "" {
			out["management-platform.apiKey"] = value
		}
	}
	return out
}

func (m *ProductAdminSystemSettingsModel) resolvePatchedSecret(existing, provided string) (string, error) {
	if provided == "" || provided == existing {
		return existing, nil
	}
	return m.encryptSecret(provided)
}

type meetingNotesStoredSecrets struct {
	asrApiKey string
	llmApiKey string
	apiKey    string
}

func storedMeetingNotesSecrets(cfg MeetingNotesConfig) meetingNotesStoredSecrets {
	var out meetingNotesStoredSecrets
	if cfg.Configs.Bailian != nil {
		out.asrApiKey = cfg.Configs.Bailian.AsrApiKey
		out.llmApiKey = cfg.Configs.Bailian.LlmApiKey
	}
	if cfg.Configs.ManagementPlatform != nil {
		out.apiKey = cfg.Configs.ManagementPlatform.ApiKey
	}
	return out
}

func (m *ProductAdminSystemSettingsModel) applyPatchedMeetingNotesSecrets(merged *MeetingNotesConfig, existing meetingNotesStoredSecrets, patch systemsettingsmerge.MeetingNotesPatch) error {
	provided := patchedMeetingNotesSecrets(patch)
	if merged.Configs.Bailian != nil {
		asr, err := m.resolvePatchedSecret(existing.asrApiKey, provided["bailian.asrApiKey"])
		if err != nil {
			return err
		}
		llm, err := m.resolvePatchedSecret(existing.llmApiKey, provided["bailian.llmApiKey"])
		if err != nil {
			return err
		}
		merged.Configs.Bailian.AsrApiKey = asr
		merged.Configs.Bailian.LlmApiKey = llm
	}
	if merged.Configs.ManagementPlatform != nil {
		apiKey, err := m.resolvePatchedSecret(existing.apiKey, provided["management-platform.apiKey"])
		if err != nil {
			return err
		}
		merged.Configs.ManagementPlatform.ApiKey = apiKey
	}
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
	return systemsettingscrypto.IsEncrypted(text)
}

func (m *ProductAdminSystemSettingsModel) encryptSecret(plaintext string) (string, error) {
	if strings.TrimSpace(m.secretKey) == "" {
		return "", ErrServerSecretMissing
	}
	return systemsettingscrypto.EncryptSecret(m.secretKey, plaintext)
}

func (m *ProductAdminSystemSettingsModel) decryptSecret(ciphertext string) (string, error) {
	if strings.TrimSpace(m.secretKey) == "" {
		return "", ErrServerSecretMissing
	}
	plaintext, err := systemsettingscrypto.DecryptSecret(m.secretKey, ciphertext)
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrSecretNeedsReentry, err)
	}
	return plaintext, nil
}

// IsMeetingNotesEnabled reports the effective meeting notes switch stored in
// the system settings row: enabled=true and provider != "off". A missing row
// or table reports false.
func (m *ProductAdminSystemSettingsModel) IsMeetingNotesEnabled(ctx context.Context) bool {
	if m == nil || m.db == nil {
		return false
	}
	enabled, known, err := systemsettingsmerge.IsMeetingNotesEnabled(ctx, m.db)
	if err != nil || !known {
		return false
	}
	return enabled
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
	var settings systemSettingsRecord
	err := m.db.WithContext(ctx).FirstOrCreate(&settings, systemSettingsRecord{ID: systemSettingsSingleton}).Error
	if err != nil {
		return nil, err
	}

	return systemsettingsruntime.BuildRuntimeConfig(settings.MeetingNotesConfig, m.decryptSecret)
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

func (m *ProductAdminSystemSettingsModel) sendSMTPEmail(cfg mailer.SMTPConfig, toEmail string, timeout time.Duration) error {
	subject := "[云会议] SMTP 配置测试"
	body := "这是一封测试邮件，用于验证云会议（szmeet.whclaw.top）SMTP 配置是否正确。如果您收到此邮件，说明配置成功。"
	return mailer.SendSMTPMessage(cfg, toEmail, subject, body, timeout)
}
