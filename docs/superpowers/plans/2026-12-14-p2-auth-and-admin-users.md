# 计划 2：账户认证与后台用户管理 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 Plug-N-Meet 单仓库基线上实现账户+密码登录、邮箱验证码注册、空库首管理员原子初始化、RBAC 鉴权、已认证入会桥接，以及管理后台用户管理（列表/搜索、手动或随机密码新增普通用户、禁用/启用、重置密码），交付 `v0.2.0` 可用闭环。

**Architecture:** 在 `upstream/plugnmeet-server` 内新增独立的 `product` 域（`dbmodels` + `models` + `controllers`），挂载到 `/api/v1/*`，与上游 `/auth/*`（API 签名）和 `/api/*`（房间 JWT）隔离；产品会话使用独立的 HS256 JWT，入会 token 由服务端代签，浏览器不再接触 `API-KEY`/`secret`。前端在 `upstream/plugnmeet-client` 新增 Vite 多页入口 `portal.html`（React SPA），承载登录、注册、用户工作台与管理后台用户管理，替换上游暴露 API Secret 的 `login.html`。

**Tech Stack:** Go 1.27（Docker `mynaparrot/plugnmeet-server:base@sha256:0ba24849...`）、Fiber v3、GORM + MariaDB 12（单测用 `gorm.io/driver/sqlite` 临时文件库）、`golang.org/x/crypto/bcrypt`、`go-jose/v4`、`net/smtp`、React 19 + TypeScript + Vite 8 + Tailwind CSS v4、Vitest、Playwright。

**Spec:**
- `docs/architecture/meeting-platform-architecture.md`
- `docs/frontend/meeting-web-design.md`
- `docs/architecture/upstream-extension-points.md`

## Global Constraints

- 登录使用**独立账户名（用户名）+ 密码**；用户名规则 `^[a-zA-Z0-9_-]{3,32}$`，全局唯一（不区分大小写）；密码长度 8–72 字节，仅存 bcrypt（cost 12）哈希。
- 注册字段：账户、密码、邮箱、邮箱验证码；验证码 6 位数字、10 分钟有效、60 秒重发冷却、最多校验 5 次、一次性消费，数据库只存哈希。
- **首管理员规则**：空库第一个成功注册的账户自动成为 `admin`（通过 `pnm_system_state` 单行 `FOR UPDATE` 锁保证并发唯一），之后注册用户默认为 `user`；不增加邀请码/初始化密钥。
- **管理员新增用户**：仅创建 `user` 角色；支持手动设置密码或一键生成随机密码（16 位，含大小写字母、数字、符号）；明文初始密码仅在创建响应中返回一次，不写日志、不出现在列表接口。
- 产品 API 统一前缀 `/api/v1`；产品会话 JWT 密钥来自 `product_auth.jwt_secret`，默认有效期 `12h`。
- 本地开发 `email.provider: "log"` 时允许在响应中返回 `dev_code` 以便无 SMTP 调试；`smtp` 模式下绝不返回 `dev_code`。
- 前端主题遵循 `docs/frontend/meeting-web-design.md` 4.2.1 令牌（主色浅色 `#1478F0` / 深色 `#3B8DFF`），`localStorage` 键 `pnm_portal_theme`，通过 `body.dark` 切换。
- Go 命令在 Docker 容器执行（Windows Git Bash 需 `MSYS_NO_PATHCONV=1`）；前端命令在 `upstream/plugnmeet-client` 用 `corepack pnpm` 执行。

## Review Focus

