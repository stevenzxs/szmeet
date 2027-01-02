# 系统设置后端接口文档

本文档描述当前 `main` 中已实现的系统设置后端接口，供后端开发、补测试和联调使用。

## 适用范围

- 服务：plugnmeet-server
- 路由前缀：`/api/v1/admin`
- 权限：管理员
- 数据源：系统设置全局唯一记录

## 通用约定

### 认证

所有接口都需要管理员认证。控制器内部从请求上下文读取当前管理员身份。

### 错误响应

错误统一返回 JSON：

```json
{
  "error": "ERROR_CODE",
  "message": "Human readable message"
}
```

部分错误会带 `details` 字段。

---

## 1. 获取系统设置

- **Method**: `GET`
- **Path**: `/system-settings`

### 功能

读取全局系统设置，敏感字段只返回配置状态，不返回原文。

### 成功响应 200

```json
{
  "theme": "light",
  "smtp": {
    "server": "smtp.example.com",
    "port": 587,
    "encryption": "STARTTLS",
    "username": "mailer@example.com",
    "fromAddress": "noreply@example.com",
    "fromName": "云会议",
    "passwordConfigured": true
  },
  "meetingNotes": {
    "enabled": true,
    "provider": "bailian",
    "prompt": "请生成本次会议纪要",
    "configs": {
      "bailian": {
        "asrApiKeyConfigured": true,
        "asrAppKey": "qwen-audio-3.0-asr-flash-streaming",
        "summaryEndpoint": "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
        "workspaceId": "ws-xxx",
        "llmApiKeyConfigured": true,
        "llmModelId": "qwen3.7-flash"
      },
      "management-platform": {
        "platformUrl": "wss://192.168.199.157:8090/v1/asr/stream/direct",
        "summaryUrl": "http://192.168.199.157/v1/ai/summary",
        "minutesUrl": "http://192.168.199.157/v1/ai/minutes",
        "apiKeyConfigured": false
      }
    }
  }
}
```

### 说明

- `smtp` 仅在已保存配置时返回。
- `smtp.fromName` 返回按下方「发件人名称解析规则」计算后的**生效值**，数据库仍保留管理员显式保存的原始值。
- `meetingNotes` 仅在已保存配置时返回。
- `*Configured` 字段表示密钥是否已配置。
- 接口不返回 SMTP 密码、ASR API Key、LLM API Key、管理平台 API Key 原文。

### 错误响应

#### 500

```json
{
  "error": "INTERNAL_ERROR",
  "message": "Failed to retrieve system settings"
}
```

---

## 2. 更新主题

- **Method**: `PUT`
- **Path**: `/system-settings/theme`

### 请求体

```json
{
  "theme": "dark"
}
```

### 字段说明

- `theme`: `light` 或 `dark`

### 成功响应 200

```json
{
  "success": true,
  "theme": "dark"
}
```

### 错误响应

#### 400

```json
{
  "error": "INVALID_THEME",
  "message": "Theme must be 'light' or 'dark'"
}
```

#### 400

```json
{
  "error": "INVALID_REQUEST",
  "message": "Invalid request body"
}
```

#### 500

```json
{
  "error": "INTERNAL_ERROR",
  "message": "Failed to update theme"
}
```

### 行为约束

- 只更新主题字段，不覆盖 SMTP 或会议纪要配置。

---

## 3. 更新 SMTP 配置

- **Method**: `PUT`
- **Path**: `/system-settings/smtp`

### 请求体

```json
{
  "server": "smtp.example.com",
  "port": 587,
  "encryption": "STARTTLS",
  "username": "mailer@example.com",
  "password": "new-password",
  "fromAddress": "noreply@example.com",
  "fromName": "云会议"
}
```

### 字段说明

- `server`: SMTP 服务器地址
- `port`: 端口号
- `encryption`: `NONE`、`STARTTLS`、`SSL/TLS`
- `username`: SMTP 用户名
- `password`: SMTP 密码，可选
- `fromAddress`: 发件地址
- `fromName`: 发件人名称，可选；保存前去除首尾空白，最长 128 个字符（按 rune 计），不得包含控制字符 / CR / LF / 非法 UTF-8，超过或非法 → 400（`INVALID_SMTP_CONFIG`）。空字符串允许保存，运行时按解析规则回退（默认 `云会议`）；保存后立即生效，无需重启。

