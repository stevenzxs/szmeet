#!/usr/bin/env node
/**
 * 管理后台用户、菜单、加载态与主题黑盒回归脚本（test-bot 用户明确反馈问题自动收录用例 TC-AM-001 ~ TC-AM-010）
 * 来源：2026-12-24 用户测试反馈 4 组问题（用户删除/编辑、搜索重置闪烁、菜单不符/排序停用无效、外观主题与左下主题切换不同步）。
 *
 * 用法（在仓库根目录执行）：
 *   node docs/test/verify-admin-management-ui.mjs                      # 一次会话内跑全部 8 条用例
 *   node docs/test/verify-admin-management-ui.mjs --case TC-AM-003     # 单独执行指定用例
 *   node docs/test/verify-admin-management-ui.mjs --out-dir <目录>     # 自定义截图与 JSON 输出目录（默认已 gitignore 的 artifacts/test-reports/am-latest）
 *
 * 边界与安全：
 *  - 只针对本地测试入口（默认 https://lan-meet.whclaw.top，可用 PNM_WEB_URL 覆盖为 localhost / 本地私网域名，拒绝生产/公网域名）；
 *  - 原生 Chromium，不跳过 TLS 证书校验（未开启 ignoreHTTPSErrors），不改 DNS/代理规则；
 *  - 通过项目官方本地测试入口（scripts/smoke-portal.mjs 的 registerViaUi）注册临时本地管理员账号，临时账号只在本地 dev DB 提升为 admin；
 *  - 测试自建账号仅使用 am_ 前缀用户名并在用例/全局 finally 中清理（绝不触碰任何已有用户）；菜单排序/状态与主题在修改后于 finally 恢复原值；
 *  - 不创建会议室、不调用百炼 ASR、不保存 SMTP 配置、不改产品源码；日志/截图/JSON 不输出密码、token、Cookie、Authorization。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
  console.error(`拒绝在非本地地址执行 UI 黑盒回归: ${webBaseUrl}`);
  process.exit(2);
}

process.env.PNM_BASE_URL = webBaseUrl;
process.env.PLAYWRIGHT_BROWSERS_PATH ||= '0';
for (const k of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy']) delete process.env[k];

const CASE_IDS = [
  'TC-AM-001',
  'TC-AM-002',
  'TC-AM-003',
  'TC-AM-004',
  'TC-AM-005',
  'TC-AM-006',
  'TC-AM-007',
  'TC-AM-008',
  'TC-AM-009',
  'TC-AM-010',
];
const CASE_NAMES = {
  'TC-AM-001': '用户管理后端接口：PATCH 支持修改邮箱/角色、DELETE 删除用户且鉴权与防自毁保护完备',
  'TC-AM-002': '用户管理页：删除用户按钮、二次确认（取消/确认）与列表及后端真实移除闭环',
  'TC-AM-003': '用户管理页：编辑用户信息对话框可修改邮箱与角色并保存持久化',
  'TC-AM-004': '用户管理页：点击搜索/重置加载期间不闪烁不塌缩，使用骨架屏或保留内容加局部 loading 动画',
  'TC-AM-005': '菜单管理页：菜单名称与数量和实际左侧导航一致，且以后端数据为准而非本地缓存 mock',
  'TC-AM-006': '菜单管理页：修改菜单排序对左侧导航顺序即时且持久生效（跨浏览器上下文一致）',
  'TC-AM-007': '菜单管理页：菜单停用/启用对左侧导航与状态筛选即时且持久生效',
  'TC-AM-008': '系统管理页：外观主题变更与左侧底部主题切换双向同步且刷新后保持一致',
  'TC-AM-009': '管理后台所有列表页点击搜索/重置按钮不抖动：数据卡片高度/顶部不塌缩跳变、不整块替换为加载中',
  'TC-AM-010': '系统管理·会议纪要服务方案：修改字段自动保存、点击方案名称切换，且不误关会议纪要总开关、两方案配置独立保留',
};
const argv = process.argv.slice(2);
const caseIdx = argv.indexOf('--case');
const onlyCase = caseIdx >= 0 ? argv[caseIdx + 1] : null;
if (onlyCase && !CASE_IDS.includes(onlyCase)) {
  console.error(`未知用例 ${onlyCase}（可选：${CASE_IDS.join(', ')}）`);
  process.exit(2);
}

const outIdx = argv.indexOf('--out-dir');
const outDir = path.resolve(repoRoot, outIdx >= 0 ? argv[outIdx + 1] : 'artifacts/test-reports/am-latest');
fs.mkdirSync(outDir, { recursive: true });

function redact(s) {
  const secrets = [envFile.MARIADB_ROOT_PASSWORD || ''].filter(Boolean).map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  let out = String(s)
    .replace(/access_token=[^\s"'&)]+/g, 'access_token=<redacted>')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>')
    .replace(/AmTest![A-Za-z0-9]+/g, '<redacted-pwd>')
    .replace(/Authorization[^\s,]{0,40}/g, 'Authorization=<redacted>');
  for (const pat of secrets) out = out.replace(new RegExp(pat, 'g'), '<redacted>');
  return out;
}

const results = [];
function record(id, pass, detail, evidence = {}) {
  const r = {
    id,
    name: CASE_NAMES[id],
    pass: Boolean(pass),
    detail: redact(detail),
    evidence: JSON.parse(redact(JSON.stringify(evidence))),
  };
  results.push(r);
  console.log(`[${r.pass ? 'PASS' : 'FAIL'}] ${r.id} ${r.name} — ${r.detail}`);
  writeResults();
  return r;
}

function writeResults(extra = {}) {
  const list = onlyCase ? results.filter((r) => r.id === onlyCase) : results;
  const summaryOrder = onlyCase ? list : CASE_IDS.map((id) => list.find((r) => r.id === id)).filter(Boolean);
  fs.writeFileSync(
    path.join(outDir, 'am-results.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        webBaseUrl,
        total: summaryOrder.length,
        passed: summaryOrder.filter((r) => r.pass).length,
        failed: summaryOrder.filter((r) => !r.pass).length,
        results: summaryOrder,
        ...extra,
      },
      null,
      2,
    ),
  );
}

const shouldRun = (id) => !onlyCase || onlyCase === id;

function runDbSql(sql) {
  return execFileSync(
    'docker',
    [
      'compose', '-f', 'deploy/dev/compose.yaml', '--env-file', 'deploy/dev/.env', 'exec', '-T', 'db',
      'mariadb', '-uroot', `-p${envFile.MARIADB_ROOT_PASSWORD}`, envFile.MARIADB_DATABASE || 'plugnmeet', '-N', '-B', '-e', sql,
    ],
    { cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
  );
}

function promoteTempUserToAdmin(username) {
  const safe = username.replace(/[^a-z0-9_]/g, '');
  runDbSql(`UPDATE pnm_product_users SET role='admin' WHERE username='${safe}'`);
}

const trackedUsernames = new Set();
function cleanupTrackedUsersInDb() {
  const safeNames = [...trackedUsernames].filter((u) => /^[a-z0-9_]{1,48}$/.test(u));
  if (!safeNames.length) return 0;
  const inList = safeNames.map((u) => `'${u}'`).join(',');
  runDbSql(`DELETE FROM pnm_product_users WHERE username IN (${inList})`);
  return safeNames.length;
}

/** 浏览器上下文内原生 fetch（不触发前端 apiRequest 的 401 自动登出跳转；绝不把 token 带出浏览器） */
async function api(page, method, apiPath, body, token) {
  return page.evaluate(
    async ({ method: m, apiPath: p, body: b, token: tok }) => {
      const base = ((window.plugNmeetConfig && window.plugNmeetConfig.serverUrl) || window.location.origin).replace(/\/$/, '');
      const t = tok !== undefined && tok !== null
        ? tok
        : localStorage.getItem('pnm_session') || sessionStorage.getItem('pnm_session');
      const headers = {};
      if (b !== undefined) headers['Content-Type'] = 'application/json';
      if (t) headers.Authorization = `Bearer ${t}`;
      try {
        const res = await fetch(`${base}${p}`, {
          method: m,
          headers,
          body: b !== undefined ? JSON.stringify(b) : undefined,
        });
        const text = await res.text();
        let data = null;
        try {
          data = JSON.parse(text);
        } catch {
          data = { _nonJson: text.slice(0, 120) };
        }
        if (data && typeof data === 'object') {
          delete data.token;
          delete data.password;
          delete data.access_token;
        }
        return { status: res.status, data };
      } catch (e) {
        return { status: 0, error: String(e && e.message ? e.message : e) };
      }
    },
    { method, apiPath, body, token },
  );
}

