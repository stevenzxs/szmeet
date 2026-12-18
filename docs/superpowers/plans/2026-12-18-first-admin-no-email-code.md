# First-Admin Registration Without Email Code Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:test-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow the very first administrator on an uninitialized deployment to register without an email verification code, while keeping email verification mandatory for all subsequent user registrations.

**Architecture:** Add `GET /api/v1/auth/bootstrap-status` and `POST /api/v1/auth/register-admin` backed by an atomic `pnm_system_state` conditional update inside the registration transaction. `RegisterPage.tsx` probes bootstrap status on mount and renders either the first-admin form (no email code) or the existing email-code registration form.

**Tech Stack:** Go (Fiber v3, GORM, bcrypt, go-jose), React 19 + TypeScript + Vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-first-admin-no-email-code-design.md`

## Global Constraints
- First admin still provides a valid, unique `email` (`product_users.email` is `not null` + unique index); only `email_code` is omitted and `email_verified_at` stays `NULL`.
- Once `admin_initialized = true`, `POST /api/v1/auth/register-admin` always returns HTTP 403.
- Existing `POST /api/v1/auth/register` must continue requiring `email + email_code` (including when DB is empty).
- No DB schema changes, no new dependencies, no push to origin, no Plan 4 files touched.

## Review Focus
- Concurrent first-admin claims (16 goroutines, `-race`) → exactly 1 admin, 15 HTTP 403 responses.
- Mixed race: normal `/register` (valid code) vs `/register-admin` on empty DB → exactly 1 admin total, no double initialization.
- Replaying `/register-admin` after initialization (even with a valid unused `email_code` or different email) → 403, no user created.
- Duplicate email / taken username on `/register-admin` → 409 and `admin_initialized` rolls back to `false` (transaction rollback safe).
- Frontend probe failure / slow probe → no accidental bypass; normal registration still requires `email_code`.

---

### Task 1: Backend bootstrap-status and atomic register-admin

**Files:**
- Create: `docs/superpowers/specs/2026-12-18-first-admin-no-email-code-design.md` (copy from provided spec)
- Create: `docs/superpowers/plans/2026-12-18-first-admin-no-email-code.md` (copy from provided plan)
- Modify: `upstream/plugnmeet-server/pkg/models/product_auth.go`
- Modify: `upstream/plugnmeet-server/pkg/models/product_auth_test.go`
- Modify: `upstream/plugnmeet-server/pkg/controllers/product_auth.go`
- Modify: `upstream/plugnmeet-server/pkg/controllers/product_routes.go`
- Modify: `upstream/plugnmeet-server/pkg/controllers/product_auth_test.go`

**Interfaces:**
- Produces:
  - `models.ErrAdminAlreadyInitialized = errors.New("administrator already initialized")`
  - `models.ProductAdminRegisterInput{Username, Password, Email string}`
  - `(m *ProductAuthModel) NeedsAdminSetup(ctx context.Context) (bool, error)`
  - `(m *ProductAuthModel) RegisterFirstAdmin(ctx context.Context, in ProductAdminRegisterInput) (*dbmodels.ProductUser, error)`
  - `GET /api/v1/auth/bootstrap-status` → `{"status": true, "needs_admin_setup": bool}`
  - `POST /api/v1/auth/register-admin` body `{"username","password","email"}` → `200 {"status": true, "user": productUserDTO, "token": string}` or `403 {"status": false, "msg": "administrator already initialized"}`

- [x] **Step 1: Write failing model tests**
  - In `product_auth_test.go` add:
    - `TestBootstrapStatusAndRegisterFirstAdmin`: fresh DB → `NeedsAdminSetup` is `true`; `RegisterFirstAdmin` succeeds with `Role=admin`, `EmailVerifiedAt==nil`; `NeedsAdminSetup` becomes `false`; second `RegisterFirstAdmin` returns `ErrAdminAlreadyInitialized`.
    - `TestRegisterFirstAdminConcurrent`: 16 goroutines call `RegisterFirstAdmin` on empty DB → exactly 1 `admin` created, 15 `ErrAdminAlreadyInitialized`.
    - `TestRegisterFirstAdminRejectsDuplicateBeforeInit`: with `admin_initialized=false`, pre-create a user via direct DB insert (without touching `system_state`) using email `dup@example.com`; `RegisterFirstAdmin` with that email returns `ErrEmailTaken`, and `NeedsAdminSetup` remains `true` so a subsequent valid `RegisterFirstAdmin` still succeeds.
- [x] **Step 2: Run model tests and confirm failure**
  - Run in server base container (same image/toolchain as `scripts/verify-builds.mjs` / `deploy/dev`):
    `go test -race ./pkg/models/ -run 'TestBootstrapStatus|TestRegisterFirstAdmin' -v`
  - Expected: FAIL (`NeedsAdminSetup` / `RegisterFirstAdmin` undefined).
- [x] **Step 3: Implement model methods**
  - In `product_auth.go`: add `ErrAdminAlreadyInitialized`, `ProductAdminRegisterInput`, `NeedsAdminSetup` (query `SystemState` id=1), and `RegisterFirstAdmin` (validate username/password/email, check uniqueness, bcrypt cost 12, then in `m.db.Transaction` run conditional `UPDATE ... WHERE id=1 AND admin_initialized=false`; if `RowsAffected != 1` return `ErrAdminAlreadyInitialized`; create user with `RoleAdmin` and `EmailVerifiedAt: nil`).
- [x] **Step 4: Run model tests and confirm pass**
  - Re-run Step 2 command → PASS.
- [x] **Step 5: Write failing controller/route tests**
  - In `pkg/controllers/product_auth_test.go` add:
    - `TestBootstrapStatusAndRegisterAdminHTTP`: `GET /api/v1/auth/bootstrap-status` → `needs_admin_setup:true`; `POST /api/v1/auth/register-admin` without `email_code` → 200 + token + `role=="admin"`; repeat POST → 403; subsequent GET → `needs_admin_setup:false`.
    - `TestRegisterAdminValidationAndNormalRegisterStillRequiresCode`: invalid email / short password → 400; duplicate email → 409; `POST /api/v1/auth/register` with empty DB and missing `email_code` → 400.
- [x] **Step 6: Run controller tests and confirm failure**
  - Run: `go test -race ./pkg/controllers/ -run 'TestBootstrapStatus|TestRegisterAdmin' -v`
  - Expected: FAIL (404 on new routes).
- [x] **Step 7: Implement controller handlers and routes**
  - In `product_auth.go` controller: add `HandleBootstrapStatus` and `HandleRegisterAdmin` (reuse `credentialLimiter` in `product_routes.go` on both routes; map `ErrAdminAlreadyInitialized` → 403 in `writeProductAuthError`).
- [x] **Step 8: Run full server product/auth tests**
  - Run: `go test -race ./pkg/models/ ./pkg/controllers/ ./pkg/config/ ./pkg/services/mailer/`
  - Expected: PASS (including existing `TestRegisterConcurrentFirstAdmin`).
- [x] **Step 9: Commit backend**
  - `git commit -m "feat(auth): allow first-admin registration without email code"`

### Task 2: Frontend first-admin registration mode

**Files:**
- Modify: `upstream/plugnmeet-client/src/portal/api.ts`
- Modify: `upstream/plugnmeet-client/src/portal/pages/RegisterPage.tsx`
- Create: `upstream/plugnmeet-client/src/portal/__tests__/registerPage.test.ts` (or extend existing route/page test pattern)

**Interfaces:**
- Consumes: `GET /api/v1/auth/bootstrap-status` → `{status: boolean; needs_admin_setup: boolean}`; `POST /api/v1/auth/register-admin` `{username, password, email}` → `AuthResponse`.
- Produces: `api.ts` exports `getBootstrapStatus(): Promise<{status: boolean; needs_admin_setup: boolean}>` and `registerFirstAdmin(input: {username: string; password: string; email: string}): Promise<AuthResponse>`.

- [x] **Step 1: Write failing frontend tests**
  - Test pure form-mode/submit helper or source contract consistent with repo test setup (`vitest.config.ts` is node-only; extract a small testable helper `registerForm.ts` for mode resolution + payload building if needed):
    - `needs_admin_setup=true` → mode `first-admin`, payload excludes `email_code`, posts to `/api/v1/auth/register-admin`.
    - `needs_admin_setup=false` or probe failure → mode `user`, requires `email_code`, posts to `/api/v1/auth/register`.
    - 403 from `registerFirstAdmin` → switches to `user` mode with message `管理员已初始化，请使用普通注册或登录`.
- [x] **Step 2: Run Vitest and confirm failure**
  - Run: `corepack pnpm --dir upstream/plugnmeet-client exec vitest run src/portal/__tests__/registerPage.test.ts`
  - Expected: FAIL (exports/component behavior missing).
- [x] **Step 3: Implement API helpers and RegisterPage mode**
  - Add `getBootstrapStatus` / `registerFirstAdmin` in `api.ts`; in `RegisterPage.tsx` probe on mount (`checking` state avoids flashing wrong form), render first-admin copy (“初始化管理员账户”, no code input) when `mode==='first-admin'`, otherwise existing form; handle 403 fallback.
- [x] **Step 4: Run full frontend checks**
  - Run: `corepack pnpm --dir upstream/plugnmeet-client exec vitest run`, typecheck, Oxlint, and `corepack pnpm --dir upstream/plugnmeet-client run build`.
  - Expected: PASS.
- [x] **Step 5: Commit frontend**
  - `git commit -m "feat(portal): add first-admin setup mode to registration"`

### Task 3: Architecture docs alignment and final verification

**Files:**
- Modify: `docs/architecture/meeting-platform-architecture.md` (§2 首管理员规则, §7 首管理员初始化, §11.1)
- Modify: `docs/superpowers/plans/evidence/meet-op-0-12-gap-inventory.md` (画板 11 两行与第 1 条冲突说明)
- Modify: `docs/frontend/meeting-web-design.md` (§4.1 首管理员说明)

- [ ] **Step 1: Update docs**
  - Record that first admin on an empty/uninitialized system registers via `/api/v1/auth/register-admin` without email code (valid unique email still required); all subsequent users require email code; update画板 11 status from “不适用/不实现” to “已按 2026-12-18 主人决策实现”.
- [ ] **Step 2: Run repo-level verification**
  - Run: `npm test` (root) and `git diff --check`.
  - Expected: PASS.
- [ ] **Step 3: Commit docs and tick plan checkboxes**
  - `git commit -m "docs(auth): align first-admin bootstrap contract"`
