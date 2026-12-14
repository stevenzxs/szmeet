# 计划 3：会议首页、预定对话框、会议室工具栏面板与后台会议管理 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `v0.2.0` 账户体系上实现会议预定（含主持人密钥/入会密码）、用户会议首页（快捷入口 + 预定/历史标签页）、管理后台会议预定与会议历史（仅已录制会议可下载）、以及多人会议室工具栏重排与邀请/布局/聊天/参会者/会议纪要面板，交付 `v0.3.0` 完整会议工作流。

**Architecture:** 服务端在 `upstream/plugnmeet-server` 新增 `ScheduledMeeting` 产品模型与 `/api/v1/meetings/*`、`/api/v1/admin/meetings/*` 接口，复用上游 `RoomModel`、`UserModel.GetPNMJoinToken` 和 `RecordingModel.CreateTokenForDownload`；用户 Portal 扩展为左侧窄导航工作台与管理后台多页视图；会议室在保留上游 LiveKit/NATS 媒体与面板状态机的前提下，重排 `footer/index.tsx` 为“图标+文字”纵向工具栏，新增邀请弹窗、布局切换菜单与右侧会议纪要停靠面板，并复用上游 `DarkThemeSwitcher` 实现双主题。

**Tech Stack:** Go 1.27（Docker `mynaparrot/plugnmeet-server:base@sha256:0ba24849...`）、Fiber v3、GORM + MariaDB 12 / SQLite（单测）、React 19 + TypeScript + Vite 8 + Tailwind CSS v4、`@headlessui/react`、Redux Toolkit、Vitest、Playwright。

**Spec:**
- `docs/architecture/meeting-platform-architecture.md`
- `docs/frontend/meeting-web-design.md`
- `docs/architecture/upstream-extension-points.md`

## Global Constraints

- 预定对话框字段：会议主题、必填昵称（默认当前账户名）、开始日期+时间（不早于当前时间）、时长（默认 1 小时）、可选入会密码、自动生成主持人密钥（`XXXX-XXXX-XXXX-XXXX` 格式，仅创建时返回一次；凭密钥可以主持人身份进入）。
- 预定操作区分**预定**（仅保存）与**预定并加入**（保存后立即签发主持人 token 进入会议室）。
- 会议结束时间 = **预定开始时间 + 时长**；会议历史展示：会议主题、会议开始时间、结束时间、会议号。
- 管理后台侧边栏仅保留：用户管理、会议预定、会议历史（不设独立“AI 纪要”菜单）。
- 管理后台“会议预定”卡片展示：会议主题、状态、会议链接（支持复制）、会议时间、会议号；操作：进入、删除（二次确认 + 审计日志）。
- 管理后台“会议历史”操作：**查看纪要**（所有记录可见）；**下载会议录制**仅当该会议存在已发布录制文件时返回并显示，否则不显示。
- 会议室底部工具栏顺序（图标在上、文字在下）：`麦克风`、`摄像头`、`共享屏幕`、`邀请`、`参会者(N)`、`聊天`、`布局`、`电子屏`、`轮询`、`会议纪要`、`离开会议`（主持人可结束会议）；录制状态独立展示，不与 AI 转写混淆。
- 会议室支持深色（默认沉浸）与浅色主题，与 Portal 共用 `localStorage('pnm_portal_theme')`；聊天面板停靠左侧、参会者面板停靠右侧。
- Go 命令在 Docker 容器执行（`MSYS_NO_PATHCONV=1`）；前端命令在 `upstream/plugnmeet-client` 用 `corepack pnpm` 执行；修改客户端 `dist` 或 Go 代码后需重启 `plugnmeet-api` 再跑 E2E。

## Review Focus

