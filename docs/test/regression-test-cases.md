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

### TC-AUTH-005: 发送邮箱验证码（普通用户注册）

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |

**前置条件**:
- 运行中的 API 启动配置 `product_auth.email.provider: smtp`、`return_dev_code: false`，且同一段的 SMTP 地址、端口、发件人及必要凭据有效。
- 已明确授权本次使用一个可查收的专用测试收件箱。后台「系统设置 → SMTP」保存的配置和测试邮件是独立链路，不能替代注册发信验收。

**请求**:
- 方法: POST
- 端点: /api/v1/auth/email-code
- 请求头: Content-Type: application/json
- 请求体:
```json
{"email":"<已授权测试邮箱>"}
```

**预期**:
- **SMTP 接受**：运行配置确认是 SMTP；注册接口返回 HTTP 200、`status: true`，且完全不含 `dev_code`。成功响应来自同步 SMTP 调用；记录为接受通过。
- **实际送达**：在发起请求后 1 分钟内，独立检查已授权收件箱，确认本次注册验证码邮件到达、主题为验证码、正文含 6 位验证码。只有同时满足 SMTP 接受、响应无 `dev_code`、实际收件才判用例通过。
- 未检查收件箱或无授权时记「未验证」；已检查且超时未见本次邮件时，送达记「失败」。记录 UTC 请求/收件时间和脱敏证据，禁止记录验证码、邮箱原值、凭据、令牌或明文邮件。

**验证方式**:
- 方法: SCRIPT + 独立收件箱核验。运行 `node docs/test/verify-email-code.mjs --case TC-AUTH-005`；由授权方通过环境变量 `TEST_EMAIL` 提供地址、`TEST_EMAIL_AUTHORIZED=1` 显式确认。脚本只判 SMTP 接受，收件核验填入报告。

**状态**: ⬜ 未测

**备注**:
- 不自动生成地址，不发送给猜测的地址；复测使用同一授权地址应遵守验证码冷却时间。

---

### TC-AUTH-006: 显式 log provider 的开发模式行为

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |

**前置条件**:
- 确认本机 API 的启动配置为 `product_auth.email.provider: log`，并读取实际 `return_dev_code`；SMTP 出错不应判定为自动切换到 `log`。

**请求**:
- 方法: POST
- 端点: /api/v1/auth/email-code
- 请求头: Content-Type: application/json
- 请求体:
```json
{"email":"qa-email-code-<UUID>@example.invalid"}
```

**预期**:
- HTTP状态码: 200
- 响应包含 `status: true`。
- 容器日志须有本次唯一测试请求对应的开发验证码条目。脚本只输出是否匹配。
- `return_dev_code: true` 时响应含六位开发验证码；`false` 时不得含 `dev_code`。脚本只输出字段存在与否。

**验证方式**:
- 方法: 运行 `node docs/test/verify-email-code.mjs --case TC-AUTH-006`，检查响应和当次新日志。

**状态**: ⬜ 未测

**备注**:
- 通过仅代表日志模式，不计为 SMTP 接受或实际送达。生产环境不应启用日志模式或开发验证码。

---

### TC-AUTH-007: 邮箱验证码发送 429（冷却/限流）与提示（用户反馈自动收录）

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |

**前置条件**:
- 本地 `deploy/dev` 入口 `http://localhost:18080` 可用；测试只用保留域名 `example.invalid`，不向任何真实用户邮箱发信，不记录邮箱原值、验证码、凭据或令牌。
- 本用例沉淀 2026-12-31 用户反馈：注册页 `POST /api/v1/auth/email-code` 返回 429。实测存在两条 429 来源：同一邮箱 60 秒冷却（`please wait before requesting another code`）与按 IP 的 20 次/分钟限流（`too many requests, please try again later`）。

**请求**:
- 方法: POST
- 端点: /api/v1/auth/email-code
- 请求头: Content-Type: application/json（限流共享桶验证时附加不同 `X-Forwarded-For`）
- 请求体:
```json
{"email":"qa-<label>-<随机>@example.invalid"}
```

**预期**:
- **TC-AUTH-007A**：正常一次发送应返回 HTTP 200、`status: true`；若发送失败（非 200），同一邮箱立即重试不得返回 429 冷却（失败请求不得占用 60 秒冷却）。
- **TC-AUTH-007B**：冷却/限流返回的 429 `msg` 必须为中文可理解文案（前端直接展示该文案，不得暴露英文内部提示）。
- **TC-AUTH-007C**：20 次/分钟限流必须作用于真实客户端（可信代理真实 IP）或邮箱维度；反代（Caddy）后不得让所有客户端共享同一个 IP 桶，不同 `X-Forwarded-For` 且不同邮箱的请求不应在第 21 次前互相触发 `too many requests` 429。
- **TC-AUTH-007D（真实 Chromium 注册页）**：本地 Docker 普通用户注册页首次点击「发送验证码」不得失败或返回 429；失败/限流时页面错误提示必须为中文可理解文案（不得出现 `failed to send verification code` 等英文内部文案），并保留截图与结构化 JSON 证据。
- 任一断言不满足即判失败，并记录实际 HTTP 状态序列与脱敏提示。

**验证方式**:
- 方法: SCRIPT（API）+ 浏览器黑盒。
  - API：运行 `node docs/test/verify-email-code-rate-limit.mjs`（全量）或 `--case TC-AUTH-007A|B|C` 单跑；结构化证据默认写入 `artifacts/test-reports/email-code-rate-limit-latest/email-code-rate-limit-results.json`。
  - 浏览器：运行 `node docs/test/verify-email-code-register-ui.mjs --case TC-AUTH-007D`（真实 Chromium，只访问本地入口，仅使用 `example.invalid` 保留域名，保存截图与 JSON）。

**状态**: ⚠️ 部分通过（2026-12-31 13:47–13:48 本地复现全部失败；14:00 前端修复复验：D2/D3/D4/D5 通过——500 显示中文「验证码发送失败，请稍后重试」且可重试，拦截模拟 429 显示中文「验证码发送过于频繁，请在 60 秒后重试」、按钮「60s 后重发」禁用；D1 仍失败——首次发送 HTTP 500，阻塞在后端 SMTP 与限流/冷却修复）。前端证据：`docs/test/reports/email-code-429-evidence/frontend-fix-recheck/`。

**备注**:
- 相关根因（供修复方核对）：本地 `product_auth.email.provider: smtp` 但 `config.yaml` 未提供 SMTP 主机/端口/凭据，且注册发信 mailer 只读启动配置、不读后台系统设置里已保存的 SMTP（`pnm_system_settings.smtp_config` 已配置 `smtp.126.com:465` SSL/TLS，摘要/凭据字段非空，未输出明文）；`SendCode` 在调用 mailer 前就写入验证码记录导致失败也进入冷却；`emailLimiter` 使用 `c.IP()` 且未配置 `client.proxy_conf`，反代后共享来源 IP 桶；且 limiter 对非法请求（400）与失败请求（500）同样计数。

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

---

## 七、实时转写系统集成测试模块 (RTT，test bot 系统级集成与浏览器黑盒)

> **职责边界与执行方式说明**：
> - 本模块（`TC-RTT-*`）归 test bot 执行**系统级集成与真实浏览器端到端验收**，覆盖「后端接口契约 → 房间级转写配置 → 个人转写会话 → 百炼 ASR 识别 → NATS 实时下发 → 页面实时字幕显示 → 停止清理」完整跨模块链路。
> - 与纯 REST 回归器分工：本模块用例为 `方法: SCRIPT`（protobuf 报文 + LiveKit 音频流 + NATS 实时事件，纯 HTTP JSON 执行器无法表达），`config.yaml` 中 `modules.rtt.enabled: false` 表示纯 REST 自动回归器跳过；由 test bot 统一运行配套脚本 `docs/test/verify-realtime-transcription.mjs`。
> - 执行命令（在仓库根目录）：
>   - 全量顺序执行（一次真实会话内依次评估 8 个检查点）：`node docs/test/verify-realtime-transcription.mjs`
>   - 单条独立执行（自动完成该用例所需前置 UI 流程）：`node docs/test/verify-realtime-transcription.mjs --case TC-RTT-00X`
> - 前置条件：本地 Docker `deploy/dev` 运行且 `http://localhost:18080/healthCheck` 返回 200；系统设置已启用百炼并提供有效 ASR 凭据；`tools/e2e` Playwright 与 Chromium 可用；`artifacts/test-reports/synthetic-chinese.wav` 合成中文语音样本存在。
> - 安全约束：通过官方本地测试入口（`scripts/smoke-portal.mjs` 的 `registerViaUi`）注册临时本地账号入会；全程 UI 点击触发 configure / userSession / end，不用 fetch 代调个人会话启动；合成语音每次 `getUserMedia` 返回 `clone()` 并用 WebRTC `getStats()` 校验 RTP 发包速率；结束自动 `endRoom` 清理；报告与 JSON 证据不记录密码、密钥、Token。

---

### TC-RTT-001: 转录接口鉴权保护与百炼支持语言接口契约

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 `deploy/dev` 运行健康；脚本通过官方本地测试入口创建临时用户并入快速会议获取真实 join token |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-realtime-transcription.mjs --case TC-RTT-001
- 核对项: 无 token POST `/api/insights/transcription/{configure,end,userSession,userStatus}`；带 join token POST `/api/insights/supportedLangs`（protobuf TRANSCRIPTION）

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-RTT-001"
- 4 个转录接口无 token 均返回 HTTP 401；带有效 join token 调 `supportedLangs` 返回 HTTP 200、protobuf `status=true` 且语言列表非空并包含 `zh`

**状态**: ✅ 通过（2026-12-24 最终回归实测）

---

### TC-RTT-002: 纯 UI 房间级「启用服务」后说话页面直接出现字幕

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | TC-RTT-001 前置通过；合成中文语音注入麦克风且 RTP 发包速率 > 15 包/秒；全程仅 UI 操作，不用 API 代调 userSession |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-realtime-transcription.mjs --case TC-RTT-002
- 核对页面位置: 会议室「更多选择 → 转录和翻译 → 语音转录」开启「启用转录」、选口语中文、选当前用户、点「启用服务」后，底部实时字幕区域 `.sub-title`

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-RTT-002"
- `configure` 返回 200 成功；点击启用后 25 秒内用户持续说话时，页面实时字幕 `.sub-title` 可见且文本非空（若仅拉起 agent 而未启动个人会话导致无字幕，本用例判失败并输出 `userSession` 调用次数、`userStatus.isActive` 与弹层 DOM 诊断）

**状态**: ✅ 通过（2026-12-24 最终回归实测）（注：2026-12-26 MI 精简需求注记——主人明确要求删除纪要面板「实时转写中/转写未开启」徽标，原面板徽标文案断言已同步改为校验转写运行组件 `.speechService` 挂载/卸载与字幕状态）（2026-12-26 复核：MI 精简后重跑全绿，面板徽标断言已按 MI 新需求改为校验转写运行组件挂载/卸载）

---

> **2026-12-26 验收路径说明（room-wide 模式）**：会议纪要面板链路开启的房间级转写是 room-wide 自动会话，服务端有意忽略 legacy configure（insights_handler.go: state.RoomWide → return nil），个人弹窗的「启用转录」入口按设计隐藏（canShowSpeechSetting 依赖 allowedSpeechUsers，room-wide 下为空）。本用例核心意图（ASR 文本经 NATS 到达浏览器）在 room-wide 模式下改用浏览器内 NATS ws 探针证据验收；个人会话 UI 启动路径仅在非 room-wide（弹窗启用服务）路径下可达。

### TC-RTT-003: 个人转写会话启动（UI 自动或手动）后 ASR 文本经 NATS 到达浏览器

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 房间级转写已通过 UI 开启；当前用户在「要转录的用户」名单内；麦克风开启 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-realtime-transcription.mjs --case TC-RTT-003
- 核对项: 优先检查 UI 点击「启用服务」后产品是否已为有发言权限的当前用户自动发起 `userSession` START（若未自动启动则由纯 UI 打开个人弹窗手动点击「开始」兜底），并核对「字幕语言」下拉显示非空可读语言、NATS WebSocket 转写帧与实时字幕文本

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-RTT-003"
- 个人会话启动成功（`userSession` START 成功且 `userStatus.isActive=true`）；麦克风 RTP 正常发送；50 秒内浏览器收到非空转写结果文本（NATS 帧或 `.sub-title` 字幕非空）；个人弹窗「字幕语言」下拉显示非空可读语言（如中文）
- room-wide 模式补充（2026-12-26 第三轮）：纪要链路房间级会话运行中个人启动入口按设计隐藏；VAD 调整为 `silence_duration_ms=900` 后连续语音的 final 可能晚于弹窗操作时刻到达，本用例核心意图（ASR 文本经 NATS 到达浏览器）以 NATS ws 探针捕获的非空事件（partial 或 final）验收；final 级标点/空格格式由 TC-MI-011 专项覆盖

**状态**: ✅ 通过（2026-12-24 最终回归实测；2026-12-26 第三轮 PR #51/#52 部署后全量 RTT 8/8 复测通过：room-wide 模式 ws 探针捕获非空事件 42 条（partial 42/final 0）且实时字幕文本非空；绿色证据 `docs/test/reports/rt-evidence-round3-final/rtt-result.json`）

---

### TC-RTT-004: 默认页面状态下实时字幕覆盖层 .sub-title 正常显示文字

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 个人转写会话已通过纯 UI 启动；不手动关闭任何页面自动弹出的面板，保持用户默认看到的界面状态 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-realtime-transcription.mjs --case TC-RTT-004
- 核对页面位置: 默认页面状态下的实时字幕覆盖层 `.sub-title`（并对照 `.SpeechHistory` 字幕历史弹层与 NATS 已到达文本数）

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-RTT-004"
- 用户无需手动关闭任何自动弹出的窗口，`.sub-title` 元素挂载到 DOM、可见且文本非空，且字幕历史弹层默认未弹出、个人设置弹窗已关闭不遮挡画面

**状态**: ✅ 通过（2026-12-24 最终回归实测）

---

### TC-RTT-005: 字幕历史弹层手动打开/关闭时实时字幕覆盖层始终保持挂载并显示

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |
| 前置条件 | 个人转写会话处于活动状态且语音持续输入，底部实时字幕正在显示 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-realtime-transcription.mjs --case TC-RTT-005
- 核对页面位置: 点击左下角「字幕历史」图标按钮打开 `.SpeechHistory` 弹层，检查底部 `.sub-title` 是否仍在 DOM、可见非空且与弹层几何位置不重叠；再点击弹层关闭按钮关闭后再次核对

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-RTT-005"
- 字幕历史弹层打开期间 `.sub-title` 不被卸载（仍挂载、可见、文本非空）且与弹层不重叠；关闭弹层后 `.sub-title` 依然正常显示

**状态**: ✅ 通过（2026-12-24 最终回归实测）

---

### TC-RTT-006: 纯 UI 停止房间实时转写闭环与测试房间清理

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |
| 前置条件 | 房间实时转写处于开启状态 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-realtime-transcription.mjs --case TC-RTT-006
- 核对项: UI「更多选择 → 转录和翻译 → 停止服务/停止」→ `/api/insights/transcription/end`；纪要面板状态与 `.speechService` 组件卸载；外部签名接口 `endRoom` 清理临时房间

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-RTT-006"
- `end` 返回 HTTP 200 且 `status=true`；纪要面板恢复「转写未开启」、字幕组件卸载；测试房间 `endRoom` 成功清理

**状态**: ✅ 通过（2026-12-24 最终回归实测）（注：2026-12-26 MI 精简需求注记——主人明确要求删除纪要面板「实时转写中/转写未开启」徽标，原面板徽标文案断言已同步改为校验转写运行组件 `.speechService` 挂载/卸载与字幕状态）（2026-12-26 复核：MI 精简后重跑全绿，面板徽标断言已按 MI 新需求改为校验转写运行组件挂载/卸载）

---

---

### TC-RTT-007: 默认字幕语言下拉选项可用且与字幕语言过滤匹配（百炼语言元数据契约）

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |
| 前置条件 | 本地 `deploy/dev` 运行健康，百炼已启用；测试流程已进入管理端「语音转录」设置弹窗并打开「启用转录」开关 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-realtime-transcription.mjs --case TC-RTT-007
- 核对项: 管理弹窗「默认字幕语言」（`#default-subtitle-lang`）展开后的真实语言选项；带房间 token 调 `supportedLangs(TRANSLATION)`；`configure` 报文中的 `defaultSubtitleLang`

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-RTT-007"
- 「默认字幕语言」下拉包含至少 1 个真实语言选项（非「选择一种语言」占位项）且 `configure` 的 `defaultSubtitleLang` 非空；同时后端 `supportedLangs(TRANSLATION)` 符合已确认的稳定契约：HTTP 200 且 `status=true`（未配置 `translation` 服务时 `languages` 允许为空数组 `[]` 表示不提供翻译，不得返回 `status=false` 内部配置错误）

**状态**: ✅ 通过（2026-12-24 最终回归实测）

---

> **2026-12-26 验收路径说明（room-wide 模式）**：room-wide 房间级会话运行中个人会话无入口、不被自动拉起（userSession START 调用 0 次、isActive 保持 false）即通过；个人会话停止闭环由 TC-RTT-006 房间级停止覆盖。2026-12-26 第三轮起：VAD 900ms 可能延后 final，NATS ws 探针以非空事件（partial/final）计为已到达；全量 RTT 8/8 复测通过（证据 `docs/test/reports/rt-evidence-round3-final/`）。

### TC-RTT-008: 个人会话运行中弹窗状态一致、可停止个人转写且不被自动拉起

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |
| 前置条件 | 个人转写会话已处于运行状态（`userStatus.isActive=true`） |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-realtime-transcription.mjs --case TC-RTT-008
- 核对页面位置: 通过可见 UI 入口打开个人转写设置弹窗，核对「启用转录」开关/按钮是否反映运行状态并点击「停止」；关闭弹窗后继续说话观察是否被自动重新拉起

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-RTT-008"
- 运行中打开弹窗时 UI 正确显示活动状态（开关 ON 或显示停止按钮）；点击「停止」触发 `userSession` STOP（HTTP 200 `status=true`）且服务端 `isActive` 变 false；显式停止后 6 秒内不被自动重新拉起

**状态**: ✅ 通过（2026-12-24 最终回归实测）

---

---

## 八、门户品牌文案与对话框交互黑盒回归模块 (PB，用户明确反馈问题自动收录)

> **职责与来源说明**：
> - 本模块（`TC-PB-*`）由用户明确反馈的测试问题自动收录而来（对应 UI 设计台账 `UI-20261224-04`），归 test bot 用真实浏览器在本地 `deploy/dev` 执行黑盒验收；纯 REST 自动回归器跳过本模块（`config.yaml` 中 `pb.enabled: false`）。
> - 执行方式（在仓库根目录）：全量 `node docs/test/verify-portal-brand-dialog-ui.mjs`；单条 `node docs/test/verify-portal-brand-dialog-ui.mjs --case TC-PB-00X`；证据默认输出到已 gitignore 的 `artifacts/test-reports/pb-latest/`（截图 + `pb-results.json`，日常复跑不污染 git；可用 `--out-dir` 指定目录）。
> - 前置条件：本地 `deploy/dev` 运行健康且默认 HTTPS 域名入口 `https://lan-meet.whclaw.top` 已生效（含新构建的前端 `dist` 与已刷新 HTML 缓存的 `plugnmeet-api`）；电脑本机已配置 hosts 映射与代理绕过（运行 `npm run dev:hosts`）。可用 `PNM_WEB_URL` 指定本地入口（仅限本地域名/localhost/私网地址，脚本拒绝生产地址）。
> - 边界：脚本通过项目官方本地测试入口（`registerViaUi`）注册临时本地账号，只在本地 dev DB 将该临时账号提权为 admin 以覆盖 `#/manager` 路由；全程只访问门户页面，不创建会议室、不调用百炼 ASR、不保存 SMTP 配置；不输出密码/token。

---

### TC-PB-001: 登录页品牌主标题与副标题显示「云会议」且无旧品牌残留

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 `deploy/dev` 运行且最新前端已构建部署；使用未登录独立浏览器上下文打开 `https://lan-meet.whclaw.top/#/login` |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-portal-brand-dialog-ui.mjs --case TC-PB-001
- 核对页面位置: `#/login` 登录卡片品牌主标题（`Brand`）与登录副标题、页面全部可见文本

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-PB-001"
- 页面可见文本包含「云会议」且**不包含**「会聚会议」，副标题为「登录云会议，开始或加入视频会议」，登录表单布局正常

**状态**: ✅ 通过（2026-12-24 修复后回归实测通过；修复前红色复现见 pb-evidence-red）

---

### TC-PB-002: 门户各路由浏览器标签页标题均为「云会议」

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 `deploy/dev` 运行且已刷新 `plugnmeet-api` 静态 HTML 缓存（重建 `dist` 后需 `npm run dev:up`） |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-portal-brand-dialog-ui.mjs --case TC-PB-002
- 核对页面位置: 浏览器标签标题 `page.title()` / `document.title` 与 `<title>` 元素文本，依次核对 `#/login`（未登录态）、`#/home`、`#/manager`（登录态）

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-PB-002"
- `#/login`、`#/home`、`#/manager` 三个路由下 `document.title` 与 `page.title()` 均严格等于「云会议」，`#/manager` URL 正常可达不跳回 `#/home`（`src/index.html` 会议室标签不在本用例范围）

**状态**: ✅ 通过（2026-12-24 修复后回归实测通过；修复前红色复现见 pb-evidence-red）

---

### TC-PB-003: 首页左侧 Logo 悬浮 Tooltip 显示「云会议」且默认不常驻

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 `deploy/dev` 运行；测试临时账号已登录 `#/home`（窄侧栏纯图标模式遵循 `UI-20261224-03`） |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-portal-brand-dialog-ui.mjs --case TC-PB-003
- 核对页面位置: 首页左侧窄栏顶部 Logo 链接（`aria-label`）及其右侧悬浮 Tooltip（鼠标 hover 与移开两种状态）

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-PB-003"
- Logo 链接存在 `aria-label="云会议首页"`（无旧 `会聚会议首页`）；默认未悬停时无 Tooltip 常驻；鼠标悬浮出现可见 Tooltip 且文本恰为「云会议」；按 Esc 或点击外部后 Tooltip 关闭；窄栏默认可见文本无「会聚会议」，Logo 图标本身保持 `zhsz` 品牌图不变

**状态**: ✅ 通过（2026-12-24 修复后回归实测通过；修复前红色复现见 pb-evidence-red）

---

### TC-PB-004: 管理后台（#/manager）品牌文字为「云会议」且无「会聚会议」残留

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |
| 前置条件 | 本地 `deploy/dev` 运行；测试脚本在本地 dev DB 将临时测试账号提升为 admin（不触碰其他账号） |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-portal-brand-dialog-ui.mjs --case TC-PB-004
- 核对页面位置: `https://lan-meet.whclaw.top/#/manager` 页面全部可见文本、输入框 `value`/`placeholder`、浏览器标题

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-PB-004"
- URL 保持在 `#/manager` 未被重定向回 `#/home`；页面可见文本包含「云会议」且不包含「会聚会议」；可见输入框/文本框的值与 placeholder 均不含「会聚会议」；`title` 为「云会议」

**状态**: ✅ 通过（2026-12-24 修复后回归实测通过；修复前红色复现见 pb-evidence-red）

---

### TC-PB-005: 退出登录确认对话框首帧视口居中无跳变且取消/确认退出功能正常

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 `deploy/dev` 运行；测试临时账号已登录门户；桌面视口 1440×900 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-portal-brand-dialog-ui.mjs --case TC-PB-005
- 核对页面位置: `#/home` 点击底部「退出登录」（及重新登录后 `#/manager` 的退出按钮）弹出的 `[data-slot="dialog-content"]` 对话框，用 MutationObserver 首帧同步采样 + `requestAnimationFrame` 连续采样 ≥850ms 测量弹窗几何中心与视口中心 `(vw/2, vh/2)` 的偏移；随后分别点击「取消」和「确认退出」

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-PB-005"
- `#/home` 首次打开与再次打开、以及 `#/manager` 打开的对话框：采样帧数 ≥ 8 且所有采样帧最大轴向偏移 ≤ 2px、最大中心欧氏偏移 ≤ 2px（首帧即居中、无「从非中间跳到中间」位移）；点击「取消」正常关闭且保持登录；点击「确认退出」正常登出回到登录页（`#login-username` 可见）且登录页标题仍为「云会议」

**状态**: ✅ 通过（2026-12-24 修复后回归实测通过；修复前红色复现见 pb-evidence-red）

---

## 九、管理后台用户、菜单与主题黑盒回归模块 (AM，用户明确反馈问题自动收录)

