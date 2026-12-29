# SZMeet 上游同步 SOP

配套技能：`skills/szmeet-upstream-sync/SKILL.md`。工具：`scripts/upstream-sync.mjs`（测试：`scripts/upstream-sync.test.mjs`）。

## 触发条件（仅主人明确要求）

- 上游同步是**仅由主人明确要求触发**的独立操作（例如主人说「同步上游 / 升级上游到 vX」）。
- 不得作为无人值守交付流水线的自动阶段，不得定时/自动执行，也不要在每次交付后默认检查或同步上游。
- `check` 发现上游有新版本时只做提示/记录，**不自动**执行 `stage`/`apply`/开同步 PR；只有主人明确要求同步时才执行后续步骤。
- 上游同步演练也遵循同一规则：仅在主人明确要求时做真实合入；演练记录需注明实际同步需主人明确要求。

## 前置事实

- 锁定基线：`contracts/upstream.lock.json`（version 1，含 component 的 `name` / `repo` / `tag` / 40 位 `commit` / `path` / `markerFile`）。
- 能力域地图：`docs/architecture/upstream-extension-points.md`（10 能力域 / 39 路径，`node scripts/verify-extension-map.mjs` 校验）。
- 补丁清单：`docs/operations/upstream-patches.md`（每个能力域的本地定制路径、提交、风险与回归点，每次同步后更新）。
- 旧工具 `scripts/import-upstream.mjs` 只用于首次导入或整目录重导入，会删除目标目录并覆盖定制，**不可用于升级**；脚本已加警告指向本 SOP。

## 同步流程

### 1. check：检测上游版本

```bash
node scripts/upstream-sync.mjs check
node scripts/upstream-sync.mjs check --json
node scripts/upstream-sync.mjs check --fail-on-update
```

- 读取 lockfile 对每个组件查询 GitHub `releases/latest`，失败回退 `/tags?per_page=50`；`GITHUB_TOKEN` 可选（提高限流额度）。
- SemVer 比较支持预发布标识：`v2.6.1-rc.1 < v2.6.1-rc.2 < v2.6.1`、`v2.6.1-alpha < v2.6.1-alpha.1`。
- 离线/网络失败输出明确错误并非零退出；记录锁定版本、最新版本与是否可升级。
- `--fail-on-update`：存在 `updateAvailable=true` 的组件时以退出码 **3** 结束（便于脚本/人工判断），否则 0；不会自动触发任何同步动作。
- `check` 结果只做提示/记录：不自动进入 stage/diff/apply，也不自动开 PR。
- 记录同步任务（可参考 `docs/operations/delivery/_template.md` 建立记录）。

### 1.1 跨组件兼容性检查门禁

server 与 recorder（以及 client 与协议生成物）通过 `plugnmeet-protocol`、NATS subject/durable、NATS 鉴权权限和录制/转码协议耦合，**不得只看单组件版本差**，选型/合并前必须成对评估：

- 对比 `go.mod`/`package.json`/`pnpm-lock.yaml` 中共享协议依赖版本（尤其 `plugnmeet-protocol` 与 `plugnmeet-protocol-js`）。
- 对比 NATS JetStream stream subjects、consumer durable 与发布方/消费方 subject 命名（重点：`upstream/plugnmeet-server/pkg/services/nats/js_stream.go`、`upstream/plugnmeet-server/pkg/controllers/nats_auth_controller.go`、`upstream/plugnmeet-server/pkg/models/recording_modify.go` 与 recorder 转码队列代码）。
- 对比 proto/API 字段与鉴权权限变更；若目标版本要求跨组件联动，则必须协同升级（server+recorder 一起合入并回归）或在同步任务记录中明确标注「单组件不可独立合入」。
- 已知实例（来自上游同步演练，记录见 `docs/operations/drills/2026-12-29-upstream-sync-drill.md` / PR #83）：`plugnmeet-recorder v2.3.3` 使用 variant 作用域转码 subject `pnm-RecorderTranscoderJobs.<variant>` 与 durable `transcoderWorker_<variant>`，与锁定的 `plugnmeet-server v2.5.7` 的 stream subject/durable/NATS 授权不兼容；单独合入 recorder v2.3.3 不成立，需与 `plugnmeet-server v2.6.x` 协同升级或回移兼容层。
- 回归必须覆盖跨组件路径（转码任务发布/消费与 NATS 权限），不能只跑单组件测试。
- 按主人最新规则，上游同步（含真实上游合入演练）仅在主人明确要求时执行；历史演练记录中的实际合入仅为演练且已回退，不代表默认应执行同步。

### 2. stage：下载 base 与目标版本到临时目录

```bash
node scripts/upstream-sync.mjs stage --component server --ref <tag-or-commit> --out <stage-dir>
node scripts/upstream-sync.mjs stage --component client --ref <tag-or-commit> --out <stage-dir>
node scripts/upstream-sync.mjs stage --component recorder --ref <tag-or-commit> --out <stage-dir>
```

