# plugNmeet 会议纪要业务流程验证报告

## 验证时间
2026-12-21

## 工作区状态
- **隔离工作区**: D:/orca/workspaces/plugNmeet/system-settings-contract
- **主工作区**: D:/code/plugNmeet（只读，有未提交改动）
- **HEAD**: c00263e
- **分支**: stevenzxs/system-settings-contract

## 已证实的业务流程

### 1. 前端权限检查流程 ✅ 已证实

**文件**: `upstream/plugnmeet-client/src/components/insights-ai/minutesPanel.tsx`
**行号**: 30-41

```typescript
const { insights, isAdmin } = useAppSelector((state) => ({
  insights: state.session.currentRoom.metadata?.roomFeatures?.insightsFeatures,
  isAdmin: !!state.session.currentUser?.metadata?.isAdmin,
}));

const transcriptionAllowed = !!insights?.isAllow && !!insights?.transcriptionFeatures?.isAllow;
const transcriptionEnabled = transcriptionAllowed && !!insights?.transcriptionFeatures?.isEnabled;
const aiAllowed = transcriptionAllowed && !!insights?.aiFeatures?.isAllow;
const summarizationAllowed =
  aiAllowed && !!insights?.aiFeatures?.meetingSummarizationFeatures?.isAllow;
const summarizationEnabled =
  summarizationAllowed && !!insights?.aiFeatures?.meetingSummarizationFeatures?.isEnabled;
```

**判断逻辑**：
- `summarizationAllowed = false` → 显示"未开启 AI 会议纪要服务"（第 261-274 行）
- `summarizationEnabled = false` → 显示启用按钮但功能未激活

**数据来源**: `roomMetadata.roomFeatures.insightsFeatures`

### 2. 主持人启用请求流程 ✅ 已证实

**文件**: `upstream/plugnmeet-client/src/components/insights-ai/meeting-summarization/settings.tsx`
**行号**: 48-78

```typescript
const enableOrUpdateService = useCallback(async () => {
  if (!summarizationPrompt) {
    setErrorMsg(t('insights.meeting-summarization.summarization-prompt-required'));
    return;
  }
  setErrorMsg(undefined);

  const body = create(InsightsAIMeetingSummarizationConfigReqSchema, {
    isEnabled,
    summarizationPrompt,
  });

  const r = await sendAPIRequest(
    'insights/ai/meetingSummarization/configure',
    toBinary(InsightsAIMeetingSummarizationConfigReqSchema, body),
    false,
    'application/protobuf',
    'arraybuffer',
  );
  // ...
}, [t, closeModal, setErrorMsg, isEnabled, summarizationPrompt]);
```

**API 端点**: `insights/ai/meetingSummarization/configure`
**请求参数**: `{ isEnabled: boolean, summarizationPrompt: string }`

### 3. 后端处理流程 ✅ 已证实

#### 3.1 控制器入口

**文件**: `upstream/plugnmeet-server/pkg/controllers/insights.go`
**函数**: `HandleAIMeetingSummarizationConfig`
**行号**: 350-371

```go
func (i *InsightsController) HandleAIMeetingSummarizationConfig(c fiber.Ctx) error {
    if i.app.Insights == nil || !i.app.Insights.Enabled {
        return utils.SendCommonProtobufResponse(c, false, "insights feature wasn't configured")
    }
    isAdmin := fiber.Locals[bool](c, "isAdmin")
    roomId := fiber.Locals[string](c, "roomId")

    if !isAdmin {
        return utils.SendCommonProtobufResponse(c, false, "only admin can perform this task")
    }

    req := new(plugnmeet.InsightsAIMeetingSummarizationConfigReq)
    if err := proto.Unmarshal(c.Body(), req); err != nil {
        return utils.SendCommonProtobufResponse(c, false, err.Error())
    }

    if err := i.insightsModel.AIMeetingSummarizationConfig(req, roomId); err != nil {
        return utils.SendCommonProtobufResponse(c, false, err.Error())
    }

    return utils.SendCommonProtobufResponse(c, true, "success")
}
```

