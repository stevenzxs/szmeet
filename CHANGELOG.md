# Changelog

本项目作为独立产品仓库维护，上游 Plug-N-Meet 源码已纳入 `upstream/` 并锁定版本，上游更新不会影响本仓库既有版本的构建与发布。

## [0.1.0] - 2026-12-14

首个独立技术基线版本（P0）。

### 包含内容
- **单仓库源码基线**：完整纳入 `plugnmeet-server v2.5.7`、`plugnmeet-client v2.5.6`、`plugnmeet-recorder v2.3.2`（保留 MIT 许可证，无嵌套 `.git`），记录于 `contracts/upstream.lock.json`。
- **独立构建与运行**：日常构建不依赖上游仓库；构建与运行镜像均锁定版本/digest；支持通过 `GITHUB_PROXY`（默认 `https://ghproxy.stevenzxs.cn/`）加速手动同步上游。
- **本地会议环境**：`deploy/dev/` 一键编排 MariaDB、Redis、NATS、LiveKit 与 `plugnmeet-api`，`npm run dev:setup` / `dev:up` / `smoke:meeting` 跑通双浏览器多人音视频入会、设备开关与离开同步。
- **上游扩展点地图**：`docs/architecture/upstream-extension-points.md` 明确 10 个能力域、39 个上游路径，作为后续身份、会议 UI 与 AI 定制的契约依据。
- **AI 链路 Spike**：`spikes/bailian-pipeline/` 实现独立于录制的音频流 → 阿里云百炼实时 ASR（仅最终句、100ms 实时 pacing）→ 通义结构化纪要，含本地假 WebSocket 协议测试与缺密钥显式报错。

### 已知待办
- 百炼真实云端冒烟需注入 `DASHSCOPE_API_KEY` 后执行。
- 账户/邮箱验证码/RBAC（计划 2）、会议与后台 UI 定制（计划 3）、实时 AI 纪要与独立录制接入（计划 4）尚未开始。
