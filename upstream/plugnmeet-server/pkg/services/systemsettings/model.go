package systemsettings

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/smtp"
	"time"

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
	ErrSMTPConnectionFailed     = errors.New("cannot connect to SMTP server")
	ErrEmailSendFailed          = errors.New("failed to send test email")
	ErrInvalidNotesConfig       = errors.New("invalid meeting notes configuration")
	ErrProviderValidationFailed = errors.New("provider validation failed")
)

type SmtpConfig = systemsettingstypes.SmtpConfig
type BailianConfig = systemsettingstypes.BailianConfig
type ManagementPlatformConfig = systemsettingstypes.ManagementPlatformConfig
type MeetingNotesConfigs = systemsettingstypes.MeetingNotesConfigs
type MeetingNotesConfig = systemsettingstypes.MeetingNotesConfig
type MeetingNotesRuntimeConfig = systemsettingstypes.MeetingNotesRuntimeConfig

type ProductAdminSystemSettingsModel struct {
	db        *gorm.DB
	secretKey string
	logger    *logrus.Entry
}

func NewProductAdminSystemSettingsModel(db *gorm.DB, secretKey string, logger *logrus.Logger) *ProductAdminSystemSettingsModel {
	return &ProductAdminSystemSettingsModel{
		db:        db,
		secretKey: secretKey,
		logger:    logger.WithField("model", "product_admin_system_settings"),
	}
}

// GetSettings retrieves system settings with sanitized sensitive fields
func (m *ProductAdminSystemSettingsModel) GetSettings(ctx context.Context) (map[string]interface{}, error) {
	var settings systemSettingsRecord
	err := m.db.WithContext(ctx).FirstOrCreate(&settings, systemSettingsRecord{ID: systemSettingsSingleton}).Error
	if err != nil {
		return nil, err
	}

	return systemsettingssanitize.SettingsResponse(systemsettingssanitize.Snapshot{
		Theme:            settings.Theme,
		SmtpConfigJSON:   settings.SmtpConfig,
		MeetingNotesJSON: settings.MeetingNotesConfig,
	}), nil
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
	var settings systemSettingsRecord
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

	merged, err := systemsettingsmerge.ApplyMeetingNotesPatch(notesCfg, patch)
	if err != nil {
		return err
	}
	if err := m.encryptMeetingNotesSecrets(&merged); err != nil {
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

// encryptMeetingNotesSecrets encrypts any plaintext provider secrets left in the
// merged config. It is idempotent: already-encrypted values (detected by their
// ciphertext prefix) are left untouched, so only newly provided keys are written.
func (m *ProductAdminSystemSettingsModel) encryptMeetingNotesSecrets(cfg *MeetingNotesConfig) error {
	if cfg.Configs.Bailian != nil {
		if cfg.Configs.Bailian.AsrApiKey != "" && !m.isEncrypted(cfg.Configs.Bailian.AsrApiKey) {
			encrypted, err := m.encryptSecret(cfg.Configs.Bailian.AsrApiKey)
			if err != nil {
				return err
			}
			cfg.Configs.Bailian.AsrApiKey = encrypted
		}
		if cfg.Configs.Bailian.LlmApiKey != "" && !m.isEncrypted(cfg.Configs.Bailian.LlmApiKey) {
			encrypted, err := m.encryptSecret(cfg.Configs.Bailian.LlmApiKey)
			if err != nil {
				return err
			}
			cfg.Configs.Bailian.LlmApiKey = encrypted
		}
	}
	if cfg.Configs.ManagementPlatform != nil {
		if cfg.Configs.ManagementPlatform.ApiKey != "" && !m.isEncrypted(cfg.Configs.ManagementPlatform.ApiKey) {
			encrypted, err := m.encryptSecret(cfg.Configs.ManagementPlatform.ApiKey)
			if err != nil {
				return err
			}
			cfg.Configs.ManagementPlatform.ApiKey = encrypted
		}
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
	return systemsettingscrypto.EncryptSecret(m.secretKey, plaintext)
}

func (m *ProductAdminSystemSettingsModel) decryptSecret(ciphertext string) (string, error) {
	return systemsettingscrypto.DecryptSecret(m.secretKey, ciphertext)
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
