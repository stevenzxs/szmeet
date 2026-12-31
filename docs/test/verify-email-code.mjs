#!/usr/bin/env node
/** 普通用户注册验证码；默认不向任何地址发信。验收条件见 TC-AUTH-005/006。 */
import { randomUUID } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const container = 'plugnmeet-dev-plugnmeet-api-1';
const pending = '未验证';
const passed = '通过';
const failed = '失败';
const sendFailed = '请求未成功（无 SMTP 接受证据）';

function localDocker(args, includeErrors = false) {
  if (includeErrors) {
    // Docker routes container stdout and stderr through separate streams.
    const { stdout, stderr, status } = spawnSync('docker', args, { encoding: 'utf8' });
    if (status !== 0) throw new Error('docker logs failed');
    return `${stdout}\n${stderr}`;
  }
  return execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function productEmailConfig() {
  const config = localDocker(['exec', container, 'cat', '/config.yaml']);
  const auth = config.match(/^product_auth:[^\r\n]*\r?\n((?:[ \t]+[^\r\n]*\r?\n|\r?\n)*)/m)?.[1] ?? '';
  const email = auth.match(/^  email:[^\r\n]*\r?\n((?: {4,}[^\r\n]*\r?\n|\r?\n)*)/m)?.[1] ?? '';
  return {
    provider: email.match(/^    provider:\s*["']?(smtp|log)["']?\s*(?:#.*)?$/m)?.[1],
    returnDevCode: email.match(/^    return_dev_code:\s*(true|false)\s*(?:#.*)?$/m)?.[1],
  };
}

async function sendEmailCode(base, email) {
  const response = await fetch(new URL('/api/v1/auth/email-code', base), {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
    signal: AbortSignal.timeout(20000),
  });
  const body = await response.json();
  return {
    http: response.status,
    ok: response.status === 200 && body.status === true,
    hasDevCode: Object.hasOwn(body, 'dev_code'),
    validDevCode: typeof body.dev_code === 'string' && /^\d{6}$/.test(body.dev_code),
  };
}

async function smtpCase(base, config) {
  const result = { case: 'TC-AUTH-005', smtpAcceptance: pending, inboxDelivery: pending, status: pending };
  if (config.provider !== 'smtp' || config.returnDevCode !== 'false') {
    result.reason = '启动配置须显式为 provider=smtp、return_dev_code=false';
  }
  const email = process.env.TEST_EMAIL?.trim();
  if (process.env.TEST_EMAIL_AUTHORIZED !== '1' || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /@(?:[^@]+\.)?(?:example\.(?:com|net|org)|invalid|localhost)$|\.invalid$/i.test(email)) {
    result.reason = [result.reason, '未明确提供并授权真实测试收件箱'].filter(Boolean).join('；');
  }
  if (result.reason) return result;
  const requestedAt = new Date().toISOString();
  const reply = await sendEmailCode(base, email);
  const metadata = { requestedAt, http: reply.http, hasDevCode: reply.hasDevCode };
  if (!reply.ok) return { ...result, ...metadata, status: failed, reason: sendFailed };
  if (reply.hasDevCode) return { ...result, ...metadata, status: failed, reason: 'SMTP 响应意外含 dev_code，不能证明 SMTP 接受或送达' };
  return { ...result, ...metadata, smtpAcceptance: passed, reason: '已核实注册接口的 SMTP 发送返回成功；需独立检查已授权收件箱，脚本不判送达' };
}

async function logCase(base, config) {
  const result = { case: 'TC-AUTH-006', status: pending };
  if (config.provider !== 'log' || !['true', 'false'].includes(config.returnDevCode)) {
    return { ...result, reason: '仅在确认本机启动配置为 log 且 return_dev_code 明确时执行' };
  }
  const email = `qa-email-code-${randomUUID()}@example.invalid`;
  const requestedAt = new Date().toISOString();
  const reply = await sendEmailCode(base, email);
  const logStart = new Date(Date.parse(requestedAt) - 30000).toISOString();
  const logs = localDocker(['logs', '--since', logStart, container], true);
  const matchedCurrentRequest = logs.split(/\r?\n/).some((line) => {
    const start = line.indexOf(`development verification code for ${email}: `);
    return start >= 0 && /^\d{6}(?!\d)/.test(line.slice(start + `development verification code for ${email}: `.length));
  });
  const expectedResponse = config.returnDevCode === 'true' ? reply.validDevCode : !reply.hasDevCode;
  return { ...result, requestedAt, http: reply.http, hasDevCode: reply.hasDevCode, matchedCurrentRequest, status: reply.ok && matchedCurrentRequest && expectedResponse ? passed : failed };
}

const cases = { 'TC-AUTH-005': smtpCase, 'TC-AUTH-006': logCase };
const args = process.argv.slice(2);
const selected = args.length === 2 && args[0] === '--case' ? args[1] : args.length === 1 && args[0].startsWith('--case=') ? args[0].slice(7) : undefined;
if (args.length && !Object.hasOwn(cases, selected)) {
  console.error('用法：node docs/test/verify-email-code.mjs [--case TC-AUTH-005|TC-AUTH-006]');
  process.exit(2);
}

try {
  const root = new URL('./config.yaml', import.meta.url);
  const configured = readFileSync(root, 'utf8').match(/^\s*health_check_url:\s*["']?([^\s"'#]+)/m)?.[1];
  const base = new URL(process.env.BASE_URL || configured || 'http://localhost:18080');
  if (base.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(base.hostname) || base.port !== '18080' || base.username || base.password) {
    throw new Error('local target required');
  }
  const binding = localDocker(['port', container, '8080/tcp']);
  if (!binding.split(/\r?\n/).some((line) => line.endsWith(':18080'))) throw new Error('expected local Docker binding');
  const config = productEmailConfig();
  console.log(JSON.stringify({ provider: config.provider ?? null, returnDevCode: config.returnDevCode ?? null }));
  for (const id of selected ? [selected] : Object.keys(cases)) {
    const result = await cases[id](base, config);
    console.log(JSON.stringify(result));
    if (result.status === failed) process.exitCode = 1;
    else if (result.status === pending && !process.exitCode) process.exitCode = 3;
  }
} catch {
  console.error('无法读取现有本地容器配置、请求结果或当次日志；未完成验证（敏感明细已省略）');
  process.exitCode = 2;
}
