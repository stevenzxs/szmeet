# 首页（会议工作台）变更记录

> 本文件是 `meeting-web-design.md` 第 4.2 节首页的唯一实施与变更记录。每次首页变更在本文件顶部追加新记录，按时间倒序排列；设计规范仍以主设计文档和 `docs/ui/meeting-suite-20261219.fig` 为准。

## 2026-12-29 — 首页会议列表标签页 URL 同步（D4 无人值守交付演练）

- **修改目标**：点击「预定会议 / 会议历史」标签时同步规范 hash（`#/home` / `#/home?tab=history`），刷新、分享链接与浏览器前进/后退可恢复当前标签；`getHomeTab` 由子串匹配改为严格解析 `tab` query，避免 `?foo=tab=history` / `?tab=historyx` 误判。纯交互修复，无视觉变化。
- **修改文件**：
  - `upstream/plugnmeet-client/src/portal/route.ts`
  - `upstream/plugnmeet-client/src/portal/pages/HomePage.tsx`
  - `upstream/plugnmeet-client/src/portal/__tests__/route.test.ts`
  - `upstream/plugnmeet-client/src/portal/__tests__/homeTabNavigation.test.ts`（新增）
  - `docs/ui/home-tab-url-sync-design.md`、`docs/ui/home-tab-url-sync-interactions.md`
- **对应设计**：`docs/ui/meeting-suite-20261219.fig` 画板 02（沿用，无视觉改动）；本次说明见上方 UI 文档。
- **验证**（2026-12-29 实际执行）：前端全量 Vitest 90 个文件/924 项通过，定向 2 个文件/15 项通过；`corepack pnpm lint`（oxlint + oxfmt + tsc）通过；`corepack pnpm run build` 通过（保留既有 `config.js` 未打包提示与 LightningCSS `video:media-controls` 警告）；根 `npm test` 89 项通过，四个 `verify-*` 脚本与 `git diff --check` 通过。本地 Docker 未运行，未执行浏览器 smoke（替代验证为 jsdom 真实点击/hash/空态交互测试与生产构建）。

## 2026-12-19 — 对齐 `meeting-suite-20261219.fig` 首页与登录/注册画板

- **修改目标**：按 `01`、`02`、`13`、`14` 号画板更新登录、首页与注册对话框，支持浅/深色主题。
- **修改文件**：
  - `upstream/plugnmeet-client/src/portal/pages/LoginPage.tsx`
  - `upstream/plugnmeet-client/src/portal/pages/RegisterPage.tsx`
  - `upstream/plugnmeet-client/src/portal/registerForm.ts`
  - `upstream/plugnmeet-client/src/portal/pages/HomePage.tsx`
  - `upstream/plugnmeet-client/src/portal/components/PortalRail.tsx`
  - `upstream/plugnmeet-client/src/portal/components/MinutesDetailDialog.tsx`
  - `upstream/plugnmeet-client/src/portal/ui.tsx`、`theme.ts`、`api.ts`
  - `upstream/plugnmeet-client/src/components/ui/*`
- **与设计稿同步**：
  - 登录页采用 56px 页面内边距、26px 欢迎语与 520px 居中卡片；品牌标识带 `MEETING SUITE` 副标题；主题切换为横向单行（浅色 `Moon + 深色` / 深色 `Sun + 浅色`）。
  - 首页左侧窄菜单栏调整为 72px，仅显示图标；会议、历史、纪要、设置在悬浮/聚焦时通过右侧 Tooltip（`z-[99999]`）显示名称；底部为主题切换与红色登出（二次确认对话框）。普通用户点击设置查看账户信息，管理员进入 `/#/manager`。
  - 首页左操作区宽 448px，快捷入口按画板排列为加入会议、预定会议、快速会议、会议号（96×96 圆角 22px 蓝色按钮），下方为“通过会议号加入”卡片；右侧为日期标题、预定/历史切换与 92px 会议卡片，“查看纪要”打开纪要详情对话框。
  - 注册页按画板区分首次管理员（标题“创建管理员账户”，无邮箱验证码字段，保留后端必需的邮箱与确认密码）与普通用户（标题“注册普通用户”，含邮箱验证码与发送/倒计时重发）；浅色卡片为白色背景。
  - “记住我”勾选时 JWT 持久化至 `localStorage`，未勾选仅存 `sessionStorage`，登出同时清理两者。

## 2026-12-17 — 对齐 `meet.op` 首页画板

- **修改目标**：补齐 `02 会议首页 · light/dark` 与当前实现的差异，覆盖侧栏、标题、空状态提示、会议历史操作评估，以及浅色/深色和窄屏验证。
- **修改文件**：
  - `upstream/plugnmeet-client/src/portal/pages/HomePage.tsx`
  - `upstream/plugnmeet-client/src/portal/components/PortalRail.tsx`
  - `upstream/plugnmeet-client/src/portal/__tests__/homePageMarkup.test.ts`
  - `upstream/plugnmeet-client/src/portal/__tests__/route.test.ts`
  - `docs/frontend/meeting-web-design.md`（第 4.2 节增加本记录链接）
  - `docs/frontend/pages/home.md`
- **与设计稿同步**：部分同步（页面结构、主题、浅/深状态和历史标签参数已验证；服务端没有已配置的真实会议数据，因此仅确认两种列表空状态）。
- **进度值**：实现与验证完成
- **完成度**：100%（本次确认范围内的需求、自动化验证和本地浏览器验收均已完成；不代表无关页面或服务端会议数据已验收）。
- **变更时间**：2026-12-17 17:10（最近更新）

- **实现与验证**：保留现有 hash 路由、会议操作及登出确认；“查看纪要”通过现有提示说明会议室纪要面板，不新增详情路由。新增 `getHomeTab` 从 hash query 解析列表标签，直接访问 `#/home?tab=history` 时进入会议历史，其他值默认预定会议。全量 Vitest 28 个文件/494 项通过；TypeScript 检查通过；本次 3 个文件 Oxfmt 检查通过；生产构建通过。Oxlint 仅报告既存 `AdminUsersPage.tsx:170` 无障碍警告。浏览器对正式本地入口验证：无会话的 `/` 按既有规则转至登录；向测试浏览器本地存储注入仅用于本地 Portal 的非真实 token 后验证首页加载、历史空状态、浅/深主题切换和 390px 窄屏无横向溢出；直接首次加载 `http://meet.localhost/portal.html?history-fix-check=2#/home?tab=history` 显示“暂无会议历史”而非预定会议空状态。该 token 仅存在隔离的本地自动化浏览器，不是有效服务端凭据。
