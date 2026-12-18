# `meet.op` 画板 0–12 设计—代码差异清单

> 状态：初步结构审计；画板来自活动 OpenPencil 文档 page `0`，通过 OpenPencil MCP 读取。没有读取或修改 `.op` 文件内容。除明确标为已验证的差异外，运行时像素级结论仍待浏览器双主题验收。

## 范围、变量与判定口径

- 活动文档顶层完整画板树包含 **24 个编号 01–12 的画板**，每编号均为 light/dark。精确名称、ID、尺寸见下表。完整顶层树及名称核对均未找到编号 `00`；记录为“确认不存在”，不是漏测。
- 画板均为 1440×900。主要主题令牌（light/dark）：`t-bg` `#F4F7FB / #171A20`；`t-surface` `#FFFFFF / #22262E`；`t-elevated` `#F9FBFD / #2B3039`；`t-text` `#182230 / #F2F5F8`；`t-muted` `#6D7785 / #A6AEBB`；`t-border` `#E3E8F0 / #343A45`；`t-primary` `#1478F0 / #3B8DFF`；`t-primary-soft` `#E5F0FF / #253B56`；`t-danger` `#D83B45 / #F0646D`。
- 仅记录能由 MCP 节点信息直接支持的结构和尺寸。除 ID、画板尺寸及节点数外，表中的布局规格属于尚待逐项复核的设计特征，不得作为已实测比较结论；所有代码“映射成立/结构匹配”均为候选映射而非已验证匹配。运行时像素、状态和响应式结论全部待浏览器实测。
- 画板中的用户名、会议号、日期、消息和纪要均为示意，不是运行时断言；所有行为继续使用 API/store 状态。

## 画板逐项清单