/** 登录指定账号并把 token 保存在浏览器 window.__amAuxToken（绝不返回 Node 侧），供后续 API 调用使用 */
async function loginTokenInPage(page, username, password, slot = '__amAuxToken') {
  return page.evaluate(
    async ({ u, p, s }) => {
      const base = ((window.plugNmeetConfig && window.plugNmeetConfig.serverUrl) || window.location.origin).replace(/\/$/, '');
      try {
        const res = await fetch(`${base}/api/v1/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: u, password: p }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data && data.token) {
          window[s] = data.token;
          return { ok: true, status: res.status };
        }
        window[s] = null;
        return { ok: false, status: res.status, msg: data && data.msg ? String(data.msg).slice(0, 80) : '' };
      } catch (e) {
        return { ok: false, status: 0, msg: String(e && e.message ? e.message : e) };
      }
    },
    { u: username, p: password, s: slot },
  );
}

async function apiWithSlotToken(page, slot, method, apiPath, body) {
  const token = await page.evaluate((s) => window[s] || '', slot);
  return api(page, method, apiPath, body, token || '');
}

async function findUsersByKeyword(page, keyword) {
  const r = await api(page, 'GET', `/api/v1/admin/users?keyword=${encodeURIComponent(keyword)}&page=1&page_size=50`);
  const list = (r.data && Array.isArray(r.data.users)) ? r.data.users : [];
  return { status: r.status, users: list };
}

async function createNormalUser(page, username, email, password) {
  trackedUsernames.add(username);
  const r = await api(page, 'POST', '/api/v1/admin/users', { username, email, password, role: 'user' });
  const found = await findUsersByKeyword(page, username);
  const exact = found.users.find((u) => u.username === username);
  return { createStatus: r.status, createData: r.data, user: exact || null, lookupStatus: found.status };
}

async function navToSection(page, label) {
  const nav = page.locator('nav[aria-label="管理后台菜单"]');
  if ((await nav.count()) === 0 || !(await nav.first().isVisible().catch(() => false))) {
    await page.goto(`${webBaseUrl}/#/home`, { waitUntil: 'domcontentloaded' });
    await page.goto(`${webBaseUrl}/#/manager`, { waitUntil: 'domcontentloaded' });
    await nav.first().waitFor({ state: 'visible', timeout: 25000 });
  }
  await page.locator('nav[aria-label="管理后台菜单"]').getByRole('button', { name: label, exact: true }).first().click();
  await page.waitForTimeout(700);
}

async function freshReloadManager(page) {
  await closeAnyOpenDialog(page).catch(() => {});
  await page.evaluate(() => localStorage.removeItem('pnm.admin-menus.v1')).catch(() => {});
  await page.goto(`${webBaseUrl}/#/manager`, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('nav[aria-label="管理后台菜单"]').first().waitFor({ state: 'visible', timeout: 20000 });
  await page.waitForTimeout(1100);
}

async function getSidebarLabels(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('nav[aria-label="管理后台菜单"] button'))
      .filter((b) => b.getClientRects().length > 0)
      .map((b) => (b.innerText || '').trim())
      .filter(Boolean),
  );
}

async function getTableModel(page) {
  return page.evaluate(() => {
    const table = document.querySelector('[data-admin-shell] main table');
    if (!table) return { headers: [], rows: [] };
    const headers = Array.from(table.querySelectorAll('thead th')).map((th) => (th.innerText || '').trim());
    const rows = Array.from(table.querySelectorAll('tbody tr')).map((tr) => ({
      cells: Array.from(tr.querySelectorAll('td')).map((td) => (td.innerText || '').trim()),
      text: (tr.innerText || '').replace(/\s+/g, ' ').trim(),
    }));
    return { headers, rows };
  });
}

async function findUserRowLocator(page, username) {
  const ok = await page.evaluate((u) => {
    const rows = Array.from(document.querySelectorAll('[data-admin-shell] main tbody tr'));
    return rows.some((tr) => {
      const td = tr.querySelector('td');
      return td && (td.innerText || '').replace('（我）', '').trim() === u;
    });
  }, username);
  if (!ok) return null;
  return page.locator('[data-admin-shell] main tbody tr').filter({ hasText: username }).first();
}

async function waitForUserRow(page, username, timeoutMs = 10000) {
  const ok = await page.waitForFunction(
    (u) => {
      const rows = Array.from(document.querySelectorAll('[data-admin-shell] main tbody tr'));
      return rows.some((tr) => {
        const td = tr.querySelector('td');
        return td && (td.innerText || '').replace('（我）', '').trim() === u;
      });
    },
    username,
    { timeout: timeoutMs },
  ).then(() => true).catch(() => false);
  if (!ok) return null;
  return page.locator('[data-admin-shell] main tbody tr').filter({ hasText: username }).first();
}

async function waitForUserRowAbsent(page, username, timeoutMs = 10000) {
  return page.waitForFunction(
    (u) => {
      const rows = Array.from(document.querySelectorAll('[data-admin-shell] main tbody tr'));
      return !rows.some((tr) => {
        const td = tr.querySelector('td');
        return td && (td.innerText || '').replace('（我）', '').trim() === u;
      });
    },
    username,
    { timeout: timeoutMs },
  ).then(() => true).catch(() => false);
}

async function findDialog(page) {
  return page.locator('[data-slot="dialog-content"]:visible, [role="dialog"]:visible').last();
}

async function closeAnyOpenDialog(page) {
  for (let i = 0; i < 3; i++) {
    const dlg = await findDialog(page);
    if (!(await dlg.isVisible().catch(() => false))) break;
    const cancel = dlg.getByRole('button', { name: /^(取消|关闭)$/ }).first();
    const closeX = dlg.locator('button[aria-label="Close"]').first();
    if (await cancel.count()) await cancel.click().catch(() => {});
    else if (await closeX.count()) await closeX.click().catch(() => {});
    else await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(350);
  }
}

async function findSelectTrigger(dlg, labelText, preferredId, ariaPart) {
  if (preferredId) {
    const byId = dlg.locator(`#${preferredId}`);
    if ((await byId.count()) > 0 && (await byId.first().isVisible().catch(() => false))) return byId.first();
  }
  if (ariaPart) {
    const byAria = dlg.locator(`button[role="combobox"][aria-label*="${ariaPart}"]`);
    if ((await byAria.count()) > 0) return byAria.first();
  }
  const byLabel = dlg.locator(`xpath=.//*[self::span or self::label][normalize-space(text())="${labelText}"]/following::button[@role="combobox"][1]`);
  if ((await byLabel.count()) > 0) return byLabel.first();
  return null;
}

async function findEmailInput(dlg) {
  const candidates = [
    dlg.locator('#edit-user-email'),
    dlg.locator('input[aria-label*="邮箱"]'),
    dlg.locator('input[type="email"]'),
    dlg.locator('xpath=.//*[self::span or self::label][contains(normalize-space(text()),"邮箱")]/following::input[1]'),
  ];
  for (const loc of candidates) {
    const n = await loc.count();
    for (let i = 0; i < n; i++) {
      const el = loc.nth(i);
      const type = (await el.getAttribute('type')) || 'text';
      const aria = (await el.getAttribute('aria-label')) || '';
      if (type !== 'password' && !aria.includes('密码') && (await el.isVisible().catch(() => false))) return el;
    }
  }
  return null;
}

async function findUserEditButtonInContainer(container, username) {
  const exact = container.locator(`button[aria-label="编辑用户 ${username}"]`);
  if ((await exact.count()) > 0) return exact.first();
  const prefix = container.locator(`button[aria-label*="编辑"][aria-label*="${username}"]`);
  if ((await prefix.count()) > 0) return prefix.first();
  return null;
}

async function findUserDeleteButtonInContainer(container, username) {
  const exact = container.locator(`button[aria-label="删除用户 ${username}"]`);
  if ((await exact.count()) > 0) return exact.first();
  const both = container.locator(`button[aria-label*="删除"][aria-label*="${username}"]`);
  if ((await both.count()) > 0) return both.first();
  const anyDel = container.locator('button[aria-label*="删除"]');
  if ((await anyDel.count()) === 1) return anyDel.first();
  return null;
}

async function setTableView(page, viewLabel) {
  const group = page.locator('[data-admin-shell] main div[role="group"][aria-label*="显示方式"]').first();
  await group.locator(`button[aria-label="${viewLabel}"]`).click();
  await page.waitForTimeout(600);
}

async function loginInFreshContext(browser, username, password) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(`${webBaseUrl}/portal.html#/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('#login-username').waitFor({ state: 'visible', timeout: 20000 });
  await page.locator('#login-username').fill(username);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL(/#\/home/, { timeout: 20000 });
  await page.goto(`${webBaseUrl}/#/manager`, { waitUntil: 'domcontentloaded' });
  await page.locator('nav[aria-label="管理后台菜单"]').first().waitFor({ state: 'visible', timeout: 20000 });
  await page.waitForTimeout(800);
  return { ctx, page };
}

async function openMenuEditDialog(page, menuName) {
  const model = await getTableModel(page);
  const rows = page.locator('[data-admin-shell] main tbody tr');
  const n = await rows.count();
  for (let i = 0; i < n; i++) {
    const rowModel = model.rows[i];
    if (!rowModel) continue;
    const nameCol = model.headers.findIndex((h) => h.includes('菜单名称'));
    const cellName = (rowModel.cells[nameCol >= 0 ? nameCol : 0] || '').replace(/^└\s*/, '').trim();
    if (cellName === menuName) {
      const editBtn = rows.nth(i).locator('button[aria-label*="编辑"]').first();
      if ((await editBtn.count()) === 0) throw new Error(`菜单「${menuName}」行内未找到编辑按钮`);
      await editBtn.click();
      await page.locator('[data-slot="dialog-content"]:visible, [role="dialog"]:visible').last().waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForTimeout(250);
      return findDialog(page);
    }
  }
  throw new Error(`菜单管理表格中未找到菜单「${menuName}」`);
}

async function editMenuSortViaDialog(page, menuName, patch) {
  try {
  const dlg = await openMenuEditDialog(page, menuName);
  if (patch.sort !== undefined) {
    const sortInput = (await dlg.locator('#menu-sort').count())
      ? dlg.locator('#menu-sort').first()
      : dlg.locator('input[type="number"]').first();
    await sortInput.fill(String(patch.sort));
  }
  if (patch.status !== undefined) {
    const trig = await findSelectTrigger(dlg, '状态', null, null);
    if (!trig) throw new Error(`菜单「${menuName}」编辑弹窗内未找到状态选择控件`);
    await trig.click();
    await page.getByRole('option', { name: patch.status, exact: true }).click();
    await page.waitForTimeout(200);
  }
  const submit = dlg.getByRole('button', { name: /^(保存|确认保存)$/ }).last();
  await submit.click();
  await page.locator('[data-slot="dialog-content"]:visible, [role="dialog"]:visible').waitFor({ state: 'hidden', timeout: 10000 }).catch(async () => {
    throw new Error(`菜单「${menuName}」保存后弹窗未关闭（可能有校验错误）`);
  });
  await page.waitForTimeout(1200);
  } catch (err) {
    await closeAnyOpenDialog(page).catch(() => {});
    throw err;
  }
}

async function getMenuRowsByName(page, menuName) {
  const model = await getTableModel(page);
  const nameIdx = model.headers.findIndex((h) => h.includes('菜单名称'));
  const sortIdx = model.headers.findIndex((h) => h === '排序');
  const statusIdx = model.headers.findIndex((h) => h === '状态');
  return model.rows
    .filter((r) => (r.cells[nameIdx >= 0 ? nameIdx : 0] || '').replace(/^└\s*/, '').trim() === menuName)
    .map((r) => ({
      name: menuName,
      sort: Number((r.cells[sortIdx] || '').trim()) || 0,
      status: (r.cells[statusIdx] || '').trim(),
      cells: r.cells,
    }));
}

async function editMenuSortViaApiFallback(page, menuName, patch) {
  const r = await api(page, 'GET', '/api/v1/admin/menus');
  const list = (r.data && (r.data.menus || r.data.items)) || [];
  if (!Array.isArray(list)) return false;
  const item = list.find((m) => m.name === menuName);
  if (!item) return false;
  const res = await api(page, 'PATCH', `/api/v1/admin/menus/${encodeURIComponent(item.id)}`, patch);
  return res.status === 200 && !(res.data && res.data.status === false);
}

async function readThemeState(page) {
  return page.evaluate(() => {
    const main = document.querySelector('[data-admin-shell] main');
    const buttons = main ? Array.from(main.querySelectorAll('button')) : [];
    const info = { found: false, lightActive: false, darkActive: false, cardTheme: 'missing' };
    for (const b of buttons) {
      const t = (b.innerText || '').replace(/\s+/g, '').trim();
      if (t !== '浅色主题' && t !== '深色主题') continue;
      info.found = true;
      const active =
        b.querySelector('[aria-label="当前主题"]') !== null ||
        b.className.includes('bg-suite-primary-soft') ||
        b.getAttribute('aria-pressed') === 'true';
      if (t === '浅色主题') info.lightActive = active;
      else info.darkActive = active;
    }
    if (info.lightActive && !info.darkActive) info.cardTheme = 'light';
    else if (info.darkActive && !info.lightActive) info.cardTheme = 'dark';
    else info.cardTheme = `ambiguous(L=${info.lightActive},D=${info.darkActive})`;

    const toggleBtns = Array.from(
      document.querySelectorAll('[data-admin-sidebar] button[aria-label="切换为浅色主题"], [data-admin-sidebar] button[aria-label="切换为深色主题"]'),
    ).filter((b) => b.getClientRects().length > 0 && getComputedStyle(b).visibility !== 'hidden');
    const label = toggleBtns.length ? toggleBtns[0].getAttribute('aria-label') : 'missing';
    const toggleTheme = label === '切换为浅色主题' ? 'dark' : label === '切换为深色主题' ? 'light' : 'missing';
    return {
      ...info,
      htmlDark: document.documentElement.classList.contains('dark'),
      localTheme: localStorage.getItem('pnm_portal_theme'),
      toggleAria: label,
      toggleTheme,
      visibleToggleCount: toggleBtns.length,
    };
  });
}

function themeConsistent(s, expected) {
  return (
    s.found &&
    s.htmlDark === (expected === 'dark') &&
    s.cardTheme === expected &&
    s.toggleTheme === expected
  );
}

async function clickCardTheme(page, themeText) {
  const btn = page.locator('[data-admin-shell] main button').filter({ hasText: themeText }).first();
  await btn.click();
  await page.waitForTimeout(900);
}

async function clickBottomThemeToggle(page, nextAria) {
  const btn = page.locator(`[data-admin-sidebar] button[aria-label="${nextAria}"]:visible`).first();
  await btn.click();
  await page.waitForTimeout(900);
}

async function reloadSystemSettings(page) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('nav[aria-label="管理后台菜单"]').first().waitFor({ state: 'visible', timeout: 20000 });
  await navToSection(page, '系统管理');
  await page.locator('[data-admin-shell] main button').filter({ hasText: '浅色主题' }).first().waitFor({ state: 'visible', timeout: 20000 });
  await page.waitForTimeout(1000);
}

async function main() {
  const e2eRequire = createRequire(path.join(repoRoot, 'tools/e2e/package.json'));
  const { chromium } = e2eRequire('playwright');
  const { registerViaUi } = await import(pathToFileURL(path.join(repoRoot, 'scripts/smoke-portal.mjs')).href);

  const browser = await chromium.launch({
    headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });

  const suffix = Date.now().toString(36);
  const adminName = `am_admin_${suffix}`.slice(0, 32);
  const adminEmail = `${adminName}@example.com`;
  const adminPassword = `AmTest!${suffix}aA1`;
  trackedUsernames.add(adminName);

  let ctx = null;
  let page = null;
  const certErrors = [];

  try {
    ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    page.on('requestfailed', (r) => {
      const e = r.failure()?.errorText || '';
      if (e.includes('ERR_CERT') || e.includes('ERR_SSL')) certErrors.push(e);
    });

    await registerViaUi(page, adminName, adminEmail, adminPassword);
    promoteTempUserToAdmin(adminName);
    await page.goto(`${webBaseUrl}/#/manager`, { waitUntil: 'domcontentloaded' });
    await page.locator('nav[aria-label="管理后台菜单"]').first().waitFor({ state: 'visible', timeout: 25000 });
    await page.waitForTimeout(800);

    // ------------------------------------------------------------------
    // TC-AM-001 后端接口契约
    // ------------------------------------------------------------------
    if (shouldRun('TC-AM-001')) {
      const fails = [];
      const check = (cond, msg) => { if (!cond) fails.push(msg); };
      const u1 = `amc_${suffix}`.slice(0, 32);
      const origEmail = `${u1}@example.com`;
      const newEmail = `amc_new_${suffix}`.slice(0, 40) + '@example.com';
      const pwd2 = `AmTest!${suffix}bB2`;
      const created = await createNormalUser(page, u1, origEmail, adminPassword);
      let targetId = created.user ? created.user.id : null;
      try {
        check(Boolean(targetId), `测试前置创建普通用户失败（HTTP ${created.createStatus}，msg=${created.createData && created.createData.msg}）`);
        if (targetId) {
          const rPatch = await api(page, 'PATCH', `/api/v1/admin/users/${targetId}`, { email: newEmail, role: 'admin' });
          const afterPatch = await findUsersByKeyword(page, u1);
          const uAfter = afterPatch.users.find((u) => u.username === u1);
          check(rPatch.status === 200 && !(rPatch.data && rPatch.data.status === false), `PATCH 修改邮箱/角色 HTTP 状态异常=${rPatch.status} msg=${rPatch.data && rPatch.data.msg}`);
          check(uAfter && uAfter.email === newEmail, `PATCH 传 email 后列表回读邮箱未更新（实际=${uAfter ? uAfter.email : '用户不存在'}，期望=${newEmail}）`);
          check(uAfter && uAfter.role === 'admin', `PATCH 传 role='admin' 后列表回读角色未更新（实际=${uAfter ? uAfter.role : '用户不存在'}）`);

          const rBackUser = await api(page, 'PATCH', `/api/v1/admin/users/${targetId}`, { role: 'user' });
          const afterBack = await findUsersByKeyword(page, u1);
          const uBack = afterBack.users.find((u) => u.username === u1);
          check(rBackUser.status === 200 && uBack && uBack.role === 'user', 'PATCH 将角色改回普通用户未生效');

          const rBadRole = await api(page, 'PATCH', `/api/v1/admin/users/${targetId}`, { role: 'superuser' });
          const uBadRole = (await findUsersByKeyword(page, u1)).users.find((u) => u.username === u1);
          check(rBadRole.status >= 400 && rBadRole.status < 500, `非法 role='superuser' 应返回 4xx（实际 HTTP ${rBadRole.status}）`);
          check(uBadRole && uBadRole.role === 'user', '非法 role 请求不应改动原角色');

          const rBadEmail = await api(page, 'PATCH', `/api/v1/admin/users/${targetId}`, { email: 'not-an-email' });
          const uBadEmail = (await findUsersByKeyword(page, u1)).users.find((u) => u.username === u1);
          check(rBadEmail.status >= 400 && rBadEmail.status < 500, `非法邮箱格式应返回 4xx（实际 HTTP ${rBadEmail.status}）`);
          check(uBadEmail && uBadEmail.email === newEmail, '非法邮箱请求不应覆盖原邮箱');

          const rDupEmail = await api(page, 'PATCH', `/api/v1/admin/users/${targetId}`, { email: adminEmail });
          check(rDupEmail.status >= 400 && rDupEmail.status < 500, `重复邮箱应返回 4xx（409 冲突优先，实际 HTTP ${rDupEmail.status}）`);

          // new_password 向后兼容，并记录新密码用于后续登录验证
          const rPwd = await api(page, 'PATCH', `/api/v1/admin/users/${targetId}`, { new_password: pwd2 });
          check(rPwd.status === 200 && !(rPwd.data && rPwd.data.status === false), `向后兼容 new_password 重置密码失败（HTTP ${rPwd.status}）`);
          const loginWithNewPwd = await loginTokenInPage(page, u1, pwd2, '__amUserTok');
          check(loginWithNewPwd.ok, `被修改后的用户用新密码登录失败（HTTP ${loginWithNewPwd.status}）`);

          // 鉴权保护
          const unauthDel = await api(page, 'DELETE', `/api/v1/admin/users/${targetId}`, undefined, '');
          check([401, 403].includes(unauthDel.status), `未带 token 调 DELETE 应返回 401/403（实际 HTTP ${unauthDel.status}）`);
          const normalDel = await apiWithSlotToken(page, '__amUserTok', 'DELETE', `/api/v1/admin/users/${targetId}`);
          check([401, 403].includes(normalDel.status), `普通用户 token 调 DELETE 应返回 401/403（实际 HTTP ${normalDel.status}）`);
          const normalPatch = await apiWithSlotToken(page, '__amUserTok', 'PATCH', `/api/v1/admin/users/${targetId}`, { role: 'admin' });
          check([401, 403].includes(normalPatch.status), `普通用户 token 调 PATCH 改角色应返回 401/403（实际 HTTP ${normalPatch.status}）`);
          const stillThere = (await findUsersByKeyword(page, u1)).users.find((u) => u.username === u1);
          check(Boolean(stillThere), '未授权/越权删除测试后目标用户不应被删除');

          // 404 与防自毁保护
          const notFound = await api(page, 'DELETE', '/api/v1/admin/users/999999999');
          check(notFound.status === 404, `删除不存在的用户应返回 404（实际 HTTP ${notFound.status}）`);

          const me = await api(page, 'GET', '/api/v1/auth/me');
          const selfId = me.data && me.data.user ? me.data.user.id : null;
          if (selfId) {
            const selfDel = await api(page, 'DELETE', `/api/v1/admin/users/${selfId}`);
            check(selfDel.status >= 400 && selfDel.status < 500, `删除当前登录 admin 自身应返回 4xx（实际 HTTP ${selfDel.status}）`);
            const meAfter = await api(page, 'GET', '/api/v1/auth/me');
            check(meAfter.status === 200 && meAfter.data && meAfter.data.user && meAfter.data.user.id === selfId, '尝试自删后当前 admin 账号仍存在');
            const selfDemote = await api(page, 'PATCH', `/api/v1/admin/users/${selfId}`, { role: 'user' });
            const meAfterDemote = await api(page, 'GET', '/api/v1/auth/me');
            check(selfDemote.status >= 400 && selfDemote.status < 500, `admin 将自己降级为普通用户应返回 4xx（实际 HTTP ${selfDemote.status}）`);
            check(meAfterDemote.data && meAfterDemote.data.user && meAfterDemote.data.user.role === 'admin', '防自降级后当前 admin 角色仍为 admin');
          } else {
            fails.push('获取当前登录 admin /api/v1/auth/me 失败');
          }

          // 正常删除闭环
          const okDel = await api(page, 'DELETE', `/api/v1/admin/users/${targetId}`);
          check(okDel.status === 200 && !(okDel.data && okDel.data.status === false), `管理员 DELETE 正常用户失败（HTTP ${okDel.status}，msg=${okDel.data && okDel.data.msg}）`);
          await page.waitForTimeout(300);
          const afterDel = (await findUsersByKeyword(page, u1)).users.find((u) => u.username === u1);
          check(!afterDel, 'DELETE 返回成功后 GET 用户列表仍能查到该用户');
          const loginAfterDel = await loginTokenInPage(page, u1, pwd2, '__amDelCheckTok');
          check(!loginAfterDel.ok, `被删除用户仍能凭密码登录获取 token（HTTP ${loginAfterDel.status}）`);
        }
      } finally {
        await page.evaluate(() => { window.__amUserTok = null; window.__amDelCheckTok = null; });
      }
      await page.screenshot({ path: path.join(outDir, 'TC-AM-001-api-contract.png') }).catch(() => {});
      record('TC-AM-001', fails.length === 0, fails.length ? fails.slice(0, 6).join('；') + (fails.length > 6 ? ` 等共 ${fails.length} 项不符` : '') : 'PATCH email/role、字段校验、new_password 兼容、DELETE 鉴权/404/防自删防自降级与删除后无法登录全部通过', { failureCount: fails.length, failures: fails });
    }

    // ------------------------------------------------------------------
    // TC-AM-002 用户管理 UI 删除闭环
    // ------------------------------------------------------------------
    if (shouldRun('TC-AM-002')) {
      const fails = [];
      const check = (cond, msg) => { if (!cond) fails.push(msg); };
      const uDel = `amd_${suffix}`.slice(0, 32);
      const created = await createNormalUser(page, uDel, `${uDel}@example.com`, adminPassword);
      try {
        check(Boolean(created.user), `测试用户 ${uDel} 准备失败`);
        await freshReloadManager(page);
        await navToSection(page, '用户管理');
        await setTableView(page, '表格');
        const kwInput = page.locator('form[role="search"] input').first();
        await kwInput.fill(uDel);
        await page.locator('form[role="search"]').getByRole('button', { name: '搜索', exact: true }).click();
        const row2 = await waitForUserRow(page, uDel, 10000);
        check(Boolean(row2), '搜索测试用户名后表格中仍未找到该用户');
        let tableDelBtn = null;
        if (row2) {
          tableDelBtn = await findUserDeleteButtonInContainer(row2, uDel);
          check(Boolean(tableDelBtn), '表格行操作区缺少「删除用户」按钮');
        }

        await setTableView(page, '卡片');
        await page.waitForFunction((u) => Array.from(document.querySelectorAll('[data-admin-shell] main article')).some((a) => (a.innerText || '').includes(u)), uDel, { timeout: 8000 }).catch(() => {});
        const card = page.locator('[data-admin-shell] main article').filter({ hasText: uDel }).first();
        if ((await card.count()) > 0) {
          const cardDel = await findUserDeleteButtonInContainer(card, uDel);
          check(Boolean(cardDel), '卡片视图用户卡片内缺少「删除用户」按钮');
        } else {
          fails.push('卡片视图未找到测试用户卡片');
        }
        await setTableView(page, '表格');

        if (tableDelBtn && row2) {
          // 取消流程
          await tableDelBtn.click();
          const dlg = await findDialog(page);
          let dlgOpened = await dlg.isVisible().catch(() => false);
          check(dlgOpened, '点击删除按钮后未弹出确认对话框');
          if (dlgOpened) {
            await page.waitForTimeout(300);
            const dText = (await dlg.innerText()).replace(/\s+/g, ' ');
            check(dText.includes('删除') && dText.includes(uDel), `删除确认弹窗内容应包含「删除」与目标用户名（实际="${dText.slice(0, 100)}"）`);
            await dlg.getByRole('button', { name: '取消', exact: true }).click();
            await dlg.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
            const stillInTable = Boolean(await findUserRowLocator(page, uDel));
            const stillInApi = Boolean((await findUsersByKeyword(page, uDel)).users.find((u) => u.username === uDel));
            check(stillInTable && stillInApi, '点击「取消」后用户仍应从列表和接口保留，实际被取消误删或弹窗未关');
          }

          // 确认删除流程
          const rowAgain = await findUserRowLocator(page, uDel);
          const delBtnAgain = rowAgain ? await findUserDeleteButtonInContainer(rowAgain, uDel) : null;
          if (delBtnAgain) {
            await delBtnAgain.click();
            const dlg2 = await findDialog(page);
            await dlg2.waitFor({ state: 'visible', timeout: 5000 });
            await page.waitForTimeout(250);
            const confirmBtn = dlg2.getByRole('button', { name: /^(确认删除|删除)$/ }).last();
            check((await confirmBtn.count()) > 0, '删除确认弹窗内缺少「确认删除」按钮');
            if ((await confirmBtn.count()) > 0) {
              await confirmBtn.click();
              await dlg2.waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
              await waitForUserRowAbsent(page, uDel, 10000);
              await page.waitForTimeout(400);
              const rowAfter = await findUserRowLocator(page, uDel);
              check(!rowAfter, '确认删除后列表中该用户行仍存在');
              const apiAfter = (await findUsersByKeyword(page, uDel)).users.find((u) => u.username === uDel);
              check(!apiAfter, '确认删除后后端 GET /admin/users 仍能查到该用户');
              await page.screenshot({ path: path.join(outDir, 'TC-AM-002-after-delete.png') }).catch(() => {});
            }
          } else {
            fails.push('取消后重新点击删除找不到删除按钮');
          }
        }
        await page.screenshot({ path: path.join(outDir, 'TC-AM-002-users.png') }).catch(() => {});
      } finally {
        // 若接口未实现导致用户残留，由全局 finally 统一从 DB 清理测试账号
      }
      record('TC-AM-002', fails.length === 0, fails.length ? fails.join('；') : '表格与卡片均有删除入口，取消不误删，确认删除后列表与接口均移除、后端真实删除', {});
    }

    // ------------------------------------------------------------------
    // TC-AM-003 用户管理 UI 编辑邮箱与角色
    // ------------------------------------------------------------------
    if (shouldRun('TC-AM-003')) {
      const fails = [];
      const check = (cond, msg) => { if (!cond) fails.push(msg); };
      const uEdit = `ame_${suffix}`.slice(0, 32);
      const origE = `${uEdit}@example.com`;
      const newE = `ame_new_${suffix}`.slice(0, 40) + '@example.com';
      const created = await createNormalUser(page, uEdit, origE, adminPassword);
      try {
        check(Boolean(created.user), '测试用户准备失败');
        await freshReloadManager(page);
        await navToSection(page, '用户管理');
        await setTableView(page, '表格');
        await page.locator('form[role="search"] input').first().fill(uEdit);
        await page.locator('form[role="search"]').getByRole('button', { name: '搜索', exact: true }).click();
        const row = await waitForUserRow(page, uEdit, 10000);
        check(Boolean(row), '表格中未找到测试用户');
        if (row) {
          const editBtn = await findUserEditButtonInContainer(row, uEdit);
          check(Boolean(editBtn), '表格行内未找到编辑用户入口按钮');
          if (editBtn) {
            await editBtn.click();
            const dlg = await findDialog(page);
            await dlg.waitFor({ state: 'visible', timeout: 6000 });
            await page.waitForTimeout(300);
            const dlgTitle = ((await dlg.locator('h1, h2, [data-slot="dialog-title"]').allInnerTexts()).join(' ') || (await dlg.innerText())).replace(/\s+/g, ' ').slice(0, 80);
            const emailInput = await findEmailInput(dlg);
            const roleSelect = await findSelectTrigger(dlg, '角色', 'edit-user-role', '角色');
            await page.screenshot({ path: path.join(outDir, 'TC-AM-003-edit-dialog.png') }).catch(() => {});

            check(Boolean(emailInput), `编辑弹窗（标题="${dlgTitle}"）内没有可编辑的「邮箱」输入框`);
            check(Boolean(roleSelect), `编辑弹窗（标题="${dlgTitle}"）内没有「角色」下拉选择控件`);

            if (emailInput && roleSelect) {
              await emailInput.fill(newE);
              await roleSelect.click();
              await page.getByRole('option', { name: '管理员', exact: true }).click();
              await page.waitForTimeout(200);
              const saveBtn = dlg.getByRole('button', { name: /^(保存|确认保存|确认修改|确认)$/ }).last();
              check((await saveBtn.count()) > 0, '编辑用户信息弹窗缺少保存按钮');
              if ((await saveBtn.count()) > 0) {
                await saveBtn.click();
                await dlg.waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
                await page.waitForTimeout(1200);
                const rowNow = await findUserRowLocator(page, uEdit);
                const rowText = rowNow ? (await rowNow.innerText()).replace(/\s+/g, ' ') : '';
                check(rowNow && rowText.includes(newE), `保存后列表邮箱未立即更新（实际行="${rowText}"）`);
                check(rowNow && rowText.includes('管理员'), `保存后列表角色未显示「管理员」（实际行="${rowText}"）`);

                await page.reload({ waitUntil: 'domcontentloaded' });
                await page.locator('nav[aria-label="管理后台菜单"]').first().waitFor({ state: 'visible', timeout: 20000 });
                await page.waitForTimeout(1200);
                const uApi = (await findUsersByKeyword(page, uEdit)).users.find((u) => u.username === uEdit);
                check(uApi && uApi.email === newE && uApi.role === 'admin', `刷新后接口持久化值不正确（实际 email=${uApi && uApi.email}, role=${uApi && uApi.role}）`);
                await page.screenshot({ path: path.join(outDir, 'TC-AM-003-after-save.png') }).catch(() => {});
              }
            } else {
              await dlg.getByRole('button', { name: /取消/ }).first().click().catch(() => {});
              await page.waitForTimeout(300);
            }
          }
        }
      } finally {
        // 测试用户由全局 finally 统一清理
      }
      record('TC-AM-003', fails.length === 0, fails.length ? fails.join('；') : '编辑对话框包含邮箱与角色控件，修改后列表即时更新且刷新后接口持久化正确', {});
    }

    // ------------------------------------------------------------------
    // TC-AM-004 搜索/重置加载不闪烁（骨架屏或保留内容 + loading 动画）
    // ------------------------------------------------------------------
    if (shouldRun('TC-AM-004')) {
      const fails = [];
      const check = (cond, msg) => { if (!cond) fails.push(msg); };
      await freshReloadManager(page);
      await navToSection(page, '用户管理');
      await setTableView(page, '表格');
      await page.waitForTimeout(1200);

      // 确保未过滤列表至少有若干行（若为空则补测试用户并刷新重进）
      let model0 = await getTableModel(page);
      const nonPlaceholderRows = model0.rows.filter((r) => !/^(加载中[.…]*|暂无匹配用户)$/.test(r.text));
      if (nonPlaceholderRows.length < 2) {
        await createNormalUser(page, `aml1_${suffix}`.slice(0, 32), `aml1_${suffix}@example.com`, adminPassword);
        await createNormalUser(page, `aml2_${suffix}`.slice(0, 32), `aml2_${suffix}@example.com`, adminPassword);
        await freshReloadManager(page);
        await navToSection(page, '用户管理');
        await setTableView(page, '表格');
        await page.waitForTimeout(1200);
      }

      let delayMs = 0;
      const routeHandler = async (route) => {
        const req = route.request();
        if (req.method() === 'GET' && /\/api\/v1\/admin\/users(\?|$)/.test(req.url()) && delayMs > 0) {
          await new Promise((r) => setTimeout(r, delayMs));
        }
        await route.continue();
      };
      await page.route('**/api/v1/admin/users**', routeHandler);

      const runLoadProbe = async (scenario, actionFn) => {
        await page.waitForTimeout(900);
        // 标记数据卡片外层容器（带边框圆角的祖先，替换内部 children 时该容器不卸载）
        const probeInit = await page.evaluate((mode) => {
          document.querySelectorAll('[data-am-probe]').forEach((el) => el.removeAttribute('data-am-probe'));
          const main = document.querySelector('[data-admin-shell] main');
          const anchor = mode === 'table' ? main && main.querySelector('table') : main && (main.querySelector('article') || main.querySelector('.grid'));
          if (!anchor) return { ok: false, initH: 0 };
          let el = anchor.parentElement;
          while (el && el !== main) {
            const cs = getComputedStyle(el);
            if (parseFloat(cs.borderTopWidth) > 0 && parseFloat(cs.borderTopLeftRadius) > 0) break;
            el = el.parentElement;
          }
          const probe = el || main;
          probe.setAttribute('data-am-probe', '1');
          const h0 = probe.getBoundingClientRect().height;
          const initCount = mode === 'table'
            ? Array.from(probe.querySelectorAll('tbody tr')).filter((tr) => !/^(加载中[.…]*|暂无匹配用户)$/.test((tr.innerText || '').trim())).length
            : probe.querySelectorAll('article').length;

          window.__amSamples = [];
          const start = performance.now();
          const tick = () => {
            const p = document.querySelector('[data-am-probe="1"]');
            const ph = p ? p.getBoundingClientRect().height : 0;
            const scope = p || main;
            const skel = scope.querySelectorAll('.animate-pulse, [data-slot="skeleton"], [data-skeleton]').length;
            const spin = Array.from(scope.querySelectorAll('.animate-spin, [role="status"]')).some((s) => s.getClientRects().length > 0);
            const busy = scope.getAttribute('aria-busy') === 'true' || Boolean(scope.querySelector('[aria-busy="true"]')) || spin;
            let trTotal = 0;
            let dataRows = 0;
            let singleTextPlaceholder = false;
            if (mode === 'table') {
              const trs = Array.from(scope.querySelectorAll('tbody tr'));
              trTotal = trs.length;
              dataRows = trs.filter((tr) => {
                const t = (tr.innerText || '').replace(/\s+/g, '');
                return t && !/^加载中[.…]*$/.test(t) && !/^暂无匹配用户$/.test(t);
              }).length;
              const onlyText = trs.length === 1 && /加载中/.test(trs[0].innerText || '') && skel === 0 && !spin;
              singleTextPlaceholder = onlyText;
            } else {
              const arts = Array.from(scope.querySelectorAll('article'));
              dataRows = arts.length;
              const pText = Array.from(scope.querySelectorAll('p')).map((p) => (p.innerText || '').replace(/\s+/g, ''));
              singleTextPlaceholder = arts.length === 0 && pText.some((t) => /^加载中[.…]*$/.test(t)) && skel === 0 && !spin;
            }
            window.__amSamples.push({
              dt: Number((performance.now() - start).toFixed(1)),
              h: Math.round(ph),
              skel,
              busy,
              trTotal,
              items: dataRows,
              singleTextPlaceholder,
              shellAlive: Boolean(document.querySelector('[data-admin-shell]')),
            });
          };
          window.__amProbeTimer = setInterval(tick, 40);
          tick();
          return { ok: true, initH: Math.round(h0), initCount };
        }, scenario.mode);

        delayMs = 700;
        const t0 = Date.now();
        await actionFn();
        // 补齐到点击后 700ms 延迟窗口结束（actionFn 的 click 本身可能耗时）
        const remain = 700 - (Date.now() - t0);
        if (remain > 0) await page.waitForTimeout(remain);
        await page.waitForTimeout(500);
        delayMs = 0;
        await page.waitForTimeout(600);

        const samples = await page.evaluate(() => {
          clearInterval(window.__amProbeTimer);
          const arr = window.__amSamples || [];
          window.__amSamples = [];
          return arr;
        });
        // 只评估请求在途加载窗口（排除点击前 ~80ms 预热帧与响应返回后的正常筛选结果渲染帧）
        const inFlight = samples.filter((s) => s.dt >= 80 && s.dt <= 660);
        const initH = probeInit.initH || 1;
        const minH = inFlight.length ? Math.min(...inFlight.map((s) => s.h)) : 0;
        const heightRatio = Number((minH / initH).toFixed(3));
        const placeholderFrames = inFlight.filter((s) => s.singleTextPlaceholder).length;
        const feedbackFrames = inFlight.filter((s) => (s.busy || s.skel >= 3) && !s.singleTextPlaceholder).length;
        const shellLost = samples.some((s) => !s.shellAlive);
        const ok =
          probeInit.ok &&
          inFlight.length >= 6 &&
          placeholderFrames === 0 &&
          feedbackFrames >= Math.max(4, Math.floor(inFlight.length * 0.6)) &&
          heightRatio >= 0.6 &&
          !shellLost;
        return {
          scenario: scenario.label,
          pass: ok,
          samples: samples.length,
          inFlightCount: inFlight.length,
          initH,
          minH,
          heightRatio,
          placeholderFrames,
          feedbackFrames,
          shellLost,
          sampleBrief: inFlight.filter((_, i) => i % 3 === 0).slice(0, 10),
        };
      };

      const scenarios = [];
      // 表格搜索
      scenarios.push(await runLoadProbe({ mode: 'table', label: '表格视图-搜索' }, async () => {
        await page.locator('form[role="search"] input').first().fill('admin');
        await page.locator('form[role="search"]').getByRole('button', { name: '搜索', exact: true }).click();
      }));
      const afterSearchModel = await getTableModel(page);
      const afterSearchDataRows = afterSearchModel.rows.filter((r) => !/^(加载中[.…]*|暂无匹配用户)$/.test(r.text));
      check(afterSearchDataRows.length === 0 || afterSearchDataRows.every((r) => r.text.toLowerCase().includes('admin')), '表格搜索 admin 完成后结果包含不匹配的用户行');

      // 表格重置
      scenarios.push(await runLoadProbe({ mode: 'table', label: '表格视图-重置' }, async () => {
        await page.locator('form[role="search"]').getByRole('button', { name: '重置', exact: true }).click();
      }));
      const kwAfterReset = await page.locator('form[role="search"] input').first().inputValue();
      check(kwAfterReset === '', `点击重置后关键词输入框未清空（实际="${kwAfterReset}"）`);

      // 卡片视图搜索与重置
      await setTableView(page, '卡片');
      scenarios.push(await runLoadProbe({ mode: 'cards', label: '卡片视图-搜索' }, async () => {
        await page.locator('form[role="search"] input').first().fill('admin');
        await page.locator('form[role="search"]').getByRole('button', { name: '搜索', exact: true }).click();
      }));
      scenarios.push(await runLoadProbe({ mode: 'cards', label: '卡片视图-重置' }, async () => {
        await page.locator('form[role="search"]').getByRole('button', { name: '重置', exact: true }).click();
      }));
      await setTableView(page, '表格');
      await page.unroute('**/api/v1/admin/users**', routeHandler);

      for (const s of scenarios) {
        check(
          s.pass,
          `${s.scenario} 不合规：最小高度比=${s.heightRatio}(initH=${s.initH},minH=${s.minH})，纯文本「加载中」替换占位帧数=${s.placeholderFrames}，有效骨架/loading反馈帧数=${s.feedbackFrames}，侧栏被卸载=${s.shellLost}`,
        );
      }
      await page.screenshot({ path: path.join(outDir, 'TC-AM-004-after-loading.png') }).catch(() => {});
      record('TC-AM-004', fails.length === 0, fails.length ? fails.join('；') : '表格/卡片的搜索与重置加载窗口内均无单行纯文本替换闪烁、高度稳定、具备骨架屏或局部 loading 反馈，且筛选/重置功能正确', { scenarios });
    }

    // ------------------------------------------------------------------
    // TC-AM-005 菜单管理名称与数量和实际导航一致、后端数据源
    // ------------------------------------------------------------------
    if (shouldRun('TC-AM-005')) {
      const fails = [];
      const check = (cond, msg) => { if (!cond) fails.push(msg); };
      await freshReloadManager(page);

      const sidebarLabels = await getSidebarLabels(page);
      await navToSection(page, '菜单管理');
      await setTableView(page, '表格');
      await page.waitForTimeout(800);

      const model = await getTableModel(page);
      const nameIdx = model.headers.findIndex((h) => h.includes('菜单名称'));
      const typeIdx = model.headers.findIndex((h) => h === '类型');
      const pathIdx = model.headers.findIndex((h) => h.includes('路由'));
      const statusIdx = model.headers.findIndex((h) => h === '状态');
      const allRowsParsed = model.rows
        .filter((r) => !/^(暂无匹配|加载中)/.test(r.text))
        .map((r) => ({
          name: (r.cells[nameIdx >= 0 ? nameIdx : 0] || '').replace(/^└\s*/, '').trim(),
          type: typeIdx >= 0 ? (r.cells[typeIdx] || '').trim() : '菜单',
          status: statusIdx >= 0 ? (r.cells[statusIdx] || '').trim() : '正常',
          path: pathIdx >= 0 ? (r.cells[pathIdx] || '').trim() : '',
        }))
        .filter((it) => it.name && it.type !== '按钮');
      const items = allRowsParsed.filter((it) => it.status !== '停用');
      const mgmtNames = items.map((it) => it.name);
      const allMgmtNames = allRowsParsed.map((it) => it.name);

      check(sidebarLabels.length >= 5, `左侧实际导航数量异常（读取到 ${sidebarLabels.length} 项：${sidebarLabels.join(',')}），拒绝空集假通过`);
      const sideSorted = [...sidebarLabels].sort().join('|');
      const mgmtSorted = [...mgmtNames].sort().join('|');
      check(
        sideSorted === mgmtSorted && mgmtNames.length === sidebarLabels.length,
        `菜单管理菜单名称/数量与左侧实际导航不符：左侧[${sidebarLabels.join('、')}]（${sidebarLabels.length}项） vs 菜单管理非按钮项[${mgmtNames.join('、')}]（${mgmtNames.length}项）`,
      );
      check(new Set(mgmtNames).size === mgmtNames.length, `菜单管理存在重复的顶级导航菜单名称：${mgmtNames.join('、')}`);

      const standardMenus = ['用户管理', '会议预定', '权限管理', '菜单管理', '会议历史', '系统管理'];
      const missingStd = standardMenus.filter((n) => !allMgmtNames.includes(n));
      check(missingStd.length === 0, `菜单管理列表缺少实际后台标准菜单：${missingStd.join('、')}（菜单管理全部非按钮项=${allMgmtNames.join('、')}）`);

      const routeExpect = { 用户管理: 'users', 会议预定: 'scheduled', 权限管理: 'permissions', 菜单管理: 'menus', 会议历史: 'history', 系统管理: 'settings' };
      for (const it of allRowsParsed) {
        if (routeExpect[it.name]) {
          check(it.path.toLowerCase().includes(routeExpect[it.name]), `菜单「${it.name}」路由地址「${it.path}」未指向对应后台模块标识 ${routeExpect[it.name]}`);
        }
      }

      // localStorage 伪造数据陷阱：不应覆盖后端真实菜单
      await page.evaluate(() => {
        localStorage.setItem('pnm.admin-menus.v1', JSON.stringify([
          { id: 'fake-am5', name: '伪造菜单AM5', path: '/fake-am5', type: '菜单', sort: 1, status: '正常' },
        ]));
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('nav[aria-label="管理后台菜单"]').first().waitFor({ state: 'visible', timeout: 20000 });
      await page.waitForTimeout(1200);
      const fakeInSidebar = (await getSidebarLabels(page)).some((t) => t.includes('伪造菜单AM5'));
      await navToSection(page, '菜单管理');
      await page.waitForTimeout(800);
      const mainText = await page.locator('[data-admin-shell] main').innerText();
      check(!mainText.includes('伪造菜单AM5'), '注入 localStorage 伪造菜单后菜单管理列表仍显示伪造项（说明仍被本地缓存/mock 驱动）');
      check(!fakeInSidebar, '注入 localStorage 伪造菜单后左侧导航显示了伪造菜单');
      await freshReloadManager(page);

      await page.screenshot({ path: path.join(outDir, 'TC-AM-005-menus-list.png') }).catch(() => {});
      record('TC-AM-005', fails.length === 0, fails.length ? fails.join('；') : `菜单管理与左侧导航均为 ${sidebarLabels.length} 项且名称/路由一一对应，localStorage 伪造数据不生效`, { sidebarLabels, mgmtItems: items });
    }

    // ------------------------------------------------------------------
    // TC-AM-006 菜单排序对左侧导航即时/持久生效
    // ------------------------------------------------------------------
    if (shouldRun('TC-AM-006')) {
      const fails = [];
      const check = (cond, msg) => { if (!cond) fails.push(msg); };
      let freshCtx = null;
      let origSort = null;
      let beforeOrder = [];
      let target = '';
      await freshReloadManager(page);
      await navToSection(page, '菜单管理');
      beforeOrder = await getSidebarLabels(page);
      // 选一个不在最后位置的菜单（优先会议历史/会议预定，且不选菜单管理本身）
      const candidates = ['会议历史', '会议预定', '权限管理'].filter((n) => beforeOrder.includes(n) && beforeOrder.indexOf(n) < beforeOrder.length - 1);
      target = candidates[0] || beforeOrder.find((n) => n !== '菜单管理' && beforeOrder.indexOf(n) < beforeOrder.length - 1) || '';
      try {
        check(Boolean(target) && beforeOrder.length >= 3, `左侧导航菜单数量不足（${beforeOrder.join('、')}），无法做有效排序移动测试`);
        if (target) {
          const rowsInfo = await getMenuRowsByName(page, target);
          origSort = rowsInfo.length ? rowsInfo[0].sort : 0;
          const model = await getTableModel(page);
          const sortIdx = model.headers.findIndex((h) => h === '排序');
          const maxSort = model.rows.reduce((acc, r) => Math.max(acc, Number((r.cells[sortIdx] || '').trim()) || 0), 0);
          const newSort = maxSort + 10;
          const expectedOrder = [...beforeOrder.filter((n) => n !== target), target];

          await editMenuSortViaDialog(page, target, { sort: newSort });

          // 菜单管理列表自身排序更新
          const updatedRows = await getMenuRowsByName(page, target);
          check(updatedRows.length === 1 && updatedRows[0].sort === newSort, `菜单管理中目标「${target}」排序值未更新为 ${newSort}（实际=${updatedRows.map((r) => r.sort).join(',')}）`);

          // 左侧导航即时顺序（无需手动刷新浏览器）
          await page.waitForTimeout(500);
          const afterOrder = await getSidebarLabels(page);
          check(
            JSON.stringify(afterOrder) === JSON.stringify(expectedOrder),
            `保存排序后左侧导航顺序未即时生效：实际[${afterOrder.join('、')}]，期望[${expectedOrder.join('、')}]`,
          );

          // 刷新后持久化
          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.locator('nav[aria-label="管理后台菜单"]').first().waitFor({ state: 'visible', timeout: 20000 });
          await page.waitForTimeout(1200);
          const reloadedOrder = await getSidebarLabels(page);
          check(
            JSON.stringify(reloadedOrder) === JSON.stringify(expectedOrder),
            `刷新页面后左侧导航顺序未保持新排序：实际[${reloadedOrder.join('、')}]，期望[${expectedOrder.join('、')}]`,
          );

          // 全新浏览器上下文（新 localStorage）验证后端持久化
          const fresh = await loginInFreshContext(browser, adminName, adminPassword);
          freshCtx = fresh.ctx;
          const freshOrder = await getSidebarLabels(fresh.page);
          check(
            JSON.stringify(freshOrder) === JSON.stringify(expectedOrder),
            `全新浏览器上下文登录后左侧导航顺序未保持新排序（疑似仅 localStorage 生效）：实际[${freshOrder.join('、')}]，期望[${expectedOrder.join('、')}]`,
          );
          await page.screenshot({ path: path.join(outDir, 'TC-AM-006-sorted-nav.png') }).catch(() => {});
        }
      } catch (e) {
        fails.push(`执行异常：${e.message}`);
      } finally {
        if (freshCtx) await freshCtx.close().catch(() => {});
        if (target && origSort !== null) {
          try {
            await freshReloadManager(page);
            await navToSection(page, '菜单管理');
            await editMenuSortViaDialog(page, target, { sort: origSort });
          } catch {
            await editMenuSortViaApiFallback(page, target, { sort: origSort });
          }
          await page.waitForTimeout(600);
          const restoredOrder = await getSidebarLabels(page).catch(() => []);
          if (beforeOrder.length && JSON.stringify(restoredOrder) !== JSON.stringify(beforeOrder)) {
            await editMenuSortViaApiFallback(page, target, { sort: origSort });
          }
        }
      }
      record('TC-AM-006', fails.length === 0, fails.length ? fails.join('；') : `将「${target}」排序值调大后左侧导航顺序即时移到最后，刷新与新浏览器上下文均保持一致，且测试后已恢复原排序`, { target, beforeOrder });
    }

    // ------------------------------------------------------------------
    // TC-AM-007 菜单停用/启用对左侧导航与筛选生效
    // ------------------------------------------------------------------
    if (shouldRun('TC-AM-007')) {
      const fails = [];
      const check = (cond, msg) => { if (!cond) fails.push(msg); };
      let freshCtx = null;
      let target = '';
      let origSort = null;
      await freshReloadManager(page);
      await navToSection(page, '菜单管理');
      const beforeOrder = await getSidebarLabels(page);
      target = ['会议历史', '会议预定', '权限管理'].find((n) => beforeOrder.includes(n)) || '';
      try {
        check(Boolean(target), '未找到可用于停用测试的安全菜单（会议历史/会议预定/权限管理）');
        if (target) {
          const rowsInfo = await getMenuRowsByName(page, target);
          origSort = rowsInfo.length ? rowsInfo[0].sort : 0;

          // A. 停用
          await editMenuSortViaDialog(page, target, { status: '停用' });
          const disabledRows = await getMenuRowsByName(page, target);
          check(disabledRows.length === 1 && disabledRows[0].status === '停用', `保存停用后菜单管理列表中「${target}」状态不是「停用」（实际=${disabledRows.map((r) => r.status).join(',')}）`);
          const sideDisabled = await getSidebarLabels(page);
          check(!sideDisabled.includes(target), `菜单「${target}」停用后左侧导航仍然显示该菜单：左侧=${sideDisabled.join('、')}`);

          // 状态筛选功能
          const statusFilter = page.locator('button[aria-label="菜单状态"]').first();
          if ((await statusFilter.count()) > 0) {
            await statusFilter.click();
            await page.getByRole('option', { name: '停用', exact: true }).click();
            await page.locator('form[role="search"]').getByRole('button', { name: '搜索', exact: true }).click();
            await page.waitForTimeout(700);
            const mFilter = await getTableModel(page);
            const statusIdx = mFilter.headers.findIndex((h) => h === '状态');
            const nonEmpty = mFilter.rows.filter((r) => !/^(暂无匹配|加载中)/.test(r.text));
            check(nonEmpty.length > 0 && nonEmpty.every((r) => (r.cells[statusIdx] || '').trim() === '停用'), '按状态「停用」搜索后表格中出现了非停用状态的菜单');
            await page.locator('form[role="search"]').getByRole('button', { name: '重置', exact: true }).click();
            await page.waitForTimeout(600);
          } else {
            fails.push('菜单管理缺少状态筛选控件 button[aria-label="菜单状态"]');
          }

          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.locator('nav[aria-label="管理后台菜单"]').first().waitFor({ state: 'visible', timeout: 20000 });
          await page.waitForTimeout(1200);
          const sideAfterReload = await getSidebarLabels(page);
          check(!sideAfterReload.includes(target), `刷新页面后停用菜单「${target}」又出现在左侧导航中`);

          const fresh = await loginInFreshContext(browser, adminName, adminPassword);
          freshCtx = fresh.ctx;
          const freshSide = await getSidebarLabels(fresh.page);
          check(!freshSide.includes(target), `全新浏览器上下文登录后停用菜单「${target}」仍显示在左侧导航`);
          await freshCtx.close().catch(() => {});
          freshCtx = null;
          await page.screenshot({ path: path.join(outDir, 'TC-AM-007-disabled-nav.png') }).catch(() => {});

          // B. 重新启用
          await navToSection(page, '菜单管理');
          await editMenuSortViaDialog(page, target, { status: '正常' });
          const sideEnabled = await getSidebarLabels(page);
          check(sideEnabled.includes(target), `菜单「${target}」重新启用（正常）后左侧导航未恢复显示该菜单`);
        }
      } catch (e) {
        fails.push(`执行异常：${e.message}`);
      } finally {
        if (freshCtx) await freshCtx.close().catch(() => {});
        if (target) {
          try {
            await freshReloadManager(page);
            await navToSection(page, '菜单管理');
            const cur = await getMenuRowsByName(page, target);
            if (!cur.length || cur[0].status !== '正常') await editMenuSortViaDialog(page, target, { status: '正常' });
            if (origSort !== null) {
              const cur2 = await getMenuRowsByName(page, target);
              if (cur2.length && cur2[0].sort !== origSort) await editMenuSortViaDialog(page, target, { sort: origSort });
            }
          } catch {
            await editMenuSortViaApiFallback(page, target, { status: '正常', ...(origSort !== null ? { sort: origSort } : {}) });
          }
          const resetBtn = page.locator('form[role="search"]').getByRole('button', { name: '重置', exact: true });
          if (await resetBtn.count()) await resetBtn.click().catch(() => {});
        }
      }
      record('TC-AM-007', fails.length === 0, fails.length ? fails.join('；') : `菜单「${target}」停用后左侧导航即时隐藏（刷新与新浏览器上下文一致），状态筛选/重置正确，恢复「正常」后左侧导航恢复显示`, { target });
    }

    // ------------------------------------------------------------------
    // TC-AM-008 外观主题与左下主题切换双向同步
    // ------------------------------------------------------------------
    if (shouldRun('TC-AM-008')) {
      const fails = [];
      const check = (cond, msg) => { if (!cond) fails.push(msg); };
      let initialTheme = null;
      const describeState = (s) => `htmlDark=${s.htmlDark}, 卡片选中=${s.cardTheme}, 左下aria=${s.toggleAria}(推导当前=${s.toggleTheme}), localStorage=${s.localTheme}`;

      try {
        await navToSection(page, '系统管理');
        await page.locator('[data-admin-shell] main button').filter({ hasText: '浅色主题' }).first().waitFor({ state: 'visible', timeout: 15000 });
        await page.waitForTimeout(600);
        const s0 = await readThemeState(page);
        initialTheme = s0.htmlDark ? 'dark' : 'light';

        // 从浅色起点
        await clickCardTheme(page, '浅色主题');
        let s = await readThemeState(page);
        check(themeConsistent(s, 'light'), `初始切浅色后三方不一致：${describeState(s)}`);

        // 方向 A1：外观主题卡片 → 左下主题切换
        await clickCardTheme(page, '深色主题');
        s = await readThemeState(page);
        check(themeConsistent(s, 'dark'), `点击外观主题「深色主题」后三方未同步（页面dark/卡片/左下按钮）：${describeState(s)}`);

        // 方向 A2：切回浅色
        await clickCardTheme(page, '浅色主题');
        s = await readThemeState(page);
        check(themeConsistent(s, 'light'), `点击外观主题「浅色主题」后三方未同步：${describeState(s)}`);

        // 方向 B1：左下主题切换 → 外观主题卡片
        await clickBottomThemeToggle(page, '切换为深色主题');
        s = await readThemeState(page);
        check(themeConsistent(s, 'dark'), `点击左下「切换为深色主题」后外观主题卡片未同步选中深色（三方不一致）：${describeState(s)}`);

        // 方向 B2：左下再切回浅色
        await clickBottomThemeToggle(page, '切换为浅色主题');
        s = await readThemeState(page);
        check(themeConsistent(s, 'light'), `点击左下「切换为浅色主题」后外观主题卡片未同步选中浅色：${describeState(s)}`);

        // 持久化一致性：从左下切到深色后刷新页面，三方仍一致
        await clickBottomThemeToggle(page, '切换为深色主题');
        await reloadSystemSettings(page);
        s = await readThemeState(page);
        check(themeConsistent(s, 'dark'), `用左下主题按钮切到深色并刷新页面后三方不一致（如卡片显示后端旧值、页面显示本地新值的分裂）：${describeState(s)}`);

        // 从左下切回浅色后刷新
        await clickBottomThemeToggle(page, '切换为浅色主题');
        await reloadSystemSettings(page);
        s = await readThemeState(page);
        check(themeConsistent(s, 'light'), `用左下主题按钮切回浅色并刷新页面后三方不一致：${describeState(s)}`);

        await page.screenshot({ path: path.join(outDir, 'TC-AM-008-theme-sync.png') }).catch(() => {});
      } catch (e) {
        fails.push(`执行异常：${e.message}`);
      } finally {
        if (initialTheme) {
          try {
            await api(page, 'PUT', '/api/v1/admin/system-settings/theme', { theme: initialTheme }).catch(() => {});
            await page.evaluate((t) => {
              localStorage.setItem('pnm_portal_theme', t);
              document.documentElement.classList.toggle('dark', t === 'dark');
              document.body.classList.toggle('dark', t === 'dark');
              window.dispatchEvent(new Event('portal-theme-change'));
            }, initialTheme);
            await reloadSystemSettings(page).catch(() => {});
          } catch {
            // 忽略恢复阶段非致命异常
          }
        }
      }
      record('TC-AM-008', fails.length === 0, fails.length ? fails.join('；') : '外观主题卡片与左下主题按钮双向即时同步（html.dark/卡片选中态/左下 aria-label 一致），刷新后仍保持一致，且已恢复原主题', {});
    }

    // ------------------------------------------------------------------
    // TC-AM-009 管理后台所有列表页点击搜索/重置不抖动
    // ------------------------------------------------------------------
    if (shouldRun('TC-AM-009')) {
      const fails = [];
      const check = (cond, msg) => { if (!cond) fails.push(msg); };
      const summaries = {};
      try {
        // 造数：为当前临时管理员创建 2 条预定会议并取消 1 条，令预定/历史列表非空
        const suffix9 = `am9_${Date.now().toString(36).slice(-5)}`;
        for (let i = 0; i < 2; i++) {
          const r = await api(page, 'POST', '/api/v1/meetings/schedule', {
            title: `${suffix9}_${i}`,
            start_time: new Date(Date.now() + (30 + i * 10) * 60000).toISOString(),
            duration_minutes: 30,
          });
          if (r.status !== 200 || !r.data?.meeting?.id) {
            fails.push(`准备后台列表测试数据失败（预定会议 HTTP ${r.status}）`);
          } else if (i === 1) {
            await api(page, 'DELETE', `/api/v1/meetings/scheduled/${r.data.meeting.id}`);
          }
        }
        // 给后台列表 GET 请求注入延迟，使加载态可被稳定观测
        const delayHandler = async (route) => {
          if (route.request().method() === 'GET') await page.waitForTimeout(650);
          await route.continue();
        };
        await page.route('**/api/v1/admin/**', delayHandler);
        await page.route('**/api/v1/meetings/**', delayHandler);

        const sections = ['用户管理', '会议预定', '权限管理', '菜单管理', '会议历史'];
        for (const sec of sections) {
          await navToSection(page, sec);
          await page.locator('form[role="search"]').first().waitFor({ state: 'visible', timeout: 15000 });
          await page.waitForTimeout(1300);
          const readState = () => page.evaluate(() => {
            const main = document.querySelector('[data-admin-shell] main') || document.querySelector('main');
            const card = main?.querySelector('section');
            const filterBar = document.querySelector('form[role="search"]');
            const rect = (el) => {
              if (!el) return null;
              const b = el.getBoundingClientRect();
              return { top: Math.round(b.top), height: Math.round(b.height), bottom: Math.round(b.bottom) };
            };
            const mainText = (main?.innerText || '').replace(/\s+/g, ' ').trim();
            return {
              scrollY: Math.round(window.scrollY),
              card: rect(card),
              filterBar: rect(filterBar),
              mainTextStart: mainText.slice(0, 60),
              loadingReplace: /^加载中/.test(mainText) || /(^|\s)加载中…(\s|$)/.test(mainText.slice(0, 80)),
              rowCount: main ? main.querySelectorAll('tbody tr, article').length : 0,
            };
          });
          const before = await readState();
          const probeClick = async () => {
            const samples = [];
            const btn = page.locator('form[role="search"]').getByRole('button', { name: /^(搜索|重置)$/ }).filter({ hasText: /^(搜索|重置)$/ });
            const sampleOnce = async () => {
              const s = await readState();
              samples.push(s);
              return s;
            };
            return { samples, ...(await (async () => {
              return { btnCount: await btn.count() };
            })()) };
          };
          const runProbe = async (label) => {
            const target = page.locator('form[role="search"]').getByRole('button', { name: label, exact: true }).first();
            if (!(await target.count())) {
              fails.push(`${sec}：筛选栏缺少「${label}」按钮`);
              return null;
            }
            await target.click({ noWaitAfter: true }).catch(() => {});
            const samples = [];
            for (let i = 0; i < 12; i++) {
              samples.push(await readState());
              await page.waitForTimeout(80);
            }
            await page.waitForTimeout(1100);
            const after = await readState();
            return { samples, after };
          };
          const searchRes = await runProbe('搜索');
          const resetRes = await runProbe('重置');
          const judge = (label, res) => {
            if (!res) return;
            const heights = res.samples.map((s) => s.card?.height ?? -1).filter((h) => h >= 0);
            const fbarTops = res.samples.map((s) => s.filterBar?.top ?? -1).filter((t) => t >= 0);
            const scrollYs = [...new Set(res.samples.map((s) => s.scrollY))];
            const minH = Math.min(...heights, before.card?.height ?? 0);
            const maxFb = Math.max(...fbarTops, before.filterBar?.top ?? 0);
            const minFb = Math.min(...fbarTops, before.filterBar?.top ?? 0);
            const loadingReplace = res.samples.some((s) => s.loadingReplace);
            const zeroRows = before.rowCount > 0 && res.samples.some((s) => s.rowCount === 0);
            if (before.card && minH < before.card.height - 24) {
              fails.push(`${sec}：点击「${label}」时数据卡片高度塌缩跳动（${before.card.height}px→${minH}px，差 ${before.card.height - minH}px；加载期间不得把列表整块替换为「加载中」占位）`);
            }
            if (loadingReplace || zeroRows) {
              fails.push(`${sec}：点击「${label}」时加载中整块替换原列表内容（loadingReplace=${loadingReplace}, rowCount 从 ${before.rowCount} 变为 0=${zeroRows}）`);
            }
            if (maxFb - minFb > 2) fails.push(`${sec}：点击「${label}」时筛选栏位置跳动（top 变动 ${maxFb - minFb}px）`);
            if (scrollYs.length > 1) fails.push(`${sec}：点击「${label}」时页面滚动位置跳动（scrollY=${JSON.stringify(scrollYs)}）`);
          };
          judge('搜索', searchRes);
          judge('重置', resetRes);
          summaries[sec] = {
            before: { card: before.card, filterBar: before.filterBar, rowCount: before.rowCount },
            searchHeights: searchRes?.samples.map((s) => s.card?.height) || [],
            resetHeights: resetRes?.samples.map((s) => s.card?.height) || [],
            searchLoadingReplace: searchRes?.samples.some((s) => s.loadingReplace) || false,
            resetLoadingReplace: resetRes?.samples.some((s) => s.loadingReplace) || false,
          };
        }
        await page.unroute('**/api/v1/admin/**', delayHandler).catch(() => {});
        await page.unroute('**/api/v1/meetings/**', delayHandler).catch(() => {});
        await page.screenshot({ path: path.join(outDir, 'TC-AM-009-manager-search-stable.png') }).catch(() => {});
      } catch (e) {
        fails.push(`执行异常：${e.message}`);
      }
      record(
        'TC-AM-009',
        fails.length === 0,
        fails.length
          ? fails.join('；')
          : '管理后台 5 个列表页（用户/预定/权限/菜单/历史）点击搜索与重置时数据卡片高度与顶部稳定，无加载中整块替换、无页面滚动跳动',
        { summaries },
      );
    }

    // ------------------------------------------------------------------
    // TC-AM-010 系统管理·会议纪要服务方案：字段自动保存 + 点击方案名称切换
    // ------------------------------------------------------------------
    if (shouldRun('TC-AM-010')) {
      const fails = [];
      const check = (cond, msg) => { if (!cond) fails.push(msg); };
      const diag = {};
      let snapshotRaw = null;
      const escSql = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const onReq = (req) => {
        if (req.method() === 'PUT' && req.url().includes('/meeting-notes')) diag.putCount = (diag.putCount || 0) + 1;
      };
      try {
        snapshotRaw = runDbSql("SELECT meeting_notes_config FROM pnm_system_settings WHERE id=1;").trim();
        const basePut = await api(page, 'PUT', '/api/v1/admin/system-settings/meeting-notes', { enabled: true, provider: 'bailian' });
        check(basePut.status === 200 && basePut.data?.success === true, `初始化会议纪要配置失败（PUT meeting-notes HTTP ${basePut.status}）`);
        await reloadSystemSettings(page);
        await page.getByText('会议纪要服务方案', { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 });
        const mainText0 = ((await page.locator('[data-admin-shell] main').innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
        check(
          mainText0.includes('点击方案名称即时切换') &&
            mainText0.includes('修改字段停止输入后自动保存') &&
            mainText0.includes('失焦/回车立即保存') &&
            mainText0.includes('失败在字段下方提示'),
          `会议纪要服务方案副说明未按 UI-20261226-04 更新（应为「点击方案名称即时切换；修改字段停止输入后自动保存（失焦/回车立即保存），失败在字段下方提示。」；当前 main 文本前缀=${JSON.stringify(mainText0.slice(0, 160))}）`,
        );
        const blSection = page.locator('section').filter({ has: page.locator('#bailian-heading') }).first();
        const mpSection = page.locator('section').filter({ has: page.locator('#management-platform-heading') }).first();
        const blText0 = ((await blSection.innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
        const mpText0 = ((await mpSection.innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
        check(
          blText0.includes('已保存') && mpText0.includes('已保存'),
          `两套方案卡片初始应显示「已保存」状态（百炼=${blText0.includes('已保存')}, 会管=${mpText0.includes('已保存')}）`,
        );
        const getNotes = async () => {
          const r = await api(page, 'GET', '/api/v1/admin/system-settings');
          return r.data?.meetingNotes || null;
        };
        const n0 = await getNotes();
        check(n0?.enabled === true, `测试基线 enabled=${n0?.enabled}（应为 true）`);
        const mpUrlOrig = n0?.configs?.['management-platform']?.platformUrl || '';
        const newUrl = mpUrlOrig + (mpUrlOrig.includes('?') ? '&' : '?') + 'autosave=1';

        // 1) 修改字段后（不失焦、不回车）自动保存
        const mpInput = page.locator('#management-platformUrl');
        await mpInput.waitFor({ state: 'visible', timeout: 10000 });
        const slowPut = async (route) => {
          if (route.request().method() === 'PUT') await new Promise((resolve) => setTimeout(resolve, 500));
          await route.continue();
        };
        await page.route('**/api/v1/admin/system-settings/meeting-notes', slowPut);
        page.on('request', onReq);
        await mpInput.click();
        await mpInput.fill(newUrl);
        let sawSaving = false;
        const tSaving = Date.now();
        while (Date.now() - tSaving < 3500) {
          await page.waitForTimeout(120);
          const t = ((await mpSection.innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
          if (t.includes('保存中…') || t.includes('保存中...')) {
            sawSaving = true;
            break;
          }
        }
        let autoSaved = false;
        let lastNotes = null;
        const tAuto = Date.now();
        while (Date.now() - tAuto < 4500) {
          await page.waitForTimeout(350);
          lastNotes = await getNotes();
          if (lastNotes?.configs?.['management-platform']?.platformUrl === newUrl) {
            autoSaved = true;
            break;
          }
        }
        const autoMs = Date.now() - tAuto;
        check(
          autoSaved,
          `修改字段后停留在输入框未失焦时未自动保存（等待 4.5s 后 platformUrl 仍为旧值，期间 PUT 次数=${diag.putCount || 0}；应输入停止后自动持久化，无需失焦/回车/保存按钮）`,
        );
        check(sawSaving, '字段自动保存过程中未显示「保存中…」状态（UI-20261226-04 状态 chip）');
        let savedChipOk = false;
        if (autoSaved) {
          const tChip = Date.now();
          while (Date.now() - tChip < 2500) {
            const t = ((await mpSection.innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
            if (t.includes('已保存') && !/保存中(…|\.\.\.)/.test(t)) { savedChipOk = true; break; }
            await page.waitForTimeout(150);
          }
        }
        check(savedChipOk, '字段自动保存成功后状态未恢复为「已保存」');
        await page.unroute('**/api/v1/admin/system-settings/meeting-notes', slowPut).catch(() => {});
        if (autoSaved) check(lastNotes?.enabled === true, `自动保存字段后会议纪要总开关 enabled 变为 ${lastNotes?.enabled}（应保持 true）`);
        diag.autoSave = { autoSaved, autoMs, putCount: diag.putCount || 0, enabled: lastNotes?.enabled, sawSaving, savedChipOk };
        await mpInput.blur().catch(() => {});
        await page.waitForTimeout(500);

        // 2) 点击方案名称切换（会管服务 ↔ 阿里百炼），不得误关会议纪要总开关
        const mpButton = page.locator('#management-platform-heading').locator('xpath=ancestor::button[1]');
        check((await mpButton.count()) > 0, '缺少「会管服务」方案名称切换按钮');
        await mpButton.click();
        let switched = false;
        let nSwitch = null;
        const tSwitch = Date.now();
        while (Date.now() - tSwitch < 4000) {
          await page.waitForTimeout(300);
          nSwitch = await getNotes();
          if (nSwitch?.provider === 'management-platform') { switched = true; break; }
        }
        check(switched, `点击方案名称「会管服务」后 4s 内 provider 未切换为 management-platform（实际=${nSwitch?.provider}）`);
        check(
          nSwitch?.enabled === true,
          `点击方案名称切换到会管服务后 enabled=${nSwitch?.enabled}（应保持 true；当前保存 provider 时未传 enabled 被后端置 false，导致会议纪要功能不可用）`,
        );
        const mpSectionText = await page.locator('section').filter({ has: page.locator('#management-platform-heading') }).first().innerText().catch(() => '');
        check(mpSectionText.includes('当前方案'), `切换后会管服务卡片未显示「当前方案」选中标识（卡片文本=${JSON.stringify(mpSectionText.slice(0, 80))}）`);
        const blButton = page.locator('#bailian-heading').locator('xpath=ancestor::button[1]');
        await blButton.click();
        let back = false;
        let nBack = null;
        const tBack = Date.now();
        while (Date.now() - tBack < 4000) {
          await page.waitForTimeout(300);
          nBack = await getNotes();
          if (nBack?.provider === 'bailian') { back = true; break; }
        }
        check(back, `点击方案名称「阿里百炼」后 4s 内 provider 未切回 bailian（实际=${nBack?.provider}）`);
        check(nBack?.enabled === true, `切回阿里百炼后 enabled=${nBack?.enabled}（应保持 true）`);
        check(
          nBack?.configs?.['management-platform']?.platformUrl === newUrl,
          '切换方案后会管服务已保存的 platformUrl 未保留（两方案配置应独立保存）',
        );
        diag.switch = { switched, back, enabledAfterSwitch: nSwitch?.enabled, enabledAfterBack: nBack?.enabled };

        // 3) 后端局部更新契约：只传 provider / config 时不得清除 enabled 与其他配置
        const p1 = await api(page, 'PUT', '/api/v1/admin/system-settings/meeting-notes', { provider: 'management-platform' });
        const n1 = await getNotes();
        check(p1.status === 200 && n1?.provider === 'management-platform', `PUT {provider:"management-platform"} 未切换 provider（HTTP ${p1.status}, provider=${n1?.provider}）`);
        check(
          n1?.enabled === true,
          `PUT /meeting-notes 仅传 {provider:"management-platform"}（未传 enabled）后 enabled=${n1?.enabled}（局部更新应保留 true，不能把省略的 enabled 当成 false）`,
        );
        const newMinutesUrl = (n1?.configs?.['management-platform']?.minutesUrl || '') + 'autosave=1';
        const p2 = await api(page, 'PUT', '/api/v1/admin/system-settings/meeting-notes', {
          configProvider: 'management-platform',
          config: { minutesUrl: newMinutesUrl },
        });
        const n2 = await getNotes();
        check(p2.status === 200 && n2?.configs?.['management-platform']?.minutesUrl === newMinutesUrl, 'PUT 仅更新会管服务 minutesUrl 未持久化');
        check(
          n2?.enabled === true,
          `PUT /meeting-notes 仅传方案配置（未传 enabled）后 enabled=${n2?.enabled}（局部更新应保留 true）`,
        );
        check(
          n2?.provider === 'management-platform' && n2?.configs?.bailian?.workspaceId === n0?.configs?.bailian?.workspaceId,
          '仅更新会管服务配置时不应改变当前 provider 或另一方案（百炼）配置',
        );
        const p3 = await api(page, 'PUT', '/api/v1/admin/system-settings/meeting-notes', { enabled: false });
        const n3 = await getNotes();
        check(p3.status === 200 && n3?.enabled === false, `显式 PUT {enabled:false} 应关闭会议纪要总开关（实际 enabled=${n3?.enabled}）`);
        const p4 = await api(page, 'PUT', '/api/v1/admin/system-settings/meeting-notes', { enabled: true });
        const n4 = await getNotes();
        check(p4.status === 200 && n4?.enabled === true, `显式 PUT {enabled:true} 应重新开启会议纪要总开关（实际 enabled=${n4?.enabled}）`);
        diag.partialApi = {
          providerOnlyEnabled: n1?.enabled,
          configOnlyEnabled: n2?.enabled,
          explicitFalseEnabled: n3?.enabled,
          explicitTrueEnabled: n4?.enabled,
        };

        // 4) 修改字段后立即点击方案名称：原方案草稿应自动保存 + 切换成功 + enabled 保持 true
        await api(page, 'PUT', '/api/v1/admin/system-settings/meeting-notes', { enabled: true, provider: 'bailian' });
        await reloadSystemSettings(page);
        const blWorkspace = page.locator('#bailian-workspaceId');
        const ws0 = (await getNotes())?.configs?.bailian?.workspaceId || '';
        const ws1 = `${ws0}autosave`;
        await blWorkspace.fill(ws1);
        await page.locator('#management-platform-heading').locator('xpath=ancestor::button[1]').click();
        let nFinal = null;
        const tFinal = Date.now();
        while (Date.now() - tFinal < 5000) {
          await page.waitForTimeout(350);
          nFinal = await getNotes();
          if (nFinal?.provider === 'management-platform' && nFinal?.configs?.bailian?.workspaceId === ws1) break;
        }
        check(nFinal?.provider === 'management-platform', `修改百炼字段后点击「会管服务」，provider 未切换（实际=${nFinal?.provider}）`);
        check(
          nFinal?.configs?.bailian?.workspaceId === ws1,
          '修改百炼字段后直接点击方案名称，未自动保存原方案字段（草稿应保存后再切换，刷新不丢失）',
        );
        check(nFinal?.enabled === true, `修改字段并切换方案后 enabled=${nFinal?.enabled}（应保持 true）`);
        diag.editThenSwitch = {
          provider: nFinal?.provider,
          enabled: nFinal?.enabled,
          workspaceSaved: nFinal?.configs?.bailian?.workspaceId === ws1,
        };
        await page.screenshot({ path: path.join(outDir, 'TC-AM-010-settings-autosave.png') }).catch(() => {});
      } catch (e) {
        fails.push(`执行异常：${e.message}`);
      } finally {
        page.off('request', onReq);
        try {
          await page.waitForTimeout(500);
          if (snapshotRaw) {
            runDbSql(`UPDATE pnm_system_settings SET meeting_notes_config='${escSql(snapshotRaw)}' WHERE id=1;`);
          }
        } catch (e) {
          fails.push(`恢复会议纪要配置异常：${e.message}`);
        }
      }
      record(
        'TC-AM-010',
        fails.length === 0,
        fails.length
          ? fails.join('；')
          : '系统管理·会议纪要服务方案：修改字段后自动保存（无需失焦/回车）、点击方案名称即时切换且 enabled 保持 true、两方案配置独立保留；后端局部更新（provider/config 省略 enabled）不清除 enabled',
        diag,
      );
    }
  } finally {
    // 清理全部测试期间创建的账号（精确按用户名白名单，绝不动已有用户）
    try {
      // 先尽力用接口删除非管理员测试账号（若接口已上线）；失败则由 DB 兜底清理
      const remaining = [...trackedUsernames];
      if (remaining.length) cleanupTrackedUsersInDb();
    } catch (err) {
      console.error(redact(`测试账号 DB 兜底清理失败: ${String(err.message || err).split('\n')[0]}`));
    }
    if (ctx) await ctx.close().catch(() => {});
    await browser.close().catch(() => {});
    writeResults({ certErrors });
  }

  const ran = onlyCase ? results.filter((r) => r.id === onlyCase) : results;
  console.log('\n==================== AM 用例汇总 ====================');
  for (const r of ran) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.id}  ${r.name}`);
  console.log(`通过 ${ran.filter((r) => r.pass).length} / ${ran.length}，失败 ${ran.filter((r) => !r.pass).length}，证据目录: ${outDir}`);
  process.exit(ran.length > 0 && ran.every((r) => r.pass) ? 0 : 1);
}

main().catch((err) => {
  console.error(redact(`AM 回归脚本异常终止: ${err && err.stack ? err.stack : err}`));
  try {
    writeResults({ fatalError: String(err && err.message ? err.message : err) });
  } catch {
    // ignore
  }
  process.exit(1);
});
