# 系统设置 Admin API 规范

## 概述

系统设置提供全局配置管理，包括外观主题、SMTP 发件服务、会议纪要服务。所有配置为全局唯一，替代原房间级配置。

## 权限要求

所有端点需要管理员（admin）权限。

## API 端点

### 1. 获取系统设置

**GET** `/api/v1/admin/system-settings`

获取当前系统所有配置（密钥字段不返回）。

**Response 200**
```json
{
  "theme": "light",
  "smtp": {
    "server": "smtp.example.com",
    "port": 587,
    "encryption": "STARTTLS",
    "username": "mailer@example.com",
    "fromAddress": "noreply@example.com",
    "fromName": "会聚会议",
    "passwordConfigured": true
  },
  "meetingNotes": {
    "enabled": true,
    "provider": "bailian",
    "prompt": "请生成本次会议的详细纪要...",
    "configs": {
      "bailian": {
        "asrApiKeyConfigured": true,
        "asrAppKey": "app-key-value",
        "llmApiKeyConfigured": true,
        "llmModelId": "qwen-plus"
      },
      "management-platform": {
        "platformUrl": "https://meet-mgmt.example.com",
        "apiKeyConfigured": true
      }
    }
  }
}
```

**字段说明：**
- `theme`: `"light"` | `"dark"`
- `smtp.passwordConfigured`: SMTP 密码是否已配置（布尔标志）
- `smtp.password`: **不返回**（write-only）
- `meetingNotes.enabled`: 全局启用/禁用会议纪要
- `meetingNotes.provider`: 当前活动的 provider
- `meetingNotes.prompt`: 全局纪要生成提示词
- `meetingNotes.configs`: **两套方案配置独立保存**，始终返回已配置的所有方案
- `meetingNotes.configs.*.asrApiKeyConfigured/llmApiKeyConfigured/apiKeyConfigured`: 密钥配置状态布尔标志，不返回密钥原文

---

### 2. 更新外观主题

**PUT** `/api/v1/admin/system-settings/theme`

立即切换全局主题，所有在线管理员会话即时生效。

**Request**
```json
{
  "theme": "dark"
}
```

**Response 200**
```json
{
  "success": true,
  "theme": "dark"
}
```

**Response 400** - 参数错误
```json
{
  "error": "INVALID_THEME",
  "message": "Theme must be 'light' or 'dark'"
}
```

---

### 3. 更新 SMTP 配置

**PUT** `/api/v1/admin/system-settings/smtp`

更新 SMTP 发件配置。支持局部更新，未提供的字段（包括密码）保留已存值。

**Request**
```json
{
  "server": "smtp.example.com",
  "port": 587,
  "encryption": "STARTTLS",
  "username": "mailer@example.com",
  "password": "new_password_optional",
  "fromAddress": "noreply@example.com",
  "fromName": "会聚会议"
}
```

**字段说明：**
- `encryption`: `"NONE"` | `"STARTTLS"` | `"SSL/TLS"`
- `password`: 可选，仅在需要更新密码时提供

**Response 200**
```json
{
  "success": true,
  "passwordConfigured": true
}
```

**Response 400** - 验证失败
```json
{
  "error": "INVALID_SMTP_CONFIG",
  "message": "Invalid server address or port",
  "fields": {
    "server": "Must be a valid hostname or IP",
    "port": "Must be between 1 and 65535"
  }
}
```

**Response 500** - 连接测试失败
```json
{
  "error": "SMTP_CONNECTION_FAILED",
  "message": "Cannot connect to SMTP server",
  "details": "Connection timeout after 5s"
}
```

**业务规则：**
1. 更新时后端应测试 SMTP 服务器可达性（快速连接测试，不发邮件）
2. 密码字段为空或不提供时，保留现有密码（不重复加密已加密密码）
3. 密码替换需明确提供新明文值
4. 配置成功保存后，`passwordConfigured` 字段变为 `true`

---

### 4. 发送 SMTP 测试邮件

**POST** `/api/v1/admin/system-settings/smtp/test`

使用**当前已保存**的 SMTP 配置发送测试邮件。若配置未完整保存或上次更新失败，返回错误。

**Request**
```json
{
  "toEmail": "test@example.com"
}
```

**Response 200**
```json
{
  "success": true,
  "message": "Test email sent successfully to test@example.com"
}
```

**Response 400** - SMTP 未配置
```json
{
  "error": "SMTP_NOT_CONFIGURED",
  "message": "SMTP settings are not configured. Please save valid settings first."
}
```

**Response 500** - 发送失败
```json
{
  "error": "EMAIL_SEND_FAILED",
  "message": "Failed to send test email",
  "details": "Authentication failed"
}
```

**业务规则：**
1. **仅使用数据库/配置文件中已持久化的 SMTP 配置**
2. 不接受临时配置参数
3. 配置提交失败或未保存时，此接口返回 400
4. 测试邮件标题：`"[会聚会议] SMTP 配置测试"`
5. 测试邮件内容简单说明："这是一封测试邮件..."

---

### 5. 更新会议纪要服务配置

