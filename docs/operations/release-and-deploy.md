# SZMeet 发布与 Docker Compose 部署

## 发布

在 GitHub Actions 手动运行 `Release SZMeet`，仅从 `main` 发起。流水线依据 `deploy/version-ledger.json` 分配 patch 版本并更新根目录 `VERSION`，然后构建 server 和 recorder 镜像，推送到 GHCR 并创建 GitHub Release。一个版本的完整交付要求两个镜像构建、推送和 Release job 均成功。

生产 Compose 模板位于 `deploy/production/compose.yaml`；Release 附带模板、`IMAGES.txt` 和 `RELEASE.txt`。发布后从 workflow run 的 Buildx digest 输出或 `IMAGES.txt` 取得镜像不可变引用。不要把 `.env.example` 中的占位 digest 当成真实 digest，也不要在生产 Compose 中保留可变 tag。

## 部署

将 `deploy/production/compose.yaml` 放在目标服务器的部署目录。单独准备 server、recorder、LiveKit 和 NATS 配置文件；应用密钥留在外置 server config，数据库 root 密码放入外置 Compose 插值 env 文件（从 `.env.example` 复制并限制权限），不得提交真实值或写入镜像。Compose 中路径按目标主机设置，镜像变量必须填写发布输出中的 `@sha256:<digest>`，并设置 `PNM_PLATFORM`。Recorder 需要可用的音频设备 `/dev/snd` 和匹配的 `AUDIO_GID`；部署主机未提供该设备时，不能启用 recorder 服务。

`node deploy/preflight.mjs deploy/production/compose.yaml` 只做本地输入预检，不连接服务器；先加载外部 Compose env 文件中的插值变量，再运行预检。正式远程部署通过 `szmeet-deploy-help` 技能使用 SSH MCP 完成；需先确认 SSH profile、主机、Compose 路径、服务、版本和 digest。保留 Compose named volumes，升级前备份 Compose 文件，部署后核验容器、digest、健康状态和日志。

`deploy/dev/` 是开发用源码挂载环境，不是生产模板。真实发布和生产部署需分别由用户明确授权。
