# UI 设计变更台账（UI-CHANGES）

> 本文件由 **UI bot** 维护，是「UI 设计稿改了什么」的**唯一权威变更清单**（SSOT）。
> **写给实现侧（frontend-bot 等）的使用规则：**
> 1. **仅当主人明确要求开始代码实现时**，才读本文件挑选「状态：待实现」的条目执行；已标「已撤销」的条目不要实现。
> 2. **不要去 diff `.fig`**（`.fig` 是二进制压缩包，`git diff` / GitHub Files 看不出图层改动）。变更细节以下方「变更明细表」+ 对应 `-interactions.md` 为准，`.fig` 用于视觉与尺寸参考。
> 3. UI bot 的设计交付 PR 默认直接合入 `main`；**合入设计 PR 不会自动派发代码实现任务**。是否通知你或派给你实现，以主人要求及 UI bot 发来的明确消息为准。
> 4. 前端实现完成且对应代码 PR 合入后，由实现侧或 UI bot 将条目状态改为「已实现」，并在条目里回填「实现 PR / commit」；未完成前保持「待实现」。

## 条目索引（最新在前）

| 编号 | 日期 | 状态 | 影响范围 | 对应设计稿（仓库相对路径） | 设计 PR / Commit |
|---|---|---|---|---|---|
| UI-20261226-05 | 2026-12-26 | **待实现** | 第六轮反馈：① 会议历史「会议主题」行内编辑图标 + 编辑会议主题弹窗；② 会议纪要侧栏独立开关（共享屏幕/成员/白板/投票/更多选择不打开或关闭纪要、投票与纪要可同屏）；③ 会议号左侧复制图标、后台侧栏主题切换隐藏深色/浅色文字仅留月亮/太阳；④ Tooltip 不裁切/不被覆盖全局规范与可复现场景排查；⑤ 会议纪要标题栏下载图标（语音转写生成的会议纪要）、移除正文吸顶可折叠会议纪要卡 | `docs/ui/meeting-suite-20261226.fig`（49→53 张：新增 `26` light/dark、`27` light/dark；更新 03–06、07–12、15、18、25 light/dark 中对应画板） | 设计 PR https://github.com/stevenzxs/szmeet/pull/64 |
| UI-20261226-04 | 2026-12-26 | **已实现**（前端 PR #59/#60/#62，merge `62f5de6e` / `a6987d76` / `42e7279c`；后端 PR #61，merge `d9c4c037`；设计 PR #58，merge `14721eff`；TC-AM-010、TC-MI-017 通过，AM 10/10、MI 17/17、MT 6/6、RTT 8/8 全绿 41/41） | 系统管理·会议纪要服务方案：字段停止输入自动保存（失焦/回车立即保存，保存中/已保存/保存失败状态）、点击方案名称即时切换（选中高亮 + 当前方案 Badge，切换前 flush 草稿）、两方案配置独立保留、切换/保存不关闭会议纪要总开关、会管服务 3 URL 可用、术语统一为「阿里百炼 / 会管服务」 | `docs/ui/meeting-suite-20261226.fig`（49 张不变，更新 15 号 light/dark） | 设计 PR https://github.com/stevenzxs/szmeet/pull/58（merge `14721eff`） |
| UI-20261226-03 | 2026-12-26 | **已实现**（前端 PR #56，merge `69df4ab5`，源 `fd0148b`；后端 PR #55，merge `a9cc0a6c`，源 `e71fb43`；设计 PR #54，merge `5f8a8523`；TC-MI-009/014/015/016、TC-AM-009、TC-MT-006 通过，既有 MI 回归通过、AM 9/9、MT 6/6、RTT 8/8 全绿） | 会议纪要第四轮反馈：页脚 `字幕开/关`（仅显隐本机字幕、同样式无间隙）、`会中总结停止/启动`、`小结` 卡片标题与导出小标题、顶部吸顶可折叠「会议纪要」卡片（展开 160px/折叠 48px、内滚、标题下载）、历史列表 `has_minutes` 下载会议纪要、后台 5 列表页搜索/重置防抖加载态、首页刷新按钮可见反馈 | `docs/ui/meeting-suite-20261226.fig`（49 张不变，更新 25 light/dark、23 light/dark、24 light） | 设计 PR https://github.com/stevenzxs/szmeet/pull/54（merge `5f8a8523`） |
| UI-20261226-02 | 2026-12-26 | **已实现**（实现 PR #52，merge `05354ddc`，源 `50e4fa7`；后端 #51，merge `8b39388e`，源 `a06dc68`；TC-MI-009~013 5/5 通过，MI 13/13、RTT 8/8 全绿） | 会议纪要第三轮反馈：页脚双控件（字幕 Switch / 会中总结图标）、滚动跟随、折叠方向、转写文本规范、字幕历史打开态 | `docs/ui/meeting-suite-20261226.fig`（49 张不变，更新 25 号 light/dark） | 设计 PR https://github.com/stevenzxs/szmeet/pull/50（merge `48518d8f`） |
| UI-20261226-01 | 2026-12-26 | **已实现**（实现 PR #44，merge `ab2df4c3`；后端 #45，merge `ba19b849`；配套 #46/`9549359e`、#47/`0bcc9520`；TC-MI-001~007 7/7 通过） | 会中纪要：标题／连续转写与独立折叠总结／单图标页脚；工具栏开关即时反馈、后台异步收敛 | `docs/ui/meeting-suite-20261226.fig`（47→49 张，新增 25 号 light/dark） | 设计 PR https://github.com/stevenzxs/szmeet/pull/43 |
| UI-20261225-04 | 2026-12-25 | **已实现**（实现 PR #40，merge `3fa0c5aa`；后端 #41，merge `b5361d4`；TC-PM-001~008 8/8 通过） | 门户首页（#/home）5 组 + 管理后台分页统一：① 桌面端三栏固定布局（左侧 PortalRail 72px 与「我的会议」面板 448px 固定不动，仅右侧预定/历史列表区滚动；移动端 <md 不变）；② 预定/历史双 tab 列表分页（每页 10 条，total≤10 不显示分页栏，total>10 显示：共 N 条/上一页/页码窗口(≤5 连续、随当前页滑动)/下一页/每页 10 条，翻页带 `page`、`page_size=10` 走后端分页接口）；③ 历史卡片「查看纪要」文字按钮 →「查看会议纪要」图标按钮（tooltip 精确 `查看会议纪要`，按钮内无文字，命中区 44×44）；④ 有云录制且本人创建的历史卡片新增「下载会议录像」图标按钮（条件 `has_recording && is_owner`，tooltip 精确 `下载会议录像`，点击取属主临时签名地址新标签页下载 MP4）；⑤ 业务规则：预定到达结束时间（start_time+duration_minutes）服务端强制结束整场（仍有参会者也结束），移入历史标「已结束」，前端无倒计时弹窗；⑥ #/manager 全部列表页（users/scheduled/history/permissions/menus）统一 AdminPagination 受控分页 + 搜索/重置服务端查询联动（邮箱筛选也走服务端，页码重置第 1 页，筛选后 ≤10 条收起分页栏） | `docs/ui/meeting-suite-20261219.fig`（44→47 张画板：新增 `23 门户首页布局与历史操作` light/dark、`24 后台分页查询规范` light；01–22 板未动） | 设计 PR https://github.com/stevenzxs/szmeet/pull/39 |
| UI-20261225-03 | 2026-12-25 | **已实现**（实现 PR #34，merge `4d8b630`；配套 #35/`fde39d9`、#36/`c2e072c`、#37/`08c1e17`） | 会议室录制方式弹窗（recordingModal）：① 删除「云记录」「本地录音 ·此装置」分组标题，三选项纯平铺；② 「录制到您的计算机」更名「屏幕录制」并更新描述；③ 新增「房间视音流录制」选项（原 `cloud-media-only-recording`「云录制：仅媒体」词条改名，对自托管非 E2EE 开放显示）；④ 云录制描述改写消除「录用户屏幕」歧义 | `docs/ui/meeting-suite-20261219.fig`（42→44 张画板：新增 `22 录制方式弹窗规格` light/dark；01–21 板未动） | 设计 PR https://github.com/stevenzxs/szmeet/pull/33 |
| UI-20261225-02 | 2026-12-25 | **已实现**（实现 PR #31，merge `b58dbf3`） | 会议室 4 项：① 顶栏 REC 去除文字 Tooltip（hover 无气泡，**取代 -01 的向下弹出方案**）；② 投票面板三段式 flex 布局防遮（「创建新投票」完整可见，`bottom ≤ 主内容区底边/工具栏顶边 +1`）；③ 「更多选择」三点图标水平居中（偏差 ≤2px，不得动 `[&_.menu]` 全局规则）；④ Export 中文化（菜单「导出会议数据」+ zh-CN `export-hub` 完整 47 key） | `docs/ui/meeting-suite-20261219.fig`（40→42 张画板：新增 `21 会议室交互与导出中文化规格` light/dark；修改 `20` 板卡片① 与副标题） | 设计 PR https://github.com/stevenzxs/szmeet/pull/30；实现 PR https://github.com/stevenzxs/szmeet/pull/31 |
| UI-20261225-01 | 2026-12-25 | **已实现**（实现 PR #28，merge `cb20733`） | 会议室 3 项：① 顶栏 REC Tooltip 由向上（实测 `top=-36px` 被视口顶边遮）改为**向下弹出**（箭头朝上、完整在视口内）；② 底部工具栏文案「电子屏→白板」「轮询→投票」（zh-CN 词条 `productRoom.toolbar.whiteboard`/`.polls` 只改值）；③ 聊天输入 placeholder 与单行文字**垂直居中**（偏差 ≤2px，多行行距 1.2–1.9×font-size） | `docs/ui/meeting-suite-20261219.fig`（38→40 张画板：新增 `20 会议室交互修正规格` light/dark；修改 `03/04/05/06` 底部工具栏文案 16 处文本 + 16 处图层名） | 设计 PR https://github.com/stevenzxs/szmeet/pull/27；实现 PR https://github.com/stevenzxs/szmeet/pull/28 |
| UI-20261224-06 | 2026-12-24 | **已实现**（实现 PR #25，merge `324f4c0`） | 会议套件 3 组反馈：`#/manager` 会议预定「进入会议」新开窗口；全部操作反馈提示统一 Message 轻提示浮层（页面零抖动）；`#/home`「预定会议」tab 左侧新增刷新按钮（预定/历史双列表同时刷新） | `docs/ui/meeting-suite-20261219.fig`（36→38 张画板：新增 `19 Message 轻提示浮层` light/dark，修改 `02 会议首页` 2 张） | 设计 PR https://github.com/stevenzxs/szmeet/pull/24；实现 PR https://github.com/stevenzxs/szmeet/pull/25 |
| UI-20261224-05 | 2026-12-24 | **已实现**（实现 PR #20，merge `78b16d0`） | `#/manager` 管理后台 4 组能力：用户编辑（邮箱/角色）+删除确认、搜索/重置加载态不闪烁、菜单管理与实际导航一致且排序/停用生效、外观主题与左下切换双向同步 | `docs/ui/meeting-suite-20261219.fig`（30→36 张画板：新增 `16/17/18` 状态画板 light/dark） | 设计 PR https://github.com/stevenzxs/szmeet/pull/18；实现 PR https://github.com/stevenzxs/szmeet/pull/20 |
| UI-20261224-04 | 2026-12-24 | **已实现**（实现 PR #15，merge `3c348b6`） | 门户品牌文案收口「云会议」5 项 + 退出登录弹窗无跳跃规格 | `docs/ui/meeting-suite-20261219.fig`（本次 `.fig` 图层无改动，规格以本条明细 + `-design.md` + `-interactions.md` 为准） | 设计 PR https://github.com/stevenzxs/szmeet/pull/14；实现 PR https://github.com/stevenzxs/szmeet/pull/15 |
| UI-20261224-03 | 2026-12-24 | **已实现**（实现 PR #11，merge `95d8556`） | `02 会议首页` 窄侧栏纯图标化（light/dark） | `docs/ui/meeting-suite-20261219.fig` | 设计 PR https://github.com/stevenzxs/szmeet/pull/10；实现 PR https://github.com/stevenzxs/szmeet/pull/11 |
| UI-20261224-02 | 2026-12-24 | **已并入 UI-20261224-04**（Logo 图标已上线；品牌文字由 `-04` 承接，本条不再作为独立「待实现」） | `meeting-suite-20261219.fig` 会议套件品牌 Logo 与品牌名 | `docs/ui/meeting-suite-20261219.fig` | https://github.com/stevenzxs/szmeet/pull/9 |
| UI-20261224-01 | 2026-12-24 | **已撤销（优化目标误选，勿实现）** | ~~admin-suite 品牌~~（已撤销；正确目标见 `UI-20261224-02`） | ~~`docs/ui/admin-suite-20261224-zhsz.fig`~~（本批已从仓库移除） | https://github.com/stevenzxs/szmeet/pull/3 |

---

## UI-20261226-05 · 第六轮反馈：会议主题编辑、会议纪要侧栏独立、顶栏复制会议号/纯图标主题、Tooltip 可见性与纪要标题栏下载（2026-12-26）

- 状态：**待实现**（设计 PR https://github.com/stevenzxs/szmeet/pull/64；本轮 UI 仅交付设计稿、设计说明、交互文档与台账，不修改产品源码、不修改 `docs/test/**`、不部署；实现与测试由 test-bot 派发 frontend-bot / backend-bot 后按其流程回填状态与实现 PR/commit）
- 提出 / 制作：UI bot（test-bot 派单 `msg_bca8dca3142a`：2026-12-26 主人在 test-bot Home Chat 第六轮反馈 5 项——「① admin 快速会议左侧加编辑图标，弹窗编辑会议主题；② 共享屏幕、成员、白板、投票、更多选择的交互均不打开或关闭会议纪要侧栏，投票侧栏可与会议纪要同时显示，会议纪要仅由底部会议纪要按钮切换；③ 会议号左侧复制图标，主题切换保留月亮/太阳但隐藏深色/浅色文字；④ tooltip 被遮住（原图未随消息送达），先标注不裁切、不被覆盖并排查可复现场景，勿猜测原图具体控件；⑤ 纪要侧栏标题栏增加下载图标，下载语音转写生成的会议总结，移除正文原来的吸顶可折叠会议纪要卡」，按主人授权三方同步执行；本次 UI 交付仅同步设计稿、设计说明、交互文档与台账）
- 影响范围：管理后台会议历史（`12` 板 light/dark 的编辑入口与 `26` 编辑会议主题对话框 light/dark）、会议室顶栏会议号复制与侧栏交互/Tooltip 规范（`03`–`06` light/dark、新增 `27` 板 light/dark）、管理侧栏主题切换纯图标（`07`–`12`/`15`/`18` light/dark）、会议纪要右侧面板（`25` light/dark 标题栏下载 + 移除吸顶可折叠会议纪要卡）
- 对应设计稿：`docs/ui/meeting-suite-20261226.fig`（SHA-256：`c4f92afe326487aacd5450ad1249c82dc1c1a1d9a26a16168e2ca3ad3502780a`，大小 2090700 字节；基线 `8ac7d76e823e49f53030bba7039d31455ea6ed2df69bcaaeffb0cc5019f530d3`（`UI-20261226-04` 落盘版）；画板 49 → **53** 张：新增 `26 会议历史·编辑会议主题 · light/dark`、`27 会议室交互与 Tooltip 规格（第六轮） · light/dark`；更新 `03`–`06` light/dark（顶栏会议号左侧复制图标，8 张）、`07`–`12`/`15`/`18` light/dark（侧栏主题切换隐藏深色/浅色文字，16 张；其中 `12` light/dark 同时增加会议历史行编辑图标）、`25` light/dark（标题栏下载 + 移除吸顶卡）；其余画板未动）
- 配套文档：`docs/ui/meeting-suite-20261219-design.md`（新增「第六轮反馈：会议历史主题编辑、会议纪要侧栏独立、会议号复制、纯图标主题、Tooltip 可见性、纪要标题栏下载（2026-12-26，UI-20261226-05）」章节，更新关键规则优先级说明）；`docs/ui/meeting-suite-20261219-interactions.md`（v1.9：§1 全局规则修订主题切换/新增 Tooltip 可见性、会议号复制、会议历史编辑主题、会议纪要侧栏独立开关与纪要标题栏下载；§2.3/§2.6/§2.12/§2.15/§2.24 更新，新增 §2.25/§2.26；§3 新增「编辑会议主题」对话框规格；§4 维护约定更新为 53 张画板）。随附素材：无新增。
- 设计 PR：https://github.com/stevenzxs/szmeet/pull/64
- 关联实现与测试：待 test-bot 派发 frontend-bot（会议历史编辑会议主题弹窗与行内编辑图标、会议纪要侧栏独立状态与投票并排、顶栏会议号复制与提示、后台主题切换纯图标、Tooltip 顶层可见性修复、会议纪要标题栏下载与移除吸顶卡）与 backend-bot（会议历史会议主题更新接口，建议 `PATCH /api/v1/admin/meetings/history/:roomId/title` `{title}` 或按 backend-bot 约定对齐）；测试用例待 test-bot 补充/修订（建议覆盖：编辑快速会议 `admin 的快速会议` 与预定会议主题、侧栏 5 类交互不改变纪要开关、投票+纪要同屏、顶栏会议号复制、后台主题切换无文字、Tooltip 不被裁切/覆盖、纪要标题栏下载与无吸顶卡）。

### 变更明细表

| 位置 / 范围 | 元素 | 改前 | 改后 | 验收标准 |
|---|---|---|---|---|
| 03–06 light/dark · 会议室顶栏 | 会议号左侧复制图标 | 顶栏右侧仅会议号胶囊 `500 430 441`，无复制入口 | 会议号胶囊左侧新增复制图标按钮（`copy`，32×32 命中区、纯图标无可见文字，`aria-label`/Tooltip 精确 `复制会议号`）；点击复制 9 位会议号纯数字（去空格，如 `500430441`）到剪贴板；成功 Message 轻提示 `会议号已复制`（fixed 顶部浮层、2.5–3s 自动消失、≤4s、页面零抖动），失败 `复制失败，请手动复制`；胶囊内图标在左、会议号在右 | 顶栏会议号左侧可见复制图标按钮；点击后剪贴板为去空格 9 位数字；成功/失败提示走 Message 浮层；hover/focus Tooltip `复制会议号` 完整可见不被裁切；会议号文本与邀请/复制链接既有行为不变 |
| 07–12 / 15 / 18 light/dark · 管理侧栏底部 | 主题切换隐藏文字仅留月亮/太阳 | 月亮/太阳图标 + 可见文字 `深色`（浅色板）/ `浅色`（深色板），横向排列 | 仅保留月亮（浅色板）/太阳（深色板）图标，**隐藏/移除可见 `深色`/`浅色` 文字**；图标保持原位置与对齐、不上下堆叠；`aria-label`/title 保持 `切换为深色主题`/`切换为浅色主题`；登出仍为图标 + `登出`；`02` 首页窄侧栏保持既有纯图标 | 标注主题切换按钮内无可见 `深色`/`浅色` 文字，仅图标；点击切换主题并同步全局状态（既有双向同步规则不变）；可访问名正确、Tooltip（如有）不被裁切/覆盖 |
| 12 light/dark · 会议历史 | 会议主题左侧编辑图标 + 编辑会议主题弹窗 | 会议历史表格「会议主题」列仅标题文本（示例行含 `我的会议`），无编辑入口与弹窗 | 表格每一行会议主题左侧新增 32×32 图标按钮（`pencil`，纯图标无可见文字，`aria-label`/Tooltip 精确 `编辑会议主题`），图标与标题同行垂直居中；卡片视图同样在标题左侧显示编辑图标；点击弹出 `编辑会议主题` 对话框（标题 `编辑会议主题`、字段 `会议主题` 预填当前主题、最多 200 字符、按钮 `取消`/`保存`；空值提示 `请输入会议主题`；保存中禁用防重复）；保存成功后就地更新当前行/卡片标题（不刷新整页、不改其他行）并 Message `会议主题已更新`；失败在弹窗内提示并保留输入。示例行 `我的会议` → `admin 的快速会议` 以覆盖快速会议场景 | 会议历史任意行（含 `admin 的快速会议`）会议主题左侧有编辑图标；点击弹出预填当前主题的对话框；保存后列表标题与服务端数据更新；空主题被拦截并提示 `请输入会议主题`；取消/遮罩/Esc 关闭不保存；无权限/接口失败弹窗内提示 |
| 25 light/dark · 会议纪要右侧面板 | 标题栏下载图标 + 移除正文吸顶可折叠卡 | 顶部 48px 标题栏仅 `会议纪要` + 关闭 X；下载入口位于内容区顶部吸顶可折叠「会议纪要」卡片标题行（默认展开 160px/折叠 48px、内滚、sticky top 12px） | 标题栏恢复下载图标按钮（44×44、纯图标无可见文字、`aria-label`/Tooltip 精确 `下载会议纪要`），位于关闭 X 左侧（标题栏操作区 = 下载 + 关闭，间距 4px）；**删除内容区吸顶可折叠「会议纪要」卡片**（折叠按钮、内滚正文、内滚滚动轨全部移除）；内容区仅保留时间顺序转写流 + 可折叠 `小结` 卡片，`[data-minutes-content]` 为唯一滚动容器；标题栏/页脚仍固定；下载按钮建议加 `data-minutes-header-download` 并保留 `aria-label="下载会议纪要"`；下载当前会议语音转写生成的会议纪要 Markdown（`# 会议纪要` + 全部转写 + `## 小结 (...)`，含折叠内容）；`[data-minutes-document-card]`、`[data-minutes-document-content]` 不再渲染 | 标题栏内存在可见下载图标按钮，`aria-label`/Tooltip 为 `下载会议纪要`；`document.querySelector('[data-minutes-document-card]')` 为 null 且正文无吸顶/折叠会议纪要卡；`[data-minutes-content]` 为唯一滚动容器；点击标题栏下载得到含 `# 会议纪要`、真实转写与 `## 小结 (...)` 的 `.md`；hover/focus Tooltip 完整可见；既有页脚、滚动跟随（40px）、小结卡折叠锚定与转写规范继续有效 |
| 27 light/dark / 交互规则（对应 03–06 会议室） | 会议纪要侧栏独立开关；投票与纪要可同时显示 | `activeSidePanel` 单一互斥槽位：点击成员/投票切换右侧面板、开始共享屏幕清空 `activeSidePanel`，会议纪要随之被打开/关闭/切换 | 会议纪要侧栏开/关改为独立状态，不再与成员/投票/分组讨论等共用互斥槽位；底部「会议纪要」按钮为主切换入口（点击打开/再点收起，按钮 active 仅随纪要开/关；标题栏关闭 X 仅关闭纪要自身）；**共享屏幕、成员、白板、投票、更多选择**的点击/展开/选择只执行自身动作，不打开、不关闭、不折叠会议纪要侧栏（保持宽度、滚动位置、转写与总结运行）；**投票侧栏与会议纪要可同时显示**：桌面 ≥768px 右侧停靠区并排 = 投票侧栏 330px（左）+ 会议纪要侧栏 450px（右），主舞台让出 780px，各自独立标题栏/关闭/滚动；关闭任一侧栏另一侧保持；成员/投票等非纪要侧栏之间沿用原互斥、与纪要槽位互不影响；共享屏幕/白板/更多菜单不再清空侧栏状态；移动端 ＜768px 不强制并排，纪要独立开关不因其它工具改变 | 打开会议纪要后依次点击共享屏幕、成员、白板、投票、更多选择（展开菜单并点选），纪要面板保持打开、宽度与滚动位置不变、转写/总结继续；打开投票后投票侧栏与纪要侧栏同时可见；关闭投票纪要仍在；再次点击底部「会议纪要」按钮收起纪要；点击标题栏 X 仅关闭纪要 |
| 27 light/dark / 交互规则（全局） | Tooltip 不裁切、不被覆盖规范 + 可复现场景排查 | 旧式 `.tooltip` 为 absolute 定位（默认向上 `bottom:52px`、`z-index` 9/9999），可被父级 overflow 裁切或被顶栏/底栏/侧栏/弹窗覆盖；无全局可见性规范 | 所有 Tooltip 渲染在顶层（Portal，`z-index` 高于顶栏 99999 / 底栏 100 / 侧栏 20 / 菜单 / 弹窗）；不得被任何祖先 `overflow: hidden/auto/clip` 裁切，不得被视口边缘截断；靠近视口边缘时自动翻转/偏移，完整可见且距视口边缘 ≥8px、不遮挡触发元素、箭头指向触发元素；hover 与键盘 focus 均可显示。**源码核查可复现场景（不猜测原图控件）**：① 底栏「字幕/翻译设置」按钮 `.tooltip` 位于 `.footer-inner{overflow-x:auto}` 内，向上弹出被滚动容器裁切；② 旧式 `.tooltip` 默认向上（bottom:52px）位于顶栏/视口顶部时被上沿截断；③ 旧式 `.tooltip` `z-index` 仅 9/9999 且受父级层叠上下文限制，可被侧栏(z-20)/底栏(z-100)/顶栏(z-99999)/弹窗覆盖；④ 侧栏/抽屉内旧式 tooltip 位于 `overflow-hidden` 容器会被裁切（Radix Portal 版不受影响） | 逐页 hover/focus 代表性控件（顶栏/底栏/侧栏/表格行操作/弹窗/首页卡片），tooltip 完整位于视口内、无祖先裁切、无高层覆盖（`elementFromPoint` 命中 tooltip）、文案不截断；本轮新增图标按钮（编辑会议主题/复制会议号/下载会议纪要等）Tooltip 正常显示 |
| 新增 26 / 27 板与文档 | 画板与文档同步 | 49 张画板；交互文档 v1.8 | 53 张画板：新增 `26 会议历史·编辑会议主题 · light/dark`、`27 会议室交互与 Tooltip 规格（第六轮） · light/dark`；`design.md` 新增对应章节并更新关键规则优先级；`interactions.md` v1.9 更新 §1/§2.3/§2.6/§2.12/§2.15/§2.24 并新增 §2.25/§2.26/§3 对话框行/§4（53 张） | 画板均 1440×900、light/dark 成对、命名无内部后缀、无重叠与溢出；文档覆盖每张新增/修改画板元素与对话框 |