1. **并发注册抢占首管理员**：空库下 16 个并发注册请求必须恰好产生 1 个 `admin` 和 15 个 `user` → Task 3 `TestRegisterConcurrentFirstAdmin`。
2. **验证码重放、爆破与账户枚举**：已消费验证码不能二次注册；连续 5 次错误后验证码失效；登录失败统一返回 `invalid username or password`；发送验证码接口无论邮箱是否已注册均返回相同结构 → Task 2/3/4 测试。
3. **禁用账户与越权访问**：被禁用用户的有效 JWT 访问受保护接口返回 401；普通用户访问 `/api/v1/admin/users*` 返回 403 → Task 4/5 控制器测试。
4. **敏感信息泄露**：列表/详情接口不返回 `password_hash`；随机密码仅在创建响应出现一次；`/login*` 不再提供输入 `API_SECRET` 的页面；浏览器不持有上游 `API-KEY`/`secret` → Task 4/5/7 测试。
5. **客户端入会令牌过期与主题闪烁**：`portal` 会话过期（401）自动清理本地 token 并回到登录页；首屏在 React 挂载前应用 `body.dark`，避免暗色模式白屏闪烁 → Task 6 `theme.test.ts` 与 Task 7 E2E。

---

### Task 1: 产品认证配置、数据模型与数据库迁移

**Files:**
- Create: `upstream/plugnmeet-server/pkg/config/product_auth.go`
- Test: `upstream/plugnmeet-server/pkg/config/product_auth_test.go`
- Modify: `upstream/plugnmeet-server/pkg/config/config.go`（`AppConfig` 增加 `ProductAuth *ProductAuthConfig \`yaml:"product_auth"\``，并在 `InitAppConfig` 调用默认值填充）
- Create: `upstream/plugnmeet-server/pkg/dbmodels/product_user.go`
- Create: `upstream/plugnmeet-server/pkg/dbmodels/email_verification_code.go`
- Modify: `upstream/plugnmeet-server/pkg/services/db/db_service.go`（`AutoMigrate` 注册新模型）
- Modify: `deploy/dev/config/plugnmeet.yaml`（增加 `product_auth` 本地配置）

**Interfaces:**
- Consumes: 上游 `config.InitAppConfig`、`dbservice.DatabaseService.AutoMigrate`、`config.FormatDBTable`。
- Produces:
  - `config.ProductAuthConfig{JWTSecret string, JWTTTL time.Duration, Email EmailConfig}`
  - `config.EmailConfig{Provider string, SMTPHost string, SMTPPort int, SMTPUsername string, SMTPPassword string, FromAddress string, FromName string}`
  - `dbmodels.ProductUser{ID uint64, Username string, Email string, PasswordHash string, Role string, Status string, EmailVerifiedAt *time.Time, CreatedAt time.Time, UpdatedAt time.Time}`（`TableName() = config.FormatDBTable("product_users")`）
  - `dbmodels.SystemState{ID uint64, AdminInitialized bool}`（`TableName() = config.FormatDBTable("system_state")`）
  - `dbmodels.EmailVerificationCode{ID uint64, Email string, CodeHash string, ExpiresAt time.Time, ConsumedAt *time.Time, Attempts int, CreatedAt time.Time}`（`TableName() = config.FormatDBTable("email_verification_codes")`）
  - 常量：`RoleAdmin = "admin"`、`RoleUser = "user"`、`UserStatusActive = "active"`、`UserStatusDisabled = "disabled"`

- [ ] **Step 1: 编写失败的配置默认值测试**

`product_auth_test.go` 断言：当 `AppConfig.ProductAuth == nil` 时，`InitAppConfig` 填充 `JWTTTL = 12h`、`Email.Provider = "log"`、`Email.SMTPPort = 587`；当 `JWTSecret` 为空时回退使用 `Client.Secret`（避免本地额外配置，生产可独立覆盖）。

- [ ] **Step 2: 在容器中运行测试确认失败**

Run: `MSYS_NO_PATHCONV=1 docker run --rm -v plugnmeet-go-mod-cache:/go/pkg/mod -v plugnmeet-go-build-cache:/root/.cache/go-build -v "D:/code/plugNmeet/upstream/plugnmeet-server:/src" -w /src mynaparrot/plugnmeet-server:base@sha256:0ba248499ebf4c1a8eb2a531d9529af2ff2346b09bc6cab643d16ead9d3fb3cf go test ./pkg/config/ -run TestProductAuth`
Expected: FAIL（`ProductAuthConfig` 未定义）。

- [ ] **Step 3: 实现配置、GORM 模型与迁移注册**

