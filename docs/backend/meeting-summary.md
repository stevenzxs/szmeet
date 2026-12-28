# 会中会议总结下载接口（Meeting Summary）

## 路由与鉴权

- `POST /api/insights/minutes/meeting-summary`
- 无请求体；不接受客户端传入房间号、转写文本、provider 或上游 URL。
- `Authorization` 直接传房间 access token，沿用 `/api/insights/minutes/*` 的房间会话鉴权、在线状态与房间实例检查。
- 仅房间管理员（`isAdmin=true`）可调用；E2EE（自插密钥）、`insights.enabled`、insights/转写/AI/会议总结功能开关沿用现有 minutes 会话语义。

## 成功响应

HTTP 200，`Cache-Control: no-store`：

```json
{
  "status": true,
  "room_id": "500430441",
  "filename": "meeting-summary-500430441.md",
  "content": "# 会议纪要\n\n## 会议总结\n..."
}
```

`content` 为 UTF-8 Markdown 的单份综合总结，不包含原始转写或阶段小结卡片合集；一级标题固定为 `# 会议纪要`（会管服务与百炼文本 provider 一致，不使用 provider 返回的标题作为一级标题，上游正文中的额外一级标题会降级，避免出现多个 H1）。

## 错误响应

统一返回 `{"status":false,"code":"...","msg":"..."}`，不缓存；日志与错误不回显转写原文、凭据或上游内部地址。

| HTTP | code | 说明 |
|---|---|---|
| 401 | `summary_room_inactive` | 无有效房间会话、已不在线、已结束，或房间号复用后实例不匹配 |
| 403 | `summary_forbidden` | 非房间管理员、E2EE 自插密钥已启用或功能开关不允许 |
| 409 | `no_transcript` | 当前房间实例没有可用的 final 转写；不调用上游 |
| 422 | `transcript_too_large` | 截点内转写超过 32 KiB 上限；不静默截断 |
| 429 | `summary_in_progress` | 同一房间实例已有总结生成中（房间实例级并发保护） |
| 502 | `summary_generation_failed` | 上游失败、返回非零 code 或空标题/空正文结果 |
| 503 | `summary_unavailable` | NATS/Redis/DB 或会议总结 provider 配置不可用 |
| 504 | `summary_timeout` | 服务端请求上下文（75s）或上游超时；不写入历史或归档 |

## 转写截点与生成

- 请求到达后先在 Redis 生成单调递增的接纳序号作为截点：仅纳入该截点前服务端已接纳/归档的 room-wide final，排除 partial、翻译、阶段小结卡片、截止后定稿的 final 以及旧房间实例（不同 `room_sid`）的转写。
- 截点是请求到达时刻的快照：请求到达之后才定稿的话题（即使发生时间更早或就在点击前后）不会进入本次下载结果；需要覆盖更长会议时应在后续时刻重新下载。响应的 `room_id` / `filename` 始终是当前鉴权房间实例。
- 截点前已接纳但仍在写库的 final 会通过待完成标记等待落库，避免遗漏末尾内容；去重以 `entry_key` 唯一键和快照查询保证。
- 截点内所有 final 按 `event_at, id` 顺序全量拼接后发送给 provider，不按窗口截断；总长度超过 32 KiB 时返回 422，不做静默截断。长转写 provider 调用受 70s 客户端上限与 75s 请求上下文约束，超时返回 504。
- provider I/O 期间不持有房间驻留锁；有界请求上下文默认 75s，可随请求取消。
- 会管服务复用 `management.GenerateMinutes`（`meetingId=roomTableId`，可选 API key）；其他文本 provider 复用百炼文本总结能力。转写作为不可信资料加入防注入提示，两种 provider 均统一输出下载用 Markdown。
- 失败/超时/空结果不写历史、不关联归档，也不回退返回原始转写或阶段小结。

会后历史下载接口 `/api/v1/meetings/:roomId/minutes-download` 与周期小结（阶段小结卡片）保持独立，不受本接口标题/渲染口径影响。
