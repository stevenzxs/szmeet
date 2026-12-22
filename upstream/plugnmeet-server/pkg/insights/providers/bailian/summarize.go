package bailian

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"time"

	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/sirupsen/logrus"
)

const (
	httpTimeout = 60 * time.Second
)

// ChatCompletionRequest represents the OpenAI-compatible request format.
type ChatCompletionRequest struct {
	Model    string    `json:"model"`
	Messages []Message `json:"messages"`
}

// Message represents a chat message.
type Message struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

// ChatCompletionResponse represents the OpenAI-compatible response format.
type ChatCompletionResponse struct {
	Choices []struct {
		Message struct {
			Content string `json:"content"`
		} `json:"message"`
	} `json:"choices"`
	Usage struct {
		PromptTokens     uint32 `json:"prompt_tokens"`
		CompletionTokens uint32 `json:"completion_tokens"`
		TotalTokens      uint32 `json:"total_tokens"`
	} `json:"usage"`
}

// summarize summarizes conversation history using Bailian LLM.
func summarize(
	ctx context.Context,
	workspaceID string,
	region string,
	apiKey string,
	model string,
	history []*plugnmeet.InsightsAITextChatContent,
	logger *logrus.Entry,
) (string, uint32, uint32, error) {
	// Build HTTP endpoint (OpenAI-compatible)
	url := fmt.Sprintf("https://%s.%s.maas.aliyuncs.com/compatible-mode/v1/chat/completions",
		workspaceID, region)

	// Convert history to messages
	messages := make([]Message, 0, len(history))
	for _, item := range history {
		var role string
		switch item.Role {
		case plugnmeet.InsightsAITextChatRole_INSIGHTS_AI_TEXT_CHAT_ROLE_USER:
			role = "user"
		case plugnmeet.InsightsAITextChatRole_INSIGHTS_AI_TEXT_CHAT_ROLE_MODEL:
			role = "assistant"
		case plugnmeet.InsightsAITextChatRole_INSIGHTS_AI_TEXT_CHAT_ROLE_SYSTEM:
			role = "system"
		default:
			role = "user"
		}
		messages = append(messages, Message{
			Role:    role,
			Content: item.Text,
		})
	}

	// Build request
	reqBody := ChatCompletionRequest{
		Model:    model,
		Messages: messages,
	}

	reqData, err := json.Marshal(reqBody)
	if err != nil {
		return "", 0, 0, fmt.Errorf("failed to marshal request: %w", err)
	}

	// Create HTTP request
	req, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(reqData))
	if err != nil {
		return "", 0, 0, fmt.Errorf("failed to create request: %w", err)
	}

	req.Header.Set("Authorization", "Bearer "+apiKey)
	req.Header.Set("Content-Type", "application/json")

	// Send request
	client := &http.Client{Timeout: httpTimeout}
	resp, err := client.Do(req)
	if err != nil {
		return "", 0, 0, fmt.Errorf("failed to send request: %w", err)
	}
	defer resp.Body.Close()

	// Check status
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		logger.WithFields(logrus.Fields{
			"status": resp.StatusCode,
			"body":   string(body),
		}).Error("Bailian LLM request failed")
		return "", 0, 0, fmt.Errorf("HTTP %d: %s", resp.StatusCode, string(body))
	}

	// Parse response
	var respData ChatCompletionResponse
	if err := json.NewDecoder(resp.Body).Decode(&respData); err != nil {
		return "", 0, 0, fmt.Errorf("failed to decode response: %w", err)
	}

	if len(respData.Choices) == 0 {
		return "", 0, 0, fmt.Errorf("no choices in response")
	}

	summaryText := respData.Choices[0].Message.Content
	promptTokens := respData.Usage.PromptTokens
	completionTokens := respData.Usage.CompletionTokens

	logger.WithFields(logrus.Fields{
		"prompt_tokens":     promptTokens,
		"completion_tokens": completionTokens,
		"summary_length":    len(summaryText),
	}).Info("Bailian summarization completed")

	return summaryText, promptTokens, completionTokens, nil
}

// startBatchSummarize starts an asynchronous summarization job for Bailian.
// Since Bailian doesn't have a native batch job API, we simulate it by:
// 1. Reading the transcript file
// 2. Calling the synchronous LLM API
// 3. Returning a fake job ID
func startBatchSummarize(
	ctx context.Context,
	workspaceID string,
	region string,
	apiKey string,
	model string,
	filePath string,
	userPrompt string,
	logger *logrus.Entry,
) (string, string, error) {
	// Read transcript file
	transcriptData, err := os.ReadFile(filePath)
	if err != nil {
		return "", "", fmt.Errorf("failed to read transcript file: %w", err)
	}

	transcript := string(transcriptData)

	// Build messages for summarization
	history := []*plugnmeet.InsightsAITextChatContent{
		{
			Role: plugnmeet.InsightsAITextChatRole_INSIGHTS_AI_TEXT_CHAT_ROLE_SYSTEM,
			Text: userPrompt,
		},
		{
			Role: plugnmeet.InsightsAITextChatRole_INSIGHTS_AI_TEXT_CHAT_ROLE_USER,
			Text: fmt.Sprintf("请根据以下会议转录生成纪要：\n\n%s", transcript),
		},
	}

	// Call synchronous summarization
	summaryText, _, _, err := summarize(ctx, workspaceID, region, apiKey, model, history, logger)
	if err != nil {
		return "", "", err
	}

	// Generate a fake job ID and store result in memory
	jobID := fmt.Sprintf("bailian-job-%d", time.Now().UnixMilli())
	
	// Store result in a temporary location (in production, use Redis or database)
	batchJobResults[jobID] = &batchJobResult{
		Status:  insights.BatchJobStatusCompleted,
		Summary: summaryText,
	}

	logger.WithFields(logrus.Fields{
		"job_id":        jobID,
		"file_path":     filePath,
		"summary_chars": len(summaryText),
	}).Info("Batch summarization job completed")

	return jobID, filePath, nil
}

// batchJobResult holds the result of a batch job (temporary in-memory storage).
type batchJobResult struct {
	Status  insights.BatchJobStatus
	Summary string
}

// In-memory storage for batch job results (in production, use Redis or database)
var batchJobResults = make(map[string]*batchJobResult)

// checkBatchJobStatus checks the status of a Bailian batch job.
func checkBatchJobStatus(ctx context.Context, jobID string, logger *logrus.Entry) (*insights.BatchJobResponse, error) {
	result, exists := batchJobResults[jobID]
	if !exists {
		return &insights.BatchJobResponse{
			Status: insights.BatchJobStatusFailed,
			Error:  "job not found",
		}, nil
	}

	response := &insights.BatchJobResponse{
		Status:  result.Status,
		Summary: result.Summary,
	}

	logger.WithFields(logrus.Fields{
		"job_id": jobID,
		"status": result.Status,
	}).Debug("Batch job status checked")

	return response, nil
}