1. **越权取消预定或下载无录制会议**：普通用户不能取消他人预定或访问 `/api/v1/admin/*`（403）；未开启录制或无录制文件的会议，`GET /api/v1/admin/meetings/:roomId/recording-download` 返回 404，前端不渲染下载按钮 → Task 3 控制器测试。
2. **会议密码与主持人密钥绕过**：设置入会密码的预定会议，错误密码加入返回 401/403；错误主持人密钥不能获得 `is_admin=true`；主持人密钥仅创建时返回一次，数据库只存哈希 → Task 1/2 测试。
3. **过期或已取消会议状态错乱**：开始时间早于当前的预定返回 400；已取消（`cancelled`）会议不能加入；已结束会议出现在历史而非“即将开始” → Task 1/2 状态迁移测试。
4. **会议室工具栏回归与面板冲突**：重排工具栏后，麦克风/摄像头开关、屏幕共享优先布局、聊天（左侧）/参会者（右侧）切换、轮询与电子屏打开均不破坏上游状态机；打开会议纪要面板时主舞台自动收缩 → Task 6 Vitest + Task 7 Playwright 验证。
5. **主题跨页一致性**：在会议室切换浅色/深色后返回 `/portal.html`，主题保持一致；邀请弹窗与布局菜单在两种主题下文字/边框对比清晰 → Task 6/7 验证。

---

### Task 1: 会议预定数据模型与预定/取消/列表 API

**Files:**
- Create: `upstream/plugnmeet-server/pkg/dbmodels/scheduled_meeting.go`
- Modify: `upstream/plugnmeet-server/pkg/services/db/db_service.go`（注册 `ScheduledMeeting`）
- Create: `upstream/plugnmeet-server/pkg/models/product_schedule.go`
- Test: `upstream/plugnmeet-server/pkg/models/product_schedule_test.go`
- Create: `upstream/plugnmeet-server/pkg/controllers/product_schedule.go`
- Modify: `upstream/plugnmeet-server/pkg/controllers/product_routes.go`、`upstream/plugnmeet-server/pkg/app/fx_app.go`、`upstream/plugnmeet-server/pkg/app/application.go`、`upstream/plugnmeet-server/pkg/app/router.go`

**Interfaces:**
- Consumes: 计划 2 `RequireProductAuth`、审计日志模式、`newProductRoomID()`。
- Produces:
  - `dbmodels.ScheduledMeeting{ID uint64, RoomID string, Title string, HostUserID uint64, HostUsername string, Nickname string, StartTime time.Time, DurationMinutes int, PasswordHash string, HostKeyHash string, Status string, CreatedAt time.Time, UpdatedAt time.Time}`（`TableName() = config.FormatDBTable("scheduled_meetings")`）
  - 状态常量：`MeetingStatusScheduled = "scheduled"`、`MeetingStatusActive = "active"`、`MeetingStatusEnded = "ended"`、`MeetingStatusCancelled = "cancelled"`
  - `models.NewProductScheduleModel(db *gorm.DB, logger *logrus.Logger) *ProductScheduleModel`
  - `(m *ProductScheduleModel) Schedule(ctx context.Context, host *dbmodels.ProductUser, in ScheduleInput) (*dbmodels.ScheduledMeeting, string, error)`（返回会议与一次性明文 `hostKey`）
  - `(m *ProductScheduleModel) ListScheduled(ctx context.Context, user *dbmodels.ProductUser, includeAll bool) ([]dbmodels.ScheduledMeeting, error)`（普通用户仅自己的；管理员 `includeAll=true` 返回全系统）
  - `(m *ProductScheduleModel) Cancel(ctx context.Context, actor *dbmodels.ProductUser, id uint64) error`（本人或管理员；写审计日志）
  - HTTP：`POST /api/v1/meetings/schedule`、`GET /api/v1/meetings/scheduled`、`DELETE /api/v1/meetings/scheduled/:id`

- [ ] **Step 1: 编写失败的预定模型测试**

断言：
1. `Schedule` 生成 9 位 `RoomID` 与 `XXXX-XXXX-XXXX-XXXX` 格式 `hostKey`，数据库只存 `HostKeyHash` 与 `PasswordHash`，不存明文。
2. `StartTime` 早于当前时间、时长 ≤0 或 >1440 分钟、空标题返回参数错误。
3. 普通用户 `ListScheduled(includeAll=false)` 只能看到自己的预定；`Cancel` 他人预定返回 403 哨兵错误；本人或管理员取消后状态变为 `cancelled` 且重复取消幂等返回错误。