> **职责与来源说明**：
> - 本模块（`TC-AM-*`）由 2026-12-24 用户明确反馈的 4 组 `#/manager` 后台测试问题自动收录而来（用户删除/改邮箱角色、搜索重置闪烁、菜单名称数量不符与排序停用无效、外观主题与左下主题切换不同步），归 test bot 用真实浏览器在本地 `deploy/dev` 执行黑盒验收；纯 REST 自动回归器跳过本模块（`config.yaml` 中 `am.enabled: false`）。
> - **2026-12-26 第五轮主人反馈自动收录（`TC-AM-010`）**：`#/manager` 系统管理「会议纪要服务方案」要求「修改字段后自动保存，点击方案名称切换」，且「选择会管服务后，会议纪要功能不可用」；test-bot 红色复现：① 修改字段后停留在输入框不失焦/不回车不会自动保存（0 次 PUT）；② 点击方案名称切换或仅保存字段/配置时后端把请求中省略的 `enabled` 当成 `false`，导致会议纪要总开关被关闭（`enabled=false`）；③ 选择 `management-platform` 后运行时返回 `meeting summarization credentials unavailable`/provider 未实现，会议纪要不可用。证据 `docs/test/reports/am-evidence-round5-red/`、`mi-evidence-round5-red/`。
> - 执行方式（在仓库根目录）：全量 `node docs/test/verify-admin-management-ui.mjs`；单条 `node docs/test/verify-admin-management-ui.mjs --case TC-AM-00X`；证据默认输出到已 gitignore 的 `artifacts/test-reports/am-latest/`（截图 + `am-results.json`，日常复跑不污染 git；可用 `--out-dir` 指定目录）。
> - 前置条件：本地 `deploy/dev` 运行健康且默认 HTTPS 域名入口 `https://lan-meet.whclaw.top` 已生效（含新构建的前端 `dist` 与已刷新 HTML 缓存的 `plugnmeet-api`）；电脑本机已配置 hosts 映射与代理绕过（`npm run dev:hosts`）。可用 `PNM_WEB_URL` 指定本地入口（仅限本地域名/localhost/私网地址，脚本拒绝生产/公网地址）。
> - 边界与清理：原生 Chromium 不跳过 TLS 校验；通过官方 `registerViaUi` 注册临时 admin 账号并仅在本地 dev DB 提权；所有测试自建 `am*` 账号在用例结束后由全局 `finally` 按精确用户名白名单从本地 dev DB 清理（绝不触碰任何已有用户）；菜单排序/状态与主题改动均在用例 `finally` 恢复原值；不创建会议室、不调用百炼 ASR、不保存 SMTP 配置；日志/JSON 不含密码与 token。

---

### TC-AM-001: 用户管理后端接口：PATCH 支持修改邮箱/角色、DELETE 删除用户且鉴权与防自毁保护完备

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 脚本在浏览器上下文内用原生 fetch 调用 `/api/v1/admin/users`（不被前端 401 跳转干扰）；临时创建 `amc_` 测试用户并在全局 finally 从 DB 精确按用户名白名单清理 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-admin-management-ui.mjs --case TC-AM-001
- 核对页面位置: `PATCH /api/v1/admin/users/:id` 与 `DELETE /api/v1/admin/users/:id` 及列表回读 `GET /api/v1/admin/users`、登录 `POST /api/v1/auth/login`

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-AM-001"
- `PATCH /api/v1/admin/users/:id` 传 `{"email":"新合法邮箱","role":"admin"}` 返回 200 且 `GET` 回读 `email`/`role` 确实更新（不允许 200 静默忽略）；改回 `role="user"` 生效
- 非法 `role`、非法邮箱格式、重复邮箱均返回 4xx 且不改变原值；旧字段 `new_password` 重置密码向后兼容且新密码可正常登录
- 未带 token 或普通用户 token 调 `DELETE` / 改他人 `PATCH` 返回 401/403 且用户未被删/未被改；删除不存在 id 返回 404
- 删除当前登录 admin 自身返回 4xx 且自身仍存在；admin 把自己 `role` 改为 `user` 返回 4xx 且角色仍为 `admin`
- `DELETE` 正常目标返回 200 后，`GET` 列表不再包含该用户且该用户用密码登录失败（拿不到有效 token）

**状态**: ✅ 通过（2026-12-24 修复后本地 deploy/dev 重建部署后回归实测通过；修复前 8/8 红色复现证据见 am-evidence-red）

---

### TC-AM-002: 用户管理页：删除用户按钮、二次确认（取消/确认）与列表及后端真实移除闭环

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地临时 admin 登录 `#/manager` 用户管理；预先通过管理接口创建专用普通测试用户 `amd_*` |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-admin-management-ui.mjs --case TC-AM-002
- 核对页面位置: `#/manager`（左侧菜单「用户管理」）表格视图与卡片视图用户行/卡片的操作区、删除确认对话框 `[data-slot="dialog-content"]`

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-AM-002"
- 表格行内与用户卡片内均提供「删除用户」入口按钮（可访问名称含「删除」与目标用户名）
- 点击删除弹出确认对话框：文本包含「删除」和目标用户名，提供「取消」与「确认删除」按钮
- 点击「取消」关闭弹窗且用户仍在列表与接口中（不误删）；再次点击删除并点「确认删除」后弹窗关闭
- 确认删除后当前表格中该用户消失、`GET /api/v1/admin/users` 也查不到该用户，后端真实删除而非仅前端隐藏

**状态**: ✅ 通过（2026-12-24 修复后本地 deploy/dev 重建部署后回归实测通过；修复前 8/8 红色复现证据见 am-evidence-red）

---

### TC-AM-003: 用户管理页：编辑用户信息对话框可修改邮箱与角色并保存持久化

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地临时 admin 登录 `#/manager` 用户管理；预先创建角色为普通用户的测试账号 `ame_*` |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-admin-management-ui.mjs --case TC-AM-003
- 核对页面位置: `#/manager` 用户管理表格行/卡片「编辑」入口打开的对话框（不能只有「重置密码」字段）、邮箱输入框与角色下拉控件

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-AM-003"
- 点击「编辑」打开的对话框内同时包含可编辑的「邮箱」输入框（非密码框）与「角色」下拉选择控件（仅有密码输入框的旧「重置密码」弹窗判不通过）
- 将邮箱改为新合法邮箱、角色改为「管理员」并点保存后，弹窗关闭，当前列表该用户邮箱与角色（「管理员」）立即更新
- 刷新页面后调用 `GET /api/v1/admin/users` 回读，该用户 `email` 与 `role="admin"` 均已持久化到后端

**状态**: ✅ 通过（2026-12-24 修复后本地 deploy/dev 重建部署后回归实测通过；修复前 8/8 红色复现证据见 am-evidence-red）

---

### TC-AM-004: 用户管理页：点击搜索/重置加载期间不闪烁不塌缩，使用骨架屏或保留内容加局部 loading 动画

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地临时 admin 进入 `#/manager` 用户管理，列表至少有若干用户数据；Playwright `page.route` 拦截列表 GET 请求并延迟 700ms 放行以观测加载窗口 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-admin-management-ui.mjs --case TC-AM-004
- 核对页面位置: `#/manager` 用户管理表格视图与卡片视图；点击筛选栏「搜索」「重置」按钮时的数据卡片容器高度、`tbody` 行/卡片/骨架屏/loading 指示

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-AM-004"
- 在表格视图与卡片视图下分别点击「搜索」和「重置」，请求未完成延迟窗口内不得出现「整个数据区被替换成单行纯文本『加载中…』/单段 `<p>加载中…</p>`」的闪烁状态
- 加载窗口内必须存在有效加载反馈：骨架屏占位（≥3 个骨架块/骨架行）或保留原内容并带局部 loading 动画/遮罩（`aria-busy` / 旋转 spinner / `role="status"`）
- 整个加载与替换过程数据卡片高度稳定（采样最小高度 ≥ 初始高度 60%，不塌缩到单行文本高度），左侧导航外壳 `[data-admin-shell]` 始终挂载
- 加载完成后搜索真正生效（按关键词过滤结果正确），点击「重置」后筛选输入清空并恢复完整列表
- 注：「会议预定」「会议历史」当前搜索/重置为前端本地过滤、不重新请求接口、本身无加载闪烁；若后续改为接口拉取，亦须遵循本骨架/局部 loading 规范

**状态**: ✅ 通过（2026-12-24 修复后本地 deploy/dev 重建部署后回归实测通过；修复前 8/8 红色复现证据见 am-evidence-red）

---

### TC-AM-005: 菜单管理页：菜单名称与数量和实际左侧导航一致，且以后端数据为准而非本地缓存 mock

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 清空浏览器 `localStorage` 中旧 `pnm.admin-menus.v1` 后全新加载 `#/manager`（避免历史 localStorage mock 干扰）；本地临时 admin 登录 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-admin-management-ui.mjs --case TC-AM-005
- 核对页面位置: `#/manager` 左侧导航 `nav[aria-label="管理后台菜单"]` 按钮列表 vs 「菜单管理」页表格中类型非「按钮」的导航菜单项名称与路由地址

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-AM-005"
- 左侧导航正常渲染（≥5 项，拒绝空集假通过）
- 菜单管理页中「状态为正常且类型非按钮」的导航菜单名称集合、数量与左侧实际可见导航按钮名称集合、数量完全一致（默认全部为「正常」时均为「用户管理、会议预定、权限管理、菜单管理、会议历史、系统管理」6 项；不得出现「会议管理」等幽灵菜单或把「系统管理」错写为「系统设置」）；且这 6 个标准后台菜单名称在菜单管理列表中全部存在（即使个别菜单被停用也不在列表缺失）
- 无重复导航菜单名，默认各项路由地址指向对应后台模块标识（users/scheduled/permissions/menus/history/settings）
- 向 `localStorage` 注入伪造菜单（`pnm.admin-menus.v1`）并刷新后，菜单管理列表和左侧导航均**不显示**伪造菜单（数据源为后端持久化配置，本地缓存不能篡改）

**状态**: ✅ 通过（2026-12-24 修复后本地 deploy/dev 重建部署后回归实测通过；修复前 8/8 红色复现证据见 am-evidence-red）

---

### TC-AM-006: 菜单管理页：修改菜单排序对左侧导航顺序即时且持久生效（跨浏览器上下文一致）

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地临时 admin 登录 `#/manager` 菜单管理；选取一个不在末位的普通导航菜单（优先「会议历史」，避开「菜单管理」自身），记录原 sort 与原左侧顺序 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-admin-management-ui.mjs --case TC-AM-006
- 核对页面位置: `#/manager` 菜单管理表格编辑对话框「排序」输入框保存后，菜单管理列表顺序、左侧导航顺序、刷新后及全新浏览器上下文中的左侧导航顺序

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-AM-006"
- 在编辑对话框修改「排序」并保存后弹窗关闭，菜单管理列表中该项 `排序` 值更新且列表顺序按新排序排列
- **无需手动刷新浏览器**，左侧 `nav[aria-label="管理后台菜单"]` 按钮顺序立即变为与 sort 一致的预期顺序
- 刷新页面后左侧导航保持新顺序；另开一个全新无痕浏览器上下文用同一 admin 账号密码 UI 登录后，左侧导航仍为修改后的顺序（证明由后端持久化而非 localStorage）
- 测试结束（含失败 finally）自动把该菜单排序恢复原值，左侧导航恢复原顺序

**状态**: ✅ 通过（2026-12-24 修复后本地 deploy/dev 重建部署后回归实测通过；修复前 8/8 红色复现证据见 am-evidence-red）

---

### TC-AM-007: 菜单管理页：菜单停用/启用对左侧导航与状态筛选即时且持久生效

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地临时 admin 登录 `#/manager` 菜单管理；选取安全非关键菜单（优先「会议历史」，绝不停用「菜单管理」自身），记录原状态与原 sort |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-admin-management-ui.mjs --case TC-AM-007
- 核对页面位置: `#/manager` 菜单管理编辑对话框「状态」选择（正常/停用）、状态筛选与搜索/重置、左侧导航按钮可见性、刷新与新浏览器上下文表现

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-AM-007"
- 编辑目标菜单状态为「停用」保存后，菜单管理该菜单状态显示「停用」，左侧 `nav[aria-label="管理后台菜单"]` **立即不再显示**该菜单按钮（停用即从导航隐藏，无需手动刷新）
- 菜单管理筛选「状态=停用」并点「搜索」时结果全部为「停用」且包含该菜单；点「重置」恢复全部
- 刷新页面后左侧导航仍不包含该停用菜单；全新无痕浏览器上下文用 admin 登录后左侧导航也不包含该停用菜单
- 将该菜单重新编辑为「正常」保存后，左侧导航立即恢复显示该菜单按钮
- 测试结束（含失败 finally）自动恢复目标菜单为「正常」与原 sort，并重置筛选

**状态**: ✅ 通过（2026-12-24 修复后本地 deploy/dev 重建部署后回归实测通过；修复前 8/8 红色复现证据见 am-evidence-red）

---

### TC-AM-008: 系统管理页：外观主题变更与左侧底部主题切换双向同步且刷新后保持一致

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地临时 admin 进入 `#/manager` 系统管理（1440×900 桌面视口），等待外观主题卡片加载完成并记录初始主题（测试后恢复原主题） |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-admin-management-ui.mjs --case TC-AM-008
- 核对页面位置: 系统管理「外观主题」卡片的「浅色主题」「深色主题」按钮选中态（勾选图标/高亮样式）、`<html>` 的 `dark` class、左侧底部可见的主题切换按钮（`aria-label="切换为浅色主题"` 或 `"切换为深色主题"`）

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-AM-008"
- 方向 A（卡片 → 左下）：点卡片「深色主题」后 `<html>` 含 `dark`、卡片「深色主题」选中、左下按钮 `aria-label` 变为「切换为浅色主题」；点「浅色主题」后三方同步回浅色
- 方向 B（左下 → 卡片）：点击左侧底部主题切换按钮切到深色后，`<html>` 含 `dark`、左下 `aria-label` 变为「切换为浅色主题」、**且外观主题卡片的「深色主题」立即变为选中态、「浅色主题」取消选中**；左下切回浅色同理同步到卡片
- 持久化一致：用左下主题按钮切到深色并刷新页面后，`<html>` dark、卡片选中项、左下按钮状态三者仍一致（不出现卡片显示后端旧浅色选中而页面为深色、或反向分裂）；切回浅色刷新同样一致
- 测试结束（含失败 finally）自动恢复初始主题（后端设置 + 本地存储 + 共享主题事件同步后刷新）

**状态**: ✅ 通过（2026-12-24 修复后本地 deploy/dev 重建部署后回归实测通过；修复前 8/8 红色复现证据见 am-evidence-red）

---

### TC-AM-009: 管理后台所有列表页点击搜索/重置按钮不抖动（数据卡片高度/顶部稳定、无加载中整块替换）

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地临时 admin 进入 `#/manager`；已准备预定与历史列表数据（创建 2 条预定会议并取消 1 条）；对后台列表 GET 接口注入约 650ms 延迟使加载态可观测 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-admin-management-ui.mjs --case TC-AM-009
- 操作步骤: 依次进入 用户管理 / 会议预定 / 权限管理 / 菜单管理 / 会议历史，记录筛选栏与数据卡片（main 内首个 section）位置/高度/滚动位置与列表行数；分别点击「搜索」「重置」按钮并在 800ms 内高频采样卡片高度、顶部位置、筛选栏 top、`scrollY`、是否整块变为「加载中…」及列表行数是否清零

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-AM-009"
- 5 个列表页点击「搜索」与「重置」后：采样窗口内数据卡片高度不塌缩（相对点击前下降 ≤24px），不出现整块替换为「加载中…」占位或列表行数被清空（加载态使用保留原内容的局部遮罩/骨架等稳定方式）
- 筛选栏顶部位置与页面 `scrollY` 保持不变（无页面整体抖动/滚动跳动）；请求完成后列表正常更新
- 说明：「会议预定」「会议历史」此前加载时用单行「加载中…」替换列表导致卡片高度 744→188 / 763→279 塌缩（已红色复现）；用户/权限/菜单页需保持同样稳定

**状态**: ✅ 通过（2026-12-26 第四轮前端 PR #56 合入并部署后 TC-AM-009 与 AM 9/9 全绿：5 个列表页点击搜索/重置时数据卡片高度与顶部稳定、无「加载中…」整块替换/清空行、无滚动跳动；修复前红色复现证据 `docs/test/reports/am-evidence-fourth-red/am-results.json`，绿色证据 `docs/test/reports/am-evidence-fourth-green/am-results.json`）

---

### TC-AM-010: 系统管理·会议纪要服务方案：修改字段自动保存、点击方案名称切换，且不误关会议纪要总开关、两方案独立保留

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 `deploy/dev` 健康且 `#/manager` 系统管理页可用；临时 admin 登录；测试前读取本地 DB `pnm_system_settings.meeting_notes_config` 完整快照，`finally` 精确恢复原配置 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-admin-management-ui.mjs --case TC-AM-010
- 操作步骤: 打开 `#/manager` → 系统管理 → 「会议纪要服务方案」卡片；在 `#management-platformUrl` 输入新值后保持焦点等待 4.5s，轮询 `GET /api/v1/admin/system-settings` 验证自动保存；随后点击「会管服务」「阿里百炼」方案名称切换；直接调用 `PUT /api/v1/admin/system-settings/meeting-notes` 分别仅传 `{provider}`、仅传 `{configProvider, config}`、显式 `{enabled:false/true}`；再修改百炼字段后直接点击方案名称，验证草稿保存、切换与 `enabled` 保持 true

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-AM-010"
- 会议纪要服务方案卡片副说明按 UI-20261226-04 更新为「点击方案名称即时切换；修改字段停止输入后自动保存（失焦/回车立即保存），失败在字段下方提示。」；两套方案卡片初始显示「已保存」状态
- 修改字段后无需失焦/回车/点击保存，输入停止约 1~3s 内自动触发 `PUT /meeting-notes` 并持久化到 `GET`（输入 4.5s 内值更新）；保存进行中卡片显示「保存中…」，成功后恢复「已保存」（失败时显示「保存失败 · 字段下方提示」并在字段下方红色提示、保留草稿）；保存字段后 `meetingNotes.enabled` 保持 `true`
- 点击方案名称（「会管服务」/「阿里百炼」）即时切换 `provider` 并保存，选中卡片显示「当前方案」；切换后 `enabled` 保持 `true`；两套方案配置独立保留互不清空
- 后端局部更新契约：`PUT /meeting-notes` 仅传 `{provider:"management-platform"}` 或仅传 `{configProvider, config}`（未传 `enabled`）时，保留原 `enabled=true`、当前 provider 与另一方案配置；仅显式传 `{enabled:false}` 才关闭、`{enabled:true}` 才开启；响应返回最新完整 `meetingNotes`
- 修改某方案字段后立即点击另一方案名称：原方案草稿自动保存、provider 切换成功、`enabled` 保持 `true`，刷新不丢字段
- 测试结束恢复原 `meeting_notes_config` 快照（含 provider/enabled/两方案配置）

**状态**: ✅ 通过（2026-12-26 第五轮 UI 设计 PR #58 `14721eff` + 后端 PR #61 `d9c4c037` + 前端 PR #59 `62f5de6e`/#60 `a6987d76`/#62 `42e7279c` 合入并本地重建 dist（`portal.Bm4SJ36E`）+ recreate api/caddy 后通过：字段停止输入后自动保存（无需失焦/回车），卡片副说明按 UI-20261226-04 更新，两卡初始「已保存」且保存过程「保存中…」→「已保存」；点击方案名称即时切换/「当前方案」/两方案独立保留；后端局部更新（仅传 provider 或 config 省略 enabled）保持 `enabled=true`，显式 false/true 生效；AM 10/10 全绿；修复前红色证据 `docs/test/reports/am-evidence-round5-red/`，绿色证据 `docs/test/reports/am-evidence-round5-green/am-results.json`）

---

## 十、会议预定与消息提示刷新黑盒回归模块 (MT，用户明确反馈问题自动收录)

> **职责与来源说明**：
> - 本模块（`TC-MT-*`）由 2026-12-24 用户明确反馈的 3 组测试问题自动收录而来（① `#/manager` 会议预定「进入会议」期望新开窗口；② 复制链接等提示在页面中插入内联提示导致抖动，期望统一用 Message 浮层展示；③ `#/manager` 取消预定后 `#/home` 预定列表不刷新，并在「预定会议」左侧增加刷新图标按钮一键同时刷新预定与历史列表）。
> - 执行方式（在仓库根目录）：全量 `node docs/test/verify-meeting-toast-refresh-ui.mjs`；单条 `node docs/test/verify-meeting-toast-refresh-ui.mjs --case TC-MT-00X`；证据默认输出到已 gitignore 的 `artifacts/test-reports/mt-latest/`（截图 + `mt-results.json`；可用 `--out-dir` 指定）。纯 REST 自动回归器跳过本模块（`config.yaml` 中 `mt.enabled: false`）。
> - 前置条件与边界：本地 `deploy/dev` 健康且默认 HTTPS `https://lan-meet.whclaw.top` 生效，电脑已配 hosts/代理绕过；原生 Chromium 不跳 TLS 校验、授予本地 origin 剪贴板权限；脚本通过官方 `registerViaUi` 注册临时 admin 并仅在本地 dev DB 提权；测试预定会议全部在全局 `finally` 结束房间、取消并安全清理测试预定行与临时账号；不调用百炼 ASR、不改 SMTP 设置、不改产品源码；日志/JSON 不输出密码、token、密钥。
> - 范围说明：`SmtpSettingsCard` 的发送测试邮件结果行采用固定 `min-h` + `invisible` 占位、本身不引起页面抖动，本次不作为抖动缺陷强改；本次 Message 浮层重点覆盖在文档流中条件挂载 `<p role="status">` 导致页面抖动的组件（`AdminScheduledPage`、`AdminHistoryPage`、`HomePage`）的操作反馈提示。

---

### TC-MT-001: 会议预定页点击「进入会议」（主按钮与更多操作菜单）新开窗口进入会议，原管理页不跳转

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 `deploy/dev` 运行最新前后端；临时 admin 登录 `#/manager` 会议预定页；为两种入口分别通过官方 `POST /api/v1/meetings/schedule` 创建独立测试预定（`mt_open_*`）并在 finally 结束房间、取消预定与安全清理 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-toast-refresh-ui.mjs --case TC-MT-001
- 核对页面位置: `#/manager`（会议预定）测试会议卡片内操作区「进入会议」按钮与「<title> 更多操作」下拉菜单中的「进入会议」菜单项，监听浏览器上下文 `page` 事件与原页面 URL/DOM

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MT-001"
- 点击任一入口「进入会议」都会**新开浏览器窗口/标签页**（触发 context `page` 事件）进入会议室端页面（URL 属于同源会议端且不在 `#/manager`）
- 原管理页 URL 仍保持在 `#/manager` 且**不包含** `access_token` 参数，左侧导航 `[data-admin-shell]` 外壳与会议预定列表保持在原页面不跳转
- 测试结束后打开的新标签页关闭，测试房间通过签名接口结束、测试预定记录与临时账号清理（不遗留 `is_running=1` 测试房间）

**状态**: ✅ 通过（2026-12-25 修复合入并完成本地 deploy/dev 部署后回归实测通过；2026-12-24 修复前 5/5 红色复现证据见 mt-evidence-red）

---

### TC-MT-002: 复制链接/邀请提示统一用 Message 浮层展示且原页面零抖动（会议预定页与首页）

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地临时 admin 浏览器上下文已授予本地 origin 剪贴板权限（确保复制 API 不抛权限错、真实触发提示）；分别准备测试预定会议 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-toast-refresh-ui.mjs --case TC-MT-002
- 核对页面位置: `#/manager` 会议预定卡片「复制链接」按钮、`#/home` 预定会议卡片「复制 <title> 邀请链接」按钮；以按钮上方列表外层卡片/列表容器（打唯一锚点标记）在点击前、提示显示中、提示消失后的文档绝对 top 坐标变化为抖动判据

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MT-002"
- 两处复制操作后均出现含「已复制」文案的提示，且该提示位于 **`position: fixed` 定位的浮层容器**内（≥90% 采样帧为 fixed，不再是插入文档流的内联 `<p role="status">`），并带有 `role="status"`/`role="alert"`/`aria-live` 可访问播报语义
- 从点击后到提示自动消失的全过程（连续采样约 4.3 秒，覆盖提示出现与消失两个时点）原页面列表锚点文档位置最大偏移 **≤ 1px**（不出现「出现推下去、消失弹回来」的页面抖动）
- 提示在 **4 秒内自动消失**（采样末尾 450ms 窗口内不再有可见提示残留）

**状态**: ✅ 通过（2026-12-25 修复合入并完成本地 deploy/dev 部署后回归实测通过；2026-12-24 修复前 5/5 红色复现证据见 mt-evidence-red）

