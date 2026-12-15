# SZMeet 构建、发布与 Docker 部署 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 Plug-N-Meet 建立可重复的 GitHub Actions 构建发布流水线、`szmeet-deploy-help` 技能和经确认的 Docker Compose 部署流程。

**Architecture:** 使用仓库根目录 `VERSION` 作为当前版本来源，发布工作流在 `main` 上分配下一个 SemVer patch 版本并提交版本变更，再构建经验证的产品镜像、推送 GHCR、创建 GitHub Release。部署定义独立于 `deploy/dev`，通过 Compose 使用发布镜像 digest；技能经 GitHub Actions 工具发布，经 SSH MCP 在获得目标确认后部署。

**Tech Stack:** GitHub Actions、Docker Buildx/BuildKit、GHCR、Docker Compose、Node.js 内置 `node:test`、Bash 预检脚本。

**Spec:** `docs/superpowers/specs/2026-12-15-szmeet-deploy-skill-design.md`

## Global Constraints

- 技能名称为 `szmeet-deploy-help`。
- 生产部署使用 Docker Compose；`deploy/dev` 仅为本地开发环境。
- 发布完成不自动授权部署；部署前确认 SSH profile、主机、Compose 目录/文件、服务名和版本。
- 优先使用镜像 digest；不得把运行时密钥、环境文件或数据卷打入镜像/发布归档。
- 远程服务器只通过 `ssh-mcp-server` 操作；不得使用本地 SSH/SCP/systemctl 或请求用户粘贴凭证。
- 失败、目标不明确或状态无法验证时停止，不猜测、不自动换目标、不宣称成功。
- 监控告警、备份恢复、容量压测、上游同步自动化、故障演练不属于本计划范围。

## Review Focus

- 版本文件格式错误、并发触发或重复触发：版本分配测试必须验证拒绝非法版本且并发不得分配重复版本。
- 仓库路径/构建上下文错误：流水线必须 checkout 分配版本对应的精确 commit，并验证每个镜像构建上下文。
- amd64/arm64 原生依赖差异：构建矩阵/平台构建必须在任一平台失败时阻止 Release。
- 生产 Compose 使用 mutable tag 或缺少必需配置：预检拒绝 mutable image 引用和缺失运行时参数。
- 发布成功但部署失败：技能要求保留旧配置并核实旧服务状态，不能报部署成功。

---

## File Map

- Create `skills/szmeet-deploy-help/SKILL.md`: 技能触发范围、版本分配/构建发布/部署流程与安全停止条件。
- Create `.github/workflows/release-szmeet.yml`: 手动触发的版本分配、构建、GHCR 发布和 Release 流水线。
- Create `deploy/version-ledger.json` and `deploy/version-ledger.mjs`: 版本序列化分配与验证。
- Create `deploy/version-ledger.test.mjs`: 版本解析、patch 递增、非法输入和重复 run 测试。
- Create `deploy/production/compose.yaml` and `deploy/production/.env.example`: 生产镜像服务定义及占位配置模板；不得提交真实密钥，不得复用 `deploy/dev` 源码挂载。
- Create `deploy/preflight.mjs` and `deploy/preflight.test.mjs`: 本地部署输入/Compose 镜像引用预检，不连接远程主机。
- Modify `package.json`: 添加 deploy 脚本测试到现有 `npm test`。
- Modify `docs/operations/upstream-baseline.md` or add `docs/operations/release-and-deploy.md`: 解释发布产物、版本和部署使用方式。

## Task 1: 版本 ledger 分配器

**Files:**
- Create: `deploy/version-ledger.json`
- Create: `deploy/version-ledger.mjs`
- Create: `deploy/version-ledger.test.mjs`
- Modify: `package.json`

**Interfaces:**
- Produces: `parseSemver(value) -> {major, minor, patch}`；`allocateVersion(ledger, runId, commitSha?) -> {version, ledger}`；重复 `runId` 不得再次分配新版本。

- [x] **Step 1: 写测试**：合法 `0.3.0` patch 递增为 `0.3.1`；非法版本拒绝；相同 run ID 返回相同分配结果且不增加 ledger；新 run ID 单调递增。
- [x] **Step 2: 运行测试确认失败**：`node --test deploy/version-ledger.test.mjs`，预期因模块缺失失败。
- [x] **Step 3: 实现 ledger 与分配器**：根 `VERSION` 当前值作为初始已发布版本；ledger 记录 run ID、版本、commit SHA（初始为空）；分配使用整数 patch 递增，严格校验 SemVer。
- [x] **Step 4: 接入测试并运行**：`npm test`，预期全通过。

