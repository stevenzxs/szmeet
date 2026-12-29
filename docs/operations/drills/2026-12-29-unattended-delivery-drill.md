# D4 演练 1：无人值守交付流水线真实演练记录

- 演练日期：2026-12-29（+08:00）
- 演练分支：`stevenzxs/drill-unattended-delivery`（基于 `origin/main` `ef74d86`）
- PR：https://github.com/stevenzxs/szmeet/pull/81
- 执行方式：单个 worker 按 `skills/szmeet-unattended-delivery/SKILL.md` 从四件套到 PR 全绿执行；S1–S5 由同一 worker 分角色自查完成，**未冒充外部独立审查**。
- 人工确认边界：未合并 main、未发布、未触发 `release-szmeet.yml`、未部署、未改 `D:\knowledgebase`。

## 1. 演练目标与选题

目标：用真实、低风险、可自动验证的小改动跑通 G0→S1→S2→S3→S4→S5→S6 全流程，并留下可追溯证据。

选题（结合仓库现状查得）：
- `docs/frontend/pages/home.md` 与 `docs/test/verify-portal-pagination-recording.mjs` 已有 `#/home?tab=history` 深链约定，但 `HomePage.tsx` 点击「预定会议 / 会议历史」标签只改本地 state，不改写 hash，导致刷新/分享/后退丢失当前标签；
- `src/portal/route.ts` 的 `getHomeTab` 使用 `hash.includes('tab=history')`，会把 `#/home?foo=tab=history`、`#/home?tab=historyx` 误判为历史标签。

选择理由：真实用户可感知的边界/交互缺陷，纯前端、无 API/DB/权限/主题/样式变更，改动面小且可用现有 Vitest（含 jsdom 交互测试）自动化覆盖，风险低。

## 2. 四件套与交付记录路径

| 产物 | 路径 |
| --- | --- |
| 需求分析 | `docs/superpowers/specs/2026-12-29-home-tab-url-sync.md` |
| UI 设计稿（设计说明 + 交互说明，无视觉变化沿用 `docs/ui/meeting-suite-20261219.fig` 画板 02，不新增 `.fig`） | `docs/ui/home-tab-url-sync-design.md`、`docs/ui/home-tab-url-sync-interactions.md` |
| 测试用例 | `docs/test/regression-test-cases.md` 第二十节 `TC-NAV-001` |
| 架构设计稿 | `docs/superpowers/plans/2026-12-29-home-tab-url-sync-design.md` |
| 交付任务记录 | `docs/operations/delivery/drill-20261229-home-tab-url-sync.md` |
| 测试报告 | `docs/test/reports/test-report-20261229-1410-home-tab-url-sync.md` |
| 首页变更记录 | `docs/frontend/pages/home.md`（2026-12-29 条目） |

## 3. 改动摘要

- `upstream/plugnmeet-client/src/portal/route.ts`：新增 `HomeTab` 类型；`getHomeTab` 改用 `URLSearchParams` 精确解析 hash query 的 `tab === 'history'`；新增 `getHomeTabHash`。
- `upstream/plugnmeet-client/src/portal/pages/HomePage.tsx`：新增 `selectTab`，点击标签时立即切换并在 hash 不一致时写入 `#/home` / `#/home?tab=history`；保留 `hashchange` 监听。
- 测试：`route.test.ts` 增补严格解析/规范化用例；新增 jsdom 交互测试 `homeTabNavigation.test.ts`（真实点击、深链、旧参数规范化、外部 `hashchange`、不额外请求列表接口）。
- CI 修复（S6 真实失败）：`upstream/plugnmeet-server/pkg/models/product_email_code_test.go` 的 `fakeMailer` 增加 `sync.Mutex` 保护并发写入，修复 `go test -race` 数据竞争。

## 4. 各阶段命令与实测耗时