---

### TC-MT-003: 其他页面提示同样使用 Message 浮层且不抖动（会议历史导出提示与首页预定成功提示）

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |
| 前置条件 | 本地临时 admin 登录；预先准备一条已取消测试会议使会议历史列表非空；导出测试用临时拦截 `<a download>.click` 避免产生真实下载文件，其余逻辑照常执行 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-toast-refresh-ui.mjs --case TC-MT-003
- 核对页面位置: `#/manager` 会议历史页「导出记录」按钮触发的提示（含「已导出」）、`#/home` 通过 UI 预定对话框填主题点「预定」（只保存不入会）触发的「预定成功」提示；同样测量列表锚点 top 位移与浮层定位

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MT-003"
- 会议历史「导出记录」提示包含「已导出」，位于 `position: fixed` 浮层内并带状态播报语义，列表容器位置全过程偏移 ≤ 1px，4 秒内自动消失
- 首页 UI 预定成功后对话框正常关闭，出现含「预定成功」的 `position: fixed` 浮层提示，列表容器位置全过程偏移 ≤ 1px，4 秒内自动消失
- 测试创建的预定记录由全局 finally 安全清理，不在数据库遗留垃圾数据

**状态**: ✅ 通过（2026-12-25 修复合入并完成本地 deploy/dev 部署后回归实测通过；2026-12-24 修复前 5/5 红色复现证据见 mt-evidence-red）

---

### TC-MT-004: 首页「预定会议」左侧新增刷新图标按钮，一次点击同时刷新预定会议与会议历史列表

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地临时 admin 登录 `#/home`，初始加载完成后再通过后台 API 在页面外取消其中一个测试预定（使服务端预定减少、历史增加一条 `cancelled` 记录） |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-toast-refresh-ui.mjs --case TC-MT-004
- 核对页面位置: `#/home`「我的会议列表」tab 栏（`role="tablist" aria-label="我的会议列表"`）区域、`预定会议` tab 左侧的刷新图标按钮；点击一次后两个列表接口请求计数与两个列表 DOM 内容

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MT-004"
- 「预定会议」tab 左侧同一行存在可见的**刷新图标按钮**（带 SVG 图标，`aria-label` 或 `title` 含「刷新」，按钮整体在「预定会议」tab 左侧且垂直中心偏差 < 35px）
- 停留在「预定会议」tab 点击该按钮**一次**后，页面同时重新发起了 `GET /api/v1/meetings/scheduled` 和 `GET /api/v1/meetings/history` 请求（两个计数均 ≥ 1，一次点击同时刷新两个数据源）
- 点击后首页「预定会议」列表中刚被取消的会议立即消失；随后切到「会议历史」tab（不再点刷新、不重载页面）能立即看到该已取消会议及其状态标签（已取消/已结束）

**状态**: ✅ 通过（2026-12-25 修复合入并完成本地 deploy/dev 部署后回归实测通过；2026-12-24 修复前 5/5 红色复现证据见 mt-evidence-red）

---

### TC-MT-005: 双标签页闭环：后台取消预定后回到首页点刷新即移除并进入历史，后端列表联动与防缓存契约

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 同一浏览器上下文打开两个标签页：A 停在 `https://lan-meet.whclaw.top/#/home`，B 打开 `https://lan-meet.whclaw.top/#/manager` 会议预定；创建测试会议使两边初始都能看到 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-toast-refresh-ui.mjs --case TC-MT-005
- 核对页面位置: 标签页 B 会议预定列表对测试会议点 UI「取消」→「确认删除」；标签页 A 点左侧刷新按钮；后端用户端与管理端 scheduled/history 四个列表接口响应内容与 `Cache-Control` 响应头

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MT-005"
- 标签页 B 点击「取消」并确认删除后，管理端会议预定列表中该会议消失
- 切回标签页 A，点击「预定会议」左侧刷新图标按钮后，标签页 A 预定会议列表中该已取消会议消失，且切到「会议历史」能看到该会议
- 后端取消后 `GET /api/v1/meetings/scheduled`（当前用户）立即不含该会议，`GET /api/v1/meetings/history` 立即包含该会议且 `status === "cancelled"`
- 防缓存契约：四个列表接口（`/api/v1/meetings/scheduled`、`/api/v1/meetings/history`、`/api/v1/admin/meetings/scheduled`、`/api/v1/admin/meetings/history`）响应头 `Cache-Control` 包含 `no-store` 或 `no-cache`，防止浏览器/中间缓存让刷新拿到旧列表

**状态**: ✅ 通过（2026-12-25 修复合入并完成本地 deploy/dev 部署后回归实测通过；2026-12-24 修复前 5/5 红色复现证据见 mt-evidence-red）

---

### TC-MT-006: 首页刷新会议按钮点击后有可见刷新反馈并真实拉新两端会议列表

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 临时用户登录并打开 `https://lan-meet.whclaw.top/#/home` 预定会议 tab；页面加载后通过后端接口新增一条预定会议（初始列表尚未包含） |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-toast-refresh-ui.mjs --case TC-MT-006
- 操作步骤: 点击「预定会议」左侧刷新图标按钮；20ms 间隔采样按钮 disabled/旋转动画（`animate-spin`）/`aria-busy` 与固定浮层 Message 是否出现；统计 `/api/v1/meetings/scheduled` 与 `/api/v1/meetings/history` 请求次数；检查新会议是否出现在当前列表

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MT-006"
- 点击刷新后同时重新请求预定与历史两个列表接口，且列表出现服务端新增会议（真实刷新数据）
- 点击后具备可感知的可见刷新反馈：刷新按钮进入忙碌态（disabled/旋转动画/`aria-busy`）持续 ≥250ms 或出现 fixed Message 浮层刷新提示（如「已刷新」）；修复前按钮忙碌/旋转仅约 0~20ms（自动化采样 0ms）且无提示，用户感知为「点击没有刷新」

**状态**: ✅ 通过（2026-12-26 第四轮前端 PR #56 合入并部署后 TC-MT-006 与 MT 6/6 全绿：刷新按钮 disabled+aria-busy+图标 animate-spin 持续 ≥400ms 并弹出 fixed Message「会议列表已刷新」，scheduled/history 双请求拉新成功；修复前红色证据 `docs/test/reports/mt-evidence-fourth-red/mt-results.json`，绿色证据 `docs/test/reports/mt-evidence-fourth-green/mt-results.json`）

---

## 十一、会议室顶栏提示与聊天输入及工具栏文案黑盒回归模块 (MR，用户明确反馈问题自动收录)

> **职责与来源说明**：
> - 本模块（`TC-MR-*`）由 2026-12-25 用户明确反馈的 3 组会议室内测试问题自动收录而来（① 顶栏 REC 按钮 tooltip 向上被遮住；② 聊天输入框「输入消息，@ 可提及成员」首次显示偏上没有居中；③ 底部工具栏「电子屏」改「白板」、「轮询」改「投票」）。
> - 执行方式（在仓库根目录）：全量 `node docs/test/verify-meeting-room-ui.mjs`；单条 `node docs/test/verify-meeting-room-ui.mjs --case TC-MR-00X`；证据默认输出到已 gitignore 的 `artifacts/test-reports/mr-latest/`（截图 + `mr-results.json`；可用 `--out-dir` 指定）。纯 REST 自动回归器跳过本模块（`config.yaml` 中 `mr.enabled: false`）。
> - 安全与边界：只针对本地地址（默认 `https://lan-meet.whclaw.top`，可用 `PNM_WEB_URL` 覆盖本地入口）；原生 Chromium 不跳 TLS 校验；测试房间由脚本用本地签名 API 自建（`mr-` 前缀）并在每条用例 `finally` 签名调用 `/auth/room/endRoom` 结束，不接收/不使用任何外部提供的 access_token；不点击开始录制、不发送聊天消息、不调用百炼 ASR；日志/JSON 严格脱敏不含 token/密钥。

---

### TC-MR-001: 顶栏 REC 按钮不显示多余文字 Tooltip（原向下弹出预期已被新需求取代）

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地测试房间已入房；顶栏 REC 按钮可见（桌面 1440×900 视口） |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-room-ui.mjs --case TC-MR-001
- 核对页面位置: 顶部 Header 内 REC 按钮（`#main-header button.recorder-icon`）hover 后的 `.tooltip` 可见性与页面可见 Tooltip 文本

> **需求变更说明**：本条最初（`UI-20261225-01`）验收「REC tooltip 向下弹出完整可见」且当时已通过；2026-12-25 owner 后续明确反馈「REC 按钮 tooltip(开始录制) 多余」，设计台账 `UI-20261225-02` 与代码 PR #31 明确「去 Tooltip 取代向下弹出方案」。故本条预期同步更新为最新需求（与 `TC-MU-001` 一致），原「向下弹出」预期废止不再作为回归依据。

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MR-001"
- hover 顶栏 REC 按钮后**不弹出**「开始录制」/「停止录制」文字 Tooltip 气泡（无可见录制文字 tooltip）；REC 按钮本身保持可用、不触发录制
- 测试房在 finally 中结束清理

**状态**: ✅ 通过（按 owner 最新「无 Tooltip」预期重跑通过，2026-12-25 本地部署实测）
---

### TC-MR-002: 聊天输入框 placeholder/输入文字首次显示与重开时垂直居中不偏移

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地测试房间已入房；点击底部工具栏「聊天」按钮打开聊天面板，定位 `#message-textarea` 输入框 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-room-ui.mjs --case TC-MR-002
- 核对页面位置: `#/home` 无关，位置为会议室内聊天面板输入行 `#message-textarea` 及其外层输入容器；用同字体同宽度镜像节点 + Range 测量实际首行文本行盒中心相对输入外框中心和发送按钮中心的垂直偏移

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MR-002"
- 首次打开聊天面板（立即、+150ms、+550ms 三个时点）placeholder「输入消息，@ 可提及成员」文本行盒中心与输入外框中心、发送按钮中心的垂直偏差绝对值均 **≤ 2px**（不贴顶、不偏上）
- 关闭聊天面板再重新打开时立即测量偏差仍 ≤ 2px
- 输入一行非空文字后，文本行盒中心偏移同样 ≤ 2px（不仅 placeholder，真实输入文字也居中）
- 输入两行文字时保持正常可读行距（`line-height` 在 `1.2×font-size` 到 `1.9×font-size` 之间，防止用 28px 等大行距强行拉居中导致多行行距过宽）
- 注：当前版本代码未实现输入 `@` 弹出成员列表（只有 placeholder 文案），本条只验收文字垂直居中排版，不将「@ 弹层不存在」判为失败；若 owner 后续要 `@` 提及功能另立新需求

**状态**: ✅ 通过（2026-12-25 修复合入并完成本地 deploy/dev 部署后回归实测通过；修复前 3/3 红色复现证据见 mr-evidence-red）

---

### TC-MR-003: 底部工具栏显示「白板」「投票」（无「电子屏」「轮询」）且按钮交互正常

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地测试房间已入房；底部工具栏（`#main-footer`）可见 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-room-ui.mjs --case TC-MR-003
- 核对页面位置: 底部工具栏中 `data-toolbar-key="whiteboard"` 与 `data-toolbar-key="polls"` 两个工具项可见文本，以及整个 `#main-footer` 可见文本与点击交互

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MR-003"
- `data-toolbar-key="whiteboard"` 工具项可见文本精确为 **`白板`**
- `data-toolbar-key="polls"` 工具项可见文本精确为 **`投票`**
- 整个底部工具栏可见文本中不再包含「电子屏」或「轮询」字样
- 内部功能标识（`data-toolbar-key`）不变，点击投票工具项能正常打开投票面板（状态切换正常、页面不崩溃不跳离），用例结束结束测试房清理

**状态**: ✅ 通过（2026-12-25 修复合入并完成本地 deploy/dev 部署后回归实测通过；修复前 3/3 红色复现证据见 mr-evidence-red）

---

## 十二、会议室杂项交互与导出中文化黑盒回归模块 (MU，用户明确反馈问题自动收录)

> **职责与来源说明**：
> - 本模块（`TC-MU-*`）由 2026-12-25 用户明确反馈的 4 个会议室内问题自动收录而来（① REC 按钮 tooltip「开始录制」多余；② 投票面板「创建新投票」按钮底部被遮住；③「更多选择」上方三点图标右偏改为居中；④ `Export Session Data` 菜单与 `Export Live Session Data` 对话框翻译成中文）。
> - 执行方式（在仓库根目录）：全量 `node docs/test/verify-room-misc-fixes.mjs`；单条 `node docs/test/verify-room-misc-fixes.mjs --case TC-MU-00X`；证据默认输出到已 gitignore 的 `artifacts/test-reports/mu-latest/`（可用 `--out-dir` 指定）。纯 REST 自动回归器跳过本模块（`config.yaml` 中 `mu.enabled: false`）。
> - 安全与边界：只针对本地入口（默认 `https://lan-meet.whclaw.top`，可用 `PNM_WEB_URL` 覆盖本地地址）；原生 Chromium 不跳 TLS 校验；测试房自建并在每条用例 `finally` 通过签名接口结束；不点录制、不发消息、不提交创建投票、不下载导出文件（只核对文案并取消关闭）；不使用外部 token，日志/JSON 严格脱敏。

---

### TC-MU-001: 顶栏 REC 录制按钮不显示多余文字 Tooltip（hover 无气泡弹出）

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 `deploy/dev` 健康运行；脚本自建 `mu-` 测试房并「仅收听」入房（1440×900 桌面视口） |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-room-misc-fixes.mjs --case TC-MU-001
- 核对页面位置: 顶部 Header 内 REC 按钮（`#main-header button.recorder-icon`）hover 后的 `.tooltip` 可见性与页面所有可见 `.tooltip`/`[role="tooltip"]` 文本

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MU-001"
- 鼠标悬浮在顶栏 REC 按钮上停留 450ms 后，**不显示**「开始录制」/「停止录制」等录制文字 Tooltip 气泡（按钮内 `.tooltip` 不可见且页面所有可见 tooltip 中无录制提示文案）
- 去除视觉 Tooltip 不影响 REC 按钮本身存在与可点击可用状态（`aria-label` 无障碍标签可保留），不创建录制任务
- 测试房在 finally 中签名结束清理

**状态**: ✅ 通过（2026-12-25 修复合入并完成本地 deploy/dev 部署后回归实测通过；修复前 4/4 红色复现证据见 mu-evidence-red）

---

### TC-MU-002: 右侧投票面板「创建新投票」按钮完整可见不被底部遮住且可点击打开创建弹窗

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地管理员临时测试房已入房；点击底部工具栏「投票」（`button[data-toolbar-key="polls"]`）打开右侧投票面板 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-room-misc-fixes.mjs --case TC-MU-002
- 核对页面位置: 右侧投票面板内文本为「创建新投票」的按钮（`.button-wrap` 内）的矩形几何、主内容区可视底边（`.plugNmeet-app-main-area` bottom）、底部工具栏顶边（`#main-footer` top）与中心点命中测试

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MU-002"
- 「创建新投票」按钮完整落在视口和主内容可视区域内：`btnRect.bottom <= 主内容区可视 bottom + 1` 且 `btnRect.bottom <= 底部工具栏 top + 1` 且 `btnRect.bottom <= innerHeight`（不再被底部工具栏遮住或超出裁剪边界）
- 按钮中心点 `elementFromPoint` **命中按钮本身或其子元素**（不被底部工具栏/其它浮层遮挡）
- 点击该按钮能正常弹出「创建投票」表单对话框；测试点「取消/关闭」关闭弹窗，**不提交创建投票数据**

**状态**: ✅ 通过（2026-12-25 修复合入并完成本地 deploy/dev 部署后回归实测通过；修复前 4/4 红色复现证据见 mu-evidence-red）

---

### TC-MU-003: 底部工具栏「更多选择」上方三点省略号图标水平居中（不右偏）

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地测试房已入房；底部工具栏最右侧「更多选择」（`[data-toolbar-key="more"]`）可见 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-room-misc-fixes.mjs --case TC-MU-003
- 核对页面位置: `[data-toolbar-key="more"]` 工具项内三点 SVG 图标的水平中心 X 与下方「更多选择」文字 label 的中心 X

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MU-003"
- 三点省略号图标在「更多选择」正上方水平居中：`abs(图标中心 X - 文字中心 X) <= 2px`（不再右偏十余像素）
- 按钮点击/菜单功能不受居中调整影响（不改动其它设备菜单小三角定位）

**状态**: ✅ 通过（2026-12-25 修复合入并完成本地 deploy/dev 部署后回归实测通过；修复前 4/4 红色复现证据见 mu-evidence-red）

---

### TC-MU-004: 头部菜单「Export Session Data」与「Export Live Session Data」对话框内容完整中文化

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地测试房已入房（中文界面 locale=zh-CN）；点击顶栏最右侧菜单按钮（`button[aria-label="菜单"]`）打开头部菜单 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-room-misc-fixes.mjs --case TC-MU-004
- 核对页面位置: 头部菜单项列表、点击导出菜单项后打开的导出对话框（含 radio 选项组与底部两个按钮的 Modal 容器）可见文本、按钮文本与英文单词正则 `[A-Za-z]{4,}` 检测

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MU-004"
- 头部菜单原 `Export Session Data` 项显示为中文（含「导出」且不含 `Export` 字样，约定文案为「导出会议数据」）
- 点击后正常弹出导出对话框（标题中文含「导出」，约定文案「导出实时会议数据」）；对话框全部可见文本（标题、描述、三个导出选项标题与说明、提示语）中**连续 ≥4 个英文字母的英文单词数为 0**（允许 `TXT`/`CSV` 三个字母格式缩写）
- 对话框底部按钮为中文（`导出`、`取消`），不含英文按钮文本；点击「取消」正常关闭对话框且不下载任何文件

**状态**: ✅ 通过（2026-12-25 修复合入并完成本地 deploy/dev 部署后回归实测通过；修复前 4/4 红色复现证据见 mu-evidence-red）

---

## 十三、录制功能文案与录制模式黑盒验收模块 (RC，用户明确反馈问题自动收录)

> **职责与来源说明**：
> - 本模块（`TC-RC-*`）由 2026-12-25 用户明确报告的录制功能问题自动收录而来（① 弹窗「云记录」「本地录音 ·此装置」描述文字不准确删除；② 「录制到您的计算机」实际录桌面更名为「屏幕录制」；③ 云录制功能不可用；④ 缺少只录会议房间视音流（多人视频流、多人音频流、其他人发言）的能力）。
> - 执行方式（在仓库根目录）：全量 `node docs/test/verify-recording-features.mjs`；单条 `node docs/test/verify-recording-features.mjs --case TC-RC-00X`；证据默认输出到已 gitignore 的 `artifacts/test-reports/rc-latest/`（可用 `--out-dir` 指定）。纯 REST 自动回归器跳过本模块（`config.yaml` 中 `rc.enabled: false`）。
> - 安全与清理：仅访问本地入口（默认 `https://lan-meet.whclaw.top`）；原生 Chromium 不跳 TLS 校验；测试房自建并签名结束；测试录制文件与 `pnm_recordings` 测试行按测试房精确清理；「屏幕录制」用例 mock `getDisplayMedia` 不弹选屏框不落本地文件；不调用百炼；日志/JSON 不输出 token/密钥。

---

### TC-RC-001: 录制弹窗无「云记录」「本地录音·此装置」多余文字，「屏幕录制」更名与选项描述准确，含房间视音流选项

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 `deploy/dev` 健康运行；自建测试房入房并点击顶栏 REC 按钮打开录制方式弹窗（只打开查看不点录制） |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-recording-features.mjs --case TC-RC-001
- 核对页面位置: 录制方式弹窗（含 `name="recording-type"` 的 radio 选项列表）可见文本、各选项 label 与对应 helpText 描述块

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-RC-001"
- 弹窗内不再出现分组标题文字「云记录」「本地录音」「此装置」（不再传多余 `sectionLabel`）
- 原「录制到您的计算机」更名为精确文本 **`屏幕录制`**，不再出现「录制到您的计算机」；其描述说明录制电脑屏幕且保存到设备
- 保留「云录制：全屏」云录制选项；新增自托管可见的 **`房间视音流`** 选项（label 为「房间视音流录制」），其描述明确说明只录会议房间视频和多人音频/语音发言、不录制电脑桌面
- 测试后点关闭弹窗（不开始录制），测试房结束清理

**状态**: ✅ 通过（2026-12-25 三方 PR #33~#37 合入并完成本地 deploy/dev 部署后实测通过；弹窗选项实测为 ["云录制：全屏","房间视音流录制","屏幕录制"]，无多余分组标题与旧名；修复前 4/4 红色复现证据见 rc-evidence-red/rc-results.json，绿色证据见 rc-evidence-green/rc-results.json）

---

### TC-RC-002: 「屏幕录制」选项走屏幕捕获 getDisplayMedia 并保存到本地流程可启停（名称与行为一致）

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 脚本用 `addInitScript` 将 `navigator.mediaDevices.getDisplayMedia` 替换为返回 canvas 流的桩（统计调用次数、不弹系统选屏框、不录真实桌面），并拦截下载链接 click 不落本地文件 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-recording-features.mjs --case TC-RC-002
- 核对页面位置: 录制弹窗中「屏幕录制」radio 选项、弹窗「开始录制」提交按钮与顶栏 REC 录制状态按钮

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-RC-002"
- 选中「屏幕录制」并点「开始录制」后，`getDisplayMedia` 被真实调用（次数 ≥ 1，证明更名后的选项确实对应屏幕捕获功能）
- 录制开始后顶栏进入「停止录制」录制中状态；点击顶栏 REC 停止后正常恢复非录制态
- 全程不弹系统选屏窗口、不下载本地文件、测试房结束清理

**状态**: ✅ 通过（2026-12-25 本地 deploy/dev 部署后实测通过；「屏幕录制」真实调用 getDisplayMedia 并可正常启停与恢复按钮状态，测试已 mock 选屏不弹窗不下载；绿色证据见 rc-evidence-green/rc-results.json）

---

### TC-RC-003: 「云录制：全屏」真实可用：不再报无录制设备、能开录停止并产出含音视频轨的录制文件

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地部署包含可用 `plugnmeet-recorder` 服务；自建测试房主持人以 fake 音视频进房，在 API 容器记录开录前 marker 文件 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-recording-features.mjs --case TC-RC-003
- 核对页面位置: 录制弹窗「云录制：全屏」选项、开始/停止录制按钮、数据库 `pnm_room_info.is_recording`、共享录制卷 `/app/recording_files` 本次新增文件与 `ffprobe` 流信息

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-RC-003"
- 选择「云录制：全屏」点开始录制后，**不出现**「没有可用的录制设备」/`no-recorder-available` 错误，60 秒内数据库 `is_recording = 1`（真正进入录制态）
- 持续录制 10 秒后点击停止，`is_recording` 在 120 秒内恢复为 0 且正常收尾落盘
- 共享录制目录中出现本次新增且大小 > 20KB 的 `.mp4` 文件；若可执行 `ffprobe` 检查则必须同时包含 `video` 与 `audio` 流
- 测试结束（含失败 finally）强制结束测试房并清理本次测试录制 DB 行与新增测试录制文件，不遗留 `is_recording=1` 或录制 bot 占用

**状态**: ✅ 通过（2026-12-25 本地 deploy/dev 含 plNmeet-recorder 部署后实测通过：云录制端到端开录→录制→停止落盘成功，MP4 约 4.19MB，ffprobe 含 video+audio 流，音轨 mean_volume=-53.4dB 非静音，抽帧确认录制会议视图；绿色证据见 rc-evidence-green/）

---

### TC-RC-004: 「房间视音流」录制能力闭环：纯视音布局不渲染界面工具栏，多人房间音视频录制成功产出文件

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 自建测试房有主持人与**第二名非主持人参与者**（均带浏览器 fake 音视频进房，使房间存在多人视频流与多人音频流）；第三页面带 `room_av_only=1` 验证布局 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-recording-features.mjs --case TC-RC-004
- 核对页面位置: 带 `?room_av_only=1` 打开的页面布局（`[data-room-av-only]`、`#main-footer`、`#message-textarea`）、录制弹窗「房间视音流」选项与端到端录制产物

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-RC-004"
- 带 `room_av_only=1` 参数打开房间时渲染纯视音录制布局容器（`[data-room-av-only]` 存在），**不渲染**底部工具栏 `#main-footer` 和聊天输入框（纯房间视音频画面，不录界面工具栏）；不带参数的正常页面工具栏仍正常显示（不误伤正常用户）
- 录制弹窗中存在「房间视音流录制」选项；主用户选择该项点开始后正常进入录制态（`is_recording=1`，无无设备报错）
- 多人（含非主持人参与者）在房间中进行视音频流时持续录制约 10 秒，停止后正常结束并产出非空录制文件（`ffprobe` 可查时含音视频轨）
- 测试结束（含失败 finally）关闭全部测试页面并结束测试房、清理本次测试录制数据

