# P0 单仓库基线与技术核验 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在单一产品仓库中导入锁定版本的 Plug-N-Meet 源码，跑通容器化构建、本地多人 Web 会议，并验证“会议音频 → 阿里云百炼 ASR → 通义总结”独立于录制的最小链路，为后续子系统开发锁定精确扩展点。

**Architecture:** 采用“单仓库直接定制”模式，将 `plugNmeet-server`、`plugNmeet-client`、`plugNmeet-recorder` 源码快照纳入 `upstream/`；产品自有脚本、契约、部署编排与 AI spike 放在独立目录。本机不安装 Go，统一用 `golang:1.27` Docker 容器执行服务端构建与测试，Node 24 + pnpm 执行客户端构建与仓库校验脚本。

**Tech Stack:** Git、Node.js v24（内置 `node:test`、`fetch`）、pnpm 12、Docker / Docker Compose v5、Go 1.27（容器内）、React + Vite（上游客户端）、Go Fiber v3 + GORM（上游服务端）、LiveKit、NATS（含 WebSocket/JetStream）、Redis、MariaDB、阿里云百炼（DashScope ASR + 通义千问 OpenAI 兼容接口）。

**Spec:**
- `docs/architecture/meeting-platform-architecture.md`
- `docs/frontend/meeting-web-design.md`

## 系列计划划分（本文件仅覆盖计划 1）

| 计划 | 范围 | 独立交付物 |
| --- | --- | --- |
| 计划 1（本文件） | 单仓库基线、上游导入、本地多人会议、扩展点审计、百炼 AI spike | 可本地运行的上游会议系统 + 扩展点地图 + AI 链路验证报告 |
| 计划 2 | 账户+密码登录、邮箱验证码注册、首管理员原子初始化、RBAC、后台用户管理（手动/随机密码） | 可注册/登录/鉴权并管理普通用户的身份子系统 |
| 计划 3 | 会议首页、预定对话框、会议室浅色/深色主题与工具栏面板、后台会议预定/会议历史 | 完整会议与后台 UI 工作流 |
| 计划 4 | 百炼实时 ASR、会中/会后通义纪要、独立录制与条件下载 | 端到端 AI 纪要与录制闭环 |

## Global Constraints

- 上游锁定版本：`plugNmeet-server` `v2.5.7`（commit `f84dd8b0144c64543ed0735daf19b6b6ec10c9a8`）；`plugNmeet-client` `v2.5.6`（commit `3f56d49936eebe2a49605878000cdb480c028f96`）；`plugNmeet-recorder` `v2.3.2`（commit `aaaf9ba29bebd9c53798a659640fb59eea0b2704`）。
- 保留所有上游 `LICENSE` 与版权声明，不将嵌套 `.git` 目录带入产品仓库。
- 本机不全局安装 Go；Go 构建与测试一律通过 `docker run --rm -v ... golang:1.27` 执行。
- 密钥（`DASHSCOPE_API_KEY`、API secret、数据库密码）只从环境变量或未入库的本地 `.env` 注入；`.env.example` 仅放占位符。
- 会议录制与 AI 转写/纪要相互独立：ASR 输入不得依赖 recorder 产物。
- 所有脚本与文本文件使用 LF 换行，避免 Windows CRLF 破坏容器内 shell 脚本。
- 脚本统一使用 Node 内置模块（`node:test`、`node:assert`、`node:child_process`、`fetch`），不引入额外测试框架。

## Review Focus

