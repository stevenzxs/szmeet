# 首页会议列表标签页 URL 同步架构设计

**Status:** Ready（D4 无人值守交付演练输入，worker 自查）
**Date:** 2026-12-29
**Task ID:** drill-20261229-home-tab-url-sync
**关联需求:** `docs/superpowers/specs/2026-12-29-home-tab-url-sync.md`

## 模块边界与改动点

| 模块 | 文件 | 职责 | 改动 |
| --- | --- | --- | --- |
| Portal 路由纯函数 | `upstream/plugnmeet-client/src/portal/route.ts` | hash ↔ 首页标签映射，无 DOM/React 依赖 | 精确解析 `tab` query；新增 `getHomeTabHash` 与 `HomeTab` 类型 |
| Portal 首页 | `upstream/plugnmeet-client/src/portal/pages/HomePage.tsx` | 标签状态与页面渲染 | 点击标签时调用 `selectTab` 同步 hash；保留 `hashchange` 监听 |
| 单元/交互测试 | `src/portal/__tests__/route.test.ts`、新增 `src/portal/__tests__/homeTabNavigation.test.ts` | 纯函数契约 + jsdom 点击行为 | 新增严格解析、hash 生成与真实点击/刷新模拟断言 |

不涉及文件：Go 后端（`upstream/plugnmeet-server`）、Recorder、contracts、deploy、Caddy、API 层（`api.ts`）。

## 契约与数据流

```ts
export type HomeTab = 'scheduled' | 'history';

export function getHomeTab(hash: string): HomeTab {
  const route = hash.replace(/^#/, '');
  const queryIndex = route.indexOf('?');
  if (queryIndex === -1) return 'scheduled';
  return new URLSearchParams(route.slice(queryIndex + 1)).get('tab') === 'history'
    ? 'history'
    : 'scheduled';
}

export function getHomeTabHash(tab: HomeTab): string {
  return tab === 'history' ? '#/home?tab=history' : '#/home';
}
```

数据流：

1. 首次挂载：`useState(() => getHomeTab(window.location.hash))` 决定初始标签（保持既有深链行为）。
2. 用户点击标签：`selectTab(next)` 先 `setTab(next)` 保证即时反馈，再在 `window.location.hash !== getHomeTabHash(next)` 时写入规范 hash。
3. 浏览器前进/后退或外部改写 hash：现有 `hashchange` 监听调用 `getHomeTab` 更新标签。
4. 不触发额外的列表接口请求：标签切换仍只改变视图，列表数据在挂载/刷新/返回页面时按既有逻辑加载。

## 边界与风险

| 风险 | 影响 | 处理 |
| --- | --- | --- |
| `hashchange` 与点击重复设置 state | 多余渲染 | 目标相同则不写 hash；`setTab` 幂等，无副作用 |
| 旧参数如 `?tab=history&view=minutes` | 回归测试依赖旧 view 参数被忽略 | 解析只读取 `tab`；点击写入规范 hash 丢弃陈旧参数，符合首页记录中旧预览 hash 已废弃的口径 |
| jsdom 中写 hash 触发同步/异步事件 | 测试不稳定 | 交互测试使用 `act` 包裹点击并断言最终 hash 与可见内容 |
| 现有黑盒脚本点击标签 | 可能改变页面 URL 断言 | 检查 `docs/test/verify-*.mjs`：均按 URL 进入后再点击同标签或只断言页面内容，未断言点击后 hash 不变；Playwright 同 hash 写入不导航 |
| 回滚 | — | 改动集中 2 个源文件 + 测试/文档，可直接 revert 单次提交；无数据/迁移/配置影响 |

## 安全与数据契约

- 无新增网络请求、无鉴权/权限变更、无用户输入落盘、无 HTML 注入面；`URLSearchParams` 仅读取 hash query。
- 不修改任何 API 数据结构或事件契约。

## 验证计划

- 单元：`route.test.ts` 覆盖严格解析、旧参数、`getHomeTabHash`。
- 交互：新 jsdom 测试挂载 `HomePage`（沿用 `homeHistoryMinutes.test.ts` 的 fetch stub 模式），点击两个 `role="tab"` 验证 hash 与空态切换，模拟 `hashchange`/重新挂载验证深链恢复。
- 门禁：前端 `corepack pnpm test`、`corepack pnpm lint`、`corepack pnpm run build`；根 `npm test`、`verify-upstream-baseline`、`verify-extension-map`、`verify-caddy-portal-routing`、`verify-dev-config`、`git diff --check`。
- 浏览器 smoke：需本地 `deploy/dev` Docker 栈；本次演练环境未运行 Docker，记录为未能验证并说明替代验证。