**状态**: ✅ 通过（2026-12-25 本地 deploy/dev 部署后实测通过：room_av_only=1 纯视音布局带 data-room-av-only 且无底部工具栏/聊天框；主持人+其他参会者两人在房内真实录「房间视音流录制」产出 MP4 约 2.12MB、含 video+audio 流且音轨 mean_volume=-51.9dB 非静音，录制产物抽帧确认只有参会者视频网格无界面工具栏；绿色证据见 rc-evidence-green/）

---

<!-- 扩展用例时复制上述格式，模块代码: AUTH/SETTINGS/NOTES/MEETING/ADMIN/API/UI/RTT/PB/AM/MT/MR/MU/RC -->

## 十四、门户首页与管理后台分页/布局/自动结束/历史操作黑盒验收模块 (PM，用户明确反馈问题自动收录)
> **职责与来源说明**：
> - 本模块（`TC-PM-*`）由 2026-12-25 用户明确报告的两组测试问题自动收录（主人同时指令「ui bot 会议设计稿 和 frontend-bot 代码 和 backend-bot 代码 同步变更」）：
>   - `https://lan-meet.whclaw.top/#/home`：① 左侧退出登录图标栏和「我的会议」区域不随右侧预定/历史区域滚动；② 预定会议与会议历史默认 10 条内不出分页栏、超过 10 条才分页且后端接口增加分页；③ 超过预定会议结束时间无论是否有参会人仍在会议中都自动结束；④ 会议历史有云录制且属本人预定或本人快速会议时提供下载云录制图标按钮（tooltip「下载会议录像」）；⑤ 「查看纪要」变更为图标按钮（tooltip「查看会议纪要」）。
>   - `https://lan-meet.whclaw.top/#/manager`：所有页面的分页查询功能有问题（实测病灶：`AdminScheduledPage`/`AdminHistoryPage`/`AdminMenusPage`/`AdminPermissionsPage` 传死 `page={1}` 且无 `onPageChange`、表格未按页切片全量渲染、`AdminPagination` 页码写死只渲染 1..5；`AdminUsersPage` 邮箱筛选未传后端只在当前页本地二次过滤）。
> - 执行方式（仓库根目录）：全量 `node docs/test/verify-portal-pagination-recording.mjs`；单条 `node docs/test/verify-portal-pagination-recording.mjs --case TC-PM-00X`；`--out-dir` 指定证据目录（默认 gitignored `artifacts/test-reports/pm-latest`）。纯 REST 执行器跳过本模块（`config.yaml` 中 `pm.enabled: false`）。
> - 安全与清理：仅访问本地入口；临时测试账号用户名 `pmu_*`、测试用户前缀 `pm7u_*` 与测试预定/历史 `room_id` 均登记白名单在 `finally` 精确删除；测试录制文件与 `.mp4.json` sidecar 一并清理；不修改产品源码、绝不动 `admin`/`zhonglei` 的会议与预定数据；不输出 token/密码/密钥。

---

### TC-PM-001: #/home 桌面端左侧退出登录图标栏与「我的会议」区域固定不随右侧预定/历史列表滚动

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |
| 前置条件 | 本地 `deploy/dev`（含 recorder）健康运行；测试账号有 14 条预定会议使右侧列表超过一屏高度；桌面视口 1440×900 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-portal-pagination-recording.mjs --case TC-PM-001
- 操作步骤: 在右侧列表区域执行窗口滚动、容器滚动与鼠标滚轮滚动，对比滚动前后左侧 nav[aria-label="主导航"]、button[aria-label="退出登录"]、含 h1「我的会议」section 的屏幕 Y 坐标

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-PM-001"
- 右侧列表区域确实发生了纵向滚动（窗口或右侧滚动容器 scrollTop > 0）
- 滚动前后左侧退出登录图标栏（主导航 nav）Y 坐标偏移绝对值 ≤ 2px
- 滚动前后退出登录按钮仍在视口内可见，Y 坐标偏移绝对值 ≤ 2px
- 滚动前后「我的会议」所在区域（h1「我的会议」所在 section）Y 坐标偏移绝对值 ≤ 2px

**状态**: ✅ 通过（2026-12-25 三方 PR #39/#40/#41 合入并完成本地 deploy/dev 部署后实测通过：滚动右侧后左侧退出图标栏与「我的会议」区域屏幕坐标位移为 0px（目检截图确认左栏完整固定）；修复前 8/8 红色复现证据见 pm-evidence-red/pm-results.json，绿色证据见 pm-evidence-green/）

---

### TC-PM-002: #/home「预定会议」列表 10 条内不出分页栏、超过 10 条才分页且走后端分页

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 `deploy/dev`（含 recorder）健康运行；新建干净测试账号（初始预定 0 条），分别构造 0、10、12 条预定数据，再删到 9 条 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-portal-pagination-recording.mjs --case TC-PM-002
- 操作步骤: 打开 #/home 预定会议 tab，点击刷新与分页「下一页」按钮，监听 /api/v1/meetings/scheduled 网络请求并统计页面实际显示的会议卡片

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-PM-002"
- 0 条和 10 条（total ≤ 10）时不出现分页控件（无可见的「下一页」或页码按钮），10 条全部正常显示
- 12 条（total > 10）时显示分页控件，当前第 1 页只渲染 10 张卡片，点击下一页后只渲染剩余 2 张且与第 1 页不重叠
- 翻页时前端向 /api/v1/meetings/scheduled 发送带 page=2 参数的后端分页请求（而非纯前端全量假分页）
- 分页栏当前页标识正确（aria-current="page" 对应页码）；在第 2 页将数据删到总数 9 条（≤10）后点击刷新，分页栏自动消失且剩余 9 条全部显示
- 测试后全部测试预定行与测试账号精确删除

**状态**: ✅ 通过（2026-12-25 三方 PR #39/#40/#41 合入并完成本地 deploy/dev 部署后实测通过：0/10 条无分页栏、12 条显示分页栏且每页 10 条、翻页发 page=2 后端请求、删到 9 条自动收起分页栏显示全部 9 条；修复前 8/8 红色复现证据见 pm-evidence-red/pm-results.json，绿色证据见 pm-evidence-green/）

---

### TC-PM-003: #/home「会议历史」10 条阈值分页与后端 scheduled/history 分页接口契约

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 `deploy/dev`（含 recorder）健康运行；新建干净测试账号，构造 11 条预定与 12 条已结束历史记录 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-portal-pagination-recording.mjs --case TC-PM-003
- 操作步骤: 用带登录态请求访问 /api/v1/meetings/scheduled 与 /api/v1/meetings/history（带/不带 page、page_size），并在 #/home「会议历史」tab 检查分页栏与翻页

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-PM-003"
- GET /api/v1/meetings/scheduled?page=1&page_size=10 返回 meetings 长度 10、total=11、page=1；page=2&page_size=10 返回长度 1 且与第 1 页 room_id 不重叠；不传分页参数时保持向后兼容返回全量 meetings 且带准确 total
- GET /api/v1/meetings/history?page=1&page_size=10 返回 meetings 长度 10、total=12、page=1；page=2&page_size=10 返回长度 2 且不重叠；不传分页参数时返回全量 meetings 且带准确 total
- 响应保留 status=true 与 meetings 数组键，接口保留 Cache-Control: no-store（不因分页回归 MT 防缓存）
- 历史列表 total=12 时显示分页栏且当前页只显示 10 条，翻页到第 2 页显示剩余 2 条且不重叠；删除 3 条剩 9 条后刷新，分页栏消失

**状态**: ✅ 通过（2026-12-25 三方 PR #39/#40/#41 合入并完成本地 deploy/dev 部署后实测通过：后端 scheduled/history SQL 真分页（total/page/page_size、兼容全量、no-store）与历史列表 10 条阈值 UI 分页全部通过；修复前 8/8 红色复现证据见 pm-evidence-red/pm-results.json，绿色证据见 pm-evidence-green/）

---

### TC-PM-004: 超过预定会议结束时间自动结束（会中有人也结束），未到期不误结束

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 `deploy/dev`（含 recorder）健康运行；测试账号预定 start_time+5min（时长 duration_minutes=5），主持人与另一名参会者两人真实进房并保持在线 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-portal-pagination-recording.mjs --case TC-PM-004
- 操作步骤: 先观察未到期时房间状态，再通过修改本测试预定行的 start_time 模拟已超过预定结束时间（start_time 改为 UTC 当前-10 分钟），等待服务端定时任务自动处理（不手动调 endRoom）

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-PM-004"
- 未超过预定结束时间时（15s 观察期），房间保持 is_running=1 不提前结束
- 模拟超过预定结束时间后 45s 内，房间自动结束：pnm_room_info.is_running 变为 0
- 房间内仍在会的 2 名参会者被服务端强制结束会议（页面退出会议室/工具栏消失），无需手动点击离开
- pnm_scheduled_meetings.status 变为 ended，该会议从 /api/v1/meetings/scheduled 列表移除并出现在 /api/v1/meetings/history 中且状态为 ended

**状态**: ✅ 通过（2026-12-25 三方 PR #39/#40/#41 合入并完成本地 deploy/dev 部署后实测通过：未到期 15s 观察未误结束；模拟超过预定结束时间后约 4s 自动结束房间，会中 2 人全部退出，状态 ended 并转入历史；修复前 8/8 红色复现证据见 pm-evidence-red/pm-results.json，绿色证据见 pm-evidence-green/）

---

### TC-PM-005: 会议历史「下载云录制」图标按钮（tooltip「下载会议录像」）：本人预定与快速会议有云录制可下载、越权拒绝

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 `deploy/dev`（含 recorder）健康运行；普通角色测试用户 A 分别开一场预定会议和一场快速会议，各真实进行一次云录制并正常停止结束；另有一个无录制历史项和越权用户 B |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-portal-pagination-recording.mjs --case TC-PM-005
- 操作步骤: 在 #/home「会议历史」检查两类会议卡片上的下载图标按钮与 hover tooltip、点击下载按钮链路，并用接口直调验证属主下载与越权下载

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-PM-005"
- 本人预定的有录制会议和本人快速会议的有录制会议均出现在 GET /api/v1/meetings/history 中（含 has_recording=true 与布尔型 is_owner=true）
- 两类历史卡片操作区均有图标按钮（非文字平铺按钮、内部含 svg 图标），hover 后 tooltip 文本精确为「下载会议录像」（且 aria-label 为「下载会议录像」）
- 点击该图标按钮能真实触发下载链路，最终录制下载 URL 在 Web 域名（https://lan-meet.whclaw.top）下请求返回 HTTP 200 且文件内容非空（>20KB）
- 后端普通用户可用接口 GET /api/v1/meetings/:roomId/recording-download：本人房主请求返回 200 与有效 download_url；非本人用户 B 请求同一下载接口返回 403 或 404（拒绝越权，绝不返回 200 download_url）
- 无云录制的历史卡片不显示「下载会议录像」图标按钮；所有测试录制文件/DB 行/测试房/测试账号清理为 0

**状态**: ✅ 通过（2026-12-25 三方 PR #39/#40/#41 合入并完成本地 deploy/dev 部署后实测通过：本人预定与快速会议均有录制入历史且带「下载会议录像」图标按钮（真实 Web 域名下载 200 非空 MP4）；非本人 403 拒绝；无录制不显示下载按钮；修复前 8/8 红色复现证据见 pm-evidence-red/pm-results.json，绿色证据见 pm-evidence-green/）

---

### TC-PM-006: 会议历史「查看纪要」改为图标按钮且 tooltip 为「查看会议纪要」，点击可打开纪要详情

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |
| 前置条件 | 本地 `deploy/dev`（含 recorder）健康运行；测试账号有一条已结束会议历史记录 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-portal-pagination-recording.mjs --case TC-PM-006
- 操作步骤: 打开 #/home「会议历史」tab，检查历史卡片中的「查看纪要」按钮形态、hover 提示与点击行为

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-PM-006"
- 历史卡片内不再存在可见文本含「查看纪要」的文字按钮
- 存在纯图标按钮（按钮可见 innerText 为空或不含「查看」「纪要」文字，且内部包含 svg 图标），其 aria-label 为「查看会议纪要」，hover 后 tooltip 文本精确为「查看会议纪要」
- 点击该图标按钮正常打开会议纪要详情弹窗（role=dialog / aria-label="会议纪要详情" 可见且包含该会议标题），点击「关闭」可关闭弹窗

**状态**: ✅ 通过（2026-12-25 三方 PR #39/#40/#41 合入并完成本地 deploy/dev 部署后实测通过：「查看纪要」文字按钮已变为纯图标按钮，tooltip 精确为「查看会议纪要」，点击正常打开并关闭纪要详情弹窗；修复前 8/8 红色复现证据见 pm-evidence-red/pm-results.json，绿色证据见 pm-evidence-green/）

---

### TC-PM-007: /#/manager 用户管理分页与多条件查询（翻页生效、邮箱筛选走全量后端查询、页码重置）

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 `deploy/dev`（含 recorder）健康运行；用临时管理员账号在后台通过 POST /api/v1/admin/users 新建 23 个测试用户（带统一前缀与独立邮箱） |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-portal-pagination-recording.mjs --case TC-PM-007
- 操作步骤: 打开 https://lan-meet.whclaw.top/#/manager 用户管理页，点击下一页/页码、输入第 23 个用户邮箱搜索、重置筛选

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-PM-007"
- 表格当前页只渲染后端当前页数据（≤10 行），点击「下一页」/页码后发送带 page=2 的 /api/v1/admin/users 请求、当前页 aria-current="page" 为 2、表格数据与第 1 页不同
- 停留在不含目标用户的第 1 页时，在邮箱框输入第 23 个测试用户邮箱并点「搜索」，后端按 email 筛选并返回 1 条匹配结果（不能只在前端当前页 10 条里二次过滤），筛选后 total 与结果一致
- 筛选结果总数 ≤10 时不显示分页按钮控件；点击「重置」清空筛选后回到第 1 页并恢复每页 10 条
- 测试结束后 23 个测试用户与测试管理员精确删除

**状态**: ✅ 通过（2026-12-25 三方 PR #39/#40/#41 合入并完成本地 deploy/dev 部署后实测通过：后台用户管理翻页发 page=2 请求、非当前页邮箱全量搜索命中 1 行、重置回第 1 页、筛选 ≤10 条无分页栏；修复前 8/8 红色复现证据见 pm-evidence-red/pm-results.json，绿色证据见 pm-evidence-green/）

---

### TC-PM-008: /#/manager 会议预定/会议历史/权限/菜单各分页页的分页与搜索联动修复

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 `deploy/dev`（含 recorder）健康运行；临时管理员账号；后台会议预定有 14 条测试预定数据、会议历史构造 55+ 条历史数据（覆盖 6 页以上） |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-portal-pagination-recording.mjs --case TC-PM-008
- 操作步骤: 在 #/manager 切换 会议预定（#/admin/scheduled）、会议历史（#/admin/history）、权限管理（#/admin/permissions）、菜单管理（#/admin/menus）分页检查

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-PM-008"
- AdminPagination 分页按钮全部可用（不写死 page=1、不传空 onPageChange），页码窗口随当前页移动（当前第 6 页时 DOM 中存在第 6 页页码按钮且 aria-current="page"=6）
- 会议预定页：14 条数据时当前页表格只渲染 ≤10 行（不是全量渲染），点第 2 页显示剩余行且 aria-current="page"=2；关键词搜索后只显示匹配项且页码重置回 1；筛选结果 ≤10 条时分页按钮栏不出现
- 会议历史页：总条数 >50 时每页表格只渲染 ≤10 行，可连续翻页到第 6 页且第 6 页数据与第 1 页不重叠
- 权限管理、菜单管理页：total ≤ pageSize 时不渲染分页页码/下一页按钮，搜索/筛选结果正确且无报错
- 所有测试预定/历史行与测试管理员精确清理为 0

**状态**: ✅ 通过（2026-12-25 三方 PR #39/#40/#41 合入并完成本地 deploy/dev 部署后实测通过：后台预定/历史/权限/菜单全部按页切片 ≤10 行、页码窗口可翻至第 6 页且 aria-current=6、搜索重置与 ≤10 收起分页全部正常；修复前 8/8 红色复现证据见 pm-evidence-red/pm-results.json，绿色证据见 pm-evidence-green/）

---

## 十五、会议纪要右侧面板精简与异步启停黑盒验收模块 (MI，用户明确反馈问题自动收录)
> **职责与来源说明**：
> - 本模块（`TC-MI-*`）由 2026-12-25/26 用户明确报告的会议纪要右侧框问题自动收录（主人同时指令「ui bot 会议设计稿 和 frontend-bot 代码 和 backend-bot 代码 同步变更」）：
>   - 右侧框太复杂需精简：顶部标题栏（会议纪要、图标下载不要文字、关闭图标），内容区（出语音转写文字：转写文字不换行、句内不用标点符号、只有一句话说完才使用标点符号；滚动条跟随文字滚动、文字始终可见；会中总结以可折叠卡片插入文字流中——如每 5 分钟插一张总结卡，所有卡片保留可折叠，不是后一个替换前一个），底部页脚区（启动/停止图标按钮，功能为启动/停止会中总结）。
>   - 底部工具栏会议纪要图标：点击弹出右侧会议纪要并即启动语言转译（语音转写）、会中总结、会议纪要；再点关闭会议纪要并停止语音转写与会中总结；频繁点击时面板弹出与实际功能启停异步（后台启停不能让页面卡顿）。
>   - **2026-12-26 第三轮主人反馈自动收录（`TC-MI-009`~`TC-MI-013`，同轮再次指令「ui bot 会议设计稿 和 frontend-bot 代码 和 backend-bot 代码 同步变更」）**：① 会议纪要底部页脚区变更为「字幕 开/关 + Switch」与「会中总结 开/关 + 现有图标（图标不变）」，两者分别独立控制转写与会中总结；② 内容区用户手动滚动时停止自动吸底跟随，直到用户重新滚回底部才恢复跟随；③ 语音转译内容中文片段之间不应插空格，且保留 ASR 原始句子标点（取代上一轮「词流零标点空格分隔」口径；语义连贯整改含后端 ASR 分段优化）；④ 打开左侧字幕历史时中间实时字幕保持底部原位不跑顶；⑤ 点击会中总结卡片折叠时标题行位置不跳动、卡片向上收缩，而不是整卡向下收缩。
> - 已查实的现状根因（代码级）：① 当前 `minutesPanel.tsx` 写死渲染假数据卡片（`00:00 项目拆分`、`08:20 VIP 权限与遗漏`、`24:10 行动项确认`、固定 2 项待办等），内嵌 `MeetingSummarization` 开关表单与设置齿轮/导出文字按钮/底部假输入框；② 底部 `meetingMinutes.tsx` 点击只 `setActiveSidePanel('MINUTES')` 开关面板，完全不启动/停止转写与总结；③ 后端会中总结 `MeetingSummarizingTask` 只录一整段 WAV 到关闭才提交一次 job，且 `providers/bailian/summarize.go` 用 `os.ReadFile` 把 **WAV 二进制音频文件直接当字符串读出来**拼进文本 prompt 发给百炼文本 LLM（实测百炼报 `Range of input length should be [1, 983616]` 输入为 0，重试 3 次全失败），根本没有每 5 分钟周期总结卡片；④ 启停接口同步 NATS request 最长等 5s，且 stop 在 agent 返回失败时提前 return err 不更新 metadata `isEnabled=false`，重复启停不幂等易卡死状态。
> - 第三轮已核实的现状根因（代码级，2026-12-26）：① `minutesPanelSlice.ts` 的 `cleanTranscriptWords` 剥离全部标点、每个 final/partial 片段之间以 `' '` 拼接，`useLiveCaptions.ts` 实时字幕 final 之间 `${previous} ${text}`、`liveSubtitle.tsx` final/interim 间也插空格，导致中文空格与句子边界丢失；② `bailian/asr_stream.go` `server_vad.silence_duration_ms=400` 使长句被 400ms 停顿切碎；③ `translation-transcription/index.tsx` 打开字幕历史时把实时字幕容器 `-translate-y-[450px]` 上移导致「中间字幕跑到上面」；④ `minutesPanel.tsx` `useLayoutEffect` 在 `items` 任何变化（含点击折叠卡片）时无条件 `scrollTop = scrollHeight`，且无手动滚动暂停跟随状态，导致滚动/折叠时滚动条跳动。
> - **2026-12-26 第三轮部署后全量复测（MI 13/13 全绿）**：UI 设计 PR #50（merge `48518d8fa1154c5cdaeb068412759181e7bd64ee`）、后端 PR #51（merge `8b39388ec04cf0df9d40a7b3c356104ff7fd7d5e`）、前端 PR #52（merge `05354ddc957b225bffc2fcaf7c38d194be693565`）合入 main，本地重建 `dist`（`index.Cfj3ZZME.js`）并重建 `plugnmeet-api`/`caddy` 后实测通过；绿色证据 `docs/test/reports/mi-evidence-third-green/mi-results.json`，报告 `docs/test/reports/test-report-20261226-1615.md`（本地，`/docs/test/reports` 已 .gitignore）。
>   - **2026-12-26 第四轮主人反馈自动收录（`TC-MI-014`~`TC-MI-016` + 修订 `TC-MI-001/005/006/009`，同轮再次指令「ui bot 会议设计稿 和 frontend-bot 代码 和 backend-bot 代码 同步变更」）**：① 页脚「字幕开/关」Switch 只控制本机字幕与字幕历史的显示/隐藏，不控制后台转写/总结逻辑（取代第三轮的独立启停转写语义）；页脚文字「字幕开/关」「会中总结启动/停止」同样式且不用空格/间隙隔开（会中总结运行中显示「会中总结停止」、停止显示「会中总结启动」）；② 会议纪要开启、会议正常结束后，会议历史列表应可下载会议纪要；③ 多人会议主持人静音、其他人发言时语音转写仍持续输出；④ `#/manager` 所有页面点击搜索/重置按钮页面抖动；⑤ 卡片中文字「会中总结」改为「小结」；⑥ 右侧会议纪要栏顶部新增吸顶可折叠「会议纪要」卡片，内容为会议纪要全部内容并随会议持续更新，展开高度受限不遮转写内容，点击标题下载即下载该会议纪要；⑦ `#/home` 点击刷新会议图标按钮页面没有刷新（可见反馈与数据拉新）。
> - **2026-12-26 第四轮部署后全量复测（MI 16/16、AM 9/9、MT 6/6、RTT 8/8 全绿）**：UI 设计 PR #54（merge `5f8a8523c15d9b973ad24e0dadcfa94e5a0d9bca`）、后端 PR #55（merge `a9cc0a6ce871ff69f14ce877a986a34f265d4920`，纪要持久化+历史下载+静音旧轨竞态修复）、前端 PR #56（merge `69df4ab5b41e1ac28260266af1f8a53351819856`）合入 main；本地重建 `dist`（`index.iTh5TDCD`/`portal.EWgQnGMU`）并 recreate `plugnmeet-api`/`caddy` 部署后实测通过；绿色证据 `docs/test/reports/mi-evidence-final-green/mi-results.json` 等，报告 `docs/test/reports/test-report-20261226-1850.md`（本地）。测试脚本新增「每用例开始前关闭上一用例浏览器上下文并结束其房间」清理（避免全量运行时 13+ 房间并发合成音频流超过 ASR 并发上限导致后续用例无转写）。
> - **2026-12-26 第五轮主人反馈自动收录（`TC-MI-017`，同轮指令「ui bot 会议设计稿 和 frontend-bot 代码 和 backend-bot 代码 同步变更」）**：系统管理「会议纪要服务方案」选择会管服务后会议纪要功能不可用；同时 `TC-AM-010` 覆盖修改字段自动保存与点击方案名称切换。红色复现：设置 `enabled=true, provider=management-platform` 后打开纪要面板 45s 状态仍 `running=false/transcription_enabled=false/summarization_enabled=false`、转写 0 字，后端日志 `meeting summarization credentials unavailable`（`management-platform` 运行时 provider 未实现，且局部更新未传 `enabled` 时被置 false）。证据 `docs/test/reports/mi-evidence-round5-red/mi-results.json`、`am-evidence-round5-red/`。
> - 第六轮更新：`TC-MI-006` 和 `TC-MI-016` 退出活动用例，由 `TC-R6-005` 取代。会议结束后从历史列表下载真实纪要的 `TC-MI-014` 仍独立执行。
> - 执行方式（仓库根目录）：全量 `node docs/test/verify-meeting-minutes-panel.mjs`；单条 `--case TC-MI-00X`；`--out-dir` 指定目录（默认 gitignored `artifacts/test-reports/mi-latest`）。纯 REST 执行器跳过（`config.yaml` 中 `mi.enabled: false`）。
> - 安全与清理：仅用临时测试账号（`miu_*`）与自建测试房验收（绝不使用聊天中用户粘贴的 token）；测试房结束后清理临时账号、测试房间/预定行与残留 agent 任务；不输出 token/密码/密钥；语音样本使用本地 `artifacts/test-reports/synthetic-chinese-pauses.wav`（含每句 1.4s 自然停顿，缺失时脚本内用 SSML TTS 生成并缓存；测试浏览器内对静音段叠加 -63dBFS 抖动并关闭 usedtx，确保 VAD 900ms 可在自然停顿处切句，不修改产品代码）。

