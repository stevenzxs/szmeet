# 首页会议列表标签页 URL 同步交互说明

**Date:** 2026-12-29
**Task ID:** drill-20261229-home-tab-url-sync
**优先于:** 无（仅补充 `docs/frontend/pages/home.md` 中 2026-12-17 记录的首页标签行为，不改变既有视觉与数据交互）

| 用户动作 | 行为 |
| --- | --- |
| 在 `#/home` 点击「会议历史」标签 | 立即切换到会议历史视图；地址栏 hash 更新为 `#/home?tab=history`（保留其他页内状态不变，不触发新网络请求） |
| 在 `#/home?tab=history` 点击「预定会议」标签 | 立即切换到预定会议视图；地址栏 hash 更新为 `#/home` |
| 点击当前已选中的标签 | 保持当前视图；若 hash 含陈旧参数（如 `?tab=history&view=minutes`）则规范化为 `#/home?tab=history` 或 `#/home` |
| 刷新页面 / 打开分享链接 `#/home?tab=history` | 直接显示会议历史视图，标签选中态与 hash 一致 |
| 浏览器后退/前进 | 通过 `hashchange` 同步标签；不重新挂载页面、不额外请求列表接口 |
| 外部把 hash 改为 `#/home?tab=scheduled` 或其他值 | 回到预定会议视图 |
| 直接访问 `#/home?foo=tab=history`、`#/home?tab=historyx` | 不被误判为历史标签，默认显示预定会议 |

处理中/无数据/失败状态：与既有首页一致（空态「暂无预定会议」「暂无会议历史」、列表加载/刷新/错误提示逻辑均不变）。
