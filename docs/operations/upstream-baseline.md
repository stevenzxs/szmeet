# 上游源码基线（Upstream Baseline）

日期：2026-12-14
机器可读清单：`contracts/upstream.lock.json`

| 组件 | 上游仓库 | 锁定标签 | Commit SHA | 本地目录 | 许可证 |
| --- | --- | --- | --- | --- | --- |
| plugNmeet-server | mynaparrot/plugNmeet-server | v2.5.7 | f84dd8b0144c64543ed0735daf19b6b6ec10c9a8 | upstream/plugnmeet-server | MIT |
| plugNmeet-client | mynaparrot/plugNmeet-client | v2.5.6 | 3f56d49936eebe2a49605878000cdb480c028f96 | upstream/plugnmeet-client | MIT |
| plugNmeet-recorder | mynaparrot/plugNmeet-recorder | v2.3.2 | aaaf9ba29bebd9c53798a659640fb59eea0b2704 | upstream/plugnmeet-recorder | MIT |

## 同步规则

1. 首次导入与后续上游同步均通过 `node scripts/import-upstream.mjs` 按 lockfile 拉取 tarball，剥离嵌套 `.git`，保留 `LICENSE`。
2. 上游快照提交与产品定制提交分开；定制直接发生在 `upstream/` 内时，需在提交说明中标注影响的上游组件。
3. 升级上游版本时先更新 `contracts/upstream.lock.json` 与本表，再运行 `node scripts/verify-upstream-baseline.mjs` 及构建/会议回归测试。
