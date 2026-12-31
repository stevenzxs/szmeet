# Web 项目全自动回归测试规范

**版本**: v1.0  
**创建日期**: 2026-12-22  
**适用对象**: 所有 Web 项目（REST API 为主）  
**目标**: 无人值守一键执行回归测试，自动输出测试报告

---

## 一、规范概述

### 1.1 设计目标

| 目标 | 说明 |
|------|------|
| **通用性** | 任何 Web 项目按规范组织文件后，即可自动执行 |
| **全自动** | 从环境启动到报告输出，零人工干预 |
| **可重复** | 同一项目多次执行，结果一致 |
| **可追溯** | 每次测试生成独立报告，历史可查询 |
| **安全性** | 密码/密钥从环境变量读取，不写入文档 |

### 1.2 核心流程

涉及邮件等外部送达的用例，自动化须分别记录应用请求结果、外部服务接受和目标端实际送达。配置、HTTP 200 或后台测试邮件不替代注册链路的真实收件；不能访问实际接收端时，送达标「未验证」，不计入通过。仅对明确授权的接收目标执行，报告保留时点及脱敏证据。

```
┌────────────────────────────────────────────────────────────┐
│                   全自动回归测试流程                        │
├────────────────────────────────────────────────────────────┤
│                                                            │
│  1️⃣ 读取配置                                               │
│     └── docs/test/config.yaml                              │
│         ├── 项目信息（名称、版本）                          │
│         ├── Docker Compose 文件路径                         │
│         ├── 健康检查 URL                                   │
│         └── 测试模块开关                                    │
│                                                            │
│  2️⃣ 启动环境                                               │
│     └── docker compose -f {compose_file} up -d             │
│     └── 轮询 health_check_url，直到 healthy                │
│     └── 超时时间：config.startup_timeout（默认120秒）       │
│                                                            │
│  3️⃣ 认证获取 Token                                         │
│     └── POST {login_endpoint}                              │
│         Body: { username: env(TEST_ADMIN_USER),            │
│                  password: env(TEST_ADMIN_PASSWORD) }      │
│     └── 保存 admin_token、user_token                        │
│                                                            │
│  4️⃣ 解析测试用例                                           │
│     └── 读取 regression-test-cases.md                      │
│     └── 提取所有用例（TC-{模块}-{序号}）                    │
│     └── 按优先级排序（P0 → P1 → P2）                        │
│                                                            │
│  5️⃣ 执行测试                                               │
│     └── 逐条发送 HTTP 请求                                  │
│     └── 验证：HTTP状态码 + 响应字段                         │
│     └── 记录：通过 ✅ / 失败 ❌ / 跳过 ⏭️                   │
│     └── 失败策略：continue（默认）/ stop                    │
│                                                            │
│  6️⃣ 生成报告                                               │
│     └── 按 report-template.md 格式生成                     │
│     └── 文件名：reports/test-report-{时间戳}.md            │
│     └── 内容：统计、详细结果、失败分析、环境信息            │
│                                                            │
│  7️⃣ 输出摘要                                               │
│     └── 控制台输出通过率                                    │
│     └── 失败用例列表                                        │
│     └── 报告文件路径                                        │
│                                                            │
│  8️⃣ 环境清理（可选）                                        │
│     └── docker compose down（config.cleanup=true 时）      │
│                                                            │
└────────────────────────────────────────────────────────────┘
```

---

## 二、项目目录结构规范

任何 Web 项目要接入全自动回归测试，必须按以下结构组织：

```
<project-root>/
│
├── docs/
│   └── test/                              # 【必须】测试文档目录
│       ├── regression-test-cases.md       # 【必须】测试用例文档
│       ├── report-template.md             # 【必须】报告模板
│       ├── config.yaml                    # 【必须】测试配置文件
│       └── reports/                       # 【自动创建】报告输出目录
│           └── test-report-YYYYMMDD-HHMM.md
│
├── deploy/
│   └── docker-compose.test.yml            # 【必须】测试环境 Docker Compose
│
└── scripts/
    └── regression-test.sh                 # 【推荐】一键执行脚本
```

### 文件说明

| 文件 | 必须 | 说明 | 维护方 |
|------|:----:|------|--------|
| `regression-test-cases.md` | ✅ | 测试用例主文档 | 项目测试人员 |
| `report-template.md` | ✅ | 报告模板 | 测试 bot（首次生成） |
| `config.yaml` | ✅ | 项目测试配置 | 项目测试人员 |
| `docker-compose.test.yml` | ✅ | 测试环境定义 | 项目开发人员 |
| `regression-test.sh` | ⭐ | 一键执行脚本 | 测试 bot（首次生成） |

---

## 三、配置文件规范 (config.yaml)

