# plugNmeet 快速会议实时转写 / 会中总结 / 会后纪要专项验收报告

## 1. 测试元信息

| 项目 | 内容 |
|---|---|
| 专项 | 快速会议实时转写、会中总结、会后纪要 |
| 目标 | `http://localhost/`（本机 Docker 部署） |
| 执行人 | Orca dispatched worker / automated browser QA |
| 执行窗口 | 2026-12-22 17:13–18:31；2026-12-23 09:10 恢复会话并整理报告 |
| 测试账户 | 管理员账户 `admin`（密码不记录、不保存） |
| 测试房 | 由“快速会议”按钮创建的独立测试房，多个临时房仅用于链路定位 |
| 测试原则 | 仅测试，不改业务代码，不提交；浏览器链路为主，API 仅作辅助证据；截图与报告不含令牌/密钥 |
| 报告结论 | **BLOCKED（环境配置阻塞）**：可进入快速会议并打开“会议纪要”右栏，但无法启用会议级 AI/转写开关，实时转写、会中总结、会后纪要未能进入真实功能验证 |

---

## 2. 环境与版本证据

| 证据项 | 结果 |
|---|---|
| 仓库版本 | `dbb1b6dde182af35f2fe00659c7be9607aacf802`，2026-12-22 17:17:08 +08:00，`Merge pull request #1 from stevenzxs/stevenzxs/i-need-to-check` |
| 工作区 | `main...origin/main`，无业务代码改动；仅新增测试证据与报告 |
| 部署形态 | 本机 Docker Compose：`deploy/dev/compose.yaml` |
| 服务端容器 | `plugnmeet-dev-plugnmeet-api-1`，镜像 `mynaparrot/plugnmeet-server:base@sha256:0ba248...` |
| 客户端入口 | Caddy `http://localhost` → `upstream/plugnmeet-client/dist`；portal 为 `/portal.html` |
| API 健康 | 开始验收时 `http://localhost/` 与 `http://localhost:8080/healthCheck` 可访问；2026-12-23 恢复时 Docker Desktop 曾不可用，启动本地 Docker Desktop 后 portal 恢复 HTTP 200，服务端容器 healthy |
| 配置关键项 | `deploy/dev/config/plugnmeet.yaml` 与渲染配置含 `insights.enabled: false` |
| 实现文档 | `IMPLEMENTATION_SUMMARY.md` 记录 Bailian provider 与会议纪要注入实现；“Pending Integration Tests” 与实际浏览器验收阻塞相符 |

---

## 3. 实际测试路径与操作步骤

1. 通过门户正常登录管理员账户，进入“我的会议”首页。
2. 点击“快速会议”，服务端创建 9 位会议号并返回入会 token。
3. 进入会前“麦克风和摄像头首选项”，使用真实浏览器媒体权限启用麦克风与摄像头。
4. 点击“加入”，进入视频页；服务端日志可见 MICROPHONE/CAMERA `track_published` webhook。
5. 点击底栏“会议纪要”，右栏成功打开“会议纪要”面板。
6. 尝试通过“开启实时转写与 AI 纪要”文案、右栏设置入口、底部 AI 发送入口查找可启用开关。
7. 另用合成中文语音文件做浏览器音频准备与麦克风回路检查，未注入 transcript、未使用真实会议音频。
8. 通过脱敏 API 响应核对系统设置中的会议纪要配置状态（只输出布尔配置位，不保存 token）。
9. 复核代码路径，定位为何右栏不展示可启用 AI 功能。

---

## 4. 逐项验收结果

| 验收项 | 结果 | 证据 | 说明 |
|---|---:|---|---|
| 管理员正常登录 | ✅ 通过 | `artifacts/test-reports/quick-meeting-notes-20261222/01_home.png` | 门户登录成功并进入“我的会议”。 |
| 点击快速会议创建独立测试房 | ✅ 通过 | `02_landing.png`、`03_devices.png`、服务端 room create/join token 日志 | 多次创建快速会议房，未使用用户提供的短时效入会链接。 |
| 进入视频页并发布麦克风/摄像头 | ✅ 通过 | `04_room.png`、服务端 `track_published` webhook 日志 | 浏览器媒体链路可达，MICROPHONE/CAMERA track 均发布。 |
| 点击底栏“会议纪要”打开右栏 | ✅ 通过 | `05_minutes.png` | 右栏正常打开，显示“会议概览”。 |
| 启用会议级实时转写 / AI 纪要开关 | ❌ 阻塞 | `05_minutes.png`、`06_minutes_enable.png`、`08_ai_chat.png` | 面板显示“未开启 AI 会议纪要服务”，未出现可用“立即配置 AI 服务”按钮；设置弹窗内容为空。 |
| 使用合成中文语音经浏览器测试麦克风 | ✅ 准备与基础链路通过，端到端未进入 | `synth_chinese.wav` | 已生成中文合成语音并在浏览器中播放/采集验证；由于 AI/转写开关不可启用，未能作为会议转写输入跑通。 |
| 右栏出现实际实时转写 | ⏭️ 未测 | — | 被 `insights.enabled=false` 阻塞，未生成实时转写。 |
| 会中总结含样本相关内容 | ⏭️ 未测 | — | 会中总结服务未启用，不能验证与合成样本相关内容。 |
| 结束自己创建的房间 | ✅ 通过 | 服务端 room-end/analytics 日志；恢复后 DB 复核 | 关闭测试浏览器/会话后又复核到 3 个本次测试房仍 active，已仅结束这 3 个；最终无 active 测试房残留，未触碰他人房间。 |
| 正常 UI 查验最终纪要生成及内容 | ⏭️ 未测 | — | 房内需先允许 insights/AI 功能；当前配置下无最终纪要生成入口。 |
| API 辅助证据 | ✅ 通过 | 脱敏系统设置摘要 | 会议纪要 provider/configured 位可读，密钥不落盘；API 证据未替代浏览器链路。 |

