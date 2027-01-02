# 管理后台 RBAC、用户中文名、会议纪要关闭与中文验证码邮件（后端接口契约）

本文档描述 `docs/architecture/admin-rbac-portal-updates-20261231.md`（单一事实来源）中需求 #1、#3、#5、#7 的后端实现契约，供前端联调、测试与验收使用。

- 服务：`upstream/plugnmeet-server`（分支 `feat/admin-rbac-backend`，基于 `7c0693f`）
- 路由前缀：`/api/v1`
- 架构来源：`docs/architecture/admin-rbac-portal-updates-20261231.md` §1（用户中文名）、§3（角色与权限 RBAC）、§5（会议纪要关闭选项）、§7（验证码邮件中文模板）、§8（交付与验收）
- 前端对齐参考：`docs/frontend/admin-rbac-portal-meeting-notes-20261231.md` §4（前端分支 `stevenzxs/feat-rbac-and-portal`，`b3259f6`）

## 0. 实际字段 / 路径清单（速查）

### 0.1 接口路径

| 方法 | 路径 | 说明 | 权限 |
|---|---|---|---|
| GET | `/api/v1/auth/me` | 当前用户 + `menus` + `permissions` | 登录（Bearer JWT） |
| GET | `/api/v1/admin/roles` | 角色列表（含内置） | `roles:read` |
| POST | `/api/v1/admin/roles` | 创建自定义角色 | `roles:create` |
| PATCH | `/api/v1/admin/roles/:id` | 编辑角色 / 授权 | `roles:update` |
| DELETE | `/api/v1/admin/roles/:id` | 删除自定义角色 | `roles:delete` |
| GET | `/api/v1/admin/permissions` | 操作权限目录（6 组 18 项） | `roles:read` |
| GET | `/api/v1/admin/users` | 用户列表，支持 `keyword` / `chinese_name` / `email` / `status` / `role` / `page` / `page_size` | `users:read` |
| POST | `/api/v1/admin/users` | 创建用户，可选 `chineseName`（兼容 `chinese_name`），`role` 为已存在且启用的角色 code（含内置 `admin` 与自定义角色） | `users:create` |
| PATCH | `/api/v1/admin/users/:id` | 编辑用户，可选 `chineseName`（兼容 `chinese_name`，允许置空） | `users:update` |
| DELETE | `/api/v1/admin/users/:id` | 删除用户 | `users:update` |
| GET/POST/PATCH | `/api/v1/admin/menus`（`:id`） | 菜单维护（既有） | `menus:read/create/update` |
| GET | `/api/v1/admin/meetings/scheduled` | 预定列表（既有） | `scheduled:read` |
| DELETE | `/api/v1/admin/meetings/scheduled/:id` | 取消预定（既有） | `scheduled:cancel` |
| GET | `/api/v1/admin/meetings/history` | 历史列表（既有） | `history:read` |
| GET | `/api/v1/admin/meetings/:roomId/recording-download` | 录制下载（既有） | `history:recording-download` |
| GET | `/api/v1/admin/system-settings` | 读取系统设置 | `settings:read` |
| PUT/POST/DELETE | `/api/v1/admin/system-settings/...` | 主题、SMTP、SMTP 测试、会议纪要、room-notes 迁移（既有） | `settings:update` |

### 0.2 关键 JSON 字段

