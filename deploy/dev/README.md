# 本地开发环境（deploy/dev）

## 前置要求

- Docker Desktop（Linux 容器引擎）
- Node.js >= 22.12（含 Corepack / pnpm）
- Windows 下如拉取 GitHub 源码较慢，可通过 `GITHUB_PROXY` 环境变量指定加速代理（默认 `https://ghproxy.stevenzxs.cn/`）

## 三步启动

```bash
# 1. 初始化本地依赖（创建 Go 缓存卷、生成 .env、构建客户端 dist、安装项目内 Playwright Chromium）
npm run dev:setup

# 2. 渲染配置并启动 LiveKit / Redis / NATS / MariaDB / plugNmeet-api
npm run dev:up

# 3. 运行双浏览器入会冒烟测试（2 人入会、开关麦克风、离开同步）
npm run smoke:meeting
```

- 客户端与 API 入口：<http://localhost:18080>
- 停止服务：`npm run dev:down`
- 配置模板校验：`node scripts/verify-dev-config.mjs`

## 说明

- `deploy/dev/.env` 与 `deploy/dev/.rendered/` 已加入 `.gitignore`，不会提交本地密钥。
- 服务端容器启动时利用 `plugnmeet-go-mod-cache` / `plugnmeet-go-build-cache` 编译 `upstream/plugnmeet-server`，修改 Go 代码后重启 `plugnmeet-api` 即可生效。
- Playwright 与 Chromium 均安装在仓库内 `tools/e2e/`，不写入全局浏览器目录。
