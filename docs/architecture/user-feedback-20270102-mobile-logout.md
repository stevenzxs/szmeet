# 用户反馈 2027-01-02（续）移动端首页登出入口修复规格（TC-FB-005）

> 权威来源：本文件。触发：owner 反馈「Android 手机端登录后 `/home` 页面看不到登出按钮，无法登出」，test-bot 分诊报告 `docs/test/reports/test-report-20270102-2150-mobile-logout-triage.md` 已复现（TC-FB-005 FAIL）。
> 范围：前端移动端响应式修复 + UI 规格补充；无后端/接口变更。test-bot 负责 `docs/test/` 新增资产（`verify-user-feedback-20270102-mobile-logout.mjs`、`regression-test-cases.md`、`config.yaml`）的复验与提交；架构师负责集成、本地共享 `deploy/dev` 部署与汇报。

## 1. 现状与根因

- `HomePage.tsx` 使用 `<PortalRail className="h-dvh max-md:hidden" />`，`<768px`（Tailwind `max-md`）时整条 PortalRail 被隐藏；而「登出」按钮（`PortalRail.tsx`，aria-label「退出登录」、title「登出」、文字「登出」）是 `#/home` 唯一登出入口。
- 移动端 `#/home` 顶栏只有日期、刷新按钮与「预定会议 / 会议历史」页签，无登出入口；对照 `AdminLayout.tsx` 在 `md:hidden` 分支保留了 `ThemeToggle + 退出登录按钮`，`#/home` 缺失同类入口。
- 既有 UI 规格只定义桌面端 ≥768px 三栏布局与登出，未定义 `<768px` 移动端 `#/home` 登出入口，属规格 + 实现缺口。

## 2. 前端契约

1. **移动端 `#/home` 登出入口（`<768px`）**
   - 在 `#/home` 顶部区域（移动端顶栏，位于日期/刷新/页签所在顶栏右侧；仅在 `<768px` 显示，`md:hidden`）新增可见可点的登出按钮：
     - 复用与 PortalRail `/ AdminLayout` 一致的样式口径：图标（Tabler `Logout`，16px 或与现有一致）+ 文字「登出」，危险色；
     - `aria-label="退出登录"`、`title="登出"`、可见文本包含「登出」；命中区高度 ≥ 44px（移动端触控最小目标），在 390×844 视口完整位于视口内可见；
     - 不长期占用桌面端布局；桌面端 ≥768px 仍由 `PortalRail` 提供主题切换与登出，`PortalRail` 保持现状不变。
   - 可选：移动端顶栏同时保留/放置主题切换按钮（如复用 `ThemeToggle`）不作强制；不得因新增按钮造成顶栏 390px 宽度溢出或页签被遮挡/换行错位；长日期/长标题等极端文案下保持可点击区域可见。
2. **登出交互**
   - 点击移动端登出按钮弹出既有「退出登录」确认对话框（与 PortalRail/AdminLayout 同一 Dialog 行为与文案）：
     - 标题「退出登录」，描述「确定要退出当前账户吗？退出后需要重新登录。」，按钮「取消」/「确认退出」；
     - 点击「取消」、遮罩或 Esc 关闭弹窗，不退出、保持当前登录态与 `#/home`；
     - 点击「确认退出」调用既有 `logoutToLogin(false)`：清除登录会话 token 与用户态，跳转 `#/login`，登录表单可见；应有确认中防重复提交保护（沿用现有 Dialog 逻辑即可）。
   - 登出为唯一一个逻辑入口：不要在既有 PortalRail 的 Dialog 之外再写一套不同文案/不同行为的登出实现，建议抽取共享登出按钮/确认弹窗或复用相同组件与状态；避免移动端与 PortalRail 同时可见时出现重复按钮（≥768px PortalRail 显示、<768px 移动端按钮显示，二者互斥）。
3. **其他页面不变**
   - `#/manager`（管理后台）移动端登出沿用 `AdminLayout` 现有实现，不改。
   - 已登录/未登录路由、邀请链接回跳（TC-FB-003/004）、RBAC 与 SMTP 设置（TC-FB-001/002）行为保持不变。

## 3. UI 与文档契约

- UI bot 更新 `docs/ui/meeting-suite-design.md`、`docs/ui/meeting-suite-interactions.md`：补充移动端 `<768px` `#/home` 顶栏（或移动端导航）规格与登出入口交互（含与桌面 PortalRail 的互斥关系、确认弹窗复用说明、触控命中区与不溢出约束）；记录到 `docs/ui/UI-CHANGES.md`（新条目），如更新 `.fig` 主稿则注明画板。
- frontend-bot 更新 `docs/frontend/` 实现说明（新增移动端登出入口组件/位置、共享 Dialog 逻辑、样式 `md:hidden` 与测试说明）。
- 前端测试：新增/更新组件测试，覆盖移动端登出按钮渲染、点击打开「退出登录」确认弹窗、「取消」不登出、「确认退出」调用登出（回 `#/login`、清除会话）；`pnpm test`、`pnpm lint:typecheck`、`pnpm build` 通过；不得破坏既有门户/权限/系统设置/邀请回跳测试。

## 4. 验收

1. 本地共享 `deploy/dev` 部署后运行 `node docs/test/verify-user-feedback-20270102-mobile-logout.mjs --case TC-FB-005`（390×844 移动端视口）：PASS——可见且位于视口内的登出候选 ≥1、点击弹出含「退出登录/确认退出」的确认弹窗、确认后 `#/login` 且登录表单可见、会话 token 已清除。
2. 桌面端回归：`node docs/test/verify-user-feedback-20270102.mjs`（TC-FB-001~004）保持全部 PASS；
3. `verify-admin-rbac-portal-20261231.mjs` 全量 RBAC 回归保持 PASS（如受构建影响）；
4. test-bot 输出新时间戳复验报告并提交 `docs/test/` 三个增量文件；不得发送真实邮件。