---

### TC-MI-001: 会议纪要右侧面板三段式精简布局：顶部标题与下载图标

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 deploy/dev（含百炼配置）健康运行；临时房主账号建快速会议进房 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-001
- 操作步骤: 点击底部工具栏 #main-footer [data-toolbar-key="minutes"] 打开右侧会议纪要面板，检查面板三段结构、可见文本白名单外剔除项、标题栏下载图标与 tooltip、底部页脚按钮

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-001"
- 面板根节点 [data-minutes-panel="true"]（兼容保留 .minutes-panel）可见，内含顶部标题栏、滚动内容区 [data-minutes-content="true"] 与底部页脚三段
- 面板内不再出现以下旧内容：「会议概览」「转写未开启」「AI 纪要已开启」「启用会议摘要」「停止服务」「章节」「项目拆分」「VIP 权限与遗漏」「AI 纪要时间线」「AI 会议助手 · 刚刚」「行动项」「确认项目拆分与负责人」「排查网络与遗漏项并跟进」「AI 洞察观点」
- 顶部标题栏含「会议纪要」标题与下载图标；下载按钮无可见文字且含 SVG，hover 显示下载提示；无关闭 X、设置齿轮或「导出」文字按钮
- 底部页脚存在现有启动/停止会中总结图标按钮 button[data-minutes-summary-toggle]（纯图标无可见文字），并新增「字幕」开关（页脚双控件细节与独立启停行为由 TC-MI-009 专项验收）；不再有 AI 助手文字输入提示或发送按钮
- 总结卡片标题文字为「小结」（不再显示旧标题「会中总结」），正文 Markdown 真实渲染且无字面 `**`/`__` 裸标记（2026-12-26 第四轮反馈修订）；仅当服务端原始总结文本含 `**`/`__` 加粗语法时断言渲染出 `<strong>/<b>`，否则断言存在 `.markdown-content` 且具备正常块级/行内渲染结构且无裸 Markdown 标记（2026-12-28 原始文本诊断：LLM 可输出不含加粗语法的编号/段落总结，旧断言无条件要求 strong/b 属断言过严）

**状态**: ✅ 通过（2026-12-28 修正 Markdown 加粗断言后单跑通过：先抓取服务端原始总结文本，仅当原文含 `**`/`__` 加粗语法时断言 `<strong>/<b>`，否则断言 `.markdown-content` 正常渲染结构且无裸标记；原始文本诊断见 `artifacts/test-reports/mi001-diagnosis/diagnosis.json`，修复后证据 `artifacts/test-reports/mi-round6-final-001-fixed/mi-results.json`。2026-12-26 第四轮证据：`docs/test/reports/mi-evidence-final-green/mi-results.json`）

---

### TC-MI-002: 点工具栏会议纪要图标开面板即启动语音转写与会中总结，真实语音转写文字无换行无句中标点且自动吸底

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 测试浏览器通过 getUserMedia 注入循环合成中文语音流（真实采集 RTP 音频），房主身份进房 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-002
- 操作步骤: 点击底部工具栏会议纪要图标打开面板，轮询检查服务端转写/总结状态接口，并持续播放语音让转写文字超过一屏高度

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-002"
- 打开面板后服务端真实进入运行状态：GET /api/insights/minutes/status 返回 transcription_enabled=true 且 summarization_enabled=true
- 内容区 [data-minutes-transcript] 真实出现由百炼 ASR 识别合成中文语音得到的非空中文文字（中文字符数 ≥4，不是硬编码静态文案）
- 转写文字格式（2026-12-26 第三轮主人反馈取代上一轮「词流全文零标点空格分隔」口径）：各 `[data-minutes-transcript]` 段正文中文片段之间不得出现多余空格（不得命中 `[\u4e00-\u9fff。，、！？；：]\s+[\u4e00-\u9fff]`）；保留 ASR 原始句子标点：仅当 ASR 原始 final 含 `。！？` 时要求正文保留（不得剥离标点），原始 final 无句末标点时要求原始文本原样保留、不得改写/新增/剥离（2026-12-28 诊断：本地 provider=management-platform 会管 ASR 原始输出无句末标点，旧断言无条件要求 `。！？` 属断言过严）；格式细则与原始 final 完整性由 TC-MI-011 专项验收
- 转写段带说话人标注：段文本以 `显示名(用户ID): ` 前缀开头（显示名与括号内 ID 来自 ASR 消息的 fromUserName/fromUserId），同一人连续发言保持在同一段，不同人说话自动另起新段落（由 TC-MI-008 多人场景专项验证）
- 各转写段内没有 <br> 换行标签、不含换行符（换行仅通过不同说话人分段 `<p>` 实现）
- 滚动条跟随文字自动吸底：处于底部时（内容超过容器高度后）新文字到达继续保持 scrollHeight - (scrollTop + clientHeight) ≤ 40px，最新文字在可视区域内（手动上滚暂停/滚回底部恢复由 TC-MI-010 专项验收）

**状态**: ✅ 通过（2026-12-28 按 ASR 原始输出是否含句末标点条件断言并复测全量通过；2026-12-26 第三轮 PR #52 部署后 13/13 全量复测通过：中文片段无多余空格、保留 ASR 句子标点、段落带「显示名(用户ID): 」说话人标注、底部状态自动吸底）

---

### TC-MI-003: 再点底部会议纪要按钮关闭面板并停止语音转写与会中总结

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 房主已打开会议纪要面板且语音转写、会中总结均已启动 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-003
- 操作步骤: 再点底部工具栏会议纪要按钮关面板，然后使用同一按钮重新打开

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-003"
- 再点底部会议纪要按钮后右侧纪要面板立即关闭（1s 内不可见），随后 30s 内服务端 GET /api/insights/minutes/status 显示 transcription_enabled=false 且 summarization_enabled=false
- 重新点工具栏图标能再次打开面板并恢复 transcription_enabled=true、summarization_enabled=true

**状态**: ✅ 通过（2026-12-26 三方 PR #43/#44/#45 + 通知避让 #46 + 双弹窗去重 #47 合入并完成本地 deploy/dev 部署后实测通过：工具栏再点与右上角关闭图标两条路径均立即关闭面板并在后台停止语音转写与会中总结；修复前 7/7 红色复现证据见 mi-evidence-red/mi-results.json，绿色证据见 mi-evidence-green/）

---

### TC-MI-004: 会中周期总结生成真实可折叠卡片：按时间插入文字流、多张保留不替换、独立折叠展开

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 房主开面板启动转写与会中总结，持续注入循环中文语音，并通过正式 session 接口设置 15 秒短周期加速验收（生产默认仍为 300 秒/5 分钟） |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-004
- 操作步骤: 调用 POST /api/insights/minutes/session {action:"start_summary", interval_seconds:15}，等待并读取 GET /api/insights/minutes/summary-cards 与页面卡片 DOM

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-004"
- 后端每周期基于真实转写文字调用 LLM 文本总结生成非空总结卡片（GET summary-cards 返回至少 2 张卡片，每张 text 非空且为真实中文总结内容，不是假数据/报错）
- 面板内容区出现 ≥2 张 [data-minutes-summary-card] 卡片，卡片与转写文字流同处一个内容流中按时间顺序插入（第 1 张在 DOM 顺序上早于第 2 张）
- 第 2 张新卡片到达时第 1 张卡片仍在 DOM 中且文本内容完全不变（不是新卡片替换旧卡片），所有卡片持续保留
- 每张卡片可独立折叠/展开：点击第 1 张卡片折叠按钮后其正文收起（aria-expanded=false）而第 2 张不受影响，再次点击可展开恢复

**状态**: ✅ 通过（2026-12-26 第三轮 PR #50/#51/#52 部署后 13/13 全量复测通过：15 秒短周期真实生成 ≥2 张百炼文本 LLM 总结卡（UI 2 张保留不替换、按序插入、独立折叠展开）；VAD 900ms 后使用含自然停顿的测试语音样本并允许 UI 渲染后二次刷新 API 卡片计数；2026-12-28 第七轮 main `89817c2f` 最终绿回归通过，证据 `artifacts/test-reports/mi-round7-20261228-1516/`；测试资产补充 UI 卡片<2 分支的截图与 `record()` 以保证失败有结构化记录）

---

### TC-MI-005: 底部页脚启动/停止会中总结图标按钮只控制会中总结，不关面板也不停语音转写

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 房主已打开会议纪要面板且语音转写与会中总结都在运行中 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-005
- 操作步骤: 点击底部页脚 button[data-minutes-summary-toggle] 停止会中总结，再点击一次重新启动会中总结

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-005"
- 初始页脚按钮为运行态 aria-label="停止会中总结"（纯图标含 tooltip 对应文案）
- 点击停止后：右侧面板保持打开不关闭，按钮迅速变为 aria-label="启动会中总结"，后端收敛后 GET /api/insights/minutes/status 返回 summarization_enabled=false 但 transcription_enabled=true（语音转写未被停止）
- 再次点击后：按钮变回 aria-label="停止会中总结"，后端 summarization_enabled=true 且 transcription_enabled=true

**状态**: ✅ 通过（2026-12-26 第三轮部署后实测通过：页脚图标只启停会中总结（停总结时面板仍开、语音转写继续，再点恢复）；2026-12-26 第四轮 PR #56 部署后复测通过：页脚可见文案「会中总结停止/启动」同样式无间隙且图标只控总结，MI 16/16 全绿）

---

### TC-MI-006: 顶部下载图标按钮下载当前面板真实转写与总结内容（非假数据）

> **历史用例，已由 `TC-R6-005` 取代。** 以下是旧版本约定，不用于现行验收。

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |
| 前置条件 | 会议纪要面板中已有真实语音转写文字（或已生成的总结卡片） |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-006
- 操作步骤: 点击顶部 button[aria-label="下载会议纪要"] 纯图标按钮，捕获浏览器下载文件并读取文本内容

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-006"
- 点击纯图标下载按钮成功触发文件下载（事件捕获到 download 且文件非空，不弹系统对话框阻塞）
- 下载文件文本包含当前面板中实际出现的转写文字片段（与面板可见转写文字吻合），且不包含「项目拆分」「VIP 权限与遗漏」等旧硬编码假数据

**状态**: ✅ 通过（2026-12-26 第三轮部署后实测通过；2026-12-26 第四轮 PR #56 部署后复测通过：下载入口迁入吸顶纪要卡标题 [data-minutes-document-download]，下载内容真实包含当前转写与小结；MI 16/16 全绿）

---

### TC-MI-008: 多人轮流说话时转写文字流带说话人标注且换人自动换段落

| 字段 | 内容 |
|------|------|
| 优先级 | P1 |
| 前置条件 | 房主与另一名参会者（guest）两人均在会议室内并开启语音（测试用合成中文语音注入），会议纪要面板已打开且语音转写运行中 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-008
- 操作步骤: 两人各自持续播放合成中文语音（ASR 会持续产出两人 final 转写），等待面板转写文字流更新后读取各 `[data-minutes-transcript]` 段落

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-008"
- 转写文字流至少出现 2 个不同说话人的段落（段首 `显示名(用户ID): ` 前缀中的显示名或用户 ID 不同）
- 同一人连续识别文本合并在其所属段落内（不被拆散到其它说话人段落），不同说话人内容分别位于独立 `<p data-minutes-transcript>` 段落中（DOM 按时间顺序排列）
- 每个转写段正文无中文片段间多余空格、无 <br>、无换行符，并保留 ASR 原始句子标点：仅当 ASR 原始 final 含 `。！？` 时要求保留；原始 final 无句末标点时要求原始文本原样保留、不得改写/新增/剥离（2026-12-28 按 management-platform ASR 原始输出修正条件断言，格式规则同 TC-MI-002）

**状态**: ✅ 通过（2026-12-28 按 ASR 原始输出是否含句末标点条件断言后复测通过；2026-12-26 第三轮 PR #52 部署后 13/13 全量复测通过：两人轮流说话检测到 2 个说话人、6 个独立分段，段格式符合中文无空格+原始标点保留+标注规则）

---

### TC-MI-007: 频繁快速点击工具栏会议纪要图标：面板即时开关不卡顿，异步收敛后后台启停状态与最后点击严格一致

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 房主已在会议室内（管理员权限） |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-007
- 操作步骤: 分别以 120ms 间隔连续点击底部工具栏会议纪要按钮 7 次（最终停在开）和 9 次（从开启态起奇数次，最终停在关），记录每次点击响应耗时，然后等待异步启停收敛并读取状态接口

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-007"
- UI 开关不被后台启停请求阻塞：连点过程中每次点击后 aria-pressed/面板可见性即按点击严格交替翻转、无漏点（点击主线程无 5s 级 await 卡顿），整轮连点耗时无异常拉长
- 连点 7 次停在「开」后，异步收敛（≤30s）且状态稳定，后端 transcription_enabled=true 且 summarization_enabled=true
- 从开启态再连点 9 次停在「关」后，面板立即关闭，异步收敛（≤30s）且状态稳定，后端 transcription_enabled=false 且 summarization_enabled=false（不会因工作线程乱序回跳到开）

**状态**: ✅ 通过（2026-12-26 三方 PR #43/#44/#45 + 通知避让 #46 + 双弹窗去重 #47 合入并完成本地 deploy/dev 部署后实测通过：连点 7/9 次 UI 均即时响应无阻塞，异步收敛后状态与最后点击完全一致；修复前 7/7 红色复现证据见 mi-evidence-red/mi-results.json，绿色证据见 mi-evidence-green/）

---

### TC-MI-009: 页脚「字幕开/关」Switch 仅控制本机字幕与字幕历史显隐（不控后台逻辑）；「会中总结启动/停止」同样式无空格

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 deploy/dev 运行；临时房主账号建快速会议进房并注入循环合成中文语音；会议纪要面板已打开且转写与会中总结均运行中、实时字幕已显示 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-009
- 操作步骤: 点击工具栏会议纪要图标打开面板，等待实时字幕出现；读取页脚字幕组/会中总结组标签与状态文字、位置间隙与计算样式；点击页脚字幕 Switch 关闭再开启，检查本机实时字幕/字幕历史/`.speechService` 显隐、面板与服务端状态（GET /api/insights/minutes/status）及关闭显示期间会议纪要转写文字是否继续增长

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-009"
- 页脚两组文字均为同样式且不用空格/间隙隔开（标签与状态文字 color/font-weight/font-size 相同、水平间隙 ≤2px、textContent 连续无空白）：字幕组显示 `字幕开` 或 `字幕关`；会中总结组运行中显示 `会中总结停止`、停止时显示 `会中总结启动`；标签分别为 `字幕`、`会中总结`；测试契约属性 `data-minutes-transcription-label` / `data-minutes-transcription-status` / `data-minutes-summary-label` / `data-minutes-summary-status`
- 「字幕」为 Switch 控件（`data-minutes-transcription-toggle`，`role="switch"` 或 checkbox，`aria-checked` 绑定本机字幕显示开关），初始为开；现有会中总结纯图标按钮 `button[data-minutes-summary-toggle]` 保留（按钮内无文字、图标不变、`aria-label="停止会中总结"`）
- 点击字幕 Switch 关闭：UI 4s 内切为关；纪要面板保持打开；**后台状态保持 `transcription_enabled=true` 且 `summarization_enabled=true`（不得调用停止转写接口，不控制后台逻辑）**；本机实时字幕 `.sub-title` 不可见、左侧「字幕历史」图标按钮不可见、`.speechService` 不可见；关闭显示期间会议纪要转写文字仍继续增长（后台转写未停）
- 再次点击字幕 Switch 开启：UI 切回开；本机左侧字幕历史按钮与实时字幕恢复显示；后台状态仍为 `transcription_enabled=true` 且 `summarization_enabled=true`

**状态**: ✅ 通过（2026-12-26 第四轮前端 PR #56 合入并本地部署后 MI 16/16 复测通过：页脚文案「字幕开/关」「会中总结停止/启动」同样式无间隙无空格，字幕 Switch（data-minutes-transcription-toggle）仅显隐本机实时字幕/字幕历史/.speechService，面板不关、后台 transcription_enabled=true 且 summarization_enabled=true、纪要文字流继续增长；绿色证据 `docs/test/reports/mi-evidence-final-green/mi-results.json`，红色证据 `docs/test/reports/mi-evidence-fourth-red/TC-MI-009.json`）

---

### TC-MI-010: 内容区手动滚动后停止自动吸底，滚回底部后恢复跟随文字滚动

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 会议纪要面板已打开、语音转写运行中并持续注入合成中文语音；内容区已产生可滚动溢出 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-010
- 操作步骤: 面板打开后固定内容区高度 120px 等待新转写文字产生 >80px 溢出；先滚到底部，再用真实鼠标滚轮向上滚动离开底部；保持语音输入等待新的 ASR final 转写到达，记录 scrollTop/距底部；随后滚回底部，再等待新转写到达

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-010"
- 用户手动向上滚动离开底部后，新转写文字到达时滚动条保持用户当前位置不动（scrollTop 变化 ≤8px，距底部仍 ≥40px），不再自动拉回底部
- 用户把滚动条滚回底部后，新转写文字到达时恢复自动吸底跟随（距底部保持 ≤40px 且 scrollTop 随内容增长）
- 面板初始打开/位于底部时仍正常吸底（TC-MI-002 覆盖）

**状态**: ✅ 通过（2026-12-26 第三轮修复 PR #52 部署后实测通过：手动上滚后新转写到达 scrollTop 保持不动、距底保持 >40px，滚回底部后新文字到达恢复吸底跟随；红色复现证据 `docs/test/reports/mi-evidence-third-red/TC-MI-010.json`，绿色证据 `docs/test/reports/mi-evidence-third-green/mi-results.json`）

---

### TC-MI-011: 语音转写文本中文片段间无多余空格，且保留 ASR 句子标点语义连贯（实时字幕与会议纪要）

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 会议纪要面板已打开、语音转写运行中并持续注入合成中文语音；浏览器内保留 ASR 原始 final 事件文本探针 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-011
- 操作步骤: 打开面板等待至少 2 条 ASR final 且会议纪要中文 ≥10 字、实时字幕可见非空；读取 `[data-minutes-transcript]` 段正文与 `.sub-title` 字幕文本，并对照浏览器探针记录的 ASR 原始 final 文本

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-011"
- 会议纪要转写正文中文片段之间不存在多余空格（不得命中 `[\u4e00-\u9fff。，、！？；：]\s+[\u4e00-\u9fff]`）
- 会议纪要转写正文保留 ASR 原始句子标点：仅当 ASR 原始 final 含 `。！？` 时要求正文保留（不得剥离标点）；原始 final 无句末标点时要求原始文本原样保留、不得改写/新增/剥离（2026-12-28 诊断：management-platform ASR 原始输出无句末标点，旧断言无条件要求 `。！？` 属断言过严）
- 实时字幕 `.sub-title` 中文句子/片段之间不存在多余空格（不得命中 `[\u4e00-\u9fff。，、！？；：]\s+[\u4e00-\u9fff]`）；仅当 ASR 原始 final 含 `。！？` 时要求字幕保留句末标点
- 每条 ASR 原始 final 文本在会议纪要或实时字幕中以去空白后的完整子串保留（文字与已有标点未被改写/剥离）
- 说明（test-bot 分析结论）：空格根因在前端拼接（`useLiveCaptions.ts`/`liveSubtitle.tsx`/`minutesPanelSlice.ts` 硬插空格）与会议纪要剥离标点；语义碎片化另由后端 `bailian/asr_stream.go` `server_vad.silence_duration_ms=400` 导致，需前后端共同整改（详见新时间戳测试报告）

**状态**: ✅ 通过（2026-12-28 按 ASR 原始输出是否含句末标点条件断言并校验原始 final 完整保留后复测通过；诊断证据 `artifacts/test-reports/mi011-diagnosis/diagnosis.json` 显示当前 provider=management-platform 原始 final 无 `。！？` 且原始文本完整保留；2026-12-26 第三轮证据 `docs/test/reports/mi-evidence-third-green/mi-results.json`）

---

### TC-MI-012: 打开左侧字幕历史时中间实时字幕保持在底部原位置不跑顶且不遮挡历史弹层

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 会议纪要面板已打开、语音转写运行中、页面底部实时字幕 `.sub-title` 正在显示非空文字 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-012
- 操作步骤: 记录打开前 `.sub-title` 可视框位置；点击左下角「字幕历史」图标按钮打开 `.SpeechHistory`，等待动画结束后测量 `.sub-title` 位置、与历史弹层重叠面积；关闭历史后再次测量

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-012"
- 打开字幕历史后实时字幕仍挂载可见非空，位置保持在底部原位（top 位移 ≤40px，垂直中心位于视口下半区，不得跑到屏幕上半区）
- 实时字幕与左侧 `.SpeechHistory` 弹层几何不重叠（重叠面积 0）
- 关闭字幕历史后实时字幕可见非空且位置仍与打开前一致（top 位移 ≤40px）

**状态**: ✅ 通过（2026-12-26 第三轮修复 PR #52 部署后实测通过：打开字幕历史时实时字幕 top 753→753px 保持底部原位、与历史弹层不重叠，关闭后位置不变；红色复现证据 `docs/test/reports/mi-evidence-third-red/TC-MI-012.json`，绿色证据 `docs/test/reports/mi-evidence-third-green/mi-results.json`）

---

### TC-MI-013: 点击会中总结卡片折叠时标题行位置不跳动（内容向上收缩，点击目标不位移）

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 会议纪要面板已打开、转写运行中；通过 session 接口启动 15s 短周期总结并等待至少 1 张总结卡片渲染；内容区固定高度 420px 产生可滚动溢出 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-013
- 操作步骤: 暂停合成语音等待内容稳定，滚动内容区使展开态总结卡片标题行位于可视区；记录卡片标题行 `button[aria-expanded]`、卡片外框、内容区滚动位置与底 padding，点击折叠等待 600ms 记录；再点击展开等待 600ms 记录并检查与相邻内容无覆盖；再次等待超过 1500ms 锚定窗口后检查临时底部补偿是否清理、吸底距离是否恢复 ≤40px

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-013"
- 点击后卡片 `aria-expanded` 变为 false，正文收起、卡片高度明显收缩（收缩 ≥10px）
- 卡片标题行视口位置保持原位（top 位移 ≤6px，鼠标点击目标不跳动），卡片底边向上收缩（不得整卡向下滚动跳动）
- 再次点击展开后 `aria-expanded` 变为 true、卡片高度明显展开（≥10px）、标题行 top 位移 ≤6px 且卡片与相邻内容/其他卡片无覆盖（无几何重叠）
- 锚定窗口（1500ms）结束后临时底部补偿 padding 恢复为原值，吸底跟随恢复（距内容底部 ≤40px）
- 即使面板处于自动吸底状态，折叠操作也不得触发整页滚到底部导致点击目标位移

**状态**: ✅ 通过（2026-12-28 PR #70 已合入 main `295fb44` 并完成最终确认：折叠 600ms 标题行 dy=0.0px、高度 186→46px；展开 600ms dy=0.0px、高度 46→186px 且与相邻内容无覆盖；锚定窗口后 padding 恢复 16px、距底 0.0px；证据 `artifacts/test-reports/mi-merged-295fb44-013/`、`mi-merged-295fb44/`、`mi-merged-295fb44-003-retry/`。此前 PR #70 分支 `a96e507` 验证通过：`mi-pr70-013/`、`mi-pr70-full-2/`、`round6-pr70-005/`；2026-12-26 第三轮证据 `docs/test/reports/mi-evidence-third-green/mi-results.json`）

---

