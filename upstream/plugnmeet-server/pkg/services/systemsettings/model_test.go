package systemsettings

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/internal/smtptest"
	"github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/crypto"
	"github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/merge"
	"github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/types"
	"github.com/sirupsen/logrus"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"go.uber.org/fx"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
)

const (
	testServerSecret = "0123456789abcdef0123456789abcdef"
	// Config file path used by the old DI wiring; it must never be used as a
	// credential encryption key by the fixed model.
	legacyWrongKey = "/config.yaml"
)

func newSystemSettingsTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	gdb, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "system_settings.db")), &gorm.Config{
		Logger: gormlogger.Default.LogMode(gormlogger.Silent),
	})
	require.NoError(t, err)
	require.NoError(t, gdb.AutoMigrate(&systemSettingsRecord{}))
	return gdb
}

func testLogger() *logrus.Logger {
	logger := logrus.New()
	logger.SetLevel(logrus.PanicLevel)
	return logger
}

func testAppConfig(secret string) *config.AppConfig {
	return &config.AppConfig{Client: config.ClientInfo{Secret: secret}}
}

func testAppConfigWithFromName(secret, fromName string) *config.AppConfig {
	cfg := testAppConfig(secret)
	cfg.ProductAuth = &config.ProductAuthConfig{Email: config.EmailConfig{FromName: fromName}}
	return cfg
}

func boolPtr(v bool) *bool       { return &v }
func stringPtr(v string) *string { return &v }

// This test mirrors main.go/fx_app.go: main.go supplies the config file path as
// a plain string, and ModelModule registers NewProductAdminSystemSettingsModel
// directly with fx. The old constructor accepted secretKey string, so fx
// injected the config file path here while Insights/Janitor passed
// Client.Secret manually. The fixed constructor takes *config.AppConfig.
func TestSystemSettingsModelDIUsesClientSecret(t *testing.T) {
	gdb := newSystemSettingsTestDB(t)
	logger := testLogger()
	appCfg := testAppConfig(testServerSecret)

	var model *ProductAdminSystemSettingsModel
	app := fx.New(
		fx.NopLogger,
		fx.Supply(legacyWrongKey),
		fx.Provide(func(configFile string) *config.AppConfig {
			require.Equal(t, legacyWrongKey, configFile)
			return appCfg
		}),
		fx.Provide(func() *gorm.DB { return gdb }),
		fx.Provide(func() *logrus.Logger { return logger }),
		fx.Provide(NewProductAdminSystemSettingsModel),
		fx.Populate(&model),
	)
	require.NoError(t, app.Err())
	require.NotNil(t, model)

	assert.Equal(t, testServerSecret, model.secretKey)
	assert.NotEqual(t, legacyWrongKey, model.secretKey)

	ctx := context.Background()
	asrKey := "synthetic-asr-plaintext-20261228"
	llmKey := "synthetic-llm-plaintext-20261228"
	err := model.UpdateMeetingNotes(ctx, 7, merge.MeetingNotesPatch{
		Enabled:        boolPtr(true),
		Provider:       stringPtr("bailian"),
		ConfigProvider: "bailian",
		Config: map[string]interface{}{
			"workspaceId": "ws-test",
			"asrAppKey":   "qwen-audio-test",
			"asrApiKey":   asrKey,
			"llmApiKey":   llmKey,
		},
	})
	require.NoError(t, err)

	var row systemSettingsRecord
	require.NoError(t, gdb.First(&row, systemSettingsSingleton).Error)
	assert.NotContains(t, row.MeetingNotesConfig, asrKey)
	assert.NotContains(t, row.MeetingNotesConfig, llmKey)

	var stored types.MeetingNotesConfig
	require.NoError(t, json.Unmarshal([]byte(row.MeetingNotesConfig), &stored))
	require.NotNil(t, stored.Configs.Bailian)
	require.NotEqual(t, asrKey, stored.Configs.Bailian.AsrApiKey)
	require.NotEqual(t, llmKey, stored.Configs.Bailian.LlmApiKey)

	decryptedAsr, err := crypto.DecryptSecret(testServerSecret, stored.Configs.Bailian.AsrApiKey)
	require.NoError(t, err)
	assert.Equal(t, asrKey, decryptedAsr)
	_, errWrongKey := crypto.DecryptSecret(legacyWrongKey, stored.Configs.Bailian.AsrApiKey)
	require.Error(t, errWrongKey)

	runtimeCfg, err := model.GetMeetingNotesRuntimeConfig(ctx)
	require.NoError(t, err)
	assert.True(t, runtimeCfg.Enabled)
	assert.Equal(t, "bailian", runtimeCfg.Provider)
	assert.Equal(t, asrKey, runtimeCfg.BailianAsrApiKey)
	assert.Equal(t, llmKey, runtimeCfg.BailianLlmApiKey)

	settings, err := model.GetSettings(ctx)
	require.NoError(t, err)
	notes := settings["meetingNotes"].(map[string]interface{})
	configs := notes["configs"].(map[string]interface{})
	bailian := configs["bailian"].(map[string]interface{})
	assert.Equal(t, false, bailian["asrApiKeyNeedsReentry"])
	assert.Equal(t, false, bailian["llmApiKeyNeedsReentry"])
}

