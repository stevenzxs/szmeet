#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Backend API contract regression runner.

Reads docs/backend/api-contract-standard.yaml and executes backend API
contract tests without involving frontend/UI.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

import requests
import yaml


@dataclass
class TestResult:
    case_id: str
    api_id: str
    name: str
    method: str
    path: str
    expected_status: int
    actual_status: Optional[int]
    passed: bool
    error: str = ""
    request_body: Dict[str, Any] = field(default_factory=dict)
    response_text: str = ""


def load_yaml(path: Path) -> Dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


def load_env_file(path: Path) -> Dict[str, str]:
    envs: Dict[str, str] = {}
    if not path.exists():
        return envs
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        envs[key.strip()] = value.strip()
    return envs


def pick_env(env_file: Dict[str, str], key: str) -> str:
    return os.getenv(key) or env_file.get(key, "")


def getenv_required(name: str) -> str:
    value = os.getenv(name)
    if not value:
        raise RuntimeError(f"missing required environment variable: {name}")
    return value


def resolve_value(value: Any, variables: Dict[str, str]) -> Any:
    if isinstance(value, str):
        for key, replacement in variables.items():
            value = value.replace("${" + key + "}", replacement)
        return value
    if isinstance(value, dict):
        return {k: resolve_value(v, variables) for k, v in value.items()}
    if isinstance(value, list):
        return [resolve_value(v, variables) for v in value]
    return value


def normalize_headers(headers: Optional[Dict[str, Any]]) -> Dict[str, str]:
    if not headers:
        return {}
    return {str(k): str(v) for k, v in headers.items()}


def body_contains(body_text: str, markers: List[str]) -> List[str]:
    missing = []
    for marker in markers or []:
        if marker not in body_text:
            missing.append(marker)
    return missing


def body_not_contains(body_text: str, markers: List[str]) -> List[str]:
    present = []
    for marker in markers or []:
        if marker in body_text:
            present.append(marker)
    return present


def flatten_json(data: Any, prefix: str = "") -> Dict[str, Any]:
    items: Dict[str, Any] = {}
    if isinstance(data, dict):
        for k, v in data.items():
            key = f"{prefix}.{k}" if prefix else k
            items.update(flatten_json(v, key))
    else:
        items[prefix] = data
    return items


def fetch_json_field(data: Any, dotted_path: str) -> Any:
    current = data
    for part in dotted_path.split("."):
        if isinstance(current, dict) and part in current:
            current = current[part]
        else:
            return None
    return current


def login(base_url: str, auth_cfg: Dict[str, Any], variables: Dict[str, str]) -> str:
    login_endpoint = auth_cfg.get("login_endpoint")
    username_field = auth_cfg.get("username_field", "username")
    password_field = auth_cfg.get("password_field", "password")
    token_header = auth_cfg.get("token_header", "Authorization")
    token_prefix = auth_cfg.get("token_prefix", "Bearer")

    payload = {
        username_field: variables["ADMIN_USER"],
        password_field: variables["ADMIN_PASSWORD"],
    }
    resp = requests.post(base_url + login_endpoint, json=payload, timeout=20)
    if resp.status_code != 200:
        raise RuntimeError(f"admin login failed: HTTP {resp.status_code} {resp.text[:200]}")
    token = None
    try:
        data = resp.json()
        token = data.get("token") or data.get("access_token") or data.get("accessToken")
    except Exception:
        token = None
    if not token:
        raise RuntimeError("admin login succeeded but token not found in response")
    return f"{token_prefix} {token}" if token_prefix else token


def wait_for_health(health_url: str, timeout: int, interval: int) -> None:
    start = time.time()
    while True:
        try:
            resp = requests.get(health_url, timeout=5)
            if resp.status_code == 200:
                return
        except requests.RequestException:
            pass
        if time.time() - start > timeout:
            raise RuntimeError(f"health check timeout: {health_url}")
        time.sleep(interval)


def run_case(
    base_url: str,
    api_id: str,
    case: Dict[str, Any],
    variables: Dict[str, str],
    default_headers: Dict[str, str],
) -> TestResult:
    req = case.get("request", {}) or {}
    exp = case.get("expected", {}) or {}

    method = req.get("method", "GET").upper()
    path = resolve_value(req.get("path", ""), variables)
    headers = normalize_headers(resolve_value(req.get("headers", {}), variables))
    body = resolve_value(req.get("body", {}), variables)

    merged_headers = dict(default_headers)
    merged_headers.update(headers)

    url = base_url + path
    started = time.time()
    actual_status = None
    response_text = ""
    error = ""
    try:
        resp = requests.request(
            method=method,
            url=url,
            headers=merged_headers,
            json=body if body else None,
            timeout=30,
        )
        actual_status = resp.status_code
        response_text = resp.text
    except Exception as exc:
        error = str(exc)

    expected_status = int(exp.get("status", 200))
    passed = True
    if error:
        passed = False
    elif actual_status != expected_status:
        passed = False
    else:
        missing_contains = body_contains(response_text, exp.get("body_contains", []) or [])
        present_not_contains = body_not_contains(response_text, exp.get("body_not_contains", []) or [])
        if missing_contains or present_not_contains:
            passed = False
            parts = []
            if missing_contains:
                parts.append("missing_contains=" + ",".join(missing_contains))
            if present_not_contains:
                parts.append("should_not_contain=" + ",".join(present_not_contains))
            error = "; ".join(parts)

    return TestResult(
        case_id=case.get("id", ""),
        api_id=api_id,
        name=case.get("name", ""),
        method=method,
        path=path,
        expected_status=expected_status,
        actual_status=actual_status,
        passed=passed,
        error=error,
        request_body=body,
        response_text=response_text[:1000],
    )


