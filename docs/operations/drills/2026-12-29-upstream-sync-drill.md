# D4 演练 2：上游同步技能与工具真实演练记录

日期：2026-12-29
演练分支：`stevenzxs/drill-upstream-sync`（基于 `origin/main` `ef74d86`）
环境：Windows，Node `v24.21.0`，pnpm `12.10.1`，Go `1.27.5`，Docker CLI `29.9.2`（daemon 未运行），`gh` 已登录 `stevenzxs`
范围约束：未合并 `main`、未发布、未部署、未触发 `release-szmeet.yml`、未触碰生产环境、未修改 `D:\knowledgebase`。

补充规则（主人 2026-12-29 确认）：**上游同步仅主人明确要求才执行**，不得作为无人值守交付流水线的自动阶段，不得定时/自动执行，也不在每次交付后默认检查或同步上游；`check` 发现新版本只做提示/记录，不自动 stage/apply/开同步 PR。本次演练中的真实上游合入仅为演练且已 revert，**实际上游同步需主人明确要求后才可执行**。

## 1. 目标与选型

目标：以真实上游最新版本为对象，完整执行一次 `check → stage → diff → 分类 → apply（含冲突处理）→ 回归 → 回滚验证`，验证 `scripts/upstream-sync.mjs`、`skills/szmeet-upstream-sync/SKILL.md`、`docs/operations/upstream-sync.md`、`docs/operations/upstream-patches.md` 与扩展点地图的可用性。

`node scripts/upstream-sync.mjs check` 实测结果（`source=release`）：

| 组件 | 锁定版本 | 锁定 commit | 最新版本 | 可升级 |
| --- | --- | --- | --- | --- |
| plugnmeet-server | v2.5.7 | `f84dd8b0144c64543ed0735daf19b6b6ec10c9a8` | v2.6.1 | 是（minor） |
| plugnmeet-client | v2.5.6 | `3f56d49936eebe2a49605878000cdb480c028f96` | v2.6.1 | 是（minor） |
| plugnmeet-recorder | v2.3.2 | `aaaf9ba29bebd9c53798a659640fb59eea0b2704` | v2.3.3 | 是（patch） |

选型：**plugnmeet-recorder v2.3.2 → v2.3.3**。理由：三个组件中差异最小（48 个文件、24 个变更、1 个冲突；server 349 变更/24 冲突，client 542 变更/46 冲突），且为 patch 级升级，符合“变更量最小、风险最低”的选取原则。server 与 client 均完成 check + stage + diff 分类报告，不强行合入。

**关键结论**：recorder v2.3.3 虽然差异最小，但包含跨组件协议变更（variant 作用域的转码队列 subject/durable），与锁定的 server v2.5.7 **不兼容**。因此本次真实合入在演练分支完成并验证后已 revert，**不成立为可交付的上游基线升级**，未更新 `contracts/upstream.lock.json`、`docs/operations/upstream-baseline.md`、`docs/operations/upstream-patches.md`、`CHANGELOG.md`。详见第 4.3 节。

## 2. 真实命令与输出摘要

### 2.1 check

```bash
node scripts/upstream-sync.mjs check --json
node scripts/upstream-sync.mjs check
```

输出（非 JSON 形式）：

```text
plugnmeet-server: locked v2.5.7 -> latest v2.6.1 [UPDATE AVAILABLE] (mynaparrot/plugNmeet-server, source=release)
plugnmeet-client: locked v2.5.6 -> latest v2.6.1 [UPDATE AVAILABLE] (mynaparrot/plugNmeet-client, source=release)
plugnmeet-recorder: locked v2.3.2 -> latest v2.3.3 [UPDATE AVAILABLE] (mynaparrot/plugNmeet-recorder, source=release)
```

退出码 0；三组件均通过 `releases/latest` 命中，无需回退 tags API。

### 2.2 stage（不写 `upstream/`）

staging 目录：`C:\Users\ZL\AppData\Local\Temp\opencode\drill-upstream-sync\stage`（manifest `updatedAt=2026-12-29T06:01:49.646Z`）。

```bash
node scripts/upstream-sync.mjs stage --component recorder --ref v2.3.3 --out <stage>
node scripts/upstream-sync.mjs stage --component server --ref v2.6.1 --out <stage>
node scripts/upstream-sync.mjs stage --component client --ref v2.6.1 --out <stage>
```