func TestLegacyCredentialsNeedReentryAndCanBeSafelyReSaved(t *testing.T) {
	gdb := newSystemSettingsTestDB(t)
	logger := testLogger()
	model := NewProductAdminSystemSettingsModel(gdb, testAppConfig(testServerSecret), logger)
	ctx := context.Background()

	legacyAsr, err := crypto.EncryptSecret(legacyWrongKey, "legacy-asr-secret")
	require.NoError(t, err)
	legacyLlm, err := crypto.EncryptSecret(legacyWrongKey, "legacy-llm-secret")
	require.NoError(t, err)
	legacyJSON, err := json.Marshal(MeetingNotesConfig{
		Enabled:  true,
		Provider: "bailian",
		Configs: MeetingNotesConfigs{
			Bailian: &BailianConfig{
				AsrApiKey:       legacyAsr,
				AsrAppKey:       "qwen-audio-test",
				SummaryEndpoint: "https://example.invalid/chat/completions",
				WorkspaceId:     "ws-test",
				LlmApiKey:       legacyLlm,
				LlmModelId:      "qwen-test",
			},
		},
	})
	require.NoError(t, err)
	require.NoError(t, gdb.Create(&systemSettingsRecord{
		ID:                 systemSettingsSingleton,
		Theme:              "light",
		MeetingNotesConfig: string(legacyJSON),
	}).Error)

	// Detection marks unreadable legacy ciphertext without trying the old key
	// and without exposing any secrets.
	settings, err := model.GetSettings(ctx)
	require.NoError(t, err)
	rawSettings, err := json.Marshal(settings)
	require.NoError(t, err)
	assert.NotContains(t, string(rawSettings), legacyAsr)
	assert.NotContains(t, string(rawSettings), "legacy-asr-secret")
	notes := settings["meetingNotes"].(map[string]interface{})
	configs := notes["configs"].(map[string]interface{})
	bailian := configs["bailian"].(map[string]interface{})
	assert.Equal(t, true, bailian["asrApiKeyConfigured"])
	assert.Equal(t, true, bailian["llmApiKeyConfigured"])
	assert.Equal(t, true, bailian["asrApiKeyNeedsReentry"])
	assert.Equal(t, true, bailian["llmApiKeyNeedsReentry"])

	_, err = model.GetMeetingNotesRuntimeConfig(ctx)
	require.Error(t, err)
	assert.True(t, errors.Is(err, ErrSecretNeedsReentry))

	// A new plaintext secret that looks like base64 must still be encrypted on
	// re-save (old IsEncrypted-only heuristic would have stored it as plaintext).
	reenteredAsr := base64.StdEncoding.EncodeToString([]byte("new-asr-plaintext-value"))
	require.NoError(t, model.UpdateMeetingNotes(ctx, 9, merge.MeetingNotesPatch{
		ConfigProvider: "bailian",
		Config:         map[string]interface{}{"asrApiKey": reenteredAsr},
	}))

	var row systemSettingsRecord
	require.NoError(t, gdb.First(&row, systemSettingsSingleton).Error)
	assert.NotContains(t, row.MeetingNotesConfig, reenteredAsr)
	var stored types.MeetingNotesConfig
	require.NoError(t, json.Unmarshal([]byte(row.MeetingNotesConfig), &stored))
	require.NotNil(t, stored.Configs.Bailian)
	decryptedAsr, err := crypto.DecryptSecret(testServerSecret, stored.Configs.Bailian.AsrApiKey)
	require.NoError(t, err)
	assert.Equal(t, reenteredAsr, decryptedAsr)
	// The untouched legacy LLM ciphertext remains byte-identical (no double
	// encryption and no attempt to migrate it by guessing the old key).
	assert.Equal(t, legacyLlm, stored.Configs.Bailian.LlmApiKey)

	settings, err = model.GetSettings(ctx)
	require.NoError(t, err)
	bailian = settings["meetingNotes"].(map[string]interface{})["configs"].(map[string]interface{})["bailian"].(map[string]interface{})
	assert.Equal(t, false, bailian["asrApiKeyNeedsReentry"])
	assert.Equal(t, true, bailian["llmApiKeyNeedsReentry"])

	// Non-secret edits preserve both stored ciphertexts verbatim.
	require.NoError(t, model.UpdateMeetingNotes(ctx, 9, merge.MeetingNotesPatch{
		ConfigProvider: "bailian",
		Config:         map[string]interface{}{"workspaceId": "ws-updated"},
	}))
	require.NoError(t, gdb.First(&row, systemSettingsSingleton).Error)
	var afterNonSecret types.MeetingNotesConfig
	require.NoError(t, json.Unmarshal([]byte(row.MeetingNotesConfig), &afterNonSecret))
	assert.Equal(t, stored.Configs.Bailian.AsrApiKey, afterNonSecret.Configs.Bailian.AsrApiKey)
	assert.Equal(t, legacyLlm, afterNonSecret.Configs.Bailian.LlmApiKey)
	assert.Equal(t, "ws-updated", afterNonSecret.Configs.Bailian.WorkspaceId)

	// Runtime still requires re-entry of the second credential.
	_, err = model.GetMeetingNotesRuntimeConfig(ctx)
	require.Error(t, err)
	assert.True(t, errors.Is(err, ErrSecretNeedsReentry))

	// Re-enter the second credential; runtime now succeeds.
	newLlm := "synthetic-llm-plaintext-20261228"
	require.NoError(t, model.UpdateMeetingNotes(ctx, 9, merge.MeetingNotesPatch{
		ConfigProvider: "bailian",
		Config:         map[string]interface{}{"llmApiKey": newLlm},
	}))
	runtimeCfg, err := model.GetMeetingNotesRuntimeConfig(ctx)
	require.NoError(t, err)
	assert.Equal(t, reenteredAsr, runtimeCfg.BailianAsrApiKey)
	assert.Equal(t, newLlm, runtimeCfg.BailianLlmApiKey)

	// Echoing the existing stored ciphertext back keeps it unchanged.
	require.NoError(t, gdb.First(&row, systemSettingsSingleton).Error)
	require.NoError(t, json.Unmarshal([]byte(row.MeetingNotesConfig), &stored))
	echoed := stored.Configs.Bailian.AsrApiKey
	require.NoError(t, model.UpdateMeetingNotes(ctx, 9, merge.MeetingNotesPatch{
		ConfigProvider: "bailian",
		Config:         map[string]interface{}{"asrApiKey": echoed},
	}))
	require.NoError(t, gdb.First(&row, systemSettingsSingleton).Error)
	var afterEcho types.MeetingNotesConfig
	require.NoError(t, json.Unmarshal([]byte(row.MeetingNotesConfig), &afterEcho))
	assert.Equal(t, echoed, afterEcho.Configs.Bailian.AsrApiKey)
}

