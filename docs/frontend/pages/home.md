# 首页（会议工作台）变更记录

> 本文件是 `meeting-web-design.md` 第 4.2 节首页的唯一实施与变更记录。每次首页变更在本文件顶部追加新记录，按时间倒序排列；设计规范仍以主设计文档和 `docs/ui/meet.op` 为准。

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
