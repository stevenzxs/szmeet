# plugNmeet 快速会议实时转写 / 会中总结 / 会后纪要复测报告（insights 默认开启后）

## 1. 测试元信息

| 项目 | 内容 |
|---|---|
| 专项 | 快速会议实时转写、会中总结、会后纪要 |
| 目标 | `http://localhost/`（本机 Docker 部署） |
| 执行人 | Orca dispatched worker / automated browser QA |
| 本轮窗口 | 2026-12-23 09:45–10:40 |
| 前置说明 | 本报告是在 `test-report-quick-meeting-notes-20261223-0915.md` 之后，按“`insights.enabled=true` 应为默认开启”的确认继续复测的结果 |
| 测试账户 | 管理员账户 `admin`（密码不记录、不保存） |
| 测试房 | 本轮新建多个独立快速会议房，仅用于复测定位；未使用用户提供的短时效入会链接 |
| 测试原则 | 仅测试，不改业务代码，不提交；浏览器链路为主，API/日志仅作脱敏辅助证据；不保存 token、密码、云密钥 |

---

## 2. 默认配置来源与差异结论

| 核对项 | 结论 |
|---|---|
| checked-in 默认配置来源 | `deploy/dev/config/plugnmeet.yaml` |
| 本轮前渲染配置 | `deploy/dev/.rendered/plugnmeet.yaml` |
| 本轮前默认值 | 两处均为 `insights.enabled: false` |
| 与验收预期的关系 | 用户已明确默认应为开启；因此 checked-in 默认值与验收预期不一致 |
| 参考默认值 | `upstream/plugnmeet-server/config_sample.yaml` 中 `insights.enabled: true`，支持“默认开启”的预期 |
| 已执行动作 | 已将 checked-in 默认配置 `deploy/dev/config/plugnmeet.yaml` 本地改为 `insights.enabled: true`（未提交），执行 `npm run dev:render` 并重建/重启 `plugnmeet-dev-plugnmeet-api-1` |
| 当前未提交差异 | 仅 `deploy/dev/config/plugnmeet.yaml: insights.enabled false -> true`；临时 Caddy/客户端 public URL 网关改动已恢复 |
| 渲染结果 | `deploy/dev/.rendered/plugnmeet.yaml` 当前为 `insights.enabled: true` |
| 额外缺口 | 当前 dev 默认配置仍缺少 `insights.providers/services`；`deploy/dev/.env` 仅有空的 `DASHSCOPE_API_KEY` 名称，未配置可用值。因此仅开启 `insights.enabled` 还不足以运行真实 ASR/纪要服务 |

---

## 3. 复测环境与操作路径

### 3.1 环境处理

- 本机 Windows TCP 排除范围包含 `8034-8133`，导致 `8080/7880/8222` 无法作为宿主机端口绑定；复测期间临时使用 Caddy `localhost:80` 作为浏览器入口/API/LiveKit/NATS WebSocket 网关。
- 复测完成后已恢复 Caddy 原配置、恢复客户端 `dist/assets/config.js` 的 `serverUrl: http://localhost:8080`，并保留 checked-in 配置中唯一未提交差异：`insights.enabled: true`。
- 恢复后验证：portal `HTTP 200`；`plugnmeet-dev-plugnmeet-api-1` healthy；容器内 `/healthCheck` 返回 `Healthy`；active 测试房为 `0`。

### 3.2 浏览器实际路径

1. 门户正常登录 `admin`。
2. 点击“快速会议”创建独立测试房。
3. 会前页启用麦克风和摄像头。
4. 进入视频页，确认 MICROPHONE/CAMERA track 发布。
5. 点击底栏“会议纪要”，右栏正常打开。
6. 开启会议摘要开关并点击“启动服务”。
7. 从“更多选择 → 转录和翻译 → 语音转录”打开会议级转写设置，启用转录开关并尝试选择口语/用户后点击“启用服务”。
8. 通过浏览器播放合成中文语音样本 `synth_chinese.wav`，未注入 transcript、未使用真实会议音频。
9. 尝试结束测试房；浏览器关闭后服务端 `room_finished` webhook 自动完成房间结束流程。