| 编号/主题 | OpenPencil 画板 ID | 源文件映射 | 设计结构与度量证据 | 代码现状/差异处置 | 主题与行为约束 | 验证计划 |
|---|---|---|---|---|---|---|
| 00（不存在） | — | — | 完整顶层画板枚举及编号/名称匹配未发现 00 | 确认不存在；无实现项 | 不创建不存在的稿件 | 已枚举 page 0 顶层所有 24 画板 |
| 01 登录 light | `tJrJA` | `portal/pages/LoginPage.tsx`, `portal/ui.tsx`, `portal/theme.ts` | 1440×900；画板 padding 64、gap 28；520px 登录卡片，padding 36/gap 20；40px 品牌标识；48px 输入/主按钮 | 候选代码映射；不声称视觉已匹配。当前工作区 LoginPage 有用户修改，保留 | light token；保留认证、记住我、忘记密码提示、注册 hash 链接、错误/加载状态 | 登录页 light/dark 桌面和 375px；实际截图及控件 bounding box |
| 01 登录 dark | `jTTNh` | 同上 | 与 light 相同 1440×900、64/28 页面布局、520px 卡片及 36/20 内边距/gap、48px 控件高度 | 候选映射；待浏览器验收 | dark token；行为同 light | 同上 |
| 02 会议首页 light | `s8FUa` | `portal/pages/HomePage.tsx`, `PortalRail.tsx`, `portal/ui.tsx` | 1440×900；88px rail、18px padding；520px 操作区、64px padding/28px gap；加入入口 290×44 输入 + 80×44 加入按钮 | 候选映射，布局待浏览器核验；“纪要”入口当前无独立路由，不新增；静态会议数据不可照搬 | 保留动态日程/历史、快速会议、9 位号加入、deep join、loading/error/empty | light/dark 1440/窄屏；截图 bounding box、真实空态/错误及 rail 溢出 |
| 02 会议首页 dark | `iVuQQ` | 同上 | 1440×900；88px rail、18px padding；600px 操作区、64px padding/28px gap；加入入口 290×44 输入 + 80×44 加入按钮 | light 操作区为 520px，dark 为 600px，属于稿件的真实几何差异；暂不令运行时布局随主题变化。纪要入口当前无独立路由，不新增 | dark token；保持与 light 相同功能和响应式布局 | 同 light；浏览器确认布局在主题间稳定并记录两稿视觉取舍 |
| 03 多人会议室 light | `xwUDU` | `components/footer/**`, `app/**`, `header/**`, `active-speakers/**` | 1440×900；72px 顶栏；舞台全填充；32×56 收起把手；200×200 头像占位；108px 控制栏、18px gap；纵向控件 padding 8/gap 6 | 候选映射；真实会议 shell、控件位置待浏览器验收 | 不照搬画板 emoji、头像或参会人数；保留媒体状态、权限过滤、功能 gating | 会议 smoke；light/dark 桌面和窄屏控制可触达 |
| 03 多人会议室 dark | `D5Fvv` | 同上 | 与 light 同 72px 顶栏、108px 控制栏、200px 头像占位及控件间距 | 候选映射；待浏览器验收；不因主题删减控件 | 同 light；dark token | 同上 |
| 04 管理后台 light | `v7eRS` | `portal/components/AdminLayout.tsx`, `PortalRail.tsx`, `portal/pages/AdminUsersPage.tsx` | 1440×900；220px 侧栏/padding 24；1220px 主区/padding 36/gap 22；260×42 搜索；新增用户按钮高 42；表格 padding 16/gap 28 | 候选映射；几何待浏览器验收。设计说明期待切页框架稳定，但当前 PortalApp hash 路由替换 lazy 页面；不为此擅自重构 | 保留 admin guard、分页/筛选、账户操作和退出确认；示例用户不写入数据 | light/dark 1440/窄屏；权限和确认对话框；表格溢出 |
| 04 管理后台 dark | `iabPC` | 同上 | 与 light 同 220px 侧栏、1220px 主区、36px 主区 padding、260×42 搜索和表格几何；含框架稳定说明 | 候选映射；框架稳定要求与 PortalApp 当前路由行为不同，作为待澄清项，不影响路由语义；窄屏待验 | dark token；不破坏认证/权限 | 同上 |
| 05 管理后台·会议预定 light | `e3UU5` | `AdminLayout.tsx`, `portal/pages/AdminScheduledPage.tsx` | 1440×900；220px 侧栏/padding 24；1220px 主区/padding 36/gap 22；280×42 搜索；卡片列表 gap 14；卡片 padding/gap 20；信息区宽 640px | 候选映射；逐项尺寸与真实列表外观待浏览器验收 | 真实预定数据；保留过滤、复制、加入、删除确认、空/错误状态 | 两主题、窄屏；真实操作 smoke |
| 05 管理后台·会议预定 dark | `bP1yN` | 同上 | 与 light 同侧栏/主区/搜索及卡片几何，dark tokens | 候选映射；待浏览器验收 | 同 light | 同上 |
| 06 预定会议对话框 light | `takrd` | `portal/components/ScheduleMeetingDialog.tsx` | 1440×900；660px modal、32px padding/20px gap；表单 gap 16；主题/昵称等输入 44px；日期输入 250×44 | 候选映射；字段排列、窄屏收缩/滚动需浏览器验收，不以画板预置值替代运行时字段 | 保留校验、请求、busy/error、host key、复制与预定/加入语义 | light/dark；375px viewport modal scroll；validation/error/busy |
| 06 预定会议对话框 dark | `ltzD2` | 同上 | 与 light 同 660px modal、32px padding/20px gap、44px 输入控件 | 候选映射；待浏览器验收 | dark token；行为同 light | 同上 |
| 07 管理后台·会议历史 light | `HP7Xe` | `AdminLayout.tsx`, `portal/pages/AdminHistoryPage.tsx` | 220px 侧栏、1220px 主区、36px 主区 padding；280×42 搜索；42px 表头、56px 行；列宽 205/150/245/130/75/200 | 候选映射；实现列/行与窄屏处理待浏览器验收；纪要详情若无目标路由则不得虚构 | 保留搜索、录制可用性/权限、空态与错误；示例会议非真实数据 | 两主题、窄屏及 download gating smoke |
| 07 管理后台·会议历史 dark | `a8CjF5` | 同上 | 与 light 相同侧栏/主区/搜索/表格列宽及行高，dark tokens | 候选映射；待浏览器验收 | 同 light | 同上 |
| 08 会议室·邀请弹窗 light | `mWvut` | `components/invite/index.tsx` | 620px modal、32px padding/18px gap；64px 会议号卡、56px 密码卡、72px 链接框、120×120 二维码区、52px 整包邀请、44px 复制控件；链接文本宽 410px | 候选映射；核实真实二维码/链接与密码状态，不用画板固定号；窄屏/长链接待验 | 保留真实 room 数据、copy/close、feature availability | 两主题；移动宽度、复制反馈、长链接/有密码状态 |
| 08 会议室·邀请弹窗 dark | `e6Een` | 同上 | 与 light 同几何及控件尺寸、dark tokens | 候选映射；待浏览器验收 | 同 light | 同上 |
| 09 会议室·聊天与参会者 light | `WrqJp` | `components/chat/**`, `participants/**`, `main-area/sidePanel.tsx` | 330px 聊天抽屉 + 780px 舞台 + 330px 参会者抽屉；抽屉 padding 18px；输入/发送 42px；参会者搜索 40px、底部操作 42px | 候选映射；画板三列总宽满 1440，窄屏不得机械固定三列；真实消息/权限/关闭行为待验 | 动态列表、私聊/公告/权限、独立面板关闭、无消息状态不可样例化 | 桌面两侧 panel 与移动窄屏；open/close、chat send、role gating smoke |
| 09 会议室·聊天与参会者 dark | `ifjea` | 同上 | 与 light 相同 330/780/330 布局及输入高度、dark tokens | 候选映射；待浏览器验收 | 同 light | 同上 |
| 10 会议室·会议纪要 light | `T6fwNn` | `insights-ai/minutesPanel.tsx`, `main-area/index.tsx`, `sidePanel.tsx` | 1000px 舞台 + 440px panel；底栏 108px；右面板 16px padding/14px gap；面板头高 36px；会议概览卡 padding 16/gap 10 | 候选映射；记录内容为 AI 示例，不得写进 runtime；滚动容器/底栏/close 待浏览器确认 | 保留真实转录/纪要、feature gating、加载/无数据/错误 | 两主题；panel content scroll、bottom bar geometry、关闭语义 |
| 10 会议室·会议纪要 dark | `wJZ0l` | 同上 | 与 light 同舞台/面板/底栏几何、dark tokens | 候选映射；待浏览器验收 | 同 light | 同上 |
| 11 首次管理员注册 light | `HxBS8` | `portal/pages/RegisterPage.tsx`, `portal/registerForm.ts`, `portal/api.ts`；服务端 `pkg/controllers/product_auth.go`, `pkg/models/product_auth.go` | 520px 卡片、32px padding/16px gap；用户名/密码/提交控件 46px；免邮箱验证码 | **已按 2026-12-18 主人决策实现。** `RegisterPage` 挂载探测 `GET /api/v1/auth/bootstrap-status`，`needs_admin_setup=true` 时渲染“初始化管理员账户”表单（账户/密码/确认密码/有效唯一邮箱，无验证码输入框），提交 `POST /api/v1/auth/register-admin`；403 时提示“管理员已初始化，请使用普通注册或登录”并切回普通表单。画板 46px 控件/520px 卡片与现有 44px 控件的几何差异仍待浏览器验收 | 免验证码仅限未初始化系统首管理员；普通 `/api/v1/auth/register` 仍强制 `email_code`；探测失败回退普通表单并提供重试 | Go `-race` 单测/HTTP 测试与前端 Vitest 已覆盖契约与 403 降级；light/dark 浏览器视觉比对仍待验收 |
| 11 首次管理员注册 dark | `eL3HQ` | 同上 | 与 11 light 同尺寸，dark tokens | 已按 2026-12-18 主人决策实现，理由同 light；复用 Portal dark tokens，视觉几何待浏览器验收 | 同 light；不绕过普通注册验证码 | 同 light |
| 12 普通用户注册 light | `tVvDK` | `portal/pages/RegisterPage.tsx`, `portal/ui.tsx`, `portal/theme.ts` | 1440×900 根画板 padding 180/gap 16；520px 卡片/padding 32/gap 12；账户/邮箱/密码/验证码输入 42px；验证码按钮 132×42；submit 44px | 候选映射；当前还含确认密码字段，属于真实校验行为；画板未显示确认密码，不因此删除。与运行时尺寸/间距差异待浏览器验收 | 保留邮箱码 cooldown、dev hint、password confirm/validation、auth session | 两主题、窄屏、验证码发送/倒计时/错误状态 |
| 12 普通用户注册 dark | `P4374` | 同上 | 与 light 同尺寸，dark tokens | 候选映射；待浏览器验收；不删除确认密码 | dark token；行为同 light | 同上 |

