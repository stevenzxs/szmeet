# 会聚会议套件前端实施计划（2026-12-19）

- [x] 1. 通过 OpenPencil MCP 读取 `meeting-suite-20261219.fig` 28 张画板，导出色板/尺寸/参考代码；检查仓库现状与未提交改动。
- [x] 2. 安装 Radix 原语与 `class-variance-authority`、`tailwind-merge`，建立 `src/lib/utils.ts` 与 `src/components/ui/` shadcn/ui 组件及 `--color-suite-*` 令牌。
- [x] 3. 更新 Portal 共享 UI（Brand、ThemeToggle、表单控件）与登录、首次管理员/普通用户注册页面。
- [x] 4. 更新首页窄菜单栏（72px + 右侧 Tooltip + 登出确认）与首页双栏工作台。
- [x] 5. 更新后台框架（160px 侧栏 + 面包屑 + 筛选栏）与用户管理（卡片/表格 + 32×32 操作按钮）、会议预定、会议历史，新增权限管理与菜单管理。
- [x] 6. 更新会议室顶栏、视频舞台、108px 完整控制栏、独立宽度的聊天(330)/参会者(330)/纪要(450)抽屉与主题同步。
- [x] 7. 补充/更新 Vitest 契约测试，更新 `docs/frontend/` 页面记录与相关冒烟脚本选择器。
- [x] 8. 运行 `tsc --noEmit`、Oxlint、Oxfmt、Vitest（38 文件 / 542 项）、Vite build、根目录 `npm test`（45 项）及真实浏览器自测：14 类页面 × 浅/深色 28 张截图与尺寸断言、390px 无横向溢出、登出确认，以及 `smoke:portal`、`smoke:ui`、`smoke:meeting`、`smoke:auth` 四套 E2E 全部通过。