| 位置 | 字段 | 类型 | 说明 |
|---|---|---|---|
| 用户对象（`/auth/me`、登录、`/admin/users` 列表、创建/更新响应） | `chineseName` | string | 中文名；未设置为 `""` |
| `GET /admin/users` 查询参数 | `keyword` | string | 匹配 `username` / `email` / `chinese_name` |
| `GET /admin/users` 查询参数 | `chinese_name`（别名 `chineseName`） | string | 仅匹配 `chinese_name` 子串 |
| `POST/PATCH /admin/users` 请求体 | `chineseName`（兼容 `chinese_name`） | string | trim 后最长 64 rune，超长 400；PATCH 传 `""` 清空 |
| `GET /auth/me` 响应 | `user` / `menus` / `permissions` / `status` | object / array / array / bool | 既有 `status`、`user` 保留 |
| 角色对象（角色 CRUD 响应） | `id, code, name, description, isBuiltin, status, userCount, menuKeys, permissionCodes` | 见 §2 | 列表响应 `{status:true, roles:[...]}`，单个响应 `{status:true, role:{...}}` |
| 权限目录响应 | `{status:true, groups:[{group, items:[{code, name, description}]}]}` | — | 6 组 18 项 |
| `PUT /admin/system-settings/meeting-notes` 请求/响应 | `meetingNotes.provider` = `bailian` \| `management-platform` \| `off`；`meetingNotes.enabled` | string / bool | `provider=off` 时强制 `enabled=false`，保留 provider 配置 |
| 会议纪要关闭时会议纪要接口 | HTTP 403 `{status:false, code:"MEETING_NOTES_DISABLED", msg:"会议纪要已关闭，请联系管理员"}` | — | `/api/insights/minutes/*`、`/meeting-summary` |
| 会议首屏响应 | `meetingNotesEnabled` | bool | 见 §4 的 4 个位置 |
| 房间元数据 | `RoomMetadata.extraData.meetingNotesEnabled` | string `"true"` \| `"false"` | 房间创建默认值写入；`provider=off` 或 `enabled=false` 均为 `"false"` |

## 1. 用户中文名（架构 §1）

- DB：`product_users.chinese_name varchar(64) not null default ''`（`dbmodels.ProductUser.ChineseName`，AutoMigrate 自动加列）。
- 校验：`models.NormalizeChineseName` 做 `strings.TrimSpace`，按 Unicode rune 计 `<= 64`，超长返回 `models.ErrInvalidUserInput`，控制器映射 400。
- `POST /api/v1/admin/users`
  - 请求体新增可选 `chineseName`；同时接受 `chinese_name` 别名（仅当 `chineseName` 为空时采用别名）。
  - 响应：`{status:true, user:{..., chineseName}, initial_password}`。
  - 角色：`role` 必须是已存在且启用的角色 code（默认 `user`）；可创建内置 `admin`、`user` 及任意启用的自定义角色；`superuser` 等不存在 code 或已停用角色 → 400（`ErrInvalidUserInput`，见 §3 与 §5 D1）。
- `PATCH /api/v1/admin/users/:id`
  - 请求体可选 `chineseName`（`*string`，nil = 不修改；`""` = 清空）；接受 `chinese_name` 别名。
  - 其他字段保持不变（`status` / `new_password` / `email` / `role`）。
  - 超长 → 400；不存在的 role → 400（`role: "superuser"` 仍 400）。
- `GET /api/v1/admin/users`
  - 每项用户对象含 `chineseName`。
  - `keyword` 用 `LOWER(username) LIKE ? OR LOWER(email) LIKE ? OR LOWER(chinese_name) LIKE ?` 匹配（大小写不敏感）。
  - 新增专用筛选 `chinese_name`（别名 `chineseName`）：`LOWER(chinese_name) LIKE ?`，与 `email` / `status` / `role` / `keyword` 为 AND 关系。
- `GET /api/v1/auth/me`、`POST /api/v1/auth/login` 的用户对象均含 `chineseName`。
- 响应体 `productUserDTO`：`{id, username, email, role, chineseName, status?, created_at?}`。

## 2. RBAC 角色与权限（架构 §3）

### 2.1 数据表

