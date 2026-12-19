# 管理后台变更记录

> 本文件是 `meeting-web-design.md` 第 4.6 节管理后台的唯一实施与变更记录。设计规范以主设计文档及 `docs/ui/meeting-suite-20261219.fig` 为准。

## 2026-12-19 — 对齐 `meeting-suite-20261219.fig` 后台管理画板（07–12）

- **修改目标**：按 `07`–`12` 号画板更新后台框架、用户管理（卡片/表格）、会议预定、会议历史，并新增权限管理与菜单管理。
- **修改文件**：
  - `upstream/plugnmeet-client/src/portal/components/AdminLayout.tsx`
  - `upstream/plugnmeet-client/src/portal/pages/AdminManagerPage.tsx`
  - `upstream/plugnmeet-client/src/portal/pages/AdminUsersPage.tsx`
  - `upstream/plugnmeet-client/src/portal/pages/AdminScheduledPage.tsx`
  - `upstream/plugnmeet-client/src/portal/pages/AdminHistoryPage.tsx`
  - `upstream/plugnmeet-client/src/portal/pages/AdminPermissionsPage.tsx`（新增）
  - `upstream/plugnmeet-client/src/portal/pages/AdminMenusPage.tsx`（新增）
  - `upstream/plugnmeet-client/src/portal/adminConfig.ts`（新增）
  - `upstream/plugnmeet-client/src/portal/components/admin/*`（新增）
  - `upstream/plugnmeet-client/src/portal/route.ts`、`viewPreference.ts`
- **与设计稿同步**：
  - 桌面侧栏宽 160px，五个分区依次为 Users、CalendarEvent、ShieldCheck、LayoutSidebar、History（`@ricons/tabler`）；顶部为 `系统管理 / {当前页}` 面包屑（含 `h1` 语义）；底部固定横向主题切换与红色“登出”（`aria-label="退出登录"`，二次确认）。
  - 各分区共用 76px 筛选卡片（右侧“搜索 / 重置”）与数据卡片（左侧主操作，右侧列表/网格图标切换，五个分区均支持视图偏好记忆）。
  - 表格表头 48px、行高 58px；操作列统一使用 **32×32** 图标按钮（`w-8 h-8 rounded-[7px] bg-[#EAF1FF] dark:bg-[#1E3A5F]`）+ Tooltip。用户表格中管理员本人仅显示编辑（重置密码），普通用户显示编辑与禁用/启用；会议历史仅对已生成录制的会议显示下载按钮，并提供“导出记录”CSV 与“查看纪要”对话框。
  - 权限管理（`user:read`、`user:update`、`role:assign` 等）与菜单管理（`/meetings`、`/users`、`/permissions`、`/settings` 等）已按画板实现完整表格、筛选与新增/编辑对话框；因服务端暂无对应目录 API，当前持久化于浏览器 `localStorage`（`pnm.admin-permissions.v1` / `pnm.admin-menus.v1`），待服务端接口就绪后切换。

## 2026-12-18 — ThemeToggle 去除边框样式

- **修改目标**：让共享主题切换控件在视觉上去除边框、白底与阴影，与相邻的无边框“退出登录”按钮保持一致。
- **修改文件**：`ui.tsx`、`adminLayout.test.ts`、本记录及对应 spec/plan。
- **对应设计**：[`meeting-web-design.md`](../meeting-web-design.md) 第 4.2.1、4.6 节；[`2026-12-18-theme-toggle-plain-style-design.md`](../../superpowers/specs/2026-12-18-theme-toggle-plain-style-design.md)。
- **实现**：仅移除共享 `ThemeToggle` 的 `border`、`bg-white`、`shadow-sm` 及深色边框/底色类，保留 `inline-flex h-10 items-center gap-2`、padding、文字颜色、过渡与 hover 背景反馈；18px 太阳/月亮图标与“浅色/深色”文案及主题切换逻辑不变。
- **验证**（2026-12-18 实际执行）：全量 Vitest 35 个文件/521 项通过；`tsc --noEmit` 通过；Oxlint 通过（0 错误/0 警告）；Vite 生产构建通过，仍保留既有 `config.js` 未打包提示及 LightningCSS `video:media-controls` 警告；根目录 `npm test` 41 项通过；`git diff --check` 通过。本次未执行本地 Caddy 浏览器 DOM/视觉复核。

## 2026-12-17 — 管理后台退出登录图标与共享主题图标

- **修改目标**：为管理后台“退出登录”增加前置图标，并将共享 `ThemeToggle` 的文字符号替换为与模式对应的 Tabler 图标。
- **修改文件**：`AdminLayout.tsx`、`ui.tsx`、`adminLayout.test.ts`、本记录及对应 spec/plan。
- **对应设计**：[`meeting-web-design.md`](../meeting-web-design.md) 第 4.6 节；[`2026-12-17-manager-footer-icons-design.md`](../../superpowers/specs/2026-12-17-manager-footer-icons-design.md)。
- **实现**：退出登录按钮使用 `inline-flex h-10 items-center gap-2` 对齐，前置 18px 装饰性 `Logout` 图标；共享 `ThemeToggle` 在深色模式显示 `Sun` + “浅色”，浅色模式显示 `Moon` + “深色”，图标均为 18px 且 `aria-hidden="true"`，登录/注册页共享同一控件。
- **验证**（2026-12-18 收尾复核）：全量 Vitest 35 个文件/521 项通过（含菜单、退出与主题图标契约断言）；`tsc --noEmit` 与 Oxlint 通过；Vite 生产构建通过（保留既有 `config.js` 未打包提示及 LightningCSS `video:media-controls` 警告）；根目录 `npm test` 41 项通过；`git diff --check` 通过。未执行本地 Caddy 浏览器 DOM/视觉复核。