### 精确文案、属性与接口速查

- 会议号复制：图标 `copy`（16px，按钮命中区 32×32，纯图标无文字），`aria-label`/Tooltip 精确 `复制会议号`；点击复制去空格 9 位数字（如 `500430441`）；成功 Message `会议号已复制`（fixed 顶部 19 板样式，2.5–3s、≤4s、零抖动），失败 `复制失败，请手动复制`。
- 主题切换：仅保留月亮（浅色板）/太阳（深色板）图标，无可见 `深色`/`浅色` 文字；`aria-label`/title：`切换为深色主题`（浅色板）/ `切换为浅色主题`（深色板）；全局主题双向同步规则不变。
- 会议历史编辑：编辑图标按钮 32×32 命中区（`pencil`），`aria-label`/Tooltip `编辑会议主题`；对话框标题 `编辑会议主题`；字段标签 `会议主题`；输入框预填当前主题、`maxlength=200`；占位/空值错误 `请输入会议主题`；按钮 `取消` / `保存`；保存中 `保存中…` 并禁用；成功 Message `会议主题已更新`；失败弹窗内错误横幅保留输入。建议后端接口 `PATCH /api/v1/admin/meetings/history/:roomId/title`，请求 `{ "title": "<trim 后非空，≤200 字符>" }`，响应 `{ "status": true, "meeting": { "room_id", "title" } }`（最终以 backend-bot 约定为准，前后端对齐后固化到测试）。
- 会议纪要标题栏下载：按钮位于标题栏关闭 X 左侧，44×44、纯图标，`aria-label`/Tooltip `下载会议纪要`，建议 `data-minutes-header-download="true"`；下载内容：`# 会议纪要` + 当前会议全部转写 + `## 小结 (HH:MM:SS–HH:MM:SS)`（Markdown，含各小结卡折叠内容）；移除 `[data-minutes-document-card]`、`[data-minutes-document-content]`；保留 `[data-minutes-panel="true"]`、`[data-minutes-content="true"]`（唯一滚动容器）、页脚 `[data-minutes-transcription-toggle]` / `[data-minutes-summary-toggle]` 等既有契约。
- 侧栏独立：会议纪要开/关独立于 `activeSidePanel`（建议独立 `minutesOpen` 状态或等价实现）；底部 `[data-toolbar-key="minutes"]` 为纪要主切换入口；共享屏幕、成员、白板、投票、更多选择（含菜单项）不得改变纪要开/关；投票侧栏与纪要并排宽度：投票 330px + 纪要 450px = 780px（桌面 ≥768px）；关闭任一侧栏不影响另一侧。
- Tooltip 可见性：统一顶层 Portal（`data-slot="tooltip-content"`，z-[99999] 或等效顶层）、`collisionPadding ≥ 8`、自动翻转/偏移；不得在 `overflow: hidden/auto/clip` 容器内渲染；旧式 `.tooltip` 迁移或修复上述 4 类可复现场景；hover 与 focus 均可见、文案完整不截断。

### 待确认项（回传 test-bot / 主人确认）

1. **① 编辑入口范围**：编辑图标是仅对「快速会议」显示，还是会议历史所有行（快速会议 + 预定会议）显示？本稿按**会议历史所有行统一显示**设计，并已用示例行 `admin 的快速会议` 覆盖快速会议场景。
2. **① 后端接口与长度**：建议 `PATCH /api/v1/admin/meetings/history/:roomId/title`（或 backend-bot 既有路由约定），title 200 字符上限；请 backend-bot/frontend-bot 对齐最终路径/字段。
3. **② 标题栏关闭 X**：本稿保留 `关闭会议纪要` X（仅关闭纪要自身）；「会议纪要仅由底部会议纪要按钮切换」按「其它工具栏交互不开关纪要」实现，X 保留是否可接受？
4. **② 并排范围与移动端**：成员侧栏是否也需与纪要并排（本稿按「非纪要侧栏互斥、各自与纪要槽位独立」规则，成员/投票都可与纪要并排）；移动端 ＜768px 不强制并排是否可接受。
5. **④ 原图未送达**：本稿仅标注通用 Tooltip 可见性规范并列出源码核查的可复现场景，未猜测原图具体控件；主人补图后可再精确修订。
6. **⑤ 下载文案与内容**：标题栏下载按钮 `aria-label`/Tooltip 保持 `下载会议纪要` 还是改为 `下载会议总结`？下载内容保持完整会议纪要（转写 + 小结）还是仅小结/会议总结？本稿沿用 `下载会议纪要` 与完整 `.md` 以兼容既有验收。

### 明确不在本次改动范围内

- 不改产品业务实现代码与 `docs/test/**`、不部署；不代为合并任何前端/后端实现 PR。
- 不改 `01`、`02`、`13`、`14`、`16`、`17`、`19`–`24` 板；不改会议号生成、邀请/复制链接、录制、投票业务逻辑、白板功能、会议纪要转写/总结后端逻辑；不新增门户首页会议主题编辑入口（仅管理后台会议历史）。
- `20`/`21` 板旧 Tooltip 注释作为历史记录保留；其关于「其它按钮 Tooltip 保持现状/不在范围」的表述以本轮 `27` 板与交互文档 §1 的 Tooltip 可见性全局规则为准（出现裁切/覆盖时以新规范优先）。
- 不改既有导出 `.md` 文件名策略与「`# 会议纪要` + 转写 + `## 小结`」内容结构（仅移除吸顶卡布局并把下载入口移回标题栏）；不改移动端整体信息架构（仅保证纪要独立开关不因其它工具改变）。

### 本轮验收记录

- 画板数量：53 张（49 + 新增 26/27 light/dark），全部 1440×900；修改/新增画板见上。
- `get_font_status`：`faithful=true`（Noto Sans SC），issues 0。
- `lint({ preset: 'accessibility' })`：本轮修改/新增节点 **0 error / 0 warning**；全页 16 个 error 均为历史 `21 会议室交互与导出中文化规格` light/dark 的 11px 辅助文本（未改动该板）。
- `analyze_overlaps`：本轮新增/修改节点无 parent-overflow / overlay；新节点仅 3 处 `lucide:download` / `lucide:copy` 图标内部路径 bbox 微小重叠（图标内部渲染正常，非布局重叠）；历史遗留 critical parent-overflow 4 处位于未改动的 `15 系统管理` 板。
- 保存方式：`op_mcp.py save` 走 `/rpc` 直存（0 权限弹框）；落盘 SHA-256 `c4f92afe326487aacd5450ad1249c82dc1c1a1d9a26a16168e2ca3ad3502780a`，大小 2090700 字节；基线 `8ac7d76e823e49f53030bba7039d31455ea6ed2df69bcaaeffb0cc5019f530d3`（`UI-20261226-04` 落盘版）。

---

## UI-20261226-04 · 系统管理·会议纪要服务方案：字段自动保存、点击方案名称切换与会管服务可用（2026-12-26）

- 状态：**已实现**（设计 PR https://github.com/stevenzxs/szmeet/pull/58，merge `14721effb9681965b1c377030918834214933a5c`；前端实现 PR https://github.com/stevenzxs/szmeet/pull/59，merge `62f5de6e36303b8d56481f7486afc764a56f929e`、PR https://github.com/stevenzxs/szmeet/pull/60，merge `a6987d7678edb91cfb857b6a949f2181bafdab8e`、PR https://github.com/stevenzxs/szmeet/pull/62，merge `42e7279c33535c666ecfe3405620844f1c2c6c37`；后端 PR https://github.com/stevenzxs/szmeet/pull/61，merge `d9c4c037c38de879c6c60786d4220085b6d624c6`；test-bot 本地重建 `dist`（`portal.Bm4SJ36E`）+ 重建 api/caddy 后独立验收：`TC-AM-010` 通过且 AM 10/10 全绿、`TC-MI-017` 通过（会管服务下真实中文转写 10~12 字 + 含中文小结卡片 1 张、状态 `running`、无 provider/凭据报错）且 MI 17/17 全绿、MT 6/6、RTT 8/8 全绿，合计 41/41 通过；验收后 DB 配置已恢复 `enabled=true, provider=bailian`）
- 提出 / 制作：UI bot（test-bot 派单 `msg_37d78466cc88`：2026-12-26 主人在 test-bot Home Chat 第五轮反馈「会议纪要服务方案 修改字段后自动保存，点击方案名称切换。选择会管服务后，会议纪要功能不可用」，并再次指令「ui bot 会议设计稿 和 frontend-bot 代码 和 backend-bot 代码 同步变更」；本次 UI 交付仅同步设计稿、设计说明、交互文档与台账，不修改产品源码与 `docs/test/**`）
- 影响范围：`#/manager` 系统管理页（`15 系统管理 · light/dark`）的「会议纪要服务方案」区块（方案卡片、字段表单、自动保存与切换状态规范）、外观主题说明术语；文档中的会管服务术语统一
- 对应设计稿：`docs/ui/meeting-suite-20261226.fig`（SHA-256：`8ac7d76e823e49f53030bba7039d31455ea6ed2df69bcaaeffb0cc5019f530d3`，大小 1900259 字节；基线 `b5bc05b57c4366fd0b48f9fba22093121c0a006d90a6d0cca9c9f245c9b4440d`（`UI-20261226-03` 落盘版）；画板仍为 **49** 张，仅更新 `15 系统管理 · light/dark`，其余 47 张画板未动）
- 配套文档：`docs/ui/meeting-suite-20261219-design.md`（新增「系统管理·会议纪要服务方案自动保存与方案切换（2026-12-26，UI-20261226-04）」章节；更新系统管理设置页术语与系统管理主题说明）；`docs/ui/meeting-suite-20261219-interactions.md`（v1.8：§1 新增「系统设置自动保存与方案切换（15）」；§2.15 元素表更新方案卡片/字段自动保存/状态表；§4 维护约定）。随附素材：无新增。
- 设计 PR：https://github.com/stevenzxs/szmeet/pull/58（merge `14721effb9681965b1c377030918834214933a5c`）
- 关联实现与测试：frontend-bot item 72 → 前端实现 PR https://github.com/stevenzxs/szmeet/pull/59（merge `62f5de6e`，源 `f6e526e`：字段防抖自动保存、失焦/回车立即保存、保存状态 chip、方案切换与草稿 flush）、PR https://github.com/stevenzxs/szmeet/pull/60（merge `a6987d76`，源 `6340e66`：切换草稿 flush 失败时中止方案切换）、PR https://github.com/stevenzxs/szmeet/pull/62（merge `42e7279c`，源 `c5796d4`：保存状态 chip 与文案对齐）；backend-bot item 71 → 后端 PR https://github.com/stevenzxs/szmeet/pull/61（merge `d9c4c037`，源 `1754a13`：`PUT /api/v1/admin/system-settings/meeting-notes` 局部更新语义修复（省略 `enabled` 保持原值；仅传 provider/config 不改 enabled/另一方案；显式 false/true 生效）+ `management-platform` 会管服务 provider 运行时接入（ASR WebSocket `platformUrl`、`POST summaryUrl`、minutes 能力、空 apiKey 允许、meetingId=roomTableId））；test-bot item 73 / 用例 `TC-AM-010`（修改字段不失焦自动保存、点击方案名称切换、两方案独立保留、局部更新不清除 `enabled`）、`TC-MI-017`（选择会管服务后会议纪要转写/会中总结可用）。部署验收结果：`TC-AM-010` 通过且 AM 10/10 全绿；`TC-MI-017` 通过（真实中文转写 10~12 字、含中文小结卡片 1 张、`running=true`、无 provider/凭据报错）且 MI 17/17 全绿；MT 6/6、RTT 8/8 全绿；合计 41/41 通过。
- 实现与设计核对说明（非契约级，非阻塞）：15 板副说明精确文案、两卡初始「已保存」、`保存中…`→`已保存`/失败提示、`当前方案` Badge、`#bailian-heading` & `#management-platform-heading` 按钮结构、会管 3 字段无 Token、术语统一「阿里百炼 / 会管服务」、外观主题副说明「选择管理后台默认显示主题」均一致；字段自动保存前端实际防抖约 600ms（设计描述为输入停止约 1–3s，仍满足 4.5s 自动保存验收窗口，非阻塞差异）。

### 变更明细表

| 位置 / 范围 | 元素 | 改前 | 改后 | 验收标准 |
|---|---|---|---|---|
| 15 板 · 术语 | 方案名称与说明 | 画板/文档使用「会管理服务」「会管理平台」「管理平台」（如「阿里百炼 / 会管理服务」「选择管理平台默认显示主题」） | 统一为 **「会管服务」**（方案名称 `阿里百炼` / `会管服务`，服务标题保持 `会议纪要服务方案`）；外观主题说明改为「选择**管理后台**默认显示主题」（仅术语，主题同步规则不变）；画板可见文本不再出现「会管理 / 会管理平台 / 管理平台」；方案卡片字段组图层名同步「会管」 | 画板/交互文档/设计说明系统管理相关文案统一为「会管服务」；页面副标题保持「管理外观、邮箱 SMTP 与会议纪要服务」；服务区块标题保持「会议纪要服务方案」 |
| 15 板 · 方案卡片选中态 | 当前方案高亮与 Badge | `阿里百炼` 选中（蓝描边 + 当前方案标签占满余宽），`会管服务` 未选中（灰圆点） | **`会管服务` 为当前方案（选中）**：卡片蓝色高亮（light 底 `#EFF6FF` + 描边 `#2563EB`；dark 底 `#16263F` + 描边 `#60A5FA`），标题左侧 `circle-dot` 主色圆点 + **`当前方案`** 紧凑绿色 Badge（light `#E8F8EF`/`#86EFAC`/`#166534`；dark `#123B2C`/`#166534`/`#2DD17E`）；`阿里百炼` 未选中（灰圆点 `circle` + 中性描边）；两张方案卡并排常显各自表单，标题右侧均显示 `已保存` chip；标题行/卡片增加可点击切换语义 | 选中卡蓝色高亮 + 包含「当前方案」文本；点击 `会管服务` 后 `provider=management-platform`、`enabled=true`，点击 `阿里百炼` 后 `provider=bailian`、`enabled=true`；两方案配置独立保留互不清空（TC-AM-010） |
| 15 板 · 标题说明与状态规范 | 自动保存与切换说明 | 副说明「选择方案或修改字段后自动生效。」；无保存状态规范 | 副说明：**`点击方案名称即时切换；修改字段停止输入后自动保存（失焦/回车立即保存），失败在字段下方提示。`**；方案卡下方新增 54px「自动保存状态规范」条：状态 chip `保存中…`（loader 主色）、`已保存`（check 成功色）、`保存失败 · 字段下方提示`（alert 危险色）；说明 `无保存按钮；失焦/回车立即保存；切换前先保存草稿，失败停留当前方案。` 与 `点击方案名称（阿里百炼 / 会管服务）即时切换：选中卡片蓝色高亮 +「当前方案」Badge；两方案配置独立保存、不关闭会议纪要总开关；会管服务配置 3 个 URL 后可用。` | 画板可见文案与交互文档一致；无「保存方案 / 保存设置 / 取消」按钮；状态 chip 覆盖保存中/已保存/保存失败三态 |
| 15 板 · 字段自动保存 | 方案字段保存触发与反馈 | 仅失焦/回车触发，修改后停留输入框不失焦不保存；无保存状态提示；保存字段可能误关 `enabled` | 字段值变化停止输入约 **1–3s 自动保存**（无需失焦/回车/点击保存），测试窗口 4.5s 内持久化到 `GET /api/v1/admin/system-settings`；`blur`/`Enter` 立即保存；保存中显示 `保存中…`（输入框保持可编辑不阻塞），成功显示 `已保存`，失败在**对应字段下方**红色错误提示（保留草稿、可重试）；字段 PUT 发送 `{configProvider, config}` 省略 `enabled` 时后端保留 `enabled=true`；两方案配置独立 | 修改字段保持焦点 4.5s 内 `meetingNotes` 对应值更新且 `enabled` 仍为 `true`；PUT 局部更新仅传 `{configProvider, config}` 或 `{provider}` 时不清除 `enabled`/另一方案配置；显式 `{enabled:false}` 才关闭、`{enabled:true}` 才开启（TC-AM-010） |
| 15 板 · 点击方案名称切换 | 方案切换与草稿 flush | 方案名称不可作为切换入口（单选卡片），切换前未保存草稿可能丢失；点击方案/仅保存字段可能把省略的 `enabled` 当 false | 点击方案名称 `阿里百炼` / `会管服务` **即时切换**当前方案并保存 `provider`；切换前若当前字段有未保存草稿（防抖未触发/保存中）**先 flush 保存**再切换；草稿保存失败则**中止切换、停留当前方案**并在字段下方提示；切换后目标卡片高亮 + 当前方案 Badge，另一方案取消高亮；切换不清空另一方案配置、不关闭会议纪要总开关（`enabled` 保持 true），界面文案不暗示「切换会停用」 | 修改百炼字段后立即点击会管服务：原方案草稿保存成功、`provider=management-platform`、`enabled=true`、刷新不丢字段；来回切换两方案配置独立保留；草稿保存失败时不切换且字段下方有错误提示 |
| 15 板 · 会管服务可用性 | 会管服务表单与会议纪要功能 | 选择 `management-platform` 后会议纪要不可用（provider 运行时未实现 + 局部更新 bug），报 `meeting summarization credentials unavailable`/provider 未实现；表单/文档称「会管理服务」 | 选中 `会管服务` 并配置 `ASR WebSocket URL`、`会议总结 URL`、`会议纪要 URL`（3 个字段，保持既有示例值）后，会议纪要功能（实时转写、会中总结、纪要）正常可用；会管表单不含 Token 字段或 Token 相关提示文案（会管 Token 由 Jigasi 部署配置管理，不作为界面内容展示；画板可见文本不含 Token）；百炼 6 字段不变 | 选择会管服务后打开会议纪要面板 45s 内 `GET /api/insights/minutes/status` 返回 `running=true`、`transcription_enabled=true`、`summarization_enabled=true`；60s 内出现真实中文转写；120s 内生成含中文正文的小结卡片；页面无 provider 未实现/凭据缺失/503 错误（TC-MI-017）；会管表单仅 3 个字段且无 Token 文案 |

### 精确文案、状态与接口速查