func TestSMTPSavedCredentialUsesClientSecretAndLegacyNeedsReentry(t *testing.T) {
	gdb := newSystemSettingsTestDB(t)
	model := NewProductAdminSystemSettingsModel(gdb, testAppConfig(testServerSecret), testLogger())
	ctx := context.Background()

	legacyPassword, err := crypto.EncryptSecret(legacyWrongKey, "legacy-smtp-password")
	require.NoError(t, err)
	legacySMTP, err := json.Marshal(SmtpConfig{
		Server:      "127.0.0.1",
		Port:        2525,
		Encryption:  "NONE",
		Username:    "smtp-user",
		Password:    legacyPassword,
		FromAddress: "noreply@example.invalid",
		FromName:    "Test",
	})
	require.NoError(t, err)
	require.NoError(t, gdb.Create(&systemSettingsRecord{
		ID:         systemSettingsSingleton,
		Theme:      "light",
		SmtpConfig: string(legacySMTP),
	}).Error)

	settings, err := model.GetSettings(ctx)
	require.NoError(t, err)
	smtp := settings["smtp"].(map[string]interface{})
	assert.Equal(t, true, smtp["passwordConfigured"])
	assert.Equal(t, true, smtp["passwordNeedsReentry"])
	assert.NotContains(t, smtp, "password")

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	defer ln.Close()
	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			_ = conn.Close()
		}
	}()
	host, portStr, err := net.SplitHostPort(ln.Addr().String())
	require.NoError(t, err)
	port, err := strconv.Atoi(portStr)
	require.NoError(t, err)

	// Changing only the server preserves the unreadable legacy password and
	// should not attempt to decrypt or re-encrypt it.
	require.NoError(t, model.UpdateSMTP(ctx, 3, SmtpConfig{
		Server:      host,
		Port:        port,
		Encryption:  "NONE",
		Username:    "smtp-user",
		FromAddress: "noreply@example.invalid",
		FromName:    "Test",
	}))
	var row systemSettingsRecord
	require.NoError(t, gdb.First(&row, systemSettingsSingleton).Error)
	var stored SmtpConfig
	require.NoError(t, json.Unmarshal([]byte(row.SmtpConfig), &stored))
	assert.Equal(t, legacyPassword, stored.Password)
	settings, err = model.GetSettings(ctx)
	require.NoError(t, err)
	assert.Equal(t, true, settings["smtp"].(map[string]interface{})["passwordNeedsReentry"])

	// Re-entering a new password encrypts with Client.Secret and clears the
	// re-entry status.
	newPassword := "synthetic-smtp-password-20261228"
	require.NoError(t, model.UpdateSMTP(ctx, 4, SmtpConfig{
		Server:      host,
		Port:        port,
		Encryption:  "NONE",
		Username:    "smtp-user",
		Password:    newPassword,
		FromAddress: "noreply@example.invalid",
		FromName:    "Test",
	}))
	require.NoError(t, gdb.First(&row, systemSettingsSingleton).Error)
	stored = SmtpConfig{}
	require.NoError(t, json.Unmarshal([]byte(row.SmtpConfig), &stored))
	require.NotEqual(t, newPassword, stored.Password)
	decrypted, err := crypto.DecryptSecret(testServerSecret, stored.Password)
	require.NoError(t, err)
	assert.Equal(t, newPassword, decrypted)
	settings, err = model.GetSettings(ctx)
	require.NoError(t, err)
	smtp = settings["smtp"].(map[string]interface{})
	assert.Equal(t, false, smtp["passwordNeedsReentry"])

}