实现 `product_auth.go`、`product_user.go`（`Username` 唯一索引、`Email` 唯一索引、`Role` 默认 `user`、`Status` 默认 `active`）、`email_verification_code.go`（`Email + CreatedAt` 索引），接入 `AutoMigrate`，并在 `deploy/dev/config/plugnmeet.yaml` 增加 `product_auth: {jwt_ttl: 12h, email: {provider: "log", from_address: "noreply@localhost", from_name: "会聚会议"}}`。

- [ ] **Step 4: 运行测试确认通过**

Run: 同 Step 2 容器命令，`go test ./pkg/config/ ./pkg/dbmodels/ ./pkg/services/db/`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add upstream/plugnmeet-server/pkg/config upstream/plugnmeet-server/pkg/dbmodels upstream/plugnmeet-server/pkg/services/db/db_service.go deploy/dev/config/plugnmeet.yaml
git commit -m "feat: add product auth config and user verification models"
```

---

### Task 2: 邮箱验证码服务（SMTP / 本地 log provider）

**Files:**
- Create: `upstream/plugnmeet-server/pkg/services/mailer/mailer.go`
- Test: `upstream/plugnmeet-server/pkg/services/mailer/mailer_test.go`
- Create: `upstream/plugnmeet-server/pkg/models/product_email_code.go`
- Test: `upstream/plugnmeet-server/pkg/models/product_email_code_test.go`
- Modify: `upstream/plugnmeet-server/pkg/app/fx_app.go`（注册 `mailer.New` 与 `models.NewProductEmailCodeModel`）

**Interfaces:**
- Consumes: Task 1 的 `config.EmailConfig`、`dbmodels.EmailVerificationCode`。
- Produces:
  - `mailer.Mailer` 接口：`SendVerificationCode(ctx context.Context, toEmail, code string) error`
  - `mailer.New(cfg *config.AppConfig, logger *logrus.Logger) Mailer`（`Provider == "smtp"` 返回 `SMTPMailer`，否则返回 `LogMailer`）
  - `models.NewProductEmailCodeModel(db *gorm.DB, m mailer.Mailer, app *config.AppConfig, logger *logrus.Logger) *ProductEmailCodeModel`
  - `(m *ProductEmailCodeModel) SendCode(ctx context.Context, email string) (devCode string, err error)`（仅 `log` provider 返回 `devCode`）
  - `(m *ProductEmailCodeModel) VerifyAndConsume(ctx context.Context, email, code string) error`

- [ ] **Step 1: 编写失败的验证码模型测试**

使用 `sqlite.Open(filepath.Join(t.TempDir(), "test.db"))` + fake `Mailer` 断言：
1. `SendCode` 生成 6 位数字码，数据库只存哈希，60 秒内重复发送返回冷却错误。
2. `VerifyAndConsume` 正确验证码成功且 `ConsumedAt` 非空，二次使用返回错误。
3. 连续 5 次错误验证码后，即使第 6 次输入正确也返回错误。
4. 过期（`ExpiresAt` 早于当前时间）验证码返回错误。

- [ ] **Step 2: 运行测试确认失败**

Run: 容器内 `go test ./pkg/models/ -run TestProductEmailCode -v`
Expected: FAIL（`ProductEmailCodeModel` 未定义）。

- [ ] **Step 3: 实现 Mailer 与验证码模型**

`mailer.go` 用标准库 `crypto/rand` 不需要在此层；`SMTPMailer` 用 `net/smtp` + `tls`（端口 465 隐式 TLS，587 STARTTLS），`LogMailer` 仅打印收件人与验证码到日志。`ProductEmailCodeModel` 用 `crypto/rand` 生成 6 位数字，`sha256(email + ":" + code)` 存哈希；校验错误时原子递增 `attempts`。

- [ ] **Step 4: 运行测试确认通过**

Run: 容器内 `go test ./pkg/services/mailer/ ./pkg/models/ -run "TestMailer|TestProductEmailCode" -v`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add upstream/plugnmeet-server/pkg/services/mailer upstream/plugnmeet-server/pkg/models/product_email_code* upstream/plugnmeet-server/pkg/app/fx_app.go
git commit -m "feat: add email verification code service with smtp and log mailers"
```