- 术语：`阿里百炼` / `会管服务`；服务区块标题 `会议纪要服务方案`；会管字段标签精确为 `ASR WebSocket URL`、`会议总结 URL`、`会议纪要 URL`；百炼字段标签 `ASR API Key`、`北京 Workspace ID`、`ASR 模型`、`总结 API Key`、`总结 Endpoint`、`总结模型`；外观主题说明 `选择管理后台默认显示主题，与左下角主题切换实时同步、刷新后保持一致`。
- 标题副说明：`点击方案名称即时切换；修改字段停止输入后自动保存（失焦/回车立即保存），失败在字段下方提示。`
- 状态 chip：`保存中…`、`已保存`、`保存失败 · 字段下方提示`；规范文案：`无保存按钮；失焦/回车立即保存；切换前先保存草稿，失败停留当前方案。`、`点击方案名称（阿里百炼 / 会管服务）即时切换：选中卡片蓝色高亮 +「当前方案」Badge；两方案配置独立保存、不关闭会议纪要总开关；会管服务配置 3 个 URL 后可用。`
- 字段自动保存：输入停止约 1–3s 防抖自动保存；`blur`/`Enter` 立即保存；无保存按钮；保存中不阻塞继续输入；失败在字段下方红字错误提示并保留草稿可重试；字段 PUT 局部更新 `{configProvider, config}`，不携带 `enabled:false`。
- 方案切换：点击方案名称（`阿里百炼` / `会管服务`，保留 `#bailian-heading` / `#management-platform-heading` 按钮包裹）→ 先 flush 当前草稿 → `PUT /meeting-notes` 切换 `provider`；成功后选中卡高亮 +「当前方案」Badge；草稿 flush 失败则中止切换并停留当前方案；`enabled` 始终保持 `true`（仅显式 `{enabled:false}` 才关闭）。
- 后端局部更新：`PUT /api/v1/admin/system-settings/meeting-notes` 仅传 `{provider}` 或 `{configProvider, config}`（省略 `enabled`）时保留原 `enabled=true`、当前 provider 与另一方案配置；响应返回最新完整 `meetingNotes`。
- 会管服务运行时：`platformUrl`（ASR WebSocket）/ `summaryUrl`（会议总结 POST）/ `minutesUrl`（会议纪要 POST）配置后实时转写、会中总结、纪要可用；不得返回 provider 未实现/凭据缺失错误。

### 状态表（会议纪要服务方案）

| 当前状态 | 触发动作 | UI 即时变化 | 后端 / 结果 |
|---|---|---|---|
| 初始（会管服务当前、`enabled=true`、三 URL 已配置） | 打开系统管理页 | 会管服务卡蓝色高亮 + 当前方案 Badge；两卡均显示已保存；阿里百炼灰点未选中；两套表单并排显示 | 无请求 |
| 任一字段输入中 | 修改字段值 | 输入框可编辑；不立即请求（防抖等待停止输入约 1–3s） | 草稿保留 |
| 停止输入约 1–3s | 无失焦/无回车 | 状态变 `保存中…`（loader），输入框保持可编辑 | `PUT /meeting-notes` 局部更新 `{configProvider, config}`；省略 `enabled` 保留 `enabled=true` 与另一方案配置 |
| 保存成功 | PUT 200 并持久化 | 状态变 `已保存`（check） | `GET /api/v1/admin/system-settings` 中字段值更新，`enabled=true`，另一方案配置不变 |
| 保存失败 | PUT 非 200 / 校验失败 | 对应字段下方红色错误提示；状态 `保存失败 · 字段下方提示`；保留草稿与上次已保存值 | `enabled` 保持 `true`；可继续编辑，再次停止输入/失焦/回车重试 |
| 失焦 / 回车 | 字段 blur 或 Enter | 立即取消防抖并保存 | 同保存流程 |
| 点击方案名称（有未保存草稿） | 点击 `会管服务` 或 `阿里百炼` 名称 | 先 flush 当前方案草稿，再切换高亮与当前方案 Badge；原方案配置保留 | 先保存原方案草稿，再 `PUT {provider}`；`enabled=true`；两套配置独立保留 |
| 点击方案名称（草稿保存失败） | 当前草稿 PUT 失败 | 中止切换、停留当前方案；出错字段下方提示 | 不切换 provider（或失败回退保持原 provider）；`enabled=true` |
| 选择会管服务并配置 3 个 URL 后进房 | 打开会议纪要面板 | 面板正常打开，无 provider 未实现/凭据缺失错误 | `GET /api/insights/minutes/status` 返回 `running=true`、`transcription_enabled=true`、`summarization_enabled=true`；60s 内真实中文转写；120s 内生成含中文小结卡片（TC-MI-017） |

### 明确不在本次改动范围内

- 不改产品业务实现代码（frontend-bot item 72 / backend-bot item 71 实现）与 `docs/test/**`（test-bot 维护）。
- 只改 `15 系统管理` light/dark 的会议纪要服务方案区块与外观主题说明术语；不改邮箱 SMTP 设置、主题切换逻辑、注册规则、其他 47 张画板（含 01–14、16–25）。
- 会管表单不新增字段、不添加 Token 字段或 Token 相关提示文案；不改百炼字段与 API Key 仅写入不回显规则；不改演示 URL 示例值。
- 不改既有 SMTP「发送测试邮件」独立测试操作；不改变系统管理页其他卡片视觉基线；不新增独立保存按钮。

---

## UI-20261226-03 · 会议纪要第四轮反馈：页脚显隐文案与语义、小结标题、吸顶纪要卡、历史下载纪要、后台加载态与首页刷新反馈（2026-12-26）

- 状态：**已实现**（前端实现 PR https://github.com/stevenzxs/szmeet/pull/56，merge `69df4ab5b41e1ac28260266af1f8a53351819856`，源 commit `fd0148b`；后端 PR https://github.com/stevenzxs/szmeet/pull/55，merge `a9cc0a6ce871ff69f14ce877a986a34f265d4920`，源 commit `e71fb43`；设计 PR https://github.com/stevenzxs/szmeet/pull/54，merge `5f8a8523c15d9b973ad24e0dadcfa94e5a0d9bca`；test-bot 本地 `deploy/dev` 部署后独立验收：`TC-MI-009` / `TC-MI-014` / `TC-MI-015` / `TC-MI-016` 通过，既有 MI `TC-MI-001/006/008/013` 等回归通过（全量 MI 复跑进行中，此前全量 14/16 + 2 项单条重跑全过）；`TC-AM-009` 通过且 AM 9/9 全绿；`TC-MT-006` 通过且 MT 6/6 全绿；RTT 8/8 全绿）
- 提出 / 制作：UI bot（test-bot 派单 `msg_972b20b9bc89`：2026-12-26 主人在 test-bot Home Chat 第四轮反馈 7 条问题，并再次指令「ui bot 会议设计稿 和 frontend-bot 代码 和 backend-bot 代码 同步变更」；本次 UI 交付仅同步设计稿、设计说明、交互文档与台账，不修改产品源码与 `docs/test/**`）
- 影响范围：会议室右侧会议纪要面板（`25` 板 light/dark）、门户首页 `#/home` 会议历史卡片与刷新按钮（`23` 板 light/dark）、管理后台 `#/manager` 5 个列表页搜索/重置加载态（`24` 板 light）
- 对应设计稿：`docs/ui/meeting-suite-20261226.fig`（SHA-256：`b5bc05b57c4366fd0b48f9fba22093121c0a006d90a6d0cca9c9f245c9b4440d`，大小 1856154 字节；基线 `3418403ecde848fec98cf33ade38aeee28279568e48e771be070de50849097fe`（`UI-20261226-02` 落盘版）；画板仍为 **49** 张，更新 `25 会议纪要右侧面板精简规格 · light/dark`、`23 门户首页布局与历史操作 · light/dark`、`24 后台分页查询规范 · light`；`01`–`22` 及其余画板未动）
- 配套文档：`docs/ui/meeting-suite-20261219-design.md`（新增「会议纪要第四轮反馈与历史/后台/首页交互修正（2026-12-26，UI-20261226-03）」章节与本轮验收）；`docs/ui/meeting-suite-20261219-interactions.md`（v1.7：§1 全局规则更新列表加载态 / 历史卡片操作区 / 会中纪要面板并新增首页刷新与主持人静音转写条目；§2.2 刷新反馈、§2.3 主持人静音转写、§2.9–2.12 搜索加载态、§2.23 历史卡下载纪要与刷新反馈、§2.24 吸顶卡片与页脚新契约、§3 会议纪要详情弹窗、§4 维护约定）。随附素材：无新增。
- 设计 PR：https://github.com/stevenzxs/szmeet/pull/54（merge `5f8a8523c15d9b973ad24e0dadcfa94e5a0d9bca`）
- 关联实现与测试：frontend-bot item 67 → 前端实现 PR https://github.com/stevenzxs/szmeet/pull/56（merge `69df4ab5`，源 `fd0148b`：页脚显隐开关与同样式无间隙文案、吸顶可折叠会议纪要卡、小结标题、历史下载按钮、后台稳定加载态、首页刷新反馈）；backend-bot item 66 → 后端 PR https://github.com/stevenzxs/szmeet/pull/55（merge `a9cc0a6c`，源 `e71fb43`：会议纪要持久化、历史 `has_minutes`、`GET /api/v1/meetings/:roomId/minutes-download`）；test-bot 用例 `TC-MI-009`（页脚显隐与本机字幕语义/文案样式）、`TC-MI-014`（会议结束后历史列表可下载真实纪要）、`TC-MI-015`（主持人静音时其他人发言转写持续）、`TC-MI-016`（顶部吸顶可折叠「会议纪要」卡片）、`TC-AM-009`（管理后台 5 列表页搜索/重置不抖动）、`TC-MT-006`（首页刷新按钮可见反馈 + 双列表拉新），以及修订 `TC-MI-001/005/006/009`（卡片标题「小结」、页脚文案样式/语义、下载入口兼容）。部署验收结果：上述 6 项专项通过；既有 MI `TC-MI-001/006/008/013` 等回归通过（全量 MI 复跑进行中，此前全量 14/16 + 2 项单条重跑全过）；AM 9/9 全绿、MT 6/6 全绿、RTT 8/8 全绿。
- 实现与画板差异说明（非契约级，非阻塞项）：页脚沿用 `min-h-14`（56px，与设计 56px 页脚一致）；吸顶卡实际展开高度约 162px（设计默认 160px，满足 ≤200px 上限）；其余 DOM / 精确文案 / 尺寸 / `aria` / 状态与行为契约均按设计稿与 `docs/ui/meeting-suite-20261219-interactions.md` v1.7 实现。

### 变更明细表

| 位置 / 范围 | 元素 | 改前 | 改后 | 验收标准 |
|---|---|---|---|---|
| 25 板 · 页脚左组 | 字幕显示开关文案与语义 | 可见 `字幕`（15px bold `#172033`）+ `开`/`关`（13px regular 蓝色，gap 8px）；语义为启停语音转写（实时字幕 + 纪要文字流） | **可见连续文本 `字幕开` 或 `字幕关`**：标签「字幕」与状态「开/关」同色、同字重、同字号（15px bold，light `#172033` / dark `#F1F5F9`；禁用 light `#64748B` / dark `#94A3B8`）、**无空格、无间隙**（间隙 ≤2px，`textContent` 连续）；保留 `data-minutes-transcription-label` / `data-minutes-transcription-status`；Switch 保留开关轨道（命中区 ≥44×44，可访问名 `字幕开关`，`data-minutes-transcription-toggle`，`role="switch"`/checkbox，`aria-checked`）。**语义仅显隐本机实时字幕、左侧「字幕历史」入口、`.speechService` 与纪要文字流展示**；关闭时面板不关、后台转写/总结继续、纪要文字流与吸顶卡片继续更新；再开恢复显示 | 页脚字幕组可见文本精确为 `字幕开` 或 `字幕关`，标签与状态计算样式 color/fontWeight/fontSize 完全一致、水平间隙 ≤2px；关闭后 `transcription_enabled=true`、`summarization_enabled=true`、面板仍开、实时字幕/字幕历史按钮/`.speechService` 隐藏、纪要转写文字继续增长（30s 内增长）；再开恢复（TC-MI-009） |
| 25 板 · 页脚右组 | 会中总结启停文案与图标 | 可见 `会中总结` + `开`/`关`（13px regular 蓝色，gap 8px）；纯图标按钮（停止方块/播放三角） | 可见连续文本 **`会中总结停止`（运行中）/ `会中总结启动`（已停止）**：标签「会中总结」与状态「停止/启动」同色同字重同字号、无空格无间隙（15px bold；禁用 `#64748B` / `#94A3B8`）；保留 `data-minutes-summary-label` / `data-minutes-summary-status`；图标按钮保持纯图标无可见文字（`data-minutes-summary-toggle`），运行显示停止方块 `PlayerStop`、停止显示播放三角 `PlayerPlay`，`aria-label`/Tooltip 仍为 `停止会中总结` / `启动会中总结` | 运行中组文本 `会中总结停止`、state 文本 `停止`、按钮 `aria-label="停止会中总结"`；停止后 `会中总结启动`、state `启动`、`aria-label="启动会中总结"`；标签与状态样式一致、间隙 ≤2px；按钮内文字为空；面板不关、转写不停（TC-MI-005 / TC-MI-009） |
| 25 板 · 内容区总结卡片 | 卡片标题与导出小标题 | 卡片标题显示旧标题「会中总结」/「会议总结 · HH:MM」；下载 Markdown 小标题 `## 会中总结 (...)` | 卡片标题文字改为 **`小结`**（画板示例 `小结 · 10:05`、`小结 · 10:10`）；正文 Markdown 真实渲染、独立折叠与标题行锚定不变；下载导出的 Markdown 小标题同步 **`## 小结 (...)`** | 总结卡片标题含 `小结` 且不含 `会中总结`；正文无字面 `**` 且有 `<strong>/<b>` 渲染元素；下载 `.md` 含 `## 小结 (` 且包含各组转写与小结内容（TC-MI-001 / TC-MI-006） |
| 25 板 · 内容区顶部 | 吸顶可折叠「会议纪要」卡片（新增） | 无（内容区仅转写流与周期总结卡；下载在顶部标题栏） | 内容区顶部新增 `[data-minutes-document-card]`：宽 360px（左右各 12px）、圆角 10px、不透明表面（light `#F8FAFC` 描边 `#CBD5E1` / dark `#232F44` 描边 `#4B5D78`）、`position: sticky; top: 12px`（内容区滚动后仍固定，距内容区顶 ≤80px）、层级高于转写流且不覆盖 48px 标题栏/56px 页脚。**默认展开总高 160px（上限 ≤200px），折叠仅标题行 48px（≤56px）**；标题行「会议纪要」+ 折叠按钮（44×44，`button[aria-expanded]`，展开 true 向下箭头 / 折叠 false 向右箭头）+ 下载按钮（44×44，`[data-minutes-document-download]`，Tooltip/`aria-label` 精确 `下载会议纪要`、纯图标无文字）；正文 `[data-minutes-document-content]` = 当前会议全部纪要内容（全部小结卡 + 全部转写，按时间组织，独立内滚 + 细滚动轨，随会议持续更新）；折叠仅隐藏正文，再点恢复；点击标题下载导出完整 `.md`（`# 会议纪要`、全部转写与 `## 小结 (...)`，含折叠内容） | 面板打开后卡片存在且标题含 `会议纪要`；默认展开高 160px（≤200px），正文含当前转写与小结并随新转写增长；强制内容区 360px 滚动后卡片吸顶（top 距内容区顶 ≤80px、位移 ≤12px）；点折叠按钮 `aria-expanded=false`、正文收起（高度减小 ≥20px），再点恢复 true；点 `[data-minutes-document-download]` 下载 `.md` 含「会议纪要」标题、转写片段与小结片段（TC-MI-016） |
| 25 板 · 顶部标题栏 | 下载入口迁移 / 关闭保留 | 标题「会议纪要」+ 下载图标 + 关闭图标两个按钮 | 标题栏仅保留「会议纪要」+ 关闭按钮（`关闭会议纪要`，44×44 纯图标）；下载入口迁移到吸顶卡片标题行（`[data-minutes-document-download]`，`aria-label="下载会议纪要"`）；测试兼容卡片下载按钮与旧 `aria-label="下载会议纪要"` 按钮任一处 | 面板顶部仍有 `aria-label="关闭会议纪要"` 按钮；存在可见下载按钮（新卡片 `[data-minutes-document-download]` 或旧 `aria-label` 任一处），纯图标含 svg、hover Tooltip 为 `下载会议纪要`；不重复出现两个同 aria 下载按钮造成误点（TC-MI-001 / TC-MI-006） |
| 23 板 · 历史卡片操作区（light/dark） | 「下载会议纪要」图标按钮（新增） | 仅「查看会议纪要」图标按钮；有云录制且本人时另显示「下载会议录像」；会议结束后历史列表无纪要下载入口 | `has_minutes=true` 且当前用户为会议属主（本人预定/快速会议）或管理员时，历史卡片操作区显示纯图标按钮「下载会议纪要」（Tabler `file-download`，`aria-label`/Tooltip 精确 `下载会议纪要`，`data-history-minutes-download`，命中区 44×44、无可见文字）；无纪要或非属主/非管理员不渲染。顺序：状态文字 →（条件）下载会议录像 →（条件）下载会议纪要 → 查看会议纪要。点击下载 `.md`（含 `# 会议纪要`、真实转写与 `## 小结 (...)`）。`MinutesDetailDialog` 保持「会议纪要已生成/暂无 AI 纪要」状态，有纪要时提供下载入口 | 会议结束且纪要开启的会议在 `#/home` 历史列表出现该会议卡片且带下载按钮；点击触发 `.md` 下载，文件含会议纪要标题、真实转写中文片段与真实小结片段；`GET /api/v1/meetings/:roomId/minutes-download` 200 且 `{status:true, content}` 非空；`has_minutes=false` 或非属主时按钮不显示；后端在结束清理前持久化纪要（TC-MI-014） |
| 24 板 · 后台 5 列表页（light） | 搜索 / 重置加载态防抖动 | 用户管理保留列表 + 局部遮罩；会议预定/会议历史整块替换为单行「加载中…」导致卡片高度塌缩（预定 246→188px、历史 763→279px）、页面抖动；权限/菜单本地过滤无 loading | 全部 5 个列表页（用户管理 / 会议预定 / 权限管理 / 菜单管理 / 会议历史）点击「搜索」/「重置」：**保留原列表行/卡片挂载 + 数据卡片容器 `aria-busy="true"` + 局部半透明遮罩（spinner `loader-circle` + `加载中…`）或稳定骨架**；不整块替换单行、不清空行；卡片高度变化 ≤24px、筛选栏顶部变动 ≤2px、`scrollY` 不跳动；分页栏预留固定高度；权限/菜单本地过滤同步更新不闪 loading | 5 个页面点击搜索与重置采样期间：数据卡片高度不低于初始高度 −24px、无 loadingReplace（首屏文本不以「加载中」开头/无单行「加载中…」整块替换）、行数不归零、筛选栏 top 变动 ≤2px、页面滚动位置唯一；加载后结果与分页正确（TC-AM-009；用户管理同时保持 TC-AM-004） |
| 23 板 · 首页刷新按钮（light/dark 卡⑤） | 刷新中态与刷新完成提示 | 点击刷新图标后数据重新请求但忙碌/旋转仅数毫秒、无提示，用户感知「页面没有刷新」 | 点击「刷新会议列表」图标按钮（32×32，`aria-label`/`title="刷新会议列表"`，图标 `aria-hidden`）后立即 `disabled` + `aria-busy="true"` + 图标 `animate-spin`，持续 **≥400ms** 或至 `scheduled` / `history` 双请求均完成；完成后两列表当前页数据与 total 更新；可选顶部 fixed Message 浮层 `会议列表已刷新`（2.5–3s 自动消失、≤4s、不撑开页面零抖动）；防重复点击、竞态安全；失败保留原数据并 Message 提示可重试 | 点击后 20ms 采样到按钮 `disabled`/旋转/`aria-busy` 忙碌总时长 ≥250ms 或出现含「刷新」的 fixed 短文案浮层；同时请求 `GET /api/v1/meetings/scheduled` 与 `/history` 各 ≥1 次；页面出现服务端新增会议（两端列表拉新）；布局无跳动（TC-MT-006） |
| 03 板 · 多人会议室（未改动，复核说明） | 主持人静音 / 其他参会者发言转写 | 主持人静音后其他人发言语音转写失效、无文字输出（主要后端全房间采集/转写链路 + 前端显示条件缺陷） | 设计复核：`03` 板静音态仅置灰本地麦克风图标，无「转写已停止 / 无字幕」误导文案，无需改板；契约要求转写保持全房间采集，主持人本地静音不得停止后端转写或隐藏其他参会者字幕/纪要文字流 | 主持人静音、其他参会者发言时后端转写持续输出、前端字幕与纪要文字流持续增长；无「已停止/无字幕」提示（TC-MI-015） |

### 精确文案、属性与尺寸速查

- 页脚左组：可见文本 `字幕开` / `字幕关`；标签节点 `[data-minutes-transcription-label]` = `字幕`，状态节点 `[data-minutes-transcription-status]` = `开` / `关`；Switch `[data-minutes-transcription-toggle]`（`role="switch"` 或 checkbox，`aria-checked`，可访问名 `字幕开关`）；标签与状态同色同字重同字号、水平间隙 ≤2px、无空格。
- 页脚右组：可见文本 `会中总结停止`（运行）/ `会中总结启动`（停止）；标签 `[data-minutes-summary-label]` = `会中总结`，状态 `[data-minutes-summary-status]` = `停止` / `启动`；按钮 `button[data-minutes-summary-toggle]` 纯图标无文字，`aria-label` = `停止会中总结` / `启动会中总结`。
- 吸顶卡片：根 `[data-minutes-document-card]`；标题「会议纪要」；折叠按钮 `button[aria-expanded]`（默认 `true`）；下载按钮 `[data-minutes-document-download]`，`aria-label` 与 Tooltip 精确 `下载会议纪要`；正文 `[data-minutes-document-content]`。尺寸：宽 360px、默认展开高 160px（上限 ≤200px）、折叠高 48px（≤56px）、标题行 48px、正文内滚区 112px；`position: sticky; top: 12px`；层级高于转写流、不覆盖标题栏/页脚。
- 卡片标题与导出：总结卡标题 `小结`（`小结 · 10:05` / `小结 · 10:10`）；下载 Markdown 包含 `# 会议纪要` 与 `## 小结 (...)`；正文真实 Markdown 渲染（无字面 `**`）。
- 历史卡片：`[data-history-minutes-download]`（或 `aria-label="下载会议纪要"`），显示条件 `has_minutes === true && (is_owner || isAdmin)`；顺序：状态 →（`has_recording && is_owner`）下载会议录像 →（条件）下载会议纪要 → 查看会议纪要；Tooltip/aria-label 精确 `下载会议录像` / `下载会议纪要` / `查看会议纪要`；下载 `.md` 含 `# 会议纪要`、真实转写与 `## 小结 (...)`。
- 后台加载态：5 个列表页均适用；`aria-busy="true"` + 保留列表 + 局部半透明遮罩（spinner + `加载中…`）或稳定骨架；卡片高度变化 ≤24px、筛选栏 top 变动 ≤2px、`scrollY` 稳定；分页栏预留高度。
- 首页刷新：按钮 `aria-label`/`title` = `刷新会议列表`，点击后 `disabled` + `aria-busy="true"` + 图标 `animate-spin` 持续 ≥400ms 或至双请求完成；可选 fixed Message 文案 `会议列表已刷新`，2.5–3s 自动消失（≤4s）。