## 明确的产品差异/范围裁定

1. **首次管理员稿与认证契约冲突（已于 2026-12-18 裁定并实现）**：画板 11 明示“不需要邮箱验证码”。主人于 2026-12-18 明确决策“首管理员无需邮箱验证码”，采用独立 `GET /api/v1/auth/bootstrap-status` + `POST /api/v1/auth/register-admin` 契约：仅 `pnm_system_state.admin_initialized=false` 时可在事务内原子抢占创建首位 admin（仍需有效唯一邮箱，`email_verified_at` 为 `NULL`）；初始化完成后 `/register-admin` 恒返回 403，前端降级为普通注册表单。现有 `/api/v1/auth/register` 保持必须提供 `email_code` 不变。剩余差异仅为画板几何/双主题浏览器视觉验收。
2. **画板包含非产品级入口**：02 rail 的“纪要”等入口、04 设计说明的后台框架稳定文案不完全对应当前路由；只保留真实存在的 feature/route，不增加占位入口或为视觉模仿改路由架构。
3. **主题几何待核验**：02 light/dark 内部区域尺寸尚未通过完整节点子树比较，当前不以特定宽度差异作为结论；运行时不应无证据地因主题切换改变布局。
4. **画板示例内容**：所有静态用户/会议/消息/纪要/二维码仅用作结构参考，保持 API/store 真实状态。

