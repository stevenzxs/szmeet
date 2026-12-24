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

**状态**: ✅ 通过（2026-12-24 最终回归实测）

---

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

**状态**: ✅ 通过（2026-12-24 最终回归实测）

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

**状态**: ✅ 通过（2026-12-24 最终回归实测）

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

<!-- 扩展用例时复制上述格式，模块代码: AUTH/SETTINGS/NOTES/MEETING/ADMIN/API/UI/RTT/PB -->

