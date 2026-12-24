package models

import (
	"context"
	"testing"

	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/sirupsen/logrus"
	"github.com/stretchr/testify/assert"
)

func newTestInsightsConfig(services map[insights.ServiceType]*config.ServiceConfig) *config.InsightsConfig {
	return &config.InsightsConfig{
		Enabled: true,
		Providers: map[config.ProviderType][]config.ProviderAccount{
			config.ProviderBailian: {
				{ID: "system-settings-bailian"},
			},
			config.ProviderAzure: {
				{
					ID:          "azure-default",
					Credentials: config.CredentialsConfig{APIKey: "test-key", Region: "eastus"},
				},
			},
		},
		Services: services,
	}
}

func newTestInsightsModel(conf *config.InsightsConfig) *InsightsModel {
	return &InsightsModel{
		appConfig: &config.AppConfig{Insights: conf},
		logger:    logrus.NewEntry(logrus.New()),
	}
}

// TestGetSupportedLanguagesForService_TranslationNotConfigured_ReturnsEmpty verifies the
// stable contract: asking for languages of a service type that isn't defined in
// insights.services must return HTTP-200 semantics (status=true) with an empty
// language list, not an error.
func TestGetSupportedLanguagesForService_TranslationNotConfigured_ReturnsEmpty(t *testing.T) {
	conf := newTestInsightsConfig(map[insights.ServiceType]*config.ServiceConfig{
		insights.ServiceTypeTranscription: {
			Provider: config.ProviderBailian,
			ID:       "system-settings-bailian",
		},
	})
	m := newTestInsightsModel(conf)

	langs, err := m.GetSupportedLanguagesForService(context.Background(), insights.ServiceTypeTranslation)
	assert.NoError(t, err)
	assert.NotNil(t, langs)
	assert.Empty(t, langs)
}

// TestGetSupportedLanguagesForService_InsightsNotConfigured_ReturnsError verifies that a
// deployment without any insights config fails loudly instead of panicking.
func TestGetSupportedLanguagesForService_InsightsNotConfigured_ReturnsError(t *testing.T) {
	m := newTestInsightsModel(nil)

	langs, err := m.GetSupportedLanguagesForService(context.Background(), insights.ServiceTypeTranslation)
	assert.Error(t, err)
	assert.Nil(t, langs)
}

// TestGetSupportedLanguagesForService_ConfiguredService_ReturnsLanguages verifies the
// happy path for a configured service (Azure has an offline, hard-coded language map and
// skips the system-settings credential bridge, so no DB is needed here).
func TestGetSupportedLanguagesForService_ConfiguredService_ReturnsLanguages(t *testing.T) {
	conf := newTestInsightsConfig(map[insights.ServiceType]*config.ServiceConfig{
		insights.ServiceTypeTranscription: {
			Provider: config.ProviderAzure,
			ID:       "azure-default",
		},
	})
	m := newTestInsightsModel(conf)

	langs, err := m.GetSupportedLanguagesForService(context.Background(), insights.ServiceTypeTranscription)
	assert.NoError(t, err)
	assert.NotEmpty(t, langs)
}

// TestGetSupportedLanguagesForService_ConfiguredButAccountMissing_ReturnsError verifies
// that a service referencing a non-existent account still surfaces a visible error,
// because the deployment intends to offer the service but is misconfigured.
func TestGetSupportedLanguagesForService_ConfiguredButAccountMissing_ReturnsError(t *testing.T) {
	conf := newTestInsightsConfig(map[insights.ServiceType]*config.ServiceConfig{
		insights.ServiceTypeTranslation: {
			Provider: config.ProviderAzure,
			ID:       "azure-missing-account",
		},
	})
	m := newTestInsightsModel(conf)

	langs, err := m.GetSupportedLanguagesForService(context.Background(), insights.ServiceTypeTranslation)
	assert.Error(t, err)
	assert.Nil(t, langs)
}

func newRoomCreateReqWithTranslation(isAllowTranslation bool) *plugnmeet.CreateRoomReq {
	return &plugnmeet.CreateRoomReq{
		RoomId: "contract-test-room",
		Metadata: &plugnmeet.RoomMetadata{
			RoomTitle: "contract-test-room",
			RoomFeatures: &plugnmeet.RoomCreateFeatures{
				InsightsFeatures: &plugnmeet.InsightsFeatures{
					IsAllow: true,
					TranscriptionFeatures: &plugnmeet.InsightsTranscriptionFeatures{
						IsAllow:            true,
						IsAllowTranslation: isAllowTranslation,
					},
				},
			},
		},
	}
}

// TestSetRoomDefaults_ClampsTranslationCapability_WhenServiceUnavailable verifies Plan A
// step 1: clients default isAllowTranslation=true, but a deployment without a configured
// translation service must not advertise subtitle translation in room metadata.
func TestSetRoomDefaults_ClampsTranslationCapability_WhenServiceUnavailable(t *testing.T) {
	m := &RoomModel{app: &config.AppConfig{
		Insights: newTestInsightsConfig(map[insights.ServiceType]*config.ServiceConfig{
			insights.ServiceTypeTranscription: {
				Provider: config.ProviderBailian,
				ID:       "system-settings-bailian",
			},
		}),
	}}

	r := newRoomCreateReqWithTranslation(true)
	m.setRoomDefaults(r)

	assert.False(t, r.Metadata.RoomFeatures.InsightsFeatures.TranscriptionFeatures.IsAllowTranslation)
}

// TestSetRoomDefaults_KeepsTranslationCapability_WhenServiceConfigured verifies the clamp
// only applies when the translation service is unavailable.
func TestSetRoomDefaults_KeepsTranslationCapability_WhenServiceConfigured(t *testing.T) {
	m := &RoomModel{app: &config.AppConfig{
		Insights: newTestInsightsConfig(map[insights.ServiceType]*config.ServiceConfig{
			insights.ServiceTypeTranscription: {
				Provider: config.ProviderBailian,
				ID:       "system-settings-bailian",
			},
			insights.ServiceTypeTranslation: {
				Provider: config.ProviderAzure,
				ID:       "azure-default",
			},
		}),
	}}

	r := newRoomCreateReqWithTranslation(true)
	m.setRoomDefaults(r)

	assert.True(t, r.Metadata.RoomFeatures.InsightsFeatures.TranscriptionFeatures.IsAllowTranslation)
}
