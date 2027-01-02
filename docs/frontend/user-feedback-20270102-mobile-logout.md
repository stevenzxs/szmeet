# 用户反馈 2027-01-02（续）移动端首页登出入口实现说明（TC-FB-005）

对齐基线：`origin/main` `c10fa38`（含架构规格 `docs/architecture/user-feedback-20270102-mobile-logout.md`）。
范围：仅 `upstream/plugnmeet-client/src/portal` 与本文档；未修改 `docs/ui`、`docs/architecture`、`docs/test` 或后端 Go 代码。

权威规格对照：`docs/architecture/user-feedback-20270102-mobile-logout.md` §2「前端契约」与 §3「UI 与文档契约」。UI 规格（`docs/ui/meeting-suite-design.md`、`meeting-suite-interactions.md`、`UI-CHANGES.md`）由 UI bot 补充，本实现不修改 `docs/ui`。

## 1. 移动端 `#/home` 登出入口（规格 §2.1）

**组件与位置**（`src/portal/pages/HomePage.tsx`）

- `#/home` 顶栏右侧操作组（刷新按钮与「预定会议 / 会议历史」页签之后）新增移动端登出按钮：
  - 仅 `<768px` 显示（`md:hidden`），`≥768px` 由既有 `PortalRail` 提供主题切换与登出，`PortalRail` 及其 `max-md:hidden` 用法保持不变；两者显示条件互斥，不会同时出现两个登出按钮（满足 §2.1 与 §2.2 唯一登出入口、互斥要求）。
  - 复用 `sidebarIconLabelClass` 与 Tabler `Logout` 图标（16px），危险色样式，与 `PortalRail` / `AdminLayout` 的登出按钮样式口径一致；可见文本「登出」、`aria-label="退出登录"`、`title="登出"`。
  - 命中区高度 `h-11`（44px），满足移动端触控最小目标（§2.1）。
  - 顶栏沿用既有 `flex-wrap items-center justify-between gap-4`，390×844 下按钮完整位于视口内（实测 62×44，x=264、right=326），不产生横向溢出，页签保持完整可点。
  - 按钮带 `data-mobile-logout="true"` 便于单元测试定位。
- 主题切换按钮为规格 §2.1 可选增强，本次未新增，桌面端与移动端主题切换行为保持现状。

## 2. 登出确认弹窗与交互（规格 §2.2）

- 点击移动端登出按钮打开与 `PortalRail` / `AdminLayout` 文案与结构一致的确认 `Dialog`：
  - 标题「退出登录」；描述「确定要退出当前账户吗？退出后需要重新登录。」；按钮「取消」/「确认退出」。
  - 「取消」、点击遮罩或按 Esc 关闭弹窗，不清除会话、保持 `#/home`。
  - 「确认退出」调用既有 `logoutToLogin(false)`：清除 `pnm_session`（localStorage/sessionStorage）并跳转 `#/login`，登录表单可见；沿用既有 Dialog 受控开关逻辑，无额外副提交路径。
- **共享逻辑说明**：`PortalRail.tsx`、`AdminLayout.tsx` 与 `HomePage.tsx` 均复用 `../PortalApp` 的同一 `logoutToLogin(false)` 登出入口和同一 `Dialog`/`Button` 基础组件；移动端与 `PortalRail` 的弹窗状态各自独立但按钮显示互斥，任一时刻仅存在一个可见登出入口与确认弹窗。未将三处 DOM 抽取为单一组件，原因是既有静态契约测试分别锁定 `PortalRail.tsx` 与 `AdminLayout.tsx` 的登出标记（`aria-label="退出登录"`、`<span>登出</span>`、`确认退出`、`logoutToLogin(false)`），抽取会改动桌面端与管理后台既有结构并增加回归风险；当前实现的文案、样式与行为与两处既有入口等价，满足 §2.2。
- `#/manager` 管理后台移动端登出仍走 `AdminLayout` 现有实现，未改动（§2.3）。

## 3. 测试与验证（规格 §3）

- `src/portal/__tests__/homeMobileLogout.test.ts`（jsdom 渲染测试，5 个用例）：
  - 渲染移动端 `data-mobile-logout` 按钮，断言 `aria-label="退出登录"`/`title="登出"`/文案「登出」、`md:hidden` 与 `h-11`，以及桌面 `PortalRail` 仍为 `max-md:hidden`；
  - 点击按钮弹出「退出登录」确认弹窗；点击「取消」保持会话与 `#/home`；
  - 点击遮罩关闭弹窗且不登出；
  - 按 Esc 关闭弹窗且不登出；
  - 点击「确认退出」清除会话 token 并跳转 `#/login`。
- `src/portal/__tests__/homePageMarkup.test.ts`：补充移动端登出入口的静态契约断言，并确认 `PortalRail` 原有登出标记保持不变。
- 验证结果（2027-01-02）：
  - `pnpm test`：103 个测试文件 / 993 个用例全部通过。
  - `pnpm lint:typecheck`：通过。
  - `pnpm build`：构建成功。
