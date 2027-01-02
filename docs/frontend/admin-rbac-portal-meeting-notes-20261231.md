# 管理后台 RBAC、门户与会议端优化实现说明（2026-12-31）

本说明对应当前分支 `stevenzxs/feat-rbac-and-portal` 的前端实现，需求来源：

- `docs/architecture/admin-rbac-portal-updates-20261231.md`（前端/接口 SSOT）
- `docs/ui/meeting-suite-design.md`（UI 规范）
- `docs/ui/meeting-suite-interactions.md` §8（画板 08/10/15/29–37，重点 31/32/34/35/36/37/29/30/33）

后端仓库尚未落地 RBAC 与角色/权限目录，前端按架构文档 §3.4 的约定实现并保留兼容降级；会议纪要开关已按后端最终契约（`RoomMetadata.extraData["meetingNotesEnabled"]` 字符串与 join/quick/invite-info 响应顶层布尔字段）支持，偏差记录见文末。

## 1. 管理后台会话与菜单（RBAC）

- 会话/权限来源改为 `GET /api/v1/admin/auth/me`（`menus` 与 `permissions` 均由后端返回），移除 `src/portal/adminConfig.ts` 及其 localStorage 权限逻辑。
- `src/portal/adminSession.tsx` 提供 `AdminSessionProvider` / `useAdminPermissions`：
  - 内置 `admin` 角色始终拥有全部菜单与权限；
  - 自定义角色按返回的 `permissions` code 精确判断 `can(code)`，菜单仅使用启用的非按钮菜单；
  - 无 Provider 时（独立组件测试）默认全权限，保持既有测试兼容。
- 任何已登录用户都可进入管理后台壳层；当角色无任何可用菜单时显示锁图标、`暂无可访问的管理菜单`、`请联系管理员为您的角色分配菜单权限。`，面包屑显示 `管理后台`。
- `#/manager` 默认落地：`resolveManagerSection` 选择已授权且启用的最小 `sort` 菜单（相同排序按内置菜单顺序），并以 `replace` 跳转 `#/manager?section=<key>`；未授权或停用菜单不会被选中。
- 侧边栏只展示 `/auth/me` 返回的已授权菜单，加载中显示骨架屏，不再硬编码固定 6 项。
- `src/portal/adminRoles.ts` 封装角色规范化、`角色名称（code）` 展示文案、6 组 18 项权限目录与角色增删改查/授权 API：
  - 角色详情/授权统一使用 `PATCH`，载荷为 `{ menuKeys, permissionCodes }`。

## 2. 门户页面

### 用户管理（画板 08/30）

- 新建/编辑用户弹窗增加可选「中文名」字段，按 Unicode rune 计数，最长 64 字符；占位与提示文案严格使用 UI 规范：
  - 占位：`请输入中文名，最长 64 个字符`
  - 提示：`用于列表与卡片展示；留空时显示 —，最长 64 个字符`
  - 超长错误：`中文名最长 64 个字符`
- 表格在账户与邮箱之间展示中文名列，空值显示 `—`；卡片展示 `中文名 · 账户`。
- 筛选支持 `chinese_name` 与账户/邮箱/角色组合（AND）；关键词匹配 `username`、`email`、`chinese_name`。
- 角色筛选/选择读取启用的 `GET /api/v1/admin/roles`，显示 `角色名称（code）`。
- 按钮按 `/auth/me` 权限显隐（无权限不渲染占位）：`users:create`、`users:update`（含删除）、`users:reset-password`；重置密码使用 `Key` 图标。

### 权限管理（画板 10/29/36/37）

- 顶部 Tabs：默认 `角色管理`，第二页签为只读 `操作权限说明`（内置 6 组 18 项目录，说明文案：`以下为系统内置的操作权限目录，仅在角色授权时勾选；本页只读，不提供编辑或勾选。`）。
- 角色列表支持类型/状态/搜索/重置/每页 10 条与卡片切换；提供创建/编辑/删除/授权弹窗，成功消息分别为 `角色已创建`、`角色已保存`、`角色已删除`、`授权已保存`。
- 内置角色限制：`admin` 授权弹窗提示 `管理员始终拥有全部菜单与操作权限，不可编辑`；`user` 保持空权限且禁用编辑。仍被用户引用的角色禁用删除并提示 `该角色下仍有 N 位用户，无法删除`。
- 授权弹窗宽 720px：菜单树三态、全选/清空；操作权限 6 组 18 项三态；未勾选对应菜单权限时显示警告 `未勾选对应菜单权限时，操作权限仅用于接口鉴权，页面入口不会显示。`；提交 `PATCH` `{ menuKeys, permissionCodes }`。
- 按钮权限：`roles:create`、`roles:update`、`roles:delete`、`menus:create/update/delete`。

### 会议预定 / 会议历史 / 菜单管理

- 按钮按权限显隐：`scheduled:cancel`、`history:recording-download`、`menus:create/update/delete`。

### 系统设置（画板 31/34/35）

- 三张设置卡片左对齐布局。
- 会议纪要新增第三方案「关闭会议纪要服务」：
  - 描述：`会议室不再提供会议纪要与会中总结，已保存的配置会保留。`
  - 选中态蓝色高亮、`当前方案` 徽标与保存成功 chip；选中后隐藏百炼/会管表单。
  - 切换保存提交 `provider="off"` 与 `enabled=false`，不改动其它已保存配置。
