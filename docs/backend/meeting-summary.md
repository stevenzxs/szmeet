# 会议纪要下载接口（会中 + 历史统一 Markdown）

## 路由与鉴权

- 会中下载：`POST /api/insights/minutes/meeting-summary`
  - 无请求体；不接受客户端传入房间号、转写文本、provider 或上游 URL。
  - `Authorization` 直接传房间 access token，沿用 `/api/insights/minutes/*` 的房间会话鉴权、在线状态与房间实例检查；仅房间管理员（`isAdmin=true`）可调用。
  - E2EE（自插密钥）、`insights.enabled`、insights/转写/AI/会议总结功能开关沿用现有 minutes 会话语义。
- 历史下载：`GET /api/v1/meetings/:roomId/minutes-download`
  - 门户用户 Bearer JWT；仅会议属主或管理员可下载；非属主、不存在或无有效纪要统一按不存在处理（404，避免泄漏其他用户会议存在性）。

## 会中下载契约

- 成功：HTTP 200，`Cache-Control: no-store`：

```json
{
  "status": true,
  "room_id": "500430441",
  "filename": "meeting-summary-500430441.md",
  "content": "# 会议纪要\n主题：...\n时间：...（UTC）\n参会：...\n\n## 讨论要点：\n..."
}
```

`content` 为 UTF-8 Markdown 的单份综合纪要；一级标题固定 `# 会议纪要`，不返回原始转写或阶段小结合集。

- 错误沿用既有语义：`{"status":false,"code":"...","msg":"..."}`，no-store。

| HTTP | code | 说明 |
|---|---|---|
| 401 | `summary_room_inactive` | 无有效房间会话、已不在线、已结束，或房间号复用后实例不匹配 |
| 403 | `summary_forbidden` | 非房间管理员、E2EE 自插密钥已启用或功能开关不允许 |
| 409 | `no_transcript` | 当前房间实例没有可用的 final 转写；不调用上游 |
| 422 | `transcript_too_large` | 截点内转写超过 32 KiB 上限；不静默截断 |
| 429 | `summary_in_progress` | 同一房间实例已有总结生成中（房间实例级并发保护） |
| 502 | `summary_generation_failed` | 上游失败、返回非零 code、结构/内容校验失败或空结果 |
| 503 | `summary_unavailable` | NATS/Redis/DB 或 provider 配置不可用 |
| 504 | `summary_timeout` | 请求上下文（75s）或上游超时；不写入历史或归档 |

## 历史下载契约

- 成功：HTTP 200，no-store，`{status:true, room_id, title, filename:"meeting-minutes-<roomId>.md", content}`；`content` 为统一 Markdown。
- 错误同时包含 `code` 与 `error`（两者同值，兼容 portal `ApiError.code = data.error`）与 `msg`，no-store：

| HTTP | code / error | msg | 说明 |
|---|---|---|---|
| 404 | `minutes_not_found` | `暂无会议纪要` | 无纪要、无可用 final、旧卡片-only 归档不可转换、非属主 |
| 409 | `minutes_generating` | `会议纪要正在生成中，请稍后重试` | 新归档异步生成中或旧归档并发按需转换中；附 `Retry-After: 5` |
| 422 | `transcript_too_large` | `转写内容超出可生成会议纪要的长度` | 归档转写超过 32 KiB；不静默截断 |
| 502 | `summary_generation_failed` | `会议纪要生成失败，请重试` | 转换/生成上游失败或结构校验失败；不落旧/空文件 |
| 503 | `minutes_unavailable` | `会议纪要暂不可用，请稍后重试` | provider/配置/归档不可用，或异步生成已达到重试上限 |
| 504 | `summary_timeout` | `会议纪要生成超时，请稍后重试` | 转换/生成超时 |
| 400/401/500 | 沿用 portal 既有错误形状 | — | 缺 roomId、未认证、内部读取失败 |