## 基线与工作区保护

- 继续之前检查到原有用户变更：`docs/frontend/meeting-web-design.md`、`docs/ui/meet.pen`、删除的设计图片、`upstream/plugnmeet-client/src/portal/pages/LoginPage.tsx`，以及其他未跟踪计划/规格/`docs/ui/meet.op`。本次均保留，不回退、不重写。
- 本次新鲜基线（Task 1 开始前执行）：`corepack pnpm --dir upstream/plugnmeet-client run lint:typecheck` 通过；`corepack pnpm --dir upstream/plugnmeet-client exec vitest run` 26 个文件、484 测试通过；`corepack pnpm --dir upstream/plugnmeet-client run build` 成功。构建报告 jsx-a11y control label、非 module config script 和 `video:media-controls` CSS 警告；未触碰相关文件。该基线不等于本次视觉验收。
- 尚未确认 browser smoke 服务可用；`scripts/smoke-portal.mjs` 与 `scripts/smoke-meetings-ui.mjs` 位于仓库根 `scripts/`，需本地服务运行时执行。Portal smoke 会创建用户、改角色/禁用用户并启动会议；本轮未运行，以避免未经确认的数据副作用。

## 当前结论与后续

- 本审计阶段不提出无证据的产品代码修复；01–12 已记录候选代码映射，其中 11 已于 2026-12-18 经主人决策实现免验证码首管理员初始化（契约与降级逻辑已有自动化测试），其余画板维持候选映射。完整节点几何提取和浏览器渲染比对尚未全部完成，不能将候选映射或接口实现视为视觉匹配。后续逐条把有证据项目标为 `fix` 或 `met`，并保存双主题/窄屏验收证据。
- 必须继续执行的验收：所有对应 Portal 路由及会议组件的 light/dark 浏览器验证；Portal/admin modal 与两侧 panel 的窄视口溢出检查；空/加载/错误、权限和关闭语义检查。通过前不能宣称视觉对齐完成。
- 本清单是结构审计，不代表提交或产品代码变更；没有修改 API、服务端、部署文件或设计稿。