---

### Task 3: 账户注册、登录、首管理员原子初始化与会话 JWT

**Files:**
- Create: `upstream/plugnmeet-server/pkg/models/product_auth.go`
- Test: `upstream/plugnmeet-server/pkg/models/product_auth_test.go`
- Modify: `upstream/plugnmeet-server/go.mod`（`golang.org/x/crypto` 转为直接依赖）
- Modify: `upstream/plugnmeet-server/pkg/app/fx_app.go`（注册 `models.NewProductAuthModel`）

**Interfaces:**
- Consumes: Task 1 模型、Task 2 `ProductEmailCodeModel.VerifyAndConsume`。
- Produces:
  - `models.ProductRegisterInput{Username, Password, Email, EmailCode string}`
  - `models.NewProductAuthModel(db *gorm.DB, codes *ProductEmailCodeModel, app *config.AppConfig, logger *logrus.Logger) *ProductAuthModel`
  - `(m *ProductAuthModel) Register(ctx context.Context, in ProductRegisterInput) (*dbmodels.ProductUser, error)`
  - `(m *ProductAuthModel) Login(ctx context.Context, username, password string) (*dbmodels.ProductUser, error)`
  - `(m *ProductAuthModel) IssueSession(user *dbmodels.ProductUser) (string, error)`
  - `(m *ProductAuthModel) VerifySession(token string) (*dbmodels.ProductUser, error)`（每次校验数据库中用户存在且 `Status == active`）
  - `models.GenerateRandomPassword(length int) (string, error)`（`crypto/rand`，含大小写、数字、符号）
  - 哨兵错误：`ErrInvalidCredentials`、`ErrUsernameTaken`、`ErrEmailTaken`、`ErrUserDisabled`、`ErrInvalidSession`

- [ ] **Step 1: 编写失败的注册/登录/并发首管理员测试**

在 `product_auth_test.go`（临时 SQLite 文件库，`_busy_timeout=10000`）断言：
1. 首个注册用户 `Role == "admin"`，第二个为 `"user"`；`Login` 成功并签发/解析 JWT；错误密码与不存在用户均返回 `ErrInvalidCredentials`。
2. `TestRegisterConcurrentFirstAdmin`：空库下 16 个 goroutine 使用不同用户名/邮箱并发 `Register`，全部成功后统计 `admin` 数量**恰好为 1**。
3. 被禁用用户（`Status = disabled`）即使密码正确，`Login` 与 `VerifySession` 均拒绝。
4. 重复用户名（大小写不同，如 `Alice` / `alice`）返回 `ErrUsernameTaken`；非法用户名/短密码返回参数错误。

- [ ] **Step 2: 运行测试确认失败**

Run: 容器内 `go test ./pkg/models/ -run "TestProductAuth|TestRegisterConcurrent" -v`
Expected: FAIL（`ProductAuthModel` 未定义）。

- [ ] **Step 3: 实现 `ProductAuthModel`**

- 注册前规范化 `Username = strings.ToLower(strings.TrimSpace(...))`、`Email = strings.ToLower(strings.TrimSpace(...))`，`bcrypt.GenerateFromPassword(..., 12)`。
- 在 `db.Transaction` 内先 `SELECT ... FOR UPDATE` 锁定 `pnm_system_state` 的 `id = 1` 行（不存在则插入），根据 `AdminInitialized` 决定角色并置为 `true`，再消费验证码并插入用户，保证并发唯一管理员。
- JWT 使用 `go-jose/v4` HS256，claims 含 `sub`（用户 ID 字符串）、`username`、`role`、`exp`。

- [ ] **Step 4: 运行测试（含 `-race`）确认通过**

Run: 容器内 `go test -race ./pkg/models/ -run "TestProductAuth|TestRegisterConcurrent" -v`
Expected: PASS，16 并发仅 1 个管理员，无数据竞争。

- [ ] **Step 5: Commit**