- 仅 `settings:read` 无 `settings:update` 时显示只读横幅 `当前角色仅可查看系统设置`，全部字段禁用，不发起 PUT，也不展示保存中/保存失败 chip。

## 3. 会议端

### 会议纪要关闭态（画板 32）

- 会议纪要开关按后端契约解析，缺省为 `true`：
  - 房间元数据 `RoomMetadata.extraData["meetingNotesEnabled"] = "true" | "false"`（protobuf `map<string,string>` 字符串值），同时兼容顶层/嵌套布尔与字符串 `"true"`/`"false"`；
  - `/api/v1/meetings/quick`、`/api/v1/meetings/join`、`/api/v1/meetings/:roomId/invite-info` 响应顶层布尔字段 `meetingNotesEnabled`；
  - `meetingNotes.provider === 'off'` 也视为关闭。
- `HandleRoomData.updateRoomMetadata` 在 schema 解析前从原始 JSON 提取 `meetingNotesEnabled`，并附加到解析后的 `IRoomMetadata` 上，避免字段被 `ignoreUnknownFields` 丢弃；`extraData.meetingNotesEnabled` 字符串值同样正常解析。
- 门户在 quick/join 响应后通过 `rememberMeetingNotesEnabledForToken` 以 token 为键记录初始状态（sessionStorage），管理后台“进入会议”新标签页同时在 URL 附带 `meeting_notes_enabled`；invite-info 响应通过 `captureMeetingNotesEnabledFromResponse` 更新兜底。有效关闭态优先：入口响应为关闭时，即使后续房间元数据为开启或缺失仍保持关闭。
- 关闭时：点击底部会议纪要按钮在顶部居中弹出 `会议纪要已关闭，请联系管理员`（约 3 秒，`react-toastify` 单次调用 `position:'top-center'`、`autoClose:3000`），不发起任何请求、不打开面板；已打开的面板会关闭并停止会话同步。
- 会中总结/字幕、翻译、转写、AI 对话等相关入口按关闭态隐藏或禁用，并阻止自动启动。
- 后端返回 403/409 且 `code === 'MEETING_NOTES_DISABLED'` 时同样弹出该提示，并抛出 `MeetingNotesDisabledError` / `MeetingSummaryError`，不下载文件、不更新会话状态。
- 提示组件位于 `src/helpers/meetingToast.ts`，原有 `MeetingToastContainer` 行为保持不变。

### 移动端共享屏幕（画板 32 / UI-20261231-02）

- 移除按 `isMobileOrTablet` 隐藏底部共享屏幕图标及“更多”菜单项的逻辑；图标与菜单项始终可见。
- `src/helpers/screenshareCapability.ts` 做能力检测：
  - 浏览器：`navigator.mediaDevices.getDisplayMedia`；
  - Hybrid：原生发布桥 `nativeAvailable`。
- 不支持时点击在顶部居中提示 `当前设备暂不支持共享屏幕，请使用电脑端`（约 3 秒），且在创建任何本地轨道之前直接返回；支持时沿用既有捕获/发布流程。

## 4. 与后端契约的偏差 / 待配合项

- `GET /api/v1/admin/auth/me`：按架构文档期望返回 `user`、`menus`、`permissions`；后端仓库尚未提供角色/权限数据时，前端对所有已登录用户开放壳层，无菜单则显示空态。
- `GET /api/v1/admin/roles`、`POST/PATCH/DELETE /api/v1/admin/roles...`、`PATCH /api/v1/admin/roles/:id/permissions`、`GET /api/v1/admin/permissions` 在后端仓库尚未实现；前端按文档路径与字段（兼容 `ID/Code/Name/is_builtin/status/user_count/menu_keys/permission_codes` 与 snake/camel 变体）实现，权限目录以 6 组 18 项内置常量兜底。
- `POST /api/v1/admin/users` 新增可选 `chinese_name`；`GET /api/v1/admin/users` 期望返回 `chinese_name`；列表筛选参数使用 `chinese_name`。
- 系统设置会议纪要 provider 支持 `off`；切换为 `off` 时前端同时发送 `provider="off"` 与 `enabled=false`。
- 会议纪要开关已按后端契约支持：房间元数据 `extraData.meetingNotesEnabled` 字符串值、quick/join/invite-info 响应顶层布尔 `meetingNotesEnabled` 均会解析，字段缺失时默认开启，不再需要后端额外提供其它兜底字段。
- 邮件模板默认发件人名称属于后端/跨仓库范围，前端 `DEFAULT_SMTP_FROM_NAME` 已为 `云会议`。

## 5. 测试与验证

- 新增/更新测试覆盖：
  - RBAC 会话/菜单解析/角色规范化：`src/portal/__tests__/adminSession.test.ts`、`rbacRoles.test.ts`、`adminMenus.test.ts`、`adminAccess.test.ts`、`adminManagerShell.test.ts`；
  - 门户契约与中文名校验：`rbacPagesContract.test.ts`、`chineseName.test.ts`、`MeetingNotesSettingsOff.test.tsx`；
  - 会议纪要关闭态：`meetingNotes.test.ts`、`meetingToast.test.ts`、`meetingMinutesButton.test.tsx`、`minutesDisabled.test.ts`、`useMeetingSummaryDownload.test.ts`；
  - 移动端共享屏幕：`screenshareCapability.test.ts`、`screenshareCapabilityWiring.test.ts`。
- 验证命令：
  - `pnpm test`：100 个测试文件 / 974 个用例全部通过；
  - `pnpm lint:typecheck`：通过；
  - `pnpm build`：构建成功。
