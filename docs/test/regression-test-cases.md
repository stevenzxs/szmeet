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

## 六、品牌 logo 功能回归模块 (UI，test bot 功能黑盒)

> **职责边界说明（两个 bot 分工）**：
> - **本模块（`docs/test` 的 `TC-UI-*`）归 test bot：功能黑盒回归**。只验证“部署运行起来后，页面上用户看到的品牌图标显示对不对”，由 test bot 在 UI/浏览器功能回归任务中执行配套脚本 `docs/test/verify-brand-logo-ui.mjs`（或使用浏览器按相同页面位置核对）。**不读源码、不比较 `src` 与 `dist`、不检查 URL 是否带 `?v=` 等实现细节**。纯 REST 自动回归器默认跳过本模块（`config.yaml` 中 `ui.enabled: false`）。
> - **源代码侧回归（是不是有源文件改漏了）归 frontend bot**：不在本目录 `TC-*` 用例里维护。通用方法论与可跨项目复用的零依赖审计工具包见 `docs/test/frontend-source-regression/README.md`（TRACE 五步法 + `brand-source-audit.mjs` 配置驱动审计器）。本项目已在客户端源码仓落地对应的 vitest 单测（`upstream/plugnmeet-client`），由 frontend bot 在对应代码分支上跑 `pnpm test` 触发。本项目对应测试文件：
>   - `src/helpers/__tests__/brandSourceAudit.test.ts`（源 PNG/favicon ICO 文件校验、全仓 logo 引用白名单审计与防漏改变异测试、功能图标边界）；
>   - `src/helpers/__tests__/logoUrls.test.ts`（品牌图 URL 构造与防缓存参数规则）；
>   - `src/portal/__tests__/brandLogo.test.ts`（门户 `<Brand>`、`PortalRail` 渲染品牌图而非文字方块）；
>   - `src/components/header/__tests__/headerLogo.test.ts`（`<HeaderLogo>` 经 `useLogo` 的浅/深色渲染契约）。
>
> **执行方式**：在仓库根目录执行 `node docs/test/verify-brand-logo-ui.mjs`（一次跑全部 4 项）或按各用例 `- 命令:` 单独执行（退出码 `0` = 通过，`1` = 失败）。前置条件：本地 Docker 开发栈运行中且前端已部署；Playwright 复用 `tools/e2e` 依赖。可用环境变量 `PNM_WEB_URL`（默认 `http://localhost`）、`PNM_API_URL`（默认 `http://localhost:18080`）覆盖地址。
>
> **品牌图标页面位置核对清单（纯界面位置）**：
> 1. 会议室顶栏房间标题左侧（例如「admin 的快速会议」左侧）；
> 2. 门户登录页（`#/login`）左上角品牌图标；
> 3. 门户注册页（`#/register`）左上角品牌图标；
> 4. 管理后台（`#/manager`）左上角品牌图标；
> 5. 门户首页（`#/home`）左侧导航栏最顶端图标；
> 6. 浏览器标签页图标（favicon）。
>
> **非品牌功能图标（不属于品牌 logo 判定范围，勿误报）**：门户首页 4 个快捷操作按钮的功能图标（加入/预定/快速会议/会议号，其中「快速会议」的闪电图标是功能图标）、首页左侧菜单「会议/历史/纪要」的功能图标。这些不要求换成品牌 logo。

---

### TC-UI-001: 门户各入口品牌图标显示核对

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 Docker 运行中且前端已部署；脚本在浏览器内 Mock 鉴权接口以免密打开页面，不修改真实账号数据 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-brand-logo-ui.mjs --case TC-UI-001
- 核对页面位置: `#/login` 左上角、`#/register` 左上角、`#/home` 左侧导航栏顶部图标、`#/manager` 侧边栏左上角

**预期**:
- 退出码: 0
- 输出包含: "TC-UI-001 通过 ✅"
- 上述 4 个页面位置均显示图片形式的 logo（非纯文字图标），其实际渲染像素与线上最新下发的浅色基准品牌图完全一致（当前基准图为 256×256 蓝底白 Z 品牌图，非旧的横向 PlugNmeet 图）

**状态**: ⬜ 未测

---

### TC-UI-002: 会议室标题左侧品牌 logo 显示核对（浅色与深色）

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 可用 `deploy/dev/.env` 的 API 凭证创建临时测试房间；脚本结束自动关闭测试房间 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-brand-logo-ui.mjs --case TC-UI-002
- 核对页面位置: 标题为「admin 的快速会议」的会议室顶栏，标题文字左侧的 logo 图标

**预期**:
- 退出码: 0
- 输出包含: "TC-UI-002 通过 ✅"
- 浅色主题下，标题左侧 logo 实际渲染像素与线上浅色基准品牌图一致，且位于标题文字左侧、与标题垂直居中对齐（中心偏差 < 3px）
- 切换深色主题后，logo 实际渲染像素与线上深色基准品牌图一致

**状态**: ⬜ 未测

---

### TC-UI-003: 浏览器存在旧品牌图缓存时仍显示新图标

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |
| 前置条件 | Playwright 可用；模拟老用户浏览器已强缓存旧品牌图的场景 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-brand-logo-ui.mjs --case TC-UI-003
- 核对页面位置: 已注入旧图强缓存的浏览器里，`#/login` 左上角、`#/home` 左侧导航栏顶部、会议室标题左侧

**预期**:
- 退出码: 0
- 输出包含: "TC-UI-003 通过 ✅"
- 预置条件成立（浏览器对品牌图裸 URL 已缓存强缓存图片）
- 在**不清除浏览器缓存**的情况下访问上述页面，用户最终看到的图标像素仍与线上基准品牌图一致（不指定前端使用何种防缓存实现手段，只看最终显示结果）

**状态**: ⬜ 未测

---

### TC-UI-004: 浏览器标签页 favicon 线上内容与页面声明核对

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |
| 前置条件 | 本地 Docker 运行中且前端已部署 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-brand-logo-ui.mjs --case TC-UI-004
- 核对项: 线上 `http://localhost/assets/imgs/favicon.ico` 与页面 `<link rel="icon">` 声明的图标 URL

**预期**:
- 退出码: 0
- 输出包含: "TC-UI-004 通过 ✅"
- 线上 `favicon.ico` HTTP 200，为合法多尺寸 ICO（含 256×256 PNG 帧）且非旧 plugNmeet favicon
- 页面 `<link rel="icon">` 指向的 URL 可正常访问（HTTP 200）且内容与线上品牌 favicon 一致

**状态**: ⬜ 未测

---

<!-- 扩展用例时复制上述格式，模块代码: AUTH/SETTINGS/NOTES/MEETING/ADMIN/API/UI -->

