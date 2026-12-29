# 首页会议列表标签页 URL 同步需求分析

**Status:** Ready（D4 无人值守交付演练输入；由 worker 依据仓库现状整理，未经主人人工审批）
**Date:** 2026-12-29
**Task ID:** drill-20261229-home-tab-url-sync

## 背景与问题

首页（`#/home`）的「预定会议 / 会议历史」两个标签由 `HomePage` 的本地 React state 控制，点击标签只调用 `setTab`，不改写地址栏 hash。当前实现与行为存在两个真实的小问题：

1. **刷新/分享丢失当前标签**：已有深链约定 `#/home?tab=history`（见 `docs/frontend/pages/home.md` 与 `docs/test/verify-portal-pagination-recording.mjs`），但用户点击切换到「会议历史」后地址栏仍是 `#/home`，刷新页面、复制链接或后退会回到「预定会议」。
2. **query 解析过于宽松**：`src/portal/route.ts` 的 `getHomeTab` 使用 `hash.includes('tab=history')`，会把 `#/home?foo=tab=history`、`#/home?tab=historyx` 等非标准参数误判为历史标签。

这是低风险的纯前端路由/状态同步缺陷修复，不引入新功能页面，不改后端契约，可由现有 Vitest 框架自动化覆盖。

## 范围（Scope）

- `upstream/plugnmeet-client/src/portal/route.ts`：
  - 将 `getHomeTab` 改为按 hash query 精确解析 `tab=history`（使用 `URLSearchParams`），其他值/缺失回退 `scheduled`。
  - 新增纯函数 `getHomeTabHash(tab)`：`history` → `#/home?tab=history`，`scheduled` → `#/home`。
- `upstream/plugnmeet-client/src/portal/pages/HomePage.tsx`：
  - 点击「预定会议 / 会议历史」标签时同步写入上述规范 hash（已相同则不重复写入）；继续保留 `hashchange` 监听，使浏览器前进/后退和外部 hash 修改保持一致。
- 自动化测试与文档（需求/设计/交互/用例/任务记录/演练记录）。

## 验收标准（Acceptance Criteria）

1. 在 `#/home` 点击「会议历史」后 `window.location.hash` 变为 `#/home?tab=history`，页面显示会议历史空态/列表；点击「预定会议」后 hash 变为 `#/home`，页面显示预定会议。
2. 直接加载或刷新 `#/home?tab=history` 仍进入会议历史；`hashchange` 到 `#/home?tab=scheduled` 时回到预定会议。
3. `getHomeTab` 对 `#/home?tab=history` 返回 `history`；对 `#/home`、`#/home?tab=other`、`#/home?foo=tab=history`、`#/home?tab=historyx` 返回 `scheduled`；对 `#/home?tab=history&view=minutes` 返回 `history`。
4. 不改变任何 API 请求、列表刷新、分页、权限、主题与文案；不新增后端接口。
5. 前端 `corepack pnpm test`、`corepack pnpm lint`、`corepack pnpm run build` 通过；根 `npm test` 与四个 `verify-*` 脚本通过；`git diff --check` 通过。

## 非目标（Non-goals）

- 不改变标签页视觉样式、布局、深浅主题、响应式断点与 i18n 文案。
- 不改变列表请求/刷新时机、分页逻辑、数据契约或后端 Go 代码。
- 不处理管理后台 `#/manager` 分区路由；不改 `PortalRail` 首页入口链接。
- 不做浏览器历史栈去重以外的复杂路由框架改造。

## 现有资产与参考

- 路由实现与测试：`upstream/plugnmeet-client/src/portal/route.ts`、`src/portal/__tests__/route.test.ts`
- 首页实现与测试：`src/portal/pages/HomePage.tsx`、`src/portal/__tests__/homeHistoryMinutes.test.ts`、`src/portal/__tests__/homePageMarkup.test.ts`
- 既有设计：`docs/ui/meeting-suite-20261219.fig` 画板 02；`docs/frontend/pages/home.md`
- 既有深链调用：`docs/test/verify-portal-pagination-recording.mjs` 的 `#/home?tab=history`
