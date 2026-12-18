# 管理后台菜单图标设计

## 目标

在 `/#/manager` 管理后台左侧菜单中，为现有三个菜单项添加可识别的图标，桌面侧栏与窄屏顶部菜单保持一致。

## 方案

- 使用 xicons 提供的 React Tabler 图标包 `@ricons/tabler`。
- 用户管理使用 `Users`，会议预定使用 `CalendarEvent`，会议历史使用 `History`。
- 图标作为菜单文字的前置元素；沿用现有选中态颜色，图标尺寸统一为 18px，并设为装饰性图形（由可见菜单文字提供名称）。
- 不改变菜单文案、路由、分区选择逻辑、响应式布局或品牌/主题行为。
- 在 xicons 项目依赖和 pnpm lockfile 中记录依赖；仅按需导入三个图标。

## 验收

- 三个菜单项均同时渲染对应图标与现有文字。
- 当前分区选中态、点击切换、窄屏布局与现有菜单行为不回归。
- 管理后台相关测试、TypeScript 检查、Oxlint 和生产构建通过。

## 参考

- [xicons](https://github.com/07akioni/xicons)（React 图标包：`@ricons/tabler`）