## Task 2: 生产 Docker Compose 与部署预检

**Files:**
- Create: `deploy/production/compose.yaml`
- Create: `deploy/production/.env.example`
- Create: `deploy/preflight.mjs`
- Create: `deploy/preflight.test.mjs`
- Modify: `package.json`

**Interfaces:**
- Produces: `validateDeploymentConfig({image, recorderImage, composeFile, requiredEnv}) -> {ok, errors}`；只做本地检查，不执行 Docker/SSH 命令。

- [x] **Step 1: 写测试**：digest-pinned 镜像通过；mutable tag、缺少镜像、缺少 Compose 文件或必需运行时配置失败；确保预检不会创建子进程或连接主机。
- [x] **Step 2: 运行测试确认失败**：`node --test deploy/preflight.test.mjs`，预期因模块缺失失败。
- [x] **Step 3: 实现生产 Compose 与预检**：Compose 服务只引用发布镜像，不挂载仓库源码，不内嵌 secret；将持久化数据映射为具名 volume；`.env.example` 仅放占位说明。
- [x] **Step 4: 运行验证**：`npm test`，以及 `docker compose -f deploy/production/compose.yaml config`（使用示例环境变量；不得连接或启动服务）。

## Task 3: GitHub Actions 构建与发布

**Files:**
- Create: `.github/workflows/release-szmeet.yml`
- Modify: `deploy/version-ledger.mjs`（仅当 workflow 所需 CLI 接口需补充）
- Test: `deploy/release-workflow.test.mjs`

**Interfaces:**
- Workflow input: `workflow_dispatch`，无任意 ref 输入；仅 `main` 可执行。
- Outputs: 版本、release commit SHA、每个发布镜像的 tags/digest、Release URL。

- [x] **Step 1: 写静态 workflow 测试**：验证仅 main、串行 concurrency、最小权限、每个生产镜像均被构建并 push、Release 依赖所有 build/publish job 成功、镜像摘要写入 Release notes。
- [x] **Step 2: 运行测试确认失败**：`node --test deploy/release-workflow.test.mjs`。
- [x] **Step 3: 创建 workflow**：在版本分配 job 对 `main` 加锁，分配 patch 版本，更新 `VERSION`/ledger 并提交推送；后续 job checkout 精确 SHA；Buildx 构建 `linux/amd64,linux/arm64`，发布 GHCR 版本 tag 与 `v` tag，并记录 digest；构建全部成功后创建 GitHub Release，附版本元数据及生产 Compose 模板。镜像列表以 Task 2 确认的正式产品服务为准，不发布开发依赖服务。
- [x] **Step 4: 运行验证**：`npm test`；检查 workflow YAML、权限、needs/concurrency/ref 和镜像上下文；不在未经用户要求时触发真实发布。

## Task 4: 发布与 Docker Compose 部署技能

**Files:**
- Create: `skills/szmeet-deploy-help/SKILL.md`
- Create: `docs/operations/release-and-deploy.md`

**Interfaces:**
- 技能将明确调用 GitHub Actions MCP 工具进行发布，将 SSH MCP 工具用于部署；不通过 shell 连接远程机器。

- [x] **Step 1: 写技能草稿**：覆盖发布触发、跟踪同一 workflow run 到终态、核验 Release/镜像 digest；部署须先选择并测试 SSH profile，再确认主机、Compose 路径、服务、版本和 digest。
- [x] **Step 2: 编写发布/部署文档**：说明版本来源、产物、镜像引用、Compose 环境变量、数据卷保留、回滚边界和停止条件。
- [x] **Step 3: 校验一致性**：对照 workflow 实际 jobs/outputs、Compose 服务名、技能工具约束与文档逐项核对；运行 `npm test`。

## Task 5: 全量静态与构建验证

**Files:** 所有本计划文件。

- [x] **Step 1: 运行仓库测试**：`npm test`，预期全通过（33/33）。
- [ ] **Step 2: 运行既有构建验证**：`npm run verify:builds`；client PASS，server/recorder Docker checks 因本机 Docker Desktop Linux engine 不可用而无法验证。
- [x] **Step 3: 检查差异和敏感内容**：确认无真实密钥、无开发环境 `.env`、无源码 bind mount 进入生产 Compose、生产产品镜像使用 digest；外部依赖镜像版本仍是固定 tag。
- [x] **Step 4: 报告未验证事项**：真实 GHCR 推送和生产服务器部署仅在用户明确授权后执行；不可把静态验证描述为真实发布/部署。