- `admin_roles`：`id, code(unique), name(unique), description, is_builtin, status(active|disabled), grants_initialized, created_at, updated_at`（`pkg/dbmodels/admin_role.go`，均经 `config.FormatDBTable`）。`grants_initialized` 标记该内置角色的默认授权是否已初始化（一次性回填用）。
- `admin_role_menus`：`role_id, menu_id`（联合唯一）。
- `admin_role_permissions`：`role_id, permission_code`（联合唯一）。
- 启动/迁移时 `seedInitialData` 幂等调用 `SeedDefaultAdminRoles`：仅在内置角色缺失时创建 `admin`（全菜单 + 全部 18 项权限）与 `user`（无任何管理权限）；旧库已有角色且 `grants_initialized=false` 时仅做一次默认授权回填并置 `true`；此后每次启动都不再覆盖已存在角色的名称/描述/状态与授权（含管理员清空全部授权的场景）。

### 2.2 操作权限目录（`pkg/models/product_admin_role.go` · `PermissionCatalog()`）

6 组 18 项，目录不建表，经 `GET /api/v1/admin/permissions` 返回：

| 分组 | code | 名称 | 说明 |
|---|---|---|---|
| 用户管理 | `users:read` | 查看用户 | 查看用户列表与详情 |
| 用户管理 | `users:create` | 新增用户 | 创建新的管理后台用户 |
| 用户管理 | `users:update` | 编辑用户 | 编辑用户资料、启停与角色 |
| 用户管理 | `users:reset-password` | 重置密码 | 重置指定用户的登录密码 |
| 会议预定 | `scheduled:read` | 查看预定 | 查看已预定的会议列表 |
| 会议预定 | `scheduled:cancel` | 取消预定 | 取消尚未开始的预定会议 |
| 会议历史 | `history:read` | 查看历史 | 查看已结束会议历史记录 |
| 会议历史 | `history:recording-download` | 下载录像 | 下载会议录制文件 |
| 权限管理 | `roles:read` | 查看角色 | 查看角色列表与操作权限目录 |
| 权限管理 | `roles:create` | 新增角色 | 创建自定义角色 |
| 权限管理 | `roles:update` | 编辑角色 | 编辑角色资料并配置授权 |
| 权限管理 | `roles:delete` | 删除角色 | 删除未被引用的自定义角色 |
| 菜单管理 | `menus:read` | 查看菜单 | 查看后台菜单配置 |
| 菜单管理 | `menus:create` | 新增菜单 | 新增目录、菜单或按钮 |
| 菜单管理 | `menus:update` | 编辑菜单 | 编辑菜单名称、路由与状态 |
| 菜单管理 | `menus:delete` | 删除菜单 | 删除未使用的菜单项 |
| 系统管理 | `settings:read` | 查看设置 | 查看外观、SMTP 与会议纪要设置 |
| 系统管理 | `settings:update` | 更新设置 | 修改并保存系统设置 |

说明：`users:reset-password` 为目录保留项；现有 PATCH 重置密码（`new_password`）由 `users:update` 守卫，`DELETE /users/:id` 也由 `users:update` 守卫（前端删除按钮同样由 `users:update` 控制），`menus:delete` 无对应删除路由（架构 §3.3 仅列出 menus:create/update）；`GET /api/v1/admin/permissions` 由 `roles:read` 守卫。

### 2.3 角色 DTO 与接口

角色对象（`models.RoleDTO`）：

```json
{
  "id": 3,
  "code": "role_ab12cd",
  "name": "用户查看员",
  "description": "只看用户",
  "isBuiltin": false,
  "status": "active",
  "userCount": 1,
  "menuKeys": ["users"],
  "permissionCodes": ["users:read"]
}
```

- `GET /api/v1/admin/roles` → `{status:true, roles:[RoleDTO...]}`；`userCount` 实时统计 `product_users.role = code`。
  - 所有角色（含内置 `admin` / `user`）统一读取 `admin_role_menus` 与 `admin_role_permissions` 中的实际授予行，不再硬编码内置角色的全权限/空权限；内置 `admin` 的默认授权仅由首次初始化写入，之后可按管理员编辑结果返回。
