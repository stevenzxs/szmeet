package management

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"
)

const (
	// The platform LLM proxy can take ~23s for a stage summary and ~47s for a
	// long full-transcript minutes call; the in-meeting download request context
	// bounds the whole call at 75s. Keep a 70s client bound inside that budget
	// so an allowed 32KiB snapshot is not cancelled early.
	httpClientTimeout = 70 * time.Second
)

// summaryRequest is the stage-summary request body (interface spec §7.2).
type summaryRequest struct {
	MeetingID   int64  `json:"meetingId"`
	WindowIndex int    `json:"windowIndex"`
	Text        string `json:"text"`
}

// summaryResponse is the stage-summary response body.
type summaryResponse struct {
	Code          int    `json:"code"`
	Message       string `json:"message"`
	Summary       string `json:"summary"`
	Model         string `json:"model"`
	LatencyMs     int64  `json:"latencyMs"`
	PromptVersion string `json:"promptVersion"`
}

// minutesRequest is the meeting-minutes request body (interface spec §7.3).
type minutesRequest struct {
	MeetingID int64  `json:"meetingId"`
	Text      string `json:"text"`
}

// MinutesResult is the structured meeting minutes returned by the platform.
type MinutesResult struct {
	Title     string `json:"title"`
	Summary   string `json:"summary"`
	Decisions string `json:"decisions"`
	Risks     string `json:"risks"`
}

// MinutesResponse is the full minutes response (todos/exams/counts are opaque).
type MinutesResponse struct {
	Code          int             `json:"code"`
	Message       string          `json:"message"`
	Minutes       *MinutesResult  `json:"minutes"`
	Todos         json.RawMessage `json:"todos"`
	Exams         json.RawMessage `json:"exams"`
	Counts        json.RawMessage `json:"counts"`
	Model         string          `json:"model"`
	LatencyMs     int64           `json:"latencyMs"`
	PromptVersion string          `json:"promptVersion"`
	Degraded      bool            `json:"degraded"`
}

var httpClient = &http.Client{Timeout: httpClientTimeout}

// SummarizeWindow calls the platform stage-summary endpoint and returns the
// summary text. meetingId is the room table id; windowIndex starts at 1 and
// increments per window within the same meeting. A non-zero code or non-2xx
// HTTP response is surfaced as an error so callers never fake success.
func SummarizeWindow(ctx context.Context, summaryURL, apiKey string, meetingId int64, windowIndex int, text string) (string, error) {
	if summaryURL == "" {
		return "", fmt.Errorf("management-platform summary URL is empty")
	}
	body, err := json.Marshal(summaryRequest{MeetingID: meetingId, WindowIndex: windowIndex, Text: text})
	if err != nil {
		return "", fmt.Errorf("failed to marshal summary request: %w", err)
	}

	resp, err := httpPost(ctx, summaryURL, apiKey, body)
	if err != nil {
		return "", fmt.Errorf("management-platform summary request failed: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("management-platform summary request failed: HTTP %d", resp.StatusCode)
	}

	var parsed summaryResponse
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return "", fmt.Errorf("failed to decode summary response: %w", err)
	}
	if parsed.Code != 0 {
		return "", fmt.Errorf("management-platform summary failed (code=%d): %s", parsed.Code, parsed.Message)
	}
	return parsed.Summary, nil
}

// GenerateMinutes calls the platform meeting-minutes endpoint and returns the
// structured result. meetingId is the room table id. Failures (code != 0 or a
// non-2xx response) are returned as errors.
func GenerateMinutes(ctx context.Context, minutesURL, apiKey string, meetingId int64, text string) (*MinutesResponse, error) {
	if minutesURL == "" {
		return nil, fmt.Errorf("management-platform minutes URL is empty")
	}
	body, err := json.Marshal(minutesRequest{MeetingID: meetingId, Text: text})
	if err != nil {
		return nil, fmt.Errorf("failed to marshal minutes request: %w", err)
	}

	resp, err := httpPost(ctx, minutesURL, apiKey, body)
	if err != nil {
		return nil, fmt.Errorf("management-platform minutes request failed: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("management-platform minutes request failed: HTTP %d", resp.StatusCode)
	}

	var parsed MinutesResponse
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return nil, fmt.Errorf("failed to decode minutes response: %w", err)
	}
	if parsed.Code != 0 {
		return nil, fmt.Errorf("management-platform minutes failed (code=%d): %s", parsed.Code, parsed.Message)
	}
	if parsed.Minutes == nil {
		return nil, fmt.Errorf("management-platform minutes response is missing minutes")
	}
	return &parsed, nil
}

// httpPost performs a POST with an optional bearer token. The token is only
// attached when non-empty (the current deployment accepts tokenless calls).
func httpPost(ctx context.Context, endpoint, apiKey string, body []byte) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	if apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+apiKey)
	}
	return httpClient.Do(req)
}
