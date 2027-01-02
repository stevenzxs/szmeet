# docs/ui 索引（设计交付物总览）

> 本目录的**唯一主稿**是 `meeting-suite-design.fig`；设计说明与交互说明各只有一套主文档。每轮改动都在主稿上原地更新或追加画板，并在 `UI-CHANGES.md` 记录明细。旧的日期命名 `.fig` / 重复 `.md` 已移出工作树（git 历史可回溯）。

## 主稿

| 项 | 值 |
| --- | --- |
| 主稿文件 | `docs/ui/meeting-suite-design.fig` |
| 画板总数 | **75** 张 1440×900 画板（light/dark 成对）+ 1 个 `Spec` 节点（`Spec` 为规格说明节点，不计画板） |
| 页面 | 单页 `Page 1`（单页主稿；多页面实测结论见 `skills/design-file-lifecycle`） |
| 文件大小 | 2670438 字节（2027-01-02 `UI-20270102-02` 更新后；原合并稿 2549456 字节） |
| 画板坐标 | 01–28 沿用既有网格（每行一组 light x=0 / dark x=1600，行距 1000）；29–37 新增板排在下方 `y≥27660`（29 在 y=27660 … 37 在 y=35660）；38 在 `y=36660`（light x=0 / dark x=1600），互不重叠 |
| SHA-256 | `5fcf26bc97859e4bc90bd5bc5a0003f720260ce588f635372dda4078908ebe39` |
| 定稿日期 | 2027-01-01 合并定稿；2027-01-02 原地更新（`UI-20270102-01`、`UI-20270102-02`） |
| 本轮页（2027-01-02 移动端首页登出入口） | 4 张：原地更新 23 light/dark（卡①说明 1 处文本）+ 新增 38 light/dark（门户首页移动端登出入口规格） |
| 本轮新增板号 | 38（light/dark，共 2 张；总 73 → 75 张） |
| 节点统计 | 9481 节点（FRAME 4760 / TEXT 3182 / VECTOR 1524 / ELLIPSE 12 / RECTANGLE 2 / SPEC 1） |
| 字体 | Noto Sans SC（主）、Inter、Roboto Mono；`get_font_status` faithful=true |
| 质量 | 本轮 4 张板（23/38 light/dark）`lint(accessibility)` 0 error / 0 warning；`analyze_overlaps` 本轮节点 0 条（全页 100 条均为既有弹窗 overlay，预期）；全页仅 `21` 旧板 16 条历史 11px `min-text-size` 告警（未改动，非本次引入）；导出 23 light/dark、38 light/dark 目视核对无裁切/溢出/遮挡 |

## 配套文档（每套一份）

| 文档 | 路径 | 当前版本 / 说明 |
| --- | --- | --- |
| 设计说明（主） | `docs/ui/meeting-suite-design.md` | 设计总则（现行有效优先级，含门户首页移动端登出入口）、轮次与画板总览、各轮设计规范；末尾含第八轮、会中小结、图标 + 文字对齐、管理后台 RBAC、用户反馈修复（`UI-20270102-01`）、门户首页移动端登出入口规格（`UI-20270102-02`）六节 |
| 交互说明（主） | `docs/ui/meeting-suite-interactions.md` | **v1.20**：§1 全局规则、§2 每页元素表（01–28）、§3 对话框规格表、§4 维护约定、§5 第八轮统一纪要下载（v1.14）、§6 会中小结与完整转写（v1.15）、§7 图标 + 文字对齐（v1.16）、§8 管理后台 RBAC 与门户 / 会议端优化（v1.17）、§9 用户反馈修复（v1.19：内置角色可读可写 / SMTP 发件人名称 / 邀请回跳）、§10 移动端首页登出入口（v1.20，TC-FB-005） |
| 变更台账（SSOT） | `docs/ui/UI-CHANGES.md` | 每条变更的改前→改后明细与验收标准；最新条目 `UI-20270102-02`（已实现，移动端首页登出入口）、`UI-20270102-01`（已实现）、`UI-20270101-01`、`UI-20261231-02`（待实现，内置角色只读部分已被 `UI-20270102-01` 覆盖）、`UI-20261231-01`（待实现）、`UI-20261230-01`（待实现）、`UI-20261228-02`（待实现）… |
| 本索引 | `docs/ui/INDEX.md` | 主稿 SHA、板数、轮次流水、旧文件迁移对照 |
| 专项记录 | `docs/ui/home-tab-url-sync-design.md` / `docs/ui/home-tab-url-sync-interactions.md` | 2026-12-29 drill（`drill-20261229-home-tab-url-sync`）首页会议列表标签页 URL 同步，无视觉改动、无新增画板；非 `UI-CHANGES` 条目，保留作专项记录 |
| 素材 | `docs/ui/zhsz.png` | 顶栏/侧栏品牌 Logo 素材（`UI-20261224-02` 起使用），保留勿删 |