- `POST /api/v1/admin/roles` → `{status:true, role:RoleDTO}`（HTTP 200）。
  - 请求体：`{name, description?, code?, menuKeys?, permissionCodes?}`（同时接受 `menu_keys` / `permission_codes` 别名）。
  - `name` 必填且唯一；`code` 可选，服务端生成 `role_<hex>`，显式 `code` 唯一且不能为 `admin` / `user`；重名/重 code → 400；未知 menu key 或 permission code → 400；`status` 仅 `active|disabled`。
- `PATCH /api/v1/admin/roles/:id` → `{status:true, role:RoleDTO}`。
  - 可改 `name / description / status / menuKeys / permissionCodes`；字段缺省不变，显式 `[]` 清空授权；`code` 不可修改。
  - 内置 `admin` / `user` 同样可编辑名称、描述、状态、菜单与权限（`isBuiltin` 保持 `true`，删除仍受保护）。
  - 内置 `admin` 保护：`status=disabled` → 400（`ErrBuiltinAdminCannotDisable`）；最终 `permissionCodes` 必须包含 `roles:read` 与 `roles:update`（请求缺省该字段时按现有授权校验），缺失 → 400（`ErrBuiltinAdminRequiresCorePermission`）；其余权限与菜单可自由增减。
  - 内置 `user` 无额外安全保护，可自由编辑；禁用后其用户解析为空授权。
  - 未知 id → 404；重名/重 code / 非法 key / 非法状态 → 400。
- `DELETE /api/v1/admin/roles/:id` → `{status:true}`；内置角色 → 400（`ErrBuiltinRoleImmutable`，错误信息 `built-in roles cannot be deleted`）；仍被用户引用 → 400；未知 id → 404。
- `GET /api/v1/admin/permissions` → `{status:true, groups:[{group, items:[{code, name, description}]}]}`。
- 权限即时生效：`RequirePermission` 每次请求按 `productUser.role` 实时查库（`ResolveAccess` / `RoleHasPermission`），不做长缓存；角色停用或授权变更后旧 token 也立即生效，`/auth/me` 下次拉取即新权限。
- 无权限 → `403 {"status":false,"msg":"forbidden","error":"FORBIDDEN"}`。
- 所有角色（包括内置 `admin` 与 `user`）一律按 `ResolveAccess` 的数据库授权结果鉴权，中间件不再对 `role=="admin"` 做整体放行短路；`admin` 仅因初始授权而拥有全部权限，被移除某项权限后对应接口立即 403。

### 2.4 `GET /api/v1/auth/me`

在既有响应上新增 `menus` 与 `permissions`，保留 `status` 与 `user`：

```json
{
  "status": true,
  "user": { "id": 1, "username": "rootadmin", "email": "root@example.com", "role": "admin", "chineseName": "", "status": "active", "created_at": "..." },
  "menus": [ { "id": "menu-users", "key": "users", "name": "用户管理", "path": "/admin/users", "type": "菜单", "sort": 1, "status": "正常", "parent_id": null } ],
  "permissions": ["users:read", "users:create", "...18 项"]
}
```

- 所有角色（含内置 `admin` / `user`）统一按 `ResolveAccess` 读取 `admin_roles.status` 与授权表：角色启用时返回已授予且菜单未停用的项（`admin_menus.status = 'normal'`）；角色缺失或 `status=disabled` 时返回 `menus: []`、`permissions: []`。
- 内置 `admin` 仅在初始化后默认拥有全部未停用菜单与 18 项权限；被管理员编辑后按编辑后的实际授权返回（需保留 `roles:read` 与 `roles:update`）。
- 内置 `user` 初始化默认 `menus: []`、`permissions: []`；授予菜单/权限后立即返回对应项，收回/停用后立即为空。

### 2.5 路由权限矩阵（`pkg/controllers/product_routes.go`、`pkg/app/router.go`）