- 耗时实测：recorder 3s、server 9s、client 11s（含下载 base + theirs tarball 与解压）。
- 三次 stage 后 `git status --short upstream/` 均为空，确认 staging 未改写 `upstream/`。
- stage 目录布局符合文档：`manifest.json`、`components/<name>/base/`、`components/<name>/theirs/`，同一 stage 目录可合并三组件记录。

### 2.3 diff 三路分类报告

```bash
node scripts/upstream-sync.mjs diff --stage <stage> --component <name> [--json]
```

| 组件 | 总文件 | changed | 冲突 | 状态分布 | 分类（安全修复/协议依赖/新功能/重构） |
| --- | --- | --- | --- | --- | --- |
| recorder | 48 | 24 | 1 | theirs-only 21、theirs-deleted 1、conflict 1、local-only 1 | 0 / 2 / 7 / 14（人工覆盖后，见下） |
| server | 407 | 349 | 24 | theirs-only 181、local-only 109、conflict 24、theirs-deleted 35 | 21 / 3 / 109 / 107 |
| client | 846 | 542 | 46 | theirs-only 312、local-only 180、conflict 46、theirs-deleted 4 | 11 / 2 / 202 / 147（人工覆盖后） |

- 有冲突时 `diff` 退出码为 2，报告完整输出。
- 人工分类修正（演示 `--classify` 与 `overrides.json`）：
  - `plugnmeet-recorder:.release-please-manifest.json=refactor`（原启发式判为 feature，实为版本元数据变更）；
  - `plugnmeet-client:package.json=protocol-deps`、`plugnmeet-client:pnpm-lock.yaml=protocol-deps`（原启发式因内容命中 security 关键词误判为 `security`，掩盖了依赖清单属性）。
  - 最终 `<stage>/overrides.json` 含三条覆盖；人工覆盖来源在报告中以 `[override]` 标记。
- recorder 变更分类摘要：
  - `protocol-deps`：`go.mod`、`go.sum`（`plugnmeet-protocol` 1.6.3→1.7.0、`chromedp` 0.21.0→0.24.8、`nats.go` 1.55→1.56、Go 1.27.3→1.27.4 等）。
  - `feature`：NATS WebSocket + `CustomInboxPrefix`、recorder variant 注册与过滤、Chrome 失败模式检测增强、`pkg/config/utils.go`、`pkg/config/config_test.go`、`pkg/app/fx_app.go`、`pkg/config/hooks.go` 删除（hooks 改用 `plugnmeet-protocol/hooks`）、版本更新等。
  - `conflict`：`upstream/plugnmeet-recorder/pkg/recorder/chrome.go`（本地脱敏定制 vs 上游 Chrome 失败检测重写）。
  - `local-only`：`pkg/recorder/chrome_test.go`（本地新增的脱敏单测）。
- server 分类要点：24 个冲突覆盖全部高风险管理域——`go.mod`、`pkg/app/{application,fx_app,router}.go`、`pkg/config/{config,insights}.go`、`pkg/controllers/insights.go`、`pkg/insights/insights.go`、`pkg/models/{insights,insights_agent,insights_handler,janitor,janitor_insights,recording_dispatch,recording_dispatch_test,room,room_create,room_end}.go`、`pkg/services/db/room_modify.go`、`pkg/services/insights/{insights_service,room_agent,room_agent_test,task_transcription}.go`、`pkg/services/nats/js_stream.go`；上游另有 35 个文件被删除（`plugnmeet-insights` 模块拆分迁移），其中多处为本地已定制路径，冲突风险最高。
- client 分类要点：46 个冲突集中在 `package.json`、`pnpm-lock.yaml`、`vite.config.ts`、`src/index.tsx`、`src/login.html`（本地有意删除、上游修改）、主题样式、i18n、footer/header/chat/participants/polls/transcription 等几乎全部能力域，与补丁清单第 9/10 域“高冲突风险”判断一致。

## 3. 时间线与耗时

