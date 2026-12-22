# 阿里云百炼 API 只读调查报告

## 调查时间
2026-12-22

## 调查目标
核对阿里云百炼的流式 ASR、会议纪要生成、区域配置及现有系统设置字段的协议映射关系，不使用真实密钥。

---

## 1. 流式 ASR（实时语音识别）

### 1.1 官方文档
**URL**: https://help.aliyun.com/zh/model-studio/qwen-asr-realtime-interaction-process

### 1.2 协议类型
**WebSocket** 实时双向通信

### 1.3 接入端点

#### 华北2（北京）
```
wss://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime?model={model_name}
```

#### 新加坡
```
wss://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/api-ws/v1/realtime?model={model_name}
```

**说明**：
- `{WorkspaceId}` = 业务空间 ID（百炼控制台获取）
- `{model_name}` = ASR 模型名称，例如 `qwen3-asr-flash-realtime`

### 1.4 认证方式
**HTTP 请求头**：
```
Authorization: Bearer <API_KEY>
OpenAI-Beta: realtime=v1
```

### 1.5 音频格式
- **采样率**: 16000 Hz
- **通道数**: 单声道
- **编码**: PCM16（16-bit PCM）
- **传输**: Base64 编码

### 1.6 交互模式

#### VAD 模式（服务端自动断句）
- 服务端检测语音起止点
- 适合实时对话、会议记录
- 配置参数：
  ```json
  {
    "turn_detection": {
      "type": "server_vad",
      "threshold": 0.2,
      "silence_duration_ms": 400
    }
  }
  ```

#### Manual 模式（客户端手动断句）
- 客户端发送 `input_audio_buffer.commit` 提交
- 适合聊天语音消息
- 配置：`"turn_detection": null`

### 1.7 客户端事件
- `session.update` - 会话配置
- `input_audio_buffer.append` - 追加音频块
- `input_audio_buffer.commit` - 提交音频（Manual 模式）
- `session.finish` - 结束会话

### 1.8 服务端事件
- `input_audio_buffer.speech_started` - 检测到语音开始
- `input_audio_buffer.speech_stopped` - 检测到语音结束
- `conversation.item.input_audio_transcription.text` - 实时识别结果
- `conversation.item.input_audio_transcription.completed` - 最终识别结果
- `session.finished` - 会话结束

### 1.9 与系统设置字段映射

**系统设置 → 百炼 ASR 配置映射**：

| 系统设置字段 | 百炼 API 参数 | 说明 |
|------------|-------------|------|
| `BailianConfig.AsrApiKey` | HTTP Header: `Authorization: Bearer <API_KEY>` | 认证凭据 |
| `BailianConfig.AsrAppKey` | URL 参数: `model=<AsrAppKey>` | 模型名称 |
| `BailianConfig.WorkspaceId` | URL 中: `{WorkspaceId}.cn-beijing.maas.aliyuncs.com` | 业务空间 |
| `BailianConfig.SummaryEndpoint` | ❌ ASR 不使用，用于 LLM 总结 | - |

**示例**：
```
系统设置存储：
  AsrApiKey: "sk-abc123"（加密）
  AsrAppKey: "qwen3-asr-flash-realtime"
  WorkspaceId: "ws-beijing-001"

实际 WebSocket 连接：
  wss://ws-beijing-001.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime?model=qwen3-asr-flash-realtime
  Authorization: Bearer sk-abc123
```

---

## 2. 会议纪要生成（LLM 总结）

### 2.1 官方文档
**URL**: https://help.aliyun.com/zh/model-studio/text-generation

### 2.2 协议类型
**HTTP REST API**（OpenAI 兼容 / DashScope 原生）

### 2.3 接入端点

#### OpenAI 兼容接口
```
POST https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions
```

#### DashScope 原生接口
```
POST https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/text-generation/generation
```

### 2.4 认证方式
```
Authorization: Bearer <API_KEY>
```

### 2.5 请求格式（OpenAI 兼容）
```json
{
  "model": "qwen-plus",
  "messages": [
    {"role": "system", "content": "你是会议纪要生成助手"},
    {"role": "user", "content": "请根据以下会议转录生成纪要：\n\n{transcript}"}
  ]
}
```