- [ ] **Step 2: 运行测试确认失败**

Run: 容器内 `go test ./pkg/models/ -run TestProductSchedule -v`
Expected: FAIL（`ProductScheduleModel` 未定义）。

- [ ] **Step 3: 实现模型、迁移与控制器**

使用 `crypto/rand` 生成 16 位密钥并按 4 位分组加连字符，SHA-256 存哈希；`StartTime` 统一按 UTC 存储；控制器校验 JSON 字段并返回 `{status:true, meeting:{...}, host_key}`（`host_key` 仅此一次）。

- [ ] **Step 4: 运行测试确认通过**

Run: 容器内 `go test ./pkg/models/ -run TestProductSchedule -v && go build ./pkg/...`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add upstream/plugnmeet-server/pkg/dbmodels/scheduled_meeting.go upstream/plugnmeet-server/pkg/services/db/db_service.go upstream/plugnmeet-server/pkg/models/product_schedule* upstream/plugnmeet-server/pkg/controllers/product_schedule.go upstream/plugnmeet-server/pkg/controllers/product_routes.go upstream/plugnmeet-server/pkg/app
git commit -m "feat: add scheduled meeting model and schedule list cancel APIs"
```

---

### Task 2: 会议加入鉴权扩展（密码/主持人密钥）与我的会议历史 API

**Files:**
- Modify: `upstream/plugnmeet-server/pkg/controllers/product_meeting.go`
- Create: `upstream/plugnmeet-server/pkg/models/product_history.go`
- Test: `upstream/plugnmeet-server/pkg/models/product_history_test.go`
- Modify: `upstream/plugnmeet-server/pkg/controllers/product_routes.go`
- Test: `upstream/plugnmeet-server/pkg/controllers/product_meeting_test.go`

**Interfaces:**
- Consumes: Task 1 `ScheduledMeeting`；上游 `dbmodels.RoomInfo`（`RoomId`、`RoomTitle`、`CreationTime`、`Ended`、`IsRunning`）与 `dbmodels.Recording`（`RoomID`、`Published`、`FilePath`）。
- Produces:
  - `POST /api/v1/meetings/join` 请求体扩展为 `{room_id, nickname?, password?, host_key?}`：
    - 若房间对应预定已取消 → 400；若预定设置了 `PasswordHash` 且未提供有效 `host_key` → 校验 `password`（错误返回 403）。
    - 若 `host_key` 与 `HostKeyHash` 匹配 → 以 `is_admin=true` 签发主持人 token。
  - `GET /api/v1/meetings/history` → `{status:true, meetings:[{room_id, title, start_time, end_time, status, has_recording, has_summary}]}`（普通用户查自己主持或参会的历史，管理员查全系统；`end_time = start_time + duration`）
  - `GET /api/v1/meetings/:roomId/invite-info`（需登录且为活跃会议参与者或主持人）→ `{status:true, room_id, title, has_password, is_host, host_key?}`（`host_key` 仅创建时下发给主持人，服务端不存储明文，邀请弹窗从本次会话缓存读取）

- [ ] **Step 1: 编写失败的加入鉴权与历史查询测试**

断言：
1. 带密码预定：无密码/错误密码加入返回 403；正确密码返回 200 且 `is_admin=false`；正确 `host_key` 无需密码且 `is_admin=true`；错误 `host_key` 返回 403。
2. 已取消预定加入返回 400。
3. `GET /api/v1/meetings/history` 返回的 `end_time - start_time == duration_minutes`，且仅包含有录制文件（`Published=1` 且 `FilePath != ""`）的会议 `has_recording=true`。

- [ ] **Step 2: 运行测试确认失败**

Run: 容器内 `go test ./pkg/models/ ./pkg/controllers/ -run "TestProductHistory|TestProductJoinAuth" -v`
Expected: FAIL（`ProductHistoryModel` 未定义）。

- [ ] **Step 3: 实现历史模型与加入鉴权**

`ProductHistoryModel.ListHistory` 关联 `ScheduledMeeting`、`RoomInfo` 与 `Recording`（子查询统计已发布录制数，避免 N+1）；在 `ProductMeetingController.HandleJoinMeeting` 中接入预定校验逻辑。

- [ ] **Step 4: 运行测试确认通过**

Run: 容器内 `go test ./pkg/models/ ./pkg/controllers/ -run "TestProductHistory|TestProductJoinAuth" -v`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add upstream/plugnmeet-server/pkg/models/product_history* upstream/plugnmeet-server/pkg/controllers/product_meeting.go upstream/plugnmeet-server/pkg/controllers/product_meeting_test.go upstream/plugnmeet-server/pkg/controllers/product_routes.go
git commit -m "feat: enforce scheduled meeting password host key and add meeting history API"
```