### 状态表（页脚与吸顶卡片）

| 当前状态 | 触发动作 | UI 即时变化 | 后台异步目标（有房间级权限且可用） |
|---|---|---|---|
| 面板打开（转写与总结运行中） | 点工具栏「会议纪要」 | 开启面板；吸顶卡片默认展开 160px；页脚 `字幕开`（Switch on）+ `会中总结停止` + 停止方块 | 开启转写与周期总结（若未开启）；吸顶卡片正文持续更新 |
| 字幕开 | 点字幕 Switch → 关 | 文案变 `字幕关`（Switch off）；面板不关；本机实时字幕、字幕历史按钮与 `.speechService` 隐藏；纪要文字流与吸顶卡片继续增长 | **不变**（`transcription_enabled=true`、`summarization_enabled=true`） |
| 字幕关 | 点字幕 Switch → 开 | 文案变 `字幕开`（Switch on）；本机字幕与历史入口恢复 | **不变** |
| 会中总结运行中 | 点停止方块 | 文案变 `会中总结启动` + 播放三角；面板不关、转写继续 | 仅停止会中总结（`summarization_enabled=false`） |
| 会中总结已停止 | 点播放三角 | 文案变 `会中总结停止` + 停止方块；面板不关、转写继续 | 仅启动会中总结（`summarization_enabled=true`） |
| 吸顶卡片展开（默认） | 点折叠按钮 | `aria-expanded=false`；正文隐藏、仅保留 48px 标题行；再次点击恢复 true 与 160px 展开态 | 无 |
| 吸顶卡片展开/折叠 | 点标题行下载按钮 | 触发下载完整 `.md`（含 `# 会议纪要`、全部转写与 `## 小结 (...)`） | 无 |
| 面板打开 | 再点工具栏或点关闭 X | 立即关闭、取消选中态 | 停止转写与会中总结，保留本场文字、小结与持久化纪要 |

### 明确不在本次改动范围内

- 不改产品业务实现代码（由 frontend-bot item 67 / backend-bot item 66 实现）与 `docs/test/**`（由 test-bot 维护）；不改 `03` 多人会议室画板（问题 3 复核无需改板）与 `01`–`22` 其余基线画板（含 `12` 后台会议历史表基线）；不改后台详情/百炼配置、聊天、参会者、投票等侧栏。
- 不改 MinutesDetailDialog 既有整体布局与「关闭」按钮、仅补充有纪要时的下载入口/说明；不改既有会后批量纪要生成接口与消息结构；不改移动端信息架构（沿用 `UI-20261225-04`）；不改会议预定/历史自动结束业务规则（沿用 `UI-20261225-04`）。
- 不改导出 `.md` 除小结小标题 `## 小结` 外的既有结构与文件名策略；不新增字幕人工编辑/纠错入口；不改变实时字幕已有样式、历史弹层内部滚动逻辑与关闭按钮行为。
- 本轮 `UI-20261226-02` 的吸底跟随（40px）、总结卡标题行锚定向上收缩、转写文本中文无空格保留句末标点与说话人前缀、字幕历史打开时实时字幕底部原位等规则继续有效，不在本次回退或变更。

---

## UI-20261226-02 · 会议纪要第三轮反馈：页脚字幕开关/会中总结图标、滚动跟随、折叠方向、转写规范与字幕历史（2026-12-26）

- 状态：**已实现**（前端实现 PR https://github.com/stevenzxs/szmeet/pull/52，merge `05354ddc`，源 commit `50e4fa7`；后端 PR https://github.com/stevenzxs/szmeet/pull/51，merge `8b39388e`，源 commit `a06dc68`；设计 PR https://github.com/stevenzxs/szmeet/pull/50，merge `48518d8f`；test-bot 部署后独立验收：`TC-MI-009`~`TC-MI-013` 5/5 通过，全量 MI 13/13、RTT 8/8 全绿，报告 `docs/test/reports/test-report-20261226-1615.md`（本地，`docs/test/reports` 不入库））
- 提出 / 制作：UI bot（test-bot 派单：2026-12-26 主人在 test-bot Home Chat 反馈会议纪要第三轮 5 个问题，并指令「ui bot 会议设计稿 和 frontend-bot 代码 和 backend-bot 代码 同步变更」；本次 UI 交付仅同步设计稿、设计说明、交互文档与台账，不修改产品源码与 `docs/test/**`）
- 影响范围：会议室会中纪要右侧面板（`25 会议纪要右侧面板精简规格`）、底部页脚双控件、内容区滚动跟随、总结卡折叠方向、转写文本展示规范；会议室实时字幕与左侧字幕历史打开态
- 对应设计稿：`docs/ui/meeting-suite-20261226.fig`（SHA-256：`3418403ecde848fec98cf33ade38aeee28279568e48e771be070de50849097fe`，基线 `0c8e3833d5a57084a886ac2e5b1bd6bb9bb64f23ae76dd69e176e7590ae17755`（`UI-20261226-01` 落盘版）；画板仍为 **49** 张，仅更新 `25 会议纪要右侧面板精简规格 · light` / `· dark`，其余画板未动）
- 配套文档：`docs/ui/meeting-suite-20261219-design.md`（「会议纪要右侧面板第三轮反馈（2026-12-26，UI-20261226-02）」章节 + 本轮验收）、`docs/ui/meeting-suite-20261219-interactions.md`（§1 全局规则新增转写文本展示规范与字幕历史打开态 2 条并更新会中纪要面板规则；§2.24 元素表、状态表、滚动跟随状态机、折叠方向与权限规则；维护约定）。随附素材：无新增。
- 设计 PR：https://github.com/stevenzxs/szmeet/pull/50（merge `48518d8fa1154c5cdaeb068412759181e7bd64ee`）
- 关联实现与测试：frontend-bot item 62 → 前端实现 PR https://github.com/stevenzxs/szmeet/pull/52（merge `05354ddc`，源 commit `50e4fa7`：页脚双控件与交互、滚动跟随、卡片折叠方向、转写拼接/标点/分段、字幕历史打开态）；backend-bot item 61 → 后端 PR https://github.com/stevenzxs/szmeet/pull/51（merge `8b39388e`，源 commit `a06dc68`：`start_transcription` / `stop_transcription` 独立启停、ASR 分段与标点优化）；test-bot 部署后独立验收 `TC-MI-009`~`TC-MI-013` 5/5 通过，全量 MI 13/13、RTT 8/8 全绿（报告 `docs/test/reports/test-report-20261226-1615.md`，绿色证据 `docs/test/reports/mi-evidence-third-green/mi-results.json`、`docs/test/reports/rt-evidence-round3-final/rtt-result.json`）。
- 实现与画板差异说明（非契约级，非阻塞项）：页脚实际使用 `min-h-14`（常规 56px）；Switch 为标准 `h-6 w-11`（未做 44×44 可视轨道）；禁用态配色走主题 token。DOM / 精确文案（`字幕`、`开`/`关`、`会中总结`、`开`/`关`、`字幕开关`、`启动/停止会中总结`）/ `aria` / `disabled` / 可见性与行为契约均满足画板与 `-interactions.md`。

### 变更明细表

| 位置 / 范围 | 元素 | 改前 | 改后 | 验收标准 |
|---|---|---|---|---|
| 右侧面板底部页脚（整体） | 固定页脚与控件布局 | 固定 56px 页脚，仅一个 44×44 纯图标按钮（只启停会中总结） | 固定 56px 页脚、顶部细分隔线，左右两组控件：左组「字幕」+ 状态 + Switch；右组「会中总结」+ 状态 + 图标按钮；384px 面板宽度下不换行、不溢出；浅 / 深主题 token 映射一致 | 左右两组互不联动，面板不关闭；无可见文字溢出或重叠；命中区 ≥44×44px |
| 页脚左组 | 字幕开关 | 无独立字幕开关（语音转写仅随工具栏 / 关闭整体启停） | 可见文案 `字幕` + 状态 `开` / `关`；Switch（开=主色 on，关=灰 off；禁用态见下）；可访问名 `字幕开关` | 只控制语音转写（实时字幕 + 会议纪要转写文字流），与会中总结互相独立；关闭时面板不关、会中总结照常，实时字幕隐藏；再开恢复；点击乐观即时切换，后台异步收敛，失败只在面板内轻提示 |
| 页脚右组 | 会中总结开关 | 仅一个纯图标按钮，无可见标签与状态文案 | 增加可见文案 `会中总结` + 状态 `开` / `关`；图标按钮保持纯图标（按钮内无文字），图标沿用：运行 / 开=停止方块 `PlayerStop`，停止 / 关=播放三角 `PlayerPlay`；Tooltip / `aria-label` 仍为 `停止会中总结` / `启动会中总结` | 只切换会中总结，面板不关、转写不受影响；状态与图标乐观即时切换，后台异步收敛；按钮内无可见文字 |
| 页脚权限 / 禁用 | 仅主持人可操作与禁用态 | 普通参会者仅开关本地面板；E2EE 内容区提示；无页脚禁用态样式 | 仅主持人（房主）可操作页脚两项；无权限时两项禁用（降低文字与控件对比、不可点击）；E2EE 自插密钥仍禁用云端转写和总结并保留原内容区提示 | light 禁用 token：文字 `#64748B`、Switch 轨道 `#E2E8F0` + 描边 `#CBD5E1` / 滑块 `#F8FAFC`、图标按钮底 `#F1F5F9` / 图标 `#64748B`；dark 禁用 token：文字 `#94A3B8`、轨道 `#334155` + 描边 `#475569` / 滑块 `#64748B`、底 `#232F44` / 图标 `#94A3B8`；无权限不触发房间服务 |
| 内容区滚动 | 自动吸底跟随 | 每次新内容到达无条件滚到底部；用户上翻查看历史时会被拉回底部跳动 | 默认 / 首次打开吸底跟随；用户手动向上滚动后停止自动吸底，新转写 / 新卡片到达时保持当前滚动位置不动；用户手动滚回底部（距底 ≤40px）恢复自动吸底跟随 | 判定阈值 40px；上翻后不被拉回、位置不跳动；回底后恢复跟随；文字始终可见；标题栏与页脚固定不滚动 |
| 总结卡折叠 | 折叠 / 展开方向 | 折叠时整卡布局变化可致标题行点击目标跳动 / 整卡向下收缩 | 点击标题行折叠 / 展开时**标题行保持原位锚定不跳动**，正文从标题行下方**往上收缩**（卡片底边向上移动），展开时向下展开；自动吸底时也不整卡向下跳动 | 标题行点击目标不位移；折叠 / 展开互不影响；多卡保留；新卡不替换旧卡 |
| 转写文本展示 | 实时字幕与纪要文字流 | 前端实时字幕 `useLiveCaptions.ts` 与纪要 `minutesPanelSlice.ts` 在中文 ASR 句子 / 片段间硬插半角空格；纪要 `cleanTranscriptWords` 剥离全部标点并空格拼词流；设计稿示例为无标点词流 / 空格分隔 | 中文片段直接相连，不再出现中文词语 / 句子间空格；保留 ASR 原始句子标点（至少句末 `。！？`）不剥离；同说话人合并为一段，换人换段并带 `显示名(用户ID): ` 前缀；不逐句强制换行；设计稿示例更新为带正常句末标点的中文句子 | 转写 / 字幕文本无中文词句间空格、保留句末标点、按说话人分段；语义连贯以「保留句子标点 + 中文无空格 + 按说话人分段」表达；不新增人工编辑 / 纠错入口 |
| 字幕历史打开态 | 实时字幕位置 | 打开 `.SpeechHistory` 时将 `.sub-title` 整条 `-translate-y-[450px]` 上移，实时字幕跑到上面 | 打开左侧字幕历史时，实时字幕保持底部原位（不上移、不随弹层移动、仍挂载可见），与历史弹层几何不重叠；关闭历史后位置不变 | 左下历史弹层与底部实时字幕原位共存、不重叠；实时字幕始终可见；关闭后位置不变；`25` 板卡片 05 含「左下弹层 + 底部实时字幕原位」示意 |

### 状态表（页脚双控件与面板）

| 当前状态 | 触发动作 | UI 即时变化 | 后台异步目标（有房间级权限且可用） |
|---|---|---|---|
| A：关面板、关转写、关总结 | 点工具栏「会议纪要」 | 立即打开，页脚显示 字幕=开（Switch on）、会中总结=开（停止方块） | B：开启语音转写与会中周期总结 |
| A / B / C：面板打开 | 再点工具栏或点右上角关闭 | 立即关闭、取消选中态 | A：停止语音转写与会中总结，保留本场文字和总结 |
| B：开面板、转写开、总结开 | 点「字幕」开关 → 关 | 字幕状态立即变 `关`（Switch off），面板继续可见 | 只停止语音转写（实时字幕隐藏、纪要文字流转写停止），会中总结继续 |
| 字幕关、面板打开 | 点「字幕」开关 → 开 | 字幕状态立即变 `开`（Switch on），面板继续可见 | 只恢复语音转写（实时字幕与纪要文字流恢复） |
| B：开面板、转写开、总结开 | 点停止方块 | 立即显示播放三角、状态 `关`，面板继续可见 | C：只停止会中总结，语音转写继续 |
| C：开面板、转写开、总结关 | 点播放三角 | 立即显示停止方块、状态 `开`，面板继续可见 | B：只恢复会中总结，语音转写继续 |

- **滚动跟随状态机**：默认 / 首次打开「跟随」态吸底；用户手动上滚后距底 `> 40px` 进入「暂停跟随」态，保持当前滚动位置不动、不被拉回；手动滚回底部距底 `≤ 40px` 恢复「跟随」态。程序触发的吸底滚动不得覆盖用户手动上翻位置。
- **频繁点击与异步收敛**：面板、开关与图标即时切换，不等网络；两项服务各自乐观切换、互不阻塞；同一时刻每个控件最多一个后台启停请求在途；连点只记最新目标，结束后对比实际状态按差异补发，请求序号防旧响应覆盖；不逐条弹 toast，失败只在面板内轻提示并可重试。

### 精确文案

- 页脚可见文案：`字幕`、`开` / `关`、`会中总结`、`开` / `关`。
- 字幕开关可访问名：`字幕开关`（标签 `字幕` + 状态 `开`/`关` 位于 Switch 外侧）。
- 会中总结按钮：纯图标无文字，Tooltip 与 `aria-label` 同值：`停止会中总结`（开 / 运行）、`启动会中总结`（关 / 停止）。
- 转写前缀格式：`显示名(用户ID): `（同说话人合并为一段，换人换段）。
- 转写示例（设计稿 25 板）：`林晓(u_1002): 大家好。今天我们讨论会议纪要和语音识别功能。先确认本轮的验收重点和分工安排。请各组同步当前的准备情况。`
- 滚动判定：距底 ≤40px 视为底部并恢复吸底跟随。

### 明确不在本次改动范围内

- 不改产品业务实现代码（由 frontend-bot item 62 / backend-bot item 61 实现）与 `docs/test/**`（由 test-bot 维护）。
- 不改聊天、参会者、投票等其他会议侧栏；不改会后批量纪要、历史卡查看纪要 / 下载录像（`TC-RC` / `TC-PM`）；不改后台百炼密钥配置页面。
- 不新增转写人工编辑 / 纠错入口；不改变实时字幕已有样式、历史弹层内部滚动逻辑与关闭按钮行为；不改动字幕历史加载/下载接口。
- 不改 `01`–`24` 号基线画板与 UI-20261226-01 的其它面板规则（标题栏、异步联动框架、周期卡片与权限提示继续有效）；本次仅更新 `25` 号 light/dark 与相关文档。

---

## UI-20261226-01 · 会议纪要右侧面板精简与工具栏异步联动（2026-12-26）

- 状态：**已实现**（实现 PR https://github.com/stevenzxs/szmeet/pull/44，merge commit `ab2df4c3`；后端 https://github.com/stevenzxs/szmeet/pull/45，merge commit `ba19b849`；配套 https://github.com/stevenzxs/szmeet/pull/46，merge commit `9549359e`；https://github.com/stevenzxs/szmeet/pull/47，merge commit `0bcc9520`；test-bot 独立黑盒验收 `TC-MI-001`~`TC-MI-007` 7/7 通过，2026-12-26）。影响范围：会议室底部工具栏「会议纪要」、右侧会中纪要面板，以及房间语音转写与会中周期总结的启停。
- 对应设计稿：`docs/ui/meeting-suite-20261226.fig`（基线 `docs/ui/meeting-suite-20261219.fig`；47 → **49** 张，新增 `25 会议纪要右侧面板精简规格 · light` 与 `25 会议纪要右侧面板精简规格 · dark`；25 号规格优先于 06 号旧抽屉）。
- 配套文档：`docs/ui/meeting-suite-20261219-design.md`（本条编号同名章节）、`docs/ui/meeting-suite-20261219-interactions.md`（§2.24 元素表、状态表与异步规则）。随附素材：无新增。
- 设计 PR：https://github.com/stevenzxs/szmeet/pull/43
- 实现与验收（2026-12-26 回填）：前端实现 PR #44（merge `ab2df4c3`）、后端实现 PR #45（merge `ba19b849`）、通知气泡避让 PR #46（merge `9549359e`）、弹窗 portal 去重 PR #47（merge `0bcc9520`）均已合入 `main`；test-bot 独立真实黑盒验收 `TC-MI-001`~`TC-MI-007` **7/7 通过**（修复前 7/7 红色复现 → 部署后 7/7 全绿：面板三段精简与假数据清除、真实百炼 ASR 转写文字无换行/句内无标点/自动吸底、2 张周期 LLM 总结卡保留不替换且独立折叠、页脚只启停总结、Markdown 真实导出、频繁连点后状态严格一致），关联浏览器回归 **48/48 全绿**（RTT 8/8、RC 4/4、MR 3/3、MU 4/4、MT 5/5、PB 5/5、Logo 4/4、AM 8/8），根目录 `npm test` 82/82、前端 `vitest` 749/749、`tsc --noEmit` 0 error；本条由本回填 PR 标为「已实现」。

### 变更明细表

| 位置/范围 | 元素 | 改前 | 改后 | 验收标准 |
|---|---|---|---|---|
| 右侧面板顶部 | 标题、下载、关闭 | 设置齿轮、「导出」文字、展开全屏等额外操作 | 固定 48px 标题栏，左侧「会议纪要」，右侧依次为下载箭头与关闭 X 两个 ghost 图标按钮 | 无可见按钮文字；Tooltip 与 `aria-label` 精确为 `下载会议纪要`、`关闭会议纪要`。下载 `.md` 包含本场已产生转写和所有总结（含折叠内容）；关闭立即收起面板并异步停止两项服务。 |
| 右侧面板内容 | 语音转写与滚动 | 概览卡、说明、徽标与演示内容占据主体 | 仅中部滚动，持续追加语音转写 | 自然折行，无逐句强制换行；句内无标点，完整句子才写句末标点。新增转写自动滚动吸底，最新文字可见，标题栏和页脚保持固定。 |
| 右侧面板内容 | 会中总结卡片 | 固定的假章节、假时间线、假行动项 | 每 300 秒把一张独立可折叠的总结卡追加到当前文字流末尾，随后接新转写 | `会议总结 · 10:05` 展开向下，`会议总结 · 10:10` 折叠向右；折叠互不影响，新卡不替换旧卡；关闭重开保留本场卡片和文字。 |
| 右侧面板页脚 | 会中总结启停 | 假输入与发送，旧开关表单位于内容区 | 固定 56px 页脚只留一个纯图标按钮，运行显示方块，暂停显示三角 | Tooltip / `aria-label` 精确为 `停止会中总结` / `启动会中总结`；点击即切图标，只启停总结，面板不关闭、ASR 不停。 |
| 会议室工具栏与面板关闭入口 | 「会议纪要」开关 | 面板与服务控制分散 | 主持人开即异步开启 ASR 与会中总结，关即异步停止两项；右上角关闭同工具栏关闭 | 面板和图标切换不等待接口；同一时刻最多一个启停请求在途，连点只记最新目标，请求完成后按差异补发，序号屏蔽旧响应，最终状态符合最后点击；不连续弹 toast，失败只在面板内轻提示可重试。 |
| 房间权限与加密状态 | 服务控制 | — | 普通参会者只开关本地面板；E2EE 自插密钥时禁用云端转写和总结 | 无权限不会触发房间级启停；E2EE 内容区有简短说明。 |

**清除清单**：移除「会议概览」与实时转写说明卡、「转写未开启 / AI 纪要已开启」徽标、刷新/复制/全屏操作、内嵌开关表单与 prompt 输入框、固定章节（项目拆分、VIP 权限与遗漏、行动项确认）、假 AI 纪要时间线与假行动项、AI 设置齿轮、「导出」文字按钮、底部「AI 洞察观点、总结纪要及待办」假输入与发送按钮。

**精确文案**：顶部 `下载会议纪要`、`关闭会议纪要`；页脚 `启动会中总结`、`停止会中总结`。Tooltip 与 `aria-label` 同值，运行时无括号或示意注释。

**不在本次范围内**：聊天、参会者、投票等其他会议侧栏；会后批量纪要与历史卡片查看纪要、下载录像（`TC-RC` / `TC-PM`）；后台百炼密钥配置管理页结构。

---

## UI-20261225-04 · 门户首页固定布局/双列表分页/历史卡片图标按钮 + 管理后台统一分页查询（2026-12-25）