**PUT** `/api/v1/admin/system-settings/meeting-notes`

更新会议纪要全局配置。支持局部更新：
- 仅更新全局开关/提示词/活动 provider：不提供 `configProvider` 和 `config`
- 更新特定方案配置：提供 `configProvider` + `config`，只更新该方案，不影响另一方案
- 切换活动方案：只提供 `provider`，不清空任一方案配置

**Request - 仅切换活动 provider**
```json
{
  "enabled": true,
  "provider": "management-platform"
}
```

**Request - 更新百炼配置（不影响管理平台配置）**
```json
{
  "enabled": true,
  "configProvider": "bailian",
  "config": {
    "asrApiKey": "new_asr_key_optional",
    "asrAppKey": "new_app_key_optional",
    "llmApiKey": "new_llm_key_optional",
    "llmModelId": "qwen-plus"
  }
}
```

**Request - 更新管理平台配置（不影响百炼配置）**
```json
{
  "enabled": true,
  "configProvider": "management-platform",
  "config": {
    "platformUrl": "https://meet-mgmt.example.com",
    "apiKey": "new_key_optional"
  }
}
```

**字段说明：**
- `enabled`: 全局启用/禁用会议纪要功能
- `provider`: `"bailian"` | `"management-platform"` - 当前活动的方案
- `prompt`: 全局纪要生成提示词（1-500字符）
- `configProvider`: 要更新配置的方案，可选，不提供则不更新任何方案配置
- `config`: 对应方案的配置，密钥字段可选，仅在需要更新时提供

**Response 200**
```json
{
  "success": true,
  "provider": "bailian",
  "enabled": true,
  "configProvider": "bailian"
}
```

**Response 400** - 验证失败
```json
{
  "error": "INVALID_NOTES_CONFIG",
  "message": "Invalid configuration for provider 'bailian'",
  "fields": {
    "config.asrApiKey": "API key is required for new configuration"
  }
}
```

**Response 500** - Provider 验证失败
```json
{
  "error": "PROVIDER_VALIDATION_FAILED",
  "message": "Cannot validate bailian configuration",
  "details": "API key authentication failed"
}
```

**业务规则：**
1. **两套方案独立保存**：百炼和管理平台配置各自独立存储，互不影响
2. **局部更新**：
   - 只提供 `provider` 时：切换活动方案，不影响任一方案配置
   - 提供 `configProvider` + `config` 时：只更新指定方案，另一方案配置保持不变
3. 密钥字段（asrApiKey/llmApiKey/apiKey）为空或不提供时，保留该方案已存密钥
4. 密钥替换需提供新明文值，自动加密存储
5. `enabled` 和 `prompt` 为全局字段，影响所有方案

---

### 6. 删除旧房间级纪要配置（迁移）

**DELETE** `/api/v1/admin/system-settings/migration/room-notes`

删除所有房间 metadata 中的旧纪要配置字段（`summaryEnabled`, `summaryPrompt`）。

**Request** - 无 body

**Response 200**
```json
{
  "success": true,
  "deletedRooms": 42,
  "message": "Deleted room-level notes settings from 42 rooms"
}
```

**Response 403** - 未授权
```json
{
  "error": "MIGRATION_NOT_AUTHORIZED",
  "message": "This operation requires explicit administrator confirmation"
}
```

**业务规则：**
1. 此接口为一次性迁移操作
2. 执行前应有明确授权记录
3. 删除后不可恢复
4. 建议实施前备份房间 metadata

---

## 数据模型

### SystemSettings (数据库表或 YAML 配置)

```typescript
interface SystemSettings {
  theme: "light" | "dark";
  smtp: SmtpConfig | null;
  meetingNotes: MeetingNotesConfig | null;
  updatedAt: Date;
  updatedBy: string; // 管理员用户 ID
}

interface SmtpConfig {
  server: string;
  port: number;
  encryption: "NONE" | "STARTTLS" | "SSL/TLS";
  username: string;
  password: string; // 加密存储
  fromAddress: string;
  fromName: string;
}

interface MeetingNotesConfig {
  enabled: boolean;
  provider: "bailian" | "management-platform";
  prompt: string;
  configs: {
    bailian?: BailianConfig;
    "management-platform"?: ManagementPlatformConfig;
  };
}

interface BailianConfig {
  asrApiKey: string; // 加密存储
  asrAppKey: string; // ASR 模型/App Key
  summaryEndpoint: string; // 总结服务 Endpoint
  workspaceId: string; // 北京 Workspace ID
  llmApiKey: string; // 加密存储
  llmModelId: string; // 总结模型
}

interface ManagementPlatformConfig {
  platformUrl: string; // ASR WebSocket URL
  summaryUrl: string; // 会议总结 URL
  minutesUrl: string; // 会议纪要 URL
  apiKey: string; // 加密存储
}
```

---

## 安全要求

