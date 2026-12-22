# Bailian Provider Configuration Guide

## Overview

The Bailian provider enables Alibaba Cloud Bailian AI services for real-time speech recognition (ASR) and meeting summarization in plugNmeet.

## Prerequisites

1. **Bailian Account**: Alibaba Cloud account with Bailian service enabled
2. **API Key**: Obtain from [Bailian Console](https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key)
3. **Workspace ID**: Get from [Workspace Settings](https://bailian.console.aliyun.com/cn-beijing/settings/workspace)

## Configuration

### config.yaml Example

```yaml
insights:
  enabled: true
  
  providers:
    bailian:
      - id: "bailian-beijing"
        credentials:
          api_key: "sk-your-api-key-here"  # Required: Bailian API Key
        options:
          workspace_id: "ws-your-workspace-id"  # Required: Workspace ID
          asr_model: "qwen3-asr-flash-realtime"  # Optional: ASR model name
          llm_model: "qwen-plus"                 # Optional: LLM model for summarization
          region: "cn-beijing"                   # Optional: cn-beijing (default) or ap-southeast-1
  
  services:
    transcription:
      provider: "bailian"
      id: "bailian-beijing"
      options:
        model: "qwen3-asr-flash-realtime"
    
    meeting_summarizing:
      provider: "bailian"
      id: "bailian-beijing"
      options:
        model: "qwen-plus"
```

## Configuration Fields

### Provider Account

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | string | Yes | Unique identifier for this provider account |
| `credentials.api_key` | string | Yes | Bailian API Key from console |
| `options.workspace_id` | string | Yes | Workspace ID (业务空间 ID) |
| `options.asr_model` | string | No | ASR model name (default: `qwen3-asr-flash-realtime`) |
| `options.llm_model` | string | No | LLM model for summarization (default: `qwen-plus`) |
| `options.region` | string | No | Region: `cn-beijing` or `ap-southeast-1` (default: `cn-beijing`) |

### Available Models

#### ASR Models
- `qwen3-asr-flash-realtime` - Qwen3 real-time ASR (recommended)
- `qwen-audio-3.1-asr-flash-streaming` - Qwen Audio 3.1 streaming
- `qwen-audio-3.0-asr-flash-streaming` - Qwen Audio 3.0 streaming

#### LLM Models
- `qwen-plus` - Qwen Plus (recommended for summarization)
- `qwen4-max` - Qwen 4 Max (highest quality)
- `qwen3.8-max` - Qwen 3.8 Max

### Regions

| Region | Region ID | Description |
|--------|-----------|-------------|
| 华北2（北京） | `cn-beijing` | China North 2 (Beijing) - Default |
| 新加坡 | `ap-southeast-1` | Singapore |

## System Settings Integration

When using system settings to configure Bailian:

```go
// System settings DB schema
type BailianConfig struct {
    AsrApiKey       string `json:"asrApiKey"`       // Encrypted API Key for ASR
    AsrAppKey       string `json:"asrAppKey"`       // Model name (e.g., qwen3-asr-flash-realtime)
    WorkspaceId     string `json:"workspaceId"`     // Workspace ID
    SummaryEndpoint string `json:"summaryEndpoint"` // Optional: Custom endpoint
    LlmApiKey       string `json:"llmApiKey"`       // Encrypted API Key for LLM
    LlmModelId      string `json:"llmModelId"`      // LLM model name
}
```

**Field Mapping**:
- `AsrApiKey` → `credentials.api_key`
- `AsrAppKey` → `options.asr_model`
- `WorkspaceId` → `options.workspace_id`
- `LlmApiKey` → `credentials.api_key` (can be same as ASR)
- `LlmModelId` → `options.llm_model`

## Testing

### 1. Verify Configuration

```bash
# Check if provider is loaded
grep -r "bailian" config.yaml

# Test connection (requires valid API key)
curl -X POST "https://<WorkspaceId>.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions" \
  -H "Authorization: Bearer <API_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"model":"qwen-plus","messages":[{"role":"user","content":"test"}]}'
```

### 2. Create Test Meeting

```bash
# Create a meeting with transcription enabled
curl -X POST http://localhost:8080/api/v1/room \
  -H "Content-Type: application/json" \
  -d '{
    "room_id": "test-bailian",
    "metadata": {
      "room_features": {
        "insights_features": {
          "ai_features": {
            "meeting_summarization_features": {
              "is_allow": true
            }
          }
        }
      }
    }
  }'
```

### 3. Enable Transcription in Meeting

Join the meeting and enable transcription from the UI. The Bailian provider will:
1. Connect to ASR WebSocket endpoint
2. Stream audio in real-time
3. Return transcription results
4. Generate meeting summary on request

## Troubleshooting

### Error: "bailian provider requires api_key"

**Cause**: Missing or empty `credentials.api_key`

**Solution**: Add valid API key to config.yaml:
```yaml
credentials:
  api_key: "sk-your-key-here"
```

### Error: "bailian provider requires workspace_id"

**Cause**: Missing `options.workspace_id`

**Solution**: Add workspace ID from [Bailian Console](https://bailian.console.aliyun.com/cn-beijing/settings/workspace)

### Error: "bailian provider region must be 'cn-beijing' or 'ap-southeast-1'"

**Cause**: Invalid region value

**Solution**: Use only supported regions:
```yaml
options:
  region: "cn-beijing"  # or "ap-southeast-1"
```

### WebSocket Connection Failed (401/403)

**Cause**: Invalid API key or workspace ID

**Solution**:
1. Verify API key at [Bailian Console](https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key)
2. Check workspace ID matches your account
3. Ensure API key has not expired

### HTTP 429: Rate Limit Exceeded

**Cause**: Too many requests

**Solution**: 
- Wait for rate limit to reset
- Contact Alibaba Cloud to increase quota
- Use multiple API keys for load balancing

## Performance Tuning

### ASR Configuration

```yaml
# Fast response (chat/instant messaging)
options:
  asr_model: "qwen3-asr-flash-realtime"
  # VAD silence detection: 400ms (configured in code)

# Accuracy priority (meetings/conferences)
options:
  asr_model: "qwen-audio-3.1-asr-flash-streaming"
  # VAD silence detection: 800ms (configured in code)
```

### LLM Configuration

```yaml
# Balanced performance/quality
options:
  llm_model: "qwen-plus"

# Maximum quality (slower)
options:
  llm_model: "qwen4-max"
```

## Cost Estimation

Refer to [Bailian Pricing](https://help.aliyun.com/zh/model-studio/product-overview/billing) for current rates.

**Typical Meeting Costs** (estimates):
- 1-hour meeting transcription: ~¥0.5-1.0
- Meeting summary generation: ~¥0.1-0.3
- Total per meeting: ~¥0.6-1.3

## Security Best Practices

1. **Never commit API keys** to version control
2. **Use environment variables** or secret management
3. **Rotate API keys** regularly
4. **Monitor usage** in Bailian console
5. **Enable API key restrictions** by IP/domain if available

## References

- [Bailian Documentation](https://help.aliyun.com/zh/model-studio/)
- [ASR API Reference](https://help.aliyun.com/zh/model-studio/qwen-asr-realtime-interaction-process)
- [LLM API Reference](https://help.aliyun.com/zh/model-studio/text-generation)
- [Bailian Console](https://bailian.console.aliyun.com/)

## Next Steps

After configuring the Bailian provider:

1. **Room Creation Injection**: Implement automatic injection of system settings into room metadata
2. **Testing**: Run integration tests with real credentials
3. **Monitoring**: Set up logging and metrics for Bailian API calls
4. **Management Platform**: (Phase 2) Implement management-platform provider as alternative

---

**Last Updated**: 2026-12-22  
**Provider Version**: 1.0.0  
**Tested With**: plugNmeet-server v1.x, Bailian API 2026-12
