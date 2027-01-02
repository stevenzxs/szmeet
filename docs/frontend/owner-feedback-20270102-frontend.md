# 2027-01-02 用户反馈前端修复说明（owner 分诊反馈）

对齐基线：`origin/main` `aaca766`（含架构规格 `docs/architecture/user-feedback-20270102-fixes.md` §1–§3、UI 规格 `UI-20270102-01` 与 `docs/ui/meeting-suite-interactions.md` §9）。

范围：仅 `upstream/plugnmeet-client`（门户 `src/portal`）与本文档；未修改 `docs/ui`、`docs/architecture`、`docs/test`、`docs/backend` 或后端 Go 代码。

## 1. TC-FB-001 SMTP 发件人名称

**字段与组件**（`src/portal/components/SmtpSettingsCard.tsx`、`SettingsField.tsx`、`pages/AdminSystemSettingsPage.tsx`）

- 在「邮箱 SMTP 设置」卡片新增可编辑字段「发件人名称」：
  - label：`发件人名称`
  - 输入框：`id="smtp-from-name"`、`name="fromName"`、`aria-label="发件人名称"`、`maxLength={128}`
  - 占位：`如 云会议（默认）`；卡片说明补充「发件人名称默认『云会议』」
  - 与「发件邮箱」「授权码（Key）」同卡片、同左对齐网格布局
- `SettingsField` 新增可选 `name` / `ariaLabel` 属性并透传，其余字段保持原行为。
- 回显：`GET /api/v1/admin/system-settings` 返回的 `smtp.fromName`（`AdminSystemSettingsPage` 对首尾空白做 trim）；缺失或空白时显示默认值 `云会议`（`DEFAULT_SMTP_FROM_NAME`）。
- 保存：随既有自动保存链路（blur/Enter）提交 `PUT /api/v1/admin/system-settings/smtp`，请求体携带 `fromName`；提交前 trim，空值回退为 `云会议`。`PUT` 失败（如超长/非法 400）由 `SettingsField` 在字段下方以 `role="alert"` 内联显示错误并保留草稿，可修改后重试。
- 权限门槛不变：仅 `settings:read` 的只读角色仍禁用该输入框并显示既有只读提示；`settings:update` 才可编辑保存。

**与规格差异**

- 规格 §1.3 同时要求「为空时回退显示/提交默认『云会议』」，UI §9.2 说明空字符串允许保存并由后端回退；前端采用提交 `云会议`（`value.trim() || '云会议'`），因此经界面保存不会向后端发送空字符串；直接调用 `PUT` 传空字符串仍由后端按 §1.2 规则回退。
- 前端 `maxLength=128` 阻止输入超过 128 字符；超长/非法值仍以后端 400 为准并以内联错误提示呈现。

## 2. TC-FB-002 权限管理内置角色可读可写

**组件与交互**（`src/portal/pages/AdminPermissionsPage.tsx`、`pages/AdminManagerPage.tsx`）

- 页面副标题更新为 `管理后台角色、菜单权限与操作权限；内置角色可编辑授权、不可删除`。
- 内置「管理员」（`admin`）与「普通用户」（`user`）：
  - 保留 `内置` 徽标与类型列 `内置`；`isBuiltin` 判定不变。
  - 行内「编辑角色」「配置授权」按钮不再 `disabled`/`aria-disabled`，可点击打开弹窗；仍仅按 `/auth/me` 的 `permissions`（`roles:update`）渲染。
  - 行内「删除角色」仍禁用（`disabled` + `aria-disabled`，不打开确认弹窗）；被引用自定义角色继续禁用并显示 `该角色下仍有 N 个用户，无法删除`，内置角色 Tooltip 保持 `删除角色`。删除按钮仍仅 `roles:delete` 渲染。
- 编辑角色弹窗（保持 `#role-edit-name`、`#role-edit-description`、`#role-edit-code`、`role-edit-status` 等既有 id）：
  - 名称、描述、状态均可编辑并保留「保存」；`code` 只读且禁用。
  - 内置 `admin`：「停用」单选项禁用（`disabled` + `aria-disabled`），并显示提示 `管理员角色不可停用，且需保留「查看角色」「编辑角色」权限`；打开弹窗时强制状态为启用，提交时亦拦截 `disabled`。
  - 内置 `user` 可自由修改名称、描述、状态。
  - 保存调用既有 `updateAdminRole`（`PATCH /api/v1/admin/roles/:id`，提交 `{ name, description, status }`）；成功后显示 `角色已保存`、关闭弹窗并将返回角色写回列表（按 `id` 或 `code` 替换；若接口未返回角色则回退 `loadRoles()`）。