1. **密钥加密存储**：所有 API Key、密码使用应用密钥加密后存储
2. **密钥读取保护**：GET 接口不返回密钥原文，显示 `"***已配置***"` 或 `null`
3. **密钥替换审计**：记录密钥更新操作的时间和操作人
4. **SMTP 测试限流**：单管理员每分钟最多 3 次测试邮件
5. **配置变更日志**：记录所有系统设置变更（审计日志）

---

## 前后端交互时序

### 场景 1：首次配置 SMTP

```
前端: PUT /api/admin/system-settings/smtp
      { server, port, encryption, username, password, fromAddress, fromName }

后端: 1. 验证字段格式
      2. 快速连接测试 SMTP 服务器
      3. 加密密码并保存到数据库
      4. 返回 { success: true, configured: true }

前端: 更新 UI，启用"发送测试邮件"按钮
```

### 场景 2：切换会议纪要 provider

```
前端: PUT /api/admin/system-settings/meeting-notes
      { enabled: true, provider: "management-platform", prompt, config }

后端: 1. 验证新 provider 配置完整性
      2. 调用新 provider API 验证连接性
      3. 验证成功：原子切换 provider 和配置
      4. 验证失败：保留旧 provider，返回错误
      5. 返回 { success: true, provider: "management-platform" }

前端: 更新 UI 显示当前 provider
```

### 场景 3：字段自动提交失败

```
前端: PUT /api/admin/system-settings/smtp (用户修改端口)
      { server, port: 465, encryption, username, fromAddress, fromName }

后端: 返回 400 { error: "SMTP_CONNECTION_FAILED", ... }

前端: 1. 在端口字段下方显示错误提示："无法连接到 SMTP 服务器"
      2. 字段保持用户输入值（465）
      3. 不恢复为之前的值
      4. 用户可以继续修改重试
```

---

## 实施注意事项

### 后端实施

1. **推荐存储：数据库表** + Redis 缓存（热更新）
   - 数据库存储持久配置
   - Redis 缓存提供毫秒级读取
   - 配置更新时同步刷新缓存

2. **避免 YAML + 重启**
   - 不推荐写入 YAML 配置文件（需重启服务生效）
   - 推荐数据库 + 热更新机制

3. **密钥加密**
   - 使用应用级加密密钥（环境变量 `APP_SECRET_KEY`）
   - AES-256-GCM 加密存储
   - 读取时解密后使用，不返回给前端

4. **SMTP 连接测试**
   - 配置更新时：快速连接测试（3秒超时）
   - 测试邮件发送：完整 SMTP 流程（10秒超时）

5. **Provider 切换事务性**
   - 新 provider 验证失败时，保留旧 provider 和配置
   - 使用数据库事务或原子更新

### 前端实施

1. **字段自动提交**
   - `onChange` 或 `onBlur` 触发 API 调用
   - Debounce 500ms（避免频繁请求）
   - 显示加载状态（字段右侧 spinner）

2. **错误处理**
   - 字段级错误显示在字段下方
   - 全局错误显示在卡片顶部
   - 失败后保留用户输入值，允许继续修改

3. **密钥字段 UI**
   - 显示 `"***已配置***"` 或空
   - 用户输入新值时覆盖
   - 提供"清除"操作（发送 `null`）

4. **SMTP 测试按钮状态**
   - `smtp.configured === false` 时禁用
   - 禁用时显示："保存后可发送邮箱验证码"
   - 启用时显示："发送测试邮件"
   - 测试中显示 loading

5. **Provider 切换确认**
   - 切换 provider 前弹窗确认："切换服务方案将替换当前配置，确认？"
   - 确认后提交新 provider 配置
   - 失败时显示错误并保持旧 provider 选中状态

---

## 测试用例

### 后端测试

1. ✅ 获取默认配置（首次）
2. ✅ 更新主题并验证即时生效
3. ✅ SMTP 配置验证（格式、连接性）
4. ✅ SMTP 密码更新与保留
5. ✅ SMTP 测试邮件（配置前/后）
6. ✅ 会议纪要 provider 切换事务性
7. ✅ 密钥字段加密存储与脱敏读取
8. ✅ 权限校验（非管理员拒绝）

### 前端测试

1. ✅ 页面加载显示当前配置
2. ✅ 主题切换即时生效
3. ✅ SMTP 字段自动提交与错误显示
4. ✅ 密钥字段交互（已配置/输入新值）
5. ✅ SMTP 测试按钮状态切换
6. ✅ Provider 切换确认与失败回退
7. ✅ 网络错误重试机制

---

## 附录：迁移计划

### 旧房间级配置清理

**影响范围：**
- 房间 metadata 中的 `summaryEnabled` 字段
- 房间 metadata 中的 `summaryPrompt` 字段

**执行步骤：**
1. 确认全局会议纪要配置已生效
2. 通知管理员即将执行迁移
3. 备份房间 metadata（建议）
4. 调用 `DELETE /api/admin/system-settings/migration/room-notes`
5. 验证房间 metadata 中旧字段已删除
6. 创建新会议验证使用全局配置

**回退计划：**
- 若全局配置失败，从备份恢复房间 metadata
- 暂时保留旧房间字段读取逻辑（向后兼容）