```bash
git add upstream/plugnmeet-server/pkg/models/product_auth* upstream/plugnmeet-server/go.mod upstream/plugnmeet-server/go.sum upstream/plugnmeet-server/pkg/app/fx_app.go
git commit -m "feat: add account registration login and atomic first-admin initialization"
```

---

### Task 4: 产品 HTTP API、RBAC 中间件与认证入会桥接

**Files:**
- Create: `upstream/plugnmeet-server/pkg/controllers/product_auth.go`
- Create: `upstream/plugnmeet-server/pkg/controllers/product_meeting.go`
- Test: `upstream/plugnmeet-server/pkg/controllers/product_auth_test.go`
- Modify: `upstream/plugnmeet-server/pkg/app/router.go`（新增 `registerProductRoutes`）
- Modify: `upstream/plugnmeet-server/pkg/app/fx_app.go`（注册两个控制器）
- Create: `scripts/smoke-auth-meeting.mjs`
- Modify: `package.json`（增加 `smoke:auth`）

**Interfaces:**
- Consumes: Task 3 `ProductAuthModel`；上游 `models.RoomModel.CreateRoom` / `IsRoomActive`、`models.AuthModel.GeneratePNMJoinToken`（见 `pkg/controllers/room.go:33-52`）。
- Produces:
  - 公开接口：
    - `POST /api/v1/auth/email-code` `{email}` → `{status:true, dev_code?}`
    - `POST /api/v1/auth/register` `{username,password,email,email_code}` → `{status:true, user:{id,username,email,role}, token}`
    - `POST /api/v1/auth/login` `{username,password}` → `{status:true, user:{...}, token}`
  - 登录接口（Header `Authorization: Bearer <session>`）：
    - `GET /api/v1/auth/me` → `{status:true, user:{id,username,email,role,status}}`
    - `POST /api/v1/meetings/quick` `{title?, nickname?}` → `{status:true, room_id, token}`（仅 `admin` 或 `user` 均可创建，主持人 `is_admin=true`）
    - `POST /api/v1/meetings/join` `{room_id, nickname?}` → `{status:true, room_id, token}`（`is_admin=false`）
  - `ProductAuthController.RequireProductAuth(c fiber.Ctx) error`：解析 `Bearer` token，失败返回 401 JSON `{status:false, msg:"unauthorized"}`。
  - `ProductAuthController.RequireAdmin(c fiber.Ctx) error`：非 `admin` 返回 403 JSON `{status:false, msg:"forbidden"}`。

- [ ] **Step 1: 编写失败的控制器测试**

用 Fiber `app := fiber.New()` 挂载 `registerProductRoutes`（注入临时 SQLite 模型），通过 `app.Test(req)` 断言：
1. 未带 token 或伪造 token 访问 `GET /api/v1/auth/me`、`POST /api/v1/meetings/quick` 返回 401。
2. 注册首个用户后 `role == "admin"`，登录错误密码返回 401 且消息为 `invalid username or password`。
3. 普通用户调用 `POST /api/v1/meetings/quick` 返回 200，且返回的 `token` 可用 `AuthModel.VerifyPlugNmeetAccessToken` 解析为对应 `RoomId` 与 `UserId`（浏览器未接触 API secret）。
4. `POST /api/v1/meetings/join` 对不存在的房间返回 404/400，对活跃房间返回 200。

- [ ] **Step 2: 运行测试确认失败**

Run: 容器内 `go test ./pkg/controllers/ -run TestProduct -v`
Expected: FAIL（`ProductAuthController` 未定义）。

- [ ] **Step 3: 实现控制器、路由与 E2E 脚本**

实现 `product_auth.go`、`product_meeting.go` 并在 `router.go` 注册 `/api/v1` 路由组。实现 `scripts/smoke-auth-meeting.mjs`：对运行中的 `http://localhost:8080` 依次调用 `email-code`（取 `dev_code`）→ `register`（首个管理员）→ `login` → `meetings/quick` → `meetings/join`，断言全部成功。

- [ ] **Step 4: 运行单元测试与本地 E2E**