### 成功响应 200

```json
{
  "success": true,
  "passwordConfigured": true
}
```

### 错误响应

#### 400

```json
{
  "error": "INVALID_SMTP_CONFIG",
  "message": "Invalid server address or port"
}
```

#### 400

```json
{
  "error": "INVALID_SMTP_CONFIG",
  "message": "Invalid sender name: at most 128 characters and no control characters"
}
```

#### 500

```json
{
  "error": "SMTP_CONNECTION_FAILED",
  "message": "Cannot connect to SMTP server",
  "details": "..."
}
```

#### 400

```json
{
  "error": "INVALID_REQUEST",
  "message": "Invalid request body"
}
```

#### 500

```json
{
  "error": "INTERNAL_ERROR",
  "message": "Failed to update SMTP configuration"
}
```

### 行为约束

- 更新前会做 SMTP 连接测试。
- `password` 为空时保留原密码。
- 密码只在非加密状态下加密后保存。
- 该接口只更新 SMTP 字段，不覆盖主题或会议纪要配置。
- 发件人名称解析规则（`GetSMTPRuntimeConfig`、启动 SMTP mailer、验证码邮件、测试邮件与 `SendSMTPMessage` / `BuildSMTPMessage` 共用）：
  1. 取已保存的 `smtp.fromName` 并去除首尾空白；
  2. 若为空，或等于历史遗留名称 `plugNmeet` / `会聚会议`（忽略大小写与首尾空白），回退到启动配置 `product_auth.email.from_name`；
  3. 若启动配置同样为空或为遗留值，回退到默认值 `云会议`（`pkg/config/product_auth.go` 默认值亦为 `云会议`）；
  4. 其他显式自定义值（例如 `我的会议`）原样生效，解析结果幂等。
- 该规则只影响运行时与 `GET /api/v1/admin/system-settings` 返回的生效值；`PUT` 保存的显式值（trim 后）仍按原样保存在 `pnm_system_settings.smtp_config.fromName`。

---

## 4. 发送 SMTP 测试邮件

- **Method**: `POST`
- **Path**: `/system-settings/smtp/test`

### 请求体

```json
{
  "toEmail": "test@example.com"
}
```

### 成功响应 200

```json
{
  "success": true,
  "message": "Test email sent successfully to test@example.com"
}
```

### 错误响应

#### 400

```json
{
  "error": "INVALID_EMAIL",
  "message": "Email address is required"
}
```

#### 400

```json
{
  "error": "SMTP_NOT_CONFIGURED",
  "message": "SMTP settings are not configured. Please save valid settings first."
}
```

#### 500

```json
{
  "error": "EMAIL_SEND_FAILED",
  "message": "Failed to send test email",
  "details": "..."
}
```

#### 400

```json
{
  "error": "INVALID_REQUEST",
  "message": "Invalid request body"
}
```

#### 500

```json
{
  "error": "INTERNAL_ERROR",
  "message": "Failed to send test email"
}
```

### 行为约束

- 只使用已保存的 SMTP 配置。
- 不接受临时 SMTP 参数。
- 配置不完整时返回 `SMTP_NOT_CONFIGURED`。
- 测试邮件发件人名称与验证码邮件使用同一解析规则（保存值 → 启动配置 → 默认 `云会议`）。

---

## 5. 更新会议纪要配置

- **Method**: `PUT`
- **Path**: `/system-settings/meeting-notes`

### 功能

更新会议纪要全局配置。支持：

- 更新全局开关
- 更新提示词
- 切换活动方案
- 更新指定方案配置

### 请求体示例：仅更新全局字段

```json
{
  "enabled": true,
  "provider": "bailian",
  "prompt": "请生成本次会议纪要"
}
```

### 请求体示例：更新百炼配置

```json
{
  "enabled": true,
  "provider": "bailian",
  "prompt": "请生成本次会议纪要",
  "configProvider": "bailian",
  "config": {
    "asrApiKey": "new-key",
    "asrAppKey": "qwen-audio-3.0-asr-flash-streaming",
    "llmApiKey": "new-llm-key",
    "llmModelId": "qwen3.7-flash",
    "summaryEndpoint": "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
    "workspaceId": "ws-xxx"
  }
}
```

