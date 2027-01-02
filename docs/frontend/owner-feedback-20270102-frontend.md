# 2027-01-02 用户反馈前端修复说明（owner 分诊反馈）

范围：仅 `upstream/plugnmeet-client`（门户 `src/portal`）与本文档；未修改 `docs/ui`、`docs/architecture`、`docs/backend` 或后端代码。

## 1. TC-FB-001 SMTP 发件人名称（`SmtpSettingsCard.tsx`）

- 在「邮箱 SMTP 设置」卡片新增可编辑字段「发件人名称」（`#smtp-fromName`）。
- 读取已有设置时回填 `fromName`；缺失或空白时回退默认值 `云会议`（`DEFAULT_SMTP_FROM_NAME`）。
- 保存沿用既有自动保存链路与 `PUT /api/v1/admin/system-settings/smtp`，提交 `fromName` 字段；空值保存时回退 `云会议`。
- 仅 `settings:read` 的只读角色仍禁用该输入框。

## 2. TC-FB-002 权限管理内置角色可读可写（`AdminPermissionsPage.tsx`）

- 内置「管理员」「普通用户」保留「内置」标识与删除保护，但：
  - 行内「编辑角色」「配置授权」入口不再禁用；
  - 编辑弹窗的角色名称、描述、状态可编辑并显示「保存」，提交既有 `PATCH /api/v1/admin/roles/:id`；
  - 配置授权弹窗 32 个复选框（菜单 + 操作权限）均可勾选，提供「全选/清空」与底部「保存」，提交既有 `PATCH /api/v1/admin/roles/:id` 的 `{ menuKeys, permissionCodes }`；
  - 移除只读提示「管理员始终拥有全部菜单与操作权限，不可编辑」以及前端保存调用中对内置角色的拦截。
- 打开授权弹窗时使用接口返回的角色 `menuKeys` / `permissionCodes` 作为初始勾选（内置 `user` 默认为空，可勾选；内置 `admin` 由后端返回全部）。
- 后端需同步放开内置角色更新与 `ResolveAccess` 硬编码，否则保存仍会返回 400。

## 3. TC-FB-003 / TC-FB-004 邀请链接登录后保留目标（`PortalApp.tsx` / `LoginPage.tsx` / `route.ts` / `api.ts`）

- 未登录访问 `#/join/<roomId>` 时不再简单改写为 `#/login`，而是生成 `#/login?redirect=<encoded target>`，保留原目标。
- 登录成功后按 `redirect` 回到原目标（邀请链接回到 `#/join/<roomId>`，由 `HomePage` 的 deep join 自动打开加入会议弹窗并预填会议号）；无目标或校验失败时默认 `#/home`。
- `sanitizePortalRedirect` 仅接受站内 hash 路径，拒绝外部 URL、协议相对路径、反斜杠、控制字符及 `/login` `/register` 自身，避免开放重定向与登录循环。
- 已登录用户打开带 `redirect` 的登录页也回到安全目标；401 会话失效时同样保留当前目标。

## 4. 测试与验证

- 新增/更新单元测试：
  - `src/portal/__tests__/AdminSystemSettingsPage.test.ts`：发件人名称字段可编辑并保存 `fromName`、缺失时默认 `云会议`；
  - `src/portal/__tests__/rbacPagesContract.test.ts`：内置角色编辑/授权契约更新；
  - `src/portal/__tests__/route.test.ts`：登录 redirect 保留与开放重定向防护；
  - `src/portal/__tests__/LoginPage.redirect.test.ts`：登录后回到邀请链接目标、非法目标回退首页。
- `pnpm test`：101 个测试文件 / 981 个用例全部通过。
- `pnpm lint:typecheck`：通过。
- `pnpm build`：构建成功。
