# 本地开发环境（deploy/dev）

`deploy/dev` 默认就是**局域网 HTTPS 开发环境**：部署后**电脑本机和同一局域网（Wi-Fi）下的手机**都通过同一个 HTTPS 域名（默认 `https://lan-meet.whclaw.top`）访问会议服务，可直接开启摄像头、麦克风与实时转写字幕。

- 默认访问入口：`https://lan-meet.whclaw.top/portal.html`（或 `https://lan-meet.whclaw.top/`，不带 `access_token` 时自动进入门户）
- 后端 API / 健康检查（仅本机直连调试用）：`http://localhost:18080`（`http://localhost:18080/healthCheck`）
- 本机局域网 IP 会自动探测（也可在 `.env` 用 `LAN_IP` 指定），LiveKit 会把该 LAN IP 作为 WebRTC 媒体候选地址下发。

## 前置要求

- Docker Desktop（Linux 容器引擎；本机若为 WSL2 `networkingMode=mirrored`，本机访问自己的 LAN IP 需要下面步骤 2 的 hosts 映射）
- Node.js >= 22.12（含 Corepack / pnpm）
- 一个指向本机 LAN IP 的域名（默认 `lan-meet.whclaw.top`）：
  - 公网 DNS A 记录直接指向本机局域网 IP（`192.168.x.x` 外网不可路由，外网无法访问你的服务；局域网手机按此地址直达电脑）；
  - 如未使用默认域名，修改 `deploy/dev/.env` 的 `DEV_PUBLIC_DOMAIN`。
- Windows 防火墙放行局域网入站（**一次性，管理员 PowerShell** 执行；只放行 `192.168.100.0/24` 网段可按需改成你的网段）：

  ```powershell
  New-NetFirewallRule -DisplayName "plugNmeet LAN TCP (80,443,7880-7881)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 80,443,7880,7881 -RemoteAddress 192.168.100.0/24 -Profile Any
  New-NetFirewallRule -DisplayName "plugNmeet LAN UDP (7882)" -Direction Inbound -Action Allow -Protocol UDP -LocalPort 7882 -RemoteAddress 192.168.100.0/24 -Profile Any
  ```

## 启动步骤

```bash
# 0. 首次初始化（生成 deploy/dev/.env、.rendered 配置与初始客户端 dist）
npm run dev:setup

# 1. 签发 / 复用 Let's Encrypt 证书（输出到 gitignored 的 deploy/dev/.rendered/certs/dev.crt 与 dev.key）
#    在 deploy/dev/.env 填入 DNSPod API Token（已 gitignore，切勿提交）：
#      DP_Id=你的ID
#      DP_Key=你的Token
npm run dev:cert

# 2. 电脑本机直连配置（让电脑也能直接打开同一域名 URL，手机仍走 DNS 指 LAN IP）
#    脚本做两件幂等的事：
#      a) 若本机开启了系统 HTTP 代理（如 127.0.0.1:7890/11795），自动把域名加入 HKCU ProxyOverride 绕过列表（无需管理员）；
#      b) 在 hosts 添加 127.0.0.1 <DEV_PUBLIC_DOMAIN>（WSL mirrored 模式本机回环需要；非管理员运行时打印一行管理员命令供执行）
npm run dev:hosts
#    管理员 PowerShell 单行命令示例（仅首次执行一次）：
#    Add-Content -Path "$env:windir\System32\drivers\etc\hosts" -Value "127.0.0.1 lan-meet.whclaw.top" -Encoding ASCII

# 3. 启动本地依赖（若客户端 dist 已存在想拉取最新代码重建，先执行构建再 dev:up）
(cd upstream/plugnmeet-client && corepack pnpm run build)
npm run dev:up
```

`npm run dev:up` 会先执行 `render-dev-config.mjs`（自动写入 `.rendered/*.yaml`（含 `recorder.yaml`）与 `dist/assets/config.js` 的 `serverUrl`），再构建 `recorder` 镜像（从 `upstream/plugnmeet-recorder` 源码编译），最后只强制重建 `plugnmeet-api / caddy / livekit / recorder` 四个应用容器（`db / redis / nats` 保持运行不重启；`plugnmeet-api` 重建同时刷新后端进程内的静态 HTML 缓存与 Go 二进制）。`recorder` 即云录制机器人：在测试会议里点「开始云录制」即由它完成录制，文件写入与 `plugnmeet-api` 共享的 `recording-files` 卷。

- 停止服务：`npm run dev:down`
- 配置校验：`node scripts/verify-dev-config.mjs`

## `.env` 局域网相关配置项（均在 gitignored 的 `deploy/dev/.env` 中）

| 变量 | 默认值 | 说明 |
|---|---|---|
| `DEV_PUBLIC_DOMAIN` | `lan-meet.whclaw.top` | 电脑与手机共用的 HTTPS 域名；Caddy 自动引用该域名站点，容器内部通过 Caddy 同名网络别名访问 |
| `LAN_IP` | 空（自动探测物理 WLAN/以太网 IPv4，排除虚拟/VPN 网卡） | LiveKit `rtc.node_ip` 广播地址；当 DHCP 导致本机 IP 变化时可显式指定或重新执行 `npm run dev:up` |
| `DP_Id` / `DP_Key` | 空 | DNSPod API Token，供 `npm run dev:cert` 走 DNS-01 自动签发 Let's Encrypt 证书（密钥只放本地 `.env`） |

## 手机接入验证

1. 手机连接与电脑相同的 Wi-Fi（路由器需关闭 AP 隔离/客户端隔离）；
2. 手机浏览器打开 `https://lan-meet.whclaw.top/healthCheck` 应显示 `Healthy`（无证书警告）；
3. 打开 `https://lan-meet.whclaw.top/portal.html` 注册/登录账号，点「快速会议」或输入会议号加入，允许麦克风与摄像头权限；
4. 主持人分享的会议邀请链接（`meeting_link`）默认使用 `bbb_join_host`（即 `https://${DEV_PUBLIC_DOMAIN}`），可直接发给局域网内手机打开。

## 证书续期

Let's Encrypt 证书有效期 90 天。执行 `npm run dev:cert -- --renew`（或重新跑 `npm run dev:cert`，默认到期前自动申请/复用）会在验证通过后通过 `caddy reload` **热加载证书，不重启容器、不断开正在进行的会议**。