func TestManagementPlatformLegacyApiKeyCanBeReentered(t *testing.T) {
	gdb := newSystemSettingsTestDB(t)
	model := NewProductAdminSystemSettingsModel(gdb, testAppConfig(testServerSecret), testLogger())
	ctx := context.Background()

	legacyKey, err := crypto.EncryptSecret(legacyWrongKey, "legacy-mgmt-key")
	require.NoError(t, err)
	legacyJSON, err := json.Marshal(MeetingNotesConfig{
		Enabled:  true,
		Provider: "management-platform",
		Configs: MeetingNotesConfigs{
			ManagementPlatform: &ManagementPlatformConfig{
				PlatformUrl: "wss://example.invalid/asr",
				SummaryUrl:  "https://example.invalid/summary",
				MinutesUrl:  "https://example.invalid/minutes",
				ApiKey:      legacyKey,
			},
		},
	})
	require.NoError(t, err)
	require.NoError(t, gdb.Create(&systemSettingsRecord{
		ID:                 systemSettingsSingleton,
		Theme:              "light",
		MeetingNotesConfig: string(legacyJSON),
	}).Error)

	settings, err := model.GetSettings(ctx)
	require.NoError(t, err)
	mp := settings["meetingNotes"].(map[string]interface{})["configs"].(map[string]interface{})["management-platform"].(map[string]interface{})
	assert.Equal(t, true, mp["apiKeyConfigured"])
	assert.Equal(t, true, mp["apiKeyNeedsReentry"])
	_, err = model.GetMeetingNotesRuntimeConfig(ctx)
	require.ErrorIs(t, err, ErrSecretNeedsReentry)

	newKey := "synthetic-mgmt-api-key-20261228"
	require.NoError(t, model.UpdateMeetingNotes(ctx, 5, merge.MeetingNotesPatch{
		ConfigProvider: "management-platform",
		Config:         map[string]interface{}{"apiKey": newKey},
	}))
	var row systemSettingsRecord
	require.NoError(t, gdb.First(&row, systemSettingsSingleton).Error)
	assert.NotContains(t, row.MeetingNotesConfig, newKey)
	var stored types.MeetingNotesConfig
	require.NoError(t, json.Unmarshal([]byte(row.MeetingNotesConfig), &stored))
	decrypted, err := crypto.DecryptSecret(testServerSecret, stored.Configs.ManagementPlatform.ApiKey)
	require.NoError(t, err)
	assert.Equal(t, newKey, decrypted)

	settings, err = model.GetSettings(ctx)
	require.NoError(t, err)
	mp = settings["meetingNotes"].(map[string]interface{})["configs"].(map[string]interface{})["management-platform"].(map[string]interface{})
	assert.Equal(t, false, mp["apiKeyNeedsReentry"])
	runtimeCfg, err := model.GetMeetingNotesRuntimeConfig(ctx)
	require.NoError(t, err)
	assert.Equal(t, newKey, runtimeCfg.MgmtApiKey)
}