---

### Task 3: 管理后台会议预定/历史 API 与录制下载令牌签发

**Files:**
- Create: `upstream/plugnmeet-server/pkg/controllers/product_admin_meeting.go`
- Test: `upstream/plugnmeet-server/pkg/controllers/product_admin_meeting_test.go`
- Modify: `upstream/plugnmeet-server/pkg/controllers/product_routes.go`、`upstream/plugnmeet-server/pkg/app/application.go`、`upstream/plugnmeet-server/pkg/app/router.go`、`upstream/plugnmeet-server/pkg/app/fx_app.go`

**Interfaces:**
- Consumes: Task 1/2 模型；上游 `models.RecordingModel.GetDownloadToken(*plugnmeet.GetDownloadTokenReq)`（`pkg/models/recording_token.go:26`）。
- Produces:
  - `GET /api/v1/admin/meetings/scheduled` → 全系统预定/进行中会议列表（含 `meeting_link`）
  - `DELETE /api/v1/admin/meetings/scheduled/:id` → 取消预定（若房间活跃则调用 `RoomModel.EndRoom` 结束，写审计日志）
  - `GET /api/v1/admin/meetings/history` → 全系统历史会议（含 `has_recording`、`has_summary`）
  - `GET /api/v1/admin/meetings/:roomId/recording-download` → 仅当该房间存在已发布录制文件时返回 `{status:true, download_url:"/download/recording/<token>", file_name}`；无录制返回 404 `{status:false, msg:"recording not found"}`

- [ ] **Step 1: 编写失败的管理员会议接口测试**

断言：
1. 普通用户访问上述 4 个接口均返回 403。
2. 管理员查询 `recording-download`：无录制会议返回 404；插入 `Published=1` 的 `Recording` 记录后返回 200，且 `download_url` 中的 token 可通过 `RecordingModel.VerifyRecordingToken` 解析出对应 `FilePath`。
3. 管理员删除预定后状态变为 `cancelled`，审计日志记录 `admin_cancel_meeting`。

- [ ] **Step 2: 运行测试确认失败**

Run: 容器内 `go test ./pkg/controllers/ -run TestProductAdminMeeting -v`
Expected: FAIL（`ProductAdminMeetingController` 未定义）。

- [ ] **Step 3: 实现控制器并注册路由**

通过窄接口 `productRecordingTokenIssuer`（由 `*models.RecordingModel` 实现）注入，便于单测；下载前必须校验录制归属该 `roomId` 且 `Published == 1`，禁止跨房间下载。

- [ ] **Step 4: 运行测试确认通过**

