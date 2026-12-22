# plugNmeet 回归测试用例

**文档版本**: v2.0（标准格式，供全自动执行器解析）  
**维护人**: 测试 bot  
**格式说明**: 用例必须遵循标准格式（见 skill templates/test-cases.md），变量 `${XXX}` 由执行器自动替换

---

## 一、用户认证模块 (AUTH)

### TC-AUTH-001: 管理员登录

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |

**请求**:
- 方法: POST
- 端点: /api/v1/auth/login
- 请求头: Content-Type: application/json
- 请求体:
```json
{"username":"${ADMIN_USER}","password":"${ADMIN_PASSWORD}"}
```

**预期**:
- HTTP状态码: 200
- 响应包含: "token"
- 响应包含: "admin"

**状态**: ⬜ 未测

---

### TC-AUTH-002: 错误密码登录

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |

**请求**:
- 方法: POST
- 端点: /api/v1/auth/login
- 请求头: Content-Type: application/json
- 请求体:
```json
{"username":"${ADMIN_USER}","password":"wrong_password_123"}
```

**预期**:
- HTTP状态码: 401
- 响应不包含: "token"

**状态**: ⬜ 未测

---

### TC-AUTH-003: 不存在的用户登录

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |

**请求**:
- 方法: POST
- 端点: /api/v1/auth/login
- 请求头: Content-Type: application/json
- 请求体:
```json
{"username":"nonexistent_user_xyz","password":"anypass123"}
```

**预期**:
- HTTP状态码: 401
- 响应不包含: "token"

**状态**: ⬜ 未测

---

### TC-AUTH-004: 无效 Token 访问受保护资源

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |

**请求**:
- 方法: GET
- 端点: /api/v1/auth/me
- 请求头: Authorization: Bearer invalid-token-12345

**预期**:
- HTTP状态码: 401

**状态**: ⬜ 未测

---

## 二、系统设置模块 (SETTINGS)

### TC-SETTINGS-001: 获取系统设置

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |

**请求**:
- 方法: GET
- 端点: /api/v1/admin/system-settings
- 请求头: Authorization: Bearer ${ADMIN_TOKEN}

**预期**:
- HTTP状态码: 200
- 响应包含: "theme"
- 响应包含: "smtp"
- 响应包含: "meetingNotes"

**状态**: ⬜ 未测

---

### TC-SETTINGS-002: 更新主题为深色

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |

**请求**:
- 方法: PUT
- 端点: /api/v1/admin/system-settings/theme
- 请求头: Authorization: Bearer ${ADMIN_TOKEN}
- 请求体:
```json
{"theme":"dark"}
```

**预期**:
- HTTP状态码: 200
- 响应包含: "dark"

**状态**: ⬜ 未测

---

### TC-SETTINGS-003: 更新主题为浅色

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |

**请求**:
- 方法: PUT
- 端点: /api/v1/admin/system-settings/theme
- 请求头: Authorization: Bearer ${ADMIN_TOKEN}
- 请求体:
```json
{"theme":"light"}
```

**预期**:
- HTTP状态码: 200
- 响应包含: "light"

**状态**: ⬜ 未测

---

### TC-SETTINGS-004: 更新 SMTP 配置

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |

**请求**:
- 方法: PUT
- 端点: /api/v1/admin/system-settings/smtp
- 请求头: Authorization: Bearer ${ADMIN_TOKEN}
- 请求体:
```json
{"server":"smtp.126.com","port":465,"encryption":"SSL/TLS","username":"stevenzxsa@126.com","password":"","fromAddress":"stevenzxsa@126.com","fromName":"plugNmeet"}
```

**预期**:
- HTTP状态码: 200
- 响应包含: "success"

**状态**: ⬜ 未测

---

### TC-SETTINGS-005: SMTP 连接失败处理

| 字段 | 内容 |
|------|------|
| 优先级 | P2 |

**请求**:
- 方法: PUT
- 端点: /api/v1/admin/system-settings/smtp
- 请求头: Authorization: Bearer ${ADMIN_TOKEN}
- 请求体:
```json
{"server":"smtp.nonexistent.local","port":587,"encryption":"STARTTLS","username":"t@t.local","password":"t","fromAddress":"t@t.local","fromName":"T"}
```

**预期**:
- HTTP状态码: 500
- 响应包含: "SMTP_CONNECTION_FAILED"

**状态**: ⬜ 未测

---

### TC-SETTINGS-006: 清除房间级笔记设置

| 字段 | 内容 |
|------|------|
| 优先级 | P2 |