### TC-MI-014: 会议纪要开启并正常结束后，会议历史列表可下载真实会议纪要（含小结与转写内容）

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 临时房主账号建快速会议进房（注入合成语音）；打开会议纪要面板并启动 15s 短周期总结，等待至少 1 条转写中文与 1 张小结卡片生成 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-014
- 操作步骤: 调用签名接口 `/auth/room/endRoom` 正常结束会议；用临时房主账号登录门户 API 轮询 `GET /api/v1/meetings/history`；调用 `GET /api/v1/meetings/:roomId/minutes-download`；再用真实浏览器登录 `#/home` 切到「会议历史」，点击该会议卡片的下载会议纪要按钮并读取下载文件

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-014"
- 会议正常结束后 45s 内 `GET /api/v1/meetings/history` 中出现该会议且 `status="ended"`、`has_minutes=true`（已持久化会议纪要，可下载）
- `GET /api/v1/meetings/:roomId/minutes-download` 返回 HTTP 200 且 `{status:true, content:"..."}`，`content` 为非空 Markdown 会议纪要，包含「会议纪要」标题、该会议真实转写中文片段与真实小结卡片正文片段（不得为空/假数据）
- 首页 `#/home` 会议历史列表该会议卡片显示下载会议纪要按钮（`[data-history-minutes-download]` 或 `aria-label="下载会议纪要"`），点击触发浏览器下载 `.md` 文件，文件内容同样包含「会议纪要」标题、真实转写片段与小结片段
- 说明：后端需在会议结束流程（`OnAfterRoomEnded` 清理 `minutesRoom` 之前）持久化完整会议纪要（含全部小结与转写），并保持 `has_minutes` 与下载接口权限/属主校验

**状态**: ✅ 通过（2026-12-26 第四轮后端 PR #55 + 前端 PR #56 部署后通过：会议正常结束后历史项 status=ended 且 has_minutes=true；`GET /api/v1/meetings/:roomId/minutes-download` 返回 HTTP 200 `{status:true,content}` 含会议纪要/真实转写/`## 小结` 片段；首页会议历史卡片显示 `[data-history-minutes-download]` 下载按钮并真实触发下载 .md 文件且与 API 内容一致；绿色证据 `docs/test/reports/mi-evidence-final-green/mi-results.json`，红色证据 `docs/test/reports/mi-evidence-fourth-red/TC-MI-014.json`；2026-12-28 第七轮 main `89817c2f` 最终绿回归通过，证据 `artifacts/test-reports/mi-round7-20261228-1516/`；断言由「面板合并段前 6 字」改为校验下载文件包含「完整转写」章节与页面捕获的全部真实 final 文本，避免把分行 Markdown 误判为缺转写）

---

### TC-MI-015: 多人会议主持人静音后其他参会者发言，语音转写仍持续输出文字

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 房主创建快速会议进房；房主点击底部麦克风按钮静音（aria-label 变为「取消麦克风静音」）；随后访客携带循环合成中文语音加入同一房间（或已在房间）；打开会议纪要面板启停房间级转写 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-015
- 操作步骤: 主持人静音后访客入会并发言；点击工具栏会议纪要图标开启转写后，持续观察会议纪要文字流中访客说话人分段文字是否持续输出，并核对实时字幕 `.sub-title` 可见中文文字

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-015"
- 主持人静音状态下，访客发言 60s 内会议纪要文字流出现访客说话人（显示名含「静音访客」）的新转写中文文字并持续增长；实时字幕 `.sub-title` 可见中文文字
- 说明：主人第四轮反馈该场景「语音转义功能失效、没有文字输出」；test-bot 当前用合成语音按两轮顺序（访客先入会/静音后入会）自动化复测均通过，本用例作为回归保护并要求 backend-bot 用真实多端/静音流程进一步核查（含 legacy 转录和翻译路径、静音/取消静音与 mute-all 组合）

**状态**: ✅ 通过（2026-12-26 第四轮最终全量 MI 16/16 复测通过：主持人静音后访客入会发言，会议纪要文字流检测到访客分段且实时字幕可见中文；backend-bot 同时修复 sendMuteState 旧轨误投递竞态并补单测；合成语音自动化未复现主人真实设备失败，仍建议按 backend 交付步骤做双设备复测）

---

### TC-MI-016: 右侧会议纪要栏顶部吸顶可折叠「会议纪要」卡片（内容随会议更新、展开高度受限不遮转写、标题下载完整纪要）

> **历史用例，已由 `TC-R6-005` 取代。** 现行产品要求移除该吸顶卡片；普通小结卡片和历史纪要下载仍保留。

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 会议纪要面板已打开、转写运行中并启动 15s 短周期总结；等待至少 1 条转写中文与 1 张小结卡片生成 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-016
- 操作步骤: 打开面板与 15s 短周期总结；读取顶部 `[data-minutes-document-card]` 卡片的标题/折叠按钮/下载按钮/正文 `[data-minutes-document-content]`；核对正文包含当前转写与小结片段、展开高度、强制内容区 360px 滚动后的吸顶位置、30s 内正文随新转写增长、折叠/展开切换，以及点击标题下载按钮导出文件内容

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-016"
- 右侧会议纪要栏顶部存在吸顶可折叠卡片 `[data-minutes-document-card]`，标题显示「会议纪要」，含 `button[aria-expanded]` 折叠按钮与 `[data-minutes-document-download]` 下载按钮
- 卡片正文 `[data-minutes-document-content]` 为会议纪要全部内容：包含当前真实转写中文片段与当前小结卡片正文片段；正文随会议持续更新（等待新转写到达后正文长度增长/内容变化）
- 卡片展开高度受限（≤200px，内部可滚动），不遮挡下方语音转写内容（内容区存在超过卡片高度的可滚动内容）
- 滚动内容区后卡片保持吸顶（滚动前后卡片 top 位移 ≤12px 且位于内容区顶部附近）
- 点击卡片标题折叠按钮后正文收起（`aria-expanded=false`、高度明显变小），再次点击恢复展开；点击标题下载按钮触发下载 `.md` 文件，内容包含「会议纪要」标题、当前转写片段与当前小结片段

**状态**: ✅ 通过（2026-12-26 第四轮前端 PR #56 部署后通过：顶部 `[data-minutes-document-card]` 吸顶可折叠卡默认展开约 162px（≤200px）、折叠 48px，正文 `[data-minutes-document-content]` 实时组合全部转写与全部小结、含真实转写/小结片段并随会议增长，滚动内容区后卡片吸顶不动，点击 `[data-minutes-document-download]` 下载完整 .md（284~346 字符）含「会议纪要」/转写/小结；绿色证据 `docs/test/reports/mi-evidence-final-green/mi-results.json`，红色证据 `docs/test/reports/mi-evidence-fourth-red/TC-MI-016.json`）

---

### TC-MI-017: 选择会议纪要服务方案「会管服务」后会议纪要功能可用（真实转写与会中总结正常生成）

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 本地 `deploy/dev` 健康；系统设置 `meeting_notes_config` 已配置 `management-platform` 的 `platformUrl`（ASR WebSocket URL）与 `summaryUrl`（会议总结 URL）（以及可选 `minutesUrl`）；测试前读取完整 DB 配置快照并在 `finally` 恢复；临时房主账号建快速会议并注入合成中文语音 |

**请求**:
- 方法: SCRIPT
- 命令: node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-017
- 操作步骤: 将本地 `meeting_notes_config` 设置为 `enabled=true, provider="management-platform"`（保留已配置 URL）；房主进房、点击工具栏会议纪要图标打开面板；轮询 `GET /api/insights/minutes/status` 等待 `transcription_enabled=true && summarization_enabled=true && running=true`；等待面板/实时字幕出现真实中文转写；通过 `POST /api/insights/minutes/session` `{action:"start_summary", interval_seconds:15}` 启动短周期总结并等待含中文的小结卡片；检查页面无错误提示

**预期**:
- 退出码: 0
- 输出包含: "[PASS] TC-MI-017"
- 选择「会管服务」后会议纪要启动不再失败（无 503/`management-platform provider not yet implemented`/`meeting summarization credentials unavailable`/`bailian provider requires api_key`），45s 内 `GET /api/insights/minutes/status` 返回 `transcription_enabled=true`、`summarization_enabled=true`、`running=true`
- 通过会管服务 `platformUrl`（ASR WebSocket）完成真实语音转写：60s 内面板出现 ≥8 个中文字符的真实转写文字（无需百炼凭据）
- 通过会管服务 `summaryUrl`（POST `{meetingId:<int>, windowIndex:<int≥1>, text}` 返回 `{code:0,summary}`；外部实测接口延迟约数秒至 23s）在 120s 内生成 ≥1 张含中文正文的小结卡片，页面 Markdown 正常渲染
- 测试结束恢复原 `meeting_notes_config` 快照，不影响后续百炼回归

**状态**: ✅ 通过（2026-12-26 第五轮后端 PR #61 `d9c4c037` 合入并本地重建 api+caddy 后实测通过：`enabled=true, provider=management-platform` 下打开会议纪要面板，状态 `running=true, transcription_enabled=true, summarization_enabled=true`；经会管服务 `platformUrl` ASR WebSocket 输出真实中文转写 10~12 字；经会管 `summaryUrl` 生成含中文正文的小结卡片 1 张；无 provider not implemented/credentials unavailable/bailian api_key 错误；MI 17/17 全绿；修复前红色证据 `docs/test/reports/mi-evidence-round5-red/mi-results.json`，绿色证据 `docs/test/reports/mi-evidence-round5-green/mi-results.json`）

---

## 十六、第六轮反馈本地浏览器回归 (R6)

运行全部：`node docs/test/verify-round-six.mjs`。单跑：`node docs/test/verify-round-six.mjs --case TC-R6-005`。所有用例均可按编号单跑，`--out-dir` 默认 `artifacts/test-reports/round6-latest`。退出码 `0` 表示选中用例全部通过，`1` 表示有失败或清理异常，`2` 表示只有未验证或参数错误。JSON 分开记录已失败断言和待验证子项；截图遮蔽会议标题、会议号及密码/验证码输入。仅访问回环可达的 `deploy/dev`，复用现有实例。

| 编号 | 优先级 | 操作与预期 |
| --- | --- | --- |
| `TC-R6-001` | P0 | 管理员在 `#/home` 快速会议入口左侧看到 32×32 纯图标编辑按钮（`aria-label`/Tooltip「编辑会议主题」，与入口垂直居中）。点击打开「编辑会议主题」弹窗：预填本次待创建主题、输入框 `maxlength=200`、trim 后非空、留空/仅空格提示「请输入会议主题」；打开、校验、取消、遮罩、Esc、确认均不得发起 `POST /api/v1/meetings/quick`；取消/遮罩/Esc 保留原待创建主题；确认仅更新本次待创建主题（不写历史、无 PATCH 改名）；随后点击快速会议才以该主题请求 `{title}` 创建房间，入会标题与会议历史列表标题均为本次主题，历史行无编辑入口。管理员密码只取 `TEST_ADMIN_PASSWORD`；未设置使用 `smoke-portal.registerViaUi` 注册仅本地提权的临时账号。 |
| `TC-R6-002` | P0 | 底部「会议纪要」按钮为唯一切换入口，标题栏无关闭 X。会议纪要初始关与初始开各走一遍共享屏幕、成员、白板、投票、更多选择（含菜单操作），操作自身生效且不改变纪要开关；初始开时保持纪要宽度、滚动位置及转写/总结运行。桌面端投票侧栏与会议纪要可同时并排显示；成员与投票等非纪要侧栏保持互斥，切换非纪要侧栏不改变纪要开关。共享以合成画布选源，不捕获真实桌面，仍经本地 LiveKit 发布和停止。 |
| `TC-R6-003` | P1 | 顶栏会议号胶囊左侧为 32×32 纯图标复制按钮（`aria-label`/Tooltip 精确「复制会议号」）；点击后真实剪贴板为去空格的 9 位会议号，成功显示顶部浮层 Message「会议号已复制」并自动消失；模拟复制失败显示「复制失败，请手动复制」。主题切换按钮仅月亮/太阳图标，无可见「深色／浅色」文字，浅色/深色下 `aria-label` 分别为「切换为深色主题」/「切换为浅色主题」，两态可切换且图标随主题更换。 |
| `TC-R6-004` | P1 | 按 UI-20261226-05 四类可复现场景核对 Tooltip 顶层可见、不被 footer/顶栏/侧栏滚动容器裁切及不被遮挡：底栏「显示转录设置」在 `1440×900`/`1024×640` × 浅/深主题；底栏成员按钮（纪要开/关）；纪要侧栏会中总结启停按钮（侧栏 `overflow-hidden`）；顶栏复制会议号/连接质量说明。对可见提示检查视口边界、祖先 overflow 裁切、多个像素命中点及不遮挡触发元素并截图；原图未送达，不推断与用户原图同一控件。 |
| `TC-R6-005` | P0 | 房主/房间管理员打开纪要：标题栏保留 44×44 纯图标「下载会议纪要」按钮（`aria-label`/Tooltip 精确，无关闭 X）；普通在线参会者进入纪要侧栏时标题栏仅显示「会议纪要」，不渲染 `[data-minutes-header-download]`（无占位、无禁用态、无 Tooltip 锚点、无可聚焦控件），内容区转写流与「小结」卡片正常显示。正文不渲染 `[data-minutes-document-card]`/`[data-minutes-document-content]` 等旧吸顶可折叠卡，仅转写流与可折叠小结。无转写时前端提示「暂无语音转写，无法生成会议总结」且不发起生成请求，直接调用接口返回 409。第一段语音生成阶段小结后停止阶段总结、保留转写，再播放第二段直至 ASR final，确认第二段尚未进入阶段小结。点击标题栏下载以房间 token 调用 `POST /api/insights/minutes/meeting-summary`，生成中按钮禁用/显示进行中且重复点击不产生第二次请求，同房生成中并发请求返回 429；随后下载 `.md`，文件涵盖两段语义（含末尾尚未进入阶段小结的 final），不是原始转写全文或阶段小结合集。浏览器拦截 429/502/504 时显示可重试反馈、无下载且按钮恢复，重试可重新发起并下载。历史纪要下载继续由 `TC-MI-014` 独立覆盖。 |

**状态**：✅ TC-R6-001~005 全部通过（2026-12-28，main `589a6fa` 构建 `index.xvVhS-zr.js`；TC-R6-005 在 `artifacts/test-reports/round6-green-589a6fa-005/` 含主持人/房间管理员与普通在线参会者双视角证据；会中角色动态变化后的下载图标实时重判未单独构造场景，见报告未验证说明；2026-12-28 第七轮 main `89817c2f` 回归：`TC-R6-001` 新口径 + `002/003/004/005` 剩余有效项 **5 / 5 全部通过**，证据 `artifacts/test-reports/r6-round7-20261228-1501/`，`TC-R6-001` 已适配新首页 4 个快捷入口布局）

> **第七轮口径取代说明（2026-12-28）**：`TC-R6-001` 的 `#/home` 快速会议入口左侧编辑图标与建房前主题编辑已被 Owner 第七轮反馈要求移除，改由 `TC-R7-001`（会中顶栏标题编辑）与 `TC-R7-002`（`#/home` 无编辑入口、点击快速会议直接按默认主题建房）取代；`docs/test/verify-round-six.mjs` 中 `TC-R6-001` 保留可复跑能力，但断言已更新为第七轮新口径，不再与历史断言冲突。`TC-R6-005` 的下载交互、权限门禁、生成中防重复与 429/502/504 重试断言继续有效；其下载文档标题（`# 会议纪要`）与长会议多段多话题整场覆盖完整性由 `TC-R7-003`/`TC-R7-004` 取代并扩展。

---

## 十七、第七轮反馈本地浏览器回归 (R7)

运行全部：`node docs/test/verify-round-seven.mjs`。单跑：`node docs/test/verify-round-seven.mjs --case TC-R7-004`。`--out-dir` 默认 `artifacts/test-reports/round7-latest`。退出码 `0` 表示选中用例全部通过，`1` 表示有失败断言或清理异常，`2` 表示只有未验证子项或参数错误。JSON（`round7-results.json`，含失败断言与未验证子项分开记录）和截图均脱敏（遮蔽会议标题、会议号及密码/验证码输入）；仅访问回环可达的 `deploy/dev`，复用现有实例。绝不结束或修改真实房间 `077688461` / `014254317`，不打印/写入 token、密码、密钥，不保存他人完整转写或模型原始输出。

| 编号 | 优先级 | 操作与预期 |
| --- | --- | --- |
| `TC-R7-001` | P0 | 会中顶栏标题编辑（UI v1.13 / UI-20261228-01 / 画板 26）：临时房主入会后，`#main-header` 内 `.header-title` 左侧同一行存在 32×32 纯图标编辑按钮（含 pencil 图标、无可见文字，`aria-label`/Tooltip 精确「编辑会议主题」，与标题垂直居中且间距约 8px、不超出顶栏）；仅主持人（房主）/房间管理员渲染。普通在线参会者（`is_admin=false` 经 `/auth/room/getJoinToken` 加入）完全不渲染该入口：标题左侧无按钮/占位/禁用态/可聚焦控件、无 Tooltip 锚点与文案；保存后在线普通参会者顶栏通过房间元数据广播同步更新为新标题且仍无编辑入口。点击编辑图标打开「编辑会议主题」弹窗：仅保留标题 `编辑会议主题`、字段 `会议主题`、输入框与 `取消`/`保存` 两个可见按钮；**无右上角关闭 X（`aria-label=关闭/Close` 可见控件数为 0，关闭仅由取消/遮罩/Esc 提供）**；**输入框无 placeholder（属性为空/不存在）**；无两行多余说明文字（「修改本次主题；取消或关闭保留原主题，确认后需点击「快速会议」才创建房间。」与「仅用于本次待创建会议，最多 200 个字符；留空时提示请输入会议主题。」）；预填当前会议主题、`maxlength=200`、trim 非空，留空/仅空格提交显示「请输入会议主题」、保持弹窗并保留输入聚焦。未修改直接关闭（取消；或直接点击保存但 trim 后与当前主题一致）不请求接口、不提示、不保存；取消/遮罩/Esc 关闭且保留原主题、重开回显原主题，期间零主题更新请求。保存中 `保存` 按钮禁用并显示 `保存中…`，重复点击不产生第二次请求；成功关闭弹窗、顶栏标题即时更新、顶部 Message「会议主题已更新」、会议历史 API/门户会议历史页面/`pnm_room_info.room_title`/`pnm_scheduled_meetings.title` 同步持久化；后端契约为 `POST /api/room/updateTitle`（房间 raw token 直传 `Authorization`，不带 `Bearer`，body `{title}`，成功 200 `{status:true, room_id, title}`；400 `room_title_empty` / `room_title_too_long`（>200 字符）；403 `room_title_forbidden`），验证空标题/超 200 字符返回对应 400 且标题不变，普通参会者调用返回 403 `room_title_forbidden` 且标题不变；保存失败（拦截 500）保留弹窗与输入、输入框下方提示「会议主题更新失败，请重试」、顶栏与在线参会者标题均保持原值，取消可关闭，再次保存重试可成功更新并持久化。角色变化实时重判（移交主持人/授予或取消房间管理员、弹窗打开期间失权关闭弹窗）当前无稳定黑盒入口，按未验证记录在证据 JSON 与报告中。 |
| `TC-R7-002` | P0 | `#/home` 快速会议恢复：管理员进入 `#/home` 后，快速会议入口左侧无「编辑会议主题」图标/入口，快速会议格子内仅快速会议按钮本身；点击快速会议不弹出建房前主题对话框，直接以一次 `POST /api/v1/meetings/quick`（请求未携带非默认标题）创建房间并成功入会；入会顶栏标题与会议历史记录均为默认标题（`<username> 的快速会议`），顶栏会议号与创建结果一致。管理员密码只取 `TEST_ADMIN_PASSWORD`；未设置使用 `smoke-portal.registerViaUi` 注册仅本地 DB 提权的临时账号，结束后清理临时账号/房间/预定行。 |
| `TC-R7-003` | P0 | 下载会议纪要标题：临时房主创建真实语音测试会议并打开会议纪要面板，等待真实 ASR final 与面板转写后点击标题栏「下载会议纪要」；下载 `.md` 首个一级标题必须精确为 `# 会议纪要`（首行亦为 `# 会议纪要`），不得为 `# 会议转写内容整理` 或 `# 会议总结`。 |
| `TC-R7-004` | P0 | 下载整场总结完整性 + 真实案例诊断：真实语音会议按时段播放 5 段明显不同话题（早期消防演练 → 降噪耳机/鸡腿擀面 → 徐哥中版文件 → 平台修改回归 → 最晚 ISO27001 审核/机房设备清单/投票助手），每段之间保留静音时间间隔；先启动周期小结并在早期话题生成阶段小结后停止阶段小结、保留转写，再继续后段话题直至全部定稿。点击下载时：浏览器侧已收到最早与最晚话题 final，服务端 DB 该测试房存在最晚话题已定稿条目；下载 `.md` 首行/一级标题为 `# 会议纪要`，内容同时覆盖最早与最晚关键话题语义，既不是全部原始 final 拼接也不是仅前段阶段小结合集。同时只读采集真实案例 `077688461`（sid `85d01fd3-9426-4801-a651-aa799d3272f7`，room_table_id 637）与 URL token 指向的 `014254317` 的 DB 统计（final 数、时间范围、时间间隔、话题计数、`window_end`/`accepted_seq`、纪要完成状态）、脱敏日志摘要（`05:52:49Z` management-platform 阶段总结 HTTP 500 等）与配置（provider/URL，不含密钥）写入 `round7-owner-case-diagnosis.json`；按需以全量转写在内存中探测配置的 `minutesUrl`（meetingId=637）是否覆盖后段议题，只写状态/关键词布尔与耗时，不落盘转写或原始响应。 |

**状态**：✅ 最终绿回归通过（2026-12-28 main `89817c2f505f52e2a18447fd76c541b8bd19169c`，已含 UI #71 `45cc68d`、前端 #72 `52754f2`、弹窗精修 #74 `de62daa`、后端 #73/#75；重建前端 `dist` `index.Ck7zSQ5i.js` 并 recreate api/caddy 至 healthy 后）：**TC-R7-001~004 全量 4 / 4 通过，0 失败，0 未验证**，证据 `artifacts/test-reports/round7-green-20261228-1456/`（详见 `docs/test/reports/test-report-20261228-1524.md`）。基线红证据保留：`artifacts/test-reports/round7-baseline-20261228-1435/`、`round7-baseline-20261228-1430/`，详见 `docs/test/reports/test-report-20261228-1429.md`。角色变化实时重判因无稳定在线角色切换入口未验证（已记录证据 `roleChangeRecheck`）。

> **第七轮最终口径同步（2026-12-28，UI v1.13 / 交互 v1.13，PR #71 `45cc68d`）**：`TC-R7-001~004` 断言按 UI v1.13 与 `POST /api/room/updateTitle` 契约固化：① 会中顶栏编辑图标仅主持人（房主）/房间管理员渲染，普通在线参会者完全不渲染（无占位/禁用态/Tooltip/可聚焦控件）；② 弹窗仅保留标题/字段/输入框/取消/保存，无两行说明、无右上角关闭 X、输入框无 placeholder，预填当前主题、`maxlength=200`、留空提示「请输入会议主题」并保留输入聚焦；取消/遮罩/Esc 不保存不请求，未修改直接关闭（含未修改点保存）不请求不提示，保存中禁用防重复；成功顶栏与会议历史标题同步并持久化 + Message「会议主题已更新」；失败保留弹窗与输入并提示「会议主题更新失败，请重试」，可重试或取消；接口 `POST /api/room/updateTitle` 使用房间 raw token，成功 200 `{status:true, room_id, title}`，400 `room_title_empty`/`room_title_too_long`，403 `room_title_forbidden`；③ `#/home` 快速会议无编辑图标、无会前弹窗，点击即按默认标题建房；④ 下载 `.md` 一级标题固定 `# 会议纪要`，长会议多段多话题下载覆盖最早与最晚已定稿话题。角色变化实时重判因夹具无稳定在线角色切换入口，按未验证记录。

---

## 十八、第八轮反馈本地浏览器回归 (R8)

运行全部：`node docs/test/verify-round-eight.mjs`。单跑：`node docs/test/verify-round-eight.mjs --case TC-R8-001`。`--out-dir` 默认 `artifacts/test-reports/round8-latest`。退出码 `0` 表示选中用例全部通过，`1` 表示有失败断言或清理异常，`2` 表示只有未验证子项或参数错误。JSON（`round8-results.json`，失败断言与未验证子项分开）与截图均脱敏（遮蔽会议标题、会议号、密码/验证码输入）；仅访问回环可达的本地 `deploy/dev`，复用现有实例，仅使用脚本自建的临时账号/测试会议（`MI测试_r8*` 与临时普通/管理员账号）；**绝不使用现有真实会议 `077688461` / `014254317` 或生产环境**，不保存模型原始响应/他人转写，不输出 token、密码、密钥。
**UI 口径对齐**：`PR #76`（`5d9f8ba`/`f39db71`，UI-20261228-02，交互文档 v1.14 `docs/ui/meeting-suite-20261228-round8-interactions.md`，设计 `-round8-design.md`）。v1.14 取代此前历史纪要查看/预览/下载格式规格。

**Owner 第八轮统一 Markdown 口径（v1.14；UI PR #76 / 后端 PR #78 / 前端 PR #77 已合入 main `11ce6a7`）**：