Run: 容器内 `go test ./pkg/controllers/ -run TestProductAdminMeeting -v && go build ./pkg/...`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add upstream/plugnmeet-server/pkg/controllers/product_admin_meeting* upstream/plugnmeet-server/pkg/controllers/product_routes.go upstream/plugnmeet-server/pkg/app
git commit -m "feat: add admin scheduled history meeting APIs and guarded recording download"
```

---

### Task 4: Portal 用户会议首页（窄导航 + 快捷入口 + 预定对话框 + 预定/历史标签页）

**Files:**
- Create: `upstream/plugnmeet-client/src/portal/components/ScheduleMeetingDialog.tsx`
- Create: `upstream/plugnmeet-client/src/portal/components/PortalRail.tsx`
- Modify: `upstream/plugnmeet-client/src/portal/pages/HomePage.tsx`
- Create: `upstream/plugnmeet-client/src/portal/scheduleUtils.ts`
- Test: `upstream/plugnmeet-client/src/portal/__tests__/scheduleUtils.test.ts`

**Interfaces:**
- Consumes: Task 1/2 `/api/v1/meetings/schedule|scheduled|history|quick|join`。
- Produces:
  - `scheduleUtils.ts`：`combineLocalDateTime(date: string, time: string): string`（本地日期时间转 RFC3339，非法日期抛错）、`formatMeetingTime(iso: string): string`、`buildMeetingLink(origin: string, roomId: string): string`、`canDownloadRecording(m: { has_recording: boolean; status: string }): boolean`（仅 `has_recording === true` 且状态非 `cancelled` 时为 `true`）
  - `PortalRail`：左侧窄导航（品牌、会议、历史、管理后台[仅 admin]、主题切换、登出），供 `HomePage` 与后台页复用。
  - `ScheduleMeetingDialog`：按 `docs/ui/预定会议深色.png` 实现；`onScheduled(meeting, hostKey, joinNow)` 回调；`joinNow=true` 时自动调 `/meetings/join`（携带 `host_key`）进入会议室。

- [ ] **Step 1: 编写失败的 `scheduleUtils` 测试**

断言本地日期时间转换、非法日期拒绝、跨时区格式化与会议链接拼接 `buildMeetingLink(origin, roomId)`。

- [ ] **Step 2: 运行 Vitest 确认失败**

Run: `corepack pnpm --dir upstream/plugnmeet-client run test`
Expected: FAIL（`scheduleUtils.ts` 不存在）。

- [ ] **Step 3: 实现工作台与预定对话框**

按 `docs/ui/浅色.png`/`深色.png`/`深色2.png` 布局：左侧 2×2 快捷入口（加入会议、快速会议、预定会议、会议号）+ 会议号输入框；右侧日期标题 + `预定会议`/`会议历史` 标签页；预定卡片显示主题、时间、会议号、进入/取消/复制链接；历史卡片显示主题、开始时间、结束时间（预定+时长）、会议号与查看纪要入口。

- [ ] **Step 4: 运行单测、类型检查与构建**

Run: `corepack pnpm --dir upstream/plugnmeet-client run test && corepack pnpm --dir upstream/plugnmeet-client run lint:typecheck && corepack pnpm --dir upstream/plugnmeet-client run build`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add upstream/plugnmeet-client/src/portal
git commit -m "feat: build user meeting home with schedule dialog and history tabs"
```

---

### Task 5: Portal 管理后台会议预定与会议历史页面

**Files:**
- Modify: `upstream/plugnmeet-client/src/portal/pages/AdminUsersPage.tsx`（抽取共享 `AdminLayout`）
- Create: `upstream/plugnmeet-client/src/portal/components/AdminLayout.tsx`
- Create: `upstream/plugnmeet-client/src/portal/pages/AdminScheduledPage.tsx`
- Create: `upstream/plugnmeet-client/src/portal/pages/AdminHistoryPage.tsx`
- Modify: `upstream/plugnmeet-client/src/portal/PortalApp.tsx`（新增 `#/admin/scheduled`、`#/admin/history` 路由）

**Interfaces:**
- Consumes: Task 3 管理员会议接口；Task 4 `ScheduleMeetingDialog` 与 `PortalRail`。
- Produces:
  - `AdminLayout`：220px 管理侧边栏（用户管理、会议预定、会议历史）+ 顶栏（主题切换、退出登录）+ 非管理员重定向 `#/home`。
  - `AdminScheduledPage`：卡片列表（会议主题、状态、会议链接+复制、会议时间、会议号；操作：进入、删除[二次确认]；右上角“＋ 预定新会议”）。
  - `AdminHistoryPage`：表格（会议主题、会议开始时间、结束时间[预定+时长]、会议号、录制状态；操作：查看纪要、**仅 `has_recording=true` 时显示“下载会议录制”**）。

- [ ] **Step 1: 抽取 `AdminLayout` 并接入三个后台页面**

