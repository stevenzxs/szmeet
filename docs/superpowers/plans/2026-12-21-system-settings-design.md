# 系统管理设置页设计补充计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在既有会议套件 OpenPencil 设计稿追加系统管理浅色/深色画板，并同步更新 `openpencil-ui-production` 技能规则。

**Architecture:** 复用现有管理页侧栏、面包屑、内容卡片及 light/dark token，不改动已有 28 张画板。系统管理主内容按主题、SMTP 发件配置、会议纪要服务分区；注册规则属于注册页行为。百炼/会管理平台字段依用户提供的参考图呈现，不推断截图中未说明的配置字段。

**Tech Stack:** OpenPencil MCP、Markdown 技能说明。

**Spec:** 本次对话中用户确认的“系统管理页”设计说明。

## Global Constraints

- 新增 2 张 1440×900 画板，分别命名 `15 系统管理 · light`、`15 系统管理 · dark`。
- 保留 `D:\code\plugNmeet\docs\ui\meeting-suite-20261219.fig` 中现有 28 张画板，不覆盖、不重做。
- 注册页行为固定为：首次注册无需邮箱验证码并创建管理员；之后注册必须验证邮箱并创建普通用户。系统管理邮箱设置只负责 SMTP 发件服务，不能把注册规则画成开关。
- SMTP 设置包括服务器、端口、加密方式、用户名、密码、发件人地址/名称及发送测试邮件操作。
- 会议纪要服务可在“阿里百炼”和“会管理平台”之间切换；配置字段依截图，不凭空增加。
- 主题入口延续现有横向图标 + 文字规则，两个主题版本内容与几何一致。

## Review Focus

- light/dark 画板信息架构或字段不一致：回读两张完整树并对照共同区块与字段。
- 两个服务提供商的字段被臆造或遗漏：对照用户参考图逐项核验。
- 追加操作影响已有画板或保存目标错误：操作前后比较根画板清单，并检查保存路径。
- 主题切换图标/文字堆叠或关键文本不可读：预览两主题并运行字体与可访问性检查。

---

### Task 1: 追加系统管理双主题设计

**Files:**
- Modify: `D:\code\plugNmeet\docs\ui\meeting-suite-20261219.fig`
- Create/modify: `D:\code\plugNmeet\docs\ui\meeting-suite-20261219-design.md`

- [x] 重新发现 OpenPencil 文档与页面，读取现有管理画板样式及两张会议纪要设置参考图。
- [x] 在空白画布区追加 `15 系统管理 · light` 与 `15 系统管理 · dark`，包含主题设置、SMTP 发件配置、测试邮件操作及会议纪要服务切换/对应设置。
- [x] 回读两张画板结构，确认尺寸、命名、SMTP 字段成对一致；检查字体状态、可访问性 lint、重叠并导出预览。
- [x] 保存并同步修订设计稿，核对 30 张画板且原 28 张均保留；更新设计说明中的画板清单与验收结果。

### Task 2: 更新生产设计技能

**Files:**
- Modify: `C:\Users\ZL\.orca\bots\ui\skills\openpencil-ui-production\references\default-meeting-suite.md`
- Modify: `C:\Users\ZL\.orca\bots\ui\skills\openpencil-ui-production\references\quality-gate.md`
- Modify: `C:\Users\ZL\.orca\bots\ui\skills\openpencil-ui-production\references\design-system.md`

- [x] 将默认会议套件范围更新为 15 区域 × light/dark = 30 张，并增加系统管理设置页内容说明。
- [x] 增加邮箱注册角色/验证码规则及会议纪要双提供商配置的质量检查项，注明 provider 字段须以用户参考资料为准。
- [x] 确认技能文档明确区分 SMTP 发件配置和注册页验证/角色规则。