#### 3.2 模型层处理

**文件**: `upstream/plugnmeet-server/pkg/models/insights_handler.go`
**函数**: `AIMeetingSummarizationConfig`
**行号**: 390-439

**关键逻辑**：
1. 读取房间元数据（第 391-397 行）
2. 检查 E2EE 加密（第 399-402 行）
3. **权限检查**（第 405-407 行）：
   ```go
   if !insightsFeatures.IsAllow || 
      !insightsFeatures.AiFeatures.IsAllow || 
      !insightsFeatures.AiFeatures.MeetingSummarizationFeatures.IsAllow {
       return fmt.Errorf("insights feature wasn't enabled")
   }
   ```
4. 更新房间元数据（第 410-411 行）：
   ```go
   aiMeetingSummarizationFeatures.IsEnabled = true
   aiMeetingSummarizationFeatures.SummarizationPrompt = req.SummarizationPrompt
   ```
5. 配置 Agent（第 413-427 行）：
   ```go
   payload := &insights.InsightsTaskPayload{
       Task:                         TaskConfigureAgent,
       ServiceType:                  insights.ServiceTypeMeetingSummarizing,
       RoomId:                       roomId,
       RoomTableId:                  roomInfo.DbTableId,
       RoomE2EEKey:                  endToEndEncryptionFeatures.EncryptionKey,
       CaptureAllParticipantsTracks: true,
       HiddenAgent:                  true,
       Options:                      []byte(aiMeetingSummarizationFeatures.SummarizationPrompt),
   }
   err = s.ConfigureAgent(payload, 5*time.Second)
   ```

**关键发现**：
- ❌ **未从系统设置读取全局配置**：只使用前端传递的 `req.SummarizationPrompt`
- ❌ **未读取活动方案**：不知道应该使用百炼还是管理平台
- ❌ **未读取方案配置**：没有 ASR/LLM 配置传递给 Agent

### 4. Agent 配置派发 ✅ 已证实

**文件**: `upstream/plugnmeet-server/pkg/models/insights.go`
**函数**: `ConfigureAgent`
**行号**: 84-108

```go
func (s *InsightsModel) ConfigureAgent(payload *insights.InsightsTaskPayload, timeout time.Duration) error {
    s.logger.Infof("Sending request to configure agent for service '%s' in room '%s'", payload.ServiceType, payload.RoomId)

    p, err := json.Marshal(payload)
    if err != nil {
        return err
    }

    // Use nats request/reply
    msg, err := s.natsConn.Request(insights.InsightsNatsChannel, p, timeout)
    if err != nil {
        return fmt.Errorf("NATS request failed: %w", err)
    }

    var res AgentTaskResponse
    if err := json.Unmarshal(msg.Data, &res); err != nil {
        return fmt.Errorf("failed to parse response from agent: %w", err)
    }

    if !res.Status {
        return fmt.Errorf("agent failed to process task: %s", res.Msg)
    }

    return nil
}
```

**通信方式**: NATS 消息队列（`insights.InsightsNatsChannel`）
**Agent 进程**: 外部独立进程，订阅 NATS 频道

### 5. 房间创建流程 ✅ 已证实

**文件**: `upstream/plugnmeet-server/pkg/models/room_create.go`
**函数**: `setRoomDefaults`
**行号**: 191-260

**当前逻辑**（第 228-253 行）：
```go
if r.Metadata.RoomFeatures.InsightsFeatures != nil {
    // 只检查 Insights 是否在 config.yaml 中启用
    if r.Metadata.RoomFeatures.InsightsFeatures.IsAllow && 
       (m.app.Insights == nil || !m.app.Insights.Enabled) {
        r.Metadata.RoomFeatures.InsightsFeatures.IsAllow = false
    }
    // 配置转写和翻译的最大语言数（第 232-252 行）
    // ❌ 没有配置会议纪要
}
```

**缺失的逻辑**：
- ❌ 未从系统设置读取 `meeting_notes_config`
- ❌ 未设置 `InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.IsAllow`
- ❌ 未设置默认提示词 `SummarizationPrompt`

