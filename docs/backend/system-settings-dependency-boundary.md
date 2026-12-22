# 系统设置模块依赖边界说明

## 结论

`pkg/models/product_admin_system_settings.go` 当前没有独立可跑的单元测试，不是因为系统设置逻辑复杂，而是因为 `pkg/models` 这个包被过重的历史依赖卡住了。

这类依赖不应继续留在系统设置链路里。

## 为什么不应该有这些重依赖

系统设置的核心职责只是：

- 保存主题、SMTP、会议纪要配置
- 合并双 Provider 配置
- 对敏感字段脱敏
- 在服务端运行时读取所选方案配置

这些逻辑本质上只依赖：

- 基础类型
- JSON 编解码
- 加解密
- 简单校验
- 配置合并

它不应该直接继承以下重依赖：

- Azure Speech SDK
- LiveKit media-sdk / opus
- Insights Agent 全量运行时
- 会议室主流程相关实现

原因很简单：

**系统设置是配置域，不是音视频推理域。**

只要让配置域依赖推理域，配置域的编译、测试、演进都会被不必要地拖重。

## 当前卡点的本质

当前卡点是包边界问题，不是业务复杂度问题。

具体表现是：

- `pkg/models` 同时承担会议、纪要、系统设置、Insights 等职责
- 旧 Provider 代码仍留在仓库并参与编译依赖
- 系统设置 model 与 `pkg/services/insights` 等大包耦合
- 结果只是测一个配置合并或脱敏函数，也会把整个 Speech SDK 依赖链拉进来

这会导致：

- 单元测试无法独立运行
- 编译时间变长
- 环境要求变高
- 小问题被底层库放大成“整包不可用”

## 合理边界

系统设置链路应该满足以下边界：

1. `pkg/systemsettings/*` 只包含纯逻辑
2. `pkg/models` 不再承载系统设置纯逻辑
3. `pkg/models/product_admin_system_settings.go` 不应再作为系统设置逻辑的最终落点
4. 系统设置接口层可以保留在 controller，但 model 层应迁出 `pkg/models`
5. 新系统设置模块不得反向依赖 `pkg/models` 或 `pkg/services/insights`

## 拆包完成标准

“完成拆包”不是只抽几个函数，而是要满足下面这些验收点：

### 1. 系统设置代码迁出 `pkg/models`

目标状态：

- 系统设置 DB 访问、配置读写、脱敏、合并、运行时组装，不再放在 `pkg/models/product_admin_system_settings.go`
- 新落点建议为：`pkg/services/systemsettings` 或 `pkg/systemsettings/store`

### 2. 系统设置模块可独立测试

目标状态：

- 不依赖 Azure Speech SDK
- 不依赖 LiveKit media-sdk
- 不依赖 `pkg/services/insights`
- 可直接在 Linux/WSL 下执行相关单元测试

### 3. 对外行为不变

目标状态：

- `/api/v1/admin/system-settings` 路由不变
- 请求体与响应体不变
- 错误码与关键错误分支不回退
- SMTP 密码保留逻辑不回退
- 会议纪要双 Provider 独立保存不回退
- `*Configured` 脱敏规则不回退

### 4. `pkg/models` 不再因系统设置测试被拖垮

目标状态：

- 即使 `pkg/models` 仍保留会议/Insights 相关重依赖
- 系统设置相关测试也不再依赖 `pkg/models`
- 不再出现“测系统设置却被 Speech SDK 卡住”的情况

## 建议目标结构

建议把系统设置最终整理成下面这种边界：

```text
pkg/systemsettings/types       # 纯类型
pkg/systemsettings/crypto      # 加解密
pkg/systemsettings/merge       # 配置合并与校验
pkg/systemsettings/sanitize    # 响应脱敏
pkg/systemsettings/runtime     # 运行时配置组装
pkg/services/systemsettings    # DB 读写与业务编排（迁出 pkg/models）
pkg/controllers                # 继续只做 HTTP 入口
```

如果暂时不新建 `pkg/services/systemsettings`，至少也应做到：

- `pkg/models/product_admin_system_settings.go` 被移除或仅保留极薄适配层
- 系统设置主实现落在独立轻量包中

## 对“不要有卡点”的理解

“不要有卡点”应理解为：

- 不为系统设置单测要求整套会议/音视频依赖先编译通过
- 不把 Azure Speech SDK 当作系统设置模块的必要前置条件
- 不要求为了测配置逻辑去安装与配置无关的原生 SDK
- 系统设置相关测试可以独立运行、独立失败、独立修复

## 下一步建议

当前已经完成第一阶段拆包，但还没完成“系统设置彻底迁出 `pkg/models`”。

下一步建议执行：

1. 新建 `pkg/services/systemsettings`
2. 将 `ProductAdminSystemSettingsModel` 迁出 `pkg/models`
3. 更新 controller 依赖注入
4. 删除 `pkg/models/product_admin_system_settings.go`
5. 回归验证系统设置六端点行为不变

这一步完成后，才能真正消除：

- `pkg/models/product_admin_system_settings.go` 无独立单测的问题
- 系统设置测试被 Speech SDK 卡住的问题
