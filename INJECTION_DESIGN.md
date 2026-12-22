# 房间创建系统设置注入设计方案

## 目标

在房间创建时从系统设置数据库读取全局会议纪要配置，并注入到房间元数据中，使前端能够正确显示"允许启用会议纪要"。

## 设计原则

1. **最小侵入**：只修改必要的文件和函数
2. **向后兼容**：不影响现有房间和其他 Insights 特性
3. **安全优先**：不将凭据放入房间元数据
4. **测试先行**：可验证的单元测试和集成测试

## 实施方案

### 1. 依赖注入（DI）

#### 1.1 修改 RoomModel 结构

**文件**: `pkg/models/room.go`

**现有结构**（推断）:
```go
type RoomModel struct {
    db        *gorm.DB
    app       *config.AppConfig
    // ... 其他依赖
}
```

**新增依赖**:
```go
type RoomModel struct {
    db            *gorm.DB
    app           *config.AppConfig
    settingsModel *ProductAdminSystemSettingsModel  // 新增
    // ... 其他依赖
}
```

#### 1.2 修改构造函数

**文件**: `pkg/models/room.go`

**修改前**（推断）:
```go
func NewRoomModel(db *gorm.DB, app *config.AppConfig, ...) *RoomModel {
    return &RoomModel{
        db:  db,
        app: app,
        // ...
    }
}
```

**修改后**:
```go
func NewRoomModel(
    db *gorm.DB, 
    app *config.AppConfig,
    settingsModel *ProductAdminSystemSettingsModel,  // 新增参数
    ...,
) *RoomModel {
    return &RoomModel{
        db:            db,
        app:           app,
        settingsModel: settingsModel,  // 新增
        // ...
    }
}
```

### 2. 房间创建注入逻辑

#### 2.1 修改 setRoomDefaults

**文件**: `pkg/models/room_create.go`
**函数**: `setRoomDefaults`
**插入位置**: 第 228 行附近（Insights 特性检查后）

**新增代码**:
```go
func (m *RoomModel) setRoomDefaults(r *plugnmeet.CreateRoomReq) {
    // ... 现有代码（第 193-227 行）

    if r.Metadata.RoomFeatures.InsightsFeatures != nil {
        // 现有逻辑：检查 Insights 是否在 config.yaml 中启用
        if r.Metadata.RoomFeatures.InsightsFeatures.IsAllow && 
           (m.app.Insights == nil || !m.app.Insights.Enabled) {
            r.Metadata.RoomFeatures.InsightsFeatures.IsAllow = false
        }
        
        // 新增逻辑：从系统设置注入会议纪要配置
        if r.Metadata.RoomFeatures.InsightsFeatures.IsAllow {
            m.injectMeetingNotesSettings(r)
        }

        // 现有逻辑：配置转写和翻译（第 232-252 行）
        // ...
    }

    // ... 现有代码（第 254 行以后）
}
```

#### 2.2 新增注入函数

**文件**: `pkg/models/room_create.go`
**新增函数**:

```go
// injectMeetingNotesSettings reads global meeting notes config from system settings
// and injects it into room metadata during room creation.
func (m *RoomModel) injectMeetingNotesSettings(r *plugnmeet.CreateRoomReq) {
    // 防御性检查：settingsModel 可能为 nil（向后兼容）
    if m.settingsModel == nil {
        return
    }

    // 读取系统设置（使用后台上下文，不受请求超时影响）
    ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
    defer cancel()
    
    settings, err := m.settingsModel.GetSettings(ctx)
    if err != nil {
        m.logger.WithError(err).Warn("Failed to read system settings for meeting notes injection")
        return // 失败不阻塞房间创建
    }

    // 解析会议纪要配置
    notesConfig, ok := settings["meetingNotes"].(map[string]interface{})
    if !ok {
        return // 没有配置，跳过
    }

    enabled, _ := notesConfig["enabled"].(bool)
    if !enabled {
        // 全局关闭时，强制禁用
        if r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures != nil {
            if r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures == nil {
                r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures = 
                    &plugnmeet.InsightsAIMeetingSummarizationFeatures{}
            }
            r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.IsAllow = false
        }
        return
    }

    // 全局启用时，注入默认配置
    if r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures == nil {
        r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures = &plugnmeet.InsightsAIFeatures{
            IsAllow: true, // AI 特性允许
        }
    }

    if r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures == nil {
        r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures = 
            &plugnmeet.InsightsAIMeetingSummarizationFeatures{}
    }

    // 设置权限标志
    r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.IsAllow = true
    r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.IsEnabled = false // 默认未启用

    // 注入全局提示词（如果存在）
    if prompt, ok := notesConfig["prompt"].(string); ok && prompt != "" {
        r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.SummarizationPrompt = prompt
    } else {
        // 默认提示词（英文，与前端默认值一致）
        r.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.SummarizationPrompt = 
            "Summarize this meeting conversation. Identify all key decisions and create a list of action items."
    }

    m.logger.WithFields(logrus.Fields{
        "room_id": r.RoomId,
        "enabled": enabled,
    }).Debug("Injected global meeting notes settings into room metadata")
}
```