每个项目必须提供 `docs/test/config.yaml`，格式如下：

```yaml
# ============================================
# 回归测试配置文件
# 由项目测试人员维护
# ============================================

project:
  name: "项目名称"
  version: "1.0.0"
  description: "项目描述"

# ---------- 测试环境 ----------
environment:
  # Docker Compose 文件路径（相对项目根目录）
  compose_file: "deploy/docker-compose.test.yml"
  
  # 服务健康检查 URL
  health_check_url: "http://localhost:8080/healthCheck"
  
  # 服务启动超时时间（秒）
  startup_timeout: 120
  
  # 健康检查间隔（秒）
  health_check_interval: 5
  
  # 测试完成后是否清理环境
  cleanup: false  # true = docker compose down

# ---------- 认证配置 ----------
auth:
  # 登录端点
  login_endpoint: "/api/v1/auth/login"
  
  # Token 请求头名称
  token_header: "Authorization"
  token_prefix: "Bearer"
  
  # 登录请求字段名（根据项目实际定义）
  username_field: "username"  # 或 "email" / "login"
  password_field: "password"

# ---------- 测试账号 ----------
# ⚠️ 密码从环境变量读取，禁止写入配置文件
accounts:
  admin:
    username: "admin"
    # 密码读取环境变量: TEST_ADMIN_PASSWORD
    role: "admin"
    
  user:
    username: "testuser"
    # 密码读取环境变量: TEST_USER_PASSWORD
    role: "user"

# ---------- 测试执行 ----------
test:
  # 测试用例文件
  cases_file: "docs/test/regression-test-cases.md"
  
  # 报告输出目录
  reports_dir: "docs/test/reports"
  
  # 模块配置：enabled=true 才会执行
  modules:
    auth:
      enabled: true
      description: "用户认证模块"
      priority: ["P0", "P1"]
      
    settings:
      enabled: true
      description: "系统设置模块"
      priority: ["P0", "P1", "P2"]
      
    notes:
      enabled: true
      description: "会议纪要模块"
      priority: ["P0", "P1"]
      
    meeting:
      enabled: true
      description: "会议管理模块"
      priority: ["P0", "P1"]
      
    admin:
      enabled: true
      description: "管理员模块"
      priority: ["P1"]
      
    ui:
      enabled: false       # UI 测试需要浏览器，默认关闭
      description: "前端界面模块"
      priority: ["P1", "P2"]
  
  # 失败处理策略
  on_failure: "continue"   # continue = 失败后继续 / stop = 失败即停
  
  # 每个用例之间的间隔（毫秒）
  request_delay: 200

# ---------- 通知（可选）----------
notification:
  enabled: false
  # webhook_url: "https://hooks.slack.com/..."  # 从环境变量读取: TEST_NOTIFY_WEBHOOK
  # 通知触发条件: always | on_failure | never
  trigger: "on_failure"
```

### 环境变量

| 环境变量 | 说明 | 必须 |
|---------|------|:----:|
| `TEST_ADMIN_PASSWORD` | 管理员密码 | ✅ |
| `TEST_USER_PASSWORD` | 测试用户密码 | ⭐ 有 user 模块时需要 |
| `TEST_NOTIFY_WEBHOOK` | 通知 webhook | 可选 |

---

## 四、测试用例文档规范

### 4.1 文件格式

文件：`docs/test/regression-test-cases.md`

每个用例**必须**遵循以下格式，便于自动解析：

```markdown
### TC-{模块代码}-{3位序号}: {用例名称}

| 字段 | 内容 |
|------|------|
| 优先级 | P0 |
| 前置条件 | 已登录管理员账号 |

**请求**:
- 方法: POST
- 端点: /api/v1/auth/login
- 请求头: Content-Type: application/json
- 请求体:
```json
{"username":"admin","password":"${ADMIN_PASSWORD}"}
```

**预期**:
- HTTP状态码: 200
- 响应包含: "token"
- 响应不包含: "error"

**实际结果**: （执行后自动填写）

**状态**: ⬜ 未测

---
```

### 4.2 用例编号规则

| 模块代码 | 模块名称 | 序号范围 | 示例 |
|---------|---------|---------|------|
| AUTH | 用户认证 | 001-099 | TC-AUTH-001 |
| SETTINGS | 系统设置 | 001-099 | TC-SETTINGS-001 |
| NOTES | 会议纪要 | 001-099 | TC-NOTES-001 |
| MEETING | 会议管理 | 001-099 | TC-MEETING-001 |
| ADMIN | 管理员功能 | 001-099 | TC-ADMIN-001 |
| API | 通用API | 001-099 | TC-API-001 |
| UI | 前端界面 | 001-099 | TC-UI-001 |

### 4.3 优先级定义

