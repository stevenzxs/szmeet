# P0 阿里云百炼 ASR + 通义总结最小链路核验报告

日期：2026-12-14
代码目录：`spikes/bailian-pipeline/`

## 1. 已完成验证（本地容器实测通过）

执行命令：
```bash
docker run --rm -v plugnmeet-go-mod-cache:/go/pkg/mod -v plugnmeet-go-build-cache:/root/.cache/go-build \
  -v <repo>/spikes/bailian-pipeline:/src -w /src golang:1.27 go test -v ./...
```

结果：**PASS（5/5）**
- `TestRunPipelineWithoutRecording`：`RunPipeline` 仅接收音频流 `io.Reader`，将 ASR 转写片段（含说话人、起止毫秒、文本）汇总后交给 `Summarizer` 生成结构化纪要，全程不依赖 recorder 或录制文件。
- `TestCLIMissingAPIKeyExitsWithCode2`：编译真实 CLI 二进制并在缺少 `DASHSCOPE_API_KEY` 时运行，验证退出码为 `2` 且 stderr 输出 `MISSING_DASHSCOPE_API_KEY`，不发生静默降级。
- `TestBailianASREmitsOnlyFinalSentencesAndPacesRealtime`：通过本地假 WebSocket 服务验证**仅输出 `sentence_end=true` 且非 `heartbeat` 的最终句**（忽略中间态修订结果），且 3,200 字节 PCM 块按 **100ms 实时速率**发送。
- `TestBailianASRStartupTaskFailedReturnsError`：启动等待 `task-started` 阶段若收到 `task-failed`，立即返回真实 `error_code/error_message`。
- `TestBailianASRPacingRespectsContextCancellation`：音频发送与 pacing 等待均响应 `ctx.Done()` 取消。

> **计划 4 集成契约**：上游 `task_transcription.go` 为每位参会者单独建立 `TranscriptionStream`（按 LiveKit `userId` 区分），Paraformer 实时识别本身不做声纹分离，接入时需将 `Speaker` 填充为上游传入的 `userId`；spike 中的 `"speaker"` 仅为占位符。

## 2. 适配器契约

| 组件 | 默认配置 | 说明 |
| --- | --- | --- |
| `BailianASR` | `paraformer-realtime-v2`，`wss://dashscope.aliyuncs.com/api-ws/v1/inference` | 发送 `run-task` → 等待 `task-started` → 流式发送 PCM16 16kHz 二进制帧 → 解析 `result-generated` 为 `TranscriptSegment` → `finish-task` 等待 `task-finished`；可用 `BAILIAN_ASR_MODEL` 覆盖模型 |
| `QwenSummarizer` | `qwen-plus`，`https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions` | 使用 OpenAI 兼容接口与 `response_format: {"type":"json_object"}` 输出 `Summary{overview, decisions, action_items}`；可用 `BAILIAN_LLM_MODEL` 覆盖模型 |

## 3. 云端真实冒烟状态

**状态：待人工注入密钥后执行云端冒烟（当前环境未提供 `DASHSCOPE_API_KEY`，未执行、不伪造结果）。**

注入密钥后执行命令：
```bash
DASHSCOPE_API_KEY=<your-key> docker run --rm -e DASHSCOPE_API_KEY \
  -v plugnmeet-go-mod-cache:/go/pkg/mod -v plugnmeet-go-build-cache:/root/.cache/go-build \
  -v <repo>/spikes/bailian-pipeline:/src -w /src golang:1.27 \
  go run ./cmd/spike --audio testdata/sample.wav
```

## 4. 对计划 4 的指导结论

上游 `plugnmeet-server v2.5.7` 已在 `pkg/services/insights/room_agent.go` 中通过 LiveKit `JoinWithToken(..., WithAutoSubscribe(false))` 直接订阅房间内 `media.PCM16Sample` 音频流，并在 `pkg/services/insights/task_transcription.go` 中通过 `insights.Provider.CreateTranscription` 消费 PCM 流。因此计划 4 应在 `upstream/plugnmeet-server/pkg/insights/providers/bailian` 实现 `insights.Provider` / `TranscriptionStream` 接口，将本 spike 验证过的百炼协议接入 `insights_service.go` 的 `NewProvider` 工厂，而非另起独立录音文件处理服务。