### 3. 安全考虑

#### 3.1 不注入敏感信息

**严格禁止**注入到房间元数据的信息：
- ❌ API 密钥（asrApiKey、llmApiKey、apiKey）
- ❌ 认证凭据（asrAppKey、workspaceId）
- ❌ 服务端点 URL（platformUrl、summaryEndpoint）
- ❌ 活动方案（provider）- 前端不需要知道

**允许**注入的信息：
- ✅ 权限标志（isAllow）- 控制前端显示
- ✅ 启用状态（isEnabled）- 初始值为 false
- ✅ 默认提示词（summarizationPrompt）- 非敏感

#### 3.2 凭据使用路径

```
主持人启用 → AIMeetingSummarizationConfig
    ↓
ConfigureAgent (NATS)
    ↓
Agent 进程读取 config.yaml
    ↓
使用 API 密钥调用百炼/管理平台
```

**关键**：凭据只在服务端使用，从 `config.yaml` 读取，不经过房间元数据。

### 4. 配置来源优先级

#### 场景 1：房间创建时

```
系统设置 DB (全局配置)
    ↓
房间元数据 (IsAllow, 默认提示词)
    ↓
前端显示
```

#### 场景 2：主持人启用时

```
前端传递 (isEnabled, summarizationPrompt)
    ↓
更新房间元数据
    ↓
Agent 配置 (从 config.yaml 读取凭据)
```

**优先级**：
1. 前端提供的提示词（主持人自定义）
2. 系统设置中的全局提示词（管理员配置）
3. 硬编码默认值（最后兜底）

### 5. 向后兼容性

#### 5.1 DI 注入可选

```go
if m.settingsModel == nil {
    return // 旧部署未注入 settingsModel，不阻塞
}
```

#### 5.2 失败不阻塞

```go
settings, err := m.settingsModel.GetSettings(ctx)
if err != nil {
    m.logger.WithError(err).Warn("...")
    return // 读取失败，使用默认行为
}
```

#### 5.3 现有房间不受影响

- 只影响**新建**房间
- 已存在的房间元数据不变
- 不迁移旧房间配置

### 6. 测试策略

#### 6.1 单元测试

**文件**: `pkg/models/room_create_test.go`

```go
func TestInjectMeetingNotesSettings_Enabled(t *testing.T) {
    // Given: 系统设置中启用会议纪要
    mockSettings := map[string]interface{}{
        "meetingNotes": map[string]interface{}{
            "enabled":  true,
            "provider": "management-platform",
            "prompt":   "生成会议纪要",
        },
    }
    
    // When: 创建房间
    req := &plugnmeet.CreateRoomReq{
        RoomId: "test-room",
        Metadata: &plugnmeet.RoomMetadata{
            RoomFeatures: &plugnmeet.RoomFeatures{
                InsightsFeatures: &plugnmeet.InsightsFeatures{
                    IsAllow: true,
                },
            },
        },
    }
    
    model := &RoomModel{settingsModel: mockSettingsModel}
    model.injectMeetingNotesSettings(req)
    
    // Then: IsAllow = true, 提示词已注入
    assert.True(t, req.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.IsAllow)
    assert.Equal(t, "生成会议纪要", req.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.SummarizationPrompt)
}

func TestInjectMeetingNotesSettings_Disabled(t *testing.T) {
    // Given: 系统设置中禁用会议纪要
    mockSettings := map[string]interface{}{
        "meetingNotes": map[string]interface{}{
            "enabled": false,
        },
    }
    
    // When: 创建房间
    req := createTestRoomRequest()
    model := &RoomModel{settingsModel: mockSettingsModel}
    model.injectMeetingNotesSettings(req)
    
    // Then: IsAllow = false
    assert.False(t, req.Metadata.RoomFeatures.InsightsFeatures.AiFeatures.MeetingSummarizationFeatures.IsAllow)
}

func TestInjectMeetingNotesSettings_SettingsModelNil(t *testing.T) {
    // Given: 未注入 settingsModel（向后兼容）
    req := createTestRoomRequest()
    model := &RoomModel{settingsModel: nil}
    
    // When: 创建房间
    model.injectMeetingNotesSettings(req)
    
    // Then: 不崩溃，使用默认行为
    // (验证函数返回，不抛出 panic)
}
```