---

## 4. 逐项验收结果

| 验收项 | 结果 | 证据 | 说明 |
|---|---:|---|---|
| 默认配置来源核对 | ✅ 通过 | `server-config-log-excerpt-20261223.txt` | 原 checked-in 与 rendered 默认均为 `false`；已按默认开启预期本地修正 checked-in 配置并渲染。 |
| 更新/渲染并重建 API | ✅ 通过 | `deploy/dev/.rendered/plugnmeet.yaml`、`docker compose ps` | API 已重建并 healthy。 |
| 门户正常登录 | ✅ 通过 | `r2_01_home.png` | 登录成功进入门户。 |
| 快速会议创建独立测试房 | ✅ 通过 | `r2_02_prejoin_enabled.png`、`r2_03_room.png` | 新快速会议创建并入会。 |
| 视频页打开会议纪要右栏 | ✅ 通过 | `r2_04_minutes.png` | 与上轮不同，`insights.enabled=true` 后右栏出现“启用会议摘要/启动服务”。 |
| 出现可用会议级开关 | ✅ 通过 | `r2_04_minutes.png`、`r2t3_02_modal.png` | 会议摘要开关和“转录和翻译/语音转录”入口可见。 |
| 开启 AI 纪要 | ❌ 失败（配置缺失） | `r2_07_summary_enabled.png`、`r2_result.json` | 开关可点击，但状态仍为“AI 纪要未开启”，右栏报 `agent failed to process task: failed to manage local agent`。 |
| 开启实时转写 | ❌ 失败（配置缺失） | `r2t3_03_enabled_options.png`、`r2t3_05_enable_result.png`、`r2t3_result.json` | 转录开关可打开，但没有可选择的口语；点击“启用服务”提示“必须至少选择一种口语。” |
| 使用合成中文语音通过浏览器麦克风测试 | ✅ 样本已播放，ASR 未进入 | `synth_chinese.wav`、`r2_12_audio_sample_1.png`–`r2_12_audio_sample_8.png` | 合成中文语音经浏览器播放；由于转写服务未启用，未产生真实转写。 |
| 右栏实际实时转写 | ⏭️ 未测 | — | 被 transcription provider/service 缺失阻塞。 |
| 会中总结含样本相关内容 | ⏭️ 未测 | — | meeting summarizing agent 未启动成功。 |
| 仅结束自己创建的测试房 | ✅ 通过 | DB 复核 | 尝试 UI 结束后，浏览器关闭触发 `room_finished`；最终 active 测试房为 `0`，未触碰他人房间。 |
| 正常 UI 查验最终纪要 | ⏭️ 未测 | DB 复核 | 相关测试房仅有 `MEETING_ANALYTICS`，无 `MEETING_SUMMARY`/纪要 artifact。 |

---

## 5. 阻塞与失败定位

### 5.1 直接阻塞

1. `deploy/dev/config/plugnmeet.yaml` 当前只改为 `insights.enabled: true`，但仍没有 `insights.providers` 与 `insights.services`。
2. 服务端日志明确报：
   - `service 'meeting_summarizing' is not defined in config`
   - 因而 AI 纪要 agent 启动失败：`failed to manage local agent`
3. 实时转写设置页无法选择口语，前端校验返回：
   - `必须至少选择一种口语。`
   - 根因仍是 transcription provider/service 未配置，支持语言列表无法从 provider 获取。
4. `deploy/dev/.env` 中 `DASHSCOPE_API_KEY` 为空；未保存、未输出云密钥。

### 5.2 判定

- 本轮不再阻塞在 `insights.enabled=false`；该默认值问题已修正并复测。
- 当前阻塞已下移到 **Bailian provider/service 运行时配置缺失**：必须补充 `insights.providers.bailian` 与 `services.transcription`、`services.meeting_summarizing` 后，真实 ASR 和纪要链路才可能运行。
- 因上述配置缺失，以下项目仍是“未测”，不能记为功能本身已通过或失败：
  - 百炼实时 ASR 真实云端识别；
  - 右栏实时转写文本；
  - 会中总结与样本内容相关性；
  - 会后纪要生成与最终内容。