```
# 会议纪要
主题：〈可核实的主题〉
时间：YYYY-MM-DD HH:mm–HH:mm
参会：姓名（角色）

## 讨论要点：
## ✅ 决议：
## 📌 待办：
【】事项｜负责人｜YYYY-MM-DD
## ⚠️ 待跟进疑问：
## 📅 下次会议：
时间：〈已确认的时间〉
议题：〈已确认的议题〉
```

- 顺序固定：主题 → 时间 → 参会 → **讨论要点** → ✅ 决议 → 📌 待办 → ⚠️ 待跟进疑问 → 📅 下次会议（两个入口一致）。
- 「讨论要点」只记录尚未形成决议或待办且有据可查的关键讨论；「决议」只记录明确结论，未决讨论不得误写为已选决议/已决议（例：讨论了方案甲/乙但未选定 → 只入讨论要点，不列入决议）。
- 「📌 待办」每项一行，保留三列位置：`【】事项｜负责人｜YYYY-MM-DD`；未知负责人或日期用「未记录」；其他缺失字段可留空或「未记录」；无已确认内容的段落保留标题，不编造内容。
- 参会人角色仅用可信记录，缺角色时仅输出已知姓名；进行中会议不把计划结束时间或生成时刻当实际结束时间，跨日补日期；下次会议时间/议题分别按已确认信息填写，不从讨论中推定。
- 下载权限与状态（v1.14）：会中标题栏与 `#/home` 历史均 44×44 图标（`aria-label`/Tooltip 精确「下载会议纪要」）；仅主持人（房主）/房间管理员显示，普通在线参会者不渲染/不占位/无 Tooltip/不可聚焦；角色变化即时重判、权限撤回收起入口，服务端同样校验。处理中仅禁用当前按钮并显示进度（会中「正在生成会议纪要…」，历史「正在准备下载…」），防重复触发，完成后恢复。无转写：会中提示「暂无可用转写，无法生成会议纪要」，历史明知无纪要则隐藏；列表状态过期且服务端确认无纪要时提示「暂无会议纪要」并刷新可用性；均不下载空文件。失败：提示「会议纪要下载失败，请重试」，恢复按钮，不生成空文件或旧格式文件。旧数据：使用可核实存量信息输出同一模板、保留可确认字段、缺失字段不编造，不得下载旧版格式冒充新版；无法形成有效纪要按无纪要处理。
- 范围边界：历史仅门户 `#/home` 会议历史移除「查看会议纪要」图标、预览、预览内下载和专用查看触发路径；**独立 `AdminHistoryPage` 与录像下载不变**（后续关联回归继续覆盖）。

**基线阶段待对齐项（均已在 main `11ce6a7` 合入后关闭；实际 provider 语义质量/百炼严格解析未证实范围见 `test-report-20261228-*`）**：
1. 会中/历史两个入口统一 v1.14 模板（含新增 `讨论要点` 与固定字段顺序）；当前基线均未实现。
2. 历史下载当前走 `renderMinutesMarkdown` 旧档案（`# 会议纪要` + `## 小结`（有小结卡时）+ `## 完整转写（UTC）`），需后端统一为第八轮模板；且需把存量旧档案以可核实内容转换为同模板、缺失字段不编造（`TC-R8-003` 以本测试房受控旧档案数据验证）。
3. `#/home` 历史当前仍渲染「查看会议纪要」图标与 `MinutesDetailDialog` 预览（`TC-R8-002` 基线失败），需前端仅保留下载并移除预览；独立 `AdminHistoryPage` 查看/预览与录像下载保持不变。
4. 状态/反馈文案与行为（44×44 图标、处理中仅禁用当前按钮及进度文案、无转写/过期无纪要/失败提示、旧格式禁止）待前后端实现后按 `TC-R8-001/002/005` 验收；角色变化实时重判因无稳定在线角色切换入口按未验证记录。
5. UI/前端/后端修复 PR 合入并统一重建后，再复跑本套件与关联回归；本基线不修改源码、不提交、不合并、不覆盖已有报告。

| 编号 | 优先级 | 操作与预期 |
| --- | --- | --- |
| `TC-R8-001` | P0 | 会中右侧纪要栏标题下载 v1.14 统一 Markdown + 多段合成会议真实数据 + 44×44 权限/处理中/失败：临时房主创建测试会议并播放 5 段合成语音（早段决议：消防演练星期五下午；中段决议：降噪耳机/鸡腿擀面团购预算通过；未决讨论：上线方案甲/乙尚未选定；晚段待办：备用电池｜仓库管理员王强｜2026-12-31；未知：待办二负责人/期限未定、下次会议时间/议题暂未定）。断言：下载按钮 44×44 纯图标、`aria-label`/Tooltip「下载会议纪要」；处理中（拦截延迟）仅禁用当前下载按钮并显示「正在生成会议纪要…」、重复点击不重复请求、完成后恢复；普通在线参会者纪要标题栏仅「会议纪要」且无下载入口/占位/可聚焦控件/无 Tooltip、直接调用接口返回 403 `summary_forbidden`；点击下载 `.md` 满足统一模板与固定顺序（`# 会议纪要`；主题/时间/参会；`讨论要点` 含上线方案甲/乙且 `✅ 决议` 不将其误写为已选方案；`✅ 决议` 含早/中段决议；`📌 待办` 每条【】事项｜负责人｜YYYY-MM-DD，已知负责人（王强/仓库管理员）行期限应为严格 `2026-12-31` 或按严格校验写「未记录/待定」（真实 noisy ASR 下管理平台 provider 是否输出严格日期属语义能力，分别记录）；未知不编造不出现未确认日期；`⚠️ 待跟进疑问`；`📅 下次会议` 未知时留空/待定/未记录且不编造日期/时间/星期）；不得为旧格式/旧档案 `## 完整转写`/`## 小结 (` 或原始转写拼接；拦截 502 时提示「会议纪要下载失败，请重试」、不下载文件、按钮恢复。 |
| `TC-R8-002` | P0 | `#/home` 会议历史仅保留下载并移除查看与预览 + 历史下载 v1.14 行为：临时房主真实多段合成会议结束且 `has_minutes=true` 后登录门户会议历史。断言：历史卡片下载按钮为 44×44 图标、`aria-label`/Tooltip「下载会议纪要」，处理中（拦截延迟）仅禁用当前按钮并显示「正在准备下载…」、重复点击不重复请求、完成后恢复；点击真实下载 `.md` 且内容满足 v1.14 统一模板/顺序/讨论要点/决议/待办/未知不编造；**不渲染**「查看会议纪要」图标/按钮/可聚焦控件/文案/Tooltip，点击卡片或下载不打开任何纪要预览/详情弹窗（`MinutesDetailDialog`）；拦截 502 时提示「会议纪要下载失败，请重试」、不下载、按钮恢复；非属主普通用户看不到该会议历史且直接调用历史下载接口被拒绝（403/404）；独立 `AdminHistoryPage`（临时管理员 `#/manager?section=history`）仍保留其查看入口与预览弹窗不变（录像下载为既有独立能力，不在本次移除范围，后续关联回归覆盖）。 |
| `TC-R8-003` | P0 | 历史下载统一 Markdown + 异步/旧档案缓存/仅阶段卡片（PR #78 已合入）：多段合成会议（同 `TC-R8-001` 5 段）结束后断言历史列表 `minutes_status`（none/generating/ready/unavailable）与 `has_minutes === (minutes_status === "ready")` 一致；自然/受控 generating 状态下载 409 `minutes_generating`（`code`/`error` 同值、`msg=会议纪要正在生成中，请稍后重试`、`Retry-After: 5`）；ready 后下载 v1.14 统一模板/顺序/讨论要点/决议/待办/未知不编造。随后删除本测试房 entries 并写入受控旧档案（`## 小结` + `## 完整转写（UTC）`，含消防演练决议、备用电池｜仓库管理员王强｜2026-12-31、张三/李四），断言 fallback 按需转换为统一模板且保留可核实主题/时间/参会人/早段决议/已知负责人与严格期限 `2026-12-31`、未知字段不编造；原 `pnm_meeting_minutes.content` 前后完全不变；独立缓存 `minutes_content/minutes_status=ready/minutes_format=2` 写入且二次下载内容一致。最后改为仅阶段小结卡片归档（无 final、无完整转写）：历史 `minutes_status=none/has_minutes=false`，下载 404 `{code:minutes_not_found,error:minutes_not_found,msg:暂无会议纪要}`。清理仅作用于本测试房。 |
| `TC-R8-004` | P0 | 统一 Markdown 未知信息不编造专项：另一场 4 段合成会议（早段决议：消防演练星期五下午；已知待办：备用电池｜仓库管理员王强｜2026-12-31；部分未知待办：培训安排｜小李｜完成时间未定；全未知待办：这个问题｜负责人与完成时间均未定；**全程未提及下次会议**）。会中下载断言：v1.14 统一模板/顺序（讨论要点章节保留可空）；早段决议入 `✅ 决议`；已知待办含王强/仓库管理员，期限按严格校验为 `2026-12-31` 或 `未记录/待定`；完成时间未知待办不得编造日期且带未知标识（待定/未确定/未记录等）；负责人/期限全未知待办不得编造人名/日期；`📅 下次会议` 章节存在但留空/未提及/未记录/待定，不编造时间、日期、星期或议题；待办不得出现未确认日期；记录 `providerContract`（会管 summary→讨论要点、risks 不映射、下次会议未记录；百炼严格解析未切换 provider 黑盒未验证）。 |
| `TC-R8-005` | P0 | 下载状态与权限（v1.14）：临时房主创建无语音合成会议并打开纪要面板（无 ASR 定稿）。断言：点击会中标题栏下载至多发起 1 次请求（可经 409 `no_transcript` 再由前端提示）、不下载文件、提示「暂无可用转写，无法生成会议纪要」、按钮恢复；直接调用接口返回 409 `no_transcript`。结束会议后历史记录 `minutes_status=none/has_minutes=false`、直接下载返回 404 `{code:minutes_not_found,error:minutes_not_found,msg:暂无会议纪要}`；门户历史卡片不显示下载入口（明知无纪要隐藏，不下载空文件）。注入列表状态过期（`has_minutes=true/minutes_status=ready`）后历史卡片显示下载入口，点击由服务端确认无纪要（404）：提示「暂无会议纪要」并刷新可用性（入口隐藏），不下载空文件。 |

> **PR #78（fb14e74，已随 `7017975` 合入 main `11ce6a7`）契约核对与测试增量补充**：对照 `docs/backend/meeting-summary.md` 补充并验收：
> - `TC-R8-003`：历史列表 `minutes_status`（none/generating/ready/unavailable）与 `has_minutes === (minutes_status === "ready")` 一致性；新归档异步 generating 期间下载 409 `minutes_generating`（响应同时含 `code`/`error` 同值、`msg=会议纪要正在生成中，请稍后重试`、`Retry-After: 5`）；以本测试房受控数据验证强制 generating 409；旧档案在 entries 缺失时按 `## 完整转写（UTC）` fallback 按需转换为统一模板、原 `pnm_meeting_minutes.content` 保持不变、独立缓存 `minutes_content/minutes_status=ready/minutes_format=2` 写入且二次下载命中一致；仅阶段小结卡片归档（无 final、无完整转写）历史项 `minutes_status=none/has_minutes=false`，下载返回 404 `{code:minutes_not_found,error:minutes_not_found,msg:暂无会议纪要}`；错误响应 `code` 与 `error` 同值。
> - `TC-R8-001/003/004`：按当前 provider 条件断言会管字段缺口——`minutes.summary` 归一化进 `讨论要点`、`decisions`→`✅ 决议`、`todos`→`📌 待办`；`risks` **不映射** `⚠️ 待跟进疑问`（该栏仅 `未记录`）；`下次会议` 始终 `时间：未记录/议题：未记录`；provider title 不作为主题/H1（主题来自房间/历史真实记录）。`TC-R8-005` 增加无纪要历史下载 404 `minutes_not_found` 错误形状断言。
> - **百炼严格 JSON 解析**：属后端 provider 契约（PR #78 `ParseMeetingMinutesExtraction` 严格对象/未知字段/类型/尾随数据/代码围栏拒绝，失败 502 不落旧/空文件）。当前本地 `meeting_notes_config.provider=management-platform`，本轮不切换真实系统设置，黑盒仅记录 `bailianStrictParsing.verifiedByBlackBox=false` 与原因（未验证范围），待百炼环境或后端单测覆盖。
> - **合成 fixture 能证明 vs 未证实范围**：能证明——多段合成 TTS→ASR 定稿进入下载、模板结构/顺序/字段映射/未记录占位/讨论要点与决议分栏/待办三列、未知不编造、权限/状态文案/409/404/缓存/旧档案 fallback 等契约；**不能证明**——真实嘈杂长会议/多说话人下管理平台或百炼 provider 的语义抽取准确性/召回率、真实历史旧档案转换的语义质量、真实模型是否遗漏或改写议题（仅验证受控合成数据与结构契约，未访问真实会议）。实测还观察到：真实管理平台 provider 对 noisy ASR 的日期期限返回非严格格式，后端按 PR #78 严格校验落为「未记录」；对重复合成音频的相邻小结窗口曾返回相同文本（MI-004 记录为 provider 语义，不判卡片替换）。

> **关联旧用例口径（R6/R7/MI 已按第八轮调整测试资产，仅测试资产）**：
> - `TC-R6-001` 已由 `TC-R7-001/002` 取代；`TC-R6-005` 标题/长会议完整性由 `TC-R7-003/004` 扩展，下载格式由 `TC-R8-001/003` 取代；其无转写提示已改为 v1.14「暂无可用转写，无法生成会议纪要」，允许至多 1 次请求取得 409 `no_transcript` 后再提示；保留 44×44/权限/处理中防重复/429/502/504 重试等关联断言。
> - `TC-MI-014` 旧口径断言「完整转写」章节/原始转写片段/小结片段已被 R8 取代，测试资产更新为：等待 `minutes_status=ready/has_minutes=true`，下载文件须为统一模板/固定顺序/无旧 `完整转写`/`小结` 章节/非原始转写拼接（真实历史下载与旧断言口径明确记录）。
> - `TC-R7-003`（一级标题固定 `# 会议纪要`）与 `TC-R7-004`（长会议早/晚话题覆盖、非原始转写）仍有效，未修改旧断言，在 main `11ce6a7` 上复跑通过。
> - `TC-MI-004`：相邻周期卡片在重复合成音频下可能由 provider 返回相同文本；测试不再以文本相同直接判「替换」，改由卡片数≥2、首卡文本稳定、时间顺序与独立折叠证明保留两张卡片，重复文本仅记录为 provider 语义输出（属未证实的真实模型质量范围）。

**状态（main `11ce6a7` 合入验收，2026-12-28 18:24 CST）**：✅ `TC-R8-001~005` **5/5 通过**（`artifacts/test-reports/round8-green-20261228-1814/`），`TC-R7-001~004` **4/4 通过**（`r7-round8-20261228-1757/`），`TC-R6-001~005` **5/5 通过**（`r6-round8-20261228-1801/`），`MI` 全量 14/15（`mi-round8-20261228-1804/`，`TC-MI-004` 首次因 provider 相邻窗口文本相同，调整测侧断言后单跑通过 `mi-round8-20261228-1804-004/`；`TC-MI-014` 已按 R8 统一模板通过）。本地验证：前端 `dist` 重建（`index.D9jV3Uua.js`/`portal.BbY2ZFl3.js`），`plugnmeet-api`+`caddy` 重建 healthy/healthCheck 200；MySQL（MariaDB 12.3 兼容）AutoMigrate 新增 `minutes_status/minutes_error/minutes_content/minutes_format/minutes_generated_at/minutes_status_at` 列，NATS `pnm-meeting-minutes-jobs` stream/consumer 创建；清理后本轮临时账号/预定/运行中测试房/纪要转写行均为 0，真实房间 `077688461`/`014254317` 未触碰，系统设置保持 `enabled=true/provider=management-platform`；报告 `docs/test/reports/test-report-20261228-1824.md`，未提交/未合并/未部署服务器、未改产品源码；百炼严格解析与真实 provider 语义质量未由合成 fixture 证明（详见报告第四节）。

---

## 十九、系统设置凭证 DI 密钥修复与安全重新录入 (CRED)

**故障现象（v0.3.10 / tenxun-175，2026-12-28 04:50 UTC 纪要失败）**：`failed to read meeting notes runtime config: cipher: message authentication failed`。本地不访问生产即可复现：后台保存的会议纪要凭据由管理后台控制器使用的 `ProductAdminSystemSettingsModel` 加密，而 `InsightsModel`/`JanitorModel` 运行时手动构造的 model 用 `Client.Secret` 解密，GCM 认证失败。

**DI 根因**：
- `upstream/plugnmeet-server/main.go` 将配置路径作为裸字符串注入 fx：`fx.Supply(*configFile)`（形如 `/config.yaml`）；
- `upstream/plugnmeet-server/pkg/app/fx_app.go` 的 `ModelModule` 直接 `fx.Provide(systemsettingservice.NewProductAdminSystemSettingsModel)`；
- 修复前构造函数签名为 `NewProductAdminSystemSettingsModel(db *gorm.DB, secretKey string, logger *logrus.Logger)`，fx 将唯一提供的 `string` 依赖（配置文件路径）注入为 `secretKey`——后台设置保存/解密使用配置路径作为 AES-256-GCM 密钥；
- `pkg/models/insights.go`、`pkg/models/janitor_insights.go`、`pkg/models/room_create.go` 手动构造时显式传入 `appConfig.Client.Secret`；同一份密文在后台保存后被运行时用不同密钥解密，GCM 返回 `cipher: message authentication failed`。也解释了为何仅后台保存的凭证（Bailian ASR/LLM Key、SMTP 密码等）受影响。
- 修复后构造函数接收 `*config.AppConfig` 并统一取 `Client.Secret`；`fx.Provide` 直接注入 `*config.AppConfig`（不再消费裸 string），三处手动调用点统一传入 `appConfig`/`m.app`；`fx.Supply(*configFile)` 仅保留给 `provideAppConfig` 读取配置路径。

**已有凭据的安全重新保存/迁移策略（不破解/不绕过）**：
- 修复后旧错误密钥密文无法也不能用 `Client.Secret` 解密；**不尝试**使用配置路径、猜测密钥、绕过 GCM 或自动改写旧密文。`GetSettings` 仅用当前 `Client.Secret` 校验存量密文，返回 `smtp.passwordNeedsReentry`、`bailian.asrApiKeyNeedsReentry`、`bailian.llmApiKeyNeedsReentry`、`management-platform.apiKeyNeedsReentry`（只返回布尔与 configured 状态，绝不返回明文/密文）；
- 运行时解密失败统一包装 `ErrSecretNeedsReentry`（可操作提示“re-enter and save it in admin system settings”），SMTP 测试邮件错误映射 `CREDENTIALS_NEED_REENTRY`；
- 管理后台系统设置页在对应密码/密钥字段显示「已保存的凭证无法用当前服务器密钥解密，请重新输入后保存。」，管理员在真实浏览器中重新输入（可从既有密钥管理系统取回或轮换）并保存后，后端用 `Client.Secret` 重新加密、覆盖该字段并清除该字段 `needsReentry`；未重新录入的字段（包括其他 provider/SMTP）旧密文原样保留、互不影响；
- 重新保存逻辑不再依赖“是否看起来像 base64”跳过加密：补丁显式提供非空且不同于旧值的密钥一律按明文加密（即使明文本身是合法 base64）；空字段保留旧值；回传旧密文原值不重复加密；
- 此前用正确 `Client.Secret` 保存的存量凭据无需重新录入（`needsReentry=false`，自动继续可用）。

**测试资产与回归**：
- 新增 Go 单元/回归：`upstream/plugnmeet-server/pkg/services/systemsettings/model_test.go`
  - `TestSystemSettingsModelDIUsesClientSecret`：用 fx 复现 `fx.Supply("/config.yaml")` + `*config.AppConfig` provider + `fx.Provide(NewProductAdminSystemSettingsModel)`，断言模型使用 `Client.Secret` 而非配置路径；保存后密文可用 `Client.Secret` 解密、用配置路径解密失败；`GetMeetingNotesRuntimeConfig` 返回明文；`GetSettings` `needsReentry=false`。
  - `TestLegacyCredentialsNeedReentryAndCanBeSafelyReSaved`：以旧错误密钥加密合成旧凭据，断言 `GetSettings` 仅返回配置/needReentry 布尔、不泄露密文明文；运行时错误 `ErrSecretNeedsReentry`；重新录入 base64 形态明文也被正确加密；未重录字段旧密文逐字节不变；重录后运行时解密成功。
  - `TestSMTPSavedCredentialUsesClientSecretAndLegacyNeedsReentry`：本地 loopback 模拟 SMTP 连接，验证新密码使用 `Client.Secret` 加密、旧密码标记 reentry、只改服务器不重加密旧密文、重新录入清除标记。
  - `TestManagementPlatformLegacyApiKeyCanBeReentered`：管理平台 API Key 同样检测/重录/运行时解密。
  - 更新 `pkg/systemsettings/sanitize/sanitize_test.go` 断言 needsReentry 字段暴露且不泄露密文明文。
- 新增浏览器黑盒测试资产：`docs/test/verify-settings-credential-reentry-ui.mjs`（`TC-CRED-001`）
  - 仅本地 deploy/dev；以合成旧密钥密文（旧 DI 错误密钥 `/config.yaml` 加密的哑值，不使用/不读取真实凭据）写入本地 `pnm_system_settings` 临时快照并在 `finally` 精确恢复；
  - 真实浏览器注册并登录临时 admin → `#/manager?section=settings`：断言百炼 ASR/LLM 与 SMTP 字段显示重新录入警告；API `needsReentry=true`；页面/API 无密文明文；
  - 通过浏览器输入合成新凭据并自动保存：断言仅对应字段 `needsReentry` 清除、其他字段警告保留；刷新后标志持久清除、密码框不回显、页面/API 无明文；数据库密文已替换且不含明文/旧密文；最后恢复原设置快照并清理临时管理员。
  - 命令：`node docs/test/verify-settings-credential-reentry-ui.mjs --out-dir artifacts/test-reports/cred-reentry-20261229-1301`。
- 关联前端回归：`pnpm lint:typecheck`、`pnpm run build`、admin settings vitest（`AdminSystemSettingsPage.test.ts`/`MeetingNotesSettings.test.ts`/`systemSettings.test.ts` 16/16）与既有 `TC-AM-010` 复跑通过；`TC-AM-010` 证据 `artifacts/test-reports/am-cred-regression-20261229-1301/`。

**状态**：✅ 本地回归完成并提交至独立分支 PR（未合并/未部署生产/未输出凭据）：Go 定向回归与关联包测试全部通过；浏览器 `TC-CRED-001` 通过（证据 `artifacts/test-reports/cred-reentry-20261229-1301/`，含截图与脱敏 JSON），设置快照已精确恢复、临时 admin 已清理。生产落地见报告 `docs/test/reports/test-report-20261229-1301.md`。

---

## 二十、首页会议列表标签页 URL 同步 (NAV)

### TC-NAV-001: 首页切换「预定会议 / 会议历史」同步规范 hash，刷新/深链可恢复当前标签

| 字段 | 内容 |
|------|------|
| 优先级 | P2 |

**请求**:
- 方法: SCRIPT
- 命令: `cd upstream/plugnmeet-client && corepack pnpm test src/portal/__tests__/route.test.ts src/portal/__tests__/homeTabNavigation.test.ts`
- 操作步骤: 以 jsdom 挂载 `HomePage`（stub `apiRequest` 返回空会议列表），在 `#/home` 点击「会议历史」→ 断言 hash、选中态与空态 → 点击「预定会议」→ 断言恢复；再分别以 `#/home?tab=history&view=minutes`、`#/home?foo=tab=history` 初始挂载并派发 `hashchange` 验证深链与严格解析

**预期**:
- 退出码: 0
- 输出包含: `Test Files  2 passed (2)` 与 `Tests  15 passed (15)`
- 在 `#/home` 点击「会议历史」后 `window.location.hash` 变为 `#/home?tab=history`，显示「暂无会议历史」且该 tab `aria-selected="true"`；点击「预定会议」后 hash 变为 `#/home`，显示「暂无预定会议」
- 切换标签不额外请求 `/api/v1/meetings/*`（请求次数仍为挂载时的 2 次）
- 初始 `#/home?tab=history&view=minutes` 显示会议历史；点击当前标签后规范化为 `#/home?tab=history`
- `getHomeTab` 严格解析：`#/home?tab=history`、`#/home?tab=history&view=minutes` → `history`；`#/home`、`#/home?tab=other`、`#/home?tab=historyx`、`#/home?foo=tab=history`、空 hash → `scheduled`；`getHomeTabHash('history') === '#/home?tab=history'`、`getHomeTabHash('scheduled') === '#/home'`
- 外部 `hashchange` 到 `#/home?tab=history` / `#/home?tab=scheduled` 时标签与列表内容同步切换