| 时间（+0800） | 步骤 | 耗时/结果 |
| --- | --- | --- |
| 14:00:42 | 起点 `origin/main` `ef74d86`，切换演练分支 | 成功 |
| ~14:00 | 基线 `npm test` | 89/89 pass，0.66s |
| ~14:01 | `check`（JSON + 文本） | 成功，均 `UPDATE AVAILABLE` |
| 14:01:23–14:01:49 | 三次 `stage`（recorder/server/client） | 3s / 9s / 11s，`upstream/` 无改动 |
| ~14:02 | 三组件 `diff --json` + 人工分类覆盖 | 全部退出码 2（存在冲突），分类报告完整 |
| ~14:02 | recorder `go test ./...`（合并前基线） | pass（含首次依赖下载 24s） |
| 14:03:55 | recorder `apply` 真实执行 | 22 actions / 1 conflict，退出码 2 |
| ~14:04 | 人工解决 `chrome.go` 冲突、`gofmt`、recorder 测试/构建、根门禁、verify 脚本、`verify:builds` | recorder test/build pass；根门禁 pass；`verify:builds` server/recorder FAIL（Docker daemon 未运行）、client PASS |
| 14:05:02 | 提交演练合入 `571286d`（23 files, +632/-352） | 成功 |
| 14:05:06 | 回滚验证 `git revert --no-edit 571286d` → `9f49148` | 1s，成功 |
| ~14:06 | 验证回滚后树哈希、diff、recorder 测试 | 与 `ef74d86` 完全一致，测试 pass |

## 4. 遇到的真实失败、修复与决策

### 4.1 工具缺陷：`apply` 非 JSON 模式崩溃

执行文档中的命令：

```bash
node scripts/upstream-sync.mjs apply --stage <stage> --component recorder --dry-run
```

真实结果：

```text
DRY RUN: no files will be modified.
ERROR: result.actions is not iterable
```

退出码 1。根因：`applyStage()` 返回的报告只有 `components[].actions`，没有顶层 `actions`，而 `main()` 非 JSON 分支直接遍历 `result.actions`。**实际执行时文件合并动作已在抛错前完成**，仅是打印阶段失败，容易误判未生效。
临时绕过：使用 `apply --json`（输出合法 JSON，按退出码 2 表示冲突）。另发现 `apply --dry-run --json` 会在 JSON 前打印 `DRY RUN: no files will be modified.`，导致 stdout 不是纯 JSON，需改读 `<stage>/apply-report.json`。

### 4.2 冲突：`pkg/recorder/chrome.go`

- 本地定制（提交 `08c1e17`，补丁清单第 8 域）：日志中的 `joinUrl` 使用 `redactJoinURL()` 脱敏 `access_token`，并新增 `pkg/recorder/chrome_test.go`。
- 上游 v2.3.3：重写 Chrome 失败检测（`stopChrome` + `sync.Once`、`chromedp.Detached`、`browser.LostConnection`、`ErrTargetDetached` 处理），同一 `launchChrome` 函数内修改了日志相关上下文。
- 决策：整体采纳上游 v2.3.3 `chrome.go` 的失败检测实现，再重新合入本地 `redactJoinURL()` 与日志调用；保留 `chrome_test.go`。冲突原因与补丁清单一致，无设计冲突。
- `apply` 报告：22 个动作（add 4、overwrite 17、delete-local 1；含删除 `pkg/config/hooks.go`、新增 `.github/ISSUE_TEMPLATE/*` 与 `pkg/config/{utils.go,config_test.go}`），冲突文件未被覆盖。
- 解决后再次运行 `diff`：仍以退出码 2 报告 `pkg/recorder/chrome.go` 为 `conflict`。原因是工具只做三方树逐文件比较，没有“已解决/已知本地差异”状态；只要保留本地定制，本地与 theirs 不同就永远判冲突。这使 SOP 第 5 步“人工解决冲突后重跑 diff 确认无冲突”在保留定制场景下**无法达成**，需记录为工具/文档缺陷。

### 4.3 跨组件协议依赖：recorder v2.3.3 不能与 server v2.5.7 独立上线

这是本次演练最重要的发现：

- recorder v2.3.3 通过 `plugnmeet-protocol v1.7.0` 的 `utils.GetTranscodingJobSubject` / `utils.GetTranscoderConsumerDurable` 使用 variant 作用域的转码队列：
  - 发布 subject：`pnm-RecorderTranscoderJobs.0`（`FULL_SCREEN_CLOUD_RECORDING`）；
  - 拉取 durable consumer：`transcoderWorker_0`。
