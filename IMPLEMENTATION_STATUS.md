# 会议纪要功能实施状态报告

## 执行摘要

**当前状态**: 基础设施已就绪，存在关键配置桥接缺口  
**分支**: `stevenzxs/system-settings-contract`  
**HEAD**: `3ceca6a` (文档提交)  
**基线提交**: `db32ace` (系统设置后端)

---

## 1. 已实施组件

### 1.1 百炼 Provider 适配器 ✅

**提交**: `1e94418`  
**文件**: `pkg/insights/providers/bailian/`

**已实现**:
- ✅ WebSocket ASR 流式客户端 (`asr_stream.go`, 423 行)
- ✅ HTTP LLM 总结客户端 (`summarize.go`, 232 行)
- ✅ Provider 接口实现 (`client.go`, 118 行)
- ✅ 多区域支持 (cn-beijing, ap-southeast-1)
- ✅ PCM16 音频格式转换
- ✅ VAD 模式配置
- ✅ 错误处理和重连逻辑

**关键实现细节**:
```go
// asr_stream.go:74-75 - WebSocket URL 构建
url := fmt.Sprintf("wss://%s.%s.maas.aliyuncs.com/api-ws/v1/realtime?model=%s",
    workspaceID, region, model)

// summarize.go:59-60 - HTTP Endpoint 构建
url := fmt.Sprintf("https://%s.%s.maas.aliyuncs.com/compatible-mode/v1/chat/completions",
    workspaceID, region)
```

**asrAppKey 映射核对** ✅:
- 当前实现: `asrModel` 参数从 `options.asr_model` 读取，默认 `qwen3-asr-flash-realtime`
- 协议要求: `AsrAppKey` → URL 参数 `model=<AsrAppKey>`
- 结论: **映射正确**，但需要配置桥接才能从系统设置读取

### 1.2 房间创建注入 ✅

**提交**: `278ccc9`  
**文件**: `pkg/models/room_create.go`

**已实现**:
- ✅ `injectMeetingNotesConfig()` 方法 (66 行)
- ✅ 从系统设置读取会议笔记配置
- ✅ 只注入 `IsAllow` 和 `SummarizationPrompt`
- ✅ 尊重房间创建者的显式设置
- ✅ 不注入凭据到房间元数据

**关键安全保证**:
```go
// room_create.go:391-450 - 注入逻辑
sumFeatures.IsAllow = true  // 只设置能力标志
sumFeatures.SummarizationPrompt = enabledConfig.Prompt  // 只设置提示词
// 不注入: provider type, API keys, workspace IDs, endpoints
```

### 1.3 系统设置后端 ✅

**提交**: `db32ace` (基线)  
**文件**: `pkg/models/product_admin_system_settings.go`

**已实现**:
- ✅ 双方案独立存储 (`MeetingNotesConfigs`)
- ✅ 字段级更新 (避免并发覆盖)
- ✅ 密钥重复加密修复 (`isEncrypted()`)
- ✅ 部分更新 API (`UpdateMeetingNotes` 签名拆分)
- ✅ GetSettings() 脱敏处理 (返回 `*Configured` 标志)
- ✅ 六个系统设置端点保持

**安全验证** ✅:
- ✅ 凭据不进入房间元数据
- ✅ 凭据不进入日志
- ✅ 加密存储在数据库

---

## 2. 关键缺口分析

### 2.1 配置桥接缺口 ⚠️ (高优先级)

**问题**: 百炼 Provider 从 `config.yaml` 读取配置，但系统设置存储在数据库中

**当前流程**:
```
系统设置 DB (加密凭据)
    ↓
GetSettings() → 返回脱敏数据 (asrApiKeyConfigured: true)
    ↓
❌ 百炼 Provider 无法获取真实凭据
    ↓
百炼 Provider 从 config.yaml 读取 (如果有配置)
```

**需要的桥接**:
```go
// 方案 A: 启动时同步
func syncSystemSettingsToConfig(db *gorm.DB, cfg *config.AppConfig) error {
    settings, err := GetSettings(ctx)
    // 解密凭据
    // 更新 cfg.Insights.Providers[ProviderBailian]
}

// 方案 B: 动态读取
func (s *InsightsModel) getProviderFromSystemSettings(...) 
    // 从数据库读取并解密凭据
    // 创建临时 ProviderAccount
```

**影响**: 百炼 Provider 目前无法使用系统设置中的凭据

