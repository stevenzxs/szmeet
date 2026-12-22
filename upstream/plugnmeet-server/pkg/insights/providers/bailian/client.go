package bailian

import (
	"context"
	"fmt"
	"io"

	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/sirupsen/logrus"
)

// BailianProvider implements the insights.Provider interface for Alibaba Cloud Bailian services.
type BailianProvider struct {
	account *config.ProviderAccount
	service *config.ServiceConfig
	logger  *logrus.Entry
}

// NewProvider creates a new Bailian AI provider.
func NewProvider(ctx context.Context, providerAccount *config.ProviderAccount, serviceConfig *config.ServiceConfig, log *logrus.Entry) (insights.Provider, error) {
	if providerAccount.Credentials.APIKey == "" {
		return nil, fmt.Errorf("bailian provider requires api_key")
	}

	// Validate required options
	workspaceID := providerAccount.GetOptionsString("workspace_id", "")
	if workspaceID == "" {
		return nil, fmt.Errorf("bailian provider requires workspace_id in options")
	}

	region := providerAccount.GetOptionsString("region", "cn-beijing")
	if region != "cn-beijing" && region != "ap-southeast-1" {
		return nil, fmt.Errorf("bailian provider region must be 'cn-beijing' or 'ap-southeast-1', got: %s", region)
	}

	return &BailianProvider{
		account: providerAccount,
		service: serviceConfig,
		logger:  log,
	}, nil
}

// CreateTranscription initializes a real-time transcription stream for Bailian ASR.
func (p *BailianProvider) CreateTranscription(ctx context.Context, roomId, userId string, options []byte) (insights.TranscriptionStream, error) {
	asrModel := p.account.GetOptionsString("asr_model", "qwen3-asr-flash-realtime")
	workspaceID := p.account.GetOptionsString("workspace_id", "")
	region := p.account.GetOptionsString("region", "cn-beijing")
	apiKey := p.account.Credentials.APIKey

	return newRealtimeStream(ctx, workspaceID, region, asrModel, apiKey, roomId, userId, options, p.logger)
}

// TranslateText is not implemented for Bailian provider.
func (p *BailianProvider) TranslateText(ctx context.Context, text, sourceLang string, targetLangs []string) (*plugnmeet.InsightsTextTranslationResult, error) {
	return nil, fmt.Errorf("TranslateText is not implemented for bailian provider")
}

// SynthesizeText is not implemented for Bailian provider.
func (p *BailianProvider) SynthesizeText(ctx context.Context, options []byte) (io.ReadCloser, error) {
	return nil, fmt.Errorf("SynthesizeText is not implemented for bailian provider")
}

// GetSupportedLanguages returns supported languages for Bailian services.
func (p *BailianProvider) GetSupportedLanguages(serviceType insights.ServiceType) []*plugnmeet.InsightsSupportedLangInfo {
	if serviceType == insights.ServiceTypeTranscription {
		// Bailian ASR supports Chinese and English
		return []*plugnmeet.InsightsSupportedLangInfo{
			{Code: "zh", Name: "中文", Locale: "zh-CN"},
			{Code: "en", Name: "English", Locale: "en-US"},
		}
	}
	return nil
}

// AITextChatStream delegates to summarization (not streaming chat).
func (p *BailianProvider) AITextChatStream(ctx context.Context, chatModel string, history []*plugnmeet.InsightsAITextChatContent) (<-chan *plugnmeet.InsightsAITextChatStreamResult, error) {
	return nil, fmt.Errorf("AITextChatStream is not implemented for bailian provider, use AIChatTextSummarize instead")
}

// AIChatTextSummarize summarizes conversation history using Bailian LLM.
func (p *BailianProvider) AIChatTextSummarize(ctx context.Context, summarizeModel string, history []*plugnmeet.InsightsAITextChatContent) (string, uint32, uint32, error) {
	workspaceID := p.account.GetOptionsString("workspace_id", "")
	region := p.account.GetOptionsString("region", "cn-beijing")
	apiKey := p.account.Credentials.APIKey

	if summarizeModel == "" {
		summarizeModel = p.account.GetOptionsString("llm_model", "qwen-plus")
	}

	return summarize(ctx, workspaceID, region, apiKey, summarizeModel, history, p.logger)
}

// StartBatchSummarizeAudioFile starts an asynchronous summarization job for Bailian.
func (p *BailianProvider) StartBatchSummarizeAudioFile(ctx context.Context, filePath, summarizeModel, userPrompt string) (jobId string, fileName string, err error) {
	workspaceID := p.account.GetOptionsString("workspace_id", "")
	region := p.account.GetOptionsString("region", "cn-beijing")
	apiKey := p.account.Credentials.APIKey

	if summarizeModel == "" {
		summarizeModel = p.account.GetOptionsString("llm_model", "qwen-plus")
	}

	return startBatchSummarize(ctx, workspaceID, region, apiKey, summarizeModel, filePath, userPrompt, p.logger)
}

// CheckBatchJobStatus checks the status of a Bailian batch job.
func (p *BailianProvider) CheckBatchJobStatus(ctx context.Context, jobId string) (*insights.BatchJobResponse, error) {
	return checkBatchJobStatus(ctx, jobId, p.logger)
}

// DeleteUploadedFile deletes a file uploaded to Bailian (no-op for now).
func (p *BailianProvider) DeleteUploadedFile(ctx context.Context, fileName string) error {
	// Bailian doesn't require explicit file deletion for summarization jobs
	p.logger.WithField("file_name", fileName).Debug("DeleteUploadedFile called (no-op for bailian)")
	return nil
}
