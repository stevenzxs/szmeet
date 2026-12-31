#!/usr/bin/env node
/**
 * 注册页「发送验证码」真实 Chromium 黑盒回归（用户反馈自动收录，TC-AUTH-007D）。
 * 只访问本地 deploy/dev 入口（默认 https://<deploy/dev/.env 的 DEV_PUBLIC_DOMAIN>，可 PHPN_WEB_URL 覆盖为
 * localhost / 127.0.0.1 / 本地私网域名），拒绝公网与生产地址；只填保留域名 example.invalid，不注册、不写库。
 *
 * 用法：
 *   node docs/test/verify-email-code-register-ui.mjs [--case TC-AUTH-007D] [--out-dir <dir>]
 * 退出码：0 通过；1 失败；2 参数/环境错误。
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');
const devEnvPath = path.join(repoRoot, 'deploy/dev/.env');

const envFile = {};
try {
  for (const line of readFileSync(devEnvPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_]+)=(.*)$/);
    if (m) envFile[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
  }
} catch {
  // 本地部署缺失时由下面的地址校验/启动错误兜底
}

const defaultDomain = envFile.DEV_PUBLIC_DOMAIN || 'lan-meet.whclaw.top';
const webBaseUrl = (process.env.PNM_WEB_URL || `https://${defaultDomain}`).replace(/\/$/, '');
const hostname = new URL(webBaseUrl).hostname;
const isPrivateOrLocalHost =
  ['localhost', '127.0.0.1', '::1'].includes(hostname) ||
  hostname === defaultDomain ||
  /\.(local|lan|internal)$/.test(hostname) ||
  /^192\.168\./.test(hostname) ||
  /^10\./.test(hostname) ||
  /^172\.(1[6-9]|2\d|3[01])\./.test(hostname);
if (!isPrivateOrLocalHost) {
  console.error(`拒绝在非本地地址执行 UI 黑盒回归: ${webBaseUrl}`);
  process.exit(2);
}

const CASE_ID = 'TC-AUTH-007D';
const argv = process.argv.slice(2);
let onlyCase = null;
let outDir = path.resolve(repoRoot, 'artifacts/test-reports/email-code-ui-latest');
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--case') onlyCase = argv[++i];
  else if (argv[i].startsWith('--case=')) onlyCase = argv[i].slice(7);
  else if (argv[i] === '--out-dir') outDir = path.resolve(argv[++i]);
  else if (argv[i].startsWith('--out-dir=')) outDir = path.resolve(argv[i].slice(10));
  else {
    console.error(`用法：node docs/test/verify-email-code-register-ui.mjs [--case ${CASE_ID}] [--out-dir <dir>]`);
    process.exit(2);
  }
}
if (onlyCase && onlyCase !== CASE_ID) {
  console.error(`未知用例 ${onlyCase}（可选：${CASE_ID}）`);
  process.exit(2);
}
fs.mkdirSync(outDir, { recursive: true });
process.env.PLAYWRIGHT_BROWSERS_PATH ||= '0';
for (const k of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy']) delete process.env[k];

function hasCjk(text) {
  return /[\u4e00-\u9fff]/.test(text || '');
}

const result = {
  case: CASE_ID,
  title: '注册页首次点击「发送验证码」不应失败/429，且失败提示必须为中文可理解文案',
  generatedAt: new Date().toISOString(),
  webBaseUrl,
  assertions: [],
  observed: {},
  screenshot: null,
  status: '未验证',
};

async function main() {
  const e2eRequire = createRequire(path.join(repoRoot, 'tools/e2e/package.json'));
  const { chromium } = e2eRequire('playwright');
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: false });
    const page = await context.newPage();
    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 300));
    });

    const email = `qa-ui-${randomUUID().replace(/-/g, '').slice(0, 10)}@example.invalid`;
    await page.goto(`${webBaseUrl}/portal.html#/register`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('#reg-email', { state: 'visible', timeout: 20000 });
    await page.fill('#reg-email', email);

    const responsePromise = page.waitForResponse(
      (res) => res.url().endsWith('/api/v1/auth/email-code') && res.request().method() === 'POST',
      { timeout: 30000 },
    );
    await page.getByRole('button', { name: '发送验证码' }).click();
    const response = await responsePromise;
    const httpStatus = response.status();
    let body = {};
    try {
      body = await response.json();
    } catch {
      body = {};
    }
    const msg = typeof body.msg === 'string' ? body.msg : '';

    // 等待错误提示或倒计时渲染
    await page.waitForTimeout(500);
    const pageText = await page.locator('form').innerText();
    const errorBannerText = await page
      .locator('[role="alert"]')
      .allInnerTexts()
      .catch(() => []);
    const errorText = errorBannerText.join(' ').trim();
    const buttonText = await page.getByRole('button', { name: /发送验证码|发送中|后重发/ }).innerText().catch(() => '');

    const shotPath = path.join(outDir, 'register-send-code-failed.png');
    await page.screenshot({ path: shotPath, fullPage: true });
    result.screenshot = shotPath;

    result.observed = {
      httpStatus,
      msg,
      errorText: errorText.slice(0, 300),
      buttonText: buttonText.trim(),
      hasCountdown: /后重发/.test(buttonText),
      consoleErrors,
      formHasEnglishInternalError: /please wait before requesting another code|too many requests, please try again later|failed to send verification code/i.test(
        pageText,
      ),
    };

    result.assertions.push({
      id: 'D1-first-send-not-failed',
      expected: '首次点击「发送验证码」返回 HTTP 200 且 status=true（本地 SMTP 配置有效前提）',
      actual: `HTTP ${httpStatus} msg=${msg || '(empty)'}`,
      ok: httpStatus === 200 && body.status === true,
    });
    result.assertions.push({
      id: 'D2-no-429-on-first-click',
      expected: '首次点击不得返回 429',
      actual: `HTTP ${httpStatus}`,
      ok: httpStatus !== 429,
    });
    result.assertions.push({
      id: 'D3-user-visible-message-cjk',
      expected: '失败/限流时页面展示中文可理解提示，不得露出英文内部错误文案',
      actual: `banner=${errorText || '(empty)'} englishInternal=${result.observed.formHasEnglishInternalError}`,
      ok: !result.observed.formHasEnglishInternalError && (httpStatus === 200 || hasCjk(errorText)),
    });

    // D4/D5：用浏览器端路由拦截模拟 429 冷却响应（不发真实请求、不改后端），校验前端中文提示与倒计时禁用。
    await page.route('**/api/v1/auth/email-code', (route) =>
      route.fulfill({
        status: 429,
        contentType: 'application/json',
        headers: { 'Retry-After': '60' },
        body: JSON.stringify({ status: false, msg: 'please wait before requesting another code' }),
      }),
    );
    await page.getByRole('button', { name: /发送验证码|后重发/ }).click();
    await page.waitForTimeout(800);
    const after429Text = await page.locator('form').innerText();
    const after429Banner = (await page.locator('[role="alert"]').allInnerTexts().catch(() => [])).join(' ').trim();
    const after429Button = await page
      .getByRole('button', { name: /发送验证码|发送中|后重发/ })
      .innerText()
      .catch(() => '');
    const after429Disabled = await page
      .getByRole('button', { name: /发送验证码|发送中|后重发/ })
      .isDisabled()
      .catch(() => false);
    const shot429Path = path.join(outDir, 'register-send-code-429.png');
    await page.screenshot({ path: shot429Path, fullPage: true });
    await page.unroute('**/api/v1/auth/email-code');
    result.observed.mock429 = {
      banner: after429Banner.slice(0, 300),
      buttonText: after429Button.trim(),
      disabled: after429Disabled,
      hasEnglishInternal: /please wait before requesting another code|too many requests, please try again later/i.test(after429Text),
      screenshot: shot429Path,
    };
    result.assertions.push({
      id: 'D4-429-message-cjk',
      expected: '收到 429 时页面展示中文可理解提示，不露出英文内部 msg',
      actual: `banner=${after429Banner || '(empty)'} englishInternal=${result.observed.mock429.hasEnglishInternal}`,
      ok: hasCjk(after429Banner) && !result.observed.mock429.hasEnglishInternal,
    });
    result.assertions.push({
      id: 'D5-429-cooldown-disabled',
      expected: '429 后按钮进入倒计时（“XXs 后重发”）并被禁用，防止连续点击',
      actual: `button=${after429Button.trim()} disabled=${after429Disabled}`,
      ok: /后重发/.test(after429Button) && after429Disabled,
    });

    result.status = result.assertions.every((a) => a.ok) ? '通过' : '失败';
    console.log(JSON.stringify(result));
    if (result.status !== '通过') process.exitCode = 1;
  } finally {
    await browser.close().catch(() => {});
  }
}

try {
  await main();
} catch (err) {
  console.error('未完成浏览器验证：' + (err?.message ?? 'unknown'));
  process.exitCode = 2;
}
fs.writeFileSync(
  path.join(outDir, 'email-code-register-ui-results.json'),
  JSON.stringify({ ...result, generatedAt: new Date().toISOString() }, null, 2),
  'utf8',
);
console.log(JSON.stringify({ evidenceFile: path.join(outDir, 'email-code-register-ui-results.json'), status: result.status }));