## 轮次流水（与主稿画板对应）

| 日期 | 条目 | 画板变化 | 画板号 |
| --- | --- | --- | --- |
| 2026-12-19 | 初版 | 30 张 | 01–15 light/dark |
| 2026-12-24 | `UI-20261224-02` ~ `-04` | 30 张不变（Logo/品牌/侧栏/弹窗规格） | — |
| 2026-12-24 | `UI-20261224-05` | +6 | 新增 16/17/18 light/dark |
| 2026-12-24 | `UI-20261224-06` | +2 | 新增 19 light/dark |
| 2026-12-25 | `UI-20261225-01` | +2 | 新增 20 light/dark |
| 2026-12-25 | `UI-20261225-02` | +2 | 新增 21 light/dark |
| 2026-12-25 | `UI-20261225-03` | +2 | 新增 22 light/dark |
| 2026-12-25 | `UI-20261225-04` | +3 | 新增 23 light/dark、24 light |
| 2026-12-26 | `UI-20261226-01` | +2 | 新增 25 light/dark |
| 2026-12-26 | `UI-20261226-02` / `-03` / `-04` | 49 不变 | 更新 25、23、24、15 |
| 2026-12-26 / 12-28 | `UI-20261226-05` | +4 | 新增 26/27 light/dark；更新 02/12/25/26/27 |
| 2026-12-28 | `UI-20261228-01` | +2 | 新增 28 light/dark；更新 02、03–06、26 |
| 2026-12-28 | `UI-20261228-02` | 55 不变 | 第八轮统一会议纪要下载（更新 02/23/25/27） |
| 2026-12-30 | `UI-20261230-01` | 55 不变 | 更新 25/27（会中小结状态、完整转写下载） |
| 2026-12-31 | `UI-20261231-01` | 55 不变 | 更新 02、07–12、15、18、23、27（图标 + 文字对齐） |
| 2026-12-31 | `UI-20261231-02` | 55→73 | 更新 08/10/15；新增 29–37（RBAC 与门户/会议端优化） |
| 2027-01-01 | `UI-20270101-01` | 73 张 | 合并为唯一主稿 `meeting-suite-design.fig`，收拢文档，删除旧日期文件 |
| 2027-01-02 | `UI-20270102-01` | 73 张不变 | 更新 10/29/37 light/dark（内置角色可编辑授权、不可删除；admin 不可停用且须保留 `roles:read`/`roles:update`）；15/33 已含发件人名称/云会议（文档补充） |
| 2027-01-02 | `UI-20270102-02` | 73→75 | 更新 23 light/dark 卡①说明（移动端顶栏提供「登出」入口，见 38 板）；新增 38 light/dark（门户首页移动端登出入口规格，TC-FB-005） |

## 画板清单（75 张）