1. **容器地址与浏览器地址混用**：服务端容器访问 LiveKit 必须用 `http://livekit:7880`，而浏览器连接 LiveKit/NATS WS 必须用 `localhost`（如 `http://localhost:8222`），混用会导致页面能打开但无法入会 → 由 Task 4 的配置契约测试与双浏览器入会测试覆盖。
2. **NATS 鉴权或 JetStream 未就绪**：上游客户端依赖 NATS WebSocket 与 KV bucket，缺少 `nats-server.conf` 或健康等待会导致加入房间失败 → 由 Task 4 的健康检查与双浏览器 smoke 测试覆盖。
3. **上游快照夹带嵌套 `.git` 或许可证丢失**：会导致产品仓库无法跟踪上游目录或违反 MIT 条款 → 由 Task 2 的仓库结构测试覆盖。
4. **Windows CRLF 换行破坏容器脚本**：`sh` 脚本出现 `\r` 会报 `not found` → 由 Task 1 的 `.gitattributes` 与脚本换行测试覆盖。
5. **百炼密钥缺失或 ASR 静默依赖录制**：无 `DASHSCOPE_API_KEY` 时必须显式报 `MISSING_DASHSCOPE_API_KEY` 而非静默通过；无录制文件时 ASR 仍须可用 → 由 Task 6 的接口单测与 CLI 错误契约测试覆盖。

---

### Task 1: 初始化产品单仓库与基线校验脚本

**Files:**
- Create: `.gitattributes`
- Create: `.gitignore`
- Create: `contracts/upstream.lock.json`
- Create: `docs/operations/upstream-baseline.md`
- Create: `scripts/verify-upstream-baseline.mjs`
- Test: `scripts/verify-upstream-baseline.test.mjs`

**Interfaces:**
- Consumes: 无（首个任务）。
- Produces:
  - `contracts/upstream.lock.json`：`{ "components": [{ "name": "plugnmeet-server", "repo": "mynaparrot/plugNmeet-server", "tag": "v2.5.7", "commit": "f84dd8b0144c64543ed0735daf19b6b6ec10c9a8", "path": "upstream/plugnmeet-server" }, ...] }`
  - `validateLockfile(lock: object): string[]`（返回错误列表，空数组表示合法），供 Task 2 复用。

- [x] **Step 1: 编写失败的基线校验测试**

创建 `scripts/verify-upstream-baseline.test.mjs`，使用 `node:test` 断言：
1. `contracts/upstream.lock.json` 包含 server `v2.5.7`、client `v2.5.6`、recorder `v2.3.2` 及对应完整 40 位 commit SHA。
2. `.gitattributes` 包含 `* text=auto eol=lf`，确保 shell/yaml 在 Windows 上不会被转为 CRLF。

- [x] **Step 2: 运行测试确认失败**

Run: `node --test scripts/verify-upstream-baseline.test.mjs`
Expected: FAIL（提示无法读取 `contracts/upstream.lock.json`）。

- [x] **Step 3: 初始化 Git 仓库并实现基线文件**

Run: `git init -b main`
创建 `.gitattributes`（`* text=auto eol=lf`）、`.gitignore`（忽略 `node_modules/`、`.env`、`deploy/dev/.env`、`deploy/dev/data/`、`upstream/plugnmeet-client/dist/`、`upstream/plugnmeet-client/node_modules/`、`*.log`）、`contracts/upstream.lock.json`、`docs/operations/upstream-baseline.md` 与 `scripts/verify-upstream-baseline.mjs`（导出 `validateLockfile` 并支持 CLI 直接运行）。

- [x] **Step 4: 运行测试与 CLI 校验**

Run: `node --test scripts/verify-upstream-baseline.test.mjs && node scripts/verify-upstream-baseline.mjs`
Expected: PASS，CLI 输出 `upstream lockfile valid: 3 components`。

- [x] **Step 5: Commit**

```bash
git add .gitattributes .gitignore contracts docs/operations scripts
git commit -m "chore: initialize repository and upstream baseline manifest"
```

---

### Task 2: 导入锁定版本的上游源码快照

**Files:**
- Create: `scripts/import-upstream.mjs`
- Create: `upstream/plugnmeet-server/`（上游快照）
- Create: `upstream/plugnmeet-client/`（上游快照）
- Create: `upstream/plugnmeet-recorder/`（上游快照）
- Modify: `scripts/verify-upstream-baseline.mjs`
- Modify: `scripts/verify-upstream-baseline.test.mjs`

