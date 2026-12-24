# 回归测试报告 - 2026-12-24 13:27

## 1. 测试元信息

| 项目 | 内容 |
|------|------|
| 测试时间 | 2026-12-24 13:27:12 |
| 执行人 | 全自动回归测试 Bot |
| 项目 | plugNmeet 2.5.7 |
| 环境 | 本地 Docker |
| 代码版本 | unknown |

### 测试账户（密码不记录）

| 账号 | 角色 |
|------|------|
| admin | admin |
| testuser_regression | user |

---

## 2. 执行统计

| 指标 | 数值 |
|------|------|
| 用例总数 | 3 |
| ✅ 通过 | 3 |
| ❌ 失败 | 0 |
| ⏭️ 跳过 | 0 |
| **通过率** | **100.0%** |

---

## 3. 详细结果

### AUTH (3/3)

| 用例 | 名称 | 优先级 | 状态 | HTTP |
|------|------|--------|------|------|
| TC-AUTH-002 | 错误密码登录 | P1 | ✅ | 401 |
| TC-AUTH-003 | 不存在的用户登录 | P1 | ✅ | 401 |
| TC-AUTH-004 | 无效 Token 访问受保护资源 | P1 | ✅ | 401 |

---

## 4. 失败分析

✅ 本次测试无失败用例

---

## 5. 已知问题

| 编号 | 问题描述 | 严重程度 | 状态 |
|------|---------|---------|------|
| - | （无新增） | - | - |

> 历史已知问题见项目测试用例文档附录

---

## 6. 环境信息

- Docker: Docker version 29.9.2, build a82e528
- Compose 文件: deploy/dev/compose.yaml

**容器状态**:

```
plugnmeet-dev-caddy-1	Up 2 hours
plugnmeet-dev-db-1	Up 2 hours (healthy)
plugnmeet-dev-livekit-1	Up 2 hours
plugnmeet-dev-nats-1	Up 2 hours (healthy)
plugnmeet-dev-plugnmeet-api-1	Up About a minute (healthy)
plugnmeet-dev-redis-1	Up 2 hours (healthy)
```

---

## 7. 测试结论

✅ **通过** — 全部用例通过