- 配置授权弹窗：
  - 菜单权限树（父级 `管理后台` 三态 + 子菜单）与操作权限 6 组 18 项复选框对内置与自定义角色全部可勾选，无禁用。
  - 菜单权限提供 `全选` / `清空`；操作权限各组分组头为三态复选（可整组勾选/取消）；`已选 N / 总数` 实时更新；保留「未勾选对应菜单权限时，操作权限仅用于接口鉴权，页面入口不会显示。」非阻断提示。
  - 底部 `取消` / `保存`；保存调用既有 `PATCH /api/v1/admin/roles/:id`，提交 `{ menuKeys, permissionCodes }`；成功后关闭弹窗、显示 `授权已保存` 并将返回角色写回列表；失败保留弹窗并在弹窗内展示后端错误原因。
  - 已移除只读提示「管理员始终拥有全部菜单与操作权限，不可编辑」及原保存前拦截内置角色的判断。
- 按钮显隐沿用 `/auth/me` permissions：`roles:update` 渲染编辑/配置授权，`roles:delete` 渲染删除，无权限不渲染。

**与规格差异**

- 内置 `admin` 授权保存时若移除 `roles:read`/`roles:update`，前端不预先拦截，交由后端按 §2.2/§2.3 返回 400，弹窗保留并展示错误信息；前端已阻止通过编辑弹窗停用 `admin`。
- 操作权限区未新增全局「全选/清空」按钮，沿用各组分组头三态实现整组全选/清空（UI §9.1 只要求菜单树有全选/清空）。
- 后端 §1.2/§2.2（`UpdateRole` 放开内置角色、`ResolveAccess` 读库、`fromName` 校验）不在本次改动范围；本地运行后端未更新时，内置角色实际保存仍可能返回 400，需 backend 变更部署后联调复验。

## 3. TC-FB-003 / TC-FB-004 邀请链接登录后保留目标

**组件与流程**（`src/portal/PortalApp.tsx`、`pages/LoginPage.tsx`、`route.ts`、`api.ts`）

- 未登录访问 `#/join/<roomId>` 时，`PortalApp` 改写为登录路由参数 `#/login?redirect=%23/join/<roomId>`（保留原目标，不引入 sessionStorage）。
- 登录成功后 `LoginPage` 按当前 login hash 的 `redirect` 回跳 `#/join/<roomId>`；`HomePage` 既有深链逻辑自动打开加入会议弹窗并预填会议号（沿用现有 9 位会议号 `^#/join/(\d{9})$`）。无目标或校验失败时回到 `#/home`。
- 登录成功后地址已切换为原目标 hash，登录参数即被消费，不残留旧目标；取消登录/主动登出（`logoutToLogin` 固定跳 `#/login`）不会携带历史目标。
- `sanitizePortalRedirect` 仅接受站内 hash 路径：拒绝外部 URL、`//` 协议相对路径、反斜杠、控制字符及 `/login`、`/register` 自身，防开放重定向与登录循环。
- 已登录用户打开带 `redirect` 的登录/注册页同样跳到安全目标；`api.ts` 在 401 处理时保留当前 hash 目标；已登录访问普通页面行为不变。
- `buildLoginHash` 输出 `#/login?redirect=%23/join/123456789`（保留 `/` 便于定位与展示，`redirect` 值仍经 `sanitizePortalRedirect` 安全校验）。

**与规格差异**

- 规格 §3 允许 sessionStorage 或登录路由参数；本实现选择登录路由参数，无跨标签页/浏览器会话存储。
- 保持现有 HomePage 仅识别 9 位数字会议号的深链约束，非 9 位 roomId 的 `#/join/...` 不会自动弹窗（与既有行为一致）。

## 4. 测试与验证

- 新增/更新单元测试：
  - `src/portal/__tests__/AdminSystemSettingsPage.test.ts`：发件人名称字段可编辑、`id`/`name`/`aria-label`/`maxLength`/占位/说明断言、回显与空值提交默认 `云会议`；
  - `src/portal/__tests__/AdminPermissionsPage.builtin.test.ts`：内置 admin/user 编辑与配置授权按钮启用、删除禁用、编辑保存 PATCH 与返回角色写回列表、admin 停用禁用与提示、授权保存 PATCH 与返回角色写回、权限显隐；
  - `src/portal/__tests__/rbacPagesContract.test.ts`：内置角色契约更新（新副标题、admin 不可停用提示、无只读提示）；
  - `src/portal/__tests__/route.test.ts`：登录 redirect 构建/解析、安全校验与开放重定向防护；
  - `src/portal/__tests__/LoginPage.redirect.test.ts`：登录后回到邀请链接目标、非法目标回退首页。
- 验证结果：
  - `pnpm test`：102 个测试文件 / 987 个用例全部通过。
  - `pnpm lint:typecheck`：通过。
  - `pnpm build`：构建成功。