| 路由 | 权限 code |
|---|---|
| `GET /api/v1/admin/users` | `users:read` |
| `POST /api/v1/admin/users` | `users:create` |
| `PATCH /api/v1/admin/users/:id`、`DELETE /api/v1/admin/users/:id` | `users:update` |
| `GET /api/v1/admin/menus` | `menus:read` |
| `POST /api/v1/admin/menus` | `menus:create` |
| `PATCH /api/v1/admin/menus/:id` | `menus:update` |
| `GET /api/v1/admin/meetings/scheduled` | `scheduled:read` |
| `DELETE /api/v1/admin/meetings/scheduled/:id` | `scheduled:cancel` |
| `GET /api/v1/admin/meetings/history` | `history:read` |
| `GET /api/v1/admin/meetings/:roomId/recording-download` | `history:recording-download` |
| `GET /api/v1/admin/roles`、`GET /api/v1/admin/permissions` | `roles:read` |
| `POST /api/v1/admin/roles` | `roles:create` |
| `PATCH /api/v1/admin/roles/:id` | `roles:update` |
| `DELETE /api/v1/admin/roles/:id` | `roles:delete` |
| `GET /api/v1/admin/system-settings` | `settings:read` |
| `PUT /api/v1/admin/system-settings/theme`、`PUT .../smtp`、`POST .../smtp/test`、`PUT .../meeting-notes`、`DELETE .../migration/room-notes` | `settings:update` |

`RegisterProductRoutes(app, authCtrl, meetCtrl, adminCtrl, menuCtrl, scheduleCtrl, adminMeetCtrl, extra ...any)` 的第 8 个参数传 `*ProductAdminRoleController`（nil 安全：未注入时不注册角色路由，兼容既有调用方）。系统设置路由由 `systemsettingshttp.RegisterRoutes(admin, ctrl, readMW, updateMW)` 注册，中间件按“先守卫、后 handler”的顺序挂载。

## 3. 用户与角色校验（架构 §3.1）

- `POST/PATCH /api/v1/admin/users` 的 `role` 必须是 `admin_roles` 中已存在且 `status=active` 的 code；`superuser` 等未知 code → 400（`models.ErrInvalidUserInput`）。
- 内置 `admin` / `user` 在 `admin_roles` 缺失时仍兼容旧库与单测的创建校验；但实际权限解析（`ResolveAccess`）要求角色存在且启用，缺失或停用一律视为无权限。
- `POST /admin/users` 允许 `role:"admin"`（内置 admin 启用时）与任意启用的自定义角色；已停用角色 → 400。`PATCH` 同样可提升/降级，受 `ErrCannotDemoteSelf`（不能降级自己）/ `ErrLastActiveAdmin`（不能停用最后一个活跃 admin）保护；不设超级管理员（无 `superuser` 角色，`role:"superuser"` → 400）。

## 4. 会议纪要关闭选项（架构 §5）

### 4.1 设置接口

- `PUT /api/v1/admin/system-settings/meeting-notes` 接受 `provider: "bailian" | "management-platform" | "off"`；`provider` 非法值（如 `azure`）→ 400。
- `provider = "off"` 时强制 `enabled = false`（即使请求同时带 `enabled: true`）；`off` 保存时保留 `configs.bailian` / `configs.management-platform` 与 `prompt` 不丢失。
- `enabled: false`（provider 保持原值）同样视为关闭；重新 `provider:"bailian", enabled:true` 可恢复原配置。
- 响应 `meetingNotes` 与 `GET /api/v1/admin/system-settings` 一致：响应体来自同一 `GetSettings` 读取，确认 `provider` / `enabled` / `configs` 一致。
- `PUT .../meeting-notes`、`GET .../system-settings` 的权限分别为 `settings:update` / `settings:read`。

### 4.2 会议纪要接口关闭错误