### 2.2 会管配置缺口 ⚠️ (中优先级)

**问题**: 会管配置只有存储，没有运行时 Provider 实现

**当前状态**:
```go
// product_admin_system_settings.go:58-64
type ManagementPlatformConfig struct {
    PlatformUrl string `json:"platformUrl"` // ASR WebSocket URL
    SummaryUrl  string `json:"summaryUrl"`  // 会议总结 URL
    MinutesUrl  string `json:"minutesUrl"`  // 会议纪要 URL
    ApiKey      string `json:"apiKey"`      // 加密存储
}
```

**缺失**:
- ❌ `pkg/insights/providers/management_platform/` 目录不存在
- ❌ 没有 HTTP/WebSocket 客户端调用这些 URL
- ❌ 没有认证逻辑使用 `ApiKey`
- ❌ 没有实现 `insights.Provider` 接口

**证据** (来自 EVIDENCE_REPORT.md):
> "管理平台服务在 plugNmeet-server 代码库中不存在。系统设置中的'管理平台'和'百炼'配置字段是前端配置选项，但没有对应的运行时 Insights Provider 实现。"

**需要的实现**:
- 新建 `pkg/insights/providers/management_platform/`
- 实现 WebSocket ASR 客户端 (调用 PlatformUrl)
- 实现 HTTP 总结客户端 (调用 SummaryUrl)
- 实现 HTTP 纪要客户端 (调用 MinutesUrl)
- 实现 `insights.Provider` 接口

### 2.3 asrAppKey 映射核对 ✅ (已验证)

**核对结果**: 当前实现正确

**系统设置字段**:
```go
type BailianConfig struct {
    AsrApiKey       string `json:"asrApiKey"`       // → Authorization: Bearer <API_KEY>
    AsrAppKey       string `json:"asrAppKey"`       // → URL 参数: model=<AsrAppKey>
    WorkspaceId     string `json:"workspaceId"`     // → URL 中: {WorkspaceId}.cn-beijing...
    LlmApiKey       string `json:"llmApiKey"`       // → Authorization: Bearer <API_KEY>
    LlmModelId      string `json:"llmModelId"`      // → 请求体: "model": "<LlmModelId>"
    SummaryEndpoint string `json:"summaryEndpoint"` // → Base URL (可选)
}
```

**当前实现映射**:
- `AsrApiKey` → `Credentials.APIKey` ✅
- `AsrAppKey` → `Options["asr_model"]` ✅ (默认: qwen3-asr-flash-realtime)
- `WorkspaceId` → `Options["workspace_id"]` ✅
- `LlmApiKey` → `Credentials.APIKey` ✅ (可共用)
- `LlmModelId` → `Options["llm_model"]` ✅ (默认: qwen-plus)

**结论**: 映射关系正确，但需要配置桥接才能生效

---

## 3. 测试状态

### 3.1 单元测试 ⚠️

**已创建**: `pkg/models/room_create_injection_test.go` (167 行)

**测试覆盖**:
- ✅ 结构验证
- ✅ 显式设置保留
- ✅ 无凭据注入验证
- ✅ 字段映射文档

**跳过原因**:
```go
func TestInjectMeetingNotesConfig_NoSystemSettings(t *testing.T) {
    t.Skip("Requires database connection")
}
```

**需要的测试**:
- [ ] 配置桥接单元测试 (Mock DB)
- [ ] 百炼 Provider Mock WebSocket 测试
- [ ] 百炼 Provider Mock HTTP 测试
- [ ] 端到端集成测试

### 3.2 编译状态 ⚠️

**Windows 环境**:
```bash
$ go build -o /dev/null ./pkg/insights/providers/bailian/...
# 成功，无错误

$ go build -v ./...
# 失败: livekit/media-sdk@v0.1.1/opus 平台约束
# 原因: Windows 不支持 CGO opus 编译
```

**Linux 环境**:
- 需要验证完整编译
- 需要运行集成测试

---

## 4. 安全验证

### 4.1 凭据保护 ✅

**已验证**:
- ✅ `GetSettings()` 返回脱敏数据 (`asrApiKeyConfigured: true`, 不是真实密钥)
- ✅ 房间注入只使用 `enabled`, `provider`, `prompt`
- ✅ 日志不包含凭据
- ✅ 数据库加密存储 (`encryptSecret()`)