| 阶段 | 状态 | 关键命令（工作目录） | 实测结果 / 耗时 |
| --- | --- | --- | --- |
| G0 输入校验 | 通过 | `git fetch origin && git checkout -B stevenzxs/drill-unattended-delivery origin/main`；核对四件套路径与 `git status` | 基线 `ef74d86`；四件套写入并 `git status` 干净；2026-12-29 14:01 |
| S1 UI 补稿 | 通过 | 编写 `docs/ui/home-tab-url-sync-design.md`、`-interactions.md` 并更新 `docs/frontend/pages/home.md` | 覆盖状态/hash 契约/深浅主题/响应式/i18n/无障碍；无 `.fig` 视觉变更说明；14:02 |
| S2 前端实现 | 通过 | `corepack pnpm install --frozen-lockfile`（`upstream/plugnmeet-client`） | 9.3s（646 packages） |
| S2 前端实现 | 通过 | `corepack pnpm test`（`upstream/plugnmeet-client`） | 90 files / 924 tests 通过；Vitest 10.00s，`time` 10.786s |
| S2 前端实现 | 通过 | `corepack pnpm test src/portal/__tests__/route.test.ts src/portal/__tests__/homeTabNavigation.test.ts` | 2 files / 15 tests 通过；2.23s |
| S2 前端实现 | 通过 | `corepack pnpm lint`（`upstream/plugnmeet-client`） | oxlint + oxfmt（626 files）+ tsc 通过；4.033s |
| S2 前端实现 | 通过 | `corepack pnpm run build`（`upstream/plugnmeet-client`） | 通过（6236 modules，3.07s；`time` 4.349s；保留既有 `config.js` 与 LightningCSS `video:media-controls` 警告） |
| S3 后端实现 | 不适用 | — | 功能改动无 Go/API/DB/配置契约变化，未编造后端工作；S6 CI 失败后仅修复上游测试辅助代码并发写竞争 |
| S4 测试验收 | 通过（smoke 未跑） | `npm test`（根） | 89 tests / 89 pass；2.03s（`time` 2.890s） |
| S4 测试验收 | 通过 | `node scripts/verify-upstream-baseline.mjs && node scripts/verify-extension-map.mjs && node scripts/verify-caddy-portal-routing.mjs && node scripts/verify-dev-config.mjs && git diff --check` | 全部通过（3 components / 10 domains 39 paths / Caddy valid / dev config valid）；1.817s |
| S4 测试验收 | 通过 | `node docs/test/frontend-source-regression/brand-source-audit.mjs --config docs/test/frontend-source-regression/plugNmeet.brand-audit.json --root .` | 559 源文件、3 资源文件、0 违规；0.170s |
| S4 测试验收 | 未执行（如实记录） | `npm run smoke:portal` / `smoke:ui` / `smoke:meeting` / `smoke:auth` | 本机 Docker 守护进程不可用（`docker ps` 报 `npipe:////./pipe/dockerDesktopLinuxEngine` 连接失败）且 `http://localhost:18080/healthCheck` curl exit 7；替代验证为 jsdom 真实点击/hash 交互测试 + 生产构建 + 根契约测试。 |
| S5 独立审查 | 通过（同 worker 自查） | 按交付记录 R1–R7 清单逐项审查 diff/契约/安全/回归/边界/真实性/门禁 | 无阻塞问题；明确非外部独立审查 |
| S6 PR 全绿 | 通过（功能修复提交 `8c6d6e4`） | `gh pr create` → PR #81；`gh pr checks 81 --watch` | 首次运行 52461324050 失败（详见第 5 节）；修复后运行 52462727070 **5/5 全绿**：`node-contracts` 7s、`verify-scripts` 8s、`frontend` 34s、`recorder-go` 1m21s、`backend-go` 10m27s（2026-12-29 14:25 确认） |
| 人工确认 | 未开始 | — | 未合并/未发布/未部署，留待主人确认 |

## 5. 真实遇到的失败与修复

### 失败 1：本地 Docker 不可用导致 smoke 无法执行（S4）

- 现象：`docker ps` 报无法连接 `npipe:////./pipe/dockerDesktopLinuxEngine`；`curl -sS -m 3 http://localhost:18080/healthCheck` 返回 exit 7（连接被拒绝）。
- 处理：不在本任务启动/连接服务器；按技能如实记录无法执行 smoke，并给出替代验证（jsdom 交互测试覆盖真实点击/hash/ARIA/空态，全量 Vitest 924 项、前端 lint/build、根 89 项契约测试与四个 `verify-*`、源码品牌审计）。未伪造浏览器验证结果。

### 失败 2：S6 首次 PR CI `backend-go` 失败（`go test -race` 数据竞争）

- 首次运行：PR #81 run https://github.com/stevenzxs/szmeet/actions/runs/52461324050（提交 `1615afe`）。
- 结果：`node-contracts` pass 7s、`verify-scripts` pass 6s、`frontend` pass 31s、`recorder-go` pass 1m31s、`backend-go` **fail 9m31s**。
- 失败日志（`gh run view 52461324050 --job 162290680977 --log-failed`）：`WARNING: DATA RACE`，`fakeMailer.SendVerificationCode` 在 `upstream/plugnmeet-server/pkg/models/product_email_code_test.go:24-25` 被 `TestRegisterConcurrentFirstAdmin` 的多个 goroutine 并发写 `lastEmail`/`lastCode`；`pkg/models` race 测试失败（`pkg/controllers`、`pkg/config` 通过）。该失败与本次前端功能无关，但属于该 PR 的必需门禁。
- 修复：仅修改测试辅助代码 `product_email_code_test.go`，为 `fakeMailer` 增加 `sync.Mutex` 并在 `SendVerificationCode` 写字段时加锁（提交 `8c6d6e4`），不改产品逻辑、不跳过或删除门禁。
- 后续运行：https://github.com/stevenzxs/szmeet/actions/runs/52462727070（提交 `8c6d6e4`）；最终结果见第 6 节。