### 2.6 与系统设置字段映射

**系统设置 → 百炼 LLM 配置映射**：

| 系统设置字段 | 百炼 API 参数 | 说明 |
|------------|-------------|------|
| `BailianConfig.LlmApiKey` | HTTP Header: `Authorization: Bearer <API_KEY>` | 认证凭据 |
| `BailianConfig.LlmModelId` | 请求体: `"model": "<LlmModelId>"` | 模型名称 |
| `BailianConfig.SummaryEndpoint` | Base URL（可选） | 自定义端点 |
| `BailianConfig.WorkspaceId` | URL 中: `{WorkspaceId}.cn-beijing.maas.aliyuncs.com` | 业务空间 |
| `MeetingNotesConfig.Prompt` | `messages[0].content`（system 角色） | 总结提示词 |

**示例**：
```
系统设置存储：
  LlmApiKey: "sk-def456"（加密）
  LlmModelId: "qwen-plus"
  WorkspaceId: "ws-beijing-001"
  Prompt: "请生成简洁的会议纪要，包括关键讨论点和行动项"

实际 HTTP 请求：
  POST https://ws-beijing-001.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions
  Authorization: Bearer sk-def456
  Body: {
    "model": "qwen-plus",
    "messages": [
      {"role": "system", "content": "请生成简洁的会议纪要，包括关键讨论点和行动项"},
      {"role": "user", "content": "会议转录：\n..."}
    ]
  }
```

---

## 3. 区域配置

### 3.1 支持的区域

| 区域 | Region ID | ASR Endpoint | LLM Endpoint |
|------|-----------|-------------|-------------|
| 华北2（北京） | cn-beijing | `wss://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime` | `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1` |
| 新加坡 | ap-southeast-1 | `wss://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/api-ws/v1/realtime` | `https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1` |

**注意**：
- 不同区域的 API Key 不同
- WorkspaceId 在控制台获取：https://bailian.console.aliyun.com/cn-beijing/settings/workspace

### 3.2 系统设置中的区域配置
**当前设计**：
- 系统设置中没有单独的 `region` 字段
- WorkspaceId 隐含了区域信息（但不明确）

**建议**：
- 添加 `BailianConfig.Region` 字段（`"cn-beijing"` 或 `"ap-southeast-1"`）
- 或在 `WorkspaceId` 中包含区域前缀（如 `"beijing:ws-001"`）

---

## 4. 本地模拟测试方案

### 4.1 ASR WebSocket 客户端模拟

**不需要真实密钥的测试**：
1. **握手测试**（会失败但可验证端点格式）
   ```bash
   wscat -c "wss://test-workspace.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime?model=qwen3-asr-flash-realtime" \
     -H "Authorization: Bearer fake-key-for-testing"
   ```
   预期：HTTP 401/403 错误（验证端点可达）

2. **模拟音频发送流程**（代码框架）
   ```go
   // pkg/insights/providers/bailian/asr_stream.go
   type RealtimeStream struct {
       conn       *websocket.Conn
       workspaceId string
       model      string
       apiKey     string
   }
   
   func (s *RealtimeStream) Connect(ctx context.Context) error {
       url := fmt.Sprintf("wss://%s.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime?model=%s",
           s.workspaceId, s.model)
       headers := http.Header{}
       headers.Set("Authorization", "Bearer "+s.apiKey)
       headers.Set("OpenAI-Beta", "realtime=v1")
       
       conn, _, err := websocket.DefaultDialer.DialContext(ctx, url, headers)
       s.conn = conn
       return err
   }
   ```

3. **单元测试**（Mock WebSocket）
   ```go
   func TestBailianASRStream_SessionUpdate(t *testing.T) {
       // 使用 gorilla/websocket 的测试服务器
       server := httptest.NewServer(websocket.Handler(func(ws *websocket.Conn) {
           var msg map[string]interface{}
           websocket.JSON.Receive(ws, &msg)
           assert.Equal(t, "session.update", msg["type"])
       }))
       defer server.Close()
       
       // 测试客户端逻辑
   }
   ```

