# 会中修改会议主题接口（Room Title）

第七轮需求：会议主持人/房间管理员在会中修改当前运行中会议的主题，并同步在线参会者顶栏、新加入者房间元数据与会议历史列表标题，持久化到当前房间实例。

## 路由与鉴权

- `POST /api/room/updateTitle`
- `Content-Type: application/json`
- `Authorization: <room access token>`（与现有 `/api/*` 房间接口一致：直接传房间 access token，不带 `Bearer` 前缀）
- 沿用现有 `/api` 房间 access token 鉴权中间件：缺失/无效/过期 token、用户不在线、被拉黑、房间未启用或已结束返回 HTTP 401。
- 权限：仅房间管理员/主持人。要求 token `is_admin=true`，且该用户在**当前房间实例**的在线记录仍为 `is_admin=true`；普通成员或已失去管理员身份的会话返回 403。
- 请求体只读取 `title`；客户端传入的 `room_id` 等其他字段一律忽略，目标房间只来自 token 声明，不能跨房间或绕过房间 token。
- 不写任何 access token、真实房间凭据到日志/响应/代码/提交。

## 请求体

```json
{"title": "  产品周会 · 方案评审  "}
```

- `title`：字符串；服务端 `strings.TrimSpace` 后保存与返回。
- 校验：
  - trim 后为空（含仅空白、缺失或空字符串）→ HTTP 400，`code=room_title_empty`，`msg="请输入会议主题"`。
  - trim 后长度超过 200 个 Unicode 字符（rune 计数，与现有后端 `truncateRunes(..., 200)` 及前端 `maxlength=200` 的 200 字符口径一致）→ HTTP 400，`code=room_title_too_long`，`msg="会议主题最多 200 个字符"`。
  - 非法 JSON / 非法字段类型 → HTTP 400，`code=invalid_request`，`msg="invalid request body"`。
- 长度上限为 200 个字符（含内部空格，不含首尾被 trim 的空白）；不做静默截断。
- 校验失败时不会修改房间元数据、数据库或广播任何事件。

## 成功响应

HTTP 200，`Cache-Control: no-store`：

```json
{
  "status": true,
  "msg": "room title updated",
  "room_id": "500430441",
  "title": "产品周会 · 方案评审"
}
```

`room_id` 取自 token 声明的房间；`title` 为 trim 后实际保存的主题。重复提交同一标题为幂等成功：仍返回 200、刷新 `metadata_id` 并广播，持久化结果一致。

## 错误响应

接口自身错误统一返回 `{"status":false,"code":"...","msg":"..."}`，`Cache-Control: no-store`：

| HTTP | code | msg | 场景 |
|---|---|---|---|
| 400 | `invalid_request` | `invalid request body` | JSON 解析失败或 `title` 不是字符串 |
| 400 | `room_title_empty` | `请输入会议主题` | trim 后为空、空白或缺失 |
| 400 | `room_title_too_long` | `会议主题最多 200 个字符` | trim 后超过 200 字符 |
| 401 | `room_title_room_inactive` | `meeting room session is no longer active` | 请求处理时必须的会话 locals 缺失；模型二次校验发现房间不活跃、NATS 实例与 token 会话不匹配、用户不在线或 `pnm_room_info` 当前实例行缺失/不匹配 |
| 403 | `room_title_forbidden` | `only room admin can change room title` | 普通成员，或在线记录中已不是房间管理员 |
| 500 | `room_title_update_failed` | `会议主题更新失败，请重试` | 持久化或 NATS 更新/广播失败（已尽量回滚，不留下只改内存或只改历史的状态） |

鉴权中间件在进入处理器前拒绝的请求（未带/无效/过期 token、已结束房间、用户不在线/被拉黑等）沿用现有 `/api` 房间接口响应格式：HTTP 401，`{"status":false,"msg":"<i18n key>","status_code":<枚举>}`，例如：

- 缺失 Authorization：`notifications.auth-header-missing`（`status_code=9`）
- 无效/过期 token：`notifications.invalid-token` / `notifications.token-expired`（`status_code=5`）
- 房间已结束或未激活：`notifications.room-not-active`（`status_code=10`）
- 用户不在线：`notifications.user-not-active`（`status_code=13`）
- 用户被拉黑：`notifications.you-are-blocked`（`status_code=12`）

## 持久化与标题来源

成功修改时按以下顺序统一更新，确保不出现“只改内存不落库”或“只改历史不同步在线”：

