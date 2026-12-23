import { execFileSync } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from './render-dev-config.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.PLAYWRIGHT_BROWSERS_PATH = '0';

const baseUrl = process.env.PNM_BASE_URL || 'http://localhost:18080';
const suffix = Date.now().toString(36);
const adminUser = `e2eadmin_${suffix}`.slice(0, 30);
const normalUser = `e2enormal_${suffix}`.slice(0, 30);
const memberUser = `e2emember_${suffix}`.slice(0, 30);
const password = 'Password123!';

function promoteToAdmin(username) {
  const env = parseEnv(await_read_env());
  const sql = `UPDATE pnm_product_users SET role='admin' WHERE username='${username.replace(/[^a-z0-9_]/g, '')}'`;
  execFileSync(
    'docker',
    ['compose', '-f', 'deploy/dev/compose.yaml', '--env-file', 'deploy/dev/.env', 'exec', '-T', 'db',
      'mariadb', '-uroot', `-p${env.MARIADB_ROOT_PASSWORD}`, 'plugnmeet', '-e', sql],
    { cwd: rootDir, stdio: 'pipe' },
  );
}

function await_read_env() {
  // Read synchronously via exec-free cached value set below.
  return cachedEnvText;
}
let cachedEnvText = '';

export async function registerViaUi(page, username, email, userPassword = password) {
  await page.goto(`${baseUrl}/portal.html#/register`, { waitUntil: 'domcontentloaded' });
  // #reg-username only mounts after the bootstrap-status probe leaves 'checking'.
  await page.locator('#reg-username').waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('#reg-username').fill(username);
  await page.locator('#reg-password').fill(userPassword);
  await page.locator('#reg-confirm').fill(userPassword);
  await page.locator('#reg-email').fill(email);
  if ((await page.locator('#reg-code').count()) === 0) {
    await page.getByRole('button', { name: '创建管理员账户', exact: true }).click();
    await page.waitForURL(/#\/home/, { timeout: 15000 });
    return 'first-admin';
  }
  await page.getByRole('button', { name: '发送验证码' }).click();
  await page.locator('#reg-code').fill('000000');
  // Read the dev code returned by the log mailer from the page hint.
  const hint = page.locator('text=开发模式验证码：');
  await hint.waitFor({ state: 'visible', timeout: 15000 });
  const text = await hint.innerText();
  const code = text.replace('开发模式验证码：', '').trim();
  await page.locator('#reg-code').fill(code);
  await page.getByRole('button', { name: '注册', exact: true }).click();
  await page.waitForURL(/#\/home/, { timeout: 15000 });
  return 'user';
}

async function assertNormalUserCannotAccessAdmin(page) {
  await page.getByRole('heading', { name: '我的会议' }).waitFor({ timeout: 15000 });
  if ((await page.getByRole('link', { name: '管理后台' }).count()) !== 0) {
    throw new Error('normal user should not see admin link');
  }
  await page.evaluate(() => {
    window.location.hash = '#/manager';
  });
  await page.waitForURL(/#\/home/, { timeout: 10000 });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const require = createRequire(path.join(rootDir, 'tools/e2e/package.json'));
  const { chromium } = require('playwright');
  cachedEnvText = await readFile(path.join(rootDir, 'deploy/dev/.env'), 'utf8');
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  try {
    const ctx = await browser.newContext({ permissions: ['microphone', 'camera'], viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('[portal pageerror]', e.message));
    page.on('console', (m) => { if (m.type() === 'error') console.error('[portal console]', m.text(), m.location()?.url); });
    page.on('response', (r) => { if (r.status() >= 400) console.error('[portal http]', r.status(), r.url()); });

    // 1. Register via UI (adapts to first-admin setup on empty DB), verify normal
    // users have no admin entry and are redirected away from /manager.
    const initialMode = await registerViaUi(page, adminUser, `${adminUser}@example.com`);
    if (initialMode === 'first-admin') {
      // Empty DB: adminUser is now the initialized administrator. Register a
      // separate normal user to verify non-admin restrictions.
      await page.getByRole('heading', { name: '我的会议' }).waitFor({ timeout: 15000 });
      await page.getByRole('button', { name: '退出登录' }).click();
      await page.getByRole('button', { name: '确认退出', exact: true }).click();
      await page.waitForURL(/#\/login/);
      const normalMode = await registerViaUi(page, normalUser, `${normalUser}@example.com`);
      if (normalMode !== 'user') {
        throw new Error(`expected normal registration after admin init, got ${normalMode}`);
      }
      await assertNormalUserCannotAccessAdmin(page);
      await page.getByRole('button', { name: '退出登录' }).click();
      await page.getByRole('button', { name: '确认退出', exact: true }).click();
      await page.waitForURL(/#\/login/);
      await page.locator('#login-username').fill(adminUser);
      await page.locator('#login-password').fill(password);
      await page.getByRole('button', { name: '登录', exact: true }).click();
      await page.waitForURL(/#\/home/);
    } else {
      await assertNormalUserCannotAccessAdmin(page);
    }

    await page.getByRole('button', { name: '快速会议' }).click();
    await page.waitForURL(/\?access_token=/, { timeout: 20000 });
    await page.getByRole('button', { name: /Enable Microphone and Camera|启用麦克风和摄像头/i }).click({ timeout: 30000 });
    await page.getByRole('button', { name: /^Join$|^加入$/ }).click({ timeout: 30000 });
    await page.locator('button.participants:visible').first().waitFor({ state: 'visible', timeout: 30000 });

    // 2. Promote to admin in local dev DB, verify admin users page + light/dark screenshots.
    promoteToAdmin(adminUser);
    await page.goto(`${baseUrl}/portal.html#/home`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => { window.location.hash = '#/manager'; });
    await page.waitForURL(/#\/manager/);
    await page.getByRole('heading', { name: '用户管理' }).waitFor({ timeout: 15000 });
    await page.locator('td', { hasText: adminUser }).first().waitFor({ timeout: 15000 });

    const evidenceDir = path.join(rootDir, 'docs/operations/evidence');
    await mkdir(evidenceDir, { recursive: true });
    await page.screenshot({ path: path.join(evidenceDir, 'p2-admin-users-light.png') });
    await page.getByRole('button', { name: /切换为深色主题/ }).click();
    await page.screenshot({ path: path.join(evidenceDir, 'p2-admin-users-dark.png') });
    await page.getByRole('button', { name: /切换为浅色主题/ }).click();
    const stillDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    if (stillDark) throw new Error('dark -> light toggle left .dark on <html>');
    await page.screenshot({ path: path.join(evidenceDir, 'p2-admin-users-light.png') });

    // 3. Create normal user with generated random password.
    await page.getByRole('button', { name: /新增用户/ }).click();
    await page.locator('#new-username').fill(memberUser);
    await page.locator('#new-email').fill(`${memberUser}@example.com`);
    await page.getByRole('button', { name: '生成随机密码' }).click();
    await page.getByRole('button', { name: '创建用户' }).click();
    const pwdBox = page.locator('#created-password');
    await pwdBox.waitFor({ state: 'visible', timeout: 15000 });
    const memberPwd = (await pwdBox.innerText()).trim();
    if (memberPwd.length !== 16) throw new Error(`expected 16-char password, got ${memberPwd}`);
    await page.getByRole('button', { name: '完成' }).click();

    // 4. Logout, login as generated member, verify no admin access.
    await page.getByRole('button', { name: '退出登录' }).click();
    await page.getByRole('button', { name: '确认退出', exact: true }).click();
    await page.waitForURL(/#\/login/);
    await page.locator('#login-username').fill(memberUser);
    await page.locator('#login-password').fill(memberPwd);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.waitForURL(/#\/home/);
    if (await page.getByRole('link', { name: '管理后台' }).count() !== 0) {
      throw new Error('generated normal user should not see admin link');
    }
    await page.getByRole('button', { name: '退出登录' }).click();
    await page.getByRole('button', { name: '确认退出', exact: true }).click();
    await page.waitForURL(/#\/login/);

    // 5. Admin disables member; member login is rejected.
    await page.locator('#login-username').fill(adminUser);
    await page.locator('#login-password').fill(password);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.waitForURL(/#\/home/);
    await page.evaluate(() => { window.location.hash = '#/manager'; });
    await page.getByRole('heading', { name: '用户管理' }).waitFor({ timeout: 15000 });
    const row = page.locator('tr', { hasText: memberUser });
    await row.getByRole('button', { name: '禁用' }).click();
    await page.getByRole('button', { name: '确认禁用' }).click();
    await row.getByText('已禁用').waitFor({ timeout: 15000 });

    await page.getByRole('button', { name: '退出登录' }).click();
    await page.getByRole('button', { name: '确认退出', exact: true }).click();
    await page.waitForURL(/#\/login/);
    await page.locator('#login-username').fill(memberUser);
    await page.locator('#login-password').fill(memberPwd);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'invalid username or password' }).waitFor({ timeout: 15000 });

    console.log('PORTAL SMOKE PASS: register -> quick meeting -> admin create user -> random password login -> disable rejected');
  } catch (err) {
    const evidenceDir = path.join(rootDir, 'docs/operations/evidence');
    await mkdir(evidenceDir, { recursive: true });
    const pages = browser.contexts().flatMap((c) => c.pages());
    for (let i = 0; i < pages.length; i++) {
      console.error(`[portal debug ${i}] url=${pages[i].url()} text=${(await pages[i].locator('body').innerText().catch(() => '')).slice(0, 500)}`);
      await pages[i].screenshot({ path: path.join(evidenceDir, `p2-debug-${i}.png`) }).catch(() => {});
    }
    throw err;
  } finally {
    await browser.close();
  }
}