| 优先级 | 含义 | 执行顺序 | 失败影响 |
|--------|------|---------|---------|
| P0 | 阻塞级 - 核心功能 | 第1批 | 阻塞发布 |
| P1 | 高 - 主要功能 | 第2批 | 需要修复 |
| P2 | 中 - 次要功能 | 第3批 | 可延后修复 |

### 4.4 变量占位符

用例中支持以下变量占位符，执行时自动替换：

| 占位符 | 说明 | 来源 |
|--------|------|------|
| `${ADMIN_TOKEN}` | 管理员 JWT token | 自动获取 |
| `${USER_TOKEN}` | 普通用户 JWT token | 自动获取 |
| `${ADMIN_PASSWORD}` | 管理员密码 | 环境变量 |
| `${USER_PASSWORD}` | 用户密码 | 环境变量 |
| `${BASE_URL}` | API 基地址 | config.yaml |
| `${TEST_ID}` | 本次测试唯一 ID | 自动生成 |

---

## 五、Docker Compose 规范

### 5.1 文件要求

文件：`deploy/docker-compose.test.yml`

```yaml
# ============================================
# 回归测试环境 Docker Compose
# 由项目开发人员维护
# 要求：
#   1. 所有服务必须包含 healthcheck
#   2. 服务名必须稳定（报告要引用）
#   3. 使用测试专用端口，避免与开发环境冲突
#   4. 数据使用临时卷，测试后自动清理
# ============================================

name: {project-name}-test

services:
  # 示例：数据库
  db:
    image: mariadb:12.3
    environment:
      MARIADB_ROOT_PASSWORD: test-password  # 测试专用密码
      MYSQL_DATABASE: testdb
    ports:
      - "13306:3306"                        # 测试专用端口
    volumes:
      - test-db-data:/var/lib/mysql
    healthcheck:
      test: ["CMD", "healthcheck.sh", "--connect", "--innodb_initialized"]
      interval: 5s
      timeout: 5s
      retries: 30
      start_period: 30s

  # 示例：应用服务
  api:
    image: {project-image}:test
    ports:
      - "18080:8080"                        # 测试专用端口
    depends_on:
      db:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "curl", "-fsS", "http://localhost:8080/healthCheck"]
      interval: 5s
      timeout: 3s
      retries: 30
      start_period: 60s

volumes:
  test-db-data:
    driver: local
```

### 5.2 强制要求

| 要求 | 说明 | 原因 |
|------|------|------|
| **必须**有 healthcheck | 每个服务都要定义健康检查 | Bot 需要等待服务就绪 |
| **必须**使用测试端口 | 避免与开发环境冲突 | 防止测试影响开发 |
| **必须**数据隔离 | 使用临时 volume | 测试不污染开发数据 |
| **必须**可自动启动 | `docker compose up -d` 即可启动 | 无人值守的前提 |
| **推荐**有初始化数据 | 包含测试账号的种子数据 | 减少人工准备 |

---

## 六、报告模板规范

文件：`docs/test/report-template.md`

### 6.1 报告命名规则

```
docs/test/reports/test-report-YYYYMMDD-HHMM.md

示例：
test-report-20261222-1439.md
```

### 6.2 报告必须包含的章节

| 章节 | 必须 | 说明 |
|------|:----:|------|
| 1. 测试元信息 | ✅ | 时间、环境、版本、账户 |
| 2. 执行统计 | ✅ | 总数/通过/失败/跳过/通过率 |
| 3. 详细结果 | ✅ | 每个用例的执行状态 |
| 4. 失败分析 | ✅ | 失败原因、复现步骤、修复建议 |
| 5. 已知问题 | ✅ | 未修复问题清单 |
| 6. 环境信息 | ✅ | Docker 状态、服务版本 |
| 7. 测试结论 | ✅ | 通过/有条件通过/不通过 |
| 8. 附件 | 可选 | 日志、截图 |

---

## 七、一键执行脚本

文件：`scripts/regression-test.sh`

