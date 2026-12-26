package management

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/sirupsen/logrus"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNewProvider_AllowsEmptyApiKey(t *testing.T) {
	account := &config.ProviderAccount{
		ID:          "system-settings-management-platform",
		Credentials: config.CredentialsConfig{APIKey: ""}, // empty apiKey is normal
		Options: map[string]interface{}{
			"platform_url": "wss://mp.example.com/v1/asr/stream/direct",
			"summary_url":  "http://mp.example.com/v1/ai/summary",
			"minutes_url":  "http://mp.example.com/v1/ai/minutes",
		},
	}
	p, err := NewProvider(context.Background(), account, nil, logrus.NewEntry(logrus.New()))
	require.NoError(t, err)
	require.NotNil(t, p)
}

func TestNewProvider_RequiresPlatformURL(t *testing.T) {
	account := &config.ProviderAccount{ID: "x", Options: map[string]interface{}{}}
	_, err := NewProvider(context.Background(), account, nil, logrus.NewEntry(logrus.New()))
	require.Error(t, err)
}

func TestNewProvider_NilAccount(t *testing.T) {
	_, err := NewProvider(context.Background(), nil, nil, logrus.NewEntry(logrus.New()))
	require.Error(t, err)
}

func TestSummarizeWindow_Success(t *testing.T) {
	var gotBody map[string]interface{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, http.MethodPost, r.Method)
		assert.Equal(t, "/v1/ai/summary", r.URL.Path)
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"code":0,"message":"success","summary":"1) 一句话概括\n测试总结","model":"qwen3.8:latest","latencyMs":23000,"promptVersion":"v1"}`))
	}))
	defer srv.Close()

	summary, err := SummarizeWindow(context.Background(), srv.URL+"/v1/ai/summary", "", 42, 1, "今天讨论发布计划")
	require.NoError(t, err)
	assert.Contains(t, summary, "一句话概括")

	assert.EqualValues(t, 42, gotBody["meetingId"])
	assert.EqualValues(t, 1, gotBody["windowIndex"])
	assert.Equal(t, "今天讨论发布计划", gotBody["text"])
}

func TestSummarizeWindow_NonZeroCodeIsError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"code":502,"message":"LLM 未配置","summary":""}`))
	}))
	defer srv.Close()

	_, err := SummarizeWindow(context.Background(), srv.URL, "", 1, 1, "text")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "502")
}

func TestSummarizeWindow_Non2xxIsError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadGateway)
	}))
	defer srv.Close()

	_, err := SummarizeWindow(context.Background(), srv.URL, "", 1, 1, "text")
	require.Error(t, err)
}

func TestSummarizeWindow_EmptyURL(t *testing.T) {
	_, err := SummarizeWindow(context.Background(), "", "", 1, 1, "text")
	require.Error(t, err)
}

func TestGenerateMinutes_Success(t *testing.T) {
	var gotBody map[string]interface{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "/v1/ai/minutes", r.URL.Path)
		_ = json.NewDecoder(r.Body).Decode(&gotBody)
		_, _ = w.Write([]byte(`{"code":0,"message":"success","minutes":{"title":"发布会","summary":"- 发布新版本","decisions":"- 确定发布","risks":""},"todos":[{"content":"完成回归","owner":"张三","due":"周五","priority":1}],"exams":[],"counts":{"todos":1,"exams":0,"total":1},"model":"qwen3.8:latest","latencyMs":5875,"promptVersion":"v1"}`))
	}))
	defer srv.Close()

	res, err := GenerateMinutes(context.Background(), srv.URL+"/v1/ai/minutes", "", 42, "整场转写文本")
	require.NoError(t, err)
	require.NotNil(t, res.Minutes)
	assert.Equal(t, "发布会", res.Minutes.Title)
	assert.Equal(t, "- 发布新版本", res.Minutes.Summary)

	assert.EqualValues(t, 42, gotBody["meetingId"])
	assert.Equal(t, "整场转写文本", gotBody["text"])
}

func TestGenerateMinutes_MissingMinutesIsError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"code":0,"message":"success"}`))
	}))
	defer srv.Close()

	_, err := GenerateMinutes(context.Background(), srv.URL, "", 1, "text")
	require.Error(t, err)
}

func TestGenerateMinutes_NonZeroCodeIsError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"code":400,"message":"text is empty"}`))
	}))
	defer srv.Close()

	_, err := GenerateMinutes(context.Background(), srv.URL, "", 1, "")
	require.Error(t, err)
}

func TestGenerateMinutes_EmptyURL(t *testing.T) {
	_, err := GenerateMinutes(context.Background(), "", "", 1, "text")
	require.Error(t, err)
}