func TestGetSMTPRuntimeConfigAndSendTestEmailShareTransport(t *testing.T) {
	gdb := newSystemSettingsTestDB(t)
	model := NewProductAdminSystemSettingsModel(gdb, testAppConfig(testServerSecret), testLogger())
	ctx := context.Background()

	srv, err := smtptest.New("smtp-user", "smtp-pass")
	require.NoError(t, err)
	defer srv.Close()
	host, port := srv.Addr()

	encryptedPassword, err := crypto.EncryptSecret(testServerSecret, "smtp-pass")
	require.NoError(t, err)
	raw, err := json.Marshal(SmtpConfig{
		Server:      host,
		Port:        port,
		Encryption:  "NONE",
		Username:    "smtp-user",
		Password:    encryptedPassword,
		FromAddress: "noreply@example.invalid",
		FromName:    "会聚会议",
	})
	require.NoError(t, err)
	require.NoError(t, gdb.Create(&systemSettingsRecord{
		ID:         systemSettingsSingleton,
		Theme:      "light",
		SmtpConfig: string(raw),
	}).Error)

	cfg, err := model.GetSMTPRuntimeConfig(ctx)
	require.NoError(t, err)
	assert.Equal(t, host, cfg.Server)
	assert.Equal(t, port, cfg.Port)
	assert.Equal(t, "smtp-user", cfg.Username)
	assert.Equal(t, "smtp-pass", cfg.Password)
	// Legacy saved 会聚会议 falls back to default 云会议 when startup config is empty.
	assert.Equal(t, "云会议", cfg.FromName)

	require.NoError(t, model.SendTestEmail(ctx, "admin-test@example.invalid"))
	msgs := srv.Messages()
	require.Len(t, msgs, 1)
	assert.Contains(t, msgs[0].To, "admin-test@example.invalid")
	assert.Equal(t, "smtp-user", msgs[0].AuthUser)
	assert.Equal(t, "smtp-pass", msgs[0].AuthPass)
	assert.Contains(t, msgs[0].Data, "From: 云会议 <noreply@example.invalid>")
	assert.Contains(t, msgs[0].Data, "Subject: [云会议] SMTP 配置测试")
	assert.True(t, strings.Contains(msgs[0].Data, "这是一封测试邮件"))
	assert.Contains(t, msgs[0].Data, "云会议（szmeet.whclaw.top）")
}