- 组件名支持 `server`/`plugnmeet-server` 等别名。
- `--ref` 仅接受 `vX.Y.Z[-pre]` 形式标签或 40 位小写 commit SHA；其他值（如分支名、简写 SHA、`..`）直接报错。
- base 使用 lockfile 的 `commit`，theirs 使用校验后的 `--ref`。
- **下载信任边界**：默认直连 GitHub 官方端点（`https://codeload.github.com/<repo>/tar.gz/<ref>`，失败回退 `https://api.github.com/repos/<repo>/tarball/<ref>`）。第三方代理默认关闭，仅在显式 `--proxy <url>` 或环境变量 `UPSTREAM_SYNC_PROXY` 时启用（仅允许 http/https URL）；启用代理时其会看到下载请求与内容，只应使用受信任代理。旧的 `GITHUB_PROXY` 环境变量不再被本工具使用。
- 网络请求带超时（API 30 秒、tarball 120 秒）；使用 `AbortSignal.timeout` 中止。
- `--out` 必须是仓库外的外部目录（不得等于或位于仓库根内，避免污染/覆盖仓库）；默认在系统临时目录创建。staging 布局：`<stage-dir>/manifest.json`、`components/<name>/base/`、`components/<name>/theirs/`；**不会写 `upstream/`**。
- 解包安全：临时解包目录建在目标目录父目录下（同文件系统，避免跨盘 `EXDEV`；`rename` 仍失败时回退递归复制）；解包前列出 tar 成员，拒绝绝对路径、`..` 路径段以及符号链接/硬链接成员。
- 同一 `<stage-dir>` 可连续 stage 多个组件，manifest 合并记录。

### 3. diff：三路比较与分类

```bash
node scripts/upstream-sync.mjs diff --stage <stage-dir>
node scripts/upstream-sync.mjs diff --stage <stage-dir> --component server --json
node scripts/upstream-sync.mjs diff --stage <stage-dir> \
  --classify "plugnmeet-server:pkg/foo.go=security" \
  --classify "plugnmeet-client:package.json=protocol-deps"
node scripts/upstream-sync.mjs diff --stage <stage-dir> --resolve "plugnmeet-recorder:pkg/recorder/chrome.go=upstream chrome.go + keep redactJoinURL"
```

- 目录遍历忽略 `node_modules`、`dist`、`.vite`、`.cache`、`coverage` 等构建/依赖目录；对 git 工作区同时使用 `git ls-files --cached --others --exclude-standard` 遵循 `.gitignore`，避免本地 `pnpm install`/`build` 产物污染 diff 统计。
- `--classify` 与 `--resolve` 均可重复传入；重复 flag 都会写入 stage 的 `overrides.json` / `resolutions.json`（不再只保留最后一个）。
- 分类优先级：依赖清单/锁文件与协议/schema/迁移路径先按结构判为 `protocol-deps`，再考虑内容安全关键词，避免 `package.json`/`pnpm-lock.yaml` 因含 "security" 字样被误判为 `security`。
- **冲突解决记录**：人工解决冲突并保留本地产品定制后，用 `--resolve "<component>:<path>[=note]"` 写入 `<stage>/resolutions.json`；后续 `diff` 仍保留 `status=conflict` 与 `resolved=true`/`resolution` 字段，但不再计入未解决 `conflicts`、退出码按无未解决冲突处理（0）；`apply` 对已解决冲突保留本地文件并记录 `keep-local-resolved`，不覆盖本地。
- diff 不修改 `upstream/`；有**未解决**冲突时退出码 2，无未解决冲突 0。

逐文件比较 base / 当前 `upstream/<path>` / theirs：

| 状态 | 含义 | apply 处理 |
| --- | --- | --- |
| `unchanged` | 三方相同 | 跳过 |
| `theirs-only` | 本地未改、上游改了（或新增） | 更新/新增为 theirs |
| `theirs-deleted` | 本地未改、上游删除 | 删除本地文件 |
| `local-only` | 仅本地改动 | 保留 |
| `local-deleted` | 仅本地删除、上游未改 | 保留本地删除 |
| `same-change` | 双方做了相同改动 | 无需处理 |
| `conflict` | 双方都改且内容不同 | **不覆盖**，列入冲突清单，退出码 2 |

分类启发式（可解释、可用 `--classify "<component>:<path>=<category>"` 人工覆盖并写入 `<stage-dir>/overrides.json`）：

- `security`（安全修复）：路径命中认证/安全/加密/权限/校验等关键词，或改动内容包含 CVE/security/vulnerab/sanitiz/xss/csrf/hmac/bcrypt 等关键词；
- `protocol-deps`（协议依赖）：`go.mod`/`go.sum`/`package.json`/`pnpm-lock.yaml` 等依赖清单，或 `.proto`/GraphQL/OpenAPI/schema/sql_dump/migration 路径；
- `refactor`（重构）：修改前后行相似度 >= 0.80（格式化/重构）或文件被上游删除；
- `feature`（新功能）：其余新增或实质变更文件。

