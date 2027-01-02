# 管理后台权限体系与门户/会议端优化（2026-12-31）

状态：已与负责人确认，作为本批需求的单一事实来源。
涉及仓库：`D:\code\plugNmeet`（SZMeet / plugNmeet 产品化仓库）
- 管理门户前端：`upstream/plugnmeet-client/src/portal/`
- 会议室前端：`upstream/plugnmeet-client/src/components/`
- 后端：`upstream/plugnmeet-server/`

## 0. 需求总览与已确认决策

| # | 需求 | 决策 |
|---|---|---|
| 1 | 用户中文名 | `product_users` 增加 `chinese_name`；管理后台创建/编辑/展示/搜索 |
| 2 | `#/manager` 默认页 | 不再写死 `users`；无 `section` 时取**当前用户有权限的菜单中 sort 最小**的一项，并跳转 `#/manager?section=<key>` |
| 3 | 权限管理 | **后端真实存储 + 接口强制校验**；仅两种内置默认角色：`admin`（管理员，首次注册账号默认）与 `user`（普通用户），**不设超级管理员**；管理员可在页面新增自定义角色并分配菜单权限与操作权限 |
| 4 | 系统管理页 | 外观主题 / 邮箱 SMTP / 会议纪要服务方案三张卡片的标题、说明、字段标签、提示文字统一左对齐 |
| 5 | 会议纪要服务 | 增加第三选项「关闭会议纪要服务」；关闭后会议界面点击「会议纪要」提示「会议纪要已关闭，请联系管理员」 |
| 6 | 移动端共享屏幕 | 排查多个会议界面入口；由「移动端一律隐藏」改为能力检测 + 不支持时可见但提示 |
| 7 | 验证码邮件 | 中文模板，品牌名「云会议」 |

## 1. 用户中文名

- DB：`product_users.chinese_name varchar(64) not null default ''`（AutoMigrate 自动加列，无需手写迁移）。
- API 字段：`chineseName`（JSON）。
  - `POST /api/v1/admin/users`：可选 `chineseName`。
  - `PATCH /api/v1/admin/users/:id`：可选 `chineseName`（允许置空）。
  - `GET /api/v1/admin/users`、`GET /api/v1/auth/me`、登录响应中的用户对象：返回 `chineseName`。
  - 列表 `keyword` 同时匹配 `username / email / chinese_name`。
  - 校验：trim 后最长 64 个字符（按 rune），超长 400。
- 前端：
  - `CreateUserDialog` 与编辑用户弹窗增加「中文名」输入（选填）。
  - `AdminUsersPage` 表格新增「中文名」列、卡片视图显示中文名；空值显示 `—`。

## 2. 管理后台默认落地页

根因：`src/portal/route.ts` 的 `getManagerSection()` 在无 `section` 或未知值时固定返回 `users`。

目标行为：
1. 解析 URL：`#/manager?section=<key>`；旧地址 `#/admin/<name>` 继续映射到对应 section。
2. 有 `section` 且当前用户菜单权限包含它 → 进入该 section。
3. 否则（无 `section` / 未知 / 无权限）→ 取当前用户**有权限且状态正常的菜单按 sort 升序的第一个**（sort 相同按 builtin 顺序）→ 通过 `location.hash` 替换为 `#/manager?section=<key>`。
4. 一个菜单都没有权限：显示「暂无可访问的管理菜单」空状态（不跳回 users）。
5. 左侧导航只渲染当前用户有权限的菜单（`/auth/me` 返回的菜单；未加载完成前不再用固定 6 项兜底，改为骨架/空占位，避免闪出无权限菜单）。

实现提示：`getManagerSection()` 改为返回 `ManagerSection | null`，提供 `resolveManagerSection(section, authorizedMenus)`；`AdminLayout` 接收已授权菜单列表；更新 `route.test.ts` 等现有断言（`#/manager` 不再等价 `users`，需覆盖按 sort 取首个有权限菜单）。

## 3. 角色与权限（RBAC）

### 3.1 角色模型