### 4.2 LLM HTTP 客户端模拟

**不需要真实密钥的测试**：
1. **HTTP 请求格式验证**
   ```bash
   curl -X POST "https://test-workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions" \
     -H "Authorization: Bearer fake-key" \
     -H "Content-Type: application/json" \
     -d '{"model":"qwen-plus","messages":[{"role":"user","content":"test"}]}'
   ```
   预期：HTTP 401 错误（验证请求格式正确）

2. **模拟总结流程**（代码框架）
   ```go
   // pkg/insights/providers/bailian/summarize.go
   func (p *BailianProvider) StartBatchSummarizeAudioFile(
       ctx context.Context,
       filePath string,
       summarizeModel string,
       userPrompt string,
   ) (jobId string, fileName string, err error) {
       // 1. 读取转录文本
       transcript, err := os.ReadFile(filePath)
       
       // 2. 构造请求
       url := fmt.Sprintf("https://%s.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions",
           p.workspaceId)
       req := ChatCompletionRequest{
           Model: summarizeModel,
           Messages: []Message{
               {Role: "system", Content: userPrompt},
               {Role: "user", Content: string(transcript)},
           },
       }
       
       // 3. 发送 HTTP 请求
       resp, err := p.httpClient.Post(url, "application/json", reqBody)
       // ...
   }
   ```

3. **单元测试**（Mock HTTP）
   ```go
   func TestBailianProvider_Summarize(t *testing.T) {
       // 使用 httptest.NewServer 模拟百炼 API
       server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
           assert.Equal(t, "Bearer test-api-key", r.Header.Get("Authorization"))
           w.Write([]byte(`{"choices":[{"message":{"content":"会议纪要：..."}}]}`))
       }))
       defer server.Close()
       
       // 测试 Provider 逻辑
   }
   ```

### 4.3 配置读取测试

**测试系统设置 → 百炼配置的映射**：
```go
func TestSystemSettingsToBailianConfig(t *testing.T) {
    // 模拟从系统设置读取
    settings := &MeetingNotesConfig{
        Provider: "bailian",
        Enabled:  true,
        Configs: MeetingNotesConfigs{
            Bailian: &BailianConfig{
                AsrApiKey:       "encrypted-asr-key",
                AsrAppKey:       "qwen3-asr-flash-realtime",
                WorkspaceId:     "ws-beijing-001",
                LlmApiKey:       "encrypted-llm-key",
                LlmModelId:      "qwen-plus",
                SummaryEndpoint: "",
            },
        },
    }
    
    // 解密（模拟）
    asrApiKey := decryptSecret(settings.Configs.Bailian.AsrApiKey) // 返回 "sk-abc123"
    
    // 构造 ASR URL
    asrURL := fmt.Sprintf("wss://%s.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime?model=%s",
        settings.Configs.Bailian.WorkspaceId,
        settings.Configs.Bailian.AsrAppKey)
    
    assert.Equal(t, "wss://ws-beijing-001.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime?model=qwen3-asr-flash-realtime", asrURL)
    
    // 构造 LLM URL
    llmURL := fmt.Sprintf("https://%s.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions",
        settings.Configs.Bailian.WorkspaceId)
    
    assert.Equal(t, "https://ws-beijing-001.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions", llmURL)
}
```

---

## 5. 百炼适配器最小实现边界

### 5.1 文件结构
```
pkg/insights/providers/bailian/
├── client.go          // 实现 insights.Provider 接口
├── asr_stream.go      // WebSocket ASR 流式客户端
├── asr_stream_test.go
├── summarize.go       // HTTP LLM 总结客户端
├── summarize_test.go
└── utils.go           // 解密、错误处理
```

### 5.2 核心接口实现

#### `insights.Provider` 接口（来自 EVIDENCE_REPORT.md）
```go
type Provider interface {
    CreateTranscription(ctx context.Context, roomId, userId string, options []byte) (TranscriptionStream, error)
    StartBatchSummarizeAudioFile(ctx context.Context, filePath, summarizeModel, userPrompt string) (jobId string, fileName string, err error)
    CheckBatchJobStatus(ctx context.Context, jobId string) (*BatchJobResponse, error)
    // ... 其他方法返回 "not implemented"
}
```