**状态**: ✅ 通过（2026-12-29 D4 演练本地执行：定向 2 文件/15 项与全量 90 文件/924 项 Vitest 通过；`pnpm lint`、`pnpm run build`、根 `npm test` 89 项、四个 `verify-*`、`git diff --check` 均通过；本地 Docker 未运行，未跑浏览器 smoke，报告见 `docs/test/reports/test-report-20261229-1410-home-tab-url-sync.md`）

---

## 二十一、百炼实时语音识别首帧协议回归（ASR）

### TC-ASR-001: 百炼 `session.update` 请求契约及 pre-ready 1007

**优先级**：P0。故障基线：SZMeet v0.3.11 连接成功后，`session.update(language="zh")` 立即被关闭，原因 `1007 invalid payload data: parse parameters failed`；四次连接尝试均失败。

- **命令**：`node docs/test/verify-bailian-asr-session.mjs --case TC-ASR-001 [--out-dir 目录]`。日志默认写入 `artifacts/test-reports/bailian-asr-latest/`。Go 测试通过 overlay 加载，使用回环 WebSocket、合成配置、无音频，无需 Docker 或百炼凭据。退出 `0` 表示本地断言通过；`1` 表示测试失败；`2` 表示参数或进程启动错误。
- **步骤及预期**：捕获真实 Go adapter 的首个 `session.update`，验证事件包络、`pcm`、整数 `16000`、嵌套 `language=zh` 和合法 VAD。按客户端事件文档的字段验证时，模拟 `session.updated` 后客户端应发出 `session_started`。第二个 mock 加入“要求 `session.modalities=["text"]`”假设：缺省时返回真实 WebSocket 1007 帧，客户端应在 ready 前发出 `error` 和 `session_stopped`。对照仅在 mock 的验证输入中补 `modalities`，其他字段不变，应收到 `session.updated` 并进入 ready。
- **真实链路对照**：在现有 deploy/dev 已使用百炼时，直接复跑 `TC-R6-005`，核对 ASR 日志中的有效模型、脱敏端点、`session.created`/`session.updated`、转写定稿以及小结、Markdown 下载。若实际日志走会管服务，只能验证产品流程，不能验证百炼。
- **状态**：2026-12-30，本地三组协议 mock 断言通过；真实 deploy/dev 的同类百炼请求也收到 `session.updated`，转写、小结和下载通过。线上仅修正模型配置后的观察窗口记录到 1 次 `session.updated`、0 次参数解析错误，用户确认网页功能恢复。mock 的 1007 用于验证客户端错误处理。

---

## 二十二、MariaDB 字符排序规则与 FK 回归 (COLL)

运行全部：`node docs/test/verify-mariadb-collation-regression.mjs`；单跑：`node docs/test/verify-mariadb-collation-regression.mjs --case TC-COLL-001`（或 `TC-COLL-002`/`TC-COLL-003`）；`--out-dir` 默认 `artifacts/test-reports/coll-latest`。退出码 `0` 全通过、`1` 有失败、`2` 参数错误/本地环境不可用或只有未验证项。仅访问本地 deploy/dev；JSON 脱敏并保留截图；仅使用自建临时用户/合成语音测试会议/临时 probe 数据库，`finally` 清理自建数据。

**故障与口径**：MariaDB 12.3 数据库默认 `utf8mb4_uca1400_ai_ci` 与 install.sql 的 `utf8mb4_unicode_ci` 混用时，跨表 JOIN 会报 MariaDB Error 1267（`illegal mix of collations`）。
- 历史会议列表原故障：`pnm_scheduled_meetings.room_id` 与 `pnm_recordings.room_id`、`pnm_room_artifacts.room_id` 的 JOIN/EXISTS；
- 会后归档/历史纪要原故障：`pnm_room_info.sid` 与 `pnm_meeting_minutes.room_sid` 的 JOIN；
- `pnm_recordings.room_sid` 指向 `pnm_room_info.sid` 的 FK 必须保留；
- **不把生产手工 ALTER 当作永久修复**：本套件同时校验当前库 schema/真实接口、install.sql 的显式 collation/FK（本地临时 uca1400 库实化验证全新安装）与应用启动 AutoMigrate 对产品表（scheduled/meeting_minutes/entries）的排序规则对齐；并记录 AutoMigrate 不会自动转换既有错误 collation 的房间表，因此巡检验证当前兼容 + 全新安装永久定义。

| 编号 | 优先级 | 操作与预期 |
| --- | --- | --- |
| `TC-COLL-001` | P0 | 历史会议列表排序规则 JOIN：临时用户+测试会议插入 `pnm_recordings`/`pnm_room_artifacts` 真实记录；校验相关表/列均为 `utf8mb4_unicode_ci`；执行 recordings/room_artifacts 的 EXISTS/JOIN 与 recordings↔room_info FK JOIN SQL 探针；调用真实 `GET /api/v1/meetings/history` 断言 HTTP 200 且 `has_recording=true`、`has_summary=true`；真实浏览器门户「会议历史」显示该测试会议及「已录制」并截图；清理自建行/账号并核对残留 0。 |
| `TC-COLL-002` | P0 | 会后归档/历史纪要下载 + FK 保留：创建临时合成语音会议→打开纪要面板→播放合成语音取得 ASR final→结束会议；等待历史项 `status=ended`、`minutes_status=ready`、`has_minutes=true`；校验 room_info.sid 与 meeting_minutes.room_sid/entries.room_sid 为 `utf8mb4_unicode_ci`；执行与 `finalizeEndedMeetingMinutes` 同形的 `EXISTS (room_info.sid = meeting_minutes.room_sid)` JOIN 及直接 JOIN 探针；断言 `pnm_recordings.room_sid -> pnm_room_info.sid` FK 存在（信息模式 + SHOW CREATE）且 JOIN 探针成功；调用真实历史纪要下载接口断言 200 且含 `# 会议纪要` 统一模板章节；清理自建会议/纪要/账号并核对残留 0。 |
| `TC-COLL-003` | P0 | 永久机制与 SQL 兼容巡检：断言当前库目标表/列均为 `utf8mb4_unicode_ci`、记录库默认 collation（本地为 `utf8mb4_uca1400_ai_ci`）、当前 `pnm_recordings.room_sid` FK 存在且无孤立记录；读取仓库 `install.sql` 断言三张房间表显式声明 `COLLATE=utf8mb4_unicode_ci` 且含 room_sid FK；在本地临时 probe 数据库（显式默认 `utf8mb4_uca1400_ai_ci`）实化 install.sql 房间表 DDL 并插入合成行，验证新装表/列 unicode_ci、FK 与 recordings/artifacts JOIN 正常（finally DROP 临时库）；检查启动 `alignProductTableCollations` 覆盖 scheduled/meeting_minutes/entries（记录其不自动转换既有错误 collation 的房间表）。 |

> **与 CRED 的关系（避免重复）**：`origin/main` PR #79 已入库 `TC-CRED-001`、`docs/test/verify-settings-credential-reentry-ui.mjs`、`docs/test/config.yaml` 的 `cred` 模块及回归文档第十九节（本地工作区亦包含同范围）；本轮不重复新增 CRED 用例/脚本，只补齐 MariaDB collation/FK 的正式用例、配置模块与脚本。CRED 巡检命令：`node docs/test/verify-settings-credential-reentry-ui.mjs [--case TC-CRED-001] [--out-dir ...]`。

**以后巡检如何执行**：本地 deploy/dev 健康（db/redis/nats/api/caddy）后在仓库根目录运行全量 `node docs/test/verify-mariadb-collation-regression.mjs`，或按 `--case TC-COLL-001|TC-COLL-002|TC-COLL-003` 单跑；建议在 MariaDB/DB 镜像升级、全新安装/恢复、数据库迁移或发布前执行。查看 `mariadb-collation-results.json` 中的 `error`（Error 1267/1265）、表列 collation、FK、HTTP/下载及清理状态；只使用本地临时数据，不触碰其他工作区改动与生产数据。

**状态**：✅ 本地全量 3/3 通过，证据 `artifacts/test-reports/coll-green-20261229-1324/`（脱敏 JSON + 2 张截图）；报告 `docs/test/reports/test-report-20261229-1324.md`。本轮仅修改 docs/test 测试资产，未 commit/PR/合并/生产变更。

---

## 二十三、管理后台 RBAC 与门户/会议端优化回归 (RBAC)

来源：`docs/architecture/admin-rbac-portal-updates-20261231.md`（2026-12-31 七项需求，唯一口径）。脚本：`docs/test/verify-admin-rbac-portal-20261231.mjs`；`docs/test/config.yaml` 模块 `rbac`（`enabled: false`，纯 REST 执行器跳过）。
运行全部：`node docs/test/verify-admin-rbac-portal-20261231.mjs`；单跑：`node docs/test/verify-admin-rbac-portal-20261231.mjs --case TC-RBAC-001`（`TC-RBAC-001` ~ `TC-RBAC-008`）；`--out-dir` 默认 `artifacts/test-reports/arb-latest`。退出码 `0` 全通过、`1` 有失败、`2` 脚本异常。证据：`artifacts/test-reports/arb-latest/arb-results.json`（脱敏结构化结果）+ 分用例截图。脚本只用临时账号（`arb_` 前缀）与临时角色（`arb_role_` 前缀），`finally` 按白名单清理并调用 `cleanupAll()` 清理临时房间/用户；`TC-RBAC-006` 测试前对 `pnm_system_settings.meeting_notes_config` 做完整快照并在 `finally` 恢复；不输出密码/token/邮箱/验证码。

| 编号 | 优先级 | 操作与预期 |
| --- | --- | --- |
| `TC-RBAC-001` | P0 | 用户中文名：后台创建用户带中文名、编辑修改、用户列表/详情回显、关键字按中文名搜索、用户弹窗输入与表格/卡片展示；`GET /api/v1/auth/me` 与登录响应均含 `chineseName`；64 个汉字（rune）接受、65 个拒绝（400/校验失败）。方法 SCRIPT，截图 `TC-RBAC-001-users-chinese-name.png`。 |
| `TC-RBAC-002` | P0 | 管理后台默认落地：仅授权部分菜单的自定义角色登录后 `#/manager` 自动落到其有权限菜单中 `sort` 最小的一项；侧边栏只渲染已授权菜单（未授权菜单不出现）；无任何授权菜单的角色进入 `#/manager` 显示空状态「暂无可访问的管理菜单」且不白屏。方法 SCRIPT，截图 `TC-RBAC-002-default-landing.png`/`TC-RBAC-002-empty-state.png`。 |
| `TC-RBAC-003` | P0 | 角色 CRUD 与授权（2027-01-02 规格 `docs/architecture/user-feedback-20270102-fixes.md` §2 更新）：内置 `admin`/`user` 角色**可编辑**名称/描述/状态/`menuKeys`/`permissionCodes` 并可保存（PATCH 200 且持久化）；内置角色仍**不可删除**（DELETE 400）、`code` 只读（改 `code` 400）、角色名称唯一（重名 400）；内置 `admin` **不可停用**（`status=disabled` 400）且必须保留 `roles:read`+`roles:update`（缺失任一 400），其余菜单/权限可调整且当前管理员仍可访问 `/admin/roles`（200，不锁死）；内置 `user` 可授权菜单+权限（如 `users`/`users:read`，授权后该用户访问 `/admin/users` 200），收回后立即 403（`ResolveAccess` 统一查库、即时生效）；自定义角色（菜单树 + 操作权限勾选）创建、更新授权、停用/启用、删除成功，仍被用户引用时删除 400；权限目录接口返回菜单树与操作权限清单；用例在 `finally` 按快照恢复内置角色并校验一致、不残留共享环境修改。方法 SCRIPT，证据 `arb-results.json` 的 `TC-RBAC-003.detail.builtin`。 |
| `TC-RBAC-004` | P0 | 权限强制校验：自定义角色仅授权菜单+操作权限时，已授权菜单/操作可访问（200/成功），未授权菜单/写操作返回 403（后端强制，非仅隐藏菜单）；修改权限后无需重新登录即时生效（撤销后立即 403、授权后立即 200）；内置 admin 全部接口通过；普通 user 无任何管理权限（`/api/v1/admin/*` 均为 403/拒绝）。方法 SCRIPT，截图 `TC-RBAC-004-rbac-forbidden.png`。 |
| `TC-RBAC-005` | P0 | 系统管理页三张卡片（会议纪要服务方案 / 邮件验证码 / 对象存储 等按实现实际卡片）标题、说明、字段标签、提示文字统一左对齐：计算卡片内文本节点计算样式 `textAlign` 非 center/right，且文字左边界与卡片内容左内边距对齐（误差 ≤2px），无居中混排。方法 SCRIPT，截图 `TC-RBAC-005-left-align.png`。 |
| `TC-RBAC-006` | P0 | 会议纪要关闭：系统设置首张卡片出现第三个方案「关闭会议纪要服务」，点击卡片即 `PUT /api/v1/admin/system-settings/meeting-notes` `{provider:'off'}`，刷新后 `meetingNotes.provider=off`、`enabled=false`，其他 provider 配置保留，关闭时隐藏供应商字段；会议端进入房间（关闭状态）点击底部工具栏「会议纪要」，出现提示「会议纪要已关闭，请联系管理员」，且点击后不发任何纪要/转写/摘要类 API 请求；`finally` 恢复设置快照。方法 SCRIPT，截图 `TC-RBAC-006-settings-off-card.png`/`TC-RBAC-006-meeting-notes-off-toast.png`。 |
| `TC-RBAC-007` | P0 | 移动端共享屏幕：390×844 视口且 `navigator.mediaDevices.getDisplayMedia` 不存在（模拟不支持）时，底部工具栏共享屏幕图标仍可见（不隐藏），点击后提示「当前设备暂不支持共享屏幕，请使用电脑端」；支持屏幕捕获的桌面视口下点击共享屏幕会调用 `getDisplayMedia`（mock 拦截计数 ≥1）。方法 SCRIPT，截图 `TC-RBAC-007-mobile-screenshare.png`/`TC-RBAC-007-desktop-screenshare.png`。 |
| `TC-RBAC-008` | P1 | 验证码邮件中文模板：后端两处发送路径（`pkg/services/mailer/mailer.go`、`pkg/models/product_email_code.go`）模板主题「云会议验证码」、品牌「云会议」、站点 `szmeet.whclaw.top`、正文含「您正在使用云会议」「本次验证码为：」「验证码 10 分钟内有效。请勿将验证码泄露给他人。」「如非本人操作，请忽略本邮件。」；只读记录本地 dev 邮件 provider，不真实发信、不记录邮箱/验证码。方法 SCRIPT。 |

> 2027-01-02 更新（owner 三项反馈修复 `2e4888c` 后）：`TC-RBAC-003` 的内置角色断言按 `docs/architecture/user-feedback-20270102-fixes.md` §2 改为「可编辑/可授权/可保存（保留 code 只读、不可删除、admin 不可停用且须保留 roles:read+roles:update、user 授权/收回即时生效）」，不再断言内置只读 400；脚本在 `finally` 按快照恢复内置角色。2027-01-02 21:08 全量回归 **8/8 PASS**（`artifacts/test-reports/arb-20270102-2108/`）。

**以后巡检如何执行**：后端/前端完成七项需求并部署到本地共享 `deploy/dev` 后，在仓库根目录运行全量 `node docs/test/verify-admin-rbac-portal-20261231.mjs` 或按 `--case TC-RBAC-00x` 单跑；查看 `arb-results.json` 中每个用例 `pass`/`detail` 与截图。 节负责人：后端 RBAC/中文名/邮件/meeting-notes 相关归 `backend-bot`，管理后台 UI/会议端 UI 相关归 `frontend-bot`。

**状态**：🟢 2027-01-02 13:23 全量复测（main `3c90bc9`，dev `from_name` 已改「云会议」）：**通过 8 / 8，失败 0，未验证 0**，脚本退出码 `0`、无异常、清理成功（残留 0）。`TC-RBAC-001`~`007` 保持 PASS（含 004 权限即时生效、006 关闭纪要 toast 且零请求、007 移动端能力提示与桌面 getDisplayMedia）；`TC-RBAC-008` 复测 PASS（源码模板、共享模板、SMTP 测试邮件均符合；运行配置 `from_name=云会议`、`provider=smtp`）。最终报告：`docs/test/reports/test-report-20270102-1325-admin-rbac-portal-final.md`；证据：`artifacts/test-reports/arb-20270102-1323/`（`arb-results.json` + 11 张截图），单跑 `artifacts/test-reports/arb-20270102-1325-rbac008/`。上一版 7/8 留痕：`docs/test/reports/test-report-20270102-1318-admin-rbac-portal.md`。脚本修正：自建临时管理员/会议夹具（dev SMTP 无 dev_code）、TC-RBAC-004 去 reload、TC-RBAC-007 绑定方法 Proxy、结果整体脱敏与房间/用户清理。

---

## 二十四、用户反馈 2027-01-02（FB：验证码邮件发件人 / 内置角色可写 / 邀请链接）(FB)

来源：2027-01-02 用户在 Home Chat 明确反馈的三项问题（test-bot 自动沉淀，未改产品代码）。脚本：`docs/test/verify-user-feedback-20270102.mjs`。
运行全部：`node docs/test/verify-user-feedback-20270102.mjs`；单跑：`node docs/test/verify-user-feedback-20270102.mjs --case TC-FB-001`（`--out-dir <目录>` 自定义证据目录）。
边界：只访问本地 `deploy/dev`，原生 Chromium 校验 TLS 证书；仅本地临时 admin 测试账号（`fb_` 前缀，finally 清理），不向真实邮箱发信，不注册；不输出密码/token/邮箱原值。

| 编号 | 优先级 | 操作与预期 |
| --- | --- | --- |
| `TC-FB-001` | P0 | 验证码邮件发件人显示名称：用户收到验证码邮件发件人显示「plugNmeet」，期望「云会议」。后端注册验证码邮件以管理员保存的 `pnm_system_settings.smtp_config` 为权威来源（`product_email_code.go sendVerificationCode → GetSMTPRuntimeConfig → mailer.SendSMTPMessage`，`From: <fromName> <from>` 头）。预期：运行配置 `product_auth.email.from_name`、DB `smtp_config.fromName`、`GET /api/v1/admin/system-settings` 的 `smtp.fromName` 均为「云会议」（保存配置为空或历史值 `plugNmeet`/`会聚会议` 时回退启动配置，默认「云会议」）；管理后台「系统管理 → 邮件验证码」卡片提供可编辑的「发件人名称」字段（`id=smtp-from-name` / `name=fromName` / `aria-label=发件人名称`，回显「云会议」）。不发送真实验证码邮件。 |
| `TC-FB-002` | P0 | 权限管理页内置角色可读可写（2027-01-02 规格 §2）：内置「管理员」「普通用户」两行的「编辑角色」「配置授权」按钮可点击（`disabled=false`、无 `aria-disabled="true"`）；「配置授权」弹窗 32 个复选框全部可勾选（无 disabled）、底部有「保存」按钮、不再出现只读提示「管理员始终拥有全部菜单与操作权限，不可编辑」/「不可编辑」；**在弹窗内点「保存」（不改勾选状态）真实调用 `PATCH /api/v1/admin/roles/<id>` 返回 200 且弹窗关闭**；「编辑角色」弹窗 `#role-edit-name`/`#role-edit-description` 可编辑（内置 admin 显示「管理员角色不可停用，且需保留「查看角色」「编辑角色」权限」提示，`code` 只读）；行内删除仍禁用。后端契约（内置可编辑/不可删除/admin 不可停用且保留 `roles:read`+`roles:update`/user 授权即时生效）由 `TC-RBAC-003` 覆盖并在 `finally` 恢复快照。 |
| `TC-FB-003` | P0 | 邀请链接（已登录用户）：用临时 admin 创建运行中快速会议，新开页签访问 `portal.html#/join/<roomId>`（与 `buildMeetingLink`、`scheduleUtils.ts`、服务端 `meeting_link` 一致）。预期落到「我的会议」并自动打开「加入会议」弹窗且会议号已预填（`HomePage.tsx` `deepJoin` 逻辑）；未自动加入/未预填即 FAIL。 |
| `TC-FB-004` | P1 | 邀请链接（未登录 / 新设备 390×844 移动端视口）：访问 `portal.html#/join/<roomId>` 应展示登录页并保留目标（`#/login?redirect=%23/join/<roomId>`）；**在登录页用临时 admin 真实登录后**应回跳到 `#/join/<roomId>`、自动打开「加入会议」弹窗并预填会议号、`redirect` 参数被消费清除。旧实现登录后固定 `#/home`、丢失会议号，属 FAIL。 |
| `TC-FB-005` | P0 | Android 手机端登录后 `#/home` 看不到登出按钮、无法登出（2027-01-02 用户反馈，规格 `docs/architecture/user-feedback-20270102-mobile-logout.md`）：390×844 移动端视口（isMobile/hasTouch）用临时 admin 登录落到 `#/home`，扫描页面中可见的「登出/退出登录」入口（button/a/[role=button] 文本、aria-label、title 含 登出|退出登录 且在视口内可见）。预期移动端 `#/home` 存在可见可点的登出入口（顶栏右侧 `md:hidden`「登出」按钮，`aria-label="退出登录"`、`title="登出"`、高度 ≥44px），点击后弹出「退出登录」确认对话框（标题「退出登录」，描述「确定要退出当前账户吗？退出后需要重新登录。」，「取消」/「确认退出」）；「确认退出」调用 `logoutToLogin(false)` 回到 `#/login` 且会话 token 清除，桌面端 ≥768px 仍由 PortalRail 提供登出且移动端按钮隐藏；取消不登出。修复前（`main 6f18e66`）：`HomePage.tsx` 的 `<PortalRail className="h-dvh max-md:hidden" />` 在 `<768px` 隐藏整条侧栏（含唯一登出按钮），移动端顶栏无替代入口 → 可见候选 0、页面无「登出/退出登录」文本，FAIL。修复后（`2d96315` 同步共享 client-dist）：**PASS**（可见候选 1 个，rect 62×44 位于视口内；确认弹窗打开且文案一致；确认后 `#/login`、token 清除、登录表单可见；桌面 1280×800 实测 PortalRail 登出可见、移动端按钮 `md:hidden` 隐藏、取消后停留 `#/home`）。脚本：`docs/test/verify-user-feedback-20270102-mobile-logout.mjs`（独立脚本，单跑 `--case TC-FB-005 [--out-dir <目录>]`，证据 `fb-mobile-logout-results.json` + 截图）。 |

**以后巡检如何执行**：本地 `deploy/dev` 健康后，在仓库根目录运行全量 `node docs/test/verify-user-feedback-20270102.mjs` 或按 `--case TC-FB-001..004` 单跑；查看 `fb-results.json` 的结构化 `detail`（`failReasons` 为失败原因）与截图（`TC-FB-001-system-settings.png`、`TC-FB-002-*.png`、`TC-FB-003-invite-landing-authed.png`、`TC-FB-004-*.png`）。本批结果：2027-01-02 19:20（main `51bca74`，修复前）`TC-FB-001`/`TC-FB-002` FAIL（复现用户反馈）、`TC-FB-003`/`TC-FB-004` PASS（登录后丢失目标）；2027-01-02 20:56（main `2e4888c`，修复部署后）**4/4 PASS**（`artifacts/test-reports/fb-20270102-2056/`），报告 `docs/test/reports/test-report-20270102-2110-user-feedback-fix-rerun.md`。Android 真机局域网入会仍为「未验证（环境项：WSL2 Mirrored 端口未发布到 LAN、公网 DNS 异网段、自签证书）」，非本脚本范围。

**TC-FB-005（移动端首页登出入口）**：本地 `deploy/dev` 健康后运行 `node docs/test/verify-user-feedback-20270102-mobile-logout.mjs --case TC-FB-005 [--out-dir <目录>]`；查看 `fb-mobile-logout-results.json` 的 `detail`（`visibleLogoutCount`、`logoutDialog`、`hashAfterLogout`、`sessionCleared`）与截图（`TC-FB-005-home-mobile-before.png`、`TC-FB-005-logout-confirm-mobile.png`、`TC-FB-005-after-logout-mobile.png`）。结果：2027-01-02 21:50（`main 6f18e66`，修复前）FAIL（复现）；2027-01-02 21:57（`2d96315` 同步共享 client-dist 后）**PASS**（`artifacts/test-reports/fb-20270102-2157-mobile-logout-fix/`）；同期 TC-FB-001~004 4/4 PASS、RBAC 8/8 PASS，报告 `docs/test/reports/test-report-20270102-2202-mobile-logout-fix-rerun.md`。