**Interfaces:**
- Consumes: Task 1 的 `contracts/upstream.lock.json`。
- Produces:
  - `verifyUpstreamTrees(rootDir: string, lock: object): string[]`：检查每个组件的标记文件（server `go.mod`、client `package.json`、recorder `go.mod`、各组件 `LICENSE`）存在，且目录树内无 `.git`。

- [x] **Step 1: 扩展测试检查源码树与许可证**

在 `scripts/verify-upstream-baseline.test.mjs` 中新增用例：三个组件目录均存在，`LICENSE` 文件非空，递归搜索不存在 `.git` 目录。

- [x] **Step 2: 运行测试确认失败**

Run: `node --test scripts/verify-upstream-baseline.test.mjs`
Expected: FAIL（提示 `upstream/plugnmeet-server/go.mod` 不存在）。

- [x] **Step 3: 实现快照导入脚本并执行导入**

实现 `scripts/import-upstream.mjs`：读取 lockfile，通过 Node `fetch` 下载 `https://api.github.com/repos/{repo}/tarball/{commit}`，使用系统 `tar -xzf` 解压到临时目录后移动至 `upstream/<name>`（先删除旧目录保证幂等），若发现嵌套 `.git` 则删除。执行 `node scripts/import-upstream.mjs`。

- [x] **Step 4: 运行测试确认通过**

Run: `node --test scripts/verify-upstream-baseline.test.mjs && node scripts/verify-upstream-baseline.mjs`
Expected: PASS，三个组件的源码、`go.mod`/`package.json` 与 `LICENSE` 均校验通过。

- [x] **Step 5: Commit**

```bash
git add scripts upstream
git commit -m "chore: import plugNmeet server client and recorder snapshots"
```

---

### Task 3: 容器化构建与上游测试核验

**Files:**
- Create: `scripts/verify-builds.mjs`
- Test: `scripts/verify-builds.test.mjs`
- Create: `docs/operations/p0-build-report.md`

**Interfaces:**
- Consumes: Task 2 导入的 `upstream/` 源码。
- Produces:
  - `runBuildChecks(): Promise<Array<{ name: string, command: string, ok: boolean, logTail: string }>>`
  - CLI `node scripts/verify-builds.mjs [--dry-run] [--write-report]`：全部通过退出码为 0，并将结果写入 `docs/operations/p0-build-report.md`。

- [x] **Step 1: 编写失败的构建检查测试**

创建 `scripts/verify-builds.test.mjs`，导入 `runBuildChecks({ dryRun: true })`，断言返回 3 项检查（`server-go-test-build`、`recorder-go-test`、`client-install-test-build`），Go 命令包含 `golang:1.27`，客户端命令包含 `corepack pnpm install --frozen-lockfile` 与 `build`。

- [x] **Step 2: 运行测试确认失败后实现 dry-run 并复测**

Run: `node --test scripts/verify-builds.test.mjs`
Expected: 首次 FAIL（`verify-builds.mjs` 不存在）；实现 `scripts/verify-builds.mjs` 的三项检查：
1. `server-go-test-build`：`docker run --rm -v <abs upstream/plugnmeet-server>:/src -w /src golang:1.27 sh -c "go test ./... && go build ./..."`
2. `recorder-go-test`：`docker run --rm -v <abs upstream/plugnmeet-recorder>:/src -w /src golang:1.27 go test ./...`
3. `client-install-test-build`：在 `upstream/plugnmeet-client` 执行 `corepack pnpm install --frozen-lockfile`，读取 `package.json` 的 `scripts` 执行存在的非 watch `test` 与 `build`。

再次运行 `node --test scripts/verify-builds.test.mjs`，Expected: PASS。

- [x] **Step 3: 执行真实构建并记录结果**

Run: `node scripts/verify-builds.mjs --write-report`
Expected: 三项检查全部 PASS，`docs/operations/p0-build-report.md` 记录各组件耗时与测试摘要。若上游测试因外部网络/字体等环境依赖失败，记录具体失败包名与原因，不得跳过 `go build ./...` 和 `pnpm run build`。

- [x] **Step 4: Commit**

```bash
git add scripts/verify-builds.mjs scripts/verify-builds.test.mjs docs/operations/p0-build-report.md
git commit -m "test: add containerized upstream build verification"
```

