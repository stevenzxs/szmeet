---
name: szmeet-unattended-delivery
description: Use whenever the user asks for unattended delivery, 无人值守交付, 交付流水线, or wants a feature/bugfix delivered end-to-end from requirement, UI design, test cases and architecture design to a green PR. Covers input contract validation, UI/Frontend/Backend/Test/Review stages, PR quality gates and the explicit human approval boundary before merge, release or deployment.
---

# SZMeet 无人值守交付流水线

## 自动化边界

- 全自动推进到 **PR 全绿**为止：输入校验、UI 补稿、前端实现、后端实现、测试验收、独立审查、开 PR 与 CI 修复。
- **合并 main、发布（`release-szmeet.yml`）、部署都必须由主人明确确认**；本技能不得自动合并 PR、不得触发发布、不得连接服务器。
- **本流水线不包含、不自动触发上游同步**：上游同步仅由主人明确要求触发（见 `skills/szmeet-upstream-sync/SKILL.md`）；不要在每次交付后默认检查或同步上游，不得把上游同步作为任何阶段或定时任务。
- 不修改 `D:\knowledgebase`；不绕过 `pr-quality.yml` 的必需检查。
- 任一阶段失败回到该阶段或上一阶段，并在任务记录中记录失败原因与修复；需要主人决策时用 `Needs you` 上报并停止自动推进。

## 输入契约（四件套，缺一不启动）

| 输入 | 约定路径 | 检查点 |
| --- | --- | --- |
| 需求分析 | `docs/superpowers/specs/<date>-<task>.md` | 范围、验收标准、非目标明确 |
| UI 设计稿 | `.fig` + `*-design.md` + `*-interactions.md`（`docs/frontend/pages/` 或 `docs/ui/`） | 状态/响应式/深浅主题/i18n 覆盖 |
| 测试用例 | `docs/test/regression-test-cases.md` 对应条目或 `docs/test/` 标准 | 用例编号、步骤、预期可判定 |
| 架构设计稿 | `docs/superpowers/specs/` 或 `docs/superpowers/plans/` | 模块边界、API/数据契约、风险与回滚 |

缺任一件时不得进入 S1；只在交付任务记录里登记缺失项并上报主人。设计模板参考 `docs/superpowers/specs/2026-12-19-meeting-suite-ui-design.md`、计划模板参考 `docs/superpowers/plans/2026-12-14-p2-auth-and-admin-users.md`。

## 交付任务记录

每个任务创建 `docs/operations/delivery/<task-id>.md`（复制 `docs/operations/delivery/_template.md`），持续记录阶段状态、输入路径、分支/提交、验收命令输出摘要、失败与回退、人工确认点与 PR 链接。

## 状态机

| 阶段 | 角色 | 入口条件 | 产出 | 验收命令（须全过） |
| --- | --- | --- | --- | --- |
| G0 输入校验 | 架构师 / 协调者 | 四件套齐 | 交付任务记录、分支与范围声明 | 四件套路径存在；范围与验收标准写入记录；`git status` 干净 |
| S1 UI 补稿 | UI worker | G0 通过 | 补齐状态/响应式/i18n 的 UI 补稿三件套 | 设计稿三件套更新并通过评审 |
| S2 前端实现 | frontend worker | S1 通过 | 前端分支提交 | 在 `upstream/plugnmeet-client`：`corepack pnpm test`、`corepack pnpm lint`、`corepack pnpm run build` |
| S3 后端实现 | backend worker | 接口契约就绪 | 后端分支提交 | `go test ./... && go build ./...` + 关键包 `go test -race ./pkg/models/ ./pkg/controllers/ ./pkg/config/`（命令见下） |
| S4 测试验收 | test worker | S2 + S3 通过 | 测试报告与缺陷清单 | 根 `npm test`；`verify:*` 脚本；本地 dev 栈 `smoke:portal`/`smoke:ui`/`smoke:meeting`/`smoke:auth` 或相关 `docs/test/verify-*.mjs`；测试报告落盘 `docs/test/reports/` |
| S5 独立审查 | 独立 reviewer worker | S4 通过 | 审查意见闭环记录 | 审查 diff、契约、安全、回归风险项全部关闭且记录在任务记录 |
| S6 PR 全绿 | 架构师 / worker | S5 通过 | PR + CI 全绿链接 | `gh pr checks <pr>` 中 `node-contracts`、`verify-scripts`、`frontend`、`backend-go`、`recorder-go` 全部通过，无未解决评论 |
| 人工确认 | 主人 | S6 全绿 | 合并 / 发布 / 部署决策 | 未经主人确认不合并 main、不发布、不部署 |