保持 `AdminUsersPage` 现有功能不变，新增 `scheduled` 与 `history` 两个路由视图；无录制会议不发起下载请求也不渲染按钮。

- [ ] **Step 2: 运行类型检查与构建**

Run: `corepack pnpm --dir upstream/plugnmeet-client run lint:typecheck && corepack pnpm --dir upstream/plugnmeet-client run build`
Expected: PASS。

- [ ] **Step 3: Commit**

```bash
git add upstream/plugnmeet-client/src/portal
git commit -m "feat: add admin scheduled meetings and meeting history pages"
```

---

### Task 6: 多人会议室工具栏重排、邀请弹窗、布局切换与会议纪要面板（双主题）

**Files:**
- Modify: `upstream/plugnmeet-client/src/components/footer/index.tsx`
- Create: `upstream/plugnmeet-client/src/components/footer/icons/invite.tsx`
- Create: `upstream/plugnmeet-client/src/components/footer/icons/layoutMenu.tsx`
- Create: `upstream/plugnmeet-client/src/components/footer/icons/meetingMinutes.tsx`
- Create: `upstream/plugnmeet-client/src/components/footer/toolbarButton.tsx`
- Create: `upstream/plugnmeet-client/src/components/invite/index.tsx`
- Create: `upstream/plugnmeet-client/src/components/insights-ai/minutesPanel.tsx`
- Create: `upstream/plugnmeet-client/src/helpers/toolbarConfig.ts`
- Test: `upstream/plugnmeet-client/src/helpers/__tests__/toolbarConfig.test.ts`
- Modify: `upstream/plugnmeet-client/src/assets/locales/zh-CN/translation.json`、`upstream/plugnmeet-client/src/assets/locales/en/translation.json`

**Interfaces:**
- Consumes: 上游 `MicrophoneIcon`、`WebcamIcon`、`ScreenshareIcon`、`ParticipantIcon`、`ChatIcon`、`WhiteboardIcon`、`PollsIcon`、`EndMeetingButton`、`DarkThemeSwitcher`；`roomSettingsSlice`（`pinCamUserId`、`isEnabledExtendedVerticalCamView`、`isEnabledFloatSelfView`）。
- Produces:
  - `toolbarConfig.ts`：`PRODUCT_TOOLBAR_ORDER = ['mic','webcam','screenshare','invite','participants','chat','layout','whiteboard','polls','minutes','leave'] as const`；`getVisibleToolbarItems(features)` 按房间权限过滤。
  - `ToolbarButton`：统一“图标在上、文字在下”样式（含激活态/危险态/禁用态）。
  - `InviteDialog`：展示大号会议号+复制、密码状态、会议链接+复制、主持人密钥（仅主持人可见）、“复制完整邀请信息”。
  - `LayoutMenu`：切换“自适应网格 / 演讲者优先 / 缩略图侧栏 / 悬浮小窗”。
  - `MinutesPanel`：右侧停靠会议纪要面板（复用上游 `meeting-summarization` 与实时转写状态；未配置 AI 时显示明确空状态，不影响会议）。

- [ ] **Step 1: 编写失败的 `toolbarConfig` 测试**

断言顺序严格为 `mic → webcam → screenshare → invite → participants → chat → layout → whiteboard → polls → minutes → leave`；`allowChat=false` 时隐藏 `chat`；非管理员且不允许多媒体时按上游权限隐藏对应项。

- [ ] **Step 2: 运行 Vitest 确认失败**

Run: `corepack pnpm --dir upstream/plugnmeet-client run test`
Expected: FAIL（`toolbarConfig.ts` 不存在）。

- [ ] **Step 3: 实现工具栏重排、邀请弹窗、布局菜单与纪要面板**

- 复用上游图标组件的点击/状态逻辑，外层套 `ToolbarButton` 呈现图标+文字，不修改 LiveKit 媒体控制逻辑。
- 邀请弹窗通过 Task 2 的 `GET /api/v1/meetings/:roomId/invite-info` 获取会议号、标题与密码状态，主持人密钥从本次会话内存缓存读取（服务端不存储明文，不通过公开接口下发）。
- `MinutesPanel` 通过 `setActiveSidePanel` 或独立右侧面板挂载，打开时主视频区宽度自适应收缩。