---

### Task 4: 本地最小会议编排与双浏览器入会冒烟

**Files:**
- Create: `deploy/dev/compose.yaml`
- Create: `deploy/dev/config/plugnmeet.yaml`
- Create: `deploy/dev/config/livekit.yaml`
- Create: `deploy/dev/config/nats-server.conf`
- Create: `deploy/dev/.env.example`
- Create: `scripts/verify-dev-config.mjs`
- Create: `scripts/smoke-meeting.mjs`
- Modify: `package.json`（根目录快捷脚本）

**Interfaces:**
- Consumes: Task 3 构建产物；上游 `config_sample.yaml`、`livekit_sample.yaml`、`nats_server_sample.conf`、`sql_dump/install.sql`。
- Produces:
  - `validateDevConfig(files: { plugnmeet: string, livekit: string, compose: string }): string[]`：校验容器内地址与浏览器地址未混用。
  - `createRoomAndTokens(baseUrl: string, apiKey: string, secret: string): Promise<{ roomId: string, hostToken: string, guestToken: string }>`：调用上游 `/createRoom` 与 `/getJoinToken`（HMAC-SHA256 签名，header `API-KEY`、`HASH-SIGNATURE`、`TIMESTAMP`），供 Task 4 浏览器冒烟及后续计划复用。
  - 本地访问入口：`http://localhost:8080`（API + 客户端静态页）、`http://localhost:7880`（LiveKit）、`http://localhost:8222`（NATS WS）。

- [x] **Step 1: 编写配置契约测试**

创建 `scripts/verify-dev-config.test.mjs`，断言：
1. `plugnmeet.yaml` 中 `livekit_info.host` 为 `http://livekit:7880`，`redis_info.host` 为 `redis:6379`，`database_info.host` 为 `db`，`nats_info.nats_urls` 指向 `nats://nats:4222`。
2. `nats_info.nats_ws_urls` 包含 `http://localhost:8222`（供浏览器直连）。
3. `livekit_sip_info.enabled` 为 `false`，compose 不包含 `sip`/`ingress` 服务（最小闭环不需要）。
4. 密钥从 `${PNM_API_SECRET}`、`${LIVEKIT_SECRET}`、`${MARIADB_ROOT_PASSWORD}` 读取，示例 `.env.example` 不含真实生产密钥。

- [x] **Step 2: 运行测试确认失败**

Run: `node --test scripts/verify-dev-config.test.mjs`
Expected: FAIL（`deploy/dev/config/plugnmeet.yaml` 不存在）。

- [x] **Step 3: 编写编排与配置并启动服务**

基于上游示例创建配置：NATS 使用上游 `nats_server_sample.conf` 的 account/callout 配置并通过环境变量渲染；`plugnmeet.yaml` 设置 `client.path: "./client/dist"`，并在 compose 中将 `upstream/plugnmeet-client/dist` 挂载到 `/app/client/dist`；启用 `artifacts_settings`（`./artifacts`）。执行：

```bash
cp deploy/dev/.env.example deploy/dev/.env
docker compose -f deploy/dev/compose.yaml --env-file deploy/dev/.env up -d --build
```

Run: `node --test scripts/verify-dev-config.test.mjs && docker compose -f deploy/dev/compose.yaml ps`
Expected: 配置测试 PASS；`db`、`redis`、`nats`、`livekit`、`plugnmeet-api` 均为 `healthy`/`running`。

- [x] **Step 4: 编写并运行房间 API + 双浏览器冒烟测试**

实现 `scripts/smoke-meeting.mjs`：
1. 调用 `createRoomAndTokens` 创建测试房间并取得主持人/参会人 token。
2. 使用 Playwright（若本机未安装则仅在项目临时目录 `tools/e2e` 安装 `playwright` 与 chromium，不全局安装）打开两个独立 browser context，访问 `http://localhost:8080` 加入同一房间。
3. 断言两个上下文均进入会议室、参会者列表人数为 2；切换麦克风/摄像头状态；其中一人离开后另一人看到人数变为 1。
4. 将结果截图保存至 `docs/operations/evidence/p0-two-participants.png`。