## 各阶段验收命令

根目录执行（Node >= 22.12）：

```bash
npm test
node scripts/verify-upstream-baseline.mjs
node scripts/verify-extension-map.mjs
node scripts/verify-caddy-portal-routing.mjs
node scripts/verify-dev-config.mjs
git diff --check
```

前端（S2，目录 `upstream/plugnmeet-client`）：

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm test
corepack pnpm lint
corepack pnpm run build
```

后端（S3，使用锁定基础镜像，容器方式与 `scripts/verify-builds.mjs` 一致）：

```bash
docker run --rm \
  -e SPEECHSDK_ROOT=/opt/speechsdk \
  -e LD_LIBRARY_PATH=/opt/speechsdk/lib/x64 \
  -e CGO_CFLAGS="-I/opt/speechsdk/include/c_api" \
  -e CGO_LDFLAGS="-L/opt/speechsdk/lib/x64 -lMicrosoft.CognitiveServices.Speech.core" \
  -v plugnmeet-go-mod-cache:/go/pkg/mod \
  -v plugnmeet-go-build-cache:/root/.cache/go-build \
  -v "$PWD/upstream/plugnmeet-server:/src" -w /src \
  mynaparrot/plugnmeet-server:base@sha256:0ba248499ebf4c1a8eb2a531d9529af2ff2346b09bc6cab643d16ead9d3fb3cf \
  sh -c "go test ./... && go build ./..."
```

```bash
docker run --rm \
  -e SPEECHSDK_ROOT=/opt/speechsdk \
  -e LD_LIBRARY_PATH=/opt/speechsdk/lib/x64 \
  -e CGO_CFLAGS="-I/opt/speechsdk/include/c_api" \
  -e CGO_LDFLAGS="-L/opt/speechsdk/lib/x64 -lMicrosoft.CognitiveServices.Speech.core" \
  -v plugnmeet-go-mod-cache:/go/pkg/mod \
  -v plugnmeet-go-build-cache:/root/.cache/go-build \
  -v "$PWD/upstream/plugnmeet-server:/src" -w /src \
  mynaparrot/plugnmeet-server:base@sha256:0ba248499ebf4c1a8eb2a531d9529af2ff2346b09bc6cab643d16ead9d3fb3cf \
  sh -c "go test -race ./pkg/models/ ./pkg/controllers/ ./pkg/config/"
```

Recorder：

```bash
docker run --rm \
  -v plugnmeet-go-mod-cache:/go/pkg/mod \
  -v plugnmeet-go-build-cache:/root/.cache/go-build \
  -v "$PWD/upstream/plugnmeet-recorder:/src" -w /src \
  golang:1.27 go test ./...
```

Smoke（S4，需本机 `deploy/dev` 栈，默认 `PNM_BASE_URL=http://localhost:18080`，Playwright 位于 `tools/e2e`）：

```bash
npm run smoke:portal
npm run smoke:ui
npm run smoke:meeting
npm run smoke:auth
```

独立部署预检（仅本地校验，需外部 env）：

```bash
npm run deploy:preflight
```

## 失败回退与人工介入

- S1/S2/S3 验收失败：退回当前阶段修复并重跑对应命令；连续两次失败或发现契约冲突时记录到任务记录并上报主人。
- S4 测试失败：按缺陷单退回 S2 或 S3；涉及需求/设计歧义时退回 G0/S1 并请求主人澄清。
- S5 审查发现问题：退回对应实现阶段，修复后重新执行 S4 与 S5。
- S6 CI 失败：在本分支修复并推送，直到所有必需检查为绿；不得跳过或删除门禁检查。
- 需要合并、发布、部署时停止自动流程并上报主人；发布/部署阶段切换到 `skills/szmeet-deploy-help/SKILL.md`，按其安全约束逐次取得主人确认。

## 相关资产

- 治理文档：`docs/operations/delivery-pipeline.md`
- 任务记录模板：`docs/operations/delivery/_template.md`
- PR 质量门禁：`.github/workflows/pr-quality.yml`
- 规格与计划：`docs/superpowers/specs/`、`docs/superpowers/plans/`
- 测试资产：`docs/test/regression-test-cases.md`、`docs/test/universal-regression-test-standard.md`、`docs/test/config.yaml`
- 发布与部署：`skills/szmeet-deploy-help/SKILL.md`、`docs/operations/release-and-deploy.md`
- 上游同步：`skills/szmeet-upstream-sync/SKILL.md`