- 内置角色（`is_builtin = true`，不可删除、不可改 code；名称/描述/状态/菜单权限/操作权限可编辑，删除仍返回 400）：
  - `admin`：管理员。初始默认拥有全部菜单与全部操作权限；可按管理员编辑结果收紧或调整，但**不可停用**（`status=disabled` → 400），且**必须保留 `roles:read` 与 `roles:update`**（缺失 → 400），避免把自己锁死；其余菜单/权限可自由增减，变更即时生效。
  - `user`：普通用户。初始默认无管理后台访问权限（`/api/v1/admin/*` 返回 403）；可自由编辑名称/描述/状态/菜单/权限，授予后对应角色用户即可访问，收回或停用后立即无权限。
- 自定义角色：管理员在权限管理页新增/编辑/删除；可分配菜单权限与操作权限。
- 角色字段：`id`（自增或 uuid，沿用项目风格）、`code`（唯一，内置为 `admin`/`user`，自定义由服务端生成如 `role_<id>` 或用户输入且唯一）、`name`（唯一）、`description`、`is_builtin`、`status`（active/disabled）、时间戳。
- 用户表 `product_users.role` 继续存角色 code（字符串），既有 `admin`/`user` 数据自动兼容，无需数据迁移。`PATCH /users/:id` 的 `role` 校验必须为已存在且启用的角色 code（继续拒绝不存在的 code，现有测试 `role: superuser` → 400 保留）。
- 删除角色：仍被用户使用时返回 400；内置角色删除返回 400。
- 修改角色权限即时生效（后端每次鉴权读取数据库/短缓存，不做长缓存；权限变更后无需重新登录，`/auth/me` 下次拉取即新权限）。

### 3.2 数据表（新增，均为 `config.FormatDBTable(...)` 前缀）

- `admin_roles`：`id, code, name, description, is_builtin, status, grants_initialized, created_at, updated_at`。`grants_initialized` 仅用于旧库一次性回填内置默认授权；启动时仅创建缺失的内置角色并写入初始默认授权（admin = 全部菜单 + 全部 18 项权限，user = 空），之后不再覆盖已存在角色的元数据与授权（含人工编辑）。
- `admin_role_menus`：`role_id, menu_id`（联合唯一）。菜单来源 `admin_menus`。
- `admin_role_permissions`：`role_id, permission_code`（联合唯一）。
- 操作权限定义目录：放在后端代码常量（不建表），通过接口返回，供前端勾选展示。

### 3.3 操作权限目录（按钮权限与操作权限合并为「操作权限」）

按现有管理接口盘点后固定以下 code（实现时按实际 handler 补全，不遗漏任何管理写接口）：

| 分组 | code | 说明 |
|---|---|---|
| 用户管理 | `users:read` / `users:create` / `users:update` / `users:reset-password` | 查看、新增、编辑/启停/角色、重置密码 |
| 会议预定 | `scheduled:read` / `scheduled:cancel` | 查看、取消预定 |
| 会议历史 | `history:read` / `history:recording-download` | 查看、下载录制 |
| 权限管理 | `roles:read` / `roles:create` / `roles:update` / `roles:delete` | 角色与授权 |
| 菜单管理 | `menus:read` / `menus:create` / `menus:update` / `menus:delete` | 菜单维护 |
| 系统管理 | `settings:read` / `settings:update` | 查看与修改系统设置（主题/SMTP/会议纪要） |

- 菜单权限：控制是否看到/进入对应后台页面（`users / scheduled / permissions / menus / history / settings` 以及自定义菜单）。
- 操作权限：控制页面内按钮是否显示/可点，同时后端接口校验。
- 后端校验规则：
  - 所有角色（包括内置 `admin` / `user`）统一读库授权：每次请求按 `admin_roles.status` + `admin_role_menus`（仅未停用菜单）+ `admin_role_permissions` 解析（`ResolveAccess` / `RoleHasPermission`），不做 `role=="admin"` 放行短路；角色缺失或停用视为无任何权限。
  - `/api/v1/admin/*` 需要对应操作权限；无权限返回 403（`{"error":"FORBIDDEN", ...}` 或沿用现有错误体）。只读接口（列表/详情）需要 `*:read`，写接口需要对应写权限。
  - 用户对某个菜单有操作权限但无该菜单权限时：后端仍以操作权限为准，但前端不展示该菜单；授权 UI 建议勾选操作权限前先勾选菜单（不强制）。
  - 菜单被停用时，该菜单不在 `/auth/me` 的可用菜单中。

