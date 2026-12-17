# `meet.op` 设计稿 0–12 与代码对齐

## 意图

逐一核对 OpenPencil `meet.op` 中编号 0–12 的全部画板（包括每个浅色/深色版本）与运行时代码；对确认的视觉/布局差异分批修复，使代码贴合设计意图，同时保留产品真实交互、数据和权限行为。

## 范围与约束

- 覆盖用户指定的 0–12 编号范围，编号 01–12 均分别核对 light 与 dark。活动 OpenPencil 文档 page `0` 的完整顶层画板枚举显示 24 个主题画板：01 登录、02 会议首页、03 多人会议室、04 管理后台、05 管理后台·会议预定、06 预定会议对话框、07 管理后台·会议历史、08 会议室·邀请弹窗、09 会议室·聊天与参会者、10 会议室·会议纪要、11 首次管理员注册、12 普通用户注册；编号 00 经完整顶层枚举和名称核对确认不存在，须在证据表明确记录，不得虚构稿件。
- 修复只针对确认不一致的前端布局、样式、组件状态呈现及与画板直接关联的展示文案；逐页登记“一致/差异/不适用及原因”。
- 保留真实产品功能、认证/会话和路由行为、权限和 feature gating、动态数据/空/加载/错误状态、可访问性和窄屏适配。静态画板中的示例姓名、参会人数、纪要、会议链接、按钮状态不替换为硬编码产品数据。
- 浅/深主题均以 `meet.op` 对应 theme 变量为视觉基准（`t-bg`、`t-surface`、`t-elevated`、`t-text`、`t-muted`、`t-border`、`t-primary` 等）；需复用/映射现有主题令牌，避免只修浅色。
- 不改服务端 API/业务契约，不部署、不改服务器或发布镜像，不修改 `.op` 设计稿。
- 保留工作区已有用户变更；实施前先审阅 Git 状态和相关文件 diff，不覆盖无关差异。

## 考虑过的做法

1. **先完成全量差异清单，再分批对齐组件（采用）**：先逐稿读取设计树、主题变量和对应代码，登记证据/差异，再按 Portal 与会议室批次实施，每批自测并回归两主题。
2. **一把梭同时改完所有 25 个主题状态**：跨 Portal、管理对话框和会议室状态容易造成大 diff 和回归难定位，不采用。
3. **只做静态画板快照复制**：会破坏真实用户数据、权限/功能状态和响应式行为，不采用。

## 设计与代码映射

- **01 登录页 →** `src/portal/pages/LoginPage.tsx` + `src/portal/ui.tsx` + `src/portal/theme.ts`。已知本轮修改：欢迎语/品牌/520px 卡片/表单层次/主题提示与画板方向基本一致；需完整核查字段高度、间距、字号、颜色和暗色 token，并评估已改本地版本，不重复或回退用户现有改动。
- **02 会议首页 →** `src/portal/pages/HomePage.tsx`、`src/portal/components/PortalRail.tsx`、`src/portal/ui.tsx`。核对左 rail、快捷会议入口、会议号加入、日程/历史列表与暗色样式；不得丢弃现有 join/schedule/history/error 状态。
- **03 多人会议室 →** `src/components/footer/index.tsx`、`src/components/footer/toolbarButton.tsx`、`src/components/app/*`、`src/components/header/*`、`src/components/active-speakers/*`、相关布局/主题 CSS。核对会议顶栏、舞台、底部控制区和 light/dark 基础表面；用户音视频和权限逻辑保持原样。
- **04 管理后台 →** `src/portal/components/AdminLayout.tsx`、`src/portal/components/PortalRail.tsx`、`src/portal/pages/AdminUsersPage.tsx`。核对侧栏、稳定后台框架、工具栏和用户表格；保留管理权限、分页、筛选与账户操作。
- **05 管理后台·会议预定 →** `AdminLayout.tsx`、`src/portal/pages/AdminScheduledPage.tsx`。核对活动导航状态、主区标题、预定卡片和按钮布局；保留动态会议、复制、进入、删除行为。
- **06 预定会议对话框 →** `src/portal/components/ScheduleMeetingDialog.tsx`。核对 modal 宽度、字段网格、标签、时长与提交区；保留验证、请求、忙碌/错误、窄屏滚动。
- **07 管理后台·会议历史 →** `AdminLayout.tsx`、`src/portal/pages/AdminHistoryPage.tsx`。核对工具栏、历史表格、状态和操作区域；保留筛选、下载权限和无数据/错误状态。
- **08 会议室·邀请弹窗 →** `src/components/invite/index.tsx`。核对会议号/密码状态/链接/二维码/复制布局与两主题；真实邀请数据、复制/关闭及 feature behavior 保持不变。
- **09 会议室·聊天与参会者 →** `src/components/chat/*`、`src/components/participants/*`、`src/components/main-area/sidePanel.tsx`、相关主题 CSS。核对两侧抽屉尺寸和中间舞台关系；动态用户、聊天消息、权限和空态不能硬编码。
- **10 会议室·会议纪要 →** 当前运行时由 `src/components/insights-ai/minutesPanel.tsx`、`src/components/main-area/index.tsx` 和 `src/components/main-area/sidePanel.tsx` 驱动；核对面板头部、概览、时间线、底部助手栏。设计中的 AI 时间线内容属于示意；不得将模拟会议文本作为真实纪要。
- **11 首次管理员注册 →** 在当前 Portal 代码中尚未发现独立首次管理员注册页；`RegisterPage.tsx` 是邮箱验证码普通注册，`CreateUserDialog.tsx` 是管理员创建用户入口。需先核查仓库的引导/初始管理员流程和服务端注册契约；如果当前产品不存在首次管理员自助注册，只记录为未实现/不适用并说明，不得为了匹配静态稿擅自新增认证流程。
- **12 普通用户注册 →** `src/portal/pages/RegisterPage.tsx`。核对账户/邮箱/密码/验证码控件、提交按钮、返回登录与两主题；保留已有验证、验证码倒计时、请求及开发提示行为。
- 全量逐稿差异表作为实施证据追加到计划的 evidence 部分或独立 `docs/superpowers/plans/evidence/` 文档；逐稿记录设计节点/主题、源文件、尺寸/结构/视觉差异、产品行为约束、修复提交/验证结果。
- OpenPencil 当前顶层读取得到编号 01–12 的 24 个主题稿，但用户范围明确为 0–12。开始实施前须查清编号 00 是否存在（完整画板树/搜索和名称核对）；若没有，则在证据表记录“确认无 00 画板”。

## 验收

- 0–12 全部稿件已逐项登记；编号 01–12 的 light/dark 每种状态均有独立对照结论，编号 00 已被确认存在并纳入或确认不存在并记录。
- 每批修复都由相应页面/组件证据证明；未核对的主题/状态不得宣称完成。
- 所有修复组件的 light/dark 表面、文字、边框、主色、错误/选中态都有可读对比；保持键盘焦点、标签、可访问名称和触控目标。
- Portal 页面在桌面和窄屏检查无水平溢出；模态框内容可滚动且不被视口裁切。
- 会议室工具栏/抽屉在窄视口仍可触达；动态面板内容不溢出、不遮住必要控制。
- 核心数据/交互、登录/注册及管理员流程、错误加载和空状态未被静态样例覆盖或改变；通过相关测试、类型检查、构建和针对性的浏览器视觉验证。
- 不修改服务器、线上配置、API 契约或 `.op` 稿件。