## 现有 Insights 能力验证

### 1. 支持的服务类型 ✅ 已证实

**文件**: `upstream/plugnmeet-server/pkg/insights/insights.go`
**行号**: 51-68

```go
const (
    ServiceTypeTranscription      ServiceType = "transcription"
    ServiceTypeTranslation        ServiceType = "translation"
    ServiceTypeSpeechSynthesis    ServiceType = "speech-synthesis"
    ServiceTypeAITextChat         ServiceType = "ai_text_chat"
    ServiceTypeMeetingSummarizing ServiceType = "meeting_summarizing"  // ✅ 存在
)
```

### 2. 提供者适配器 ✅ 已证实

**目录**: `upstream/plugnmeet-server/pkg/insights/providers/`

```
providers/
├── azure/     ✅ Azure OpenAI
├── google/    ✅ Google Gemini
└── openai/    ✅ OpenAI
```

**关键发现**：
- ❌ **没有百炼（Bailian）适配器**
- ✅ 有 OpenAI 兼容适配器（可能用于百炼兼容 API）

### 3. 配置来源 ✅ 已证实

**文件**: `upstream/plugnmeet-server/pkg/config/insights.go`
**行号**: 28-34

```go
type InsightsConfig struct {
    Enabled bool `yaml:"enabled"`
    Providers map[ProviderType][]ProviderAccount      `yaml:"providers"`
    Services  map[insights.ServiceType]*ServiceConfig `yaml:"services"`
}
```

**配置来源**: `config.yaml` 文件
**配置内容**:
- API 密钥、Region、Endpoint
- 服务与提供者映射
- 模型名称、定价

**关键发现**：
- ✅ Agent 从 `config.yaml` 读取 API 密钥
- ❌ 系统设置中的百炼配置**无法**直接注入 `config.yaml`

## 配置流转路径分析

### 当前路径（部分工作）

```
config.yaml (Insights.Enabled)
    ↓
room_create.go setRoomDefaults()
    ↓ (检查 app.Insights.Enabled)
roomMetadata.insightsFeatures.isAllow = true
    ↓
前端读取 → 显示"允许"但 summarizationAllowed = false
```

### 缺失的路径

```
系统设置 DB (meeting_notes_config)
    ❌ 未读取
    ↓
room_create.go
    ❌ 未注入
    ↓
roomMetadata.insightsFeatures.aiFeatures.meetingSummarizationFeatures
    ❌ isAllow = false (默认)
    ❌ summarizationPrompt = "" (默认)
```

### 预期路径（需要实现）

```
系统设置 DB (meeting_notes_config)
    ↓ (新增) settingsModel.GetSettings()
room_create.go setRoomDefaults()
    ↓ (新增) 注入全局配置
roomMetadata.insightsFeatures.aiFeatures.meetingSummarizationFeatures
    ↓ isAllow = enabled (from DB)
    ↓ summarizationPrompt = prompt (from DB)
前端读取 → summarizationAllowed = true
```

## 百炼集成路径验证

### 方案 A：直接百炼适配器 ❌ 不可行

**原因**：
1. 没有 `pkg/insights/providers/bailian/` 适配器
2. 需要实现 ASR + LLM 双接口
3. 需要实现百炼特定的认证和协议
4. 超出当前任务范围

### 方案 B：通过管理平台中间层 ✅ 可行（推荐）

**路径**：
```
plugNmeet → 管理平台 HTTP API → 百炼 SDK
```

**优势**：
1. 管理平台封装百炼 SDK
2. plugNmeet 只需调用标准 HTTP API
3. 配置存储在系统设置 `configs["management-platform"]`
4. 不需要新增 Insights 提供者适配器

**配置来源**：
- `platformUrl`: 管理平台 WebSocket/HTTP 端点
- `apiKey`: 认证密钥

### 方案 C：OpenAI 兼容模式 ⚠️ 需验证

**前提**：百炼是否提供 OpenAI 兼容 API