**请求**:
- 方法: DELETE
- 端点: /api/v1/admin/system-settings/migration/room-notes
- 请求头: Authorization: Bearer ${ADMIN_TOKEN}

**预期**:
- HTTP状态码: 200
- 响应包含: "success"

**状态**: ⬜ 未测

---

## 三、百炼会议纪要模块 (NOTES)

### TC-NOTES-001: 获取百炼配置且密钥不泄露

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |

**请求**:
- 方法: GET
- 端点: /api/v1/admin/system-settings
- 请求头: Authorization: Bearer ${ADMIN_TOKEN}

**预期**:
- HTTP状态码: 200
- 响应包含: "bailian"
- 响应包含: "asrApiKeyConfigured"
- 响应不包含: "asrApiKey":"

**状态**: ⬜ 未测

---

### TC-NOTES-002: 启用百炼全局开关

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |

**请求**:
- 方法: PUT
- 端点: /api/v1/admin/system-settings/meeting-notes
- 请求头: Authorization: Bearer ${ADMIN_TOKEN}
- 请求体:
```json
{"enabled":true,"provider":"bailian","prompt":"acceptance test","configs":{"bailian":{"asrApiKey":"","asrAppKey":"qwen-audio-3.0-asr-flash-streaming","llmApiKey":"","llmModelId":"qwen3.7-flash","summaryEndpoint":"https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions","workspaceId":"ws-t73p4k5hmgxo0fdb"}}}
```

**预期**:
- HTTP状态码: 200
- 响应包含: "enabled":true

**状态**: ⬜ 未测

---

### TC-NOTES-003: 关闭百炼全局开关

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |

**请求**:
- 方法: PUT
- 端点: /api/v1/admin/system-settings/meeting-notes
- 请求头: Authorization: Bearer ${ADMIN_TOKEN}
- 请求体:
```json
{"enabled":false,"provider":"bailian","prompt":"","configs":{"bailian":{"asrApiKey":"","asrAppKey":"qwen-audio-3.0-asr-flash-streaming","llmApiKey":"","llmModelId":"qwen3.7-flash","summaryEndpoint":"https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions","workspaceId":"ws-t73p4k5hmgxo0fdb"}}}
```

**预期**:
- HTTP状态码: 200
- 响应包含: "enabled":false

**状态**: ⬜ 未测

---

### TC-NOTES-004: 空密钥不覆盖已配置密钥

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |

**请求**:
- 方法: GET
- 端点: /api/v1/admin/system-settings
- 请求头: Authorization: Bearer ${ADMIN_TOKEN}

**预期**:
- HTTP状态码: 200
- 响应包含: "asrApiKeyConfigured"

**状态**: ⬜ 未测

---

## 四、会议管理模块 (MEETING)

### TC-MEETING-001: 快速创建会议

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |

**请求**:
- 方法: POST
- 端点: /api/v1/meetings/quick
- 请求头: Authorization: Bearer ${ADMIN_TOKEN}
- 请求体:
```json
{}
```

**预期**:
- HTTP状态码: 200
- 响应包含: "room_id"

**状态**: ⬜ 未测

---

### TC-MEETING-002: 获取预定会议列表

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |

**请求**:
- 方法: GET
- 端点: /api/v1/meetings/scheduled
- 请求头: Authorization: Bearer ${ADMIN_TOKEN}

**预期**:
- HTTP状态码: 200

**状态**: ⬜ 未测

---

### TC-MEETING-003: 获取会议历史

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |

**请求**:
- 方法: GET
- 端点: /api/v1/meetings/history
- 请求头: Authorization: Bearer ${ADMIN_TOKEN}

**预期**:
- HTTP状态码: 200

**状态**: ⬜ 未测

---

## 五、管理员模块 (ADMIN)

### TC-ADMIN-001: 获取用户列表

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |

**请求**:
- 方法: GET
- 端点: /api/v1/admin/users
- 请求头: Authorization: Bearer ${ADMIN_TOKEN}

**预期**:
- HTTP状态码: 200
- 响应包含: "users"

**状态**: ⬜ 未测

---

### TC-ADMIN-002: 未授权访问管理接口

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |

**请求**:
- 方法: GET
- 端点: /api/v1/admin/system-settings
- 请求头: Authorization: Bearer invalid-token-xyz

**预期**:
- HTTP状态码: 401

**状态**: ⬜ 未测

---

<!-- 扩展用例时复制上述格式，模块代码: AUTH/SETTINGS/NOTES/MEETING/ADMIN/API/UI -->