#### 6.2 集成测试

**测试场景**：
1. 全局启用 → 新会议 `IsAllow = true`
2. 全局禁用 → 新会议 `IsAllow = false`
3. 自定义提示词 → 注入到房间元数据
4. 系统设置读取失败 → 不阻塞房间创建

#### 6.3 端到端测试（需要测试 bot）

1. 管理员配置系统设置
2. 创建新会议
3. 前端检查权限标志
4. 主持人启用会议纪要
5. Agent 启动并采集音频
6. （需要管理平台支持）生成纪要

### 7. 回归检查

#### 7.1 功能回归

- [ ] 创建会议（系统设置启用）
- [ ] 创建会议（系统设置禁用）
- [ ] 前端显示"允许启用"
- [ ] 主持人启用功能
- [ ] 主持人禁用功能
- [ ] 其他 Insights 特性不受影响（转写、翻译）

#### 7.2 兼容性回归

- [ ] 未注入 settingsModel 时不崩溃
- [ ] 系统设置读取失败不阻塞
- [ ] 现有房间不受影响
- [ ] 旧前端仍然工作

#### 7.3 性能回归

- [ ] 房间创建延迟 < +50ms
- [ ] 系统设置读取有超时保护
- [ ] 失败快速返回

### 8. 实施步骤

#### Phase 1: 基础设施（不影响功能）

1. 修改 `RoomModel` 结构添加 `settingsModel` 字段
2. 修改构造函数添加依赖注入参数
3. 编写单元测试框架

#### Phase 2: 注入逻辑（核心功能）

1. 实现 `injectMeetingNotesSettings` 函数
2. 在 `setRoomDefaults` 中调用
3. 编写单元测试验证

#### Phase 3: 集成测试

1. 本地创建测试房间
2. 验证房间元数据
3. 前端权限检查

#### Phase 4: 端到端测试（需要管理平台）

1. 配置管理平台端点
2. 完整流程测试
3. 回归检查

## 阻塞项

### 1. 主工作区未提交改动

**状态**: 等待协调者决策
**影响**: 需要双方案独立存储的系统设置 API

**选项**:
- A: Cherry-pick 相关提交
- B: 在 c00263e 基线重新实现
- C: Stash 主工作区改动

### 2. 管理平台 API 支持

**状态**: 未验证
**影响**: 端到端测试和真实纪要生成

**需要确认**:
- 管理平台是否提供百炼 ASR API
- 管理平台是否提供纪要生成 API
- API 认证和协议

## 风险评估

### 低风险

- ✅ 注入逻辑简单，失败不阻塞
- ✅ 只影响新建房间
- ✅ 向后兼容

### 中风险

- ⚠️ 依赖系统设置 API（需要从主工作区获取）
- ⚠️ 需要管理平台支持真实测试

### 高风险

- ❌ 无（设计已最小化风险）

## 交付物

1. ✅ 设计文档（本文档）
2. ⏳ 修改后的 `pkg/models/room.go`
3. ⏳ 修改后的 `pkg/models/room_create.go`
4. ⏳ 单元测试 `pkg/models/room_create_test.go`
5. ⏳ 集成测试脚本
6. ⏳ 回归检查清单