历史列表（`GET /api/v1/meetings/history`、`GET /api/v1/admin/meetings/history`）保留原字段并新增：

- `minutes_status`：`none` | `generating` | `ready` | `unavailable`
- `has_minutes === (minutes_status === "ready")`；`ready` 表示可下载（已冻结缓存或可转换旧归档）。下载资格与之一致：`ready` 正常 200（首次旧归档转换可能受并发/超限/临时上游失败影响并返回上表错误）；`generating` 返回 409；`unavailable` 按原因返回 422（`transcript_too_large`）或 503；`none` 返回 404。

## 空态业务码与门户解析契约

- **会中空态**：前端不再依赖时间线本地空判；已鉴权且空闲的房间管理员直接 `POST /api/insights/minutes/meeting-summary`，以后端截点结果为准。当前房间实例无可用 final 转写时统一 HTTP 409：`{"status":false,"code":"no_transcript","msg":"no finalized transcript is available"}`（no-store），不调用上游；会中 `minutesAPI` 读取响应 `code` 字段。422/429/502/503/504 等既有错误码保持不变。
- **历史空态**：历史入口的 `minutes_status`/`has_minutes` 可能已过期，点击下载仍允许发起请求；后端对**非属主、会议不存在、无纪要（含旧卡片-only 不可转换归档）**统一返回完全一致的 HTTP 404 响应，不泄漏存在性差异：

```json
{"status": false, "code": "minutes_not_found", "error": "minutes_not_found", "msg": "暂无会议纪要"}
```

  门户 `apiRequest` 现有解析读取 `data.error` 映射为 `ApiError.code`，因此历史所有错误响应同时保留 `code` 与 `error` 且两者永远同值（`code` 供直接读取业务码的客户端）；前端收到 404 后提示「暂无会议纪要」并刷新列表/可用性。
- **契约 fixture**：后端契约测试 fixture 位于 `upstream/plugnmeet-server/pkg/controllers/testdata/minutes_error_contract.json`，固定会中 409 `no_transcript` 与历史 404 统一空态响应体（含 `code`/`error` 同值与中文 `msg`）以及历史 409/422/502/503/504 错误体；测试 `TestMeetingSummaryHTTPEndToEnd` 与 `TestHistoryMinutesDownloadContractStatesAndLegacyConversion` 直接读取该 fixture 校验实际响应。
- 历史其他错误响应固定 `{status:false, code, error, msg}`（`code === error`）；400/401/500 沿用 portal 既有错误形状。

## 统一 Markdown 格式

会中与历史使用同一后端渲染器：

```md
# 会议纪要
主题：<可核实主题或 未记录>
时间：<YYYY-MM-DD HH:mm–HH:mm（UTC）；跨日结束端补日期；会中无真实结束时间写 开始–未记录（UTC）>
参会：<姓名（角色）、姓名；角色仅可信记录，缺角色只写姓名；无则 未记录>

## 讨论要点：
- <仅已讨论但未形成决议/待办的关键议题；无则 未记录>

## ✅ 决议：
- <仅明确决议；无则 未记录>

## 📌 待办：
【】<事项>｜<负责人或 未记录>｜<YYYY-MM-DD 或 未记录>

## ⚠️ 待跟进疑问：
- <仅明确疑问/待跟进；无则 未记录>

## 📅 下次会议：
时间：<仅已确认时间；否则 未记录>
议题：<仅已确认议题；否则 未记录>
```

规则：