### 3.4 接口契约

统一前缀 `/api/v1`，错误体沿用现有 `{"error","message"}`。

- `GET /api/v1/auth/me`：在现有 user 基础上增加：
  ```json
  {
    "user": { "...": "...", "role": "admin", "chineseName": "" },
    "menus": [ { "id": "menu-users", "key": "users", "name": "用户管理", "path": "/admin/users", "sort": 1, "type": "菜单", "status": "正常" } ],
    "permissions": ["users:read", "users:create", "..."]
  }
  ```
  - 所有角色（含内置 `admin` / `user`）统一返回其角色被授予且未停用的菜单与权限；内置 `admin` 仅因初始默认授权而拥有全部未停用菜单与 18 项权限；角色缺失或停用返回空数组（`user` 初始默认空）。
  - 既有字段不删除，保持向后兼容。
- `GET /api/v1/admin/roles`：角色列表（含内置），每项含 `id, code, name, description, isBuiltin, status, userCount, menuKeys: string[], permissionCodes: string[]`；授权字段来自数据库实际授予行，不再硬编码内置角色。需要 `roles:read`。
- `POST /api/v1/admin/roles`：`{name, description?, menuKeys?: string[], permissionCodes?: string[]}` → 201/200 返回创建对象。重名/非法 key 返回 400。
- `PATCH /api/v1/admin/roles/:id`：可改 `name/description/status/menuKeys/permissionCodes`；`code` 不可改；内置 `admin` / `user` 同样可编辑，其中内置 `admin` 不可停用且最终 `permissionCodes` 必须包含 `roles:read` 与 `roles:update`（否则 400）。
- `DELETE /api/v1/admin/roles/:id`：内置角色或被用户引用 → 400；成功 200。
- `GET /api/v1/admin/permissions`：返回操作权限目录 `[{group, items:[{code,name,description}]}]`。
- `GET /api/v1/admin/menus` 保持现状（管理员可维护菜单），但非 admin 按 `menus:read` 等权限控制。
- 其他管理接口（users / scheduled / history / system-settings 等）统一按 3.3 权限校验；角色授权变更即时生效（无须重新登录，`/auth/me` 下次拉取即新权限）。

### 3.5 前端权限管理页

`AdminPermissionsPage` 重做（去掉 localStorage 的 `adminConfig.ts` 演示数据）：
- 布局：页面顶部或左侧切换两个区：**角色管理**（主）与**操作权限说明**（只读目录，按分组展示 code/名称/说明；也可合并展示）。
- 角色列表以表格/卡片展示（沿用 `AdminViewToggle`、`AdminDataCard`、分页、搜索）：列：角色名称、code、类型（内置/自定义）、用户数、菜单数/权限数、状态、操作（编辑、授权、删除）。内置角色显示「内置」标识，删除按钮禁用。
- 新增/编辑角色弹窗：名称、描述。
- 授权弹窗（或抽屉）：上半部分菜单权限树（来自 `/api/v1/admin/menus`，可勾选，父目录联动子项）；下半部分操作权限按分组勾选。保存调用 PATCH。提供「全选/清空」。
- 按钮可见性：根据 `/auth/me` 的 `permissions` 控制各页面的新增/编辑/删除/重置密码/取消预定/下载录制/保存设置等按钮显示与禁用；无权限不显示。
- 用户管理页角色下拉改为读取角色列表接口（显示角色名称，值为 code）。
- 现有 `adminConfig.ts` 中权限 localStorage 逻辑移除；相关旧测试同步更新。

## 4. 系统管理页左对齐

`AdminSystemSettingsPage` 与 `MeetingNotesSettings`、`SmtpSettingsCard`、`SettingsField`：
- 卡片标题、副标题/说明、字段 label、字段下方提示/错误文字统一 `text-left` / `items-start`；修正目前存在的居中或混排样式。视觉保持现有设计系统（圆角、间距、配色不变）。

## 5. 会议纪要服务「关闭」选项