`pkg/models/insights_minutes.go`（`ControlMinutes`、`ReadMinutes`）与 `pkg/models/insights_meeting_summary.go`（`GenerateMeetingSummary`）在任何 I/O 前检查 `IsMeetingNotesDisabled(ctx, db)`（读 `pnm_system_settings` id=1 的 `meeting_notes_config`；`enabled=false` 或 `provider=off` 即关闭）：

- `POST /api/insights/minutes/session`
- `GET /api/insights/minutes/status`
- `GET /api/insights/minutes/summary-cards`
- `POST /api/insights/minutes/meeting-summary`

返回 HTTP 403：

```json
{"status":false,"code":"MEETING_NOTES_DISABLED","msg":"会议纪要已关闭，请联系管理员"}
```

`GenerateMeetingSummary` 的关闭检查位于依赖检查（NATS/Redis/appConfig）之前，关闭时始终返回 `MEETING_NOTES_DISABLED` 而不是 503。`enabled=true` 且 `provider != off` 时行为不变。

### 4.3 `meetingNotesEnabled` 暴露位置（架构 §5 要求的 4 个位置）

1. `POST /api/v1/meetings/quick` 响应：`{..., "meetingNotesEnabled": false}`
2. `POST /api/v1/meetings/join` 响应：`{..., "meetingNotesEnabled": false}`
3. `GET /api/v1/meetings/:roomId/invite-info` 响应：`{..., "meetingNotesEnabled": false}`
4. 房间元数据（`RoomMetadata`）：`pkg/models/room_create.go` 的 `setRoomDefaults` 总是写入 `RoomMetadata.extraData["meetingNotesEnabled"] = "true" | "false"`，房间首屏（`verifyToken` / `RES_INITIAL_DATA` 读取的房间元数据）即可拿到。

取值规则：`enabled=true 且 provider != "off"` → `true`；`enabled=false` 或 `provider="off"` → `false`；设置行/表不存在（无 DB 的历史单测）→ `false`；`provider="off"` 时 `injectMeetingNotesConfig` 跳过，`BuildRuntimeConfig` 强制 `Enabled=false` 且不解密 provider 凭据。

### 4.4 前端对齐说明

前端 `src/helpers/meetingNotes.ts` 的候选路径包含顶层 `meetingNotesEnabled`（本次 3 个 JSON 响应）与房间元数据中的 `roomFeatures.insightsFeatures.meetingNotesEnabled` 等；本后端在房间元数据使用 `extraData.meetingNotesEnabled`（按架构文档 §5「放到房间配置/features 或现有会议纪要入口能拿到的接口中；实现时选改动最小且会议室首屏即可拿到的位置」）。若前端需要从房间元数据读取，需在候选路径中支持 `extraData.meetingNotesEnabled`（标准 `RoomMetadata.extra_data` protobuf 字段），或读取上述 3 个 JSON 响应中的顶层字段。**实际位置清单见 §0.2 与 §4.3。**

## 5. 与架构文档 / 前端契约的偏差与说明