Run: 容器内 `go test ./pkg/controllers/ -run TestProduct -v` → PASS。
Run: `npm run smoke:auth`（本地 Compose 已启动）→ 输出 `AUTH SMOKE PASS: register -> login -> quick meeting -> join token`。

- [ ] **Step 5: Commit**

```bash
git add upstream/plugnmeet-server/pkg/controllers/product_* upstream/plugnmeet-server/pkg/app/router.go upstream/plugnmeet-server/pkg/app/fx_app.go scripts/smoke-auth-meeting.mjs package.json
git commit -m "feat: expose product auth APIs RBAC middleware and meeting token bridge"
```

---

### Task 5: 管理后台用户管理 API

**Files:**
- Create: `upstream/plugnmeet-server/pkg/models/product_admin_user.go`
- Test: `upstream/plugnmeet-server/pkg/models/product_admin_user_test.go`
- Create: `upstream/plugnmeet-server/pkg/controllers/product_admin_user.go`
- Test: `upstream/plugnmeet-server/pkg/controllers/product_admin_user_test.go`
- Modify: `upstream/plugnmeet-server/pkg/app/router.go`、`upstream/plugnmeet-server/pkg/app/fx_app.go`

**Interfaces:**
- Consumes: Task 3 `GenerateRandomPassword`、bcrypt 哈希；Task 4 `RequireProductAuth` + `RequireAdmin`。
- Produces:
  - `GET /api/v1/admin/users?keyword=&status=&role=&page=1&page_size=20` → `{status:true, total, page, page_size, users:[{id,username,email,role,status,email_verified_at,created_at}]}`
  - `POST /api/v1/admin/users` `{username,email,password?,generate_password?}` → `{status:true, user:{...}, initial_password}`（`initial_password` 仅此一次返回）
  - `PATCH /api/v1/admin/users/:id` `{status?:"active"|"disabled", new_password?}` → `{status:true}`
  - `models.NewProductAdminUserModel(db *gorm.DB, auth *ProductAuthModel, logger *logrus.Logger) *ProductAdminUserModel`

- [ ] **Step 1: 编写失败的权限与管理逻辑测试**

断言：
1. 普通用户调用 `GET/POST/PATCH /api/v1/admin/users*` 均返回 403；管理员返回 200。
2. `POST` 带 `generate_password: true` 时返回 16 位 `initial_password`，且用该密码可成功 `Login`；响应和列表均不含 `password_hash`。
3. `POST` 不允许指定 `role: "admin"`（忽略或返回 400）。
4. 管理员不能禁用自己（返回 400），也不能禁用最后一个 `active` 管理员。
5. `keyword` 能按用户名/邮箱模糊匹配，`status=disabled` 能过滤，`PATCH` 重置密码后旧密码登录失败、新密码登录成功。

- [ ] **Step 2: 运行测试确认失败**

Run: 容器内 `go test ./pkg/models/ ./pkg/controllers/ -run TestProductAdmin -v`
Expected: FAIL（`ProductAdminUserModel` 未定义）。

- [ ] **Step 3: 实现管理模型与控制器并注册路由**

实现分页查询（`page_size` 上限 100）、创建普通用户、事务内检查剩余活跃管理员数量后更新状态/密码哈希；路由挂在 `/api/v1/admin` 组并依次应用 `RequireProductAuth`、`RequireAdmin`。

- [ ] **Step 4: 运行测试确认通过**