- [ ] **Step 4: 运行单测、类型检查与构建**

Run: `corepack pnpm --dir upstream/plugnmeet-client run test && corepack pnpm --dir upstream/plugnmeet-client run lint:typecheck && corepack pnpm --dir upstream/plugnmeet-client run build`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add upstream/plugnmeet-client/src/components/footer upstream/plugnmeet-client/src/components/invite upstream/plugnmeet-client/src/components/insights-ai upstream/plugnmeet-client/src/helpers/toolbarConfig.ts upstream/plugnmeet-client/src/helpers/__tests__/toolbarConfig.test.ts upstream/plugnmeet-client/src/assets/locales
git commit -m "feat: reorder meeting toolbar and add invite layout and minutes panels"
```

---

### Task 7: 端到端验收与 `v0.3.0` 版本更新

**Files:**
- Create: `scripts/smoke-meetings-ui.mjs`
- Modify: `package.json`（增加 `smoke:ui`）
- Modify: `VERSION`（`0.3.0`）、`CHANGELOG.md`

**Interfaces:**
- Consumes: Task 1–6 全部接口与页面。
- Produces: `scripts/smoke-meetings-ui.mjs` 覆盖以下真实浏览器流程并保存双主题截图：
  1. 登录 → 首页点击“预定会议” → 填写主题/时间/时长/密码 → 点击“预定” → 首页“预定会议”标签出现该会议。
  2. 点击“进入” → 完成设备预检进入会议室 → 验证底部工具栏 11 项顺序（含邀请、布局、电子屏、轮询、会议纪要）→ 打开“邀请”弹窗复制会议号 → 切换“布局” → 打开/关闭“会议纪要”面板 → 切换浅色/深色主题 → 离开会议。
  3. 管理员进入 `#/admin/scheduled` 查看预定卡片并复制链接；进入 `#/admin/history` 验证无录制会议**不显示**“下载会议录制”；通过 API 插入测试录制记录后刷新，验证**显示**“下载会议录制”且点击可获取有效下载 URL。
  4. 管理员删除另一条预定（二次确认）后，该会议状态变为已取消。

- [ ] **Step 1: 编写失败的 E2E 脚本并运行确认失败**

Run: `node scripts/smoke-meetings-ui.mjs`
Expected: FAIL（预定对话框/新工具栏尚未部署或元素缺失）。

- [ ] **Step 2: 构建、重启本地服务并运行完整验收**

Run: `corepack pnpm --dir upstream/plugnmeet-client run build` → 重启 `plugnmeet-api` → `node scripts/smoke-meetings-ui.mjs && node scripts/smoke-portal.mjs && node scripts/smoke-auth-meeting.mjs && npm test`
Expected: 全部输出 PASS，证据截图保存至 `docs/operations/evidence/p3-*.png`。

- [ ] **Step 3: 更新版本与变更日志并提交**

更新 `VERSION` 为 `0.3.0`，在 `CHANGELOG.md` 记录会议预定、首页/后台会议管理、会议室工具栏与双主题能力。

```bash
git add scripts/smoke-meetings-ui.mjs package.json VERSION CHANGELOG.md docs/operations/evidence
git commit -m "test: add end-to-end meeting workflow verification for v0.3.0"
```

---

## Self-Review 记录

- **Spec coverage**：覆盖前端设计文档 4.2（会议首页）、4.3（预定对话框）、4.4（多人会议室工具栏/邀请/布局/电子屏/轮询/纪要/双主题）、4.5（管理后台会议历史与条件下载录制）、4.6（管理后台会议预定/会议历史）；AI 实时转写/通义纪要后端接入与独立录制服务部署归属计划 4。
- **Type consistency**：`ScheduledMeeting`、`ProductScheduleModel`、`ProductHistoryModel`、`RegisterProductRoutes`、`PRODUCT_TOOLBAR_ORDER`、`ScheduleMeetingDialog` 在前后任务签名一致。
- **Proportion**：仅固定接口签名、规则值、测试断言与验证命令，未誊写完整实现代码。