- 后端：`meetingNotes` 设置增加关闭状态。约定：`provider` 允许值为 `bailian` | `management-platform` | `off`；`enabled` 与之一致（`provider == "off"` 时 `enabled=false`）。保存关闭时保留其他 provider 配置不丢失。
  - `PUT /api/v1/admin/system-settings/meeting-notes` 接受 `provider: "off"`（或 `enabled:false`），返回与 GET 一致的新状态。
  - 会议室客户端需要的状态：在获取房间信息/客户端配置的接口中暴露会议纪要是否启用（例如 `meetingNotesEnabled` 布尔字段，放到房间配置/features 或现有会议纪要入口能拿到的接口中；实现时选改动最小且会议室首屏即可拿到的位置，并写入接口文档）。
  - 后端会议纪要相关接口在关闭时返回明确错误（如 403/409 + `MEETING_NOTES_DISABLED`），不生成纪要。
- 前端系统设置：三张方案卡片：阿里百炼、会管服务、**关闭会议纪要服务**；点击卡片标题/卡片即时切换（沿用现有切换逻辑并补 `off`）；选中关闭后隐藏字段表单，只显示关闭说明；状态 chip 正常显示已保存。
- 会议端：多人视频会议界面（`components/insights-ai/minutesPanel.tsx` 及入口按钮）在关闭状态下点击「会议纪要」弹出提示：**「会议纪要已关闭，请联系管理员」**，不发起纪要请求；启用状态下保持现有行为。

## 6. 移动端共享屏幕

现状：`components/footer/icons/menus/iconsInMenu.tsx` 与 `components/footer/icons/screenshare.tsx` 中 `isMobileOrTablet && !hybrid` 直接隐藏共享屏幕图标。

要求：
1. 先排查「多个视频会议界面」的所有共享屏幕入口（底部主菜单、更多菜单、移动端布局、hybrid/嵌入式等），列出哪些界面在移动端拿不到入口。
2. 将「移动端一律隐藏」改为能力判断：
   - 支持屏幕捕获（`navigator.mediaDevices.getDisplayMedia` 存在且可用，或 hybrid 原生桥提供屏幕共享）→ 显示图标并可正常发起共享；
   - 不支持 → 仍然显示图标（可用态样式），点击弹出提示「当前设备暂不支持共享屏幕，请使用电脑端」；不发起 LiveKit 屏幕共享 track。
   - 移动端其余行为（布局、图标尺寸）保持正常，不出现空白按钮或布局错位。
3. 图标无法显示的根因（隐藏逻辑 / 图标组件渲染 / 条件判断）要在报告中写清并修复。

## 7. 验证码邮件中文模板

- 品牌名：**云会议**；站点：`szmeet.whclaw.top`。
- 主题：`云会议验证码`
- 正文（纯文本，保持两处发送路径一致：`pkg/services/mailer/mailer.go`、`pkg/models/product_email_code.go`）：

```
您好：

您正在使用云会议（szmeet.whclaw.top）进行邮箱验证，本次验证码为：123456

验证码 10 分钟内有效。请勿将验证码泄露给他人。

如非本人操作，请忽略本邮件。
```

- 验证码仍为 6 位、有效期 10 分钟不变；同步更新后端测试断言（原 `Your verification code is: ` 等英文标记）。
- SMTP「测试邮件」如复用模板，也使用中文主题/正文。

## 8. 交付与验收

- 分支：后端 `feat/admin-rbac-backend`、门户前端 `feat/admin-portal`、会议端 `feat/meeting-client-fixes`（可合并为更少分支，但互不覆盖文件）。
- 后端：容器内 `go test ./... -count=1`、`go build ./...` 通过；新增控制器/模型测试覆盖角色 CRUD、授权、权限拒绝 403、内置角色可编辑与 admin 安全保护（不可停用/保留 `roles:read`+`roles:update`）、内置角色删除 400、角色授权变更即时生效、中文名、`provider=off`、中文邮件。
- 前端：`pnpm test`（或仓库现有前端测试命令）+ 构建通过；更新受影响旧测试。
- 集成验收（test-bot）：本地 Docker 部署最新镜像后真实浏览器验证 7 项需求 + 权限强制校验（自定义角色、无权限菜单/操作、admin 全通）+ 回归登录/用户管理/会议纪要/验证码邮件。