Run: 容器内 `go test ./pkg/models/ ./pkg/controllers/ -run TestProductAdmin -v`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add upstream/plugnmeet-server/pkg/models/product_admin_user* upstream/plugnmeet-server/pkg/controllers/product_admin_user* upstream/plugnmeet-server/pkg/app/router.go upstream/plugnmeet-server/pkg/app/fx_app.go
git commit -m "feat: add admin user management APIs with one-time random passwords"
```

---

### Task 6: 前端 Portal 入口、共享主题与登录/注册页面

**Files:**
- Create: `upstream/plugnmeet-client/src/portal.html`
- Create: `upstream/plugnmeet-client/src/portal.tsx`
- Create: `upstream/plugnmeet-client/src/portal/api.ts`
- Create: `upstream/plugnmeet-client/src/portal/theme.ts`
- Test: `upstream/plugnmeet-client/src/portal/theme.test.ts`
- Create: `upstream/plugnmeet-client/src/portal/pages/LoginPage.tsx`
- Create: `upstream/plugnmeet-client/src/portal/pages/RegisterPage.tsx`
- Modify: `upstream/plugnmeet-client/vite.config.ts`（`rolldownOptions.input` 增加 `portal: resolve(..., 'src/portal.html')`，静态复制 `portal.html`）
- Modify: `upstream/plugnmeet-client/src/styles/variables.css`（新增产品品牌令牌，保留上游令牌）
- Modify: `upstream/plugnmeet-server/pkg/app/router.go`（`/login*` 与 `/portal*` 渲染 `portal`）

**Interfaces:**
- Consumes: Task 4 `/api/v1/auth/*` 接口。
- Produces:
  - `portal/theme.ts`：`type PortalTheme = 'light' | 'dark'`；`resolveInitialTheme(stored: string | null, systemDark: boolean): PortalTheme`；`applyPortalTheme(theme: PortalTheme): void`（切换 `body.dark` 并写入 `localStorage('pnm_portal_theme')`）
  - `portal/api.ts`：`apiRequest<T>(path: string, options?: {method?: string, body?: unknown, auth?: boolean}): Promise<T>`；`getSessionToken()` / `setSessionToken()` / `clearSessionToken()`（存 `sessionStorage('pnm_session')`）；401 时自动 `clearSessionToken()` 并跳转 `#/login`。
  - 前端路由（hash）：`#/login`、`#/register`、`#/home`、`#/admin/users`。

- [ ] **Step 1: 编写失败的主题解析测试**

`theme.test.ts` 断言：`resolveInitialTheme('dark', false) === 'dark'`、`resolveInitialTheme(null, true) === 'dark'`、`resolveInitialTheme('invalid', false) === 'light'`；`applyPortalTheme('dark')` 添加 `body.dark` 并持久化。

- [ ] **Step 2: 运行 Vitest 确认失败**

Run: `corepack pnpm run test -- src/portal/theme.test.ts`（在 `upstream/plugnmeet-client`）
Expected: FAIL（`theme.ts` 不存在）。

- [ ] **Step 3: 实现 Portal 入口、API 客户端、登录与注册页**

- `portal.html` 在 `<body>` 内联一段 5 行脚本，在 React 挂载前读取 `pnm_portal_theme` / `prefers-color-scheme` 并设置 `body.dark`。
- `LoginPage`：居中卡片（账户、密码、记住我、忘记密码提示、登录按钮、邮箱验证码注册链接）、右上角主题切换。
- `RegisterPage`：账户、密码、确认密码、邮箱、验证码 + “发送验证码”按钮（60 秒倒计时；`log` 模式下若返回 `dev_code` 显示开发提示）；注册成功自动写入 session 并跳转 `#/home`。

- [ ] **Step 4: 运行前端单测与构建**

Run: `corepack pnpm run test -- src/portal/theme.test.ts && corepack pnpm run build`
Expected: PASS，`dist/portal.html` 生成。

- [ ] **Step 5: Commit**

```bash
git add upstream/plugnmeet-client/src/portal* upstream/plugnmeet-client/src/styles/variables.css upstream/plugnmeet-client/vite.config.ts upstream/plugnmeet-server/pkg/app/router.go
git commit -m "feat: add product portal login registration and shared light dark theme"
```

---

### Task 7: 用户工作台、管理后台用户管理界面与 `v0.2.0` 验收

**Files:**
- Create: `upstream/plugnmeet-client/src/portal/pages/HomePage.tsx`
- Create: `upstream/plugnmeet-client/src/portal/pages/AdminUsersPage.tsx`
- Create: `upstream/plugnmeet-client/src/portal/components/CreateUserDialog.tsx`
- Create: `scripts/smoke-portal.mjs`
- Modify: `package.json`（增加 `smoke:portal`）
- Modify: `upstream/plugnmeet-client/src/assets/locales/zh-CN/translation.json`（如复用公共组件文案）
- Modify: `VERSION`（`0.2.0`）、`CHANGELOG.md`

**Interfaces:**
- Consumes: Task 4/5/6 全部接口；`scripts/smoke-meeting.mjs` 的 Playwright 启动方式。
- Produces:
  - `HomePage`：问候语、当前账户角色、“快速会议”（调 `/meetings/quick` 后跳 `/?access_token=...`）、9 位会议号加入（调 `/meetings/join`）、登出；管理员显示“管理后台”入口。
  - `AdminUsersPage`：搜索框、状态筛选、用户表格（账户、邮箱、角色、状态、注册时间、操作：禁用/启用、重置密码）、“新增用户”按钮（非管理员访问 `#/admin/users` 显示 403 提示并跳回 `#/home`）。
  - `CreateUserDialog`：账户、邮箱、密码方式切换（手动设置 / 生成随机密码）、重新生成、复制密码，提示“随机密码仅在创建成功后展示一次”。

- [ ] **Step 1: 编写失败的 E2E 冒烟脚本**

`scripts/smoke-portal.mjs` 先对未启动的 `portal.html` 断言失败，覆盖：
1. 清空数据库或使用独立用户名，通过 UI 注册首个管理员 → 进入 `#/home` → 点击“快速会议”成功进入会议室。
2. 管理员进入 `#/admin/users`，切换浅色/深色主题并截图（`docs/operations/evidence/p2-admin-users-light.png`、`p2-admin-users-dark.png`）。
3. 通过 `CreateUserDialog` 以“生成随机密码”创建普通用户并复制密码 → 退出登录 → 用新账户+随机密码登录 → 验证无“管理后台”入口，直接访问 `#/admin/users` 被拦截。
4. 管理员禁用该普通用户后，该用户再次登录返回“invalid username or password”。

- [ ] **Step 2: 运行 E2E 确认失败**

Run: `node scripts/smoke-portal.mjs`
Expected: FAIL（工作台快速会议、管理后台用户管理或新增用户对话框尚未实现）。

- [ ] **Step 3: 实现工作台、用户管理页与新增用户对话框**

按 `docs/frontend/meeting-web-design.md` 4.2.1 令牌实现页面与弹窗，保证浅色/深色对比度、加载态、错误提示、删除/禁用二次确认与空状态完整。

- [ ] **Step 4: 构建、重启本地服务并运行完整验收**

Run: `corepack pnpm run build && corepack pnpm run lint:typecheck`（在 `upstream/plugnmeet-client`）→ PASS。
Run: 重启 `plugnmeet-api` 后执行 `node scripts/smoke-portal.mjs && npm test` → 输出 `PORTAL SMOKE PASS`，Node 测试全绿。
更新 `VERSION` 为 `0.2.0` 并在 `CHANGELOG.md` 记录新增功能。

- [ ] **Step 5: Commit**

```bash
git add upstream/plugnmeet-client/src/portal upstream/plugnmeet-client/src/assets/locales/zh-CN/translation.json scripts/smoke-portal.mjs package.json VERSION CHANGELOG.md docs/operations/evidence
git commit -m "feat: add user workspace and admin user management portal for v0.2.0"
```

---

## Self-Review 记录

- **Spec coverage**：覆盖架构文档第 2 节账户/注册/首管理员/管理员新增用户规则、第 7 节身份认证/RBAC/首管理员契约、第 11 节验证码与越权风险，以及前端设计文档 4.1（登录/注册）、4.2.1（主题令牌）、4.6（用户管理）；会议预定、会议历史与会议室 UI 重排归属计划 3。
- **Type consistency**：`ProductUser`、`EmailVerificationCode`、`ProductAuthModel`、`RequireProductAuth`、`RequireAdmin`、`resolveTarballUrls`（已有）、`PortalTheme`、`apiRequest` 在前后任务签名一致。
- **Proportion**：仅固定接口签名、规则值、测试断言与验证命令，未誊写完整实现代码。