- 锁定 server v2.5.7 仍为旧协议：
  - `pkg/services/nats/js_stream.go` 创建的 JetStream stream subject 仅为精确的 `pnm-RecorderTranscoderJobs`，consumer durable 为 `transcoderWorker`；
  - `pkg/services/nats/js_stream.go` 与 `pkg/controllers/nats_auth_controller.go` 未授权/未适配 `.0` subject 与 `transcoderWorker_0` durable；
  - `pkg/models/recording_modify.go` 等仍向旧 subject 发布。
- recorder 的 `startTranscodingService()` 会按 `transcoderWorker_0` 获取 consumer，失败即 `Fatalln`；`both` 模式（本地 dev 配置即为 `mode: "both"`）会启动失败；即使绕过消费，发布到 `.0` 也无法被 server v2.5.7 的 stream 捕获，且 NATS auth 会拒绝权限。
- 上游 server v2.6.1 才包含对应适配：stream subject 改为 `%s.*`、按 variant 创建两个 durable consumer、放宽 recorder NATS 权限、发布方改用 variant subject（见 server `js_stream.go`、`nats_auth_controller.go`、`recording_modify.go` 的 diff）。
- 结论：**recorder 单组件真实合入不成立**。演练分支保留真实合入与回归证据后执行 revert；不更新 lock/baseline/patches/CHANGELOG，避免产生虚假的“可运行基线”。后续若升级 recorder，必须与 server v2.6.x（含 protocol v1.7.0 与 NATS 权限/队列改造）协同升级或先回移兼容层。

### 4.4 其它真实观察

- `diff` 遍历本地目录时未忽略 `node_modules/`、`dist/`：`verify:builds` 在 `upstream/plugnmeet-client` 执行 `pnpm install && build` 后，`diff --component client` 的 `totalFiles` 从 846 暴涨到 56865，分类汇总失真。清理本次生成的 `node_modules`/`dist`（均为未跟踪产物）后恢复 846。
- `verify:builds` 使用 `--write-report` 会改动受版本控制的 `docs/operations/p0-build-report.md`（含本机路径与 ANSI 输出差异）；本次已 `git checkout --` 复原，未纳入提交。
- `--classify` 重复传参时 `parseArgs` 的 `flags` 对象只保留最后一个；需要多次调用分别写入覆盖。
- `verify-upstream-baseline.mjs` 只校验 lock 格式、marker/LICENSE 与嵌套 `.git`，不校验源码树内容是否匹配 lock commit；演练合入 recorder v2.3.3 期间 lock 仍为 v2.3.2，该脚本仍输出 valid。

## 5. 回归结果

| 检查 | 范围/命令 | 结果 |
| --- | --- | --- |
| 根契约测试（合并前） | `npm test` | PASS：89 tests / 89 pass |
| 根契约测试（recorder 演练合入后） | `npm test` | PASS：89 / 89 |
| 基线校验 | `npm run verify:baseline`（`verify-upstream-baseline.mjs`） | PASS：3 components |
| 扩展点地图 | `node scripts/verify-extension-map.mjs` | PASS：10 domains, 39 upstream paths |
| Caddy 路由 | `node scripts/verify-caddy-portal-routing.mjs` | PASS |
| dev 配置 | `node scripts/verify-dev-config.mjs` | PASS |
| 空白检查 | `git diff --check` | PASS |
| recorder Go 测试（合并前/后/回滚后） | `cd upstream/plugnmeet-recorder && go test ./...` | PASS（合并后 `pkg/config` 0.030s、`pkg/recorder` 1.538s；回滚后 PASS） |
| recorder Go 构建（合并后） | `go build ./...` | PASS |
| recorder 竞态测试 | `go test -race ./pkg/config ./pkg/recorder` | 未验证：本机无 gcc，`-race requires cgo` |
| 根构建核验（合并后） | `npm run verify:builds` | 部分：server/recorder FAIL（Docker daemon 未运行：`npipe:////./pipe/dockerDesktopLinuxEngine` 不存在）；client install/test/build PASS（24.1s，基于未变更的 client v2.5.6） |
| 前端单独门禁 | `corepack pnpm test/lint/build` | 未单独执行（本次未改 client；CI frontend 在 PR 上运行）；client 的 install/test/build 已由 `verify:builds` PASS 覆盖 |
| server Go 测试 | 锁定镜像 `go test ./... && go build ./...` 与 `-race` | 未执行：本次未合入 server，且 Docker daemon 不可用 |
| 本地 dev 栈 smoke | `smoke:meeting/auth/portal/ui` | 未执行：Docker daemon 未运行，无法拉起 compose 栈 |
| CI 必需检查 | PR 上 `node-contracts`、`verify-scripts`、`frontend`、`backend-go`、`recorder-go` | 见 PR 检查结果，等待全绿 |

