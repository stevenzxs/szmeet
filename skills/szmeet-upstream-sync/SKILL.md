---
name: szmeet-upstream-sync
description: Use whenever the user asks to check for new upstream plugNmeet releases, sync or merge upstream, 上游同步, upstream sync, 合入新版本, or upgrade mynaparrot/plugNmeet-server|client|recorder inside SZMeet. Covers non-destructive staging, three-way diff classification, patch-manifest-guided merge, full regression, lock/baseline update, release handoff and rollback.
---

# SZMeet 上游同步（非破坏式补丁合并）

## 适用范围与边界

- 上游组件：`plugnmeet-server`、`plugnmeet-client`、`plugnmeet-recorder`，锁定清单为 `contracts/upstream.lock.json`，合并依据为 `docs/architecture/upstream-extension-points.md`（10 能力域 / 39 路径）与 `docs/operations/upstream-patches.md`。
- 维持「直接改上游源码 + 补丁清单管理」，不做分层分支重构。
- 同步结果开 PR 并等待 PR 全绿；**合并 main、发布、部署需主人明确确认**。发布/部署交给 `skills/szmeet-deploy-help/SKILL.md`。
- 禁止使用 `scripts/import-upstream.mjs` 做版本升级（它会 `rm -rf` 目标目录并覆盖全部产品定制）；改用 `scripts/upstream-sync.mjs`。

## 触发词

上游同步 / upstream sync / 合入新版本 / 检查上游新版本 / upgrade plugNmeet upstream。

## SOP 摘要（详情见 `docs/operations/upstream-sync.md`）

1. **check**：`node scripts/upstream-sync.mjs check [--json] [--fail-on-update]` 读取 lockfile 查询三个组件最新 release/tag，列出相对锁定版本的新版本（预发布标签按 SemVer 排序，`v2.6.1-rc.1 < v2.6.1`）；离线或 API 失败会明确报错，可设置 `GITHUB_TOKEN` 提高限流额度。`--fail-on-update` 在存在可升级版本时以退出码 3 结束，便于脚本/定时任务判定。
2. **stage**：`node scripts/upstream-sync.mjs stage --component <server|client|recorder> --ref <tag|commit> [--out <dir>] [--proxy <url>]` 把锁定基线（base）与目标版本（theirs）下载解包到**仓库外**的临时目录（`--out` 不得位于仓库内），不写 `upstream/`；输出 staging 目录路径（`manifest.json` 所在目录）。`--ref` 仅接受 `vX.Y.Z[-pre]` 标签或 40 位小写 commit SHA，不合法直接报错。
   - **下载信任边界**：默认直连 GitHub 官方（`codeload.github.com` / `api.github.com`）；第三方代理默认关闭，仅在显式传入 `--proxy <url>` 或设置 `UPSTREAM_SYNC_PROXY` 时启用（URL 仅允许 http/https），且代理会看到下载请求与内容，只可使用受信任代理。旧的 `GITHUB_PROXY` 不再被本工具读取。
   - 请求带超时（API 30s / tarball 120s）；解包前校验 tar 成员，拒绝绝对路径、`..` 与符号/硬链接；解包临时目录建在目标父目录内以避免跨盘 `EXDEV`，`rename` 仍失败时回退递归复制。
3. **diff**：`node scripts/upstream-sync.mjs diff --stage <dir> [--component <name>] [--json]` 做 base / 当前本地 `upstream/<component>` / theirs 三路逐文件比对，输出状态（`theirs-only`、`local-only`、`conflict`、`same-change`、`theirs-deleted`、`local-deleted`）与启发式分类（安全修复 / 协议依赖 / 新功能 / 重构）；用 `--classify "<component>:<path>=<category>"` 人工修正分类（写入 stage 的 `overrides.json`）。目录遍历会忽略 `node_modules`/`dist`/`.vite` 等构建与依赖目录（本地仓库内同时遵循 git 忽略规则），避免 `pnpm install`/`build` 产物污染统计。
4. **人工决策冲突**：以扩展点地图与补丁清单逐域判断冲突合并方案；`apply` 不会覆盖冲突文件。
5. **apply**：`node scripts/upstream-sync.mjs apply --stage <dir> [--component <name>] [--dry-run] [--allow-dirty]` 仅显式执行时合入 `upstream/`：本地未改动文件取 theirs、仅本地改动保留、仅上游改动更新、删除仅上游删除且本地未改的文件；双方冲突文件不覆盖、列出清单并返回退出码 2，需人工按补丁清单解决后重跑 diff/回归。默认要求目标 `upstream/` 在 git 中干净（否则用 `--allow-dirty` 显式确认），并校验 manifest 中 `baseDir`/`theirsDir` 位于 stage 内、组件 `path` 位于仓库 `upstream/` 内且 stage 目录位于仓库之外，路径逃逸会被拒绝；异常可用 `git diff` / `git checkout` / revert 回滚。
6. **全量回归**：根 `npm test`、`verify-*` 脚本、前端 `test`/`lint`/`build`、server `go test ./... && go build ./...` 与关键包 `-race`、recorder `go test ./...`、本地 dev 栈 smoke 与 `docs/test/` 回归；PR 上等待 `pr-quality.yml` 5 个必需检查全绿。
7. **更新记录**：更新 `contracts/upstream.lock.json`、`docs/operations/upstream-baseline.md`、`docs/architecture/upstream-extension-points.md`（如路径/符号变化）、`docs/operations/upstream-patches.md`、`CHANGELOG.md`；重新运行 `node scripts/verify-upstream-baseline.mjs` 与 `node scripts/verify-extension-map.mjs`。
8. **PR 与发布**：开 PR → CI 全绿 → 主人确认 # 合并 → 发布/部署走 `szmeet-deploy-help`（主人逐次确认）。

## 人工确认点

- 进入 `apply` 前确认 staging 目录、组件与目标 ref，并确认当前 `upstream/` 定制已提交。
- 冲突文件的合并方案（升级可能破坏现有产品定制）。
- 更新 lockfile 与提交同步 PR。
- 合并 main、发布、部署均需主人明确确认。

## 回滚

- 应用前保证 `upstream/` 工作区干净，staging 与 apply report（`<stage>/apply-report.json`）保留在临时目录；异常时用 `git checkout -- upstream/<component>` 或 `git revert <同步提交>` 恢复。
- 已发布的旧版本以 git tag、Release 中 `IMAGES.txt` 的不可变 digest 与部署时备份的旧 Compose 文件为准，退回旧 digest（见 `docs/operations/upstream-sync.md` 与 `skills/szmeet-deploy-help/SKILL.md`）。