---

## 5. 阻塞定位：失败与未测边界

### 5.1 直接现象

- 视频页底栏“会议纪要”可打开。
- 右栏状态为：
  - `转写未开启`
  - `AI 纪要未开启`
  - `未开启 AI 会议纪要服务`
  - `服务端尚未配置或未允许 AI 纪要能力...`
- 右栏未出现可供点击的“立即配置 AI 服务”按钮；通过发送按钮打开的 `Insights AI 设置` 弹窗只有标题和空内容。

### 5.2 配置与代码定位

- 部署配置：`deploy/dev/config/plugnmeet.yaml` / `deploy/dev/.rendered/plugnmeet.yaml`
  - `insights.enabled: false`
- 服务端房间默认逻辑：`upstream/plugnmeet-server/pkg/models/room_create.go`
  - 房间创建时若 `InsightsFeatures.IsAllow` 为真，但 `m.app.Insights == nil || !m.app.Insights.Enabled`，会将 `InsightsFeatures.IsAllow` 置为 `false`。
- 前端右栏逻辑：`upstream/plugnmeet-client/src/components/insights-ai/minutesPanel.tsx`
  - `transcriptionAllowed`、`aiAllowed`、`summarizationAllowed` 均依赖房间 metadata 中的 insights/AI allow 位；allow 位为 false 时展示未配置态。
- 前端设置弹窗逻辑：`upstream/plugnmeet-client/src/components/insights-ai/index.tsx`
  - `aiFeatures.isAllow` 为 false 时不生成可用设置页内容。

### 5.3 判定

- 这不是“已启用但功能无输出”的产品失败，而是**部署级 insights 总开关关闭导致房间级功能不可暴露**。
- 因任务边界禁止修改全局配置、禁止重启共享服务，本次未将 `insights.enabled` 改为 true，也未重启服务端。
- 因此以下项目属于**未测**，不能记为功能失败：
  - 百炼实时 ASR 真实云端识别；
  - 右栏实时转写文本；
  - 会中总结内容相关性；
  - 会后纪要生成与内容质量。

---

## 6. 脱敏证据清单

| 类型 | 路径 | 内容 |
|---|---|---|
| 门户首页 | `artifacts/test-reports/quick-meeting-notes-20261222/01_home.png` | 登录后的“我的会议” |
| 快速会议会前页 | `artifacts/test-reports/quick-meeting-notes-20261222/02_landing.png` | 创建快速会议后的设备首选项 |
| 设备已启用 | `artifacts/test-reports/quick-meeting-notes-20261222/03_devices.png` | 麦克风/摄像头已选择，出现“加入” |
| 视频页 | `artifacts/test-reports/quick-meeting-notes-20261222/04_room.png` | 已进入测试会议 |
| 会议纪要右栏 | `artifacts/test-reports/quick-meeting-notes-20261222/05_minutes.png` | 右栏打开但 AI 纪要未配置 |
| 启用尝试 | `artifacts/test-reports/quick-meeting-notes-20261222/06_minutes_enable.png` | 尝试开启后仍未出现可用开关 |
| AI 设置弹窗 | `artifacts/test-reports/quick-meeting-notes-20261222/08_ai_chat.png` | 设置弹窗内容为空 |
| 合成中文语音 | `artifacts/test-reports/quick-meeting-notes-20261222/synth_chinese.wav` | 合成中文样本，无真实会议音频 |
| 生成脚本 | `artifacts/test-reports/quick-meeting-notes-20261222/generate_speech.ps1` | 本地 TTS 生成脚本，无密钥 |
| 报告 | `docs/test/reports/test-report-quick-meeting-notes-20261223-0915.md` | 本报告 |

> 已删除临时保存的登录响应文件，不保留 token；截图不包含 access token、API key、密码或云密钥。  
> 测试期间曾将会议纪要 `enabled` 位临时置为 `true` 以核对 UI；报告前已恢复为原始 `false`。

---

## 7. 结论、剩余阻塞与建议

### 7.1 结论

本次专项验收 **未能进入实时转写/会中总结/会后纪要的真实功能链路**。已完成从管理员登录、快速会议创建、浏览器入会、麦克风/摄像头发布、打开会议纪要右栏的全部可达 UI 链路；阻塞点为当前本地部署的 `insights.enabled=false`，导致房间 metadata 中 insights/AI 功能被关闭，会议级开关无法在 UI 中出现。

### 7.2 剩余阻塞

1. 需要授权调整部署级 `insights.enabled: true`，并按部署流程重启/重建服务端后复测。
2. 需要确认百炼 ASR/LLM 配置在目标环境可用；本次仅核对了脱敏配置位，未进行云端真实识别。
3. 若仍要求“不改全局配置”，则本环境无法完成该专项的真实链路验收，只能维持当前“可达最深点”的结论。

### 7.3 建议复测步骤

1. 在授权窗口内将 `deploy/dev/config/plugnmeet.yaml` 的 `insights.enabled` 设为 `true`，重新渲染/重启本机 dev 部署。
2. 重新走门户登录 → 快速会议 → 会前启用麦克风/摄像头 → 视频页 → 会议纪要右栏。
3. 开启会议级实时转写与 AI 纪要。
4. 播放合成中文语音样本，通过浏览器麦克风采集，不用注入 transcript。
5. 验证右栏实时转写、会中总结样本相关性、结束后最终纪要生成与内容。
6. 仅结束测试创建房间，保留他人房间，不复用短时效外部链接。
