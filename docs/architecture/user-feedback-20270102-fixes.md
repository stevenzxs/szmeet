# 用户反馈 2027-01-02 修复规格（TC-FB-001 / TC-FB-002 / TC-FB-003/004）

> 权威来源：本文件。上游背景与既有契约见 `docs/architecture/admin-rbac-portal-updates-20261231.md`（§1 用户中文名、§3 RBAC、§7 验证码邮件）与 `docs/backend/admin-rbac-20261231.md`。
> 触发：owner 对 test-bot 分诊报告 `docs/test/reports/test-report-20270102-1920-user-feedback-triage.md` 的反馈回复「修复」。
> 范围：产品代码修复由 backend-bot / frontend-bot 执行；UI 规格由 UI bot 更新；test-bot 负责测试资产与复验；架构师负责集成交付与本地共享 `deploy/dev` 部署及数据修正。不得修改 `docs/test/` 业务断言（test-bot 负责）。

## 1. TC-FB-001 验证码邮件发件人名称应为「云会议」

### 1.1 根因与契约
- 验证码邮件实际发件人显示名称来自管理员保存的系统设置 SMTP 配置（`pnm_system_settings.smtp_config.fromName`，`GetSMTPRuntimeConfig` 优先），该值早于品牌口径被保存为 `plugNmeet`，覆盖了启动配置 `product_auth.email.from_name=云会议`；且管理后台「系统管理 → 邮件验证码」卡片无「发件人名称」字段，无法在界面修正。

### 1.2 后端契约
1. 配置默认值：`pkg/config/product_auth.go` 中 `ProductAuth.Email.FromName` 默认值由 `plugNmeet` 改为 `云会议`。
2. 运行时发件人名称解析（`GetSMTPRuntimeConfig` / 邮件发送路径统一）：
   - 取已保存的 `smtp_config.fromName`（`strings.TrimSpace`）；
   - 若为空，或为历史遗留品牌值 `plugNmeet`、`会聚会议`，则回退到启动配置 `product_auth.email.from_name`（该配置默认 `云会议`）；
   - 其他显式值（包括管理员在界面自定义的名称）原样生效。
3. 系统设置 API：`GET /api/v1/admin/system-settings` 返回 `smtp.fromName`；`PUT`（或现有保存 SMTP 的接口）接受 `smtp.fromName`（字符串，trim，最长 128 字符，超出/非法 400；空字符串允许保存并由上述规则回退）。保存后立即生效，无需重启。
4. 本地共享 dev 数据修正：部署后把 `pnm_system_settings.smtp_config.fromName` 更新为 `云会议`（由架构师在部署窗口执行并核对 DB 与 `GET /admin/system-settings`）。
5. 文档口径：`docs/backend/admin-system-settings.md` 与相关示例统一为「云会议」；补充测试覆盖空/遗留值回退、自定义值生效、超长 400、保存后运行时生效。不发送真实邮件。

### 1.3 前端与 UI 契约
1. 系统管理 → 邮件验证码卡片新增「发件人名称」可编辑字段：
   - label 文案「发件人名称」；输入框 `id="smtp-from-name"`、`name="fromName"`、`aria-label="发件人名称"`（或等价可被 `input[id*="fromName" i], input[name*="fromName" i], input[aria-label*="发件人" i]` 定位）；占位/说明体现默认「云会议」；与现有「发件邮箱」「授权码（Key）」同卡片同左对齐布局。
   - 保存时随 SMTP 设置提交 `fromName`；回显 `smtp.fromName`；为空时回退显示/提交默认「云会议」。
   - 系统设置保存权限门槛不变（`settings:update`）。
2. UI bot 更新 `docs/ui/meeting-suite-design.md` 与 `meeting-suite-interactions.md` 的邮件验证码卡片规格与交互说明（增加发件人名称字段）。

## 2. TC-FB-002 权限管理页内置角色「只读」改为「可读可写」

### 2.1 范围
- 内置 `admin`（管理员）与 `user`（普通用户）角色：编辑入口、配置授权入口可点击；编辑弹窗可修改名称/描述/状态；授权弹窗菜单权限与操作权限复选框可勾选、支持全选/清空并「保存」。
- 保留保护：
  - `isBuiltin` 标识仍为 true；内置角色仍**不可删除**（DELETE 返回 400）。
  - 角色 `code` 仍只读不可修改（所有角色）。
  - 内置 `admin` 角色**不可停用**（`status=disabled` → 400），且其 `permissionCodes` 必须保留 `roles:read` 与 `roles:update`（缺失 → 400），避免管理员把自己锁死；其余菜单/操作权限可自由增减。
  - 内置 `user` 角色可自由编辑名称/描述/状态/菜单/权限（默认为空）。
  - 角色名称唯一性校验沿用（重名 400）。
- 授权变更即时生效（沿用每次请求查库，无缓存）。