## 6. 回滚验证结果

- 旧基线备份路径：lockfile 记录旧 tag/commit（recorder `v2.3.2` / `aaaf9ba29bebd9c53798a659640fb59eea0b2704`）；staging 目录保留 `components/plugnmeet-recorder/base/`（锁定 commit 解包，可用 `--ref v2.3.2` 重新 stage）；本地 `upstream/` 商品定制均已在 `ef74d86` 提交，工作区干净。
- 演练提交：`571286d drill(upstream): trial merge plugnmeet-recorder v2.3.2 -> v2.3.3 with conflict resolution`。
- 真实回滚命令：`git revert --no-edit 571286d` → 生成 `9f49148`，耗时 1s，退出码 0。
- 恢复校验：
  - `git rev-parse ef74d86:upstream/plugnmeet-recorder` 与 `git rev-parse HEAD:upstream/plugnmeet-recorder` 均为 `3e723b15865a8543b7025442627e29b46299d633`；
  - `git diff --stat ef74d86 HEAD -- upstream/` 为空；
  - 回滚后 recorder `go test ./...` PASS。
- 未触碰生产环境、未部署、未发布、未合并 main、未触发 `release-szmeet.yml`；旧 tag/digest 方案未在真实发布环境验证（本演练不发布，发布层回滚沿用 `docs/operations/upstream-sync.md` 第 9 节与 `szmeet-deploy-help`）。

## 7. 改进建议

### 工具（`scripts/upstream-sync.mjs`）

1. 修复 `apply` 非 JSON 输出：返回或推导顶层 `actions`（或改为遍历 `result.components[].actions`），并补充对应单测，确保 `apply`/`--dry-run` 打印不抛错。
2. `--dry-run --json` 不要把提示行写到 JSON stdout（改到 stderr 或 JSON 字段 `dryRun`），保证 stdout 可被 `JSON.parse`。
3. `diff`/`snapshotTree` 忽略 `.gitignore` 规则与常见生成目录（至少 `node_modules/`、`dist/`、`.pnpm-store/`），或提供 `--tracked-only`，避免构建产物污染三路比较。
4. 增加冲突解决状态支持（如 `<stage>/resolutions.json` 或 `--resolve <component>:<path>`），让“人工解决后重跑 diff 确认无冲突”在保留产品定制时也可验证；或者在报告中将 `same-change`/`local-only` 与可行动变更分开统计。
5. 分类启发式顺序调整：依赖清单/锁文件路径优先判为 `protocol-deps`，再考虑内容安全关键词，避免 `package.json`/`pnpm-lock.yaml` 被误判为 `security`；支持一个文件多标签或至少修正优先级。
6. `--classify` 支持重复参数（当前重复 `--classify` 仅最后一个生效）或文档明确“每次调用写一条覆盖”。
7. 建议在 `diff` 输出中增加跨组件协议依赖提示或让 SOP 增加兼容性检查步骤（至少检索 `plugnmeet-protocol` 主版本/依赖变更涉及的 NATS subject、consumer durable、proto 字段）。
8. `verify-upstream-baseline.mjs` 可增加 `--strict` 模式：校验源码树摘要与 lock commit 对齐，或至少校验 lock 与组件内版本文件（如 `version/version.go`、`package.json`、`.release-please-manifest.json`）一致，避免“lock 未更新但树已升级”仍判 valid。

### 补丁清单（`docs/operations/upstream-patches.md`）与扩展点地图