- 模板中的占位符仅为格式说明，任何示例文字、姓名、日期或下次会议安排都不会作为默认数据写入结果。
- 禁止编造角色、负责人、期限、决议或下次安排；负责人仅取 provider 明确字段，期限只接受严格 `YYYY-MM-DD`（“周五/下周”等相对日期写 `未记录`，不推算）；下次会议时间/议题只取已确认信息，不从讨论推定。
- 参会角色只取可信记录（如在线管理员记录/已匹配主持人记录），否则仅输出已知姓名；主题/时间/参会来自房间或会议历史真实记录，不使用 provider title 作为主题。
- 会中无真实结束时间，不把计划结束时间或生成时刻当作实际结束时间。
- 讨论要点、决议、待跟进疑问严格分栏；重复项按 决议 > 待办 > 疑问 > 讨论 的优先级去除，避免同一事实出现在多个栏目。
- **会管服务（management-platform）字段缺口**：上游只提供 `minutes.title/summary/decisions/risks` 与 `todos[]`，没有独立 `discussion_points`、`follow_up_questions`、`next_meeting` 字段。后端将 `summary` 归一化到讨论要点（精确去重决议/待办），将 `decisions` 映射决议，将 `todos` 映射待办（owner/due 缺失或 due 非 `YYYY-MM-DD` 时写 `未记录`）；`risks` **不映射为待跟进疑问**（该栏写 `未记录`），`下次会议` 写 `未记录`；provider `title` 不作为主题或 H1。
- **百炼（bailian）结构校验**：要求严格 JSON 对象（`discussion_points`、`decisions`、`todos[{content,owner,due}]`、`follow_up_questions`、`next_meeting{time,agenda}`），拒绝非 JSON/未知字段/错误类型/空内容/代码块围栏输出；失败返回 502，不落旧/空文件。转写仍作为不可信资料防提示词注入。
- 截点内所有 final 按 `event_at, id` 顺序全量拼接后发送 provider，不按窗口截断；总长度超过 32 KiB 返回 422，不做静默截断。
- 历史/会中 provider 调用受 70s HTTP 客户端上限与 75s 请求上下文约束；超时返回 504。前端建议请求超时 90s。

## 快照、归档与异步生成

- 会中：保持点击时刻 Redis 接纳序号截点；只纳入截点前已接纳的 room-wide final，等待 pending 尾部落库，排除阶段小结卡片、旧房间实例、翻译/partial 及截点后 final。失败/超时/空结果不写历史。
- 归档字段（独立缓存，不覆盖历史原文）：`pnm_meeting_minutes` 保留原有 `content`（旧归档原文，永不改写）并新增 `minutes_content`（统一 Markdown 缓存）、`minutes_status`、`minutes_error`、`minutes_format`、`minutes_generated_at`、`minutes_status_at`。
- 新历史归档：`finishMinutesRoom`/janitor 冻结 entries 后（有 final 时）标记 `generating` 并把任务发布到独立 JetStream work-queue（`pnm-meeting-minutes-jobs` / `pnm-meeting-minutes-jobs-generate`，durable consumer，`AckWait=5m`，`MaxDeliver=3`，ACK/NAK 重试，Redis per-sid 锁保证幂等）；成功后写入独立缓存并标记 `ready`，此后冻结不再改写；达到重试上限标记 `unavailable`（原因写入 `minutes_error`，`transcript_too_large` 明确 422 映射）。janitor 周期重投递过期的 `generating` 任务，房间结束流程不被 provider 阻塞。
- 旧归档：不自动批量改写。第一次下载按需转换：使用可核实的归档 final entries；当 entries 缺失时可靠解析旧归档 `## 完整转写（UTC）` 区块 fallback；仅阶段小结卡片或空内容无法形成有效纪要，按无纪要（404）处理，不返回旧格式/空文件。转换受 Redis per-sid 锁保护（并发 409），成功写入独立缓存且不改 `content`；临时上游失败不缓存、可重试；超过 32 KiB 明确失败并标记不可用。

## 兼容性

- 会中下载路径、鉴权、成功字段名/文件名及既有错误码保持兼容；`content` 改为统一模板。
- 历史下载路径、属主/管理员授权、成功字段名与文件名保持兼容；`AdminHistoryPage` 独立预览、共享组件及录制下载接口不受本接口影响。
- 阶段小结卡片（周期小结）的生成与展示保持独立，不使用本接口模板；下载结果不包含原始转写或阶段小结合集。