| # | 架构 / 前端期望 | 实际实现 | 原因 |
|---|---|---|---|
| D1 | 架构 §3.1 要求 `POST /admin/users` 的 `role` 可为任意已存在且启用的角色 code（含自定义） | **已对齐（合并前修正）**：`POST /admin/users` 允许任意已存在且启用的角色（含内置 `admin` 与自定义角色）；仅不存在/停用 code → 400（含 `superuser`）；保留 PATCH 的 `ErrCannotDemoteSelf` / `ErrLastActiveAdmin` 与「不设超级管理员」 | 架构师合并前核对：UI 新增用户弹窗角色下拉读取启用角色（含 admin）；`TestProductAdminUserRBACAndCreate` 已改为断言创建 `role:"admin"` 成功（200、role=admin、可用生成密码登录并拥有 18 项权限），并新增 `superuser` → 400、自定义角色创建成功、停用角色 → 400 断言 |
| D2 | 架构 §3.4 错误体「沿用现有 `{"error","message"}`」 | 用户/角色相关管理接口沿用 `{"status":false,"msg":"..."}`；授权拒绝额外带 `"error":"FORBIDDEN"`（`{"status":false,"msg":"forbidden","error":"FORBIDDEN"}`） | 与现有 product 管理接口（`/admin/users` 等）及前端 `api.ts` 的 `msg/error/code` 读取方式保持一致 |
| D3 | 架构 §3.4 `GET /api/v1/admin/permissions` 返回 `[{group, items:[...]}]` 数组 | 返回 `{status:true, groups:[{group, items:[...]}]}` | 与 `GET /admin/roles` 的 `{status:true, roles:[...]}` 风格统一；前端 `getAdminPermissions` 明确兼容 `res.groups` |
| D4 | 前端 §4 提到 `GET /api/v1/admin/auth/me` | 实际路径为 `GET /api/v1/auth/me`（架构 §3.4 与前端 `AdminManagerPage.tsx` 实际调用均为 `/api/v1/auth/me`） | 以后端路由与架构文档为准 |
| D5 | 架构 §3.4 只写了列表 `keyword` 匹配中文名 | 另支持 `chinese_name`（别名 `chineseName`）专用筛选参数，同时保留 `keyword` 匹配 username/email/chinese_name | 对齐前端 `AdminUsersPage.tsx` 的 `params.set('chinese_name', ...)` |
| D6 | 架构 §3.3 `users:reset-password`、`menus:delete` | 重置密码（`new_password`）与删除用户走 `users:update`；无 `DELETE /admin/menus/:id` 路由（menus:delete 仅入目录） | 现有路由表无独立重置密码/删除菜单路由；未新增多余接口 |
| D7 | 架构 §5「`meetingNotesEnabled` 放到房间配置/features 或会议纪要入口接口」 | 暴露于 quick/join/invite-info JSON 顶层 + 房间元数据 `extraData.meetingNotesEnabled`（字符串 `"true"`/`"false"`，符合 protobuf `map<string,string>`） | 见 §4.3/§4.4；前端若只认 `roomFeatures.insightsFeatures.meetingNotesEnabled` 需补候选路径 `extraData.meetingNotesEnabled`（或改读 JSON 顶层字段） |
| D8 | 架构 §3.1「修改角色权限即时生效」 | 每次请求查库（无缓存），已满足；`/auth/me` 下次拉取即新权限 | 无偏差 |
| D9 | 架构 §8 要求容器内 `go test ./... -count=1`、`go build ./...` | 本环境 Docker 不可用，改用 WSL Ubuntu-24.04 + Go 1.27 工具链执行（结果见 §6） | 共享 deploy/dev 不允许操作；WSL 与 Linux 容器同构 |
| D10 | 架构 §3.4 `POST /admin/roles` 允许 201/200 | 返回 HTTP 200 | 与现有管理接口 JSON 200 风格一致；前端按 `res.role` 读取，不依赖状态码 |
| D11 | 用户反馈 TC-FB-002 以前：内置角色只读、`admin` 硬编码全权限且中间件直接放行 | **已按 2027-01-02 规格修正**：内置 `admin` / `user` 可编辑名称/描述/状态/菜单/权限（`code` 不可改，删除仍 400）；`admin` 不可停用且必须保留 `roles:read` + `roles:update`；`ResolveAccess` / `roleDTOs` / `RequirePermission` 全部改为读库授权，无 `role=="admin"` 权限短路；启动 seed 仅首次初始化默认授权（`grants_initialized` 一次性回填），不覆盖人工编辑 | 权威规格 `docs/architecture/user-feedback-20270102-fixes.md` §2；前端需同步解除内置角色编辑/授权按钮禁用，保留删除禁用与 `code` 只读 |

## 6. 测试与验证