如果百炼提供 OpenAI 兼容 API：
```
config.yaml:
  insights:
    providers:
      openai:
        - id: bailian
          credentials:
            api_key: ${BAILIAN_API_KEY}
          options:
            base_url: https://bailian.aliyuncs.com/v1  # 假设
```

**问题**：
1. 需要验证百炼是否支持 OpenAI 兼容协议
2. ASR 和 LLM 可能需要分开配置
3. 仍然需要管理平台提供统一封装

## 系统设置集成缺口总结

### 已证实的问题

1. **房间创建时不读取系统设置** ✅ 已证实
   - 文件：`pkg/models/room_create.go`
   - 函数：`setRoomDefaults`
   - 缺失：`settingsModel.GetSettings()` 调用

2. **主持人启用时不使用全局配置** ✅ 已证实
   - 文件：`pkg/models/insights_handler.go`
   - 函数：`AIMeetingSummarizationConfig`
   - 问题：只使用前端传递的 `req.SummarizationPrompt`

3. **没有百炼直接适配器** ✅ 已证实
   - 目录：`pkg/insights/providers/`
   - 现状：只有 azure、google、openai
   - 结论：必须通过管理平台中间层

4. **系统设置凭据无法注入 Agent 运行时** ✅ 已证实
   - Agent 从 `config.yaml` 读取配置
   - 系统设置在数据库中
   - 缺口：需要桥接机制

### 需要实现的功能

#### 最小可行路径（MVP）

1. **房间创建注入**（必需）
   - 读取系统设置 `meeting_notes_config.enabled`
   - 设置 `InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.IsAllow`
   - 设置默认提示词 `SummarizationPrompt`

2. **主持人启用时合并配置**（可选优化）
   - 如果前端提供提示词，使用前端值
   - 否则使用系统设置中的全局提示词
   - 保持向后兼容

3. **全局关闭强制禁用**（必需）
   - `enabled = false` 时，新会议 `IsAllow = false`
   - 已启用的会议继续运行（不影响）

#### 超出当前范围的功能

1. **百炼直接适配器** ❌ 需要新协议
2. **动态凭据注入** ❌ 需要重构 Agent 配置机制
3. **活动方案切换** ❌ 需要管理平台支持

## 主工作区未提交改动

### 文件清单

```
M  upstream/plugnmeet-server/pkg/models/product_admin_system_settings.go
M  upstream/plugnmeet-server/pkg/controllers/product_admin_system_settings.go
M  docs/api/admin-system-settings.md
?? upstream/plugnmeet-server/SYSTEM_SETTINGS_FIX.md
```

### 改动内容（从 git diff 确认）

1. **双方案独立存储** (`MeetingNotesConfigs`)
2. **密钥字段 configured 标志** (`passwordConfigured`, `*ApiKeyConfigured`)
3. **密码重复加密修复** (`isEncrypted()` 方法)
4. **并发安全修复** (字段级 `Updates()`)
5. **百炼配置扩展** (新增字段：`summaryEndpoint`, `workspaceId` 等)

### 状态

- ❌ 未提交到任何分支
- ❌ 不在 c00263e 基线中
- ⚠️ 主工作区只读，不能直接使用

## 下一步行动

### 阻塞项

**主工作区改动处理**：等待协调者决策
- 选项 A：Cherry-pick 相关提交
- 选项 B：在 c00263e 基线上重新实现
- 选项 C：Stash 主工作区改动获取干净状态

### 可并行进行的工作

1. **设计房间创建注入逻辑**
   - 确定注入点
   - 设计 DI 依赖注入
   - 编写伪代码

2. **设计测试策略**
   - 单元测试：系统设置读取
   - 集成测试：房间创建元数据验证
   - 端到端测试：前端权限检查

3. **文档准备**
   - API 契约文档
   - 实施计划
   - 回归检查清单

## 附录：关键代码位置

### 需要修改的文件