def render_report(project: Dict[str, Any], results: List[TestResult], base_url: str) -> str:
    passed = sum(1 for r in results if r.passed)
    failed = sum(1 for r in results if not r.passed)
    total = len(results)
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    lines = []
    lines.append(f"# Backend API Contract Regression Report - {now}")
    lines.append("")
    lines.append("## 1. Summary")
    lines.append("")
    lines.append(f"- Project: {project.get('name', '')}")
    lines.append(f"- Base URL: {base_url}")
    lines.append(f"- Total: {total}")
    lines.append(f"- Passed: {passed}")
    lines.append(f"- Failed: {failed}")
    lines.append("")
    lines.append("## 2. Detailed Results")
    lines.append("")
    lines.append("| Case ID | API | Name | Method | Path | Expected | Actual | Status | Error |")
    lines.append("|---|---|---|---|---|---:|---:|---|---|")
    for r in results:
        status = "PASS" if r.passed else "FAIL"
        lines.append(
            f"| {r.case_id} | {r.api_id} | {r.name} | {r.method} | {r.path} | {r.expected_status} | {r.actual_status if r.actual_status is not None else '-'} | {status} | {r.error.replace('|', '/')} |"
        )
    lines.append("")
    if failed:
        lines.append("## 3. Failures")
        lines.append("")
        for r in results:
            if not r.passed:
                lines.append(f"### {r.case_id}: {r.name}")
                lines.append("")
                lines.append(f"- API: {r.api_id}")
                lines.append(f"- Request: {r.method} {r.path}")
                lines.append(f"- Expected Status: {r.expected_status}")
                lines.append(f"- Actual Status: {r.actual_status}")
                lines.append(f"- Error: {r.error}")
                lines.append("")
                lines.append("Response preview:")
                lines.append("```text")
                lines.append(r.response_text)
                lines.append("```")
                lines.append("")
    return "\n".join(lines) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description="Backend API contract regression runner")
    parser.add_argument("--config", default="docs/backend/api-contract-standard.yaml")
    parser.add_argument("--output", default=None)
    args = parser.parse_args()

    cfg_path = Path(args.config)
    if not cfg_path.exists():
        print(f"config file not found: {cfg_path}", file=sys.stderr)
        return 2

    env_file = load_env_file(Path("docs/backend/test.env"))
    cfg = load_yaml(cfg_path)
    env_cfg = cfg.get("environment", {}) or {}
    auth_cfg = cfg.get("auth", {}) or {}
    accounts = cfg.get("accounts", {}) or {}

    test_url = pick_env(env_file, "TEST_URL")
    test_name = pick_env(env_file, "TEST_NAME")
    test_password = pick_env(env_file, "TEST_PASSWORD")

    if test_url:
        health_url = test_url
        base_url = test_url.replace("/healthCheck", "")
    else:
        base_url = env_cfg.get("base_url", "http://localhost:8080")
        health_url = env_cfg.get("health_check_url", base_url + "/healthCheck")
    startup_timeout = int(env_cfg.get("startup_timeout", 120))
    health_interval = int(env_cfg.get("health_check_interval", 5))

    admin_username = test_name or (accounts.get("admin", {}) or {}).get("username", "admin")
    admin_password = test_password
    if not admin_password:
        admin_password_env = (accounts.get("admin", {}) or {}).get("password_env", "TEST_ADMIN_PASSWORD")
        admin_password = getenv_required(admin_password_env)

    variables = {
        "ADMIN_USER": admin_username,
        "ADMIN_PASSWORD": admin_password,
        "ADMIN_TOKEN": "",
        "USER_TOKEN": "",
        "BASE_URL": base_url,
    }

    wait_for_health(health_url, startup_timeout, health_interval)
    admin_token = login(base_url, auth_cfg, variables)
    variables["ADMIN_TOKEN"] = admin_token.replace("Bearer ", "").replace("Bearer", "").strip()

    contracts = cfg.get("contracts", {}) or {}
    results: List[TestResult] = []

    default_headers = {
        "Content-Type": "application/json",
    }

    token_header = auth_cfg.get("token_header", "Authorization")
    token_prefix = auth_cfg.get("token_prefix", "Bearer")
    default_headers[token_header] = f"{token_prefix} {variables['ADMIN_TOKEN']}" if token_prefix else variables["ADMIN_TOKEN"]

    for api_id, contract in contracts.items():
        for case in (contract.get("test_cases", []) or []):
            result = run_case(base_url, api_id, case, variables, default_headers)
            results.append(result)

    report = render_report(cfg.get("project", {}) or {}, results, base_url)

    output = args.output
    if not output:
        ts = datetime.now().strftime("%Y%m%d-%H%M")
        output = f"docs/test/reports/backend-api-contract-report-{ts}.md"
    out_path = Path(output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(report, encoding="utf-8")

    print(f"total={len(results)} passed={sum(1 for r in results if r.passed)} failed={sum(1 for r in results if not r.passed)}")
    print(f"report={out_path}")
    return 0 if all(r.passed for r in results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