## 2026-12-17 — 为管理菜单添加 Tabler 图标

- **修改目标**：在桌面侧栏和窄屏顶部菜单中，为三个管理分区增加与菜单文字一致的图标。
- **修改文件**：`AdminLayout.tsx`、管理后台布局测试、前端依赖与 pnpm lockfile、主设计文档及本记录。
- **实现**：使用 xicons React 包 `@ricons/tabler`，用户管理使用 `Users`、会议预定使用 `CalendarEvent`、会议历史使用 `History`；图标尺寸统一 18px 且为装饰元素，菜单文字、分区选择及响应式布局不变。
- **验证**：全量 Vitest 35 个文件/518 项通过；TypeScript 与 Oxlint 通过；Vite 生产构建通过。构建仍提示现有 `config.js` 未打包说明及 LightningCSS `video:media-controls` 警告。`git diff --check` 通过。

## 2026-12-17 — 收敛后台入口与内部分区

- **修改目标**：落实统一 `/#/manager` 入口、旧后台深链接兼容、固定后台框架内分区切换和管理员身份校验反馈。
- **修改文件**：Portal hash 路由、Portal 页面分发、管理后台框架与三个分区页面、路由/权限测试及本记录。
- **对应设计**：[`meeting-web-design.md`](../meeting-web-design.md) 第 4.6 节；OpenPencil 页面映射见第 5 节的 `04`、`05`、`07` 画板。
- **进度**：实现、自动化验证与本地浏览器响应式验收完成。
- **实现与验证**：`/#/manager` 默认用户管理；旧 `/#/admin/users`、`/#/admin/scheduled`、`/#/admin/history` 映射到对应分区；侧栏切换不改 hash；管理页共用服务端身份检查，验证失败显示错误并可重试，非管理员返回首页。Vitest 29 个文件/502 项通过；TypeScript 检查通过；Oxlint 0 errors，保留 `AdminUsersPage.tsx:174` 的无障碍 warning；本次 10 个 TS/TSX 文件 Oxfmt 检查通过；Vite 构建通过。构建保留 config.js 未打包提示及 `video:media-controls` LightningCSS 警告。`git diff --check` 通过。

## 2026-12-17 — 管理后台桌面及窄屏响应式视图

- **修改目标**：按 `meet.op` 对齐桌面后台框架；让用户管理、会议历史支持表格/卡片手动切换，并使三个后台分区在 390px 窄屏可用。
- **修改文件**：`AdminLayout.tsx`、`AdminUsersPage.tsx`、`AdminHistoryPage.tsx`、`AdminScheduledPage.tsx`，新增 `AdminViewToggle.tsx`、`useAdminViewPreference.ts`、`viewPreference.ts` 及相应测试；同步主设计说明。
- **对应设计**：[`meeting-web-design.md`](../meeting-web-design.md) 第 4.6、7 节；[`2026-12-17-manager-responsive-views-design.md`](../../superpowers/specs/2026-12-17-manager-responsive-views-design.md)。
- **实现**：桌面框架设为 220px 侧栏、36px 主区内边距和 28px 标题；不在后台最外层额外添加 `p-8`。后台 shell 固定为视口高度，左侧菜单固定，右侧当前分区内容区独立纵向滚动；窄屏顶部导航保持可见，导航下内容区独立滚动。用户管理/会议历史的首次视图按 767px 断点默认（窄屏卡片、桌面表格），显式选择以 `pnm.admin-view.v1.users/history` 分别保存。两种视图共用现有业务数据及操作判断；表格由局部容器横向滚动。预定卡片长文本、详情和操作可换行。
- **验证**：全客户端 Vitest 34 个文件/516 项通过；TypeScript 检查通过；Oxlint 通过；本次 12 个管理后台相关文件 Oxfmt 检查通过；Vite build 通过（保留现存 config.js 未打包及 LightningCSS `video:media-controls` 警告）；`git diff --check` 通过（提示 `.gitignore` CRLF 转 LF）。
- **浏览器验收**：确认 `deploy/dev/compose.yaml` 中 Caddy 只读挂载 `upstream/plugnmeet-client/dist` 至 `/srv/client`，无需重启容器；HTTP `meet.localhost/portal.html` 返回 200，构建文件时间为 2026-12-17 10:29 UTC。Playwright 使用带 query 的 `portal.html` 绕过缓存验证新版 DOM。1440px 用户管理显示桌面框架和视图切换；用户列表卡片选择保存为 `cards` 并渲染 13 张卡片。390px 下用户、预定、历史三分区的 document scrollWidth 均为 375px（视口 innerWidth 390px），无页面横向溢出；卡片/筛选/操作可见。历史页切换到表格后保留可读列宽，表格容器 clientWidth 277px、scrollWidth 538px，而 document scrollWidth 仍为 375px；`history=table` 重载后保持表格，且 `users=cards` 独立保留。桌面用户页实际展示 13 条用户记录。最终 Oxlint、TypeScript 与 `git diff --check` 通过；`.gitignore` 有 CRLF 转换提示。
- **滚动行为验收**：新版加载后桌面 document/body scrollHeight 均等于视口高 945px；shell 高度 945px 且 `overflow:hidden`，侧栏高 945px 保持原位，右侧 `main` 为 `overflow-y:auto` 且内容高度 1088px。390×844 下 document 高度仍为 844px，顶部导航约 194px 保持可见，内容区高度 650px、内容高度 1803px 并独立滚动；document 宽度等于 390px。
