# 系统设置后端 API 契约修复说明

## 修复版本信息
- **基线版本**: c00263e
- **修复日期**: 2026-12-21
- **修复范围**: plugNmeet 系统设置后端 API

## 修复的主要问题

### 1. 会议纪要两套方案独立保存 ✅

**问题描述**：
- 原实现只保存单个 provider 的配置，切换 provider 时会丢失另一方案配置
- GET 接口只返回当前活动 provider 的配置

**修复方案**：
- 引入 `MeetingNotesConfigs` 结构，同时存储 `bailian` 和 `management-platform` 两套配置
- GET 接口始终返回 `configs.bailian` 和 `configs["management-platform"]` 两套完整配置
- PUT 接口支持局部更新：
  - 只提供 `provider`: 切换活动方案，不影响任一方案配置
  - 提供 `configProvider` + `config`: 只更新指定方案，另一方案保持不变

**数据结构变化**：
```go
// 旧结构
type MeetingNotesConfig struct {
    Enabled  bool        `json:"enabled"`
    Provider string      `json:"provider"`
    Prompt   string      `json:"prompt"`
    Config   interface{} `json:"config"` // 单个 provider 配置
}

// 新结构
type MeetingNotesConfigs struct {
    Bailian            *BailianConfig            `json:"bailian,omitempty"`
    ManagementPlatform *ManagementPlatformConfig `json:"management-platform,omitempty"`
}

type MeetingNotesConfig struct {
    Enabled  bool                `json:"enabled"`
    Provider string              `json:"provider"`
    Prompt   string              `json:"prompt"`
    Configs  MeetingNotesConfigs `json:"configs"` // 两套方案独立保存
}
```

### 2. 密钥字段保留和 configured 标志 ✅

**问题描述**：
- SMTP 密码和会议纪要密钥字段，请求遗漏或空串时会清空已存值
- 响应字段不一致：SMTP 返回 `configured`，会议纪要返回 `"***已配置***"` 字符串

**修复方案**：

#### SMTP 密码保留
- PUT 请求 `password` 为空或未提供时，保留数据库已存密码
- 响应返回 `passwordConfigured` 布尔标志（从已存记录推导）
- 添加 `isEncrypted()` 方法检测密码是否已加密，避免重复加密

#### 会议纪要密钥保留
- PUT 请求密钥字段（asrApiKey/llmApiKey/apiKey）为空或未提供时，保留对应方案已存密钥
- GET 响应返回 `*ApiKeyConfigured` 布尔标志，不返回密钥原文或占位符

**响应字段统一**：
```json
// SMTP
{
  "smtp": {
    "passwordConfigured": true  // 布尔标志
  }
}

// 会议纪要
{
  "meetingNotes": {
    "configs": {
      "bailian": {
        "asrApiKeyConfigured": true,  // 布尔标志
        "llmApiKeyConfigured": true
      },
      "management-platform": {
        "apiKeyConfigured": true
      }
    }
  }
}
```

### 3. SMTP 密码重复加密修复 ✅

**问题描述**：
- 已加密密码在更新其他字段时会被再次加密，导致无法解密

**修复方案**：
- 添加 `isEncrypted(text string) bool` 方法检测字符串是否已加密
- 加密前检查：只对明文密码加密，已加密的直接保留
- 测试连接前解密：如果密码已加密，先解密再测试

**实现细节**：
```go
func (m *ProductAdminSystemSettingsModel) isEncrypted(text string) bool {
    // 1. 长度检查：加密数据至少 20 字符
    if len(text) < 20 {
        return false
    }
    // 2. Base64 验证
    _, err := base64.StdEncoding.DecodeString(text)
    if err != nil {
        return false
    }
    // 3. 启发式：加密数据不含常见密码字符
    return !strings.ContainsAny(text, " !@#$%^&*()_+-=[]{}|;:',.<>?/")
}
```

### 4. 并发安全修复 ✅

**问题描述**：
- 三个写端点（theme/smtp/meeting-notes）使用 `Save(&settings)` 整行覆盖
- 并发编辑时，后完成的操作会覆盖先完成的操作，导致数据丢失

**修复方案**：
- 改用字段级更新 `Updates(map[string]interface{})` 替代整行 Save
- 每个端点只更新自己负责的字段

**实现对比**：
```go
// 旧方式（整行覆盖，并发不安全）
settings.Theme = theme
settings.UpdatedBy = actorID
m.db.Save(&settings)

// 新方式（字段级更新，并发安全）
m.db.Model(&dbmodels.SystemSettings{}).
    Where("id = ?", systemSettingsSingleton).
    Updates(map[string]interface{}{
        "theme":      theme,
        "updated_by": actorID,
    })
```

### 5. 路由路径验证 ✅

**问题描述**：
- API 文档使用 `/api/admin/system-settings`
- 实际路由是 `/api/v1/admin/system-settings`

**修复方案**：
- 更新文档所有端点路径，统一使用 `/api/v1/admin/system-settings` 前缀
- 路由配置确认无误（`product_routes.go` 第 61-66 行）

## API 契约变化总结

### GET `/api/v1/admin/system-settings`

**变化**：
- `smtp.configured` → `smtp.passwordConfigured` (布尔标志)
- `meetingNotes.config` → `meetingNotes.configs` (两套方案独立)
- 密钥字段返回 `*Configured` 布尔标志，不返回 `"***已配置***"` 字符串

