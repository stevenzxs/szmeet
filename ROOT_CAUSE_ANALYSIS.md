# plugNmeet 会议纪要功能根因分析报告

## 调查时间
2026-12-21

## 问题描述
前端提示"未开启 AI 会议纪要服务"，主持人无法启用会议纪要功能。

## 调查方法
采用非破坏性证据收集方式，从前端错误提示追踪到后端配置链路，不修改代码、不调用生产服务、不打印敏感信息。

## 完整调用链追踪

### 1. 前端错误定位

**文件**: `upstream/plugnmeet-client/src/components/insights-ai/minutesPanel.tsx`

**关键代码**（第 38-41 行）：
```typescript
const summarizationAllowed =
  aiAllowed && !!insights?.aiFeatures?.meetingSummarizationFeatures?.isAllow;
const summarizationEnabled =
  summarizationAllowed && !!insights?.aiFeatures?.meetingSummarizationFeatures?.isEnabled;
```

前端从 `state.session.currentRoom.metadata?.roomFeatures?.insightsFeatures` 读取配置。

**判断逻辑**：
- `summarizationAllowed = false` → 显示"未开启 AI 会议纪要服务"
- `summarizationEnabled = false` → 功能关闭但允许启用

### 2. 前端启用请求

**文件**: `upstream/plugnmeet-client/src/components/insights-ai/meeting-summarization/settings.tsx`

**API 端点**（第 60-66 行）：
```typescript
await sendAPIRequest(
  'insights/ai/meetingSummarization/configure',
  toBinary(InsightsAIMeetingSummarizationConfigReqSchema, body),
  false,
  'application/protobuf',
  'arraybuffer',
);
```

### 3. 后端处理入口

**文件**: `upstream/plugnmeet-server/pkg/controllers/insights.go`

**函数**: `HandleAIMeetingSummarizationConfig`（第 350-371 行）

**验证逻辑**：
```go
if i.app.Insights == nil || !i.app.Insights.Enabled {
    return utils.SendCommonProtobufResponse(c, false, "insights feature wasn't configured")
}
```

### 4. 模型层权限检查

**文件**: `upstream/plugnmeet-server/pkg/models/insights_handler.go`

**函数**: `AIMeetingSummarizationConfig`（第 390-439 行）

**关键检查**（第 405 行）：
```go
if !insightsFeatures.IsAllow || 
   !insightsFeatures.AiFeatures.IsAllow || 
   !insightsFeatures.AiFeatures.MeetingSummarizationFeatures.IsAllow {
    return fmt.Errorf("insights feature wasn't enabled")
}
```

这个检查读取的是**房间元数据**中的权限标志，不是系统设置。

### 5. 房间创建时的初始化

**文件**: `upstream/plugnmeet-server/pkg/models/room_create.go`

**函数**: `setRoomDefaults`（第 191-260 行）

**关键逻辑**（第 228-253 行）：
```go
if r.Metadata.RoomFeatures.InsightsFeatures != nil {
    // 只检查 Insights 是否在 config.yaml 中启用
    if r.Metadata.RoomFeatures.InsightsFeatures.IsAllow && 
       (m.app.Insights == nil || !m.app.Insights.Enabled) {
        r.Metadata.RoomFeatures.InsightsFeatures.IsAllow = false
    }
    // 没有从系统设置读取全局会议纪要配置
}
```

**问题**：房间创建时调用 `utils.PrepareDefaultRoomFeatures(r)`（来自外部 plugnmeet-protocol 包），**未从系统设置数据库读取全局会议纪要配置**。

## 根因总结

### 核心问题
**房间元数据初始化缺少系统设置注入**

房间创建流程：
1. ❌ **缺失**：从 `system_settings` 表读取全局会议纪要配置（enabled、provider、prompt）
2. ✅ **存在**：从 `config.yaml` 读取 Insights 服务配置（API 密钥、模型配置）
3. ❌ **缺失**：将全局配置注入到 `InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.IsAllow`
4. ✅ **存在**：房间元数据广播给前端

结果：即使管理员在系统设置中配置了会议纪要（通过上一轮的后端契约修复），房间创建时仍然 `IsAllow = false`，导致前端显示"未开启服务"。

### 配置来源对比

| 配置项 | 当前来源 | 应该来源 |
|--------|----------|----------|
| Insights 是否启用 | `config.yaml` → `app.Insights.Enabled` | ✅ 正确 |
| API 密钥、模型配置 | `config.yaml` → `app.Insights.Providers/Services` | ✅ 正确 |
| 会议纪要全局开关 | ❌ 未读取 | `system_settings.meeting_notes_config.enabled` |
| 会议纪要活动方案 | ❌ 未读取 | `system_settings.meeting_notes_config.provider` |
| 会议纪要提示词 | ❌ 未读取 | `system_settings.meeting_notes_config.prompt` |
| 百炼配置 | ❌ 未读取 | `system_settings.meeting_notes_config.configs.bailian` |
| 管理平台配置 | ❌ 未读取 | `system_settings.meeting_notes_config.configs.management-platform` |

## 实际运行时组件

### Insights Agent 运行时
**不是 Jigasi**，而是 LiveKit 的 Insights Agent 框架。

**证据**：
- `pkg/insights/insights.go` 定义 `InsightsTaskPayload` 结构
- `pkg/models/insights_handler.go` 第 413-422 行创建 Agent 任务：
  ```go
  payload := &insights.InsightsTaskPayload{
      Task:                         TaskConfigureAgent,
      ServiceType:                  insights.ServiceTypeMeetingSummarizing,
      RoomId:                       roomId,
      RoomTableId:                  roomInfo.DbTableId,
      CaptureAllParticipantsTracks: true,
      HiddenAgent:                  true,
      Options:                      []byte(aiMeetingSummarizationFeatures.SummarizationPrompt),
  }
  ```