func TestSMTPFromNameResolutionAndSettingsResponse(t *testing.T) {
	ctx := context.Background()
	srv, err := smtptest.New("", "")
	require.NoError(t, err)
	defer srv.Close()
	host, port := srv.Addr()

	cases := []struct {
		name        string
		saved       string
		startup     string
		wantRuntime string
		wantGet     string
	}{
		{"saved current brand", "云会议", "启动自定义", "云会议", "云会议"},
		{"saved legacy plugNmeet falls back to startup", "plugNmeet", "启动自定义", "启动自定义", "启动自定义"},
		{"saved legacy 会聚会议 falls back to startup", "会聚会议", "启动自定义", "启动自定义", "启动自定义"},
		{"saved legacy comparison trims and ignores case", "  PlugNMeEt  ", "启动自定义", "启动自定义", "启动自定义"},
		{"saved empty falls back to startup", "   ", "启动自定义", "启动自定义", "启动自定义"},
		{"custom saved value preserved", "  我的会议  ", "启动自定义", "我的会议", "我的会议"},
		{"startup empty falls back to default", "plugNmeet", "", "云会议", "云会议"},
		{"startup legacy falls back to default", "会聚会议", "会聚会议", "云会议", "云会议"},
		{"both empty falls back to default", "", "", "云会议", "云会议"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			gdb := newSystemSettingsTestDB(t)
			model := NewProductAdminSystemSettingsModel(gdb, testAppConfigWithFromName(testServerSecret, tc.startup), testLogger())
			raw, err := json.Marshal(SmtpConfig{
				Server: host, Port: port, Encryption: "NONE",
				FromAddress: "noreply@example.invalid", FromName: tc.saved,
			})
			require.NoError(t, err)
			require.NoError(t, gdb.Create(&systemSettingsRecord{
				ID: systemSettingsSingleton, Theme: "light", SmtpConfig: string(raw),
			}).Error)

			cfg, err := model.GetSMTPRuntimeConfig(ctx)
			require.NoError(t, err)
			assert.Equal(t, tc.wantRuntime, cfg.FromName)

			settings, err := model.GetSettings(ctx)
			require.NoError(t, err)
			smtp := settings["smtp"].(map[string]interface{})
			assert.Equal(t, tc.wantGet, smtp["fromName"])

			// The database retains the admin's explicit saved value; only the
			// API response/runtime apply fallback resolution.
			var row systemSettingsRecord
			require.NoError(t, gdb.First(&row, systemSettingsSingleton).Error)
			var stored SmtpConfig
			require.NoError(t, json.Unmarshal([]byte(row.SmtpConfig), &stored))
			assert.Equal(t, tc.saved, stored.FromName)
		})
	}
}