`diff` 有冲突时退出码为 2（报告仍完整输出）；无冲突时为 0。

### 4. 按 10 能力域合并冲突

- 对照 `docs/architecture/upstream-extension-points.md` 的能力域与 `docs/operations/upstream-patches.md` 的补丁条目决定冲突取舍：保留产品定制契约，必要时采纳上游修复并补充产品测试。
- 若上游改动导致扩展点路径/符号变化，先调整产品实现，再更新扩展点地图。

### 5. apply：保守合入 `upstream/`

```bash
node scripts/upstream-sync.mjs apply --stage <stage-dir> --dry-run
node scripts/upstream-sync.mjs apply --stage <stage-dir>
```

- 默认要求 `upstream/<component>` 无未提交改动（`--allow-dirty` 才跳过检查）；不会无条件 `rm -rf upstream/`，只按文件保守更新。
- 安全校验：`--stage` 目录必须在仓库之外；`manifest.json` 中 `baseDir`/`theirsDir` 解析后必须位于 stage 内，组件 `path` 必须位于 `upstream/` 且不得逃出仓库根，任何路径逃逸直接拒绝。
- 输出行为：非 JSON 模式逐条打印 `action`（不再因顶层 `actions` 缺失崩溃）；`--dry-run --json` 时 stdout 仅输出合法 JSON（含 `dryRun` 与顶层 `actions` 数组，不再混入提示行）；`--dry-run` 非 JSON 模式提示行只写 stdout 提示、不修改文件。
- 冲突文件保持本地内容不变并返回退出码 2；人工解决冲突后用 `diff --resolve` 记录（或直接在 `resolutions.json` 中登记）并重跑 `diff` 确认无未解决冲突，再执行全量回归。
- 每次 apply 写入 `<stage-dir>/apply-report.json`（动作、冲突列表）。
- 回滚：应用前提交或确认干净工作区；异常用 `git checkout -- upstream/<component>` 或 `git revert` 恢复。

### 6. 全量回归

```bash
npm test
node scripts/verify-upstream-baseline.mjs
node scripts/verify-extension-map.mjs
node scripts/verify-caddy-portal-routing.mjs
node scripts/verify-dev-config.mjs
git diff --check
```

前端（`upstream/plugnmeet-client`）：`corepack pnpm install --frozen-lockfile && corepack pnpm test && corepack pnpm lint && corepack pnpm run build`

后端：按 `skills/szmeet-unattended-delivery/SKILL.md` 中的锁定镜像命令运行 `go test ./... && go build ./...` 与 `go test -race ./pkg/models/ ./pkg/controllers/ ./pkg/config/`；recorder 用 `golang:1.27` 跑 `go test ./...`。本地 dev 栈可用时执行 smoke 四件套与相关 `docs/test/verify-*.mjs`。

### 7. 更新记录

1. `contracts/upstream.lock.json`：更新组件 `tag`/`commit`（如新增组件补 `name`/`repo`/`path`/`markerFile`）与 `importedAt`；commit 须为 40 位小写 SHA。
2. `docs/operations/upstream-baseline.md`：更新版本表与同步日期/说明。
3. `docs/architecture/upstream-extension-points.md`：更新变化的能力域路径/符号与审计补充说明。
4. `docs/operations/upstream-patches.md`：更新受影响能力域的改动、提交、合并风险与回归点。
5. `CHANGELOG.md`：记录上游同步版本与产品影响。
6. 重新运行 `node scripts/verify-upstream-baseline.mjs` 与 `node scripts/verify-extension-map.mjs`。`verify-upstream-baseline.mjs` 现在还会校验组件内版本标记（`package.json`、`version/version.go`、`.release-please-manifest.json`）与 lock 的 tag 一致：若源码树已换成新版本但 lock 未更新会失败（例如演练中 recorder 合入 v2.3.3 而 lock 仍为 v2.3.2 的情况）。

### 8. PR、合并与发布

- 提交并推送分支，对 `main` 开 PR（说明上游版本、分类摘要、冲突处理与回归证据），等待 `.github/workflows/pr-quality.yml` 的 `node-contracts`、`verify-scripts`、`frontend`、`backend-go`、`recorder-go` 全部为绿。
- **主人确认后才合并 PR**；发布与部署走 `skills/szmeet-deploy-help/SKILL.md`，并逐次请求主人确认（发布仍需主人确认，部署需目标级确认）。

### 9. 回滚

- 代码层：同步 PR 合并前用 `git checkout`/`git restore` 撤销；合并后发现回归用 `git revert <merge-or-sync-commit>` 并重新跑回归。
- 发布层：保留同步前的 git tag、Release `IMAGES.txt` 中的不可变镜像 digest 与目标服务器旧 Compose 备份；部署异常按 `skills/szmeet-deploy-help/SKILL.md` 恢复旧 Compose 与旧 digest，并核验旧容器与健康检查。
- 数据层：数据库迁移遵循向前兼容（先加字段/表、兼容代码、回滚窗口后再删除），同步异常时不要执行破坏性回退。