```bash
#!/usr/bin/env bash
# ============================================
# 全自动回归测试脚本
# 用法: ./scripts/regression-test.sh [选项]
# 
# 选项:
#   --config <path>     指定配置文件 (默认: docs/test/config.yaml)
#   --module <name>     只执行指定模块
#   --priority <level>  只执行指定优先级 (P0/P1/P2)
#   --cleanup           测试完成后清理环境
#   --no-env            跳过环境启动（使用已有环境）
#   --verbose           输出详细日志
#   --help              显示帮助
# ============================================

set -euo pipefail

# ---------- 颜色输出 ----------
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log_info()  { echo -e "${BLUE}[INFO]${NC}  $*"; }
log_pass()  { echo -e "${GREEN}[PASS]${NC}  $*"; }
log_fail()  { echo -e "${RED}[FAIL]${NC}  $*"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
log_step()  { echo -e "\n${BLUE}━━━ $* ━━━${NC}"; }

# ---------- 默认值 ----------
CONFIG_FILE="docs/test/config.yaml"
MODULE=""
PRIORITY=""
CLEANUP=false
START_ENV=true
VERBOSE=false
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

# ---------- 解析参数 ----------
while [[ $# -gt 0 ]]; do
  case $1 in
    --config)    CONFIG_FILE="$2"; shift 2 ;;
    --module)    MODULE="$2"; shift 2 ;;
    --priority)  PRIORITY="$2"; shift 2 ;;
    --cleanup)   CLEANUP=true; shift ;;
    --no-env)    START_ENV=false; shift ;;
    --verbose)   VERBOSE=true; shift ;;
    --help)
      echo "用法: $0 [选项]"
      echo "  --config <path>     指定配置文件"
      echo "  --module <name>     只执行指定模块"
      echo "  --priority <level>  只执行指定优先级"
      echo "  --cleanup           测试完成后清理环境"
      echo "  --no-env            跳过环境启动"
      echo "  --verbose           输出详细日志"
      exit 0 ;;
    *) echo "未知参数: $1"; exit 1 ;;
  esac
done

cd "$PROJECT_ROOT"

# ============================================
# 步骤 1: 加载配置
# ============================================
log_step "步骤 1: 加载配置"

if [[ ! -f "$CONFIG_FILE" ]]; then
  log_fail "配置文件不存在: $CONFIG_FILE"
  exit 1
fi

log_info "配置文件: $CONFIG_FILE"

# 解析 YAML（使用 python3）
eval $(python3 -c "
import yaml, sys
with open('$CONFIG_FILE') as f:
    cfg = yaml.safe_load(f)
    
def get(d, *keys, default=''):
    for k in keys:
        if not isinstance(d, dict): return default
        d = d.get(k, default)
    return d if d is not None else default

print(f'PROJECT_NAME=\"{get(cfg,\"project\",\"name\")}\"')
print(f'COMPOSE_FILE=\"{get(cfg,\"environment\",\"compose_file\")}\"')
print(f'HEALTH_URL=\"{get(cfg,\"environment\",\"health_check_url\")}\"')
print(f'STARTUP_TIMEOUT={get(cfg,\"environment\",\"startup_timeout\",default=120)}')
print(f'CLEANUP_AFTER={str(get(cfg,\"environment\",\"cleanup\",default=False)).lower()}')
print(f'LOGIN_ENDPOINT=\"{get(cfg,\"auth\",\"login_endpoint\")}\"')
print(f'USERNAME_FIELD=\"{get(cfg,\"auth\",\"username_field\")}\"')
print(f'PASSWD_FIELD=\"{get(cfg,\"auth\",\"password_field\")}\"')
print(f'ADMIN_USER=\"{get(cfg,\"accounts\",\"admin\",\"username\")}\"')
print(f'TEST_USER=\"{get(cfg,\"accounts\",\"user\",\"username\")}\"')
print(f'CASES_FILE=\"{get(cfg,\"test\",\"cases_file\")}\"')
print(f'REPORTS_DIR=\"{get(cfg,\"test\",\"reports_dir\")}\"')
print(f'ON_FAILURE=\"{get(cfg,\"test\",\"on_failure\")}\"')
" 2>/dev/null)

# 检查必需的环境变量
if [[ -z "${TEST_ADMIN_PASSWORD:-}" ]]; then
  log_fail "环境变量 TEST_ADMIN_PASSWORD 未设置"
  exit 1
fi

log_pass "配置加载完成: $PROJECT_NAME"

# ============================================
# 步骤 2: 启动 Docker 环境
# ============================================
if [[ "$START_ENV" == true ]]; then
  log_step "步骤 2: 启动 Docker 环境"
  
  if [[ ! -f "$COMPOSE_FILE" ]]; then
    log_fail "Docker Compose 文件不存在: $COMPOSE_FILE"
    exit 1
  fi
  
  log_info "启动服务: docker compose -f $COMPOSE_FILE up -d"
  docker compose -f "$COMPOSE_FILE" up -d
  
  # 等待健康检查
  log_info "等待服务健康检查..."
  ELAPSED=0
  until curl -sf "$HEALTH_URL" > /dev/null 2>&1; do
    if [[ $ELAPSED -ge $STARTUP_TIMEOUT ]]; then
      log_fail "服务启动超时 (${STARTUP_TIMEOUT}s)"
      log_info "查看日志: docker compose -f $COMPOSE_FILE logs"
      exit 1
    fi
    sleep 5
    ELAPSED=$((ELAPSED + 5))
    echo -n "."
  done
  echo ""
  log_pass "服务已就绪 (耗时 ${ELAPSED}s)"
else
  log_step "步骤 2: 跳过环境启动 (--no-env)"
  # 仍然检查健康状态
  if ! curl -sf "$HEALTH_URL" > /dev/null 2>&1; then
    log_fail "服务未运行: $HEALTH_URL"
    exit 1
  fi
  log_pass "服务已运行"
fi

# ============================================
# 步骤 3: 认证获取 Token
# ============================================
log_step "步骤 3: 认证获取 Token"

# 管理员登录
LOGIN_RESP=$(curl -sf -X POST "${HEALTH_URL%/healthCheck}${LOGIN_ENDPOINT}" \
  -H "Content-Type: application/json" \
  -d "{\"${USERNAME_FIELD}\":\"${ADMIN_USER}\",\"${PASSWORD_FIELD}\":\"${TEST_ADMIN_PASSWORD}\"}" 2>&1)

ADMIN_TOKEN=$(echo "$LOGIN_RESP" | python3 -c "import sys,json; print(json.load(sys.stdin).get('token',''))" 2>/dev/null)

if [[ -z "$ADMIN_TOKEN" ]]; then
  log_fail "管理员登录失败"
  exit 1
fi
log_pass "管理员 Token 获取成功"

# 用户登录（如果有测试用户）
USER_TOKEN=""
if [[ -n "$TEST_USER" ]] && [[ -n "${TEST_USER_PASSWORD:-}" ]]; then
  LOGIN_RESP=$(curl -sf -X POST "${HEALTH_URL%/healthCheck}${LOGIN_ENDPOINT}" \
    -H "Content-Type: application/json" \
    -d "{\"${USERNAME_FIELD}\":\"${TEST_USER}\",\"${PASSWORD_FIELD}\":\"${TEST_USER_PASSWORD}\"}" 2>&1)
  USER_TOKEN=$(echo "$LOGIN_RESP" | python3 -c "import sys,json; print(json.load(sys.stdin).get('token',''))" 2>/dev/null)
  if [[ -n "$USER_TOKEN" ]]; then
    log_pass "测试用户 Token 获取成功"
  fi
fi

# ============================================
# 步骤 4-6: 执行测试用例 & 生成报告
# ============================================
log_step "步骤 4-6: 执行测试用例"

# 生成时间戳
TIMESTAMP=$(date +%Y%m%d-%H%M)
REPORT_FILE="${REPORTS_DIR}/test-report-${TIMESTAMP}.md"
mkdir -p "$REPORTS_DIR"

# 调用测试执行器（Python 脚本）
python3 "$SCRIPT_DIR/test-executor.py" \
  --config "$CONFIG_FILE" \
  --cases "$CASES_FILE" \
  --report "$REPORT_FILE" \
  --admin-token "$ADMIN_TOKEN" \
  --user-token "$USER_TOKEN" \
  ${MODULE:+--module "$MODULE"} \
  ${PRIORITY:+--priority "$PRIORITY"} \
  ${VERBOSE:+--verbose}

TEST_EXIT=$?

# ============================================
# 步骤 7: 输出摘要
# ============================================
log_step "步骤 7: 测试摘要"

if [[ -f "$REPORT_FILE" ]]; then
  # 提取统计信息
  TOTAL=$(grep -oP '用例总数.*?(\d+)' "$REPORT_FILE" | grep -oP '\d+')
  PASSED=$(grep -oP '✅ 通过.*?(\d+)' "$REPORT_FILE" | grep -oP '\d+')
  FAILED=$(grep -oP '❌ 失败.*?(\d+)' "$REPORT_FILE" | grep -oP '\d+')
  
  echo ""
  echo "╔══════════════════════════════════════╗"
  echo "║         回归测试完成                 ║"
  echo "╠══════════════════════════════════════╣"
  echo "║  项目:    $PROJECT_NAME"
  echo "║  用例数:  ${TOTAL:-?}"
  echo "║  通过:    ${PASSED:-?} ✅"
  echo "║  失败:    ${FAILED:-?} ❌"
  echo "║  报告:    $REPORT_FILE"
  echo "╚══════════════════════════════════════╝"
  echo ""
fi

# ============================================
# 步骤 8: 环境清理
# ============================================
if [[ "$CLEANUP" == true ]] || [[ "$CLEANUP_AFTER" == "true" ]]; then
  log_step "步骤 8: 清理测试环境"
  docker compose -f "$COMPOSE_FILE" down -v
  log_pass "环境已清理"
fi

exit $TEST_EXIT
```