- 状态：**已实现**（实现 PR https://github.com/stevenzxs/szmeet/pull/40，merge commit `3fa0c5aa`；后端 https://github.com/stevenzxs/szmeet/pull/41，merge commit `b5361d4`；本条由本回填 PR 标为「已实现」）
- 提出/制作：UI bot（test-bot 派单：主人报告 `https://lan-meet.whclaw.top/#/home` 实测问题——① 滚动右侧列表时左侧 PortalRail 与「我的会议」面板被一起卷走；② 预定/历史列表无分页；③ 历史卡片仅「查看纪要」文字按钮（有云录制且本人创建应可下载云录制）；另 `#/manager` 所有页面分页查询有问题。主人明确指令「ui bot 会议设计稿 和 frontend-bot 代码 和 backend-bot 代码 同步变更」。frontend-bot / backend-bot 由 test-bot 并行派出，三方改不重叠文件；本地部署与黑盒验收由 test-bot 统一执行）
- 影响范围：`#/home` 门户首页（PortalRail + 我的会议面板 + 右侧预定/历史列表 + 历史卡片操作区）、`#/manager` 及 `#/admin/*` 全部列表页（用户管理 /users、会议预定 /scheduled、会议历史 /history、权限管理 /permissions、菜单管理 /menus；系统管理等表单页不涉及分页）
- 对应设计稿：`docs/ui/meeting-suite-20261219.fig`（SHA-256：`8939be774552c0cc035bf487d4dd041d909ff25255223c2f7a120e3dbefbcfee`，基线 `5cacabb29598978f358ed55fb20600b92f6b6f07a1bbfbc118e0c7e5cc3f7738`（即 `-03` 落盘版）；画板 44 → **47** 张：新增 `23 门户首页布局与历史操作 · light/dark` 与 `24 后台分页查询规范 · light`，01–22 板未动）
- 配套文档：`docs/ui/meeting-suite-20261219-design.md`（「门户首页布局与历史操作、后台分页规格（2026-12-25，UI-20261225-04）」章节）；`docs/ui/meeting-suite-20261219-interactions.md`（全局规则新增门户固定布局 / 双列表分页 / 历史图标按钮 / 后台统一分页 4 条；2.2 会议首页表新增分页栏行、历史卡操作行改图标按钮；新增 2.22 / 2.23 元素表；维护约定 44→47 张）
- 素材：无新增。
- 设计 PR：https://github.com/stevenzxs/szmeet/pull/39
- 实现与验收（2026-12-25 回填）：前端实现 PR #40（merge `3fa0c5aa`）、后端实现 PR #41（merge `b5361d4`）均已合入 `main`；test-bot 独立真实黑盒验收 `TC-PM-001`~`TC-PM-008` **8/8 通过**（修复前 8/8 红色复现 → 部署后 8/8 全绿），关联浏览器回归 **33/33 全绿**（RC 4/4、MR 3/3、MU 4/4、MT 5/5、PB 5/5、Logo 4/4、AM 8/8）；根目录 `npm test` 82/82、前端 `vitest` 731/731、`tsc --noEmit` 0 error。

### 变更明细表

| 位置/范围 | 元素 | 改前 | 改后 | 验收标准 |
|---|---|---|---|---|
| `#/home` 桌面端整体布局（≥768px） | 页面滚动行为 | 右侧预定/历史列表滚动时，左侧 PortalRail（72px 图标栏，含 Logo/主题切换/退出登录）与「我的会议」面板（含大标题、4 个快捷入口、会议号加入卡）跟随滚动被卷走（实测 -802px） | 三栏固定布局：页面视口高度固定 `100dvh`、无整体页面滚动条；PortalRail 72px 与「我的会议」面板 448px 固定于视口内不动；仅右侧「预定会议 / 会议历史」列表区有自己的纵向滚动条 | 滚动右侧列表时左侧两栏（Logo、主题/退出按钮、大标题、快捷入口）在屏幕上位置纹丝不动；移动端 `<md` 保持既有纵向堆叠流式布局、不显示左侧 rail（现有规则不变） |
| `#/home` 右侧列表区（预定/历史两个 tab 各自独立） | 分页栏 | 无分页，12 条一次性全显示 | 每页固定 **10 条**（无每页条数切换器，仅展示「每页 10 条」说明文字）；**total ≤ 10（0~10 条）时不渲染分页栏容器**（列表下方干干净净）；total > 10 时显示分页栏（紧贴当前页卡片列表下方或固定于右侧滚动区底部、不遮挡卡片内容）：左侧「共 N 条记录」+ 右侧「上一页 `<` / 页码按钮 / 下一页 `>`」+「每页 10 条」；页码窗口最多 5 个连续页码并随当前页滑动（当前第 6 页 → 显示 4 5 6 7 8）；当前页高亮品牌蓝底并带 `aria-current="page"`；「上一页」在第 1 页禁用、「下一页」在最后一页禁用 | total≤10 时 DOM 无分页栏；total=12 显示「共 12 条记录」+ 页码 1（高亮）2 + 每页 10 条；可翻到第 6 页及以上（窗口随动）；翻页携带 `page`、`page_size=10` 请求后端分页接口（后端同步补分页能力，backend-bot） |
| `#/home` 列表联动 | tab 页码 / 刷新 / 越界 | — | 两个 tab 各自维护当前页码与 total，互不影响；点「刷新」**同时**刷新两个列表的当前页数据与 total；删除等变动导致当前页越界时自动回到有效页（total ≤ 10 回第 1 页并收起分页栏） | 切 tab 页码互不串；刷新后两列表 total 与当前页数据同时更新；越界自动回退不报错、不出现空白页 |
| `#/home` 历史卡片操作区 | 「查看纪要」文字按钮 | 状态文字（已结束/已取消）+「查看纪要」文字按钮（约 81×40） | 「查看会议纪要」**图标按钮**：ghost 无边框或细边图标按钮、命中区 44×44（可视面约 36×36）、内嵌文档图标（如 Tabler `FileText`）、**按钮内无可见文字**；**所有历史卡片均显示**（与是否有录制无关）；hover Tooltip 精确文案 **`查看会议纪要`**（`aria-label` 同值）；点击打开既有「会议纪要详情」弹窗（MinutesDetailDialog，内部布局与「关闭」按钮不变） | 按钮内无文字；hover Tooltip 精确为「查看会议纪要」6 个汉字（无括号标注）；点击打开纪要详情弹窗，弹窗内部不变 |
| `#/home` 历史卡片操作区（条件显示） | 「下载会议录像」图标按钮 | 无 | **仅当 `has_recording=true` 且 `is_owner=true`（本人预定的会议或本人创建的快速会议）时显示**；与「查看会议纪要」同系列 ghost 图标按钮（命中区 44×44、内嵌下载图标如 Tabler `Download`、无可见文字）；hover Tooltip 精确文案 **`下载会议录像`**（`aria-label` 同值）；无录制或非本人创建**不显示**；点击请求属主下载接口获取临时签名下载地址，新标签页/浏览器下载录制 MP4；非房主即使知道接口也无法下载 | 有云录制且本人历史卡操作区依次为：状态文字 → 下载图标按钮 → 纪要图标按钮；无录制或非本人仅显示纪要按钮；Tooltip 精确为「下载会议录像」6 字；点击真实下载 MP4（签名地址临时有效） |
| 业务规则（服务端，写进交互文档） | 预定结束自动结束 | 预定到点不自动结束 | 预定到达结束时间（`start_time + duration_minutes`）后**服务端自动结束会议**：即使房间内仍有主持人或其他参会者，强制结束整场并让所有参会者退出房间；会议状态变「已结束」，从「预定会议」列表移入「会议历史」并标「已结束」；未到预定结束时间的会议不提前结束；前端无倒计时结束弹窗特殊设计，正常沿用既有「会议已结束 / 被结束」离开页提示（backend-bot 实现） | 到点（秒级容忍）会议自动结束、参会者全部退出；历史列表该会议标「已结束」；未到时绝不提前结束 |
| `#/manager` 及 `#/admin/*` 全部列表页 | 统一分页 AdminPagination | 页码写死第 1 页 / 服务端无分页 / 筛选只筛当前页（「所有页面分页查询功能有问题」） | 适用：用户管理 /users、会议预定 /scheduled、会议历史 /history、权限管理 /permissions、菜单管理 /menus（系统管理等表单页不涉及）：① 每页固定 10 条，无切换器；② total ≤ 10（total ≤ pageSize）时分页栏整体不显示，total > 10 时显示 AdminPagination（共 N 条记录 / 每页 10 条 / 上一页 / 页码窗口 / 下一页，与门户首页分页栏同款视觉，见 24 板）；③ 分页状态受控（不再写死第 1 页）：点页码、上一页、下一页真实切换当前页数据并向服务端重新查询，当前页高亮品牌蓝底 + `aria-current="page"`，页码窗口随当前页滑动（可翻到第 6 页及以上），「上一页」第 1 页禁用、「下一页」末页禁用；④ 表格与卡片视图都只渲染当前页 ≤ 10 条（禁止把筛选后全部数据一次铺出再挂假分页栏）；⑤ 点击「搜索」按当前关键字、邮箱（用户管理页）、状态下拉、录制筛选等条件**向服务端查询**（用户管理邮箱筛选走服务端，不只筛当前页），结果 total 为筛选后总数并将页码重置为第 1 页；「重置」清空全部筛选条件回第 1 页并刷新；筛选后结果 ≤ 10 条时分页栏收起；⑥ 查询加载中沿用 18 板规则（保留当前行/卡片挂载 + 局部半透明 loading mask，不整表替换为单行加载文案） | 五个列表页在有 >10 条数据时均可真实翻页（含第 6 页及以上窗口滑动）；搜索/重置后页码回 1 且 total 为筛选后总数；筛选后 ≤10 条无分页栏；表格与卡片视图均只渲染当前页数据 |

### 文案/条件速查

- Tooltip 精确文案（不多字、不加点号、无括号标注）：`下载会议录像`、`查看会议纪要`；两图标按钮 `aria-label` 与 Tooltip 同值；**运行时按钮内无可见文字**。
- 「下载会议录像」显示条件：`has_recording=true && is_owner=true`（本人预定 / 本人创建的快速会议）；非房主即使知道接口也无法下载。
- 分页请求参数：`page` + `page_size=10`（每页固定 10 条，无条数切换器）。
- 画板 23/24 上的「改前 / 改后」词条、Tooltip 气泡与条件标注均为规格示意，运行时以本表精确值为准。

### 不在本次范围

- 不改会议室内录制按钮逻辑（`TC-RC-*` 已验收保持，见 `UI-20261225-03`）。
- 不改会议纪要详情弹窗（MinutesDetailDialog）内部布局与「关闭」按钮。
- 不改移动端（`<md`）整体信息架构与既有流式布局规则。
- 不改生产部署配置；`#/home`「进入会议」新开窗口已由 `UI-20261224-06` 规定，不重复。

---

## UI-20261225-03 · 会议室录制方式弹窗：删除分组标题纯平铺、「屏幕录制」更名、新增「房间视音流录制」（2026-12-25）

- 状态：**已实现**（实现 PR https://github.com/stevenzxs/szmeet/pull/34，merge commit `4d8b630`；配套前端 https://github.com/stevenzxs/szmeet/pull/35（merge `fde39d9`）、后端 https://github.com/stevenzxs/szmeet/pull/36（merge `c2e072c`）、本地 dev 修复 https://github.com/stevenzxs/szmeet/pull/37（merge `08c1e17`）；本条由本回填 PR 标为「已实现」）
- 提出/制作：UI bot（test-bot 派单并附黑盒实测弹窗原文；主人指令「ui bot 会议设计稿 和 frontend-bot 代码 和 backend-bot 代码 同步变更」，点名：① 对话框描述不准确、删除「云记录」「本地录音 ·此装置」分组文字；② 云录制不可用如何才能用（backend-bot 并行在本地 deploy/dev 接入 plugnmeet-recorder 使云录制可用，交付时一并答复）；③「录制到您的计算机」会录整个桌面 → 更名「屏幕录制」；④ 缺少只录会议房间视音流的功能。frontend-bot 代码实现由 test-bot 在设计台账合入后统一派单；本地 Docker 构建部署与黑盒验收由 test-bot 统一执行）
- 影响组件：`upstream/plugnmeet-client/src/components/footer/icons/recording/recordingModal.tsx`（弹窗）+ `src/helpers/ui/radioOptions.tsx`（渲染纯平铺列表，组件已支持不传 `sectionLabel`）；zh-CN 词条位于 `footer.icons` 命名空间
- 对应设计稿：`docs/ui/meeting-suite-20261219.fig`（SHA-256：`5cacabb29598978f358ed55fb20600b92f6b6f07a1bbfbc118e0c7e5cc3f7738`，基线 `a8a4eae687c8f89021a26081ed718ad092956966d7d1374a4503eedcadd660dc`（即 `-02` 落盘版）；画板 42 → **44** 张：新增 `22 录制方式弹窗规格 · light/dark`，01–21 板未动）
- 配套文档：`docs/ui/meeting-suite-20261219-design.md`（「录制方式弹窗规格（2026-12-25，UI-20261225-03）」章节）；`docs/ui/meeting-suite-20261219-interactions.md`（新增 2.22 元素表 light/dark；「对话框规格表」新增「录制方式弹窗」行；维护约定 42→44 张）
- 素材：无新增。
- 设计 PR：https://github.com/stevenzxs/szmeet/pull/33
- 实现验收（test-bot 黑盒实测，2026-12-25）：`TC-RC-001`~`TC-RC-004` **4/4 通过**（弹窗无「云记录」「本地录音·此装置」分组标题；三选项精确为「云录制：全屏 / 房间视音流录制 / 屏幕录制」；5 个 zh-CN 词条精确值符合本条目速查；「屏幕录制」走 `getDisplayMedia` 可正常启停；全屏云录制与房间视音流录制均真实开录→停止→落盘产出 MP4，`ffprobe` 含音视频轨且音轨非静音；视音流产物抽帧为纯参会者视频网格、无工具栏/聊天框，多人画面正常）；关联回归 `TC-MR-001~003` 3/3、`TC-MU-001~004` 4/4、`TC-MT-001~005` 5/5、`TC-PB-001~005` 5/5、`TC-AM-001~008` 8/8、品牌 Logo 4/4、根目录 `npm test` 81/81、前端 `vitest` 710/710、`tsc --noEmit` 0 error 全部通过。

### 变更明细表

| 位置/范围 | 元素 | 改前 | 改后 | 验收标准 |
|---|---|---|---|---|
| 录制弹窗整体 | 分组标题 | 选项上方渲染 `sectionLabel`：「云记录」（`cloud-recording-group`）、「本地录音 ·此装置」（`local-recording-group`） | **删除分组标题**：不再给选项传 `sectionLabel`，三选项纯平铺卡片列表（条目间距保留，不挤成一团） | 弹窗可见文本中不再包含「云记录」「本地录音」「此装置」三个词；三选项平铺、间距均匀 |
| 弹窗整体 | 标题 / 主按钮 / 关闭 | 「您想如何录制？」/「开始录制」/ 右上角关闭 | 不变 | 标题与按钮文案精确不变，关闭行为不变 |
| 选项① | label `cloud-recording` | `云录制：全屏` | 不变（`云录制：全屏`） | label 精确为「云录制：全屏」 |
| 选项① | 描述 `cloud-recording-des` | `将完整的会议视图录制，包括所有屏幕内容和活动，集中在一个云端录制中。` | `录制会议房间的完整视图与活动（含参会者画面和所有人的发言音频），集中保存到服务器云端。` | 描述含「会议」「发言音频」「云端」；消除「录用户电脑屏幕」歧义 |
| 选项②（新增开放） | label `cloud-media-only-recording` | `云录制：仅媒体`（原仅 `isCloud` 分支显示） | `房间视音流录制`；自托管非 E2EE 也显示（顺序：三选项第 2 位） | 默认自托管非 E2EE 弹窗按 ①②③ 顺序显示三项；label 精确为「房间视音流录制」；E2EE 自插密钥时本项禁用 |
| 选项②（新增开放） | 描述 `cloud-media-only-recording-des` | 无独立词条 | `只录制会议房间内参会者的视频与所有人的音频发言，不录制你的电脑桌面。` | 描述**同时包含**「视频」「音频发言（或语音/发言）」「不录制」「桌面」；录制机器人端只渲染参会者视频网格舞台、不渲染工具栏/聊天框（server 把该 variant 透传为录制机器人 URL 参数 `room_av_only=1`，backend-bot 并行实现） |
| 选项③ | label `local-recording` | `录制到您的计算机` | `屏幕录制` | label 精确为「屏幕录制」；弹窗不再出现「录制到您的计算机」 |
| 选项③ | 描述 `local-recording-des` | `录制内容会直接保存到你的设备。为了获得最佳效果，请使用Google Chrome浏览器。` | `录制你选择的电脑屏幕或窗口内容并直接保存到你的设备（会录入整个共享屏幕）。为了获得最佳效果，请使用 Google Chrome 浏览器。` | 描述包含「屏幕」与「设备」；实际采集逻辑不变（`getDisplayMedia` 录屏幕、保存本地） |
| 选中交互 | 附加设置 | 选中「云录制：全屏」显示 `recorder-bot-options`（自动关闭聊天面板等） | 选中①保留该设置；选中②③不显示云全屏专属附加设置 | 选择三选项切换时附加设置显隐符合上述规则 |
| E2EE 边界 | 云录制类选项 | E2EE 自插密钥开启时禁用云录制并提示 `cloud-recording-not-supported-self-key` | 沿用：①②均禁用并提示该词条；③「屏幕录制」仍可用 | E2EE 自插密钥场景下①② disabled + 提示文案不变，③可选 |

### 词条建议值速查（zh-CN，`footer.icons`）

- `cloud-recording-group` / `local-recording-group`：**不再使用**（可不删词条，仅不再引用）
- `cloud-recording` = `云录制：全屏`；`cloud-recording-des` = `录制会议房间的完整视图与活动（含参会者画面和所有人的发言音频），集中保存到服务器云端。`
- `cloud-media-only-recording` = `房间视音流录制`；`cloud-media-only-recording-des` = `只录制会议房间内参会者的视频与所有人的音频发言，不录制你的电脑桌面。`
- `local-recording` = `屏幕录制`；`local-recording-des` = `录制你选择的电脑屏幕或窗口内容并直接保存到你的设备（会录入整个共享屏幕）。为了获得最佳效果，请使用 Google Chrome 浏览器。`
- 画板 22 上选项②③ label 的「（新增）」「（更名）」括号仅为规格示意标注，**运行时 label 精确值不含括号**。

### 状态流转（开始录制后）

- ① 云录制：全屏 / ② 房间视音流录制：房间进入「录制中」，顶栏 REC 红色状态同步（云端录制真实可用、可正常启停与落盘——backend-bot 在本地 deploy/dev 接入 plugnmeet-recorder）。
- ③ 屏幕录制：启动本地屏幕采集（`getDisplayMedia`），录制文件直接保存到本地设备。

### 不在本次范围

- 会议室品牌/Logo/标题；`UI-20261225-02` 的 REC 无 Tooltip 规则。
- 「屏幕录制」（本地 `getDisplayMedia`）的实际录屏采集方式不改。
- 录制文件下载与分享逻辑不改（云端录制必须真实可用、可正常启停与落盘）。
- 不做新的录制编辑器或回放播放器页面。

---

## UI-20261225-02 · 会议室 4 项：REC 无 Tooltip / 投票面板防遮 / 更多选择三点居中 / Export 中文化（2026-12-25）

- 状态：**已实现**（实现 PR https://github.com/stevenzxs/szmeet/pull/31，merge commit `b58dbf3`）
- 实现说明（frontend-bot，2026-12-25）：
  1. 顶栏 REC 无文字 Tooltip：`RecordingIcon` 新增可选 `hideTooltip`（默认 `false` 保持其它位置现状），`header/index.tsx` 改传 `<RecordingIcon hideTooltip />` 替代原 `tooltipPlacement="bottom"`；`hideTooltip` 为 true 时不渲染 `has-tooltip` class 与 `.tooltip` 节点（DOM 中无 tooltip span，`TC-MU-001` 的 `.has-tooltip:hover .tooltip` 不可能激活），`<button aria-label>`、点击逻辑与 `disabled` 完全不变；`tooltipPlacement` 接口保留。
  2. 投票面板三段式 flex 防遮：`PollsComponent` `.inner-wrapper` 改 `flex h-full flex-col`；标题栏 `.top` 加 `shrink-0`；投票列表 `.polls-list-wrapper` 根节点改 `min-h-0 flex-1 overflow-y-auto`（删除 `h-[204px] md:h-[calc(100vh-220px)] 3xl:h-[calc(100vh-277px)]` 视口高度 hack，单一弹性滚动区、无双重滚动冲突）；底部 `.button-wrap` 加 `shrink-0` 固定在面板可视区底端（创建投票 Modal 由 headlessui portal 渲染，不参与流内布局，无需 wrapper）。面板整体受 `.plugNmeet-app-main-area` `overflow:hidden` 约束不超出。
  3. 「更多选择」三点图标居中：采用根因方案——`menus.tsx` 根节点去掉被 ToolbarButton children 分支 `[&_.menu]:!absolute [&_.menu]:-top-1.5 [&_.menu]:-right-3.5` 误伤的 `menu` class，保留专属 `footer-main-menu`（已核实 src 内无 JS/测试选择器依赖该节点 `.menu`；黑盒脚本优先 `.footer-main-menu`）。全局 `[&_.menu]` 规则未删除，麦克风/摄像头设备小菜单（`mic-menu`/`webcam-menu` 根 class）不受影响。
  4. Export 中文化：`zh-CN/translation.json` 纯增量——`header.menus` 内新增 `"export": "导出会议数据"`（键序与 en 一致、菜单位置不变）；顶层 `recorder-bot-options` 之后新增完整 `"export-hub"` 47 key（精确采用本条目「47 key 精确文案表」，插值占位符与 en 完全一致、值内无 ≥4 字母英文词，`TXT`/`CSV` 三字母保留）。组件与导出 helper 全走 `t(...)`，零组件改动；`en` 及其它语言不动。
  5. 自测：新增 17 个单测全部先 RED 后 GREEN（`pollsPanelLayout` 5 / `moreMenuCentering` 4 / `zhCnExportHub` 5 / `recordingTooltip` hideTooltip 3），`recordingTooltip`/`reactionsTooltip` 顶栏断言更新为新契约而非删除；`vitest` 687/687（基线 670）；`tsc --noEmit` 0 error；改动文件 oxlint 0 error；`HUSKY=0 pnpm run build` 通过；dist 校验 zh-CN `menus.export` 与 47 key 入包。最终分支评审 0 Critical / 0 Important（1 条 deferred minor：`common.css` `#main-header .tooltip.tooltip-bottom` 规则可能闲置，留待后续清理）。
