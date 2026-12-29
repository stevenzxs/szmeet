# 首页会议列表标签页 URL 同步 UI 设计说明

**Date:** 2026-12-29
**Task ID:** drill-20261229-home-tab-url-sync
**设计基线:** `docs/ui/meeting-suite-20261219.fig` 画板 02（首页 light/dark）与 `docs/frontend/pages/home.md`
**图稿说明:** 本次为纯交互/状态同步修复，无任何视觉样式变化，因此不新增 `.fig` 画板；沿用既有首页画板的全部视觉规范。

## 适用组件规范

- 标签控件：现有 `HomePage.tsx` 中的 `role="tablist" aria-label="我的会议列表"` 与两个 `button role="tab"`。
- 选中态：`aria-selected` 与蓝色胶囊样式不变（`bg-suite-primary-soft ... dark:bg-suite-primary-soft-dark`）。
- 颜色/字体/间距：完全沿用 `meeting-suite-20261219.fig` 与现有 `suite-*` token，不新增颜色或样式类。
- 文案：`预定会议`、`会议历史`、`暂无预定会议`、`暂无会议历史` 保持不变，不新增 i18n 文案。

## 状态与 URL 契约

| 状态 | 地址栏 hash | 选中标签 | 列表内容 |
| --- | --- | --- | --- |
| 默认/预定会议 | `#/home`（或 `#/home?tab=scheduled`） | 预定会议 | 预定会议列表或空态「暂无预定会议」 |
| 会议历史 | `#/home?tab=history` | 会议历史 | 会议历史列表或空态「暂无会议历史」 |
| 未知/非严格值 | 不改写，回退 `scheduled` | 预定会议 | 预定会议 |
| 点击标签 | 写入规范 hash（见交互说明） | 立即切换 | 对应列表（数据不重新请求） |

## 主题与响应式

- 浅色/深色：无视觉变化，`dark:` 类与主题同步逻辑不变。
- 桌面 `>=1440px`：右侧列表区标签位置、间距、换行规则不变。
- 窄屏 `390px`：标签点击区域、布局与横向溢出表现不变；地址栏 hash 变化不触发页面滚动。

## 无障碍

- 保留 `role="tablist"`、`role="tab"`、`aria-selected`、可见文案与键盘 Enter/Space 触发能力（原生 `button`）。
- URL 变化不改变焦点位置；不新增仅图标控件或脱离文档流的元素。