---

## 八、测试执行器 (test-executor.py)

文件：`scripts/test-executor.py`

```python
#!/usr/bin/env python3
"""
全自动回归测试执行器
解析测试用例文档 → 执行 HTTP 请求 → 生成测试报告
"""

import argparse
import json
import os
import re
import sys
import time
from datetime import datetime
from pathlib import Path

import requests
import yaml


class RegressionTester:
    def __init__(self, config_path, cases_path, report_path, 
                 admin_token="", user_token=""):
        self.config = self._load_yaml(config_path)
        self.cases_path = cases_path
        self.report_path = report_path
        self.admin_token = admin_token
        self.user_token = user_token
        
        # 统计数据
        self.stats = {
            "total": 0, "passed": 0, "failed": 0, 
            "skipped": 0, "results": []
        }
        
        # 从配置获取基础信息
        env_cfg = self.config.get("environment", {})
        auth_cfg = self.config.get("auth", {})
        
        self.base_url = env_cfg.get("health_check_url", "").replace("/healthCheck", "")
        self.on_failure = self.config.get("test", {}).get("on_failure", "continue")
        self.request_delay = self.config.get("test", {}).get("request_delay", 200) / 1000
        
        # 变量替换映射
        self.variables = {
            "${ADMIN_TOKEN}": admin_token,
            "${USER_TOKEN}": user_token,
            "${ADMIN_PASSWORD}": os.environ.get("TEST_ADMIN_PASSWORD", ""),
            "${USER_PASSWORD}": os.environ.get("TEST_USER_PASSWORD", ""),
            "${BASE_URL}": self.base_url,
            "${TEST_ID}": datetime.now().strftime("%Y%m%d%H%M%S"),
        }
    
    def _load_yaml(self, path):
        with open(path, 'r', encoding='utf-8') as f:
            return yaml.safe_load(f)
    
    def _replace_vars(self, text):
        """替换文本中的变量占位符"""
        if not text:
            return text
        for var, val in self.variables.items():
            text = text.replace(var, str(val))
        return text
    
    def parse_cases(self, module_filter="", priority_filter=""):
        """解析 Markdown 格式的测试用例文档"""
        with open(self.cases_path, 'r', encoding='utf-8') as f:
            content = f.read()
        
        cases = []
        # 匹配用例块
        pattern = r'### (TC-[A-Z]+-\d+): (.+?)(?=### TC-|\Z)'
        matches = re.findall(pattern, content, re.DOTALL)
        
        for case_id_block, case_body in matches:
            case = self._parse_case(case_id_block, case_body)
            if not case:
                continue
            
            # 模块过滤
            if module_filter and case["module"] != module_filter:
                continue
            
            # 优先级过滤
            if priority_filter and case["priority"] != priority_filter:
                continue
            
            cases.append(case)
        
        # 按优先级排序
        priority_order = {"P0": 0, "P1": 1, "P2": 2}
        cases.sort(key=lambda x: priority_order.get(x["priority"], 3))
        
        return cases
    
    def _parse_case(self, case_id, body):
        """解析单个用例"""
        try:
            # 提取模块代码
            module = case_id.split("-")[1]
            
            # 提取用例名称
            name_match = re.search(r'^(.+?)$', body.strip(), re.MULTILINE)
            name = name_match.group(1) if name_match else case_id
            
            # 提取表格字段
            fields = {}
            for match in re.finditer(r'\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|', body):
                key = match.group(1).strip()
                val = match.group(2).strip()
                fields[key] = val
            
            # 提取请求信息
            method_match = re.search(r'方法:\s*(\w+)', body)
            endpoint_match = re.search(r'端点:\s*(.+)', body)
            body_match = re.search(r'请求体:?\s*```json\s*(.+?)\s*```', body, re.DOTALL)
            headers_match = re.search(r'请求头:?\s*(.+?)(?=\n\n|\n-|\Z)', body, re.DOTALL)
            
            # 提取预期信息
            http_match = re.search(r'HTTP状态码:\s*(\d+)', body)
            contains_match = re.findall(r'响应包含:\s*(.+)', body)
            not_contains_match = re.findall(r'响应不包含:\s*(.+)', body)
            
            return {
                "id": case_id.strip(),
                "name": name,
                "module": module,
                "priority": fields.get("优先级", "P2"),
                "method": method_match.group(1) if method_match else "GET",
                "endpoint": endpoint_match.group(1).strip() if endpoint_match else "/",
                "request_body": body_match.group(1) if body_match else None,
                "request_headers": headers_match.group(1) if headers_match else "",
                "expected_http": int(http_match.group(1)) if http_match else 200,
                "expected_contains": [c.strip() for c in contains_match],
                "expected_not_contains": [c.strip() for c in not_contains_match],
            }
        except Exception as e:
            print(f"  ⚠️ 解析用例失败 {case_id}: {e}")
            return None
    
    def execute_case(self, case):
        """执行单个测试用例"""
        url = self.base_url + self._replace_vars(case["endpoint"])
        
        # 准备请求头
        headers = {"Content-Type": "application/json"}
        if self.admin_token:
            headers["Authorization"] = f"Bearer {self.admin_token}"
        
        # 准备请求体
        body = self._replace_vars(case["request_body"]) if case["request_body"] else None
        
        try:
            # 发送请求
            resp = requests.request(
                method=case["method"],
                url=url,
                headers=headers,
                json=json.loads(body) if body else None,
                timeout=30
            )
            
            # 验证结果
            actual_body = resp.text
            
            checks = []
            checks.append(("HTTP状态码", resp.status_code == case["expected_http"],
                          f"预期{case['expected_http']}, 实际{resp.status_code}"))
            
            for expected in case["expected_contains"]:
                checks.append((f"包含'{expected}'", expected in actual_body, ""))
            
            for not_expected in case["expected_not_contains"]:
                checks.append((f"不包含'{not_expected}'", not_expected not in actual_body, ""))
            
            passed = all(c[1] for c in checks)
            
            return {
                "status": "passed" if passed else "failed",
                "http_code": resp.status_code,
                "response": actual_body[:500],
                "checks": checks
            }
            
        except Exception as e:
            return {
                "status": "failed",
                "http_code": 0,
                "response": str(e),
                "checks": [("请求异常", False, str(e))]
            }
    
    def run(self, module_filter="", priority_filter=""):
        """执行所有测试用例"""
        cases = self.parse_cases(module_filter, priority_filter)
        
        print(f"\n  发现 {len(cases)} 个测试用例")
        print(f"  模块过滤: {module_filter or '全部'}")
        print(f"  优先级过滤: {priority_filter or '全部'}")
        print()
        
        for i, case in enumerate(cases, 1):
            print(f"  [{i}/{len(cases)}] {case['id']}: {case['name']}...", end=" ")
            
            result = self.execute_case(case)
            self.stats["total"] += 1
            
            if result["status"] == "passed":
                self.stats["passed"] += 1
                print("✅")
            else:
                self.stats["failed"] += 1
                print(f"❌ (HTTP {result['http_code']})")
                
                if self.on_failure == "stop":
                    print("  🛑 on_failure=stop，终止执行")
                    break
            
            self.stats["results"].append({**case, **result})
            
            # 请求间隔
            if self.request_delay > 0:
                time.sleep(self.request_delay)
        
        return self.stats
    
    def generate_report(self):
        """生成 Markdown 格式的测试报告"""
        now = datetime.now()
        
        report = f"""# 回归测试报告 - {now.strftime('%Y-%m-%d %H:%M')}

## 1. 测试元信息

| 项目 | 内容 |
|------|------|
| **测试时间** | {now.strftime('%Y-%m-%d %H:%M:%S')} |
| **执行人** | 全自动回归测试 Bot |
| **测试环境** | 本地 Docker |
| **代码版本** | {os.environ.get('GIT_COMMIT', 'unknown')} |
| **项目** | {self.config.get('project', {}).get('name', 'Unknown')} |

### 测试账户

| 账号 | 角色 | 用途 |
|------|------|------|
| {self.config.get('accounts', {}).get('admin', {}).get('username', 'admin')} | admin | 管理员操作 |
| {self.config.get('accounts', {}).get('user', {}).get('username', 'testuser')} | user | 普通用户操作 |

---

## 2. 执行统计

| 指标 | 数值 |
|------|------|
| 用例总数 | {self.stats['total']} |
| ✅ 通过 | {self.stats['passed']} |
| ❌ 失败 | {self.stats['failed']} |
| ⏭️ 跳过 | {self.stats['skipped']} |
| **通过率** | **{self.stats['passed']/max(self.stats['total'],1)*100:.1f}%** |

---

## 3. 详细测试结果

"""
        
        # 按模块分组
        by_module = {}
        for r in self.stats["results"]:
            mod = r["module"]
            if mod not in by_module:
                by_module[mod] = []
            by_module[mod].append(r)
        
        for module, results in by_module.items():
            passed = sum(1 for r in results if r["status"] == "passed")
            report += f"### {module} 模块 ({passed}/{len(results)} 通过)\n\n"
            report += "| 用例ID | 名称 | 优先级 | 状态 | HTTP | 备注 |\n"
            report += "|--------|------|--------|------|------|------|\n"
            
            for r in results:
                status = "✅" if r["status"] == "passed" else "❌"
                note = ""
                if r["status"] == "failed":
                    failed_checks = [c[0] for c in r["checks"] if not c[1]]
                    note = "; ".join(failed_checks[:2])
                report += f"| {r['id']} | {r['name']} | {r['priority']} | {status} | {r['http_code']} | {note} |\n"
            
            report += "\n"
        
        # 失败分析
        failed_cases = [r for r in self.stats["results"] if r["status"] == "failed"]
        if failed_cases:
            report += "---\n\n## 4. 失败分析\n\n"
            for r in failed_cases:
                report += f"### {r['id']}: {r['name']}\n\n"
                report += f"**请求**: {r['method']} {r['endpoint']}\n\n"
                report += f"**响应** (HTTP {r['http_code']}):\n```\n{r['response'][:500]}\n```\n\n"
                report += "**失败检查项**:\n"
                for check_name, passed, detail in r["checks"]:
                    if not passed:
                        report += f"- ❌ {check_name} {detail}\n"
                report += "\n"
        
        # 写入文件
        Path(self.report_path).parent.mkdir(parents=True, exist_ok=True)
        with open(self.report_path, 'w', encoding='utf-8') as f:
            f.write(report)
        
        print(f"\n  📄 报告已生成: {self.report_path}")
        return self.report_path


def main():
    parser = argparse.ArgumentParser(description='全自动回归测试执行器')
    parser.add_argument('--config', required=True, help='配置文件路径')
    parser.add_argument('--cases', required=True, help='测试用例文件路径')
    parser.add_argument('--report', required=True, help='报告输出路径')
    parser.add_argument('--admin-token', default='', help='管理员Token')
    parser.add_argument('--user-token', default='', help='用户Token')
    parser.add_argument('--module', default='', help='只执行指定模块')
    parser.add_argument('--priority', default='', help='只执行指定优先级')
    parser.add_argument('--verbose', action='store_true', help='详细输出')
    
    args = parser.parse_args()
    
    tester = RegressionTester(
        config_path=args.config,
        cases_path=args.cases,
        report_path=args.report,
        admin_token=args.admin_token,
        user_token=args.user_token
    )
    
    stats = tester.run(module_filter=args.module, priority_filter=args.priority)
    report_path = tester.generate_report()
    
    # 返回码: 0=全部通过, 1=有失败
    sys.exit(0 if stats["failed"] == 0 else 1)


if __name__ == '__main__':
    main()
```

