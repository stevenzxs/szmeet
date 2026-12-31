#!/usr/bin/env node
/**
 * 邮箱验证码发送 429 回归（用户反馈自动收录，TC-AUTH-007）。
 * 只访问本地 deploy/dev 入口（http://localhost:18080），不发送到任何真实用户邮箱；
 * 仅使用保留域名 example.invalid，不打印邮箱、验证码、凭据或令牌。
 *
 * 用法：
 *   node docs/test/verify-email-code-rate-limit.mjs [--case TC-AUTH-007A|B|C] [--out-dir <dir>]
 * 退出码：0 全通过；1 有失败；2 参数错误；3 仅有未验证（或环境无法判定）。
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PASSED = '通过';
const FAILED = '失败';
const PENDING = '未验证';

function ts() {
  return new Date().toISOString();
}

function rnd() {
  return randomUUID().replace(/-/g, '').slice(0, 10);
}

function emailFor(label) {
  return `qa-${label}-${rnd()}@example.invalid`;
}

function hasCjk(text) {
  return /[\u4e00-\u9fff]/.test(text || '');
}

async function sendCode(base, email, xff) {
  const headers = { 'Content-Type': 'application/json' };
  if (xff) headers['X-Forwarded-For'] = xff;
  const startedAt = ts();
  try {
    const res = await fetch(new URL('/api/v1/auth/email-code', base), {
      method: 'POST',
      headers,
      body: JSON.stringify({ email }),
      signal: AbortSignal.timeout(20000),
    });
    let body = {};
    try {
      body = await res.json();
    } catch {
      body = {};
    }
    return {
      at: startedAt,
      http: res.status,
      retryAfter: res.headers.get('retry-after') || '',
      msg: typeof body.msg === 'string' ? body.msg : '',
      status: body.status === true,
      hasDevCode: Object.hasOwn(body, 'dev_code'),
    };
  } catch (err) {
    return { at: startedAt, http: 0, retryAfter: '', msg: `network error: ${err?.name ?? 'unknown'}`, status: false, hasDevCode: false };
  }
}

// 不依赖具体语言/英文文案：任何 429 都视为限流或冷却命中。
// A2 要求失败后重试不得出现任何 429；B/C 只校验 429 文案是否为中文可理解提示。
function is429(r) {
  return r.http === 429;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 等共享限流窗口（1 分钟）恢复，避免上一次运行的窗口影响本用例。
async function waitLimiterReady(base) {
  const attempts = [];
  for (let i = 0; i < 8; i++) {
    const r = await sendCode(base, emailFor('limiter-probe'), `203.0.113.${200 + i}`);
    attempts.push({ http: r.http, limiterHit: is429(r), at: r.at });
    if (!is429(r)) return { ready: true, attempts };
    await sleep(10000);
  }
  return { ready: false, attempts };
}

async function caseA(base) {
  const result = { case: 'TC-AUTH-007A', title: '单次发送不应误触 429，且失败后不应占用冷却', status: PENDING, assertions: [], observed: [] };
  await waitLimiterReady(base);
  const email = emailFor('a');
  const first = await sendCode(base, email, '203.0.113.11');
  result.observed.push({ step: 'first', http: first.http, msg: first.msg, hasDevCode: first.hasDevCode });

  // 1) 本地配置为 smtp 时，有效邮箱的一次发送应成功（200 + status true）；当前返回 500 即为失败
  result.assertions.push({
    id: 'A1-first-send-ok',
    expected: '首次发送 HTTP 200 且 status=true（不应 500/429）',
    actual: `HTTP ${first.http} msg=${first.msg || '(empty)'}`,
    ok: first.http === 200 && first.status,
  });

  if (first.http !== 200) {
    // 2) 首次发送失败后立刻重试：不应返回 60s 冷却 429
    const retry = await sendCode(base, email, '203.0.113.11');
    result.observed.push({ step: 'retry-after-failure', http: retry.http, msg: retry.msg });
    result.assertions.push({
      id: 'A2-failed-send-no-cooldown',
      expected: '发送失败后同一邮箱立即重试不得返回 429 冷却',
      actual: `HTTP ${retry.http} msg=${retry.msg || '(empty)'}`,
      ok: retry.http !== 429,
    });
    result.assertions.push({
      id: 'A3-error-message-cjk',
      expected: '失败/限流提示为中文可理解文案（含中文）',
      actual: `msg=${first.msg || '(empty)'} / ${retry.msg || '(empty)'}`,
      ok: hasCjk(first.msg) || hasCjk(retry.msg),
    });
  } else {
    // 首次成功时，60 秒内再次发送必须命中冷却 429，且提示为中文
    const again = await sendCode(base, email, '203.0.113.11');
    result.observed.push({ step: 'second-within-60s', http: again.http, msg: again.msg });
    result.assertions.push({
      id: 'A2-cooldown-triggered',
      expected: '成功发送后 60 秒内再次请求返回 429 冷却',
      actual: `HTTP ${again.http} msg=${again.msg || '(empty)'}`,
      ok: is429(again),
    });
    result.assertions.push({
      id: 'A3-cooldown-message-cjk',
      expected: '冷却 429 提示为中文可理解文案（含中文）',
      actual: `msg=${again.msg || '(empty)'}`,
      ok: hasCjk(again.msg),
    });
  }

  result.status = result.assertions.every((a) => a.ok) ? PASSED : FAILED;
  return result;
}

async function caseB(base) {
  const result = { case: 'TC-AUTH-007B', title: '429 冷却/限流响应必须为中文可理解提示', status: PENDING, assertions: [], observed: [] };
  await waitLimiterReady(base);
  const email = emailFor('b');
  const first = await sendCode(base, email, '203.0.113.12');
  const second = await sendCode(base, email, '203.0.113.12');
  result.observed.push({ step: 'first', http: first.http, msg: first.msg });
  result.observed.push({ step: 'second', http: second.http, msg: second.msg });

  const r429 = second.http === 429 ? second : first.http === 429 ? first : null;
  result.assertions.push({
    id: 'B1-429-observed',
    expected: '同一邮箱连续请求可观察到 429（冷却或失败后重试）',
    actual: `first HTTP ${first.http} (${first.msg || '-'}), second HTTP ${second.http} (${second.msg || '-'})`,
    ok: Boolean(r429),
  });
  if (r429) {
    result.assertions.push({
      id: 'B2-429-message-cjk',
      expected: '429 返回的 msg 包含中文提示（前端直接展示该文案）',
      actual: `msg=${r429.msg || '(empty)'}`,
      ok: hasCjk(r429.msg),
    });
  }
  result.status = result.assertions.every((a) => a.ok) ? PASSED : FAILED;
  return result;
}

async function caseC(base) {
  const result = { case: 'TC-AUTH-007C', title: '反代后限流不得共享同一 IP 桶（不同 X-Forwarded-For 应互不影响）', status: PENDING, assertions: [], observed: [] };
  const ready = await waitLimiterReady(base);
  result.observed.push({ step: 'wait-limiter-ready', ready: ready.ready, attempts: ready.attempts });
  if (!ready.ready) {
    result.reason = '限流窗口 1 分钟内未恢复，无法判定';
    return result;
  }
  const codes = [];
  for (let i = 1; i <= 21; i++) {
    const r = await sendCode(base, emailFor(`c${i}`), `203.0.113.${20 + i}`);
    codes.push(r.http);
    result.observed.push({ step: `request-${i}`, xff: `203.0.113.${20 + i}`, http: r.http, msg: r.msg, globalLimit: isGlobalLimit(r) });
  }
  const global429 = codes.filter((c) => c === 429).length;
  result.assertions.push({
    id: 'C1-no-shared-429',
    expected: '21 个不同来源 IP 头（X-Forwarded-For）且不同邮箱的请求，不应因共享桶出现 too many requests 429（20 次/分钟限制应作用于真实客户端/邮箱维度）',
    actual: `状态序列=${codes.join(',')}; too many requests 次数=${global429}`,
    ok: global429 === 0,
  });
  const first429 = result.observed.find((o) => o.http === 429);
  if (first429) {
    result.assertions.push({
      id: 'C2-limiter-message-cjk',
      expected: '限流 429 提示为中文可理解文案',
      actual: `msg=${first429.msg || '(empty)'}`,
      ok: hasCjk(first429.msg),
    });
  }
  result.status = result.assertions.every((a) => a.ok) ? PASSED : FAILED;
  return result;
}

const cases = { 'TC-AUTH-007A': caseA, 'TC-AUTH-007B': caseB, 'TC-AUTH-007C': caseC };
const args = process.argv.slice(2);
let selected;
let outDir = 'artifacts/test-reports/email-code-rate-limit-latest';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--case') selected = args[++i];
  else if (args[i].startsWith('--case=')) selected = args[i].slice(7);
  else if (args[i] === '--out-dir') outDir = args[++i];
  else if (args[i].startsWith('--out-dir=')) outDir = args[i].slice(10);
  else {
    console.error('用法：node docs/test/verify-email-code-rate-limit.mjs [--case TC-AUTH-007A|TC-AUTH-007B|TC-AUTH-007C] [--out-dir <dir>]');
    process.exit(2);
  }
}
if (selected !== undefined && !Object.hasOwn(cases, selected)) {
  console.error('未知用例：' + selected);
  process.exit(2);
}

try {
  const cfgPath = new URL('./config.yaml', import.meta.url);
  const configured = readFileSync(cfgPath, 'utf8').match(/^\s*health_check_url:\s*["']?([^\s"'#]+)/m)?.[1];
  const base = new URL(process.env.BASE_URL || configured || 'http://localhost:18080');
  if (base.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(base.hostname) || base.port !== '18080' || base.username || base.password) {
    throw new Error('仅允许本地 http://localhost:18080 入口');
  }
  const results = [];
  const startedAt = ts();
  for (const id of selected ? [selected] : Object.keys(cases)) {
    const result = await cases[id](base);
    results.push(result);
    console.log(JSON.stringify(result));
    if (result.status === FAILED) process.exitCode = 1;
    else if (result.status === PENDING && !process.exitCode) process.exitCode = 3;
  }
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, 'email-code-rate-limit-results.json');
  writeFileSync(file, JSON.stringify({ startedAt, finishedAt: ts(), base: 'http://localhost:18080', results }, null, 2), 'utf8');
  console.log(JSON.stringify({ evidenceFile: file, results: results.map((r) => ({ case: r.case, status: r.status })) }));
} catch (err) {
  console.error('未完成验证：' + (err?.message ?? 'unknown') + '（敏感明细已省略）');
  process.exitCode = 2;
}
