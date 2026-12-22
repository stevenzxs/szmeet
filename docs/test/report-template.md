# 回归测试报告 - {{TEST_DATE}} {{TEST_TIME}}

## 1. 测试元信息

| 项目 | 内容 |
|------|------|
| **测试时间** | {{START_TIME}} - {{END_TIME}} |
| **总耗时** | {{DURATION}} |
| **执行人** | {{EXECUTOR}} |
| **测试环境** | 本地 Docker (plugnmeet-dev) |
| **代码版本** | {{BRANCH}}/{{COMMIT_HASH}} |
| **API 健康状态** | {{HEALTH_STATUS}} |

### 测试账户

| 账号 | 角色 | 用途 | 备注 |
|------|------|------|------|
| {{ACCOUNT_1}} | {{ROLE_1}} | {{PURPOSE_1}} | |
| {{ACCOUNT_2}} | {{ROLE_2}} | {{PURPOSE_2}} | |

**说明**: 密码不记录在报告中

---

## 2. 执行统计

### 总体统计

| 指标 | 数值 |
|------|------|
| 用例总数 | {{TOTAL_CASES}} |
| 已执行 | {{EXECUTED}} |
| ✅ 通过 | {{PASSED}} |
| ❌ 失败 | {{FAILED}} |
| ⏭️ 跳过 | {{SKIPPED}} |
| **通过率** | **{{PASS_RATE}}%** |

### 分模块统计

| 模块 | 总数 | 通过 | 失败 | 跳过 | 通过率 |
|------|------|------|------|------|--------|
| 用户认证 (AUTH) | | | | | |
| 系统设置 (SETTINGS) | | | | | |
| 百炼会议纪要 (NOTES) | | | | | |
| 会议管理 (MEETING) | | | | | |
| 用户管理 (ADMIN) | | | | | |
| 前端界面 (UI) | | | | | |

---

## 3. 详细测试结果

### 用户认证模块 (AUTH)

| 用例ID | 用例名称 | 优先级 | 预期结果 | 实际结果 | 状态 | 耗时 | 备注 |
|--------|---------|--------|---------|---------|------|------|------|
| TC-AUTH-001 | 管理员登录 | P0 | 返回 token 和用户信息 | | ⬜ | | |
| TC-AUTH-002 | 普通用户登录 | P0 | 返回 token (role=user) | | ⬜ | | |
| TC-AUTH-003 | 错误密码登录 | P1 | 401 错误 | | ⬜ | | |
| ... | | | | | | | |

### 系统设置模块 (SETTINGS)

| 用例ID | 用例名称 | 优先级 | 预期结果 | 实际结果 | 状态 | 耗时 | 备注 |
|--------|---------|--------|---------|---------|------|------|------|
| TC-SETTINGS-001 | 获取系统设置 | P0 | 返回完整配置 | | ⬜ | | |
| ... | | | | | | | |

### 百炼会议纪要模块 (NOTES)

| 用例ID | 用例名称 | 优先级 | 预期结果 | 实际结果 | 状态 | 耗时 | 备注 |
|--------|---------|--------|---------|---------|------|------|------|
| TC-NOTES-001 | 获取百炼配置 | P0 | 配置结构完整 | | ⬜ | | |
| TC-NOTES-002 | 启用全局开关 | P0 | enabled=true | | ⬜ | | |
| ... | | | | | | | |

*(其他模块以此类推)*

---

## 4. 失败分析

### 失败用例 1: {{FAILED_CASE_ID}}

| 项目 | 内容 |
|------|------|
| **用例名称** | {{FAILED_CASE_NAME}} |
| **优先级** | {{PRIORITY}} |
| **预期结果** | {{EXPECTED_RESULT}} |
| **实际结果** | {{ACTUAL_RESULT}} |

**错误信息**:
```
{{ERROR_MESSAGE}}
```

**复现步骤**:
1. {{STEP_1}}
2. {{STEP_2}}
3. {{STEP_3}}

**失败原因分析**:
- [ ] 代码缺陷
- [ ] 环境问题
- [ ] 测试数据问题
- [ ] 配置问题
- [ ] 其他: {{OTHER_REASON}}

**修复建议**:
{{FIX_SUGGESTION}}

---

### 失败用例 2: {{FAILED_CASE_ID}}

*(如有多个失败用例，重复此结构)*

---

## 5. 已知问题清单

| 编号 | 问题描述 | 严重程度 | 关联用例 | 状态 | 备注 |
|------|---------|---------|---------|------|------|
| ISSUE-001 | {{ISSUE_DESCRIPTION}} | {{SEVERITY}} | {{RELATED_CASE}} | 🟡 待修复 | |
| ISSUE-002 | | | | | |

**严重程度定义**:
- 🔴 高: 阻塞核心功能，必须立即修复
- 🟡 中: 影响用户体验，需要尽快修复
- 🟢 低: 轻微问题，可延后修复

---

## 6. 修复记录

### 修复 1: {{FIX_DESCRIPTION}}

| 项目 | 内容 |
|------|------|
| **修复时间** | {{FIX_DATE}} |
| **修复人** | {{FIXED_BY}} |
| **修复文件** | {{MODIFIED_FILES}} |
| **提交记录** | {{COMMIT_HASH}} |
| **提交信息** | {{COMMIT_MESSAGE}} |
| **验证结果** | {{VERIFICATION_RESULT}} |
| **关联用例** | {{RELATED_CASES}} |

**代码变更摘要**:
```diff
{{CODE_DIFF}}
```

---

## 7. 测试环境信息

### Docker 容器状态

```bash
$ docker --context desktop-linux ps --filter name=plugnmeet-dev

{{DOCKER_PS_OUTPUT}}
```

### API 健康检查

```bash
$ curl http://localhost:8080/healthCheck
{{HEALTH_CHECK_RESPONSE}}
```

### 服务版本

| 服务 | 版本 | 状态 |
|------|------|------|
| plugNmeet API | {{API_VERSION}} | ✅ |
| MariaDB | {{DB_VERSION}} | ✅ |
| Redis | {{REDIS_VERSION}} | ✅ |
| NATS | {{NATS_VERSION}} | ✅ |
| LiveKit | {{LIVEKIT_VERSION}} | ✅ |

---

## 8. 测试结论

### 整体评估

- [ ] ✅ **通过**: 所有 P0/P1 用例通过，可以发布
- [ ] ⚠️ **有条件通过**: 存在非阻塞性问题，修复后发布
- [ ] ❌ **不通过**: 存在阻塞性问题，需要修复后重新测试

### 发布建议

{{RELEASE_RECOMMENDATION}}

### 后续行动项

| 序号 | 行动项 | 负责人 | 截止日期 | 状态 |
|------|--------|--------|---------|------|
| 1 | {{ACTION_ITEM_1}} | {{OWNER_1}} | {{DUE_DATE_1}} | ⬜ |
| 2 | {{ACTION_ITEM_2}} | {{OWNER_2}} | {{DUE_DATE_2}} | ⬜ |

---

## 9. 附件

### 测试证据

- [ ] API 响应截图: {{SCREENSHOT_LINKS}}
- [ ] 日志文件: {{LOG_FILES}}
- [ ] 数据库查询结果: {{DB_SNAPSHOTS}}

### 参考资料

- 测试用例文档: [regression-test-cases.md](../regression-test-cases.md)
- 项目代码: {{REPO_LINK}}
- 相关文档: {{RELATED_DOCS}}

---

**报告生成时间**: {{REPORT_GENERATED_AT}}  
**报告版本**: v1.0  
**审核人**: {{REVIEWER}}  
**审核日期**: {{REVIEW_DATE}}
