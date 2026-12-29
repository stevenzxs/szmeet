# SZMeet 无人值守交付流水线治理

配套技能：`skills/szmeet-unattended-delivery/SKILL.md`。本文定义角色、门禁、完成定义、产物约定与上报规则；与技能冲突时以主人最新确认和仓库门禁为准。

## 边界与原则

- 自动化边界：从四件套输入到 **PR 全绿**全自动；**合并 main、发布、部署必须由主人明确确认**。
- **上游同步不在本流水线内**：上游同步仅由主人明确要求触发（例如「同步上游/升级上游到 vX」），不得作为交付阶段自动执行、不得定时/自动运行，也不要在每次交付后默认检查或同步上游；`upstream-sync check` 发现新版本只做提示/记录，不自动 stage/apply/开同步 PR。真实上游同步演练同样需主人明确要求。
- 门禁以机器结果为准：`.github/workflows/pr-quality.yml`（`pull_request`、`push` 到 `main`、`workflow_dispatch`）的 5 个必需检查 `node-contracts`、`verify-scripts`、`frontend`、`backend-go`、`recorder-go` 全绿才算「PR 全绿」；`push main` 会复用同一套门禁做合入后复核，job 名称保持稳定供分支保护引用。
- 变更只做任务范围内的最小改动；不绕过测试、不删除门禁、不修改 `D:\knowledgebase`。
- 任务记录必须可追溯：每个阶段开始与结束时更新 `docs/operations/delivery/<task-id>.md`。

## 角色

| 角色 | 职责 |
| --- | --- |
| 架构师 / 协调者 | 校验四件套、拆分阶段、调度 worker、维护任务记录、开 PR 与跟踪 CI、上报主人 |
| UI worker | S1 补齐状态、响应式、主题、i18n 的 UI 补稿 |
| frontend worker | S2 前端实现与前端验收命令 |
| backend worker | S3 后端实现、契约测试、Go 验收命令 |
| test worker | S4 全量回归、smoke、缺陷清单与报告 |
| 独立 reviewer worker | S5 审查 diff 与契约/安全/回归风险并闭环 |
| 主人 | 输入授权与人工确认（合并 / 发布 / 部署 / 例外决策） |

## 输入契约（缺一不启动）

1. 需求分析：`docs/superpowers/specs/<date>-<task>.md`
2. UI 设计稿：`.fig` + `*-design.md` + `*-interactions.md`（`docs/frontend/pages/` 或 `docs/ui/`）
3. 测试用例：`docs/test/regression-test-cases.md` 或 `docs/test/` 标准
4. 架构设计稿：`docs/superpowers/specs/` 或 `docs/superpowers/plans/`

## 阶段门禁

| 阶段 | 门禁（全部通过才能进入下一阶段） |
| --- | --- |
| G0 输入校验 | 四件套路径存在；范围、验收标准、非目标写入任务记录；分支从最新 `origin/main` 创建 |
| S1 UI 补稿 | 设计稿三件套更新；状态/响应式/主题/i18n 评审通过 |
| S2 前端实现 | `upstream/plugnmeet-client` 下 `corepack pnpm test`、`corepack pnpm lint`、`corepack pnpm run build` |
| S3 后端实现 | 锁定镜像内 `go test ./... && go build ./...`；`go test -race ./pkg/models/ ./pkg/controllers/ ./pkg/config/` |
| S4 测试验收 | 根 `npm test`；`verify-upstream-baseline`、`verify-extension-map`、`verify-caddy-portal-routing`、`verify-dev-config`；`git diff --check`；本地 dev 栈 smoke 四件套或相关 `docs/test/verify-*.mjs`；测试报告写入 `docs/test/reports/` |
| S5 独立审查 | diff、API/数据契约、安全与回归风险全部关闭并记录审查结论 |
| S6 PR 全绿 | 对 `main` 的 PR 已创建；`gh pr checks <pr>` 5 个必需检查全部通过；无未解决评论（本阶段不包含上游同步） |
| 人工确认 | 主人明确确认后才可合并 main；发布/部署走 `skills/szmeet-deploy-help/SKILL.md` 并逐次确认 |

## 完成定义（Definition of Done）

- 四件套输入齐全，任务记录完整记录 G0–S6 状态与命令结果。
- 所有变更已提交并推送到任务分支，PR 已创建且 5 个必需检查全绿。
- 测试证据（命令输出摘要、smoke 截图/报告、缺陷闭环）写入任务记录或 `docs/test/reports/`。
- 未执行合并、发布、部署；相关决策明确留待主人确认。

## 产物约定

- 任务记录：`docs/operations/delivery/<task-id>.md`（模板 `docs/operations/delivery/_template.md`）。
- 规格与计划：`docs/superpowers/specs/`、`docs/superpowers/plans/`。
- 测试报告与证据：`docs/test/reports/`、`docs/operations/evidence/`。
- PR 质量门禁：`.github/workflows/pr-quality.yml`；必需检查名称保持稳定，变更 job 名称需同步更新本文档、技能与分支保护配置。

## 分支与 PR 约定

- 分支命名沿用 `stevenzxs/<topic>` 或 `fix/<topic>`；提交信息使用 conventional commits。
- PR 标题说明变更范围；正文包含设计要点、验证证据、未包含项/风险。
- PR 全绿后不得自行合并；合并、发布、部署需主人明确确认。

## 上报主人规则（Needs you）

出现以下情况必须停止自动推进并上报主人：

- 四件套输入缺失或需求/设计存在歧义；
- 契约冲突、涉及生产配置/密钥/数据库迁移或安全边界变化；
- 连续两次修复后门禁仍失败，或 CI 环境问题无法在仓库内解决；
- PR 已全绿，等待合并/发布/部署确认；
- 需要变更门禁、分支保护或修改知识库。

上报内容包含：当前阶段、阻塞点、已尝试的修复与证据、建议选项。
