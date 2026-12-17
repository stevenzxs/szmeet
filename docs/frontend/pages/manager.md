# 管理后台变更记录

> 本文件是 `meeting-web-design.md` 第 4.6 节管理后台的唯一实施与变更记录。设计规范以主设计文档及 `docs/ui/meet.op` 为准。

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