---

## 6. 脱敏证据清单

| 类型 | 路径 | 内容 |
|---|---|---|
| 登录后首页 | `artifacts/test-reports/quick-meeting-notes-20261222/r2_01_home.png` | 门户登录成功 |
| 会前设备启用 | `artifacts/test-reports/quick-meeting-notes-20261222/r2_02_prejoin_enabled.png` | 快速会议创建后启用麦克风/摄像头 |
| 视频页 | `artifacts/test-reports/quick-meeting-notes-20261222/r2_03_room.png` | 已进入测试会议 |
| 会议纪要右栏 | `artifacts/test-reports/quick-meeting-notes-20261222/r2_04_minutes.png` | 出现“启用会议摘要”和“启动服务” |
| AI 纪要启动失败 | `artifacts/test-reports/quick-meeting-notes-20261222/r2_07_summary_enabled.png` | 开关开启但状态未生效并显示 agent 错误 |
| 更多菜单 | `artifacts/test-reports/quick-meeting-notes-20261222/r2_08_more_menu.png` | “转录和翻译”入口可见 |
| 转写设置 | `artifacts/test-reports/quick-meeting-notes-20261222/r2t3_02_modal.png`、`r2t3_03_enabled_options.png` | 语音转录设置页和启用后选项区 |
| 转写启用失败 | `artifacts/test-reports/quick-meeting-notes-20261222/r2t3_05_enable_result.png`、`r2t3_result.json` | 提示“必须至少选择一种口语。” |
| 合成中文语音样本 | `artifacts/test-reports/quick-meeting-notes-20261222/synth_chinese.wav` | 非真实会议音频 |
| 播放样本过程截图 | `artifacts/test-reports/quick-meeting-notes-20261222/r2_12_audio_sample_1.png`–`r2_12_audio_sample_8.png` | 浏览器播放合成语音期间面板无转写 |
| 配置/日志摘录 | `artifacts/test-reports/quick-meeting-notes-20261222/server-config-log-excerpt-20261223.txt` | 未提交配置差异、渲染结果、脱敏日志摘录 |
| 本报告 | `docs/test/reports/test-report-quick-meeting-notes-20261223-1040.md` | 本轮复测结论 |

> 未保存登录 token、密码或云密钥；临时 Caddy 网关配置不包含密钥，仅用于解释本机端口排除导致的测试路径。

---

## 7. 结论、默认配置差异结论与后续动作

### 7.1 结论

本轮已验证：`insights.enabled=true` 作为默认开启后，快速会议内确实会出现会议纪要右栏和会议级 AI/转写入口。  
但真实功能仍未跑通：AI 纪要启动失败，实时转写无法选择口语并启用；最终纪要未生成。当前最深阻塞是 **Bailian provider/services 未在 dev 默认配置中定义**，而不是 `insights.enabled` 仍为 false。

### 7.2 默认配置差异结论

- checked-in 默认配置本轮前确实为 `insights.enabled: false`，与“默认开启”的验收预期不一致。
- 已在 `deploy/dev/config/plugnmeet.yaml` 本地改为 `true` 并渲染/重启，未提交。
- 若该默认应长期生效，需要提交此配置差异；若生产/其他环境另有配置源，也应对齐同一预期。

### 7.3 后续需要行动

1. 在授权后补充 dev 默认配置的 Bailian provider/services（或使用等效安全配置注入），至少覆盖：
   - `insights.providers.bailian`
   - `services.transcription`
   - `services.meeting_summarizing`
2. 提供/注入可用 `DASHSCOPE_API_KEY` 与 workspace 配置，但不要在报告或聊天中输出密钥。
3. 重新渲染并重启 API 后复测：
   - 选择中文口语和当前用户；
   - 启用实时转写；
   - 播放合成中文语音；
   - 验证右栏实时转写；
   - 启用 AI 纪要并验证会中总结；
   - 结束后验证最终纪要 artifact/UI。
4. 若仍坚持不补 provider/services，则本专项只能结论为“UI 入口已恢复，真实 AI/转写功能因配置缺失未测”。