**代码证据**:
```go
// product_admin_system_settings.go:130
"asrApiKeyConfigured": notesCfg.Configs.Bailian.AsrApiKey != "",  // 只返回标志

// product_admin_system_settings.go:228-235 (日志)
m.logger.WithFields(logrus.Fields{
    "audit_action":    "update_meeting_notes",
    "actor_id":        actorID,
    "provider":        notesCfg.Provider,
    // 不记录 API 密钥或端点
}).Info("system settings audit")
```

### 4.2 房间元数据安全 ✅

**已验证**:
- ✅ 只注入 `IsAllow` (布尔值) 和 `SummarizationPrompt` (字符串)
- ✅ 不注入 provider type, API keys, workspace IDs, endpoints
- ✅ Protobuf 定义中 `MeetingSummarizationFeatures` 没有凭据字段

---

## 5. 剩余工作清单

### 5.1 高优先级 (阻塞功能)

#### A. 配置桥接实现
**文件**: `pkg/models/product_admin_system_settings.go` 或 `pkg/services/insights/`

**需要实现**:
```go
// 选项 1: 启动时同步
func SyncSystemSettingsToInsightsConfig(ctx context.Context, db *gorm.DB, cfg *config.AppConfig) error

// 选项 2: 动态 Provider 创建
func (s *InsightsService) createProviderFromSystemSettings(providerType string) (insights.Provider, error)
```

**工作量**: ~200-300 行代码  
**风险**: 中 (需要处理解密、错误恢复)

#### B. 百炼凭据解密
**文件**: `pkg/models/product_admin_system_settings.go`

**需要实现**:
```go
func (m *ProductAdminSystemSettingsModel) GetBailianCredentials(ctx context.Context) (*BailianCredentials, error) {
    // 从数据库读取加密的 AsrApiKey, LlmApiKey
    // 使用 decryptSecret() 解密
    // 返回明文凭据 (只在内存中)
}
```

**工作量**: ~50 行代码  
**风险**: 低 (逻辑简单)

### 5.2 中优先级 (功能增强)

#### C. 会管 Provider 实现
**文件**: `pkg/insights/providers/management_platform/` (新建)

**需要实现**:
- WebSocket ASR 客户端 (调用 PlatformUrl)
- HTTP 总结客户端 (调用 SummaryUrl)
- HTTP 纪要客户端 (调用 MinutesUrl)
- `insights.Provider` 接口

**工作量**: ~900 行代码  
**风险**: 中 (依赖外部 API 契约)

#### D. 集成测试
**文件**: `pkg/insights/providers/bailian/*_test.go`

**需要实现**:
- Mock WebSocket 服务器测试
- Mock HTTP 服务器测试
- 配置桥接集成测试
- 端到端流程测试

**工作量**: ~400 行代码  
**风险**: 低 (标准测试模式)

### 5.3 低优先级 (优化)

#### E. 性能优化
- ASR 音频缓冲优化
- HTTP 连接池
- 并发会议支持

#### F. 监控和日志
- Bailian API 调用指标
- 错误率跟踪
- 成本估算

---

## 6. 会管配置接口契约分析

### 6.1 当前代码中的调用缺口

**已确认不存在**:
- ❌ `cloudmeet-api` 目录或文件
- ❌ `cloudmeet-jigasi` 目录或文件
- ❌ 调用 `ManagementPlatformConfig.PlatformUrl` 的代码
- ❌ 调用 `ManagementPlatformConfig.SummaryUrl` 的代码
- ❌ 调用 `ManagementPlatformConfig.MinutesUrl` 的代码
- ❌ 使用 `ManagementPlatformConfig.ApiKey` 的认证逻辑

**证据** (EVIDENCE_REPORT.md):
> "代码库中没有'管理平台'服务的定义"  
> "没有 HTTP 客户端代码调用这些 URL"  
> "没有对应的 `insights.Provider` 实现"

### 6.2 需要的外部依赖

**如果会管服务存在，需要**:
1. **API 契约文档**:
   - ASR WebSocket 协议 (消息格式、认证方式)
   - 总结 HTTP API (请求/响应格式)
   - 纪要 HTTP API (请求/响应格式)

2. **认证机制**:
   - ApiKey 在 Header 还是 Query Parameter?
   - 是否需要额外的认证步骤?

3. **错误处理**:
   - 错误码定义
   - 重试策略
   - 超时配置

**当前无法确认以上信息，因此不能实现会管 Provider**。

---

## 7. 推荐实施顺序

