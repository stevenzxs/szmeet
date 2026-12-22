# 系统设置模块拆包计划

## 背景

当前 `pkg/models` 中混入了系统设置配置结构、加解密、双 Provider 配置合并、运行时配置桥等逻辑，但该包同时依赖 Insights、Azure Speech SDK、LiveKit media 等重依赖，导致：

- 单元测试难以独立执行
- Linux/WSL 下编译仍被原生依赖阻塞
- 配置逻辑变更容易被会议/音视频依赖链放大影响

## 目标

将系统设置相关逻辑拆分为轻量、可独立编译、可独立测试的模块，不改变现有 HTTP 接口契约，不改变数据库表结构，不影响现有业务行为。

## 非目标

- 不重构会议室创建主流程
- 不重构 Insights Agent 主流程
- 不调整对外 API 路由
- 不引入新功能
- 不处理管理平台 Provider 的真实运行时接入

## 拆分原则

1. 先抽纯逻辑，不先改接口。
2. 先保证编译与现有行为一致，再迁移调用方。
3. 新包不依赖 `pkg/models`。
4. 新包不依赖 `pkg/services/insights`。
5. 新包不依赖 Azure Speech SDK、LiveKit media-sdk 等重依赖。
6. 测试优先覆盖纯逻辑，不依赖真实数据库和外部服务。

## 建议新包

### 1. `pkg/systemsettings/types`

职责：定义系统设置纯数据结构。

建议内容：

- `Theme`
- `SmtpConfig`
- `BailianConfig`
- `ManagementPlatformConfig`
- `MeetingNotesConfigs`
- `MeetingNotesConfig`
- `MeetingNotesRuntimeConfig`

要求：

- 只定义结构体与 JSON tag
- 不包含 DB 操作
- 不包含 SMTP 网络调用
- 不包含 Provider 校验副作用

---

### 2. `pkg/systemsettings/crypto`

职责：系统设置密钥加解密。

建议内容：

- `EncryptSecret(secretKey, plaintext string) (string, error)`
- `DecryptSecret(secretKey, ciphertext string) (string, error)`
- `IsEncrypted(text string) bool`

迁移来源：

- `ProductAdminSystemSettingsModel.encryptSecret`
- `ProductAdminSystemSettingsModel.decryptSecret`
- `ProductAdminSystemSettingsModel.isEncrypted`

要求：

- 纯函数实现
- 可单测
- 不依赖 `logrus`、`gorm`、AppConfig 全量对象

---

### 3. `pkg/systemsettings/merge`

职责：会议纪要配置合并与局部更新。

建议内容：

- `MergeMeetingNotesConfig(existing, patch MeetingNotesConfig) MeetingNotesConfig`
- `MergeBailianConfig(existing, patch BailianConfig) BailianConfig`
- `MergeManagementPlatformConfig(existing, patch ManagementPlatformConfig) ManagementPlatformConfig`
- `NormalizeProvider(provider string) (string, error)`
- `ValidatePrompt(prompt string) error`

迁移来源：

- `UpdateMeetingNotes` 中的配置合并逻辑
- Provider 合法性判断
- Prompt 长度校验

要求：

- 纯逻辑，无 DB
- 对“密钥为空则保留旧值”“两方案独立保存”做明确单测

---

### 4. `pkg/systemsettings/sanitize`

职责：后台接口响应脱敏。

建议内容：

- `SanitizeGetSettingsResponse(input SystemSettingsSnapshot) map[string]interface{}`

迁移来源：

- `GetSettings()` 中的响应组装逻辑

要求：

- 不返回任何密钥原文
- 只暴露 `passwordConfigured`、`asrApiKeyConfigured`、`llmApiKeyConfigured`、`apiKeyConfigured`

---

### 5. `pkg/systemsettings/runtime`

职责：运行时配置对象组装。

建议内容：

- `BuildRuntimeConfig(cfg MeetingNotesConfig, decrypt func(string) (string, error)) (*MeetingNotesRuntimeConfig, error)`

迁移来源：

- `GetMeetingNotesRuntimeConfig()` 中与运行时对象组装相关的纯逻辑

要求：

- 只组装所选 Provider 的运行时配置
- 不直接读 DB
- 单测可注入解密函数

---

## 迁移步骤

### 阶段 1：建立新包与纯函数测试

1. 新增 `pkg/systemsettings/types`
2. 新增 `pkg/systemsettings/crypto`
3. 新增 `pkg/systemsettings/merge`
4. 新增 `pkg/systemsettings/sanitize`
5. 新增 `pkg/systemsettings/runtime`
6. 为新包补单元测试
7. 验证新包可独立 `go test`

交付标准：

- 新包编译通过
- 新包测试不依赖数据库和外部服务
- 不改变现有业务代码行为

---

### 阶段 2：替换 `pkg/models` 内部实现

1. `pkg/models/product_admin_system_settings.go` 改为调用新包
2. 保留现有公开方法签名
3. 保留现有 DB 读写逻辑
4. 保留现有 HTTP 响应格式
5. 用现有测试/接口联调确认行为不变

交付标准：

- 现有接口契约不变
- 现有本地 Docker 验收场景不回归

---

### 阶段 3：收缩 `pkg/models` 职责

1. `pkg/models` 仅保留与 DB、HTTP、业务流程编排相关的薄封装
2. 删除已迁移到 systemsettings 的纯逻辑
3. 检查是否仍有其他包可直接依赖 systemsettings 新包
4. 补必要注释说明职责边界

交付标准：

- `pkg/models` 不再承担系统设置纯逻辑职责
- 后续新增系统设置测试优先落在 systemsettings 新包

---

## 测试策略

### 新包单元测试优先覆盖

1. 加密/解密往返
2. `IsEncrypted` 对明文、密文、异常输入的判断
3. SMTP JSON 字段映射
4. MeetingNotes 双 Provider 独立合并
5. 空密钥保留旧值
6. Provider 合法值/非法值
7. Prompt 边界长度
8. 脱敏响应不包含密钥原文
9. 运行时配置只解密所选 Provider

### 回归验收

1. 本地 Docker 系统设置六端点不回退
2. 百炼配置读写不回退
3. 全局开关启用/关闭不回退
4. 密钥 `*Configured` 脱敏不回退

## 风险

1. `pkg/models` 当前依赖重，直接迁移时可能暴露隐藏耦合。
2. 如果一次性迁移过多，容易引入行为差异。
3. `sanitize` 与现有 `GetSettings()` 返回结构必须逐字段对齐，避免前端联调回归。

## 建议落地顺序

先落：

- `types`
- `crypto`
- `merge`

再落：

- `sanitize`
- `runtime`

最后再做：

- `pkg/models` 调用点替换

## 审阅重点

请重点确认：

1. 是否同意按 `pkg/systemsettings/*` 拆包。
2. 是否先只拆纯逻辑，不动 DB 与 HTTP 层。
3. 是否接受“先新包测试，再替换 models”的两阶段迁移。
4. 是否保留现有接口文档作为行为基准。