1. `pkg/models/room.go` - 注入 `ProductAdminSystemSettingsModel` 依赖
2. `pkg/models/room_create.go` - `setRoomDefaults` 函数添加系统设置注入
3. 可选：`pkg/models/insights_handler.go` - `AIMeetingSummarizationConfig` 合并全局配置

### 不需要修改的文件

- ✅ 前端组件（已正确实现）
- ✅ Insights 控制器（已正确实现）
- ✅ Agent 配置派发（已正确实现）
- ✅ 系统设置 API（需要从主工作区获取改动）

### 测试文件（需要新增）

1. `pkg/models/room_create_test.go` - 房间创建集成测试
2. `pkg/models/product_admin_system_settings_test.go` - 系统设置单元测试（如果不存在）

## 关键发现更新（2026-12-21 续）

### GetSettings() 方法限制

**验证结果**: ✅ 已证实

**文件**: `pkg/models/product_admin_system_settings.go`
**方法**: `GetSettings(ctx context.Context)`
**行号**: 82-144

**关键代码**（第 120-130 行）:
```go
sanitizedConfig["asrApiKey"] = m.sanitizeSecret(bailianCfg.AsrApiKey)
sanitizedConfig["asrAppKey"] = m.sanitizeSecret(bailianCfg.AsrAppKey)
sanitizedConfig["llmApiKey"] = m.sanitizeSecret(bailianCfg.LlmApiKey)
// ...
sanitizedConfig["apiKey"] = m.sanitizeSecret(platformCfg.ApiKey)
```

**结论**：
- ❌ **不能用于运行时凭据获取**
- ✅ 只用于前端显示（脱敏后的配置）
- ✅ 适用于房间创建注入（只需要 enabled、provider、prompt）
- ❌ **不适用于 Agent 配置**（需要真实 API 密钥）

### 凭据使用的正确路径

#### 当前架构（已证实）

```
Agent 运行时
    ↓
读取 config.yaml (Insights.Providers[].Credentials.APIKey)
    ↓
使用真实 API 密钥调用服务
```

#### 系统设置中的凭据

```
系统设置 DB (meeting_notes_config.configs)
    ↓ 
❌ 无法注入到 config.yaml
    ↓
❌ 无法动态传递给 Agent
```

**根本问题**：
- 系统设置中的百炼配置（ASR/LLM API 密钥）**无法**被 Agent 运行时使用
- Agent 只能从静态 `config.yaml` 读取配置
- **必须**通过管理平台中间层封装百炼 API

### 实施方案修正

#### 房间创建注入（可行）

**只注入权限标志和提示词**：
```go
// 从系统设置读取
enabled := notesConfig["enabled"].(bool)
prompt := notesConfig["prompt"].(string)

// 注入到房间元数据
r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.IsAllow = enabled
r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.SummarizationPrompt = prompt
```

**不注入**：
- ❌ provider（前端不需要知道）
- ❌ API 密钥（安全风险）
- ❌ 服务端点（前端不需要）

#### Agent 配置（需要扩展）

**当前问题**：
1. Agent 从 `config.yaml` 读取配置
2. 系统设置在数据库中
3. 两者无桥接

**解决方案**：
- 管理平台封装百炼 API
- Agent 调用管理平台 HTTP API
- 管理平台配置在系统设置中：`configs["management-platform"]`

### Cherry-pick 状态报告

**尝试的提交**：
1. 4c0f952 - API 文档 → ✅ 已存在，跳过
2. 57e8409 - 前端实现 → ⚠️ 冲突，非关键
3. 51abc02 - 后端实现 → ❌ 冲突，当前版本是旧版

**关键发现**：
- 主工作区的**未提交改动**包含双方案独立存储修复
- 这些修复**不在任何提交**中（包括 51abc02、ba52d48）
- 修复可能在 Orca checkpoint 中，或是上一轮工作的本地改动

**阻塞**：
- 需要决定如何获取未提交的修复
- 选项 A：应用未提交 diff 作为补丁
- 选项 B：在 Orca checkpoint 中查找
- 选项 C：根据 SYSTEM_SETTINGS_FIX.md 重新实现

等待协调者指示。
