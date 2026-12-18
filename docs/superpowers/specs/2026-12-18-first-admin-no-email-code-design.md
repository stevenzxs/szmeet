# 首管理员免邮箱验证码注册设计

**Status:** Approved（主人 2026-12-18 在项目总控群明确决策“首管理员无需邮箱验证码”）
**Date:** 2026-12-18

## Intent
空库首次部署时，首位管理员无需邮箱验证码即可完成初始化（对齐 `meet.op` 画板 11）；系统初始化完成后，该免验证码通道永久关闭，后续普通用户注册仍强制 `email + email_code`。

## Scope
- 后端新增公开接口：
  - `GET /api/v1/auth/bootstrap-status` → `200 {"status": true, "needs_admin_setup": bool}`（读取 `pnm_system_state.id=1` 的 `admin_initialized`）。
  - `POST /api/v1/auth/register-admin`：入参 `{"username", "password", "email"}`（无 `email_code`）。校验账户名（3–32 位）、密码（8–72 位）、邮箱格式与唯一性；在数据库事务内通过 `UPDATE pnm_system_state SET admin_initialized=true WHERE id=1 AND admin_initialized=false` 原子抢占，仅 `RowsAffected=1` 时创建 `role=admin` 用户并签发会话 JWT；否则返回 `403 {"status": false, "msg": "administrator already initialized"}`。
- 保留现有 `POST /api/v1/auth/register` 不变：普通注册仍强制校验并消费 `email_code`；若空库下普通用户先持有效验证码注册，仍按原逻辑成为首位 admin（兼容现有并发测试与冒烟脚本）。
- 前端 `RegisterPage.tsx`：挂载时查询 `bootstrap-status`。`needs_admin_setup=true` 时渲染首管理员初始化表单（账户/密码/确认密码/邮箱，无验证码输入框，提交至 `/register-admin`）；为 `false` 时渲染现有普通注册表单；探测失败时回退普通表单并提示可重试。若 `register-admin` 返回 403，提示“管理员已初始化”并切换为普通注册表单。
- 文档：更新 `docs/architecture/meeting-platform-architecture.md` 首管理员规则与 `docs/superpowers/plans/evidence/meet-op-0-12-gap-inventory.md` 中画板 11 的裁定状态。

## Non-goals
- 不增加邀请码或部署初始化密钥（沿用架构既定约束）。
- 不修改 `product_users` 表结构（`email` 仍为 `not null` + 唯一索引，首管理员仍需填写有效唯一邮箱，仅免验证码；`email_verified_at` 置 `NULL`）。
- 不改动管理员后台“新增普通用户”流程与计划 4 任何内容。

## Approaches
- **A. 独立 `bootstrap-status` + `register-admin` 接口（选用）**：契约清晰，原子条件更新在事务内兜底，普通注册路径零绕过风险，前端可按画板 11 独立呈现。
- **B. 在 `/register` 中将 `email_code` 改为按 `admin_initialized` 动态可选**：单接口双契约，检查与事务分离易产生竞态歧义，且削弱普通注册强校验的可审计性，拒绝。

## Security & Concurrency
- `register-admin` 挂 `credentialLimiter`（30 次/分钟/IP）；`bootstrap-status` 挂独立的 `bootstrapLimiter`（60 次/分钟/IP），避免页面探测耗尽登录/注册限频额度。
- 并发抢注：`register-admin` 与 `register` 并发或 16 路 `register-admin` 并发时，数据库条件更新保证恰好 1 个 admin，其余返回 403；初始化完成后调用 `register-admin` 在唯一性预检与 bcrypt 之前一律返回 403（防账户枚举，并保证前端同邮箱重试可触发 403 降级）；事务内唯一冲突回滚 `admin_initialized` 为 `false`。
- 不记录明文密码、验证码或完整邮箱验证码内容。

## Verification
- Go 单测（SQLite + httptest）：`bootstrap-status` 初始为 true、初始化后为 false；空库 `register-admin` 无验证码成功且角色为 admin、`email_verified_at` 为 NULL；重复调用 403；16 路并发 `register-admin` `-race` 恰好 1 个 admin；非法邮箱/重复邮箱/弱密码 400/409；普通 `/register` 缺 `email_code` 仍 400。
- 前端 Vitest：首管理员模式渲染与提交路径、普通模式仍要求验证码、403 降级切换。
- 全量前端 Vitest/typecheck/Oxlint/build、相关 Go 包测试、根目录 `npm test`。