func TestUpdateSMTPFromNameValidationSaveAndImmediateEffect(t *testing.T) {
	ctx := context.Background()
	srv, err := smtptest.New("", "")
	require.NoError(t, err)
	defer srv.Close()
	host, port := srv.Addr()

	baseCfg := func(fromName string) SmtpConfig {
		return SmtpConfig{
			Server: host, Port: port, Encryption: "NONE",
			FromAddress: "noreply@example.invalid", FromName: fromName,
		}
	}

	t.Run("invalid values rejected with 400-mapped sentinel", func(t *testing.T) {
		gdb := newSystemSettingsTestDB(t)
		model := NewProductAdminSystemSettingsModel(gdb, testAppConfigWithFromName(testServerSecret, "启动自定义"), testLogger())
		for _, raw := range []string{
			strings.Repeat("名", 129),
			"bad\r\nname",
			"bad\nname",
			"bad\x00name",
			string([]byte{0xff, 0xfe}),
		} {
			err := model.UpdateSMTP(ctx, 1, baseCfg(raw))
			require.ErrorIs(t, err, ErrInvalidSMTPFromName, "fromName %q", raw)
		}
		var count int64
		require.NoError(t, gdb.Model(&systemSettingsRecord{}).Count(&count).Error)
		assert.Zero(t, count, "invalid fromName must not persist settings")
	})

	t.Run("save trims, takes effect immediately, empty falls back, legacy falls back", func(t *testing.T) {
		gdb := newSystemSettingsTestDB(t)
		model := NewProductAdminSystemSettingsModel(gdb, testAppConfigWithFromName(testServerSecret, "启动自定义"), testLogger())

		// Explicit valid custom/current value is trimmed and stored as saved.
		require.NoError(t, model.UpdateSMTP(ctx, 1, baseCfg("  云会议  ")))
		cfg, err := model.GetSMTPRuntimeConfig(ctx)
		require.NoError(t, err)
		assert.Equal(t, "云会议", cfg.FromName)
		settings, err := model.GetSettings(ctx)
		require.NoError(t, err)
		assert.Equal(t, "云会议", settings["smtp"].(map[string]interface{})["fromName"])
		require.NoError(t, model.SendTestEmail(ctx, "first@example.invalid"))
		msgs := srv.Messages()
		require.Len(t, msgs, 1)
		assert.Contains(t, msgs[0].Data, "From: 云会议 <noreply@example.invalid>")

		// Empty is allowed and falls back to startup config.
		require.NoError(t, model.UpdateSMTP(ctx, 1, baseCfg("   ")))
		cfg, err = model.GetSMTPRuntimeConfig(ctx)
		require.NoError(t, err)
		assert.Equal(t, "启动自定义", cfg.FromName)
		settings, err = model.GetSettings(ctx)
		require.NoError(t, err)
		assert.Equal(t, "启动自定义", settings["smtp"].(map[string]interface{})["fromName"])
		require.NoError(t, model.SendTestEmail(ctx, "second@example.invalid"))
		msgs = srv.Messages()
		require.Len(t, msgs, 2)
		assert.Contains(t, msgs[1].Data, "From: 启动自定义 <noreply@example.invalid>")

		// Legacy value is stored explicitly but resolves to startup config.
		require.NoError(t, model.UpdateSMTP(ctx, 1, baseCfg("plugNmeet")))
		cfg, err = model.GetSMTPRuntimeConfig(ctx)
		require.NoError(t, err)
		assert.Equal(t, "启动自定义", cfg.FromName)
		var row systemSettingsRecord
		require.NoError(t, gdb.First(&row, systemSettingsSingleton).Error)
		var stored SmtpConfig
		require.NoError(t, json.Unmarshal([]byte(row.SmtpConfig), &stored))
		assert.Equal(t, "plugNmeet", stored.FromName)
		require.NoError(t, model.SendTestEmail(ctx, "third@example.invalid"))
		msgs = srv.Messages()
		require.Len(t, msgs, 3)
		assert.Contains(t, msgs[2].Data, "From: 启动自定义 <noreply@example.invalid>")
	})
}