### 请求体示例：更新管理平台配置

```json
{
  "enabled": true,
  "provider": "management-platform",
  "prompt": "请生成本次会议纪要",
  "configProvider": "management-platform",
  "config": {
    "platformUrl": "wss://192.168.199.157:8090/v1/asr/stream/direct",
    "summaryUrl": "http://192.168.199.157/v1/ai/summary",
    "minutesUrl": "http://192.168.199.157/v1/ai/minutes",
    "apiKey": "new-api-key"
  }
}
```

### 字段说明

- `enabled`: 是否全局启用会议纪要
- `provider`: 当前活动方案，支持 `bailian`、`management-platform`
- `prompt`: 纪要提示词
- `configProvider`: 要更新配置的方案
- `config`: 对应方案的配置对象

### 成功响应 200

```json
{
  "success": true,
  "meetingNotes": {
    "enabled": true,
    "provider": "bailian",
    "prompt": "请生成本次会议纪要",
    "configs": {
      "bailian": {
        "asrApiKeyConfigured": true,
        "asrAppKey": "qwen-audio-3.0-asr-flash-streaming",
        "summaryEndpoint": "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
        "workspaceId": "ws-xxx",
        "llmApiKeyConfigured": true,
        "llmModelId": "qwen3.7-flash"
      },
      "management-platform": {
        "platformUrl": "wss://192.168.199.157:8090/v1/asr/stream/direct",
        "summaryUrl": "http://192.168.199.157/v1/ai/summary",
        "minutesUrl": "http://192.168.199.157/v1/ai/minutes",
        "apiKeyConfigured": false
      }
    }
  }
}
```

### 错误响应

#### 400

```json
{
  "error": "INVALID_NOTES_CONFIG",
  "message": "Invalid configuration for provider 'bailian'"
}
```

#### 500

```json
{
  "error": "PROVIDER_VALIDATION_FAILED",
  "message": "Cannot validate bailian configuration",
  "details": "..."
}
```

#### 400

```json
{
  "error": "INVALID_REQUEST",
  "message": "Invalid request body"
}
```

#### 500

```json
{
  "error": "INTERNAL_ERROR",
  "message": "Failed to update meeting notes configuration"
}
```

### 行为约束

- 两套方案配置独立保存。
- 更新某个方案时，不影响另一个方案。
- 密钥字段为空时保留原值。
- 只更新提交的字段，不做整体覆盖。
- 成功后会返回完整 `meetingNotes` 配置。

---

## 6. 删除房间级旧纪要配置

- **Method**: `DELETE`
- **Path**: `/system-settings/migration/room-notes`

### 功能

删除房间级旧纪要配置字段。

### 成功响应 200

```json
{
  "success": true,
  "deletedRooms": 0,
  "message": "Deleted room-level notes settings from 0 rooms"
}
```

### 错误响应

#### 500

```json
{
  "error": "INTERNAL_ERROR",
  "message": "Failed to delete room notes settings"
}
```

### 行为约束

- 这是迁移清理接口。
- 删除的是房间维度旧配置，不是系统设置全局配置。

---

## 测试建议

后续补单元测试时，至少覆盖：

1. GET 返回结构与字段脱敏
2. 主题合法值与非法值
3. SMTP 更新时密码保留逻辑
4. SMTP 连接失败错误路径
5. SMTP 测试邮件未配置时错误
6. 会议纪要双方案独立保存
7. 更新单方案不影响另一方案
8. 密钥为空时保留旧值
9. 房间级旧纪要配置删除统计
10. `fromName` 空/遗留值（`plugNmeet` / `会聚会议`）回退启动配置与默认 `云会议`、自定义值保留
11. `fromName` 超长/控制字符/非法 UTF-8 返回 400、保存后运行时与 `GET` 立即生效

## 相关文件

- 控制器：`upstream/plugnmeet-server/pkg/controllers/product_admin_system_settings.go`
- 模型：`upstream/plugnmeet-server/pkg/models/product_admin_system_settings.go`
- 路由：`upstream/plugnmeet-server/pkg/controllers/product_routes.go`