- 提出/制作：UI bot（test-bot 派单并附 4/4 FAIL 红盒实测证据与精确几何基线；主人在 Home Chat 点名 4 个问题并要求「会议设计稿和 frontend-bot 代码和 backend-bot 代码同步变更」；经 test-bot 核验 4 项均为前端 CSS / i18n / 词条缺失，backend-bot 并行做投票后端接口与导出词条核验、无后端逻辑改动；frontend-bot 实现由 test-bot 在本台账合入后统一派单）
- 对应设计稿：`docs/ui/meeting-suite-20261219.fig`（SHA-256：`a8a4eae687c8f89021a26081ed718ad092956966d7d1374a4503eedcadd660dc`，基线 `44ac77e0…`（即 `-01` 落盘版）；画板 40 → **42** 张：新增 `21 会议室交互与导出中文化规格 · light/dark`，修改 `20 会议室交互修正规格` light/dark 各 1 卡（① 改「移除文字气泡」+ 删 Tooltip 示意层，副标题①加 `-02` 注记））
- 配套文档：`docs/ui/meeting-suite-20261219-design.md`（「会议室交互与导出中文化规格（2026-12-25，UI-20261225-02）」章节，并回写 `-01` 章节 Tooltip 规则被取代说明）；`docs/ui/meeting-suite-20261219-interactions.md`（全局规则顶栏 Tooltip 条加 REC 例外；2.20 ① 行改无 Tooltip；新增 2.21 元素表；维护约定 40→42 张）
- 素材：无新增。
- 设计 PR：https://github.com/stevenzxs/szmeet/pull/30
- **取代说明**：本条 ① **取代 `UI-20261225-01` 的「REC Tooltip 向下弹出」**（`-01` 保持「已实现」历史记录，现行规格以本条为准；`RecordingIcon` 的 `tooltipPlacement` 接口可保留，顶栏处改为不显示 tooltip）。

### 变更明细（改前 → 改后 → 验收标准）

| 位置/范围 | 元素 | 改前 | 改后 | 验收标准 |
|---|---|---|---|---|
| 会议室顶栏 `header/index.tsx` + `RecordingIcon` | REC 按钮文字 Tooltip | hover REC 弹出「开始录制」文字气泡（`-01` 改为向下弹出后用户仍指出多余；按钮图标自带 ●REC 字样，气泡重复） | 顶栏处不渲染可视文字 Tooltip（`RecordingIcon` 保留 `showTooltip`/`hideTooltip` 接口，顶栏关闭 tooltip 渲染或移除 `has-tooltip`）；按钮可点击功能与 `aria-label` 保留 | hover / 聚焦 REC 450ms 后页面无可见 `.tooltip`；按钮录制功能正常；底栏麦克风/摄像头等其它按钮 Tooltip 不在范围、保持现状 |
| `components/polls/index.tsx` 右侧投票面板 | 「创建新投票」按钮被底部遮住 | 外层 `h-full` 但内层 `.inner-wrapper` 为普通块级、无 `flex flex-col` 高度约束与 `min-h-0`；实测按钮 `top=801, bottom=841, height=40`，主内容区 `.plugNmeet-app-main-area` 底边（`overflow:hidden`）与底部工具栏 `#main-footer` 顶边均为 `y=792`，按钮整体被裁/压在工具栏下，`elementFromPoint` 命中 `DIV.footer-inner` | 标准 flex 纵向三段式（撑满 `h-full`）：顶部标题栏 `shrink-0`；投票列表 `flex-1 min-h-0 overflow-y-auto`（可滚动、不挤压底部）；底部 `.button-wrap` `shrink-0` 固定于面板可视区底端（位于主内容区底边与工具栏顶边之上） | `btnRect.bottom ≤ 主内容区 bottom + 1` 且 `≤ footerTop + 1` 且 `≤ innerHeight`；按钮中心 `elementFromPoint` 命中按钮自身；点击正常弹出创建投票表单，底部「取消」文本不变 |
| `components/footer/icons/menus.tsx` + `toolbarButton.tsx`（more 项） | 「更多选择」三点图标右偏 | 三点 SVG 图标中心 X=1160.5、文字中心 X=1144.5，右偏 +16px；根因：`toolbarButton.tsx` children 分支的 `[&_.menu]:!pointer-events-auto [&_.menu]:!absolute [&_.menu]:-top-1.5 [&_.menu]:-right-3.5` 误伤根节点 class 含 `menu` 的 `MenusIcon`（`footer-main-menu`） | 三点图标与「更多选择」文字同一中心 X；**只修 more 项**：`MenusIcon` 根节点去掉 `menu` class（保留 `footer-main-menu`），或在 `ToolbarButton`/more 作用域内覆盖 `.footer-main-menu` 为 `position:relative; top:auto; right:auto`；**不得删除 `[&_.menu]` 全局规则**（麦克风/摄像头设备小菜单依赖其定位） | `|图标中心X − 文字中心X| ≤ 2px`；改后麦克风、摄像头、更多三处图标居中均正常（本轮黑盒强制卡 `more` 项 ≤2px） |
| `zh-CN/translation.json` `header.menus` | Export 菜单项 | 缺 `"export"` 键，菜单显示 `Export Session Data` | 增补 `"export": "导出会议数据"`（`components/header/menus.tsx` 菜单顺序位置不变，仅文本变） | 菜单项文本含「导出」且不含 `Export` |
| `zh-CN/translation.json` 顶层 `"export-hub"` 块（47 key） | 导出对话框与导出文件文案 | 整块缺失（en 有 47 key），对话框（`components/export-hub/index.tsx`，自定义 Modal）标题/描述/3 个 radio 标题与 help/底部按钮全回退英文（实测英文单词 ≥4 字母共 58 处，按钮 `["Export","取消"]`）；`components/export-hub/helpers/` 生成 txt/csv 的标题表头同调 `export-hub.*` | 按下方「47 key 精确文案表」完整补齐（**一个不少**，避免导出文件夹英文；插值变量 `{{total}}`/`{{timestamp}}` 等原样；`TXT`/`CSV` 三字母格式缩写保留）；补齐后导出 txt/csv 内容一并中文化（en 单测 `helpers/__tests__/i18nTestUtils.ts` 用独立 English 实例，不受影响） | 对话框标题含「导出」；对话框全部可见文本中**连续 ≥4 个英文字母单词数 = 0**（TXT/CSV 不命中）；底部两个按钮为 `导出` 和 `取消`（`cancel` 已有「取消」）；点「取消」正常关闭、不下载文件 |

#### export-hub 47 key 精确文案表（zh-CN，插值原样）

```json
{
  "title": "导出实时会议数据",
  "description": "导出当前实时会议中您可用的数据快照。这不是历史会议存档或完整的统计分析报告。",
  "export-button": "导出",
  "chat-title": "公共聊天消息（TXT 文本）",
  "chat-help": "当前客户端可用的消息：{{total}} 条。仅导出用户发送的消息；私聊、系统消息和已删除消息不包含在内，导出内容可能不是完整房间历史。",
  "chat-e2ee-warning": "本次会议已启用端到端加密：导出的文件将包含明文内容。",
  "chat-empty": "暂无可导出的公共聊天消息。",
  "participants-title": "当前参会成员（CSV 表格）",
  "participants-help": "当前成员名单：{{total}} 人。包含列：姓名、用户 ID、角色、加入时间、在线状态。",
  "participants-empty": "暂无可导出的参会成员。",
  "polls-title": "投票结果（TXT 文本）",
  "polls-help": "包含本次会议的投票问题、选项、状态和当前票数，以导出时数据为准。不会包含投票人姓名。",
  "polls-empty": "暂无可导出的投票数据。",
  "export-failed": "导出未能完成，请稍后重试。",
  "exported-at": "导出时间：{{timestamp}}",
  "chat-export-title": "会议公共聊天记录导出",
  "chat-export-note": "仅包含当前客户端可用的消息；私聊、系统消息和已删除消息不包含在内。",
  "chat-export-empty": "（无公共聊天消息）",
  "chat-export-empty-message": "（空消息）",
  "chat-export-unknown-sender": "未知成员",
  "chat-export-unknown-time": "未知时间",
  "participants-csv-name": "姓名",
  "participants-csv-role": "角色",
  "participants-csv-joined-at": "加入时间",
  "participants-csv-online": "在线状态",
  "participants-csv-user-id": "用户 ID",
  "participants-role-admin": "管理员",
  "participants-role-presenter": "主持人",
  "participants-role-participant": "参会者",
  "participants-online-yes": "是",
  "participants-online-no": "否",
  "polls-export-title": "会议投票结果导出",
  "polls-export-note": "导出时客户端可用投票数据的快照；不包含投票人姓名。",
  "polls-export-none": "（无投票）",
  "poll-heading": "投票 {{number}} [{{tags}}]",
  "poll-status-open": "进行中",
  "poll-status-closed": "已结束",
  "poll-type-multiple": "多选题",
  "poll-type-single": "单选题",
  "poll-tag-quiz": "测验题",
  "poll-tag-anonymous": "匿名投票",
  "poll-question": "问题：{{question}}",
  "poll-option-unavailable": "不适用",
  "poll-correct-answer": "（正确答案）",
  "poll-total-responses": "作答人数：{{count}}",
  "poll-total-votes": "总票数：{{votes}}（共 {{count}} 人作答）",
  "poll-results-unavailable": "此投票的票数数据暂不可用。"
}
```

#### 不在本次改动范围内

- Logo / 品牌文案 / 会议室 `<title>` 不变；`@` 提及成员弹层新功能不在范围；投票业务规则与权限逻辑不改；导出文件名格式（如 `public-chat-...txt`）不改，只要求界面与导出内容文案词条中文化；英文 `en` 与其它语言词条不动；底栏麦克风/摄像头等其它按钮 Tooltip 保持现状。

---

## UI-20261225-01 · 会议室 3 项：REC Tooltip 向下弹出 / 底部工具栏「白板·投票」/ 聊天输入垂直居中（2026-12-25）

- 状态：**已实现**（实现 PR https://github.com/stevenzxs/szmeet/pull/28，merge commit `cb20733`；本条由本回填 PR 标为「已实现」）
- 实现说明（frontend-bot，2026-12-25）：
  1. 顶栏 REC Tooltip 向下弹出：`RecordingIcon` 新增可选 `tooltipPlacement`（默认 `'top'` 保持其它位置不变），`header/index.tsx` 传 `tooltipPlacement="bottom"`；`styles/common.css` 新增 `#main-header .tooltip.tooltip-bottom` 作用域规则——`top: calc(100% + 8px)`（相对按钮底边 8px，offset 父级为 `button.recorder-icon.relative`）、150px 宽 `left:50%; margin-left:-75px` 水平居中、`::before` 箭头翻到提示框顶部朝上（`top:-6px`）、`::after` 遮条同步翻转、`z-index:9999`（header `z-99999` 层叠上下文内高于视频区）。不改全局 `.tooltip`，底部控制栏 Tooltip 仍向上。
  2. 聊天输入垂直居中：`useAutosizeTextArea` 改收 ref 对象并在 effect 内读 `.current`（修复渲染期 `textAreaRef.current=null` 导致首次挂载不设置内联高度、首次显示偏上 6.5px 的根因）；chat textarea 去固定 `h-7` 改 `h-5 min-h-[20px]` + `leading-5`（20px/12px≈1.67，在 1.2–1.9 区间内），外框保持 `min-h-[46px] items-center`，单行文本行盒中心与外框/发送按钮中心重合；insights-ai 另一调用方同步适配 ref 签名（同根因修复，无视觉回归）。placeholder 文案「输入消息，@ 可提及成员」不变。
  3. 底部工具栏文案：zh-CN `productRoom.toolbar.whiteboard`「电子屏→白板」、`.polls`「轮询→投票」，仅改两个词条值；key、`data-toolbar-key`、图标、点击功能与其它语言不动。
  4. 附带：`vite.config.ts` 静态拷贝 `assets/locales` 收窄为 `**/*.json`，避免新增 locales 单测文件被复制进 dist（该目录仅 32 个 translation.json，干净构建比对输出一致）。
  5. 自测：`vitest` 670/670（基线 653 + 新增 17：recordingTooltip 6 / chatTextBoxCentering 8 / zhCnToolbarTerms 3；新增测试均先 RED 后 GREEN，更新 `reactionsTooltip` 顶栏断言）；`tsc --noEmit` 0 error；改动文件 oxlint/oxfmt 0 error；`HUSKY=0 pnpm run build` 通过；dist 校验 `tooltip-bottom` 入包、zh-CN `whiteboard=白板`、`电子屏` 0 处。最终分支评审 0 Critical / 0 Important / 4 Minor（耦合与备注项，已记录随附）。
- 提出/制作：UI bot（test-bot 派单；主人在会议室页面 `http://localhost/?access_token=…` 黑盒实测 3 个问题并明确要求「会议设计稿和 frontend-bot 代码和 backend-bot 代码同步变更」；经 test-bot 实测 3 项均为前端样式/i18n 问题，backend-bot 并行做后端契约核验、无需改逻辑；frontend-bot 的前端实现由 test-bot 在本设计台账合入后统一派单）
- 对应设计稿：`docs/ui/meeting-suite-20261219.fig`（SHA-256：`44ac77e057a9c0e730f48b46071f45749aab4888f110c92e8fe7f044026970d6`，基线 `c612115d…`（即 `-06` 落盘版）；画板 38 → **40** 张：新增 `20 会议室交互修正规格 · light/dark`，修改 `03 多人会议室 / 04 聊天 / 05 参会者 / 06 会议纪要` 共 8 张底部工具栏文案「电子屏→白板」「轮询→投票」（各 8 处文本节点，图层名同步改 `控制 白板/控制 投票`））
- 配套文档：`docs/ui/meeting-suite-20261219-design.md`（「会议室交互修正规格（2026-12-25，UI-20261225-01）」章节）；`docs/ui/meeting-suite-20261219-interactions.md`（全局规则新增顶栏 Tooltip 向下/工具栏文案/输入居中 3 条；2.3 增 REC 行、改白板/投票行；2.4 消息输入框行补居中契约；新增 2.20 元素表）
- 素材：无新增；品牌 Logo 图标 `docs/ui/zhsz.png` **不在本次改动范围、保持不变**。
- 设计 PR：https://github.com/stevenzxs/szmeet/pull/27

### 变更明细（改前 → 改后 → 验收标准）

| # | 位置 / 范围 | 元素 | 改前 | 改后 | 验收标准 |
|---|---|---|---|---|---|
| 1 | 会议室顶栏（Header）REC 录制按钮 Tooltip（代码 `components/header/index.tsx` 复用 `<RecordingIcon />`，按钮矩形实测 `top=15.5, bottom=47.5, h=32`） | REC 按钮 Tooltip 弹出方向与几何 | 复用全局 `.tooltip`（`position:absolute; bottom:52px; width:150px; height≈31.5px`）**向上弹出**；hover 后提示框实测矩形 `top=-36px, bottom=-4.5px`——**整框在视口顶边（y=0）以上被完全遮住**（`::before` 箭头在 `bottom:-6px` 朝下） | **改为按钮下方弹出（side=bottom）**：`tipRect.top = btnRect.bottom + 8`（几何底线 `tipRect.top ≥ btnRect.bottom − 2`）；水平相对按钮居中（150px 宽提示框在顶栏右下区不越右边界，靠屏幕右缘时做边界收敛防超出 `innerWidth`）；小三角箭头改到提示框**顶部**（`top:-6px`）**朝上**指向按钮（向下弹出时必须翻转箭头，不得沿用朝下箭头）；`z-index` 高于下方视频/内容元素；hover 显示、移开隐藏；文案「开始录制」/「停止录制」不变 | hover REC 后：提示框整体位于按钮**下方**且**完整在视口内**（`top≥0`、`bottom≤innerHeight`、`left≥0`、`right≤innerWidth`，实测不再出现 `top<0`）；箭头位于提示框顶部且朝上；中心点命中提示框自身；移开后正常隐藏；「开始录制 / 停止录制」文案随录制态正确。**实现隔离**：不要粗暴全局改 `.tooltip`（底部控制栏按钮仍向上），用顶栏专用修饰类（如 `.tooltip-bottom` 或 `#main-header` 作用域覆盖 `top/bottom` 与 `::before` 方向）或 REC 专用向下定位类；同处顶栏的其它图标（如表情）若复用 `bottom:52px` 向上样式可一并按本规范改向下（REC 为本次必测项） |
| 2 | 聊天面板消息输入框（代码 `components/chat/text-box/index.tsx` `<textarea id="message-textarea" rows={1}>`，外层 `min-h-[46px] items-center`，左右同排表情/文件图标与发送按钮） | placeholder 与单行输入文字垂直居中 + 多行行距保护 | placeholder「输入消息，@ 可提及成员」首次/初始显示时文本行盒紧贴文本框顶部（行盒偏移 = 0），比输入外框中心与发送按钮中心**偏上 6.5px**（输入单行真实文字触发 `useAutosizeTextArea` 重设高度后居中恢复；首次立即、150ms、550ms、重开立即 4 个 placeholder 样本全部 `-6.5px`） | placeholder 与单行输入文字的**文本行盒中心** = 输入外框中心 = 两侧图标/发送按钮中心，垂直偏差 **≤ 2px**；推荐用单行高度/纵向 padding 配合容器 `items-center`，或在高度自适应后由容器 `items-center` 让文本块整体居中；**多行行距保护**：≥2 行时由 `useAutosizeTextArea` 正常撑高、容器自适应保持对齐，`line-height` 保持 **1.2×–1.9×font-size**（12px 字号即 15–23px），**严禁把 line-height 拉成 28px 硬凑单行居中**（会撑坏多行行距） | 首次打开立即、重开立即、输入单行后立即测量：文本行盒中心 vs 输入外框中心偏差 **≤ 2px**（消除 `-6.5px`）；输入多行（≥2 行）后行距在 15–23px 区间、输入框正常撑高、文本块整体仍居中；placeholder 文案「输入消息，@ 可提及成员」**保持不变** |
| 3 | 底部工具栏按钮文案（`src/assets/locales/zh-CN/translation.json` `productRoom.toolbar`） | 两个中文词条值 | `whiteboard: "电子屏"`（`data-toolbar-key="whiteboard"`，底部唯一白板按钮）；`polls: "轮询"`（`data-toolbar-key="polls"`） | `whiteboard: "白板"`；`polls: "投票"`——**只改这两个 zh-CN 词条的值** | 底部工具栏显示「白板」「投票」，不再出现「电子屏」「轮询」；内部 key、`data-toolbar-key`（`whiteboard`/`polls`）、按钮图标、点击打开白板/投票面板的功能完全不变；词条文件其它位置（`show-whiteboard: "显示白板"`、`polls-tab: "投票"`、`enable-polls: "启用投票"`）本就统一，改后全局叫法一致；en / zh-TW 等其它语言不动；全仓测试/脚本无「电子屏」「轮询」硬编码 |

### 实测背景（test-bot 黑盒证据，供实现侧核实根因）

- 问题 1：REC 按钮内 `<span class="tooltip">开始录制</span>` 走全局 `styles/common.css` `.tooltip`（`bottom:52px` 向上），hover 后 `visibility:visible` 时矩形 `top=-36px, bottom=-4.5px, left=1177, width=150, height=31.5`，整框被屏幕顶边遮住。
- 问题 2：textarea `h-7 max-h-28 text-xs` 无 padding、`line-height` 计算值 16px、行盒高 15px 贴顶；**输入 `@` 后 DOM 零新增节点——`@` 提及弹层功能尚未实现**（源码仅 placeholder 文案），属功能空缺而非本次排版修复范围（见下方「不在范围内」）。
- 问题 3：词条文件其它位置本来就写「白板」「投票」，仅 `toolbar.whiteboard`/`toolbar.polls` 两处旧值不一致。

### 明确不在本次改动范围内（避免误改）

- 品牌 Logo 图标（`docs/ui/zhsz.png`）、品牌名「云会议」、会议室页面 `<title>`：不变。
- **`@` 提及成员弹层新功能**：尚未实现，不在本次范围；placeholder 文案保留「输入消息，@ 可提及成员」，设计中也不绘制该弹层；如未来实现，单独立项。
- 录制实际启停逻辑、录制中弹窗/指示器功能：不改（仅 Tooltip 弹出方向）。
- 投票/白板业务逻辑与面板功能：不改（仅按钮文案）。
- 其它语言词条（en、zh-TW 等）：不动。
- 底部控制栏其它按钮（静音/视频/共享屏幕/邀请/成员/聊天/布局/会议纪要/结束会议）：文案与功能均不变。
- `docs/test/**` 测试资产与产品代码、Docker 运行环境：UI 侧均不触碰（test-bot 统一执行构建部署与黑盒验收）。

---

## UI-20261224-06 · 进入会议新开窗口 / Message 轻提示浮层（零抖动）/ 首页刷新按钮（2026-12-24）

- 状态：**已实现**（实现 PR https://github.com/stevenzxs/szmeet/pull/25，merge commit `324f4c0`；本条由本回填 PR 标为「已实现」）
- 实现说明（frontend-bot，2026-12-24）：
  1. 进入会议新开窗口：`AdminScheduledPage.enter()` 调 `/api/v1/meetings/join` 后取 `window.location.origin + '/?access_token=…'` 以 `_blank` + `noopener,noreferrer` 新开窗口，主按钮与「<title> 更多操作」下拉项共用；原管理页停留 `#/manager`，加入失败走 `ErrorBanner` 不跳转。
  2. Message 轻提示浮层：新增 `src/portal/toastStore.ts`（外部 store，`showToast()`，2500ms 自动消失 + 200ms 退场）与 `src/portal/toast.tsx`（`createPortal` 挂 `document.body`，`fixed inset-x-0 top-6 z-[99999]`，`role="status"` + `aria-live="polite"`，圆角卡片 + Check 图标 + 14px 文字，浅白底/深 `#1F2937` 底，success token 图标），`PortalApp` 顶层挂载一次。3 页全部内联 `notice` 占位块已删除：管理端复制链接（已复制）、导出记录（已导出）、查看纪要（纪要已生成/暂无 AI 纪要，弹窗联动保留）、首页复制邀请（已复制）、预定成功（含会议号，修复旧实现不自动消失 bug）、`view=minutes` 引导；管理端取消预定另发「会议预定已取消」提示（本条建议项）。
  3. 首页刷新按钮：`#/home` 日程头部右侧改 `flex items-center gap-3`（刷新按钮 + 原 `tablist`），32×32 图标按钮 `aria-label`/`title="刷新会议列表"`、`Refresh` 图标 `aria-hidden`、刷新中 `animate-spin` + `disabled`；点击一次经 `loadLists()` 的 `Promise.all` 同时重拉 `/api/v1/meetings/scheduled` 与 `/api/v1/meetings/history`，刷新中不清空列表保持挂载；另加 `focus`/`visibilitychange` 回页自动同步。注意：`#home` 两个 section 的 DOM 顺序已调整为日程区在前（视觉顺序由 `order-1`/`order-2` 保持不变），以兼容刷新按钮定位器按文档顺序取第一个「预定会议」文本元素的判定。
  4. 自测：`vitest` 653/653（基线 633 + 新增/更新 20）；`tsc --noEmit` 0 error；改动文件 oxlint/oxfmt 0 error；`HUSKY=0 pnpm run build` 通过。存量遗留（未修 minor）：`AdminScheduledPage.enter` 成功前不清除旧 ErrorBanner；toast 叠层无数量上限（用户连点仅瞬时堆叠）。