func TestGetSMTPRuntimeConfigErrors(t *testing.T) {
	ctx := context.Background()
	wrongSecretCipher, err := crypto.EncryptSecret(legacyWrongKey, "legacy-password")
	require.NoError(t, err)

	t.Run("missing row", func(t *testing.T) {
		gdb := newSystemSettingsTestDB(t)
		model := NewProductAdminSystemSettingsModel(gdb, testAppConfig(testServerSecret), testLogger())
		_, err := model.GetSMTPRuntimeConfig(ctx)
		require.ErrorIs(t, err, ErrSMTPNotConfigured)
		require.ErrorIs(t, model.SendTestEmail(ctx, "to@example.invalid"), ErrSMTPNotConfigured)
	})

	t.Run("empty saved config", func(t *testing.T) {
		gdb := newSystemSettingsTestDB(t)
		model := NewProductAdminSystemSettingsModel(gdb, testAppConfig(testServerSecret), testLogger())
		require.NoError(t, gdb.Create(&systemSettingsRecord{ID: systemSettingsSingleton, Theme: "light", SmtpConfig: "  "}).Error)
		_, err := model.GetSMTPRuntimeConfig(ctx)
		require.ErrorIs(t, err, ErrSMTPNotConfigured)
	})

	t.Run("invalid JSON", func(t *testing.T) {
		gdb := newSystemSettingsTestDB(t)
		model := NewProductAdminSystemSettingsModel(gdb, testAppConfig(testServerSecret), testLogger())
		require.NoError(t, gdb.Create(&systemSettingsRecord{ID: systemSettingsSingleton, Theme: "light", SmtpConfig: `{"server":`}).Error)
		_, err := model.GetSMTPRuntimeConfig(ctx)
		require.ErrorIs(t, err, ErrInvalidSMTPConfig)
		// Admin test-email endpoint keeps its historical SMTP_NOT_CONFIGURED response.
		require.ErrorIs(t, model.SendTestEmail(ctx, "to@example.invalid"), ErrSMTPNotConfigured)
	})

	t.Run("invalid server or port", func(t *testing.T) {
		gdb := newSystemSettingsTestDB(t)
		model := NewProductAdminSystemSettingsModel(gdb, testAppConfig(testServerSecret), testLogger())
		raw, err := json.Marshal(SmtpConfig{Server: "", Port: 0})
		require.NoError(t, err)
		require.NoError(t, gdb.Create(&systemSettingsRecord{ID: systemSettingsSingleton, Theme: "light", SmtpConfig: string(raw)}).Error)
		_, err = model.GetSMTPRuntimeConfig(ctx)
		require.ErrorIs(t, err, ErrInvalidSMTPConfig)
	})

	t.Run("decrypt failure", func(t *testing.T) {
		gdb := newSystemSettingsTestDB(t)
		model := NewProductAdminSystemSettingsModel(gdb, testAppConfig(testServerSecret), testLogger())
		raw, err := json.Marshal(SmtpConfig{
			Server: "127.0.0.1", Port: 2525, Encryption: "NONE",
			Username: "smtp-user", Password: wrongSecretCipher,
			FromAddress: "noreply@example.invalid",
		})
		require.NoError(t, err)
		require.NoError(t, gdb.Create(&systemSettingsRecord{ID: systemSettingsSingleton, Theme: "light", SmtpConfig: string(raw)}).Error)
		_, err = model.GetSMTPRuntimeConfig(ctx)
		require.ErrorIs(t, err, ErrSecretNeedsReentry)
		require.ErrorIs(t, model.SendTestEmail(ctx, "to@example.invalid"), ErrSecretNeedsReentry)
	})

	t.Run("connection failure", func(t *testing.T) {
		gdb := newSystemSettingsTestDB(t)
		model := NewProductAdminSystemSettingsModel(gdb, testAppConfig(testServerSecret), testLogger())
		ln, err := net.Listen("tcp", "127.0.0.1:0")
		require.NoError(t, err)
		host, portStr, err := net.SplitHostPort(ln.Addr().String())
		require.NoError(t, err)
		port, err := strconv.Atoi(portStr)
		require.NoError(t, err)
		require.NoError(t, ln.Close())

		raw, err := json.Marshal(SmtpConfig{
			Server: host, Port: port, Encryption: "NONE",
			FromAddress: "noreply@example.invalid",
		})
		require.NoError(t, err)
		require.NoError(t, gdb.Create(&systemSettingsRecord{ID: systemSettingsSingleton, Theme: "light", SmtpConfig: string(raw)}).Error)
		_, err = model.GetSMTPRuntimeConfig(ctx)
		require.NoError(t, err)
		require.ErrorIs(t, model.SendTestEmail(ctx, "to@example.invalid"), ErrEmailSendFailed)
	})
}