1. 第 8 域“录制状态与录制文件下载鉴权”补充跨组件协议说明：`plugnmeet-recorder v2.3.3+` 使用 variant 作用域转码 subject `pnm-RecorderTranscoderJobs.<variant>` 与 durable `transcoderWorker_<variant>`，必须与 `plugnmeet-server v2.6.x` 的 `js_stream.go`、`nats_auth_controller.go`、`recording_modify.go` 协同升级；单独升级 recorder 会破坏转码与 NATS 授权。
2. 第 8 域记录本地 `chrome.go` 定制仅为 `redactJoinURL` 日志脱敏，`chrome_test.go` 必须保留；上游 `chrome.go` 失败检测重写可按“取上游 + 重新应用脱敏”解决冲突。
3. 扩展点地图可在第 8 域补充 `pkg/services/nats/js_stream.go`（转码 stream/consumer subject 与 durable）与 `pkg/controllers/nats_auth_controller.go`（recorder NATS 权限）作为协议契约观察点。
4. 下次真实升级 recorder 时需同步更新 `contracts/upstream.lock.json`、`upstream-baseline.md`、`upstream-patches.md`、`CHANGELOG.md`，并注明 server 侧最低兼容版本。

### 文档与 SOP（`docs/operations/upstream-sync.md`、技能）

1. 选型阶段增加“跨组件协议耦合预检”：对目标版本与锁定版本的依赖清单、NATS subject/durable、protobuf/proto 生成物、NATS auth 权限做交叉比对；若存在耦合，应明确选择协同升级或将验证记录为“不可独立合入”。
2. SOP 第 5 步注明：在保留本地定制时，`apply` 后重跑 `diff` 仍会报告该文件为 `conflict`（直到下次基线更新），需要人工以 `git diff`/单测与 `apply-report.json` 证明冲突已处理，并在报告更新时说明。
3. 文档注明当前 `apply` 非 JSON 输出缺陷与 `--dry-run --json` 混合输出问题，待工具修复后删除提示。
4. 建议 `verify:builds` 提供不写仓库文件的默认模式，避免本地演练污染 `docs/operations/p0-build-report.md`。

### 缺陷整改状态（2026-12-29，跟进 PR #82）

- 已在跟进 PR #82（分支 `stevenzxs/pr80-review-fixes`）修复：`apply` 非 JSON 输出崩溃、`--dry-run --json` 混合输出、冲突解决记录（`resolutions.json` / `--resolve`）、重复 `--classify` 参数、依赖清单误判 security、`diff` 忽略 `node_modules`/`dist`/`.vite` 等目录、`verify-upstream-baseline.mjs` 版本标记校验；并在 `docs/operations/upstream-sync.md`、`docs/operations/upstream-patches.md`、`docs/architecture/upstream-extension-points.md` 与技能文档补充跨组件兼容性检查门禁与上述主人规则。
- 本记录中的跨组件协议耦合结论（recorder v2.3.3 不可与 server v2.5.7 独立合入）已写入补丁清单第 8 域与跨组件协议耦合章节。
- 仍未处理：`verify:builds --write-report` 仍会写 `docs/operations/p0-build-report.md`（建议项未改）；Docker 容器化回归与 recorder `-race` 仍受本机环境限制未重新验证。

## 8. 未验证项与未决问题

- Docker daemon 未运行，导致：server Go 测试/构建与 `-race`、recorder 容器化 `golang:1.27` 测试、本地 dev 栈 smoke 四件套、真实联邦/录制回归均未执行；本记录不将其视为通过。
- 本机缺少 gcc/cgo，recorder `-race` 测试未执行。
- server v2.6.1 与 client v2.6.1 仅完成 check/stage/diff 分类，未做合入与冲突解决；server 因 `plugnmeet-insights` 模块拆分与 24 个冲突需单独评估。
- recorder v2.3.3 与 server v2.5.7 的联调未实际启动（受 Docker 限制），兼容性结论基于源码/协议对比（subject、durable、NATS 权限、启动时 consumer 获取），若后续在容器中验证需补充实录。
- 未更新任何 lock/baseline/patches/CHANGELOG，因为本次真实合入不成立（跨组件协议不兼容）；最终 PR 仅包含本演练记录。