- 模型测试：`pkg/models/product_admin_role_test.go`（角色 CRUD、内置角色可编辑与 admin 停用/核心权限保护、内置 user 授权即时生效、内置角色删除 400、重名重 code/非法 key/授权解析/实时生效、re-seed 不覆盖已编辑内置 admin 授权、中文名校验与搜索）、`pkg/models/product_admin_user_list_test.go`（含 `chinese_name` 筛选）、`pkg/models/meeting_notes_status_test.go`（`enabled`/`provider=off`/`provider=off+enabled=false`/缺表未知状态/`setRoomDefaults` 的 `extraData.meetingNotesEnabled`）。
- 控制器测试：`pkg/controllers/product_admin_role_test.go`（角色与权限目录、角色 CRUD、分配与即时生效、内置 admin 可编辑且停用/移除 `roles:read`/`roles:update`/重名/删除均 400、内置 user 编辑与授权/收回/停用即时生效、无 admin 权限短路、中文名创建/更新/登录/`/auth/me`/`keyword` 与 `chinese_name` 筛选、系统设置权限、`provider=off` 后会议纪要接口 403 `MEETING_NOTES_DISABLED`、quick/join/invite-info `meetingNotesEnabled` 开关、自定义角色权限矩阵）。
- 既有测试：`pkg/controllers/product_admin_user_test.go`（`TestProductAdminUserRBACAndCreate`：创建 `role:"admin"` → 200，`superuser` → 400，自定义角色创建成功，停用角色 → 400）、`pkg/controllers/product_admin_menu_test.go`、`pkg/services/systemsettings/model_test.go`（中文 SMTP 测试邮件、fromName 解析/校验/保存即时生效）、`pkg/services/mailer/mailer_test.go`（中文模板契约、发件人名称解析与规范化）、`pkg/models/product_email_code_test.go`（保存/启动 SMTP 发件人名称解析矩阵）。
- 其它：`pkg/systemsettings/merge/merge_test.go`（`ValidateProvider("off")`、`off` 强制禁用并保留配置）、`pkg/systemsettings/runtime/runtime_test.go`（`provider=off` 强制 `Enabled=false`）、`pkg/services/db/db_service_test.go`（旧卷缺 RBAC 表时按需建表并 seed 内置角色）、`pkg/config/product_auth_test.go`（默认 `fromName=云会议`）。

验证命令（WSL Ubuntu-24.04，`GOTOOLCHAIN=auto`）：

```bash
cd upstream/plugnmeet-server
go build ./...
go test ./... -count=1
```

结果：`go build ./...` 通过；`go test ./... -count=1` 全部包 `ok`（无 FAIL）。

## 7. 邮件模板（架构 §7）

- 主题常量：`mailer.VerificationCodeSubject = "云会议验证码"`。
- 正文：`mailer.VerificationCodeBody(code)`，两处发送（`pkg/services/mailer/mailer.go` 与 `pkg/models/product_email_code.go`）共用同一常量，内容：

```
您好：

您正在使用云会议（szmeet.whclaw.top）进行邮箱验证，本次验证码为：123456

验证码 10 分钟内有效。请勿将验证码泄露给他人。

如非本人操作，请忽略本邮件。
```

- 验证码仍为 6 位、有效期 10 分钟不变。
- SMTP 测试邮件（`pkg/services/systemsettings/model.go` 的 `sendSMTPEmail`）：主题 `[云会议] SMTP 配置测试`，正文提及 `云会议（szmeet.whclaw.top）`。
- 发件人显示名称（TC-FB-001）：默认 `云会议`；运行时统一解析保存在 `smtp_config.fromName` 的值——trim 后为空或为历史遗留值（`plugNmeet`、`会聚会议`，忽略大小写与首尾空白）时回退到启动配置 `product_auth.email.from_name`（默认 `云会议`，同样为空/遗留时回退默认 `云会议`），其他显式自定义值原样生效。验证码邮件、启动 SMTP mailer、测试邮件与 `SendSMTPMessage` / `BuildSMTPMessage` 共用同一解析规则，解析结果幂等。