#### `TranscriptionStream` 接口
```go
type TranscriptionStream interface {
    WriteSample(sample media.PCM16Sample) error
    Close() error
    SetProperty(key string, value string) error
    Results() <-chan *TranscriptionEvent
}
```

### 5.3 配置来源（两种路径）

#### 路径 1：从 config.yaml 读取（现有架构）
```yaml
insights:
  providers:
    bailian:  # ← 新增
      - id: "bailian-beijing"
        credentials:
          api_key: "sk-xxx"  # ASR + LLM 共用（或分开）
        options:
          workspace_id: "ws-beijing-001"
          asr_model: "qwen3-asr-flash-realtime"
          llm_model: "qwen-plus"
          region: "cn-beijing"
  services:
    transcription:
      provider: "bailian"  # ← 切换到百炼
      id: "bailian-beijing"
    meeting_summarizing:
      provider: "bailian"
      id: "bailian-beijing"
```

#### 路径 2：从系统设置 DB 读取（需要配置桥接）
```go
// 在 Agent 初始化时动态读取
func (m *InsightsModel) getProviderFromSystemSettings(serviceType insights.ServiceType) (*config.ProviderAccount, error) {
    settings, err := m.settingsModel.GetSettings(m.ctx)
    if err != nil {
        return nil, err
    }
    
    bailianCfg := settings["meetingNotes"].(map[string]interface{})["configs"].(map[string]interface{})["bailian"]
    
    // 解密密钥
    asrApiKey := decryptSecret(bailianCfg["asrApiKey"].(string))
    
    return &config.ProviderAccount{
        ID: "bailian-from-db",
        Credentials: config.CredentialsConfig{
            APIKey: asrApiKey,
        },
        Options: map[string]interface{}{
            "workspace_id": bailianCfg["workspaceId"],
            "asr_model":    bailianCfg["asrAppKey"],
            "llm_model":    bailianCfg["llmModelId"],
        },
    }, nil
}
```

### 5.4 错误处理策略

#### ASR WebSocket 错误
- **401/403**: API Key 无效 → 返回 `ErrTranscriptionUnrecoverable`
- **WebSocket 断连**: 重连最多 3 次，间隔 1s/2s/4s
- **超时无响应**: 15 秒无 `speech_started` → 返回 ErrTimeout

#### LLM HTTP 错误
- **401/403**: API Key 无效 → 返回错误
- **429 Rate Limit**: 等待 `Retry-After` 或 60 秒后重试
- **500/502/503**: 重试 2 次，间隔 5s/10s

---

## 6. 与现有 Provider 对比

### 6.1 Azure Provider（参考实现）
**文件**: `pkg/insights/providers/azure/transcribe.go`

**相似点**：
- 使用 WebSocket 协议
- 实时音频流式传输
- 事件驱动架构

**差异点**：
- Azure 使用 Azure Speech SDK（封装好的库）
- 百炼需要手动实现 WebSocket 客户端

### 6.2 Google Provider（参考实现）
**文件**: `pkg/insights/providers/google/summarize.go`

**相似点**：
- HTTP REST API 调用
- OpenAI 兼容接口

**差异点**：
- Google 使用 `genai` SDK
- 百炼可以直接用 `net/http` + OpenAI 兼容接口

### 6.3 实现工作量对比

| Provider | ASR 实现 | 总结实现 | SDK 依赖 | 预估工作量 |
|----------|---------|---------|---------|----------|
| Azure | Azure Speech SDK | ❌ 未实现 | `github.com/Azure/azure-sdk-for-go` | - |
| Google | ❌ 未实现 | Google GenAI SDK | `google.golang.org/genai` | - |
| OpenAI | WebSocket 手动实现 | ❌ 未实现 | `github.com/gorilla/websocket` | - |
| **百炼** | **WebSocket 手动实现** | **HTTP + OpenAI 兼容** | `github.com/gorilla/websocket` | **~1400 行，5-7 天** |