### 2.2 后端契约
1. `UpdateRole`（PATCH `/api/v1/admin/roles/:id`）：不再因 `target.IsBuiltin` 整体拒绝；允许修改 `name/description/status/menuKeys/permissionCodes`；`code` 不可改。仅当目标为内置 `admin` 且请求将其 `status` 设为 `disabled`，或最终 `permissionCodes` 不含 `roles:read` 或 `roles:update` 时返回 400（错误信息明确）。
2. `DeleteRole`（DELETE `/api/v1/admin/roles/:id`）：内置角色仍返回 400（保持不可删除）。
3. `ResolveAccess`：内置 `admin`/`user` 不再硬编码全权限/空权限，统一读取 `admin_role_menus` / `admin_role_permissions` 与 `admin_roles.status`：
   - 角色 `status=disabled` 时视为无任何菜单与操作权限（`/api/v1/admin/*` → 403，`/auth/me` 该角色 menus 为空）；
   - 角色启用时按授权的菜单（未停用）与操作权限码返回；
   - 角色不存在同样无权限。
4. 启动 seed 保持幂等初始化：仅在新建/缺失内置角色时写入默认授权（admin = 全部菜单 + 全部 18 项操作权限；user = 空）；已存在的内置角色授权不得在每次启动被覆盖。
5. 更新 `docs/backend/admin-rbac-20261231.md`（D1 后的新偏差/变更说明、§3 内置角色规则、测试说明）与模型/控制器测试：
   - 内置角色 PATCH 名称/描述/状态/权限成功并即时生效；
   - 内置 admin 停用 → 400；移除 `roles:read` 或 `roles:update` → 400；
   - 内置 user 授权菜单/权限后该角色用户可访问对应接口，收回后立即 403；
   - 内置角色 DELETE 仍 400；
   - 重名 400；其他既有用例回归。

### 2.3 前端与 UI 契约
1. 权限管理页（`AdminPermissionsPage.tsx` 等）：
   - 内置角色行的「编辑角色」「配置授权」按钮不再 `disabled`/`aria-disabled`；行内「删除」仍禁用（或按既有设计不渲染删除入口），保留 `内置` 徽标。
   - 编辑角色弹窗：内置角色 `name/description/status` 字段可编辑（`#role-edit-name`、`#role-edit-description` 等保持现有 id），保留「保存」按钮；`code` 只读；内置 admin 的「停用」选项禁用并提示「管理员角色不可停用，且需保留「查看角色」「编辑角色」权限」之类说明（不得出现「不可编辑」只读提示）。
   - 配置授权弹窗：菜单树与操作权限 6 组 18 项复选框全部可勾选、支持全选/清空、底部有「保存」与「取消」；移除「管理员始终拥有全部菜单与操作权限，不可编辑」等只读提示；保存调用现有 PATCH 接口并把返回角色写回列表/提示成功。
   - 按 `/auth/me` 的 `permissions` 控制按钮的既有逻辑保持（`roles:update` 才显示编辑/配置授权；`roles:delete` 才显示删除，内置仍不显示/禁用）。
2. UI bot 更新 `docs/ui/meeting-suite-design.md` 与 `meeting-suite-interactions.md`：修正内置角色「只读保护/无保存」规格为可编辑可授权（保留内置徽标、code 只读、删除保护、admin 不可停用与保留权限提示），必要时更新主稿 `.fig` 对应画板说明；在 `docs/ui/UI-CHANGES.md` 记录变更。
3. 前端测试更新既有内置只读断言为新行为；新增内置角色编辑/授权保存单测；`pnpm test`、`pnpm lint:typecheck`、`pnpm build` 通过。

## 3. TC-FB-003/004 邀请链接登录后保留原会议目标（体验修复）

- 未登录访问 `portal.html#/join/<roomId>`：保留目标（如 sessionStorage / 登录路由参数），登录成功后回到 `#/join/<roomId>` 并自动打开加入会议弹窗、预填会议号；不改变已登录行为。
- 共享同一浏览器/会话下取消登录或主动退出后不残留错误目标（登录成功消费后清除）。
- 该改动由 frontend-bot 实现并补测试；UI/交互文档可由 UI bot 简要补充登录页说明（可选）。

## 4. 局域网 Android 手机无法加入（环境项，非本批代码范围）

- 测试报告确认是宿主 WSL Mirrored 端口发布、公网 DNS 解析到不同网段（`192.168.100.21` vs PC `192.168.3.x`）及 Android 不信任本地自签证书等环境问题；服务端/LiveKit 无手机端 participant 记录。
- 本批不通过改产品代码规避；owner 需确认手机访问方式（同网段 DNS/hosts、信任证书或调整端口发布）。test-bot 复验报告标注为环境未验证项。

## 5. 验收
1. 本地 `deploy/dev` 部署后运行 `node docs/test/verify-user-feedback-20270102.mjs`（TC-FB-001~004）；TC-FB-001 与 TC-FB-002 必须 PASS，TC-FB-003/004 如实现则 PASS。
2. 回归 `node docs/test/verify-admin-rbac-portal-20261231.mjs` 全量；test-bot 同步更新 TC-RBAC-003 对内置角色的断言（内置可编辑/不可删除、admin 安全约束）并回归全通过。
3. `GET /api/v1/admin/system-settings` 的 `smtp.fromName == "云会议"` 且 dev DB 一致；不发送真实验证码邮件。
