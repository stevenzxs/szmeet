# 上游源码基线（Upstream Baseline）

日期：2026-12-14
机器可读清单：`contracts/upstream.lock.json`

| 组件 | 上游仓库 | 锁定标签 | Commit SHA | 本地目录 | 许可证 |
| --- | --- | --- | --- | --- | --- |
| plugNmeet-server | mynaparrot/plugNmeet-server | v2.5.7 | f84dd8b0144c64543ed0735daf19b6b6ec10c9a8 | upstream/plugnmeet-server | MIT |
| plugNmeet-client | mynaparrot/plugNmeet-client | v2.5.6 | 3f56d49936eebe2a49605878000cdb480c028f96 | upstream/plugnmeet-client | MIT |
| plugNmeet-recorder | mynaparrot/plugNmeet-recorder | v2.3.2 | aaaf9ba29bebd9c53798a659640fb59eea0b2704 | upstream/plugnmeet-recorder | MIT |

## 构建与运行镜像锁定（v0.1.0）

| 镜像 | 锁定值 | 用途 |
| --- | --- | --- |
| `mynaparrot/plugnmeet-server:base` | `@sha256:0ba248499ebf4c1a8eb2a531d9529af2ff2346b09bc6cab643d16ead9d3fb3cf` | 服务端 CGO 构建与本地运行环境（含 Speech SDK / opus / MuPDF） |
| `livekit/livekit-server` | `v1.14.0` | 本地 WebRTC 媒体服务 |
| `redis` | `8.10` | 本地缓存 |
| `mariadb` | `12.3` | 本地数据库 |
| `nats` | `2.15-alpine` | 本地消息服务 |

日常构建与发布仅使用仓库内已提交的 `upstream/` 源码与上述锁定镜像，不会自动拉取上游更新。

## 同步规则

1. 首次导入或整目录重导入使用 `node scripts/import-upstream.mjs` 按 lockfile 拉取 tarball，剥离嵌套 `.git`，保留 `LICENSE`。该脚本会删除并替换整个 `upstream/<component>` 目录，**不可用于带产品定制的版本升级**。
2. 后续上游升级使用非破坏式工具 `scripts/upstream-sync.mjs`（`check` / `stage` / `diff` / `apply`），按 `docs/operations/upstream-sync.md` SOP 与 `docs/operations/upstream-patches.md` 补丁清单合并；技能见 `skills/szmeet-upstream-sync/SKILL.md`。
3. 上游快照提交与产品定制提交分开；定制直接发生在 `upstream/` 内时，需在提交说明中标注影响的上游组件。
4. 升级上游版本时先按 SOP 更新 `contracts/upstream.lock.json` 与本表，再运行 `node scripts/verify-upstream-baseline.mjs` 及构建/会议回归测试。
