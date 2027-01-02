#!/usr/bin/env node
/**
 * 2027-01-02 用户反馈（续）：Android 手机端登录后 #/home 页面看不到「登出」按钮、无法登出（TC-FB-005）。
 *
 * 复现路径：390×844 移动端视口（isMobile/hasTouch）用临时 admin 登录 → #/home；
 * 在页面中查找「登出/退出登录」入口（PortalRail 的登出按钮在 HomePage.tsx 为 max-md:hidden，
 * 移动端视口下被隐藏；移动端顶栏也未见登出入口），并验证点开后「退出登录」确认弹窗 → 回到 #/login。
 *
 * 用法（仓库根目录执行）：
 *   node docs/test/verify-user-feedback-20270102-mobile-logout.mjs --case TC-FB-005
 *   node docs/test/verify-user-feedback-20270102-mobile-logout.mjs --case TC-FB-005 --out-dir <目录>
 */
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');
const devEnvPath = path.join(repoRoot, 'deploy/dev/.env');

const envFile = {};
for (const line of (await readFile(devEnvPath, 'utf8')).split(/\r?\n/)) {
  const m = line.match(/^([A-Za-z0-9_]+)=(.*)$/);
  if (m) envFile[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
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
  console.error(`拒绝在非本地地址执行黑盒回归: ${webBaseUrl}`);
  process.exit(2);
}
process.env.PNM_BASE_URL = webBaseUrl;
process.env.PLAYWRIGHT_BROWSERS_PATH ||= '0';
for (const k of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy']) delete process.env[k];

const CASE_ID = 'TC-FB-005';
const CASE_NAME = 'Android 手机端登录后 #/home 页面看不到登出按钮、无法登出（移动端首页应有可点击的登出入口）';
const argv = process.argv.slice(2);
const caseIdx = argv.indexOf('--case');
const onlyCase = caseIdx >= 0 ? argv[caseIdx + 1] : null;
if (onlyCase && onlyCase !== CASE_ID) {
  console.error(`未知用例 ${onlyCase}（本脚本仅支持 ${CASE_ID}；其余 TC-FB-001~004 在 verify-user-feedback-20270102.mjs）`);
  process.exit(2);
}
const outIdx = argv.indexOf('--out-dir');
const outDir = path.resolve(repoRoot, outIdx >= 0 ? argv[outIdx + 1] : 'artifacts/test-reports/fb-latest');
fs.mkdirSync(outDir, { recursive: true });

function redact(s) {
  let out = String(s)
    .replace(/access_token=[^\s"'&)]+/g, 'access_token=<redacted>')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>')
    .replace(/FbTest![A-Za-z0-9]+/g, '<redacted-pwd>')
    .replace(/Authorization[^\s,]{0,80}/g, 'Authorization=<redacted>')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<redacted-email>');
  const pw = envFile.MARIADB_ROOT_PASSWORD || '';
  if (pw) out = out.split(pw).join('<redacted>');
  return out;
}

const results = [];
function writeResults(extra = {}) {
  const list = onlyCase ? results.filter((r) => r.id === onlyCase) : results;
  const payload = redact(JSON.stringify({
    generatedAt: new Date().toISOString(),
    webBaseUrl,
    total: list.length,
    passed: list.filter((r) => r.pass).length,
    failed: list.filter((r) => !r.pass).length,
    results: list,
    ...extra,
  }));
  fs.writeFileSync(path.join(outDir, 'fb-mobile-logout-results.json'), JSON.stringify(JSON.parse(payload), null, 2));
}
function record(id, pass, detail, evidence = {}) {
  const r = { id, name: CASE_NAME, pass: Boolean(pass), detail: JSON.parse(redact(JSON.stringify(detail === undefined ? null : detail))), evidence: JSON.parse(redact(JSON.stringify(evidence))) };
  results.push(r);
  const brief = r.pass ? '通过' : (Array.isArray(r.detail && r.detail.failReasons) && r.detail.failReasons.length ? r.detail.failReasons.join('；') : '未通过');
  console.log(`[${r.pass ? 'PASS' : 'FAIL'}] ${r.id} ${r.name} — ${brief}`);
  writeResults();
  return r;
}

const trackedUsernames = new Set();
function dbSql(sql) {
  return execFileSync(
    'docker',
    [
      'compose', '-f', 'deploy/dev/compose.yaml', '--env-file', 'deploy/dev/.env', 'exec', '-T', 'db',
      'mariadb', '-uroot', `-p${envFile.MARIADB_ROOT_PASSWORD}`, envFile.MARIADB_DATABASE || 'plugnmeet', '-N', '-B', '-e', sql,
    ],
    { cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
  );
}
const escSql = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
function insertLocalAdmin(username, password) {
  const hash = execFileSync('python', ['-c', 'import bcrypt,sys; sys.stdout.write(bcrypt.hashpw(sys.argv[1].encode(), bcrypt.gensalt(rounds=12)).decode())', password], { encoding: 'utf8' }).trim();
  if (!/^\$2[aby]\$\d\d\$/.test(hash)) throw new Error('生成本地临时账号口令哈希失败');
  dbSql(`INSERT INTO pnm_product_users (username,email,password_hash,role,status,email_verified_at,created_at,updated_at) VALUES ('${escSql(username)}','${escSql(username)}@example.invalid','${escSql(hash)}','admin','active',NOW(),NOW(),NOW())`);
  trackedUsernames.add(username);
}
const safeError = (e) => redact(String(e && e.stack ? e.stack : e)).slice(0, 400);

const MOBILE_VIEWPORT = { width: 390, height: 844 };

/** 在移动端视口下扫描可见的登出入口（文本/aria-label/title 含 登出|退出登录）与 PortalRail 可见性 */
async function scanLogoutCandidates(page) {
  return page.evaluate(() => {
    const visible = (el) => {
      if (!el) return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    };
    const cands = [];
    for (const el of document.querySelectorAll('button, a, [role="button"]')) {
      const label = `${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''} ${(el.textContent || '').trim()}`;
      if (!/登出|退出登录|退出/.test(label)) continue;
      const r = el.getBoundingClientRect();
      cands.push({ label: label.replace(/\s+/g, ' ').trim().slice(0, 40), tag: el.tagName, visible: visible(el), inViewport: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } });
    }
    const rails = Array.from(document.querySelectorAll('nav[aria-label="主导航"]')).map((n) => ({ visible: visible(n), display: getComputedStyle(n).display, rect: (() => { const r = n.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })() }));
    return { candidates: cands, navRails: rails, innerWidth, innerHeight };
  });
}

async function run() {
  const e2eRequire = createRequire(path.join(repoRoot, 'tools/e2e/package.json'));
  const { chromium } = e2eRequire('playwright');
  const browser = await chromium.launch({ headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const suffix = randomUUID().replace(/-/g, '').slice(0, 8);
  const adminName = `fb_admin_${suffix}`;
  const adminPassword = `FbTest!${suffix}aA1`;
  let mobileCtx = null;
  const detail = { viewport: MOBILE_VIEWPORT };
  const fails = [];
  const check = (cond, msg) => { if (!cond) fails.push(msg); };
  try {
    insertLocalAdmin(adminName, adminPassword);
    mobileCtx = await browser.newContext({ viewport: MOBILE_VIEWPORT, locale: 'zh-CN', isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const page = await mobileCtx.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(`${webBaseUrl}/portal.html#/login`, { waitUntil: 'domcontentloaded' });
    await page.locator('#login-username').waitFor({ state: 'visible', timeout: 20000 });
    await page.locator('#login-username').fill(adminName);
    await page.locator('#login-password').fill(adminPassword);
    await page.getByRole('button', { name: /^登录$/ }).first().click();
    await page.waitForURL(/#\/(home|manager)/, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(1800);
    detail.afterLoginHash = await page.evaluate(() => location.hash);
    if (/#\/manager/.test(detail.afterLoginHash)) {
      // admin 默认落地可能是管理后台；用户反馈的是 #/home，先显式切到首页
      await page.goto(`${webBaseUrl}/portal.html#/home`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1800);
      detail.afterLoginHash = await page.evaluate(() => location.hash);
    }
    detail.homeHash = await page.evaluate(() => location.hash);
    const bodyText = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
    detail.bodyHead = bodyText.slice(0, 220);
    detail.hasLogoutText = /登出|退出登录/.test(bodyText);
    const scan = await scanLogoutCandidates(page);
    detail.logoutCandidates = scan.candidates;
    detail.navRails = scan.navRails;
    detail.visibleLogoutCount = scan.candidates.filter((c) => c.visible && c.inViewport).length;
    await page.screenshot({ path: path.join(outDir, 'TC-FB-005-home-mobile-before.png') }).catch(() => {});

    // 期望：移动端 #/home 应有可见且可点击的登出入口
    check(detail.homeHash === '#/home', `登录后应处于 #/home（实际 ${detail.homeHash}）`);
    check(detail.visibleLogoutCount > 0, `Android 移动端（390×844）#/home 应显示可见的「登出/退出登录」入口（可见候选=${detail.visibleLogoutCount}，全部候选=${JSON.stringify(scan.candidates.map((c) => ({ label: c.label, visible: c.visible, inViewport: c.inViewport })))}，PortalRail=${JSON.stringify(scan.navRails)}）`);

    // 若有可见入口，继续走真实登出流程（确认弹窗 → 回到 #/login）
    if (detail.visibleLogoutCount > 0) {
      const btn = page.locator('button:has-text("登出"), button[aria-label*="退出登录"], button[title*="登出"], button:has-text("退出登录")').filter({ visible: true }).first();
      await btn.click().catch(() => {});
      await page.waitForTimeout(800);
      const dlg = page.locator('[data-slot="dialog-content"], [role="dialog"]').filter({ visible: true }).first();
      const dlgText = (await dlg.count()) ? ((await dlg.innerText().catch(() => '')) || '').replace(/\s+/g, ' ') : '';
      detail.logoutDialog = { opened: dlgText.length > 0, textHead: dlgText.slice(0, 100), hasConfirm: /确认退出|退出登录/.test(dlgText) };
      await page.screenshot({ path: path.join(outDir, 'TC-FB-005-logout-confirm-mobile.png') }).catch(() => {});
      check(detail.logoutDialog.opened && detail.logoutDialog.hasConfirm, `移动端点击登出应弹出「退出登录」确认弹窗（opened=${detail.logoutDialog.opened}，text=${detail.logoutDialog.textHead}）`);
      if (detail.logoutDialog.opened) {
        const confirm = dlg.locator('button:has-text("确认退出"), button:has-text("确定退出"), button:has-text("确认")').filter({ visible: true }).last();
        await confirm.click().catch(() => {});
        await page.waitForTimeout(1500);
        detail.hashAfterLogout = await page.evaluate(() => location.hash);
        const tokenLeft = await page.evaluate(() => Boolean(localStorage.getItem('pnm_session') || sessionStorage.getItem('pnm_session')));
        detail.sessionCleared = !tokenLeft;
        detail.loginFormVisibleAfterLogout = await page.locator('#login-username').isVisible().catch(() => false);
        await page.screenshot({ path: path.join(outDir, 'TC-FB-005-after-logout-mobile.png') }).catch(() => {});
        check(/#\/login/.test(detail.hashAfterLogout) && detail.loginFormVisibleAfterLogout, `确认退出后应回到登录页（hash=${detail.hashAfterLogout}，登录表单可见=${detail.loginFormVisibleAfterLogout}）`);
        check(detail.sessionCleared === true, '确认退出后会话 token 应被清除');
      }
    }
  } finally {
    if (fails.length) detail.failReasons = fails;
    record(CASE_ID, fails.length === 0, detail, {});
    try {
      if (trackedUsernames.size) dbSql(`DELETE FROM pnm_product_users WHERE username IN (${[...trackedUsernames].map((u) => `'${escSql(u)}'`).join(',')})`);
    } catch (e) { console.error(redact(`测试账号清理失败：${String(e.message || e).slice(0, 120)}`)); }
    writeResults({ cleanup: { accounts: trackedUsernames.size } });
    if (mobileCtx) await mobileCtx.close().catch(() => {});
    await browser.close().catch(() => {});
  }
  console.log(`证据目录: ${outDir}`);
  process.exit(fails.length === 0 ? 0 : 1);
}

run().catch((err) => {
  console.error(redact(`移动端登出回归脚本异常终止：${err && err.stack ? err.stack : err}`));
  writeResults({ fatalError: String(err && err.message ? err.message : err) });
  process.exit(2);
});