| 编号 | 画板 | 主题 | 最近更新 |
| --- | --- | --- | --- |
| 01 | 登录页 | light / dark | 初版 |
| 02 | 会议首页 | light / dark | `UI-20261228-02`（第八轮）；`UI-20261231-01` |
| 03 | 多人会议室 | light / dark | `UI-20261228-01` |
| 04 | 聊天 | light / dark | `UI-20261228-01` |
| 05 | 参会者 | light / dark | `UI-20261228-01` |
| 06 | 会议纪要 | light / dark | `UI-20261228-01` |
| 07 | 后台管理 | light / dark | `UI-20261231-01` |
| 08 | 用户管理·表格 | light / dark | `UI-20261231-02` |
| 09 | 会议预定 | light / dark | `UI-20261231-01` |
| 10 | 权限管理（角色管理） | light / dark | `UI-20270102-01`（`UI-20261231-02`） |
| 11 | 菜单管理 | light / dark | `UI-20261231-01` |
| 12 | 会议历史 | light / dark | `UI-20261231-01` |
| 13 | 注册对话框·首次管理员 | light / dark | 初版 |
| 14 | 注册对话框·普通用户 | light / dark | 初版 |
| 15 | 系统管理 | light / dark | `UI-20261231-02`（`UI-20270102-01` 仅文档补充发件人名称） |
| 16 | 用户管理·编辑对话框 | light / dark | `UI-20261224-05` |
| 17 | 用户管理·删除确认 | light / dark | `UI-20261224-05` |
| 18 | 用户管理·加载中 | light / dark | `UI-20261224-05`（`UI-20261231-01` 侧栏同步） |
| 19 | Message 轻提示浮层 | light / dark | `UI-20261224-06` |
| 20 | 会议室交互修正规格 | light / dark | `UI-20261225-01` |
| 21 | 会议室交互与导出中文化规格 | light / dark | `UI-20261225-02`（历史 16 条 11px 告警所在板，未改动） |
| 22 | 录制方式弹窗规格 | light / dark | `UI-20261225-03` |
| 23 | 门户首页布局与历史操作 | light / dark | `UI-20270102-02`（`UI-20261228-02` / `UI-20261231-01`） |
| 24 | 后台分页查询规范 | light | `UI-20261226-03` |
| 25 | 会议纪要右侧面板精简规格 | light / dark | `UI-20261230-01` |
| 26 | 会议室·编辑会议主题 | light / dark | `UI-20261228-01` |
| 27 | 会中主题编辑与下载规格 | light / dark | `UI-20261230-01` / `UI-20261231-01` |
| 28 | 会中主题编辑与下载规格（第七轮） | light / dark | `UI-20261228-01` |
| 29 | 权限管理·角色与授权弹窗 | light / dark | `UI-20270102-01`（`UI-20261231-02` 新增） |
| 30 | 用户管理·中文名与新增用户弹窗 | light / dark | `UI-20261231-02`（新增） |
| 31 | 权限落地页与按钮权限 | light / dark | `UI-20261231-02`（新增） |
| 32 | 会议室·纪要关闭与移动端共享屏幕 | light / dark | `UI-20261231-02`（新增） |
| 33 | 邮箱与验证码邮件文案 | light / dark | `UI-20261231-02`（新增；`UI-20270102-01` 仅文档补充发件人来源） |
| 34 | 用户管理·卡片视图中文名 | light / dark | `UI-20261231-02`（新增） |
| 35 | 无权限空状态 | light / dark | `UI-20261231-02`（新增） |
| 36 | 权限管理·操作权限说明（只读目录） | light / dark | `UI-20261231-02`（新增） |
| 37 | 权限管理·新增编辑删除角色弹窗 | light / dark | `UI-20270102-01`（`UI-20261231-02` 新增） |
| 38 | 门户首页移动端登出入口规格 | light / dark | `UI-20270102-02`（新增） |

（`Spec` 节点为画布上的规格说明节点，随主稿保留，不计入 75 张画板。）

## 旧文件迁移对照（2027-01-01，`UI-20270101-01`）

| 旧文件（已移出工作树，git 历史可回溯） | 现归属 |
| --- | --- |
| `meeting-suite-20261219.fig` | 画板已并入 `meeting-suite-design.fig`（01–24 等，逐轮原地更新） |
| `meeting-suite-20261226.fig` | 并入主稿（25 等） |
| `meeting-suite-20261228-round6.fig` | 并入主稿（26/27 等） |
| `meeting-suite-20261228-round7.fig` | 并入主稿（28 等） |
| `meeting-suite-20261228-round8.fig` | 并入主稿（02/23/25/27 第八轮更新） |
| `meeting-suite-20261230-minutes.fig` | 并入主稿（25/27 会中小结更新） |
| `meeting-suite-20261231-icon-label.fig` | 作为底座并入主稿（56 张基线） |
| `meeting-suite-20261231-admin-rbac.fig` | 并入主稿（3 组更新 + 9 组新增 29–37） |
| `meeting-suite-20261219-design.md` | → `meeting-suite-design.md` |
| `meeting-suite-20261219-interactions.md` | → `meeting-suite-interactions.md` |
| `meeting-suite-20261228-round8-design.md` / `-interactions.md` | → `meeting-suite-design.md`「第八轮」节 / `meeting-suite-interactions.md` §5（v1.14） |
| `meeting-suite-20261230-minutes-design.md` / `-interactions.md` | → `meeting-suite-design.md`「会议纪要：小结状态与完整转写」节 / `meeting-suite-interactions.md` §6（v1.15） |
| `meeting-suite-20261231-icon-label-design.md` / `-interactions.md` | → `meeting-suite-design.md`「图标 + 文字对齐」节 / `meeting-suite-interactions.md` §7（v1.16） |
| `meeting-suite-20261231-admin-rbac-design.md` / `-interactions.md` | → `meeting-suite-design.md`「管理后台 RBAC 与门户 / 会议端优化」节 / `meeting-suite-interactions.md` §8（v1.17） |

## 维护约定（摘要）

- 新轮次只改 `meeting-suite-design.fig`（原地 `replace_id` 或追加到下方空白网格）+ `meeting-suite-design.md` + `meeting-suite-interactions.md` + `UI-CHANGES.md` + 本索引（更新 SHA、板数、轮次行）。
- 不再创建日期命名的 `.fig` / 重复 `.md`；如需保留历史版本，从 git 历史取。
- 详细可复用流程见 UI bot 技能 `design-file-lifecycle`（`C:\Users\ZL\.orca\bots\ui\skills\design-file-lifecycle\SKILL.md`）。