1. **数据库事务**（先落库）
   - 当前运行房间行 `pnm_room_info`：按 `id = roomDbTableId AND sid = roomSid AND roomId = roomId AND is_running = 1` 定位当前实例，更新 `room_title`。
   - 会议历史标题 `pnm_scheduled_meetings`：quick 会议（`kind=quick`）与预定会议（`kind=scheduled`）均写入该表，门户历史列表（`GET /api/v1/meetings/history`、`GET /api/v1/admin/meetings/history`）读取其 `title`。优先按 `room_id AND room_sid = 当前房间 SID` 精确匹配当前实例；若该行是历史上未绑定 SID（`room_sid` 为空）且仍为 `active/scheduled` 的当前实例行，则作为兼容回退更新其 `title`。同一房间号被复用后其他非空 `room_sid` 的历史行或已结束/已取消的空 SID 旧行不会被误改。非产品历史管理的房间（如转播/API 直建/分会场无历史行）可不存在匹配行，视为正常。
2. **NATS 运行中房间状态 & 广播**（后广播）
   - 读取最新 `RoomMetadata`，只替换 `room_title`，保留 `room_features`、`welcome_message`、`extra_data` 等全部其他字段。
   - 通过现有 `UpdateAndBroadcastRoomMetadata` 写入 NATS KV 并生成新的 `metadata_id`，随后向该房间公共系统频道广播 `ROOM_METADATA_UPDATE`。
   - 若 NATS 更新/广播失败，则 best-effort 将 `RoomMetadata` 与数据库标题回滚，并返回 500。

### 在线参会者与新加入者

- 广播事件：`NatsMsgServerToClientEvents_ROOM_METADATA_UPDATE`（现有事件，不新增事件类型）。
- NATS 主题：`<system_public>.<room_id>.system`（沿用现有 `BroadcastSystemEventToRoom` 的公共系统频道）。
- 外层消息：`plugnmeet.NatsMsgServerToClient` 二进制 protobuf，字段 `id`（新 UUID）、`event=ROOM_METADATA_UPDATE`、`msg`。
- `msg` 为更新后的完整 `plugnmeet.RoomMetadata` 的 protojson 字符串（`EmitUnpopulated=true`、`UseProtoNames=true`），其中：
  - `room_title` 为新标题；
  - `metadata_id` 为新的 UUID（与旧值不同，前端 `HandleRoomData.updateRoomMetadata` 正是以 `metadataId` 变化触发更新）；
  - 其余原有房间元数据字段保持不变。
- 在线参会者：前端现有 `ROOM_METADATA_UPDATE` 订阅收到后更新 `session.currentRoom.metadata`，顶栏会议主题与 `document.title` 立即更新（无需新增前端事件类型）。
- 新加入者/重新进入：`verifyToken` 与 NATS `RES_INITIAL_DATA`/`room info` 读取同一 NATS 房间 metadata，自然拿到新标题；`/auth/room/getActiveRoomInfo`、`/auth/room/getActiveRoomsInfo`、历史/详情接口从 `pnm_room_info` / `pnm_scheduled_meetings` 读取到更新后的标题。
- 邀请信息接口 `GET /api/v1/meetings/:roomId/invite-info` 优先读取 `pnm_scheduled_meetings.title`，同步返回新标题。

## 实例隔离与房间号复用

- 目标房间只来自 token；不读取客户端 `room_id`。
- 请求处理前后都校验当前 NATS 房间实例：`RoomId`、`RoomSid`、`DbTableId`、状态为 `created/active`，且 token 对应在线用户仍为房间管理员。
- `pnm_room_info` 更新必须命中当前 `id + sid + roomId + is_running=1` 行；不匹配返回 401 `room_title_room_inactive`，不广播、不落库。
- 历史表只更新 `room_id + room_sid` 与当前实例一致的行；不匹配的旧实例历史标题保持不变。
- 其他房间的 NATS 元数据、`pnm_room_info` 行、历史行均不受影响；既有 `IsRoomActive`、`FetchPastRooms` 等读取接口继续返回正确标题与其他状态字段。

## 测试

- 模型测试：`upstream/plugnmeet-server/pkg/models/room_title_test.go`
- 控制器/契约测试：`upstream/plugnmeet-server/pkg/controllers/room_title_test.go`
- 覆盖：房管成功（NATS metadata + 广播 payload + `pnm_room_info` + `pnm_scheduled_meetings` + 历史列表标题）、trim/空标题/超 200、未认证/普通成员/已降权管理员/其他房间/已结束房间/房间号复用旧实例/历史未绑定 SID、重复修改（同标题与不同标题）、不影响其他房间与既有读取接口。
