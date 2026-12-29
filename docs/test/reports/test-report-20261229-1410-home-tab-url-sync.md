# 测试报告：首页会议列表标签页 URL 同步（TC-NAV-001）

## 1. 测试元信息

| 项目 | 内容 |
|------|------|
| **测试时间** | 2026-12-29 14:01 - 14:04 (+08:00) |
| **执行人** | D4 演练 worker（同一 worker 执行，非独立测试人员） |
| **测试环境** | Windows 工作区 + Node v24.21.0 + pnpm v12.29.0；本地 Docker 未运行 |
| **代码版本** | 分支 `stevenzxs/drill-unattended-delivery`（基于 `origin/main` `ef74d86`）+ 本次改动 |
| **关联需求/设计** | `docs/superpowers/specs/2026-12-29-home-tab-url-sync.md`、`docs/superpowers/plans/2026-12-29-home-tab-url-sync-design.md`、`docs/ui/home-tab-url-sync-design.md`、`docs/ui/home-tab-url-sync-interactions.md` |

## 2. 执行统计

| 命令（工作目录） | 结果 | 实测耗时 |
| --- | --- | --- |
| `corepack pnpm install --frozen-lockfile`（`upstream/plugnmeet-client`） | 通过（646 packages，lockfile up to date；`. prepare` 提示 `.git can't be found` 为既有 worktree 现象） | 9.3s（工具输出） |
| `corepack pnpm test src/portal/__tests__/route.test.ts src/portal/__tests__/homeTabNavigation.test.ts`（`upstream/plugnmeet-client`） | 通过：2 files / 15 tests | 2.23s |
| `corepack pnpm test`（`upstream/plugnmeet-client`） | 通过：90 files / 924 tests | 10.00s（`time` 10.786s） |
| `corepack pnpm lint`（`upstream/plugnmeet-client`） | 通过：oxlint、oxfmt（626 files）、`tsc --noEmit` | 4.033s |
| `corepack pnpm run build`（`upstream/plugnmeet-client`） | 通过：6236 modules；仅既有 `config.js` 未打包提示与 LightningCSS `video:media-controls` 警告 | 4.349s |
| `npm test`（根目录） | 通过：89 tests / 89 pass | 2.03s（`time` 2.890s） |
| `node scripts/verify-upstream-baseline.mjs && verify-extension-map && verify-caddy-portal-routing && verify-dev-config` | 全部通过（3 components / 10 domains 39 paths / Caddy valid / dev config valid） | 1.817s |
| `node docs/test/frontend-source-regression/brand-source-audit.mjs --config docs/test/frontend-source-regression/plugNmeet.brand-audit.json --root .` | 通过：559 源文件、3 资源文件、0 违规 | 0.170s |
| `git diff --check` | 通过（无输出） | <0.1s |

## 3. TC-NAV-001 详细结果

| 用例ID | 用例名称 | 优先级 | 预期 | 实际 | 状态 |
|--------|---------|--------|------|------|------|
| TC-NAV-001 | 首页切换标签同步 hash、深链恢复与严格 query 解析 | P2 | 2 files / 15 tests 通过；点击切换写入规范 hash、不额外请求列表；严格解析 `tab`；`hashchange` 跟随 | `Test Files 2 passed (2)`、`Tests 15 passed (15)`；全量 90 files / 924 tests 通过；lint/build 通过 | ✅ 通过 |

自动化覆盖明细（`src/portal/__tests__/route.test.ts` 8 项 + `src/portal/__tests__/homeTabNavigation.test.ts` 3 项，其余为同文件既有 route/manager shell 断言）：

- 点击 `#/home` 的「会议历史」→ `window.location.hash === '#/home?tab=history'`，显示「暂无会议历史」，`aria-selected="true"`；再点「预定会议」→ `#/home`，显示「暂无预定会议」；列表接口请求仍只有挂载时的 2 次。
- 深链 `#/home?tab=history&view=minutes` 初始显示会议历史；点击当前标签规范化为 `#/home?tab=history`。
- `#/home?foo=tab=history` 显示预定会议；外部 `hashchange` 到 `#/home?tab=history` / `#/home?tab=scheduled` 时视图与选中态跟随。
- `getHomeTab` 严格解析与 `getHomeTabHash` 规范化断言。

## 4. 未执行项与说明

- **浏览器 smoke（`smoke:portal` / `smoke:ui` / `smoke:meeting` / `smoke:auth`）未执行**：本机 Docker 守护进程不可用（`docker ps` 报 `npipe:////./pipe/dockerDesktopLinuxEngine` 连接失败），且 `http://localhost:18080/healthCheck` 连接被拒绝（curl exit 7），无法启动/连接本地 `deploy/dev` 栈。
- 替代验证：jsdom 中真实挂载 `HomePage`、真实点击 `role="tab"` 按钮、断言 `window.location.hash`、`aria-selected` 与两种空态渲染；前端生产构建通过。
- **后端 S3 不适用**：本次改动仅涉及前端 Portal 路由/页面与测试文档，无 Go 代码、API、数据库或配置契约变化，未运行容器化 Go 测试。
- 同一 worker 自查，不冒充外部独立测试人员；独立审查见交付任务记录 S5。