## 6. CI 最终结果

修复提交 `8c6d6e4` 的运行 https://github.com/stevenzxs/szmeet/actions/runs/52462727070（PR #81）经 `gh pr checks 81` 确认 5 项必需检查全部通过（2026-12-29 14:25 +08:00）：

| 检查 | 结果 | 耗时 | Job |
| --- | --- | --- | --- |
| `node-contracts` | pass | 7s | https://github.com/stevenzxs/szmeet/actions/runs/52462727070/job/162295273991 |
| `verify-scripts` | pass | 8s | https://github.com/stevenzxs/szmeet/actions/runs/52462727070/job/162295273898 |
| `frontend` | pass | 34s | https://github.com/stevenzxs/szmeet/actions/runs/52462727070/job/162295274277 |
| `backend-go` | pass | 10m27s | https://github.com/stevenzxs/szmeet/actions/runs/52462727070/job/162295274025 |
| `recorder-go` | pass | 1m21s | https://github.com/stevenzxs/szmeet/actions/runs/52462727070/job/162295273624 |

首次运行 52461324050（提交 `1615afe`）结果：`node-contracts` 7s pass、`verify-scripts` 6s pass、`frontend` 31s pass、`recorder-go` 1m31s pass、`backend-go` 9m31s fail（fakeMailer 数据竞争，见第 5 节）。

> 本次演练记录与交付记录最终回填作为文档提交追加到 PR #81 同一分支；提交后该文档提交会再次触发 PR Quality，最终 PR 头部检查状态以 `gh pr checks 81` 与 worker_done 汇报为准，不改写本记录中已实测的运行结果。

## 7. 结论与改进建议

结论：
- 无人值守交付流水线按 G0→S1→S2→S3→S4→S5→S6 跑通：四件套齐全、真实小改动实现、前端全量 924 项与精准 15 项测试通过、lint/build 通过、根 89 项契约测试与四个 `verify-*` 通过、源码品牌审计 0 违规。
- 唯一环境缺口是本地 Docker 未运行导致浏览器 smoke 未执行，已如实记录并提供 jsdom 交互测试 + 生产构建等替代验证，未伪造结果。
- S6 首次 CI 暴露真实门禁失败（上游测试辅助 `fakeMailer` 在 `-race` 下并发写数据竞争），按技能在分支内最小修复测试辅助代码后 5 项必需检查全绿；未跳过、删除或修改门禁，未合并/发布/部署。
- 演练中未发生代码功能回退或需求/设计歧义，不需要主人中途决策；需要主人确认的仅剩 PR 合并与是否补跑浏览器 smoke。

改进建议：
1. **CI 失败不区分改动范围**：纯前端改动仍需等待 `backend-go` 约 10 分钟；`TestRegisterConcurrentFirstAdmin` 暴露的上游测试辅助竞争此前在 PR #80 未命中（该次通过），建议单独提交/保持该 mutex 修复并考虑让 `-race` 关键包测试更稳定（本次已在同一门禁下修复，未改 workflow）。
2. **独立审查真实性**：本次 S5 为同一 worker 自查，建议正式演练/交付时调度独立 reviewer worker，或至少另开会话审查，以避免自查盲区。
3. **浏览器 smoke 环境**：演练前应确认 Docker Desktop 运行并启动 `deploy/dev`，否则 S4 的 smoke 四件套无法执行；建议在演练检查清单中前置声明该环境要求。
4. **上游补丁清单维护**：`docs/operations/upstream-patches.md` 已在后续收尾中登记本次 `pkg/models/product_email_code_test.go` 测试辅助修复（能力域 1 与已知特殊项 7）；后续上游同步需保留该测试辅助的互斥保护。
5. **UI 输入小改动口径**：无视觉变化时以设计说明 + 交互说明替代 `.fig` 三件套在本演练中可行，建议在技能文档中明确该口径与记录要求（本次已在需求/UI 文档和任务记录中说明沿用画板 02）。

## 8. 证据与链接

- PR：https://github.com/stevenzxs/szmeet/pull/81
- 首次失败 run：https://github.com/stevenzxs/szmeet/actions/runs/52461324050
- 修复后 run：https://github.com/stevenzxs/szmeet/actions/runs/52462727070
- 交付记录：`docs/operations/delivery/drill-20261229-home-tab-url-sync.md`
- 测试报告：`docs/test/reports/test-report-20261229-1410-home-tab-url-sync.md`