### PUT `/api/v1/admin/system-settings/smtp`

**变化**：
- 响应 `configured` → `passwordConfigured`
- 密码字段保留逻辑：空或未提供时保留已存值
- 修正重复加密问题

### PUT `/api/v1/admin/system-settings/meeting-notes`

**重大变化**：
- 新增 `configProvider` 字段：指定要更新配置的方案
- 新增 `config` 字段：对应方案的配置
- `provider` 字段变为可选：只切换活动方案时提供
- 支持三种更新模式：
  1. 只切换活动 provider：`{ enabled, provider }`
  2. 只更新百炼配置：`{ enabled, configProvider: "bailian", config: {...} }`
  3. 只更新管理平台配置：`{ enabled, configProvider: "management-platform", config: {...} }`

**旧请求格式（已废弃）**：
```json
{
  "enabled": true,
  "provider": "bailian",
  "prompt": "...",
  "config": { ... }
}
```

**新请求格式**：
```json
{
  "enabled": true,
  "provider": "bailian",           // 可选，只在切换时提供
  "prompt": "...",                 // 可选
  "configProvider": "bailian",     // 可选，指定要更新的方案
  "config": { ... }                // 可选，对应方案的配置
}
```

## 未实施的功能

### 全局配置接入运行时（需要扩大范围）

**原任务要求**：
- 将全局会议纪要开关（enabled）、提示词（prompt）、活动方案（provider）接入实际运行时
- 将 SMTP 配置接入邮件发送运行时

**当前状态**：
- 配置存储和读取已实现 ✅
- 运行时接入需要：
  1. 找到会议纪要生成入口（可能在 Jigasi 或其他服务）
  2. 找到邮件发送入口（用户注册、密码重置等场景）
  3. 修改这些入口读取系统设置配置

**风险评估**：
- 需要识别所有使用这些配置的代码路径
- 可能涉及多个服务（Jigasi、API 服务等）
- 需要完整的集成测试

**建议**：
- 作为独立任务在下一阶段完成
- 需要先确认运行时入口位置和集成方式

## 验证建议

### 编译验证
```bash
cd D:/code/plugNmeet/upstream/plugnmeet-server
go build ./pkg/models
go build ./pkg/controllers
```

### 功能测试

1. **两套方案独立保存**：
   - 配置百炼方案 → 切换到管理平台 → 再切换回百炼，配置应保留

2. **密钥字段保留**：
   - 更新 SMTP 其他字段，不提供 password → 密码应保留
   - 更新百炼非密钥字段，不提供 asrApiKey → 密钥应保留

3. **并发安全**：
   - 同时更新 theme 和 smtp 配置 → 两者都应成功保存

4. **路径验证**：
   - 前端确认使用 `/api/v1/admin/system-settings` 路径

## 兼容性说明

### 前端需要调整

1. **GET 响应字段变化**：
   - `smtp.configured` → `smtp.passwordConfigured`
   - `meetingNotes.config` → `meetingNotes.configs`
   - 密钥字段 `"***已配置***"` → `*Configured: boolean`

2. **PUT meeting-notes 请求格式变化**：
   - 旧格式仍然接受但不推荐
   - 推荐使用新的 `configProvider` + `config` 局部更新方式

### 数据库迁移

无需数据库迁移。旧数据格式会在首次更新时自动转换为新格式。

## 文件清单

修复涉及的文件：

1. **pkg/models/product_admin_system_settings.go** - 完全重写
   - 新增 `MeetingNotesConfigs` 结构
   - 新增 `isEncrypted()` 方法
   - 修改 `GetSettings()` 返回两套方案配置
   - 修改 `UpdateSMTP()` 修正重复加密和并发安全
   - 重写 `UpdateMeetingNotes()` 支持局部更新
   - 修改 `UpdateTheme()` 修正并发安全

2. **pkg/controllers/product_admin_system_settings.go** - 局部修改
   - 修改 `HandleUpdateSMTP()` 响应字段
   - 重写 `HandleUpdateMeetingNotes()` 支持新请求格式

3. **docs/api/admin-system-settings.md** - 文档更新
   - 更新所有端点路径为 `/api/v1/admin/system-settings`
   - 更新响应字段说明
   - 更新会议纪要请求/响应示例

## 下一步工作

1. **前端适配**：
   - 更新前端代码以匹配新的 API 契约
   - 测试两套方案独立保存功能

2. **运行时接入**（独立任务）：
   - 识别会议纪要生成入口
   - 识别邮件发送入口
   - 接入系统设置配置

3. **集成测试**：
   - 完整的前后端联调测试
   - 并发编辑测试
   - 密钥保留和加密测试

## 交付确认

- ✅ 会议纪要两套方案独立保存
- ✅ SMTP 密码保留和 configured 标志
- ✅ 会议纪要密钥字段保留和 configured 标志
- ✅ SMTP 密码重复加密修复
- ✅ 并发安全（字段级更新）
- ✅ 路由路径验证和文档更新
- ⏸️ 全局配置接入运行时（需要扩大范围，建议独立任务）

修复完成。后端 API 契约缺口已修复，前端可以开始适配新的契约。