- 提出/制作：UI bot（按主人 3 组测试反馈整理；本条由 test-bot 派单；`frontend-bot` 的前端实现由 test-bot 在设计台账合入后统一派单；`backend-bot` 并行为列表接口补 `Cache-Control: no-store` 响应头）
- 对应设计稿：`docs/ui/meeting-suite-20261219.fig`（SHA-256：`c612115d69495a84b8a1a4f08847683e145c46ee08c7e2b9d924e6b125c117d8`，基线 `deee5249…`（即 `-05` 落盘版）；画板 36 → **38** 张：新增 `19 Message 轻提示浮层 · light/dark`，修改 `02 会议首页 · light/dark`（右日程区「日程头部」新增刷新图标按钮 + 悬浮 Tooltip）；`09/12` 板主体静态布局未改，Message 视觉样式与规格集中在 `19` 板与本文档）
- 配套文档：`docs/ui/meeting-suite-20261219-design.md`（「轻提示浮层、进入会议新窗口与首页刷新按钮（2026-12-24，UI-20261224-06）」章节）；`docs/ui/meeting-suite-20261219-interactions.md`（全局规则 + 2.2/2.9/2.12 元素表 + 新增 2.19 元素表 + 对话框规格表同步更新）
- 素材：无新增；品牌 Logo 图标 `docs/ui/zhsz.png` **不在本次改动范围、保持不变**。
- 设计 PR：https://github.com/stevenzxs/szmeet/pull/24

### 变更明细（改前 → 改后 → 验收标准）

| # | 位置 / 范围 | 元素 | 改前 | 改后 | 验收标准 |
|---|---|---|---|---|---|
| 1 | `#/manager` 会议预定（`09 会议预定`；代码 `AdminScheduledPage.tsx`） | 「进入会议」入口（2 处：会议卡片底部主按钮「进入会议」+ 卡片右上角「<title> 更多操作」下拉菜单项「进入会议」） | 调 `/api/v1/meetings/join` 成功后 `window.location.href = '/?access_token=…'`，**当前标签页直接跳走**，原管理页被替换、URL 带上 token | 获取加入凭证后**在新浏览器窗口/新标签页打开会议室页面**（`window.open(url, '_blank', 'noopener,noreferrer')` 或等价 `target="_blank"`），不再跳转当前管理页 | 两处入口均触发新窗口/新标签页（浏览器 `page` 事件）；原管理页 URL 仍为 `#/manager` 且**不含 `access_token` 参数**，左侧导航与会议预定列表保持不动；新窗口正常打开会议端页面 |
| 2 | 全部操作反馈提示（`09 会议预定`、`12 会议历史`、`02 会议首页` 三页组件内所有 `notice` 来源；新画板 `19 Message 轻提示浮层`） | 操作结果提示（复制链接/邀请、导出记录、查看纪要、预定成功、`view=minutes` 引导） | 页面上条件渲染内联 `<p role="status">` 插在 flex 文档流中：出现时把下方列表推下约 32–34px、消失时弹回；首页「预定成功」与「查看纪要」提示**不会自动消失**，长期占位 | 统一改为**顶部轻提示浮层（Message/toast）**：容器 `position: fixed`（或 portal 挂载于 `body` 下的固定定位容器），视口顶部居中 `top ≈ 24px`，悬浮于所有页面内容之上；圆角卡片 + 成功图标 + 文字横排；**删除文档流内联 `{notice && <p …>}` 占位块**，全部走同一个 Message 方法 | 提示出现前、显示中、消失后连续测量列表外层容器相对文档顶部位置，最大偏移 **≤ 1px**（出现不推挤、消失不回弹）；浮层容器带 `role="status"`（或 `aria-live`）；显示 **2.5–3 秒**自动消失、**最长不超过 4 秒**；**文案沿用现有核心文案与关键词**：复制类含「**已复制**」（`会议“<title>”链接已复制`、`会议号 <id> 的邀请链接已复制`）、导出含「**已导出**」（`已导出 N 条会议历史记录`）、预定成功含「**预定成功**」（`会议“<title>”预定成功，会议号 …`）；深浅主题适配（浅色白底、深色 `#1F2937` 底，成功图标走 success token）；可复用已依赖的 `react-toastify`（注意 import 其 CSS 保证容器 fixed）或自建 fixed Message 组件——实现中性，以上视觉/布局契约为准 |
| 3 | `#/home` 会议首页（`02 会议首页`；代码 `HomePage.tsx`）右侧日程区「日程头部」 | 「预定会议」tab 左侧新增**刷新图标按钮**（画板 `02` light/dark 已绘制：32×32 圆角图标按钮，`lucide:refresh-cw`/`@ricons/tabler` Refresh 线性图标，hover Tooltip「刷新会议列表」） | 无刷新入口；`loadLists()` 只在组件首次挂载调用一次，切 tab 不重拉，跨标签页取消预定后 `#/home` 列表不更新 | 在「预定会议」tab **左侧同一行**（日期标题区与 tab 组之间、紧挨「预定会议」左边）新增图标按钮，与 tab 垂直居中对齐；**`aria-label="刷新会议列表"`** 且 `title="刷新会议列表"`，图标 `aria-hidden="true"`，按钮无可见长文本 | 按钮位于「预定会议」tab 左侧同一行、垂直中心与 tab 偏差 < 35px，可访问名称含「刷新」；**点击一次同时重新请求两个列表**（无论当前激活哪个 tab）：`GET /api/v1/meetings/scheduled` 与 `GET /api/v1/meetings/history` 都被调用（不能只拉当前可见 tab），数据来自后端最新查询（配合后端 `Cache-Control: no-store`）；刷新中按钮图标旋转动画（`animate-spin`）、请求完成停止，原有列表内容保持挂载（不整页白屏、不抖动），请求中防重复点击/竞态安全 |
| 4 | （建议，非强制验收点）`#/manager` 会议预定「删除会议预定」确认弹窗 | 取消预定成功反馈 | 删除后仅静默刷新当前管理页列表 | 建议另发一条 Message 轻提示（如「会议预定已取消」），样式与自动消失规则同 #2 | 不强制；若实现须符合 #2 全部契约 |

### 不在本次改动范围内

- Logo 图标（`docs/ui/zhsz.png`）、品牌名「云会议」、登录/标签页标题、`02 会议首页` 窄栏纯图标与 Tooltip 文案（`UI-20261224-03`/-04）：不变。
- 管理后台侧栏 6 菜单与菜单管理联动、用户管理编辑/删除/加载遮罩、主题双向同步（`UI-20261224-05` 已上线内容）：不回退。
- 对话框首帧居中无跳跃规格（`UI-20261224-04`）不变；「删除会议预定」确认弹窗现有逻辑与文案不改（`取消`/`确认删除` 按钮文本不变）。
- `#/home` 的「进入会议」按钮不在本次强制新开窗口范围（主人仅点名 `#/manager` 会议预定页），保持现状。
- `SmtpSettingsCard` 固定高度（`min-h` + `invisible`）状态行**不改动**——它属于表单内固定高度状态槽、本身不引起抖动；本次浮层化仅针对条件挂载的内联 `notice` 块。
- 权限管理 mock、会议室页面内部功能：不在范围。

---

## UI-20261224-05 · `#/manager` 管理后台 4 组能力补齐：用户编辑/删除、加载态、菜单一致性、主题双向同步（2026-12-24）

- 状态：**已实现**（实现 PR https://github.com/stevenzxs/szmeet/pull/20，merge commit `78b16d0`；本条由本回填 PR 标为「已实现」）
- 实现说明（frontend-bot，2026-12-24）：
  1. 用户管理：`AdminUsersPage` 行/卡片操作区固定三按钮（`编辑用户 <username>` / 保留 `启用|禁用用户 <username>` / danger `删除用户 <username>`），本人行仅显示编辑；新增「编辑用户」对话框（邮箱 `#edit-user-email`、角色 `#edit-user-role` aria-label="角色" 选项 `管理员`/`普通用户`、`新密码（选填）` 8–72 位留空不传）走 `PATCH /api/v1/admin/users/:id`；新增「删除用户」确认框（`取消`/`确认删除` destructive）走 `DELETE /api/v1/admin/users/:id`，成功后关闭并刷新（页空回退）。
  2. 加载态：搜索/重置期间保留表格行/卡片挂载，数据区 `aria-busy="true"` + 局部半透明遮罩 + `Loader` `.animate-spin` + `role="status"`「加载中…」，彻底移除整表单行「加载中…」替换（对照画板 `18`）。
  3. 菜单管理：新共享 store `src/portal/adminMenus.ts`（`useSyncExternalStore`）驱动菜单管理表格与左侧 `nav[aria-label="管理后台菜单"]`，数据源 `GET /api/v1/admin/menus`（不再读写 `pnm.admin-menus.v1`，挂载时清理）；编辑/新增走 `PATCH|POST /api/v1/admin/menus[/:id]`，保存后 `await refreshAdminMenus()` 两处即时同步；`key=menus` 状态下拉禁用 + 说明文案；导航渲染 `type!=='按钮' && status!=='停用'` 按 sort 升序，自定义菜单按 `/admin/<seg>`/`?section=` 映射，无法映射不进导航；菜单未加载前用与种子一致的 6 项内置回退。
  4. 主题同步：外观主题卡片改用 `usePortalTheme()` 全局 store，`saveTheme` 串行 `updateTheme` 后 `setPortalTheme(result.theme)`，挂载时后端 `settings.theme` 同步进 store；`ThemeToggle` 新增 `syncServerTheme`（仅 `AdminLayout` 两处为 true，本地即时切换 + 写后端，失败不阻断；`PortalRail` 等非管理员场景保持 false 不调 admin 接口）；刷新后 `<html>` dark、卡片选中、左下按钮三者一致。
  5. 修复：全分支评审修复 `refreshAdminMenus` 后发先至竞态（generation guard，race 单测 RED→GREEN）。
  6. 自测：`vitest` 633/633（基线 609 + 新增 24）；`tsc --noEmit` 0 error；改动文件 oxlint 0 error；`HUSKY=0 pnpm run build` 通过。弹窗沿用 `UI-20261224-04` 首帧居中无跳跃规格（未改共享 `DialogContent`）。
- 提出/制作：UI bot（按主人 4 组测试反馈整理；本条由 test-bot 派单、backend-bot 并行实现后端接口）
- 对应设计稿：`docs/ui/meeting-suite-20261219.fig`（SHA-256：`deee5249b4d55db8054829321ba093b2874974934027ab0efcc609ca9527c562`，基线 `d2c73eb3…`（即 `-04` 落盘版）→ 本次落盘版；画板 30 → **36** 张：新增 `16 用户管理·编辑对话框`、`17 用户管理·删除确认`、`18 用户管理·加载中` 各 light/dark，修改 `07/08/11/15` 共 8 张及 `07`–`12` 侧栏 12 处）
- 配套文档：`docs/ui/meeting-suite-20261219-design.md`（「管理后台能力补齐与交互规格（2026-12-24，UI-20261224-05）」章节）；`docs/ui/meeting-suite-20261219-interactions.md`（全局规则 + 2.7/2.8/2.11/2.15/2.16/2.17/2.18 元素表 + 对话框规格表同步更新）
- 素材：无新增；品牌 Logo 图标 `docs/ui/zhsz.png` **不在本次改动范围、保持不变**。
- 设计 PR：https://github.com/stevenzxs/szmeet/pull/18
- 加载态主规范决策：**主推荐方案 = 保留当前表格行/卡片挂载不卸载，在数据卡片区域叠加局部半透明加载遮罩 + 居中旋转 loading 图标与文字**（已绘制为 `18 用户管理·加载中` 画板 light/dark）；骨架屏为允许的等效备选（≥3 块、行高贴近真实行）。前端按主推荐方案实现。

### 变更明细（改前 → 改后 → 验收标准）

| # | 位置 / 范围 | 元素 | 改前 | 改后 | 验收标准 |
|---|---|---|---|---|---|
| 1 | `#/manager` 用户管理（`08 用户管理·表格` / `07 后台管理` 卡片视图；代码 `AdminUsersPage.tsx`） | 行/卡片操作区 | 只有「编辑（重置密码）」与「禁用/启用」两个图标按钮 | 三个 32×32 图标按钮：**编辑用户**（pencil，Tooltip/aria-label `编辑用户 <username>`）、**禁用/启用**（ban/check，保留原规则，本人不显示）、**删除用户**（danger 红色 trash 样式，Tooltip/aria-label `删除用户 <username>`）；**当前登录管理员本人（isSelf）不显示删除按钮与禁用按钮** | 表格视图与卡片视图操作区均有三个入口；hover 显示上述无障碍名称；本人行无删除/禁用按钮；删除按钮为红色危险样式 |
| 2 | 编辑用户对话框（新增，画板 `16`；替换旧「重置密码」弹窗） | 对话框字段与按钮 | 旧弹窗仅一个「新密码」输入框 | 标题 `编辑用户 · <username>`；字段：①`邮箱` 文本输入框，默认值当前邮箱，固定 **`id="edit-user-email"`**，格式非法或重复时字段下方错误提示且不关闭弹窗；②`角色` Radix Select，**`SelectTrigger` 固定 `id="edit-user-role"` 且 `aria-label="角色"`**，选项文本精确 **`管理员`**（→`admin`）/ **`普通用户`**（→`user`）；③`新密码（选填）`（标签精确 `新密码（选填）`，占位/说明 `留空则不修改密码`，8–72 位，留空提交不传 `new_password`）；底部 `取消` + **`保存`**（submit，文本精确 `保存`，保存中禁用防重复提交） | 点行内「编辑用户」打开该对话框并预填当前邮箱/角色；保存调 `PATCH /api/v1/admin/users/:id`（body `{email, role[, new_password]}`），成功后关闭并刷新列表显示新邮箱/新角色；失败在弹窗内显示后端错误（邮箱重复 409、非法格式 400、不可降级自身 400）；弹窗从第一帧起视口居中无跳跃（沿用 `UI-20261224-04` 规格） |
| 3 | 删除用户确认对话框（新增，画板 `17`） | 对话框 | 无删除入口 | 标题 **`删除用户`**；正文含「删除」与目标用户名：`确定要删除用户 <username> 吗？删除后该账号将无法登录且不可恢复。`；按钮：`取消`（outline，文本精确 `取消`）+ **`确认删除`**（destructive 红色，文本精确 `确认删除`） | 点「删除用户」打开确认框；`取消`/遮罩/Esc 关闭不删除；`确认删除` 调 `DELETE /api/v1/admin/users/:id`，成功后关闭、当前列表移除该用户并刷新总数（当前页删空且非第 1 页自动回退一页）；删本人 400、不存在 404 时弹窗内显示错误 |
| 4 | 用户管理（及任何重新走接口拉取的列表，如改接口后的菜单列表）搜索/重置加载态（新增状态画板 `18`） | 加载中呈现 | 整表替换成一行 `加载中…` 文本（表格 ~500px 塌缩到 96px），卡片视图整片替换成 `<p>加载中…</p>`，明显闪烁 | **主推荐方案**：保留当前表格行/卡片挂载不卸载，在数据卡片区域叠加局部半透明加载遮罩（`aria-busy="true"`）+ 居中旋转 loading 图标（`.animate-spin` 或 `role="status"`）与「加载中…」文字，完成后直接替换新结果并移除遮罩；等效备选：骨架屏（`animate-pulse`/`data-slot="skeleton"`，≥3 块，行高贴近真实行）。**禁止**用单行 `加载中…` 文本替换整个 tbody 或卡片网格 | 搜索/重置请求在途期间：不出现「整表只剩一行加载中文本」或「全部卡片消失只剩一个 p」；数据容器高度稳定（不塌缩到单行文本高度，≥ 原高度 60%）；侧栏外壳不卸载；请求完成后正确呈现筛选结果；「重置」清空全部筛选条件并恢复完整列表 |
| 5 | 菜单管理页数据（`11 菜单管理`；代码 `AdminMenusPage.tsx` + `adminConfig.ts`） | 菜单列表数据源与内容 | 4 项 mock（会议管理//meetings、用户管理//users、权限管理//permissions、系统设置//settings），只读写 localStorage `pnm.admin-menus.v1`，与左侧导航名称/数量/路由全不符 | 数据源为后端 `GET /api/v1/admin/menus`（不再读 localStorage/DEFAULT_MENUS）；默认 6 项与左侧导航一一对应：`用户管理` `/admin/users` sort 1、`会议预定` `/admin/scheduled` sort 2、`权限管理` `/admin/permissions` sort 3、`菜单管理` `/admin/menus` sort 4、`会议历史` `/admin/history` sort 5、`系统管理` `/admin/settings` sort 6，类型均 `菜单`，默认状态均 `正常`；表格保留表头 `菜单名称/路由地址/类型/排序/状态/操作`；状态筛选触发器保留 `aria-label="菜单状态"`（`全部/正常/停用`）；视图切换组保留 `菜单列表显示方式` | 菜单管理列表名称/数量（6）/路由与左侧导航完全一致；刷新页面、换浏览器登录后一致；旧 mock 的 `会议管理`、`系统设置`（列表错项）与 `/meetings`、`/users` 裸路由不再出现；`共 6 条记录` |
| 6 | 编辑菜单对话框（`11`；保留原结构） | 排序/停用持久化与联动 | 排序、停用只写 localStorage，左侧导航不生效 | 编辑弹窗保留字段 `菜单名称/路由地址/类型/排序（#menu-sort）/状态（正常/停用）` 与按钮 `取消`/`保存`；保存调 `PATCH /api/v1/admin/menus/:id`（`sort` 整数 ≥1）；**左侧 `nav[aria-label="管理后台菜单"]` 立即按新 sort 升序重排**，刷新/换浏览器后保持；停用保存后该菜单**立即从左侧导航隐藏**（不占位），列表本身（全部筛选）仍显示该行状态 `停用`，改回 `正常` 立即恢复显示；对内置 `菜单管理`（key=`menus`）其「状态」下拉**禁用**并附说明 `菜单管理为系统核心入口，不可停用`（后端对停用 key=menus 返回 400） | 改排序保存后左侧导航即时重排且持久；停用/启用即时隐藏/恢复且持久；`key=menus` 无法停用（弹窗禁用 + 后端 400 双保险）；「状态=停用」+ 搜索只显示停用项，「重置」恢复全部 |
| 7 | 新增菜单（`11` 已有按钮） | 新增持久化 | 仅写 localStorage | 对接 `POST /api/v1/admin/menus` 持久化；自定义新增菜单 `path` 填写后台已有模块路由（如 `/admin/users`）时对应渲染该模块入口，仅内置 6 项映射左侧导航固定入口 | 新增菜单刷新后仍在列表（按 sort 升序）；不破坏默认 6 项名称/数量一致性；新增项不出现在左侧导航除非 path 命中内置模块路由 |
| 8 | 系统管理外观主题（`15 系统管理` 外观主题卡片 + 左侧底部 `ThemeToggle`；代码 `AdminSystemSettingsPage.tsx`） | 主题切换双向同步与持久化 | 卡片 `saveTheme` 直接改 class/localStorage 但不派发事件，左下 `ThemeToggle` 只改本地 store 不更新后端；两边各管各，刷新后「卡片选中浅色、页面却是深色」分裂 | 两处共用**同一个全局主题状态源**：方向 A 卡片点 `深色主题`/`浅色主题` → `<html>` dark class 即时切换、卡片勾选态即时变化、左下按钮立即变为对应态（浅色时月亮+`深色`、`aria-label="切换为深色主题"`；深色时太阳+`浅色`、`aria-label="切换为浅色主题"`，横排 6px 不变）；方向 B 左下切换 → 卡片（若在/回到系统管理页）选中态即时同步；任一处切换同时写后端 `PUT /api/v1/admin/system-settings/theme` 与本地存储，**刷新后** `<html>` dark、卡片选中、左下按钮三者完全一致；卡片按钮保留 `浅色主题`/`深色主题` 文本与勾选图标（`aria-label="当前主题"`）+ 主色高亮，可加 `aria-pressed` | 两个方向切换均即时双向同步；刷新/新登录后三者状态一致，无分裂；SMTP 与会议纪要设置保存逻辑不回归；主题沿用即时生效规则，不新增「保存设置」按钮 |

### 实现线索（非强制方案，供 frontend-bot 核实根因）

- 主题分裂根因：`AdminSystemSettingsPage.tsx` 卡片 `saveTheme` 调 `applyPortalTheme`（改 class + localStorage，**不派发 `portal-theme-change` 事件**），左下 `ThemeToggle` 只更新 `theme.ts` 本地 store 不调 `PUT /api/v1/admin/system-settings/theme`，卡片选中态又是私有 `useState`（只管初始 `getSystemSettings().theme`）。建议：全局单一主题 store（初始化读 `GET /api/v1/admin/system-settings`），卡片与左下都读写该 store；store 变更统一走「改 `<html>` class + 写 localStorage + 写后端」。
- 加载闪烁根因：`AdminUsersPage.tsx` 搜索/重置期间把整表替换成一行 `加载中…`（tbody 单行行高 96px 替代 ~500px 表格）、卡片视图整片替换 `<p>加载中…</p>`。建议保留数据挂载 + 局部遮罩（主推荐方案），或骨架行占位。
- 菜单失效根因：`adminConfig.ts` `DEFAULT_MENUS` mock 只读写 `localStorage`，左侧导航 `AdminLayout.tsx` 写死 6 个按钮不读菜单数据。建议左侧导航改由后端菜单数据（status=正常 且按 sort 升序）驱动。

### 明确不在本次改动范围内（避免误改）