---

## 7. 实施检查清单

### 7.1 配置扩展
- [ ] 在 `pkg/config/insights.go` 添加 `ProviderBailian ProviderType = "bailian"`
- [ ] 修改 `pkg/services/insights/insights_service.go` 的 `NewProvider()` 工厂函数

### 7.2 百炼 Provider 实现
- [ ] 创建 `pkg/insights/providers/bailian/` 目录
- [ ] 实现 `BailianProvider` 结构体
- [ ] 实现 `CreateTranscription()` - WebSocket ASR
- [ ] 实现 `StartBatchSummarizeAudioFile()` - HTTP LLM
- [ ] 实现 `CheckBatchJobStatus()` - 轮询任务状态
- [ ] 其他接口方法返回 `fmt.Errorf("not implemented")`

### 7.3 单元测试
- [ ] ASR WebSocket 连接测试（Mock 服务器）
- [ ] session.update 事件测试
- [ ] 音频分块发送测试
- [ ] LLM HTTP 请求测试（Mock 服务器）
- [ ] 错误处理测试（401/429/500）

### 7.4 集成测试（需要真实凭据）
- [ ] 端到端 ASR 测试（真实 WorkspaceId + API Key）
- [ ] 端到端总结测试
- [ ] 超时和重连测试

### 7.5 文档更新
- [ ] 在 `pkg/insights/providers/bailian/README.md` 记录配置示例
- [ ] 更新主 README 添加百炼 Provider 说明

---

## 8. 阻塞项与依赖

### 8.1 必需资源
1. **测试凭据**（集成测试阶段）
   - 百炼 API Key（ASR + LLM）
   - WorkspaceId
   - 测试音频文件（PCM16, 16kHz）

2. **Linux 编译环境**（验证完整编译）
   - 当前 Windows CGO 阻塞 livekit/media-sdk 编译

### 8.2 可选优化
1. **配置桥接机制**
   - 从系统设置 DB 动态读取凭据
   - 避免 config.yaml 硬编码

2. **区域自动检测**
   - 根据 WorkspaceId 推断 region
   - 或在系统设置中添加 `Region` 字段

---

## 9. 总结

### 9.1 技术可行性
✅ **百炼 ASR 和 LLM API 完全可行**
- WebSocket ASR 协议清晰，有完整示例代码
- LLM 接口 OpenAI 兼容，易于集成
- 官方文档完善，包含 Go 示例

### 9.2 系统设置字段映射
✅ **当前字段基本满足需求**，建议补充：
- `BailianConfig.Region`（`"cn-beijing"` 或 `"ap-southeast-1"`）
- 或在 WorkspaceId 中包含区域前缀

### 9.3 实施路径
**推荐顺序**：
1. 实现 `pkg/insights/providers/bailian/` 适配器（ASR + 总结）
2. 在 config.yaml 中配置百炼 Provider（先不做 DB 桥接）
3. 单元测试（Mock）
4. 集成测试（真实凭据）
5. 实施房间创建注入（从系统设置读取 enabled/prompt）
6. 【可选】配置桥接：从 DB 动态读取凭据

### 9.4 预估工作量
- **百炼 Provider 实现**: ~1400 行代码，5-7 天
- **房间创建注入**: ~150 行代码，2 小时
- **配置桥接**（可选）: ~300 行代码，2-3 天
- **总计**: 7-10 天（如果不做配置桥接：5-7 天）

---

## 附录：参考链接

- **ASR WebSocket 接入**: https://help.aliyun.com/zh/model-studio/qwen-asr-realtime-interaction-process
- **LLM 文本生成**: https://help.aliyun.com/zh/model-studio/text-generation
- **API Key 获取**: https://help.aliyun.com/zh/model-studio/get-api-key
- **区域与域名**: https://help.aliyun.com/zh/model-studio/regions
- **错误码参考**: https://help.aliyun.com/zh/model-studio/developer-reference/error-code

---

**报告完成时间**: 2026-12-22 12:10
**下一步**: 等待负责人确认是否实施百炼 Provider 适配器