Run: `node scripts/smoke-meeting.mjs`
Expected: 输出 `SMOKE PASS: 2 participants joined, media toggled, leave propagated`。

- [x] **Step 5: Commit**

```bash
git add deploy scripts/smoke-meeting.mjs scripts/verify-dev-config.mjs scripts/verify-dev-config.test.mjs package.json docs/operations/evidence
git commit -m "feat: add local dev compose stack and two-browser meeting smoke test"
```

---

### Task 5: 上游扩展点审计与契约地图

**Files:**
- Create: `docs/architecture/upstream-extension-points.md`
- Create: `scripts/verify-extension-map.mjs`
- Test: `scripts/verify-extension-map.test.mjs`

**Interfaces:**
- Consumes: Task 2 的 `upstream/` 源码、Task 4 的运行行为。
- Produces: `docs/architecture/upstream-extension-points.md` 中的表格，每行包含 `能力域 | 上游精确文件路径 | 关键符号/函数 | 产品改造方式（复用/修改/新增适配器）`，供计划 2/3/4 直接引用真实文件路径。

- [x] **Step 1: 编写路径存在性校验测试**

实现 `scripts/verify-extension-map.mjs`：解析 Markdown 表格中反引号包裹的 `upstream/...` 路径，检查文件或目录在磁盘上存在。先对空文档运行测试，确认 FAIL（尚未列出扩展点）。

- [x] **Step 2: 审计源码并填写扩展点地图**

通过 `grep`/`read` 审计 `upstream/plugnmeet-server` 与 `upstream/plugnmeet-client`，至少覆盖以下 10 个能力域并填入真实路径与符号：
1. HTTP 路由注册与中间件链（认证/签名鉴权）。
2. GORM 数据库初始化与 migration 机制。
3. 房间创建/结束/加入 token 签发的 service/handler。
4. LiveKit webhook 接收与房间事件分发。
5. `plugnmeet-insights` 的 provider 注册与 `transcription`、`meeting_summarizing` 接口定义。
6. `artifacts_settings` 产物读写与下载 token 逻辑。
7. recorder 状态记录与录制文件下载鉴权。
8. 客户端入口 HTML、路由与运行时 `config.js` 加载。
9. 客户端底部工具栏、聊天/参会者/白板/AI 面板组件位置。
10. 客户端样式/主题变量机制与 i18n 文案位置。

- [x] **Step 3: 运行校验确认通过**

Run: `node --test scripts/verify-extension-map.test.mjs && node scripts/verify-extension-map.mjs`
Expected: PASS，≥10 个能力域的上游路径全部存在。

- [x] **Step 4: Commit**

```bash
git add docs/architecture/upstream-extension-points.md scripts/verify-extension-map.mjs scripts/verify-extension-map.test.mjs
git commit -m "docs: map upstream extension points for product customization"
```

---

### Task 6: 阿里云百炼 ASR + 通义总结最小链路 Spike（独立于录制）

**Files:**
- Create: `spikes/bailian-pipeline/go.mod`
- Create: `spikes/bailian-pipeline/pipeline.go`
- Create: `spikes/bailian-pipeline/bailian.go`
- Create: `spikes/bailian-pipeline/cmd/spike/main.go`
- Test: `spikes/bailian-pipeline/pipeline_test.go`
- Create: `docs/operations/p0-bailian-spike-report.md`