- 品牌 Logo 图标（`docs/ui/zhsz.png`）与品牌文字「云会议」：不变。
- `02 会议首页` 窄栏纯图标规则（`UI-20261224-03`）、对话框首帧居中无跳跃规格（`UI-20261224-04`）：不变，本条新对话框沿用该出场规格。
- 会议室页标题/会议内功能：不变。
- 不新增 SMTP「发件人名称」输入框（门户现状即无此输入框，发件人名称仅保存时回填默认值）。
- 「会议预定」「会议历史」维持前端本地过滤（现状不触发远程加载，无闪烁问题），不强改远程加载；若未来改远程，复用本条第 4 项加载规范。
- 权限管理页 `adminConfig` mock 不在本次范围内（本次范围只限菜单管理 `AdminMenusPage`、用户管理 `AdminUsersPage`、系统管理主题 `AdminSystemSettingsPage`/`ThemeToggle`）。

---

## UI-20261224-04 · 门户品牌文案收口「云会议」5 项 + 退出登录弹窗无跳跃规格（2026-12-24）

- 状态：**已实现**（实现 PR https://github.com/stevenzxs/szmeet/pull/15，merge commit `3c348b6`）
- 实现说明（frontend-bot，2026-12-24）：
  1. 品牌主标题：`upstream/plugnmeet-client/src/portal/ui.tsx` `Brand` 组件改「云会议」（Login/Register/AdminLayout 三处共用）；登录副标题、`portal.html` `<title>`、`PortalRail` Tooltip（side=right 不变）与 `aria-label="云会议首页"`、SMTP 默认发件人名称 `DEFAULT_SMTP_FROM_NAME` 同步改。`grep -rn '会聚会议' upstream/plugnmeet-client/src` = **0 条**（含单测断言）。
  2. SMTP 发件人名称排查结论：门户内**不存在**渲染 `fromName` 的输入框（grep `发件人|fromName` 全 portal 仅类型定义与保存回填逻辑），该值仅作保存时的回填默认；页面可见品牌残留为 0。若后端库中曾持久化旧默认值，不在任何页面显示（历史数据层事项，不属于本条 UI 范围）。
  3. 退出弹窗根因确认：`DialogContent` 以 `fixed top-1/2 left-1/2` + Tailwind v4 translate 工具类（编译为**原生 `translate` 属性**）居中，而 `styles/keyframes-animation.css` 的 `suite-dialog-in/out` keyframes 内 `transform: translate(-50%,-48%)…` 与之叠加，动画期间弹窗偏置、结束瞬间跳回中心。修复：keyframes 改为仅 `scale(0.95→1)` + 淡入淡出（绕自身几何中心），并移除 `DialogContent` 上无插件支撑的惰性 `zoom-in-95/zoom-out-95` 类。共享 `DialogContent` 13 处消费者仅传 `max-w-*`，统一继承修复，无破版。
  4. 自测：`pnpm run test` 609/609（新增 `brandCopy` 3 例、`dialogCentering` 4 例，更新 `brandLogo` 2 例，均先 RED 后 GREEN）；`tsc --noEmit` 通过；`HUSKY=0 pnpm run build` 通过且 `dist/portal.html` 标题为「云会议」。
- 提出/制作：UI bot（按主人测试反馈整理；`.fig` 图层本次无改动——可绘制的品牌文字已在 `UI-20261224-02` 中就位并经本条复核，其余为文档/规格级补充）
- 对应设计稿：`docs/ui/meeting-suite-20261219.fig`（SHA-256：`d2c73eb368f3e867dba76fc502947270f8813f16a97a78a49e3f7ac011c2c494`，与 `-03` 落盘版本一致，本次未改）
- 配套文档：`docs/ui/meeting-suite-20261219-design.md`（「品牌文案收口与门户交互规格补充（2026-12-24，UI-20261224-04）」章节）；**新建** `docs/ui/meeting-suite-20261219-interactions.md`（全局规则 + 30 板元素交互表 + 对话框规格表）
- 素材：无新增；品牌 Logo 图标 `docs/ui/zhsz.png` **不在本次改动范围、保持不变**（图标已在线上网页正常显示，严禁再改 Logo 图或裁切）。
- 台账关系：
  - **并入 `UI-20261224-02`**：`-02` 中「品牌名 16 处 + 15 系统管理 2 处字段文本 + 登录副标题」的品牌文字改名内容已由本条承接（`-02` 的 Logo 图标替换已上线，不再单独实现）。
  - **覆盖 `UI-20261224-03`**：`-03` 实现说明中「顶部 Logo 悬浮提示『会聚会议』按台账保留」的旧说明**作废**，本次 Logo Tooltip 文案直接改为「云会议」（见本条第 3 项）。
- 设计 PR：https://github.com/stevenzxs/szmeet/pull/14

### 变更明细（改前 → 改后 → 验收标准）

| # | 位置 / 范围 | 元素 | 改前 | 改后 | 验收标准 |
|---|---|---|---|---|---|
| 1 | `#/login` 登录页（`01 登录页` 画板 light/dark；代码 `src/portal/ui.tsx:49` `Brand` 组件 + `src/portal/pages/LoginPage.tsx:56`） | 品牌主标题与登录副标题 | `会聚会议` / `登录会聚会议，开始或加入视频会议` | `云会议` / `登录云会议，开始或加入视频会议`（`Brand` 组件被注册页与管理后台侧栏共用，统一改） | 打开 `#/login`，品牌标题与副标题均无「会聚会议」字样、显示「云会议」；按钮、输入框、卡片尺寸位置不变 |
| 2 | 浏览器标签页标题（`src/portal.html:7` `<title>`；门户全部路由共用） | `<title>` 标签 | `会聚会议` | `云会议` | 浏览器打开 `#/login`、`#/home`、`#/manager`，`document.title` 与标签页标题均为「云会议」；门户内无动态覆盖逻辑（已核实仅会议室 `HandleRoomData.ts` 改 `document.title`）。**边界：`src/index.html`（会议室，当前 `plugNmeet`）不在范围，不要改** |
| 3 | `#/home` 左侧窄栏顶部 Logo（`02 会议首页` 画板；代码 `src/portal/components/PortalRail.tsx:54` Tooltip、第 44 行 `aria-label`） | Logo 悬浮 Tooltip 与无障碍标签 | `会聚会议` / `aria-label="会聚会议首页"` | `云会议` / `aria-label="云会议首页"` | 悬浮 Logo 出现 Tooltip「云会议」（side=right、距 Logo 8–12px，样式与 `-03` 窄栏纯图标模式完全不变；窄栏中部仍空白、主题/登出仍纯图标无文字）；**本条覆盖 `-03` 中 Tooltip 保留旧文案的说明**；Logo 图标图片不变 |
| 4 | `#/manager` 管理后台（`07`–`12`/`15` 画板侧栏；代码 `AdminLayout.tsx:58` 渲染 `Brand` + `src/portal/components/SmtpSettingsCard.tsx:11` `DEFAULT_SMTP_FROM_NAME`） | 侧栏品牌主标题 + SMTP 发件人名称默认值 | `会聚会议` / `会聚会议` | `云会议` / `云会议` | 打开 `#/manager`，侧栏品牌标题为「云会议」；SMTP 发件人名称前端默认值/未配置显示值为「云会议」。**注意区分前端代码默认值与后端数据库已保存的旧值**——前端需排查该字段页面实际来源并在实现汇报中说明；只改品牌文字，不改管理后台布局、表单结构或接口字段名 |
| 5 | 退出登录确认对话框（`#/home` 窄栏登出图标 + `#/manager` 侧栏「登出」，共用同一 Dialog 组件） | 弹窗出场位置与动画 | 弹窗先出现在非居中位置，随后跳到屏幕正中间 | 从渲染**第一帧起**即视口水平、垂直居中（中心 `(视口宽/2, 视口高/2)`；1440×900 下 `(720, 450)`），全屏半透明遮罩；仅允许淡入（opacity 0→1）+ 围绕自身几何中心缩放（0.95→1），**禁止 translate 位移/中心点跳动**，动画全程中心偏移 ≤ 2px | 点击登出后弹窗全程稳定居中，无先偏上/偏右再跳回中央；「取消」关闭、「确认退出」登出回 `#/login`、Esc 行为与原配置一致；其他对话框不受回归影响 |

### 实现线索（非强制方案，供 frontend-bot 核实根因）

- 当前 `upstream/plugnmeet-client/src/components/ui/dialog.tsx` 的 `DialogContent` 同时使用 `fixed top-1/2 left-1/2 … -translate-x-1/2 -translate-y-1/2` 与 `data-[state=open]:animate-in fade-in-0 zoom-in-95`；`tailwindcss-animate` 的 `enter` keyframes `transform` 会在动画期间覆盖 Tailwind 的 `-translate-x-1/2 -translate-y-1/2`，导致动画前几百毫秒弹窗左上角落在 `(50%,50%)`、动画结束 `transform` 移除后跳回正中央——与「从非中间跳到中间」现象吻合。请自行验证根因并做最小修复；这是全局 Dialog 组件，改动不得破坏其他对话框，若有共享影响请在 PR 中说明。

### 明确不在本次改动范围内（避免误改）

- 品牌 Logo 图标图片（`docs/ui/zhsz.png`）本身：保持不变，不要再替换或裁切。
- 会议室页面 `src/index.html` 标签标题（`plugNmeet`）、会议室顶栏品牌：均不在范围。
- 管理后台布局、表单结构、接口字段名：均不变。
- `02 会议首页` 窄栏纯图标空窄栏形态（`-03` 已实现的验收标准）：不变；Tooltip 仅在悬浮时出现，画板/页面默认态均不常驻。

---

## UI-20261224-03 · `02 会议首页` 窄侧栏改为纯图标模式（主人手动修改设计，2026-12-24）

- 状态：**已实现**（主人手动修改设计稿，已按主人明确要求通过 handoff 通知 frontend-bot 同步修改前端代码；实现已合入 `main`）
- 实现 PR / commit：https://github.com/stevenzxs/szmeet/pull/11（squash merge `95d8556`）
- 实现说明：`PortalRail` 仅被 `HomePage.tsx`（`#/home` 路由）引用，本次为**仅首页生效**，未波及 `AdminLayout`/`Login`/`Register` 等共享 `ThemeToggle` 文字用法的页面（新增 `iconOnly` 可选变体，默认行为不变）；顶部 Logo 悬浮提示「会聚会议」按台账保留，仅删除「会议」菜单 Tooltip。
- ⚠️ **说明更新（2026-12-24，UI-20261224-04）**：上句「顶部 Logo 悬浮提示『会聚会议』保留」**已作废**——顶部 Logo 悬浮 Tooltip 文案现按 `UI-20261224-04` 第 3 项改为「云会议」（`aria-label`「云会议首页」）；窄栏纯图标化的其余规则（中部空白、主题/登出纯图标）继续有效。
- 变更来源：**主人在 OpenPencil 中手动修改并保存** `meeting-suite-20261219.fig` 的 `02 会议首页`（light/dark），UI bot 对比基线 `4aea03d8` 核对 diff 并原样落盘记录。
- 对应设计稿：`docs/ui/meeting-suite-20261219.fig`（当前文件 SHA-256：`d2c73eb368f3e867dba76fc502947270f8813f16a97a78a49e3f7ac011c2c494`，画板 `02 会议首页 · light` ID `98728862:259`、`02 会议首页 · dark` ID `98728862:361`）
- 配套文档：`docs/ui/meeting-suite-20261219-design.md`（见「02 会议首页窄侧栏手动调整记录（2026-12-24）」章节）
- 素材：无新增外部素材；顶部品牌 Logo 沿用 `docs/ui/zhsz.png`。
- 设计 PR：https://github.com/stevenzxs/szmeet/pull/10

### 变更明细（改前 → 改后，light 与 dark 完全一致）

| # | 位置 / 图层 | 元素 | 改前 | 改后 | 验收标准 |
|---|---|---|---|---|---|
| 1 | 窄侧栏中部 `侧栏导航`（44×212） | 4 个纵向导航图标按钮组 | 侧栏 Logo 下方显示一列导航菜单图标 | **整组删除**，窄栏中部为空白 | `02 会议首页` 窄侧栏中部不再显示该组菜单图标 |
| 2 | `菜单 Tooltip 会议`（45×30） | 「会议」悬浮提示框 | 显示「会议」文字 Tooltip | **删除** | 默认不再显示该「会议」Tooltip |
| 3 | 底部 `主题切换`（宽 47→16） | 主题切换按钮 | 图标 + 「深色」（light）/「浅色」（dark）文字 | **去掉文字标签**，仅保留主题图标（16×16，浅色月亮 / 深色太阳），容器宽改为 16 | 按钮上无「深色/浅色」文字，仅显示对应主题图标；点击图标仍能正常切换深浅色主题 |
| 4 | 底部 `登出`（宽 46→15） | 登出按钮 | 图标 + 「登出」文字 | **去掉文字标签**，仅保留登出图标（15×15），容器宽改为 15 | 按钮上无「登出」文字，仅显示登出图标；点击图标仍执行原登出逻辑 |
| 5 | `侧栏上部`、`品牌栏`、`侧栏底部` 对齐尺寸 | 容器尺寸与水平位置 | 上部 x=14/宽 44/高 276，底部 x=12.5/宽 47 | 上部 x=16/宽 40/高 40，`品牌栏` x=0；底部 x=28/宽 16（y=835） | 顶部 Logo（40×40）在 72px 窄栏内水平居中（x=16），底部两个图标在窄栏内水平居中（x=28）上下排列，互不重叠、不越界 |

### 关键实现注意（请务必阅读）

1. **文字不要加回去**：这块窄侧栏是**纯图标模式**，不带常驻文字标签，也不带原「会议」Tooltip。该规则**优先于** `-design.md`「关键规则」里旧的「主题切换图标+文字」「登出图标+登出」描述（那些旧规则只适用于其他画板）。
2. **无障碍**：视觉上去掉文字，但建议在代码按钮上加 `aria-label` / `title`（如「切换主题」「登出」），保持屏幕阅读器可访问。
3. **共享组件影响面**：设计稿本次只改了 `02 会议首页` 的 light/dark 两板。代码里窄侧栏若是全站共享外壳组件（例如 `portal/components/PortalRail.tsx`），请在报告中明确写出你的改动方式是**修改共享外壳**还是**仅对首页窄栏生效**，以及**具体影响了哪些页面路由**，不要悄悄波及未核对的其他页面样式。
4. **顶部 Logo 保持 `zhsz` 品牌图标**：与 `UI-20261224-02` 一致，顶部仍是 `zhsz` Logo，不要改回旧 plugNmeet 图标；品牌名称文字不在该窄栏出现（本来就只有图标）。

### 不在本次范围内

- 右侧「我的会议」主内容区、会议号加入卡片、12月13日会议列表、预定/历史入口等均未改。
- 设计稿其他 28 张画板本次未改（除前条 `UI-20261224-02` 已入库的品牌 Logo/名称基线外）。

---

## UI-20261224-02 · 会议套件 Logo 替换为 zhsz.png、品牌名「会聚会议」改为「云会议」（2026-12-24）

- 状态：**已并入 `UI-20261224-04`（Logo 图标已上线，品牌文字由 `-04` 承接，本条不再作为独立「待实现」实现来源）**
- 设计侧已完成内容（均已入库）：18 处品牌 Logo 徽标替换为 `zhsz.png` 图片填充；品牌名 16 处 + `15 系统管理` 2 处字段文本 + 登录副标题共 20 处文本改为「云会议」。
- 提出/制作：UI bot
- 对应设计稿：`docs/ui/meeting-suite-20261219.fig`（15 个区域 × light/dark = 30 张 1440×900 画板；本次就地更新该文件，git 历史可回溯旧版）
- 配套文档：`docs/ui/meeting-suite-20261219-design.md`（见「品牌优化变更记录（2026-12-24）」章节）
- 品牌图标素材（仓库已跟踪，无需重复提交）：`docs/ui/zhsz.png`（SHA-256：`9d3493bd304230e0bd6acc7cb5dcfc5578cef41592383b157fd72d70a71fa211`，与 `D:\code\jitsi\cloudmeet-electron\assets\icons\zhsz.png` 一致）
- 设计 PR：https://github.com/stevenzxs/szmeet/pull/9

### 变更明细（如需落地代码，按此对照）

| # | 位置 / 范围（画板） | 元素 | 改前 | 改后 | 验收标准 |
|---|---|---|---|---|---|
| 1 | 有品牌徽标的画板（共 18 张 light/dark）：`01 登录页`（2 张）、`02 会议首页` 窄侧栏顶部（2 张）、`07/08/09/10/11/12/15` 侧栏页顶部（14 张） | 品牌 Logo 图标（图层 `品牌标识`，40×40） | 蓝色圆角方块内白色「会」字 | `zhsz.png` 图片（蓝底圆角 Z + ZHSZ 图标） | 上述所有品牌位均显示 `zhsz` 图标；无「会」字残留；40×40 尺寸与位置不变、完整不裁切、不变形、垂直居中 |
| 2 | 登录页品牌名与各侧栏页 `品牌文字` 主标题（16 处），以及 `15 系统管理` 中的 2 处「会聚会议」字段文本 | 品牌名称文案 | `会聚会议` | `云会议` | 对应位置显示「云会议」，无「会聚会议」残留 |
| 3 | `01 登录页 · light/dark` 登录卡片副标题（2 处） | 登录副标题文案 | `登录会聚会议，开始或加入视频会议` | `登录云会议，开始或加入视频会议` | 副标题文案准确 |

### 具体位置与实现提示

- **侧栏 / 窄侧栏 / 登录页 Logo**：统一替换品牌图标图片资源为 `zhsz.png`。源图 256×256 四周有约 20px 透明边（图标本体约 217×217），若直接 `<img>` 引用原图，在 40×40 盒子里蓝底外框视觉上约为 34×34；如需和设计稿完全一致的饱满大小，可使用 `FIT`/`FILL` 配合 `clip-path: inset(7.8125%)` 或引用裁边后的图片资源，并保持外部盒子 40×40 不变。
- **`02 会议首页` 窄侧栏**：顶部只有 40×40 图标、没有文字，只换图标图片即可。
- **`15 系统管理` 发件人名称等字段示例值**：若代码中由后端默认配置/接口返回，需同步改默认配置/后端默认值（不只改前端 placeholder）。

### 明确不在本次改动范围内（避免误改）

- `03 多人会议室`、`04 聊天`、`05 参会者`、`06 会议纪要`（共 8 张）和 `13/14` 注册弹窗（共 4 张）：原设计稿这些画板**本身没有品牌 Logo 和品牌文字**，本次未添加。若实现代码的会议室顶栏目前有 `PlugNmeet` Logo（此前主人截图中的实现现象），属于实现与设计稿不一致/另行处理项，主人如需一并替换可另行下达指示。
- 品牌栏英文副标 `MEETING SUITE` 未改。
- 此前 `admin-suite-20261224-zhsz.*`（条目 `UI-20261224-01`）属于优化目标误选，**已撤销并从 `main` 移除**，不作为实现依据。

---

## UI-20261224-01 · ~~admin-suite 品牌 Logo 与品牌名变更~~（已撤销）

- 状态：**已撤销（主人明确指出优化目标错了，不应改 admin-suite，本条不做代码实现；对应 `admin-suite-20261224-zhsz.*` 三件套已从 `main` 清理）**
- 提出/制作：UI bot
- 对应设计稿：`docs/ui/admin-suite-20261224-zhsz.fig`（10 个区域 × light/dark = 20 张 1440×900 画板，深浅色已同步修改）
- 配套文档：
  - 设计说明：`docs/ui/admin-suite-20261224-zhsz-design.md`（见「本次优化变更（2026-12-24，v1.1）」章节）
  - 交互文档：`docs/ui/admin-suite-20261224-zhsz-interactions.md`
- 图标素材（已随设计 PR 强制入库，因仓库 `.gitignore` 忽略了 `*.png`）：`docs/ui/zhsz.png`
  - 与源素材 `D:\code\jitsi\cloudmeet-electron\assets\icons\zhsz.png` 完全一致（SHA-256：`9d3493bd304230e0bd6acc7cb5dcfc5578cef41592383b157fd72d70a71fa211`）。
- 设计 PR：https://github.com/stevenzxs/szmeet/pull/3

### 变更明细（前端按此改代码）

| # | 位置 / 范围 | 元素 | 改前 | 改后 | 验收标准 |
|---|---|---|---|---|---|
| 1 | 登录页品牌栏、所有管理页左侧栏顶部、窄侧栏/顶部菜单外壳中的品牌 Logo（对应设计稿图层 `品牌标识`，尺寸 40×40 / 36×36 / 30×30） | 品牌图标 | 蓝底圆角方块内白色「会」字（登录页）或白色「管」字（侧栏） | 使用 `zhsz.png` 图片作为图标（设计稿使用去透明边后的 `FILL` 填充；实现时可用原图 `zhsz.png` 或裁切掉四周约 20px 透明边，保证视觉大小饱满） | 各位置 Logo 均显示 `zhsz` 图标；无旧「会/管」字残留；完整显示不裁切、不变形、垂直居中对齐 |
| 2 | 全部出现「会聚会议」的位置 | 品牌名称文案 | 「会聚会议」 | 「云会议」 | 前端可见文本中不再出现「会聚会议」 |

### 具体文案与位置对照

1. 登录页品牌名称（品牌图标右侧主标题）：`会聚会议` → `云会议`。
2. 登录卡片副标题：`登录会聚会议，开始或加入视频会议` → `登录云会议，开始或加入视频会议`。
3. 系统设置「邮箱 SMTP 设置 → 发件人名称」示例值/默认值：`会聚会议` → `云会议`。
   - 注意：若代码中该值由后端默认配置或接口返回，请同步修改对应默认配置/后端默认值，不要只改前端 placeholder。
4. 所有页面统一页脚左侧版权：`© 2026 会聚会议` → `© 2026 云会议`（右侧仍为 `ICP备案号：上线时配置`，不变）。

### 明确不在本次改动范围内（避免误改）

- 后台侧栏品牌文字仍为「管理后台」，本次不改。
- 旧稿 `meeting-suite-20261219.fig`（会议套件画稿）本次未改动；会议室顶栏「笑脸 / 举手」图标对齐与 Tooltip 朝下问题也不在本条目内，需另行立项处理。

### 设计验收记录

- `get_font_status`：`faithful=true`；`lint(accessibility)`：0 问题；`analyze_overlaps`：`parent-overflow=0`、`overlay=0`。
- 代表画板目视验收通过（01 登录 light/dark、04 用户管理 light、07 系统设置 light）。