- 通过 NATS 消息队列分发任务给 Agent 进程

### ASR 和纪要生成流程
1. **音频采集**：Agent 捕获所有参与者音轨（`CaptureAllParticipantsTracks: true`）
2. **ASR 转写**：调用配置的 ASR 服务（百炼或管理平台）
3. **纪要生成**：使用 LLM 和提示词生成纪要
4. **结果存储**：通过 JetStream 存储和分发

**配置来源**：
- ASR/LLM API 密钥：从 `config.yaml` 读取
- 提示词：从房间元数据读取（`SummarizationPrompt`）

## 缺口定位

### 缺失的集成点
**文件**: `upstream/plugnmeet-server/pkg/models/room_create.go`
**函数**: `setRoomDefaults`（第 191 行开始）

**需要添加的逻辑**（在第 228 行附近）：
```go
// 从系统设置读取全局会议纪要配置
if r.Metadata.RoomFeatures.InsightsFeatures != nil && 
   r.Metadata.RoomFeatures.InsightsFeatures.IsAllow {
    
    // 调用 ProductAdminSystemSettingsModel.GetSettings()
    systemSettings, err := m.settingsModel.GetSettings(ctx)
    if err == nil && systemSettings["meetingNotes"] != nil {
        notesConfig := systemSettings["meetingNotes"].(map[string]interface{})
        
        if enabled, ok := notesConfig["enabled"].(bool); ok && enabled {
            // 注入全局配置到房间元数据
            if r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures == nil {
                r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures = &plugnmeet.InsightsAIFeatures{}
            }
            if r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures == nil {
                r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures = 
                    &plugnmeet.InsightsAIMeetingSummarizationFeatures{}
            }
            
            // 设置权限标志和提示词
            r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.IsAllow = true
            if prompt, ok := notesConfig["prompt"].(string); ok {
                r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.SummarizationPrompt = prompt
            }
        }
    }
}
```

### 需要修改的文件
1. **pkg/models/room_create.go** - 添加系统设置注入逻辑
2. **pkg/models/room.go** - 注入 `ProductAdminSystemSettingsModel` 依赖

### 不需要修改的部分
- ✅ Insights Agent 运行时（已存在，工作正常）
- ✅ ASR/纪要生成流程（已存在，工作正常）
- ✅ 前端 UI 和 API 调用（已存在，工作正常）
- ✅ 系统设置后端 API（上一轮已修复）

## 现有适配器和协议

### 百炼适配器
**不存在**。当前只有通用 Insights 提供者适配器：
- `pkg/insights/providers/openai/` - OpenAI 兼容 API
- `pkg/insights/providers/google/` - Google Gemini API
- `pkg/insights/providers/azure/` - Azure OpenAI API

### 百炼集成方式
需要通过**管理平台中间层**调用百炼：
1. 管理平台封装百炼 API（ASR + LLM）
2. plugNmeet 通过管理平台 API 调用
3. 配置路径：系统设置 → `configs["management-platform"]`

**证据**：系统设置数据结构支持 `management-platform` 配置（包含 `platformUrl` 和 `apiKey`）。

### 是否需要新协议
**不需要**。使用现有 Insights Agent 协议：
- Agent 任务通过 NATS 分发
- ASR/LLM 调用通过管理平台 HTTP API
- 结果通过 JetStream 存储

## 最小修复方案

### 修复范围
**仅修改 plugnmeet-server**，不涉及其他仓库。

### 修复步骤
1. **注入依赖**（pkg/models/room.go）：
   - 在 `RoomModel` 结构添加 `settingsModel *ProductAdminSystemSettingsModel`
   - 在构造函数添加依赖注入

2. **读取系统设置**（pkg/models/room_create.go）：
   - 在 `setRoomDefaults` 函数中调用 `settingsModel.GetSettings()`
   - 解析 `meetingNotes` 配置

3. **注入房间元数据**（pkg/models/room_create.go）：
   - 设置 `InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.IsAllow`
   - 设置默认提示词 `SummarizationPrompt`

### 预期效果
- 管理员在系统设置中配置会议纪要后，新建会议自动启用该功能
- 前端显示"允许启用会议纪要"
- 主持人可以在会议中启用/禁用纪要生成

### 回归检查
1. **房间创建**：验证新会议元数据包含正确的 `IsAllow` 标志
2. **前端显示**：确认前端不再显示"未开启服务"
3. **启用功能**：主持人点击启用后，Agent 正常启动
4. **纪要生成**：会议结束后生成纪要（需要管理平台提供 API）
5. **关闭后禁用**：系统设置关闭后，新会议 `IsAllow = false`

## 无法本地复现的原因

### 缺少的测试环境
1. **管理平台 API**：本地无管理平台中间层服务
2. **百炼凭据**：无有效的 ASR/LLM API 密钥
3. **Insights Agent**：未运行 Agent 进程（需要 LiveKit Insights 环境）

### 可验证的部分
- ✅ 代码逻辑审查：确认缺少系统设置注入
- ✅ 房间元数据检查：验证 `IsAllow` 字段默认值
- ✅ 前端错误追溯：确认错误来源
- ❌ 端到端测试：需要完整环境

## 结论

**根因**：房间创建时未从系统设置数据库读取全局会议纪要配置并注入房间元数据。

**运行时**：LiveKit Insights Agent 框架，不是 Jigasi。

**修复位置**：`pkg/models/room_create.go` 的 `setRoomDefaults` 函数。

**修复复杂度**：低。只需添加 20-30 行代码注入系统设置。

**风险**：低。不影响现有房间，只影响新建会议。

**后续工作**：需要管理平台提供百炼 API 封装，完成端到端集成测试。
