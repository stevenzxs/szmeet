// Package management implements the insights.Provider for the on-premise
// "management platform" (会管服务) meeting-notes backend. Unlike the cloud
// Bailian provider, credentials and endpoints come from the admin system
// settings at runtime (see pkg/models/insights.go applyMeetingNotesRuntimeCredentials)
// and are never hard-coded here.
//
// The platform exposes three standalone capabilities (see the Jigasi interface
// spec "接口规范-实时语音识别-V1.5.md" chapter 7):
//
//  1. Streaming ASR over WebSocket at platformUrl
//     (/v1/asr/stream/direct): 16-byte "AMR1" header + PCM16 S16LE mono frames.
//  2. Stage summary over HTTP POST at summaryUrl (/v1/ai/summary).
//  3. Meeting minutes over HTTP POST at minutesUrl (/v1/ai/minutes).
//
// The apiKey is optional by design: it maps to the ASR DIRECT_TOKEN and is
// managed by the Jigasi deployment config; the admin UI exposes no token field.
package management

import (
	"context"
	"fmt"
	"io"

	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/sirupsen/logrus"
)

// Provider implements insights.Provider for the management platform.
type Provider struct {
	account *config.ProviderAccount
	service *config.ServiceConfig
	logger  *logrus.Entry
}

// NewProvider creates a management-platform provider from a runtime account.
// The account options are expected to carry platform_url, summary_url and
// minutes_url; an empty apiKey is allowed (token is managed by the Jigasi
// deployment configuration).
func NewProvider(ctx context.Context, providerAccount *config.ProviderAccount, serviceConfig *config.ServiceConfig, log *logrus.Entry) (insights.Provider, error) {
	if providerAccount == nil {
		return nil, fmt.Errorf("management-platform provider requires an account")
	}
	if providerAccount.GetOptionsString("platform_url", "") == "" {
		return nil, fmt.Errorf("management-platform provider requires platform_url in options")
	}
	return &Provider{account: providerAccount, service: serviceConfig, logger: log}, nil
}

// CreateTranscription opens a streaming ASR WebSocket to the platform.
func (p *Provider) CreateTranscription(ctx context.Context, roomId, userId string, options []byte) (insights.TranscriptionStream, error) {
	platformURL := p.account.GetOptionsString("platform_url", "")
	if platformURL == "" {
		return nil, fmt.Errorf("management-platform provider is missing platform_url")
	}
	return newRealtimeStream(ctx, platformURL, p.account.Credentials.APIKey, roomId, userId, options, p.logger)
}

// TranslateText is not implemented for the management platform.
func (p *Provider) TranslateText(ctx context.Context, text, sourceLang string, targetLangs []string) (*plugnmeet.InsightsTextTranslationResult, error) {
	return nil, fmt.Errorf("TranslateText is not implemented for management-platform provider")
}

// SynthesizeText is not implemented for the management platform.
func (p *Provider) SynthesizeText(ctx context.Context, options []byte) (io.ReadCloser, error) {
	return nil, fmt.Errorf("SynthesizeText is not implemented for management-platform provider")
}

// GetSupportedLanguages returns the languages supported by the platform ASR.
func (p *Provider) GetSupportedLanguages(serviceType insights.ServiceType) []*plugnmeet.InsightsSupportedLangInfo {
	if serviceType == insights.ServiceTypeTranscription {
		return []*plugnmeet.InsightsSupportedLangInfo{
			{Code: "zh", Name: "中文", Locale: "zh-CN"},
			{Code: "en", Name: "English", Locale: "en-US"},
		}
	}
	return nil
}

// AITextChatStream is not implemented; summarization goes through the stage
// summary HTTP endpoint instead (see SummarizeWindow).
func (p *Provider) AITextChatStream(ctx context.Context, chatModel string, history []*plugnmeet.InsightsAITextChatContent) (<-chan *plugnmeet.InsightsAITextChatStreamResult, error) {
	return nil, fmt.Errorf("AITextChatStream is not implemented for management-platform provider")
}

// AIChatTextSummarize is not implemented; use SummarizeWindow for stage summaries.
func (p *Provider) AIChatTextSummarize(ctx context.Context, summarizeModel string, history []*plugnmeet.InsightsAITextChatContent) (string, uint32, uint32, error) {
	return "", 0, 0, fmt.Errorf("AIChatTextSummarize is not implemented for management-platform provider")
}

// StartBatchSummarizeAudioFile is not supported; the platform summarizes text,
// not audio files.
func (p *Provider) StartBatchSummarizeAudioFile(ctx context.Context, filePath, summarizeModel, userPrompt string) (jobId string, fileName string, err error) {
	return "", "", insights.ErrUnsupportedSummaryAudio
}

// CheckBatchJobStatus is not supported.
func (p *Provider) CheckBatchJobStatus(ctx context.Context, jobId string) (*insights.BatchJobResponse, error) {
	return &insights.BatchJobResponse{Status: insights.BatchJobStatusFailed, Error: "job not found"}, nil
}

// DeleteUploadedFile is a no-op for the management platform.
func (p *Provider) DeleteUploadedFile(ctx context.Context, fileName string) error {
	return nil
}
