# SZMeet 发布与 Docker Compose 部署

## 发布

在 GitHub Actions 手动运行 `Release SZMeet`，仅从 `main` 发起。流水线依据 `deploy/version-ledger.json` 分配 patch 版本并更新根目录 `VERSION`，然后构建 server 和 recorder 镜像，推送到 GHCR 并创建 GitHub Release。一个版本的完整交付要求两个镜像构建、推送和 Release job 均成功。

生产 Compose 模板位于 `deploy/production/compose.yaml`；Release 附带模板、`IMAGES.txt` 和 `RELEASE.txt`。发布后从 workflow run 的 Buildx digest 输出或 `IMAGES.txt` 取得镜像不可变引用。不要把 `.env.example` 中的占位 digest 当成真实 digest，也不要在生产 Compose 中保留可变 tag。

## 部署

将 `deploy/production/compose.yaml` 放在目标服务器的部署目录。单独准备 server、recorder、LiveKit 和 NATS 配置文件；`deploy/production/livekit.yaml.example` 是 LiveKit 配置起点，复制到仓库外并替换 API key/secret 占位值。应用密钥留在外置配置，数据库 root 密码放入外置 Compose 插值 env 文件（从 `.env.example` 复制并限制权限），不得提交真实值或写入镜像。Compose 中路径按目标主机设置，镜像变量必须填写发布输出中的 `@sha256:<digest>`，并设置 `PNM_PLATFORM`。Recorder 需要可用的音频设备 `/dev/snd` 和匹配的 `AUDIO_GID`；部署主机未提供该设备时，不能启用 recorder 服务。

### LiveKit ICE/UDP 网络要求

生产 LiveKit 配置应启用 `rtc.use_external_ip: true`，让 LiveKit 通过 STUN 发现并公布外部地址，而不是将 Docker bridge 私有地址作为公网浏览器的 ICE 候选。生产 Compose 将容器 UDP/7882 映射到主机 UDP/7882；必须同时在云安全组和主机防火墙允许公网 UDP/7882 入站，并确保公网 NAT/端口转发将**同一 UDP 端口**转发到该主机。`use_external_ip` 只影响地址发现/候选公布，不能开放防火墙，也不能修复端口重映射或非对称 NAT；若无法保证 1:1 UDP/7882 可达，应另行配置并验证 LiveKit TURN/TLS fallback，而不能把该选项当作充分修复。

`node deploy/preflight.mjs deploy/production/compose.yaml` 只做本地输入预检，不连接服务器；先加载外部 Compose env 文件中的插值变量，再运行预检。正式远程部署通过 `szmeet-deploy-help` 技能使用 SSH MCP 完成；需先确认 SSH profile、主机、Compose 路径、服务、版本和 digest。保留 Compose named volumes，升级前备份 Compose 文件，部署后核验容器、digest、健康状态和日志。

### 生产 Caddy 反向代理与根路径路由契约

边缘代理参考模板位于 `deploy/production/Caddyfile.example`，不包含任何密钥。复制到仓库外（如 `/etc/caddy/Caddyfile`）后，将占位域名 `szmeet.example.com` / `livekit.example.com` 替换为实际域名，或在 Caddy 容器环境中设置 `SZMEET_DOMAIN` / `LIVEKIT_DOMAIN`（例如 `szmeet.stevenzxs.cn` / `livekit.stevenzxs.cn`）。模板中的上游地址使用 `deploy/production/compose.yaml` 的服务名（`plugnmeet-api:8080`、`nats:8222`、`livekit:7880`）；若 Caddy 以容器运行，需加入同一 Compose 网络。如需接收 ACME 证书到期/异常通知，可取消模板顶部全局块注释并设置真实邮箱（`{ email admin@example.com }`）。

根路径与 WebSocket 路由契约（`deploy/dev/Caddyfile`、`deploy/local/meet-localhost/Caddyfile` 与生产模板一致）：

- Portal 使用 hash 路由（`/#/register`、`/#/login`、`/#/home`、`/#/manager`），浏览器实际请求 `GET /`。仅当请求路径为 `/` 且查询参数**不含** `access_token` 时，Caddy 通过 `@portalRoot`（`path /` + `not { query access_token=* }`）内部重写为 `/portal.html`。
- 带 `access_token` 的根路径请求（`/?access_token=...`，包括同时携带 `custom_design` 等参数或空值 `?access_token=`）**不得**重写到 `portal.html`，必须原样交给 `plugnmeet-api:8080` 的 `/` 路由返回会议室 `index.html`，否则会破坏 Portal 入会跳转、LTI 入会及分组讨论室切换。
- 生产环境中 `/ws*` 必须使用 `handle_path /ws*`（或在 `handle /ws*` 内显式配置 `uri strip_prefix /ws`）剥掉 `/ws` 前缀后再反向代理到 `nats:8222`，与 `nats_info.nats_ws_urls` 的 `wss://<domain>/ws` 配对；NATS WebSocket 规范端点为根路径 `/`，普通 `handle /ws*` 会把 `/ws` 原样转发给上游，而 `handle_path` 会以 `/` 发起升级请求，与线上生产配置保持一致。
- 其余路径反向代理到 `plugnmeet-api:8080`；`livekit` 域名反向代理到 `livekit:7880`。
- 修改 Caddy 配置后可运行 `node scripts/verify-caddy-portal-routing.mjs` 做本地静态契约校验。

`deploy/dev/` 是开发用源码挂载环境，不是生产模板。真实发布和生产部署需分别由用户明确授权。