**Interfaces:**
- Consumes: 无（仅标准库 + 百炼 HTTP/WebSocket API）；验证结果供计划 4 设计 `ai-service` 适配器。
- Produces:
  - `type TranscriptSegment struct { Speaker string; StartMs int64; EndMs int64; Text string }`
  - `type ASRClient interface { Stream(ctx context.Context, audio io.Reader, out chan<- TranscriptSegment) error }`
  - `Summary` 结构体字段：`Overview string`（`json:"overview"`）、`Decisions []string`（`json:"decisions"`）、`ActionItems []string`（`json:"action_items"`）。
  - `type Summarizer interface { Summarize(ctx context.Context, segments []TranscriptSegment) (Summary, error) }`
  - `RunPipeline(ctx context.Context, asr ASRClient, llm Summarizer, audio io.Reader) (Summary, error)`：仅接收音频流，不接收任何录制文件路径。
  - CLI：`go run ./cmd/spike --audio <wav-path>`；缺少 `DASHSCOPE_API_KEY` 时退出码为 2 并输出 `MISSING_DASHSCOPE_API_KEY`。

- [x] **Step 1: 编写失败的管线单元测试**

在 `spikes/bailian-pipeline/pipeline_test.go` 中实现 `fakeASR`（返回两段带 `Speaker` 与时间戳的中文转写）与 `fakeLLM`（校验收到完整转写后返回 `Summary{Overview: "产品周会摘要", Decisions: []string{"按既定方案推进"}, ActionItems: []string{"排查网络遗漏"}}`）。另写 CLI 测试：清空环境变量运行 CLI，断言退出码为 2 且 stderr 含 `MISSING_DASHSCOPE_API_KEY`。

- [x] **Step 2: 在容器中运行测试确认失败**

Run: `docker run --rm -v "$PWD/spikes/bailian-pipeline:/src" -w /src golang:1.27 go test ./...`
Expected: FAIL（`RunPipeline` 未定义）。

- [x] **Step 3: 实现接口、管线与百炼适配器**

实现 `pipeline.go` 的 `RunPipeline`；在 `bailian.go` 中实现：
- `BailianASR`：使用 `DASHSCOPE_API_KEY` 调用百炼实时语音识别（DashScope WebSocket/HTTP 入口，模型默认 `paraformer-realtime-v2`，可通过 `BAILIAN_ASR_MODEL` 覆盖），将回调转换为 `TranscriptSegment`。
- `QwenSummarizer`：调用百炼 OpenAI 兼容端点 `https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions`（默认模型 `qwen-plus`，可通过 `BAILIAN_LLM_MODEL` 覆盖），使用 `response_format: {"type": "json_object"}` 输出 `Summary`。
- CLI 读取 `--audio` 本地音频文件（不要求任何录制服务产物），串联 ASR 与总结并打印 JSON。

- [x] **Step 4: 运行单元测试与真实云端冒烟**

Run: `docker run --rm -v "$PWD/spikes/bailian-pipeline:/src" -w /src golang:1.27 go test ./...`
Expected: PASS（fake 管线与缺密钥错误契约均通过）。

若环境已提供 `DASHSCOPE_API_KEY`，执行真实音频冒烟：
`docker run --rm -e DASHSCOPE_API_KEY -v "$PWD/spikes/bailian-pipeline:/src" -w /src golang:1.27 go run ./cmd/spike --audio testdata/sample.wav`
将模型、耗时、输出 JSON 摘要写入 `docs/operations/p0-bailian-spike-report.md`；若未提供密钥，在报告中明确标注“待人工注入密钥后执行云端冒烟”，不伪造云端成功结果。

- [x] **Step 5: Commit**

```bash
git add spikes/bailian-pipeline docs/operations/p0-bailian-spike-report.md
git commit -m "feat: add recording-independent bailian ASR and Qwen summary spike"
```

---

## Self-Review 记录

- **Spec coverage**：覆盖架构文档第 10 节（单仓库/上游基线）、P0 路线图（构建、多人入会、扩展点审计、百炼 ASR+通义最小链路）以及第 11 节风险 1/2/3/4 的环境前置验证；账户/RBAC、会议 UI 定制、正式 AI 服务分别归属计划 2/3/4。
- **Type consistency**：`validateLockfile`、`verifyUpstreamTrees`、`createRoomAndTokens`、`TranscriptSegment`、`ASRClient`、`Summarizer`、`RunPipeline` 在定义任务与后续引用中签名一致。
- **Proportion**：各步骤仅给出签名、固定值、测试断言与验证命令，未提前誊写业务实现代码。