---

## 九、新项目接入 checklist

### 步骤 1: 项目方准备（约 30 分钟）

- [ ] 创建 `deploy/docker-compose.test.yml`（包含 healthcheck）
- [ ] 创建 `docs/test/config.yaml`（填写项目配置）
- [ ] 创建 `docs/test/regression-test-cases.md`（编写测试用例）
- [ ] 准备测试账号，设置环境变量 `TEST_ADMIN_PASSWORD`

### 步骤 2: Bot 初始化（自动）

- [ ] 生成 `docs/test/report-template.md`
- [ ] 生成 `scripts/regression-test.sh`
- [ ] 生成 `scripts/test-executor.py`
- [ ] 验证 Docker 环境可启动

### 步骤 3: 首次执行（自动）

- [ ] 运行 `./scripts/regression-test.sh`
- [ ] 检查报告输出
- [ ] 确认所有 P0 用例通过

### 步骤 4: 接入 CI/CD（可选）

```yaml
# .github/workflows/regression-test.yml
name: Regression Test
on:
  schedule:
    - cron: '0 2 * * *'  # 每天凌晨 2 点
  workflow_dispatch:

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - name: Run Regression Test
        env:
          TEST_ADMIN_PASSWORD: ${{ secrets.TEST_ADMIN_PASSWORD }}
        run: |
          ./scripts/regression-test.sh --cleanup
```

---

## 十、约束与限制

### 当前支持

| 能力 | 状态 |
|------|------|
| REST API 测试 | ✅ 完全支持 |
| Docker 环境管理 | ✅ 完全支持 |
| Markdown 用例解析 | ✅ 完全支持 |
| 变量替换 | ✅ 完全支持 |
| 报告生成 | ✅ 完全支持 |
| 模块/优先级过滤 | ✅ 完全支持 |
| 失败策略控制 | ✅ 完全支持 |

### 当前限制

| 限制 | 说明 | 解决方案 |
|------|------|---------|
| UI 交互测试 | 需要浏览器自动化 | 集成 Playwright（规划中） |
| WebSocket 测试 | 当前仅支持 HTTP | 扩展 executor 支持 ws |
| 性能/压测 | 不在回归测试范围 | 使用专门压测工具 |
| 第三方服务 | 不能依赖生产服务 | 使用 mock 或测试环境 |

---

## 十一、版本历史

| 版本 | 日期 | 变更 |
|------|------|------|
| v1.0 | 2026-12-22 | 初始版本，基于 plugNmeet 项目沉淀 |

---

**规范维护**: 测试 Bot  
**适用范围**: 所有 Web 项目  
**最后更新**: 2026-12-22
