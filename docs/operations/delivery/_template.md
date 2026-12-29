# 交付任务记录：<task-id>

- 任务标题：
- 发起人 / 日期：
- 分支：
- PR 链接：
- 当前阶段：G0 / S1 / S2 / S3 / S4 / S5 / S6 / 人工确认

## 输入契约（四件套）

| 输入 | 路径 | 状态 |
| --- | --- | --- |
| 需求分析 | `docs/superpowers/specs/...` | 待校验 / 已确认 / 缺失 |
| UI 设计稿 | `docs/frontend/pages/...` 或 `docs/ui/...` | 待校验 / 已确认 / 缺失 |
| 测试用例 | `docs/test/regression-test-cases.md`（用例编号：...） | 待校验 / 已确认 / 缺失 |
| 架构设计稿 | `docs/superpowers/specs/...` 或 `docs/superpowers/plans/...` | 待校验 / 已确认 / 缺失 |

范围与非目标：
- 范围：
- 非目标：

## 阶段状态与证据

| 阶段 | 状态 | 负责人 | 验收命令/证据 | 时间 |
| --- | --- | --- | --- | --- |
| G0 输入校验 | 未开始 | | | |
| S1 UI 补稿 | 未开始 | | | |
| S2 前端实现 | 未开始 | | `corepack pnpm test && corepack pnpm lint && corepack pnpm run build` | |
| S3 后端实现 | 未开始 | | `go test ./... && go build ./...`、`go test -race ./pkg/models/ ./pkg/controllers/ ./pkg/config/` | |
| S4 测试验收 | 未开始 | | `npm test`、verify 脚本、smoke 四件套/`docs/test/verify-*.mjs` | |
| S5 独立审查 | 未开始 | | 审查结论： | |
| S6 PR 全绿 | 未开始 | | `gh pr checks <pr>`： | |
| 人工确认 | 未开始 | 主人 | 合并/发布/部署决策： | |

## 失败、回退与修复

| 时间 | 阶段 | 失败现象 | 原因 | 修复/回退 | 结果 |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

## 需要主人决策（Needs you）

- [ ] 事项 / 证据 / 建议选项

## 最终交付

- 提交列表：
- 测试报告/证据路径：
- 未完成项与风险：