### Phase 1: 配置桥接 (高优先级)
1. 实现 `GetBailianCredentials()` 解密方法
2. 实现启动时同步或动态 Provider 创建
3. 验证百炼 Provider 能从系统设置读取凭据
4. 编写单元测试

### Phase 2: 百炼集成测试 (高优先级)
1. 在 Linux 环境编译
2. 使用 Mock WebSocket/HTTP 服务器测试
3. 使用真实凭据进行端到端测试
4. 性能基准测试

### Phase 3: 会管 Provider (中优先级)
**前提**: 获取会管服务 API 契约
1. 设计 Provider 接口
2. 实现 WebSocket ASR 客户端
3. 实现 HTTP 总结/纪要客户端
4. 集成测试

### Phase 4: 生产部署 (低优先级)
1. 监控和日志
2. 性能优化
3. 文档完善

---

## 8. 精确阻塞点

### 8.1 Windows CGO 阻塞

**问题**: `livekit/media-sdk@v0.1.1/opus` 需要 CGO，Windows 不支持  
**影响**: 无法本地编译和运行完整测试  
**解决方案**: 
- 使用 WSL2
- 使用 Docker 容器
- 部署到 Linux 服务器

**不扩大权限**: 按任务要求，不修改 Windows 环境或安装额外工具

### 8.2 真实凭据阻塞

**问题**: 集成测试需要真实 Bailian API Key 和 Workspace ID  
**影响**: 无法验证端到端流程  
**解决方案**: 
- 使用 Mock 服务器进行单元测试
- 在测试环境配置真实凭据
- 分阶段验证 (先 ASR，后总结)

### 8.3 会管 API 契约阻塞

**问题**: 没有会管服务的 API 文档或代码  
**影响**: 无法实现会管 Provider  
**解决方案**: 
- 标记为已知缺口
- 等待 API 契约文档
- 或确认会管服务不存在，移除配置选项

---

## 9. 可复现本地步骤

### 9.1 当前可验证的步骤 (Windows)

```bash
# 1. 进入工作区
cd /d/orca/workspaces/plugNmeet/system-settings-contract

# 2. 验证百炼 Provider 语法
cd upstream/plugnmeet-server
go build -o /dev/null ./pkg/insights/providers/bailian/...
# 预期: 成功，无错误

# 3. 验证房间注入语法
gofmt -e pkg/models/room_create.go > /dev/null 2>&1 && echo "Syntax OK"
# 预期: "Syntax OK"

# 4. 验证系统设置语法
go build -o /dev/null ./pkg/models/product_admin_system_settings.go
# 预期: 成功，无错误

# 5. 查看当前提交
git log --oneline db32ace..HEAD
# 预期: 5 个提交 (1e94418, 278ccc9, 7418b66, a5a3b3d, 3ceca6a)
```

### 9.2 Linux 环境需要的步骤

```bash
# 1. 安装 Go 1.21+
# 2. 安装 CGO 依赖 (opus)
sudo apt-get install libopus-dev

# 3. 完整编译
cd upstream/plugnmeet-server
go build -v ./...
# 预期: 成功 (如果 CGO 配置正确)

# 4. 运行单元测试
go test ./pkg/insights/providers/bailian/...
# 预期: 测试通过 (如果有测试)

# 5. 配置真实凭据并运行集成测试
# (需要 Bailian API Key 和 Workspace ID)
```

---

## 10. 总结

### 已完成 ✅
- 百炼 Provider 适配器 (780 行)
- 房间创建注入逻辑 (66 行)
- 系统设置后端基线 (db32ace)
- 安全架构设计 (无凭据泄漏)
-  comprehensive 文档 (~40k 字)

### 关键缺口 ⚠️
1. **配置桥接**: 百炼 Provider 无法从系统设置 DB 读取凭据
2. **会管 Provider**: 只有配置存储，没有运行时实现
3. **集成测试**: 需要 Linux 环境和真实凭据

### 精确阻塞 🔴
- Windows CGO 阻止本地编译
- 需要真实 Bailian 凭据进行端到端测试
- 需要会管 API 契约文档 (如果会管服务存在)

### 下一步行动 🎯
1. 实现配置桥接 (高优先级)
2. 在 Linux 环境验证编译和测试
3. 获取真实凭据进行集成测试
4. 确认会管服务是否存在，如果存在获取 API 契约

---

**报告生成时间**: 2026-12-22  
**分支**: `stevenzxs/system-settings-contract`  
**状态**: 基础设施就绪，配置桥接受阻
