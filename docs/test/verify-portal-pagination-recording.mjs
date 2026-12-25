#!/usr/bin/env node
/**
 * 门户首页布局/分页/超时自动结束/历史操作与管理后台分页查询黑盒验收（TC-PM-001 ~ TC-PM-008）
 * 来源：2026-12-25 用户测试反馈（#/home 5 项 + #/manager 分页查询问题，主人要求三方同步变更）。
 *
 * 用法（仓库根目录执行）：
 *   node docs/test/verify-portal-pagination-recording.mjs                        # 全量 8 条
 *   node docs/test/verify-portal-pagination-recording.mjs --case TC-PM-002       # 单跑指定用例
 *   node docs/test/verify-portal-pagination-recording.mjs --out-dir <目录>       # 指定证据目录
 *
 * 安全与边界：
 *  - 仅访问本地 deploy/dev（默认 https://lan-meet.whclaw.top 与 http://127.0.0.1:18080，拒绝非本地）；
 *  - 临时测试用户（pmu_* / pm7u_*）与测试 room_id 全部登记白名单，finally 精确结束测试房、删测试预定/历史行、删测试录制行与文件（含 sidecar）、删测试账号；
 *  - 绝不触碰 admin/zhonglei 等非本次创建的会议、预定与录制；不在日志或 JSON 输出 token/密码/host_key/密钥。
 */
import { createHmac, randomUUID } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');
const envFile = {};
for (const line of (await readFile(path.join(repoRoot, 'deploy/dev/.env'), 'utf8')).split(/\r?\n/)) {
  const m = line.match(/^([A-Za-z0-9_]+)=(.*)$/);
  if (m) envFile[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
}

const defaultDomain = envFile.DEV_PUBLIC_DOMAIN || 'lan-meet.whclaw.top';
const webBaseUrl = (process.env.PNM_WEB_URL || `https://${defaultDomain}`).replace(/\/$/, '');
const apiDirectUrl = 'http://127.0.0.1:18080';
const hostname = new URL(webBaseUrl).hostname;
const isLocalHost =
  ['localhost', '127.0.0.1', '::1'].includes(hostname) ||
  hostname === defaultDomain ||
  /\.(local|lan|internal)$/.test(hostname) ||
  /^192\.168\./.test(hostname) ||
  /^10\./.test(hostname) ||
  /^172\.(1[6-9]|2\d|3[01])\./.test(hostname);
if (!isLocalHost) {
  console.error(`拒绝在非本地地址执行测试: ${webBaseUrl}`);
  process.exit(2);
}

process.env.PNM_BASE_URL = webBaseUrl;
process.env.PLAYWRIGHT_BROWSERS_PATH = '0';
for (const k of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy']) {
  delete process.env[k];
}

const CASE_IDS = ['TC-PM-001', 'TC-PM-002', 'TC-PM-003', 'TC-PM-004', 'TC-PM-005', 'TC-PM-006', 'TC-PM-007', 'TC-PM-008'];
const CASE_NAMES = {
  'TC-PM-001': '#/home 左侧退出图标栏与「我的会议」区域固定不随右侧滚动',
  'TC-PM-002': '#/home「预定会议」10 条内不出分页栏、超过 10 条分页且走后端分页',
  'TC-PM-003': '#/home「会议历史」10 条阈值分页与后端 scheduled/history 分页契约',
  'TC-PM-004': '超过预定结束时间自动结束会议（有人在会也结束），未到期不误结束',
  'TC-PM-005': '历史「下载会议录像」图标按钮闭环（本人预定/快速会议有录制可下、越权拒绝）',
  'TC-PM-006': '历史「查看纪要」改为图标按钮且 tooltip 为「查看会议纪要」并可打开详情',
  'TC-PM-007': '/#/manager 用户管理分页与邮箱跨页查询、重置联动修复',
  'TC-PM-008': '/#/manager 预定/历史/权限/菜单各分页页的分页与搜索联动修复',
};

const argv = process.argv.slice(2);
const caseIdx = argv.indexOf('--case');
const onlyCase = caseIdx >= 0 ? argv[caseIdx + 1] : null;
if (onlyCase && !CASE_IDS.includes(onlyCase)) {
  console.error(`未知用例 ${onlyCase}`);
  process.exit(2);
}
const outIdx = argv.indexOf('--out-dir');
const outDir = path.resolve(repoRoot, outIdx >= 0 ? argv[outIdx + 1] : 'artifacts/test-reports/pm-latest');
fs.mkdirSync(outDir, { recursive: true });

function redact(s) {
  let out = String(s);
  for (const k of ['MARIADB_ROOT_PASSWORD', 'PNM_API_SECRET']) {
    const v = envFile[k];
    if (v && v.length >= 8) out = out.split(v).join('<redacted>');
  }
  return out
    .replace(/access_token=[^\s"'&)#]+/g, 'access_token=<redacted>')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>')
    .replace(/pmu_pwd[A-Za-z0-9!_-]+/g, '<redacted-pwd>');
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
  const ordered = onlyCase ? list : CASE_IDS.map((id) => list.find((r) => r.id === id)).filter(Boolean);
  fs.writeFileSync(
    path.join(outDir, 'pm-results.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        webBaseUrl,
        total: ordered.length,
        passed: ordered.filter((r) => r.pass).length,
        failed: ordered.filter((r) => !r.pass).length,
        results: ordered,
        ...extra,
      },
      null,
      2,
    ),
  );
}

const shouldRun = (id) => !onlyCase || onlyCase === id;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const escSql = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "''");

// ---------------- DB / API helpers ----------------
function dbQuery(sql) {
  const r = spawnSync(
    'docker',
    ['compose', '-f', 'deploy/dev/compose.yaml', '--env-file', 'deploy/dev/.env', 'exec', '-T', 'db',
      'mariadb', '-uroot', `-p${envFile.MARIADB_ROOT_PASSWORD}`, 'plugnmeet', '-N', '-B', '-e', sql],
    { cwd: repoRoot, encoding: 'utf8', timeout: 30000 },
  );
  if (r.status !== 0) {
    throw new Error(redact(`DB 查询失败: ${(r.stderr || '').replace(/-p\S+/g, '-p***').slice(0, 200)}`));
  }
  return (r.stdout || '').trim();
}

async function postSigned(pathname, payload, timeoutMs = 25000) {
  const body = JSON.stringify(payload);
  const signature = createHmac('sha256', envFile.PNM_API_SECRET).update(body).digest('hex');
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${apiDirectUrl}${pathname}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'API-KEY': envFile.PNM_API_KEY, 'HASH-SIGNATURE': signature },
      body,
      signal: controller.signal,
    });
    const j = await res.json().catch(() => ({}));
    return { status: res.status, json: j };
  } finally {
    clearTimeout(t);
  }
}

async function nodeApi(token, method, apiPath, body, timeoutMs = 20000) {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${apiDirectUrl}${apiPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { json = { _raw: text.slice(0, 120) }; }
    return { status: res.status, json, headers: res.headers };
  } finally {
    clearTimeout(t);
  }
}

// ---------------- cleanup registries ----------------
const testUsers = []; // { id, username }
const extraUsernames = new Set();
const trackedRoomIds = new Set();

async function cleanupAll() {
  const errs = [];
  for (const rid of trackedRoomIds) {
    if (!/^[0-9a-z-]+$/i.test(rid)) continue;
    await postSigned('/auth/room/endRoom', { room_id: rid }, 25000).catch(() => null);
  }
  await sleep(3500);

  const safeUids = testUsers.map((u) => Number(u.id)).filter((n) => Number.isInteger(n) && n > 0);
  const safeRids = Array.from(trackedRoomIds).filter((r) => /^[0-9a-z-]{1,64}$/i.test(r)).map((r) => `'${r}'`);
  try {
    if (safeUids.length || safeRids.length) {
      const conds = [];
      if (safeUids.length) conds.push(`host_user_id IN (${safeUids.join(',')})`);
      if (safeRids.length) conds.push(`room_id IN (${safeRids.join(',')})`);
      dbQuery(`DELETE FROM pnm_scheduled_meetings WHERE ${conds.join(' OR ')};`);
    }
  } catch (e) { errs.push(String(e.message)); }

  try {
    if (safeRids.length) {
      dbQuery(`DELETE FROM pnm_recordings WHERE room_id IN (${safeRids.join(',')});`);
    }
  } catch { /* ignore FK */ }

  // Clean shared recording volume directories belonging strictly to tracked test room IDs (only numeric IDs)
  try {
    const numericRids = Array.from(trackedRoomIds).filter((r) => /^[0-9]{6,12}$/.test(r));
    if (numericRids.length) {
      const nameExpr = numericRids.map((r) => `-name '${r}'`).join(' -o ');
      execFileSync('docker', ['exec', 'plugnmeet-dev-plugnmeet-api-1', 'sh', '-c',
        `find /app/recording_files -mindepth 2 -maxdepth 2 -type d \\( ${nameExpr} \\) -exec rm -rf {} + ; find /app/recording_files -depth -mindepth 1 -type d -empty -delete 2>/dev/null; true`], { stdio: 'pipe' });
    }
  } catch { /* ignore */ }

  try {
    const safeNames = [
      ...testUsers.map((u) => u.username).filter((u) => /^pmu_[a-z0-9_]+$/.test(u)),
      ...Array.from(extraUsernames).filter((u) => /^pm7u_[a-z0-9_]+$/.test(u)),
    ];
    if (safeNames.length) {
      dbQuery(`DELETE FROM pnm_product_users WHERE username IN (${safeNames.map((n) => `'${n}'`).join(',')});`);
    }
  } catch (e) { errs.push(String(e.message)); }

  // Verify zero leftovers for our temp usernames
  try {
    const leftUsers = dbQuery("SELECT COUNT(*) FROM pnm_product_users WHERE username LIKE 'pmu\\_%' OR username LIKE 'pm7u\\_%';");
    const leftRooms = safeRids.length ? dbQuery(`SELECT COUNT(*) FROM pnm_room_info WHERE is_running = 1 AND roomId IN (${safeRids.join(',')});`) : '0';
    return { errors: errs, leftoverTestUsers: Number(leftUsers || '0'), leftoverRunningTestRooms: Number(leftRooms || '0') };
  } catch (e) {
    return { errors: [...errs, String(e.message)], leftoverTestUsers: -1, leftoverRunningTestRooms: -1 };
  }
}

// ---------------- UI helpers ----------------
async function registerUser(browser, suffix, label, role = 'user') {
  const { registerViaUi } = await import(pathToFileURL(path.join(repoRoot, 'scripts/smoke-portal.mjs')).href);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', permissions: ['microphone', 'camera'] });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const uName = `pmu_${label}_${suffix}`.replace(/[^a-z0-9_]/g, '').slice(0, 30);
  const pwd = `pmu_pwd_${suffix}_${label}aA1!`;
  try {
    await registerViaUi(page, uName, `${uName}@example.com`, pwd);
  } catch (e) {
    await ctx.close().catch(() => {});
    throw new Error(`注册临时测试用户失败: ${redact(e.message)}`);
  }
  if (role === 'admin') {
    dbQuery(`UPDATE pnm_product_users SET role='admin' WHERE username='${uName}';`);
  }
  const id = Number(dbQuery(`SELECT id FROM pnm_product_users WHERE username='${uName}' LIMIT 1;`));
  testUsers.push({ id, username: uName });
  await page.goto(`${webBaseUrl}/#/home`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const token = await page.evaluate(() => localStorage.getItem('pnm_session') || sessionStorage.getItem('pnm_session'));
  if (!token) throw new Error('门户登录态 token 获取失败');
  return { ctx, page, token, id, username: uName, role };
}

async function ensureInsideRoom(page, allowNoFooter = false) {
  await page.waitForTimeout(1800);
  if (!(await page.locator('#main-footer').isVisible().catch(() => false))) {
    const enableBtn = page.getByRole('button', { name: /启用麦克风和摄像头/ }).first();
    if (await enableBtn.isVisible().catch(() => false)) await enableBtn.click();
    await page.waitForTimeout(1000);
    // If a microphone picker modal popped up, close it so main join button is reachable
    const pickerClose = page.locator('div[role="dialog"]:not(#startupJoinModal) button[aria-label="Close"], div[role="dialog"]:not(#startupJoinModal) button:has-text("取消")').first();
    if (await pickerClose.isVisible().catch(() => false)) await pickerClose.click().catch(() => {});
    const joinBtn = page.getByRole('button', { name: /^(加入|Join)$/ }).first();
    if (await joinBtn.waitFor({ state: 'visible', timeout: 12000 }).then(() => true).catch(() => false)) await joinBtn.click();
    else {
      const audioOnly = page.getByRole('button', { name: /仅收听|以仅收听模式加入/ }).first();
      if (await audioOnly.isVisible().catch(() => false)) await audioOnly.click();
    }
  }
  if (!allowNoFooter) {
    await page.locator('#main-footer').waitFor({ state: 'visible', timeout: 35000 });
  } else {
    await page.waitForFunction(() => Boolean(document.getElementById('main-footer')) || Boolean(document.querySelector('#main-header')), null, { timeout: 35000 });
  }
  await page.waitForTimeout(1000);
}

async function launchRoomFromToken(browser, token) {
  // Retry only the initial browser room-join handshake (up to 3 attempts) to absorb local LiveKit transient
  // signal allocator flakes observed in Docker dev ("could not find any available nodes"). Never retries post-join assertions.
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await launchRoomFromTokenOnce(browser, token);
    } catch (e) {
      lastErr = e;
      if (attempt < 3) await sleep(2000);
    }
  }
  throw lastErr;
}

async function launchRoomFromTokenOnce(browser, token) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', permissions: ['microphone', 'camera'] });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  try {
    await page.goto(`${webBaseUrl}/?access_token=${encodeURIComponent(token)}`, { waitUntil: 'domcontentloaded' });
    await ensureInsideRoom(page, false);
    return { ctx, page };
  } catch (e) {
    const shot = path.join(outDir, `launch-fail-${Date.now()}.png`);
    await page.screenshot({ path: shot }).catch(() => {});
    const bodyTxt = await page.evaluate(() => document.body.innerText.slice(0, 260)).catch(() => '');
    await ctx.close().catch(() => {});
    throw new Error(`${e.message} | 页面截图=${shot} | 页面文本=${String(bodyTxt).replace(/\s+/g, ' ').slice(0, 220)}`);
  }
}

async function createSched(user, title, startOffsetMinutes = 10, durationMinutes = 30) {
  const startIso = new Date(Date.now() + startOffsetMinutes * 60000).toISOString();
  const r = await nodeApi(user.token, 'POST', '/api/v1/meetings/schedule', { title, start_time: startIso, duration_minutes: durationMinutes });
  if (r.status !== 200 || !r.json?.meeting?.room_id) {
    throw new Error(`创建测试预定失败 HTTP ${r.status}: ${JSON.stringify(r.json).slice(0, 160)}`);
  }
  const roomId = String(r.json.meeting.room_id);
  trackedRoomIds.add(roomId);
  return { id: Number(r.json.meeting.id), roomId, title, hostKey: r.json.host_key || '' };
}

function allocRoomId() {
  for (let i = 0; i < 20; i++) {
    const rid = String(100000000 + Math.floor(Math.random() * 899999999));
    const c1 = dbQuery(`SELECT COUNT(*) FROM pnm_scheduled_meetings WHERE room_id='${rid}';`);
    const c2 = dbQuery(`SELECT COUNT(*) FROM pnm_room_info WHERE roomId='${rid}';`);
    if (c1 === '0' && c2 === '0') return rid;
  }
  throw new Error('分配唯一测试 room_id 失败');
}

function insertEndedHistory(user, title, ageMinutes = 60, status = 'ended') {
  const rid = allocRoomId();
  dbQuery(
    `INSERT INTO pnm_scheduled_meetings (room_id, title, host_user_id, host_username, nickname, start_time, duration_minutes, password_hash, host_key_hash, status, created_at, updated_at) ` +
    `VALUES ('${rid}', '${escSql(title)}', ${user.id}, '${user.username}', '${user.username}', UTC_TIMESTAMP() - INTERVAL ${Number(ageMinutes)} MINUTE, 30, '', '', '${status}', UTC_TIMESTAMP(), UTC_TIMESTAMP());`,
  );
  trackedRoomIds.add(rid);
  return rid;
}

async function openHomeTab(page, tab = 'scheduled') {
  const url = `${webBaseUrl}/#${tab === 'history' ? '/home?tab=history' : '/home'}`;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  // Force full document reload so HomePage mount loadLists fetches freshly created test rows
  await page.reload({ waitUntil: 'domcontentloaded' });
  const tablist = page.getByRole('tablist', { name: '我的会议列表' });
  await tablist.waitFor({ state: 'visible', timeout: 20000 });
  const tabBtn = page.getByRole('tab', { name: tab === 'history' ? '会议历史' : '预定会议', exact: true }).first();
  await tabBtn.click();
  await page.waitForTimeout(1500);
}

async function clickRefreshLists(page) {
  const rb = page.locator('button[aria-label="刷新会议列表"]:visible').first();
  if (await rb.count()) {
    await rb.click();
    await page.waitForTimeout(1800);
  } else {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);
  }
}

async function countPaginationControls(page) {
  const btns = page.locator('button[aria-label="下一页"], button[aria-label="上一页"], button[aria-label^="第 "]');
  const n = await btns.count();
  let visible = 0;
  for (let i = 0; i < n; i++) {
    if (await btns.nth(i).isVisible().catch(() => false)) visible++;
  }
  return visible;
}

async function visibleTitlesFrom(page, titles) {
  return page.evaluate((ts) => {
    const h3s = Array.from(document.querySelectorAll('h3')).filter((e) => e.getClientRects().length > 0);
    return ts.filter((t) => h3s.some((h) => (h.textContent || '').includes(t)));
  }, titles);
}

function cardByTitle(page, title) {
  const h = page.locator('h3').filter({ hasText: title }).first();
  return h.locator('xpath=ancestor::div[.//button][1]');
}

async function readTooltips(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('[role="tooltip"]'))
      .filter((e) => e.getClientRects().length > 0)
      .map((e) => (e.innerText || e.textContent || '').trim()),
  );
}

async function findIconButtonWithTooltip(page, card, exactTip) {
  const direct = card.locator(`button[aria-label="${exactTip}"]`);
  if (await direct.count()) return { found: true, btn: direct.first() };
  const btns = card.locator('button:visible');
  const n = Math.min(await btns.count(), 10);
  for (let i = 0; i < n; i++) {
    const b = card.locator('button:visible').nth(i);
    const aria = await b.getAttribute('aria-label').catch(() => null);
    if (aria === exactTip) return { found: true, btn: b };
    const txt = ((await b.innerText().catch(() => '')) || '').trim();
    if (txt === '') {
      await b.hover({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(350);
      const tips = await readTooltips(page);
      if (tips.includes(exactTip)) return { found: true, btn: b };
      await page.mouse.move(5, 5).catch(() => {});
    }
  }
  return { found: false, btn: null };
}

function adminItems(page) {
  return page.evaluate(() => {
    const trs = Array.from(document.querySelectorAll('tbody tr')).filter((tr) => {
      const t = (tr.innerText || '').trim();
      return tr.getClientRects().length > 0 && t && !t.includes('加载中') && !t.includes('暂无');
    });
    if (trs.length) return trs.map((tr) => (tr.innerText || '').replace(/\s+/g, ' ').trim());
    const arts = Array.from(document.querySelectorAll('article')).filter((a) => a.getClientRects().length > 0);
    return arts.map((a) => (a.innerText || '').replace(/\s+/g, ' ').trim());
  });
}

async function getCurrentPageAria(page) {
  const el = page.locator('button[aria-current="page"][aria-label^="第 "]:visible').first();
  if (!(await el.count())) return '';
  return ((await el.innerText().catch(() => '')) || '').trim();
}

async function openAdminSection(page, hashPath, expectTitle) {
  await page.goto(`${webBaseUrl}/${hashPath}`, { waitUntil: 'domcontentloaded' });
  // Ensure already-mounted SPA also switches section via sidebar click if needed
  await page.waitForTimeout(1800);
  const heading = page.getByRole('heading', { name: expectTitle }).first();
  if (!(await heading.isVisible().catch(() => false))) {
    const navBtn = page.locator('nav[aria-label="管理后台菜单"]').getByText(expectTitle, { exact: true }).first();
    if (await navBtn.isVisible().catch(() => false)) await navBtn.click();
    await page.waitForTimeout(1500);
  }
  await page.locator('form[role="search"], tbody, main').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1200);
}

// ---------------- recording helpers (proven from RC suite) ----------------
function getRoomRecordingFlag(roomId) {
  try {
    return dbQuery(`SELECT is_recording FROM pnm_room_info WHERE roomId = '${roomId}' LIMIT 1;`) === '1';
  } catch { return false; }
}

function getRoomRunningFlag(roomId) {
  try {
    return dbQuery(`SELECT is_running FROM pnm_room_info WHERE roomId = '${roomId}' LIMIT 1;`) === '1';
  } catch { return false; }
}

function getSchedStatus(roomId) {
  try {
    return dbQuery(`SELECT status FROM pnm_scheduled_meetings WHERE room_id = '${roomId}' LIMIT 1;`);
  } catch { return ''; }
}

function touchMarker(roomId) {
  execFileSync('docker', ['exec', 'plugnmeet-dev-plugnmeet-api-1', 'touch', `/tmp/rc_pm_marker_${roomId}`], { stdio: 'pipe' });
}

function findNewRecordings(roomId) {
  try {
    const out = execFileSync('docker', ['exec', 'plugnmeet-dev-plugnmeet-api-1', 'sh', '-c',
      `find /app/recording_files -type f -newer /tmp/rc_pm_marker_${roomId} 2>/dev/null`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    return out ? out.split('\n').filter((f) => /\.(mp4|webm|mkv)$/i.test(f)) : [];
  } catch { return []; }
}

function fileSizeInApi(f) {
  if (!f.startsWith('/app/recording_files/') || f.includes('..')) return 0;
  try {
    return Number(execFileSync('docker', ['exec', 'plugnmeet-dev-plugnmeet-api-1', 'stat', '-c', '%s', f], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim());
  } catch { return 0; }
}

function countPublishedRecordings(roomId) {
  try {
    return Number(dbQuery(`SELECT COUNT(*) FROM pnm_recordings WHERE room_id = '${roomId}' AND published = 1 AND file_path <> '';`) || '0');
  } catch { return 0; }
}

async function openRecordingModal(page) {
  await page.locator('#main-header button.recorder-icon').first().click();
  await page.locator('input[name="recording-type"]').first().waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(400);
}

async function recordOneCloudMeeting(browser, user, kind, suffix, recordedFiles) {
  let roomId = '';
  let title = '';
  let token = '';
  let ctx = null;
  if (kind === 'scheduled') {
    title = `PM带录制预定_${suffix}`;
    const s = await createSched(user, title, 10, 30);
    roomId = s.roomId;
    const joinRes = await nodeApi(user.token, 'POST', '/api/v1/meetings/join', { room_id: roomId, host_key: s.hostKey || undefined });
    if (!joinRes.json?.token) return { ok: false, roomId, title, error: `预定进房 token 获取失败 HTTP ${joinRes.status}` };
    token = joinRes.json.token;
  } else {
    title = `PM快速录制_${suffix}`;
    const q = await nodeApi(user.token, 'POST', '/api/v1/meetings/quick', { title });
    if (!q.json?.room_id || !q.json?.token) return { ok: false, roomId: '', title, error: `快速会议创建失败 HTTP ${q.status}` };
    roomId = String(q.json.room_id);
    title = (q.json.title || title) && (q.json.meeting?.title || title);
    token = q.json.token;
    trackedRoomIds.add(roomId);
  }

  try {
    const launched = await launchRoomFromToken(browser, token);
    ctx = launched.ctx;
    const page = launched.page;
    await page.waitForTimeout(1000);
    touchMarker(roomId);
    await openRecordingModal(page);
    const modal = page.locator('div:has(input[name="recording-type"]):has(button[type="submit"])').last();
    const labels = modal.locator('label');
    let clicked = false;
    for (let i = 0; i < (await labels.count()); i++) {
      const t = (await labels.nth(i).innerText()).trim();
      if (t.includes('云录制：全屏')) {
        const forId = await labels.nth(i).getAttribute('for');
        await modal.locator(`label[for="${forId}"]`).click();
        clicked = true;
        break;
      }
    }
    if (!clicked) return { ok: false, roomId, title, error: '录制弹窗找不到云录制：全屏选项' };
    await modal.locator('button[type="submit"]').filter({ hasText: '开始录制' }).first().click();

    let started = false;
    for (let i = 0; i < 60; i++) {
      await page.waitForTimeout(1000);
      if (getRoomRecordingFlag(roomId)) { started = true; break; }
    }
    if (!started) return { ok: false, roomId, title, error: '云录制 60s 内未进入录制态' };
    await page.waitForTimeout(9000);
    await page.locator('#main-header button.recorder-icon').first().click({ timeout: 15000 }).catch(() => {});
    let stopped = false;
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(1500);
      if (!getRoomRecordingFlag(roomId)) { stopped = true; break; }
    }
    // Wait for published recording row
    let published = 0;
    for (let i = 0; i < 30; i++) {
      published = countPublishedRecordings(roomId);
      if (published > 0) break;
      await page.waitForTimeout(1000);
    }
    const files = findNewRecordings(roomId);
    for (const f of files) recordedFiles.push(f);
    const sizes = files.map((f) => fileSizeInApi(f));
    // End room cleanly and close host page
    await postSigned('/auth/room/endRoom', { room_id: roomId }, 30000).catch(() => null);
    await ctx.close().catch(() => {});
    ctx = null;
    await sleep(4000);
    if (!stopped) return { ok: false, roomId, title, error: '云录制停止后未退出录制态' };
    if (!published && sizes.every((s) => s < 20000)) return { ok: false, roomId, title, error: `录制未产出已发布记录（published=${published}, sizes=${JSON.stringify(sizes)}）` };
    return { ok: true, roomId, title, published, maxSize: Math.max(0, ...sizes) };
  } catch (e) {
    return { ok: false, roomId, title, error: `录制过程异常: ${redact(e.message).slice(0, 160)}` };
  } finally {
    if (ctx) await ctx.close().catch(() => {});
  }
}

async function fetchDownloadUrlInfo(downloadUrl) {
  if (!downloadUrl || typeof downloadUrl !== 'string') return { ok: false, reason: 'download_url 为空或非字符串' };
  const fullUrl = downloadUrl.startsWith('http')
    ? downloadUrl
    : `${webBaseUrl}${downloadUrl.startsWith('/') ? '' : '/'}${downloadUrl}`;
  // Force web origin for relative URLs (real user clicks on web domain); proxy env already removed
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(fullUrl, { signal: controller.signal, redirect: 'follow' });
    const buf = Buffer.from(await res.arrayBuffer());
    return { ok: res.status === 200 && buf.length > 20000, status: res.status, bytes: buf.length, urlOrigin: new URL(fullUrl).origin };
  } catch (e) {
    return { ok: false, reason: String(e.message || e).slice(0, 120) };
  } finally {
    clearTimeout(t);
  }
}

async function clickAndVerifyDownload(page, btn) {
  const ctx = page.context();
  const candidates = new Set();
  const downloadPromise = page.waitForEvent('download', { timeout: 10000 }).catch(() => null);
  const popupPromise = ctx.waitForEvent('page', { timeout: 10000 }).catch(() => null);
  const respPromise = page.waitForResponse((r) => r.url().includes('recording-download'), { timeout: 10000 }).catch(() => null);

  await btn.click({ timeout: 8000 }).catch(() => {});
  const [dl, popup, resp] = await Promise.all([downloadPromise, popupPromise, respPromise]);
  await page.waitForTimeout(2500);

  if (dl) {
    try {
      const p = await dl.path();
      const size = p && fs.existsSync(p) ? fs.statSync(p).size : 0;
      if (size > 20000) return { ok: true, way: 'browser-download', bytes: size };
    } catch { /* continue */ }
  }
  if (resp) {
    const j = await resp.json().catch(() => ({}));
    if (j && typeof j.download_url === 'string') candidates.add(j.download_url);
  }
  if (popup) {
    const u = popup.url();
    if (u && u.includes('/download/recording/')) candidates.add(u);
    await popup.close().catch(() => {});
  }
  // Also check any open pages or performance entries for download URLs
  const perfUrls = await page.evaluate(() =>
    performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.includes('/download/recording/')),
  ).catch(() => []);
  for (const u of perfUrls) candidates.add(u);

  const tried = [];
  for (const c of candidates) {
    const info = await fetchDownloadUrlInfo(c);
    tried.push({ ...info, urlPath: String(c).split('?')[0].slice(-45) });
    if (info.ok) return { ok: true, way: 'download-url-http', ...info, tried };
  }
  return { ok: false, way: 'none-succeeded', triedCount: candidates.size, tried: tried.slice(0, 3) };
}

// ============================================================================
async function main() {
  const { chromium } = createRequire(path.join(repoRoot, 'tools/e2e/package.json'))('playwright');
  const browser = await chromium.launch({ headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const suffix = Date.now().toString(36).slice(-5);
  let cleanupReport = null;

  try {
    // ------------------------------------------------------------------
    // TC-PM-001 左侧固定不随右侧滚动
    // ------------------------------------------------------------------
    if (shouldRun('TC-PM-001')) {
      try {
        const u = await registerUser(browser, suffix, 'p1', 'user');
        for (let i = 0; i < 14; i++) {
          await createSched(u, `PM固定测试_${suffix}_${String(i).padStart(2, '0')}`, 60 + i * 5, 30);
        }
        await openHomeTab(u.page, 'scheduled');
        await u.page.setViewportSize({ width: 1440, height: 900 });
        await u.page.waitForTimeout(1000);

        const rail = u.page.locator('nav[aria-label="主导航"]').first();
        const logoutBtn = u.page.locator('button[aria-label="退出登录"]:visible').first();
        const h1 = u.page.locator('h1').filter({ hasText: /^我的会议$/ }).first();
        const mySec = h1.locator('xpath=ancestor::section[1]');

        const before = {
          railY: (await rail.boundingBox())?.y ?? -9999,
          logoutY: (await logoutBtn.boundingBox())?.y ?? -9999,
          myY: (await mySec.boundingBox())?.y ?? -9999,
          winScroll: await u.page.evaluate(() => window.scrollY),
        };

        // Scroll right side by several realistic means
        await u.page.evaluate(() => {
          window.scrollTo(0, 700);
          const tablist = document.querySelector('[role="tablist"][aria-label="我的会议列表"]');
          let el = tablist ? tablist.parentElement : null;
          while (el) {
            if (el.scrollHeight > el.clientHeight + 50) el.scrollTop = el.scrollTop + 600;
            el = el.parentElement;
          }
        });
        await u.page.mouse.move(1050, 520);
        await u.page.mouse.wheel(0, 700);
        await u.page.waitForTimeout(800);

        const after = await u.page.evaluate(() => {
          const tablist = document.querySelector('[role="tablist"][aria-label="我的会议列表"]');
          let innerScrolled = 0;
          let el = tablist ? tablist.parentElement : null;
          while (el) {
            if (el.scrollTop > 0) innerScrolled = Math.max(innerScrolled, el.scrollTop);
            el = el.parentElement;
          }
          return { winScroll: window.scrollY, innerScrolled };
        });
        const afterBox = {
          railY: (await rail.boundingBox())?.y ?? -9999,
          logoutY: (await logoutBtn.boundingBox())?.y ?? -9999,
          myY: (await mySec.boundingBox())?.y ?? -9999,
        };
        await u.page.screenshot({ path: path.join(outDir, 'TC-PM-001-after-right-scroll.png') }).catch(() => {});

        const fails = [];
        const rightScrolled = (after.winScroll - before.winScroll) > 20 || after.innerScrolled > 20;
        if (!rightScrolled) fails.push('右侧列表区域未能发生滚动，无法验证左侧固定');
        const dRail = afterBox.railY - before.railY;
        const dLogout = afterBox.logoutY - before.logoutY;
        const dMy = afterBox.myY - before.myY;
        if (Math.abs(dRail) > 2) fails.push(`左侧退出登录图标栏（主导航）跟随滚动位移 ${dRail.toFixed(1)}px（应 ≤2px）`);
        if (Math.abs(dLogout) > 2) fails.push(`退出登录图标按钮跟随滚动位移 ${dLogout.toFixed(1)}px（应 ≤2px）`);
        if (afterBox.logoutY < 0 || afterBox.logoutY > 900) fails.push(`滚动后退出登录按钮不在视口内（y=${afterBox.logoutY.toFixed(1)}）`);
        if (Math.abs(dMy) > 2) fails.push(`「我的会议」所在区域跟随滚动位移 ${dMy.toFixed(1)}px（应 ≤2px）`);

        record('TC-PM-001', fails.length === 0, fails.length ? fails.join('；') : '滚动右侧后左侧退出图标栏与「我的会议」区域屏幕坐标纹丝不动',
          { before, afterBox, afterScroll: after, delta: { dRail, dLogout, dMy } });
      } catch (e) {
        record('TC-PM-001', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-PM-002 预定会议 10 条阈值分页 + 后端分页
    // ------------------------------------------------------------------
    if (shouldRun('TC-PM-002')) {
      try {
        const u = await registerUser(browser, suffix, 'p2', 'user');
        const fails = [];
        const reqUrls = [];
        const onReq = (r) => { if (r.url().includes('/api/v1/meetings/scheduled')) reqUrls.push(r.url()); };
        u.page.on('request', onReq);

        await openHomeTab(u.page, 'scheduled');
        // 0 items
        if ((await countPaginationControls(u.page)) !== 0) fails.push('0 条预定时出现了分页控件（应不显示）');

        const items = [];
        for (let i = 0; i < 10; i++) items.push(await createSched(u, `PM预定分页_${suffix}_${String(i).padStart(2, '0')}`, 60 + i * 3, 30));
        await clickRefreshLists(u.page);
        const at10Cards = (await visibleTitlesFrom(u.page, items.map((x) => x.title))).length;
        const at10Pag = await countPaginationControls(u.page);
        if (at10Pag !== 0) fails.push(`恰好 10 条预定时仍显示分页控件（控件数=${at10Pag}，应 ≤10 不出分页栏）`);
        if (at10Cards !== 10) fails.push(`10 条预定时当前页可见卡片数=${at10Cards}（应=10）`);

        // Add 2 more -> 12
        for (let i = 10; i < 12; i++) items.push(await createSched(u, `PM预定分页_${suffix}_${String(i).padStart(2, '0')}`, 60 + i * 3, 30));
        await clickRefreshLists(u.page);
        const at12Pag = await countPaginationControls(u.page);
        const p1Titles = await visibleTitlesFrom(u.page, items.map((x) => x.title));
        if (at12Pag === 0) fails.push('12 条（>10）预定时未显示分页栏');
        if (p1Titles.length !== 10) fails.push(`12 条预定时第 1 页显示卡片数=${p1Titles.length}（应=10）`);

        // Click next page
        const nextBtn = u.page.locator('button[aria-label="下一页"]:visible').first();
        let p2Titles = [];
        if (!(await nextBtn.count())) {
          fails.push('分页栏中找不到可见的「下一页」按钮（aria-label="下一页"）');
        } else {
          if (await nextBtn.isDisabled()) fails.push('第 1 页时「下一页」按钮处于 disabled 不可点');
          else {
            await nextBtn.click();
            await u.page.waitForTimeout(1800);
            p2Titles = await visibleTitlesFrom(u.page, items.map((x) => x.title));
            const curPage = await getCurrentPageAria(u.page);
            const page2Requested = reqUrls.some((u0) => /[?&]page=2(&|$)/.test(u0));
            if (p2Titles.length !== 2) fails.push(`翻到第 2 页后显示卡片数=${p2Titles.length}（应=2）`);
            if (p2Titles.some((t) => p1Titles.includes(t))) fails.push('第 2 页与第 1 页出现重复卡片');
            if (curPage !== '2') fails.push(`翻页后当前页标识 aria-current="page" 为「${curPage}」（应=2）`);
            if (!page2Requested) fails.push('翻页时未发出带 page=2 参数的 /api/v1/meetings/scheduled 后端请求（疑似纯前端全量假分页）');
          }
        }

        // Delete down to 9 while on page 2 -> refresh -> pagination bar should disappear
        for (let i = 0; i < 3; i++) {
          const del = await nodeApi(u.token, 'DELETE', `/api/v1/meetings/scheduled/${items[i].id}`);
          if (del.status !== 200) fails.push(`删除测试预定 #${i} 返回 HTTP ${del.status}`);
        }
        const remainingTitles = items.slice(3).map((x) => x.title);
        await clickRefreshLists(u.page);
        const afterDelPag = await countPaginationControls(u.page);
        const afterDelVisible = await visibleTitlesFrom(u.page, remainingTitles);
        if (afterDelPag !== 0) fails.push(`预定删到 9 条（≤10）后分页栏未消失（仍显示 ${afterDelPag} 个分页控件）`);
        if (afterDelVisible.length !== 9) fails.push(`删到 9 条后可见卡片数=${afterDelVisible.length}（应=9）`);

        u.page.off('request', onReq);
        record('TC-PM-002', fails.length === 0, fails.length ? fails.join('；') : '预定列表 0/10 条无分页栏、12 条分页栏出现且走后端 page 参数真分页、删到 9 条自动收起分页栏',
          { at10Pag, at10Cards, at12Pag, p1Count: p1Titles.length, p2Count: p2Titles.length, afterDelPag, afterDelVisibleCount: afterDelVisible.length });
      } catch (e) {
        record('TC-PM-002', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-PM-003 历史 10 条阈值分页 + 后端分页契约
    // ------------------------------------------------------------------
    if (shouldRun('TC-PM-003')) {
      try {
        const u = await registerUser(browser, suffix, 'p3', 'user');
        const fails = [];
        const schedItems = [];
        for (let i = 0; i < 11; i++) schedItems.push(await createSched(u, `PM接口分页预定_${suffix}_${i}`, 60 + i * 3, 30));

        // Backend scheduled pagination contract
        const s1 = await nodeApi(u.token, 'GET', '/api/v1/meetings/scheduled?page=1&page_size=10');
        const s2 = await nodeApi(u.token, 'GET', '/api/v1/meetings/scheduled?page=2&page_size=10');
        const sAll = await nodeApi(u.token, 'GET', '/api/v1/meetings/scheduled');
        const noStoreS = String(s1.headers.get('cache-control') || '').includes('no-store');
        if (s1.status !== 200 || s1.json?.status !== true || !Array.isArray(s1.json?.meetings)) fails.push(`scheduled 分页接口响应结构异常（HTTP ${s1.status}）`);
        else {
          if (s1.json.meetings.length !== 10) fails.push(`scheduled page=1&page_size=10 返回条数=${s1.json.meetings.length}（应=10）`);
          if (Number(s1.json.total) !== 11) fails.push(`scheduled page=1 total=${s1.json.total}（应=11）`);
          if (s1.json.page !== undefined && Number(s1.json.page) !== 1) fails.push(`scheduled 回显 page=${s1.json.page}（应=1）`);
        }
        if (!noStoreS) fails.push('scheduled 接口缺少 Cache-Control: no-store 防缓存头（MT 回归）');
        if (s2.status === 200 && Array.isArray(s2.json?.meetings)) {
          if (s2.json.meetings.length !== 1) fails.push(`scheduled page=2 返回条数=${s2.json.meetings.length}（应=1）`);
          const r1 = new Set((s1.json?.meetings || []).map((m) => m.room_id));
          if (s2.json.meetings.some((m) => r1.has(m.room_id))) fails.push('scheduled 第 1 页与第 2 页 room_id 重复');
        }
        if (sAll.status === 200 && Array.isArray(sAll.json?.meetings)) {
          if (sAll.json.meetings.length !== 11 || Number(sAll.json.total) !== 11) fails.push(`scheduled 不带分页参数兼容性异常（返回条数=${sAll.json.meetings.length}, total=${sAll.json.total}，预期全量 11 且 total=11）`);
        }

        // Insert 12 history rows for user
        const histTitles = [];
        const histRids = [];
        for (let i = 0; i < 12; i++) {
          const t = `PM历史分页_${suffix}_${String(i).padStart(2, '0')}`;
          histTitles.push(t);
          histRids.push(insertEndedHistory(u, t, 60 + i * 5, 'ended'));
        }
        const h1 = await nodeApi(u.token, 'GET', '/api/v1/meetings/history?page=1&page_size=10');
        const h2 = await nodeApi(u.token, 'GET', '/api/v1/meetings/history?page=2&page_size=10');
        const hAll = await nodeApi(u.token, 'GET', '/api/v1/meetings/history');
        const noStoreH = String(h1.headers.get('cache-control') || '').includes('no-store');
        if (h1.status !== 200 || !Array.isArray(h1.json?.meetings)) fails.push(`history 分页接口响应结构异常（HTTP ${h1.status}）`);
        else {
          if (h1.json.meetings.length !== 10) fails.push(`history page=1&page_size=10 返回条数=${h1.json.meetings.length}（应=10）`);
          if (Number(h1.json.total) !== 12) fails.push(`history total=${h1.json.total}（应=12）`);
        }
        if (!noStoreH) fails.push('history 接口缺少 Cache-Control: no-store 防缓存头');
        if (h2.status === 200 && Array.isArray(h2.json?.meetings)) {
          if (h2.json.meetings.length !== 2) fails.push(`history page=2 返回条数=${h2.json.meetings.length}（应=2）`);
          const r1 = new Set((h1.json?.meetings || []).map((m) => m.room_id));
          if (h2.json.meetings.some((m) => r1.has(m.room_id))) fails.push('history 第 1 页与第 2 页 room_id 重复');
        }
        if (hAll.status === 200 && Array.isArray(hAll.json?.meetings)) {
          if (hAll.json.meetings.length !== 12 || Number(hAll.json.total) !== 12) fails.push(`history 不带分页参数兼容性异常（条数=${hAll.json.meetings.length}, total=${hAll.json.total}）`);
        }

        // UI history list pagination
        await openHomeTab(u.page, 'history');
        const hp12 = await countPaginationControls(u.page);
        const hv1 = await visibleTitlesFrom(u.page, histTitles);
        if (hp12 === 0) fails.push('历史列表 12 条（>10）时 UI 未显示分页栏');
        if (hv1.length !== 10) fails.push(`历史第 1 页显示卡片数=${hv1.length}（应=10）`);
        const nextH = u.page.locator('button[aria-label="下一页"]:visible').first();
        let hv2 = [];
        if (await nextH.count() && !(await nextH.isDisabled())) {
          await nextH.click();
          await u.page.waitForTimeout(1600);
          hv2 = await visibleTitlesFrom(u.page, histTitles);
          if (hv2.length !== 2) fails.push(`历史翻到第 2 页显示卡片数=${hv2.length}（应=2）`);
          if (hv2.some((t) => hv1.includes(t))) fails.push('历史第 2 页与第 1 页卡片重复');
        } else {
          fails.push('历史分页栏「下一页」不可点击');
        }

        // Reduce to 9 -> pagination bar disappears
        const toDelete = histRids.slice(0, 3);
        dbQuery(`DELETE FROM pnm_scheduled_meetings WHERE room_id IN (${toDelete.map((r) => `'${r}'`).join(',')});`);
        const remainTitles = histTitles.slice(3);
        await clickRefreshLists(u.page);
        const hp9 = await countPaginationControls(u.page);
        const hv9 = await visibleTitlesFrom(u.page, remainTitles);
        if (hp9 !== 0) fails.push(`历史删到 9 条后分页栏未消失（仍显示 ${hp9} 个控件）`);
        if (hv9.length !== 9) fails.push(`历史剩 9 条时可见卡片数=${hv9.length}（应=9）`);

        record('TC-PM-003', fails.length === 0, fails.length ? fails.join('；') : '历史与预定后端 SQL 级分页契约（total/page/page_size、兼容全量、no-store）与 UI 10 条阈值分页全部通过',
          { hp12, hv1: hv1.length, hv2: hv2.length, hp9, hv9: hv9.length, s1Count: s1.json?.meetings?.length, s1Total: s1.json?.total, h1Count: h1.json?.meetings?.length, h1Total: h1.json?.total });
      } catch (e) {
        record('TC-PM-003', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-PM-004 超过预定结束时间自动结束（有人在会也结束），未到期不误结束
    // ------------------------------------------------------------------
    if (shouldRun('TC-PM-004')) {
      let hCtx = null, gCtx = null;
      try {
        const u = await registerUser(browser, suffix, 'p4', 'user');
        const s = await createSched(u, `PM超时自动结束_${suffix}`, 20, 5); // end = now+25min
        const roomId = s.roomId;
        const joinHost = await nodeApi(u.token, 'POST', '/api/v1/meetings/join', { room_id: roomId, host_key: s.hostKey || undefined });
        if (!joinHost.json?.token) throw new Error('主持人进房 token 获取失败');
        const guestTkR = await postSigned('/auth/room/getJoinToken', { room_id: roomId, user_info: { name: `PMGuest_${suffix}`, user_id: 'pmg' + randomUUID().replace(/-/g, '').slice(0, 12), is_admin: false } });
        if (!guestTkR.json?.token) throw new Error('参与者进房 token 获取失败');

        const lh = await launchRoomFromToken(browser, joinHost.json.token);
        hCtx = lh.ctx;
        const hostPage = lh.page;
        const lg = await launchRoomFromToken(browser, guestTkR.json.token);
        gCtx = lg.ctx;
        const guestPage = lg.page;
        await hostPage.waitForTimeout(2000);

        const runningBefore = getRoomRunningFlag(roomId);
        await hostPage.waitForTimeout(15000); // 15s not-expired observation
        const runningBefore2 = getRoomRunningFlag(roomId);

        const fails = [];
        if (!runningBefore || !runningBefore2) fails.push(`未到期观察期内房间异常退出（is_running: ${runningBefore}->${runningBefore2}）`);

        // Simulate elapsed scheduled end time ONLY for this test row's start_time
        dbQuery(`UPDATE pnm_scheduled_meetings SET start_time = UTC_TIMESTAMP() - INTERVAL 10 MINUTE WHERE room_id = '${roomId}';`);

        let endedAt = -1;
        for (let i = 0; i < 45; i++) {
          await hostPage.waitForTimeout(1000);
          if (!getRoomRunningFlag(roomId)) { endedAt = i + 1; break; }
        }
        const runningAfter = getRoomRunningFlag(roomId);
        if (runningAfter) fails.push('超过预定结束时间后等待 45s，房间仍未自动结束（is_running 仍为 1）');

        const st = getSchedStatus(roomId);
        if (st !== 'ended') fails.push(`自动结束后预定状态未变为 ended（当前 status='${st || '(无行)'}'）`);

        // Check participants got disconnected (footer disappears or page left room)
        await guestPage.waitForTimeout(3000);
        const hostStillIn = await hostPage.locator('#main-footer').isVisible().catch(() => false);
        const guestStillIn = await guestPage.locator('#main-footer').isVisible().catch(() => false);
        if (runningAfter === false && (hostStillIn || guestStillIn)) fails.push(`房间结束后仍有参会者停留在会议内（hostIn=${hostStillIn}, guestIn=${guestStillIn}）`);
        await hostPage.screenshot({ path: path.join(outDir, 'TC-PM-004-host-after-timeout.png') }).catch(() => {});

        const sList = await nodeApi(u.token, 'GET', '/api/v1/meetings/scheduled');
        const inSched = (sList.json?.meetings || []).some((m) => m.room_id === roomId);
        if (inSched) fails.push('已超时自动结束的会议仍出现在预定会议列表中');
        const hList = await nodeApi(u.token, 'GET', '/api/v1/meetings/history');
        const hItem = (hList.json?.meetings || []).find((m) => m.room_id === roomId);
        if (!hItem) fails.push('超时自动结束的会议未出现在会议历史中');
        else if (hItem.status !== 'ended') fails.push(`会议历史中该会议状态非 ended（status='${hItem.status}'）`);

        record('TC-PM-004', fails.length === 0, fails.length ? fails.join('；') : `超时自动结束闭环通过：未到期保持运行，过期后约 ${endedAt}s 自动结束且会中两人均退出、转入已结束历史`,
          { endedAtSeconds: endedAt, schedStatus: st, hostStillIn, guestStillIn, inSched, historyStatus: hItem?.status });
      } catch (e) {
        record('TC-PM-004', false, `执行异常：${redact(e.message)}`);
      } finally {
        if (hCtx) await hCtx.close().catch(() => {});
        if (gCtx) await gCtx.close().catch(() => {});
      }
    }

    // ------------------------------------------------------------------
    // TC-PM-005 下载会议录像图标按钮 + 本人预定/快速会议 + 越权拒绝 + 真实下载
    // ------------------------------------------------------------------
    if (shouldRun('TC-PM-005')) {
      const recordedFiles = [];
      try {
        const uA = await registerUser(browser, suffix, 'p5a', 'user');
        const uB = await registerUser(browser, suffix, 'p5b', 'user');
        const fails = [];

        // Record real cloud recordings on both a scheduled meeting and a quick meeting
        const recS = await recordOneCloudMeeting(browser, uA, 'scheduled', suffix, recordedFiles);
        const recQ = await recordOneCloudMeeting(browser, uA, 'quick', suffix, recordedFiles);
        const recDetails = { scheduled: { ok: recS.ok, published: recS.published || 0, maxSize: recS.maxSize || 0, error: recS.error || '' }, quick: { ok: recQ.ok, published: recQ.published || 0, maxSize: recQ.maxSize || 0, error: recQ.error || '' } };
        if (!recS.ok) fails.push(`本人预定会议云录制未成功落盘：${recS.error}`);
        if (!recQ.ok) fails.push(`本人快速会议云录制未成功落盘：${recQ.error}`);

        // No-recording history row for negative UI check
        const noRecTitle = `PM无录制历史_${suffix}`;
        insertEndedHistory(uA, noRecTitle, 40, 'ended');

        const hApi = await nodeApi(uA.token, 'GET', '/api/v1/meetings/history?page=1&page_size=50');
        const meetings = hApi.json?.meetings || [];
        const itemS = recS.roomId ? meetings.find((m) => m.room_id === recS.roomId) : null;
        const itemQ = recQ.roomId ? meetings.find((m) => m.room_id === recQ.roomId) : null;

        if (recS.ok) {
          if (!itemS) fails.push('本人预定的已录制会议未出现在会议历史接口返回中');
          else if (itemS.has_recording !== true || itemS.is_owner !== true) fails.push(`预定录制会议历史字段不正确（has_recording=${itemS.has_recording}, is_owner=${itemS.is_owner}）`);
        }
        if (recQ.ok) {
          if (!itemQ) fails.push('本人快速会议结束后未出现在会议历史列表中（无法下载快速会议录像）');
          else if (itemQ.has_recording !== true || itemQ.is_owner !== true) fails.push(`快速录制会议历史字段不正确（has_recording=${itemQ.has_recording}, is_owner=${itemQ.is_owner}）`);
        }

        // Backend ordinary-user download API + cross-user authorization check
        for (const [label, r0] of [['预定', recS], ['快速会议', recQ]]) {
          if (!r0.ok || !r0.roomId) continue;
          const ownDl = await nodeApi(uA.token, 'GET', `/api/v1/meetings/${r0.roomId}/recording-download`);
          if (ownDl.status !== 200 || !ownDl.json?.download_url) {
            fails.push(`本人房主请求「${label}」录制下载接口 /api/v1/meetings/${r0.roomId}/recording-download 未返回 200+download_url（实际 HTTP ${ownDl.status}）`);
          } else {
            const dInfo = await fetchDownloadUrlInfo(ownDl.json.download_url);
            if (!dInfo.ok) fails.push(`「${label}」download_url 在 Web 域名下下载失败（${JSON.stringify(dInfo)}）`);
          }
          const otherDl = await nodeApi(uB.token, 'GET', `/api/v1/meetings/${r0.roomId}/recording-download`);
          if (!(otherDl.status === 403 || otherDl.status === 404)) {
            fails.push(`非本人用户 B 请求「${label}」录制下载接口未被拒绝（HTTP ${otherDl.status}，预期 403 或 404）`);
          }
        }

        // UI card icon button & tooltip & click download
        await openHomeTab(uA.page, 'history');
        const uiCheck = {};
        for (const [key, r0, label] of [['scheduled', recS, '预定'], ['quick', recQ, '快速会议']]) {
          if (!r0.ok) continue;
          const hCard = cardByTitle(uA.page, r0.title);
          if (!(await hCard.count()) || !(await hCard.first().isVisible().catch(() => false))) {
            fails.push(`UI 会议历史中找不到「${label}」录制会议卡片（标题 ${r0.title}）`);
            continue;
          }
          const card = hCard.first();
          await card.scrollIntoViewIfNeeded().catch(() => {});
          const found = await findIconButtonWithTooltip(uA.page, card, '下载会议录像');
          if (!found.found) {
            fails.push(`「${label}」历史卡片缺少 tooltip 为「下载会议录像」的图标按钮`);
            await card.screenshot({ path: path.join(outDir, `TC-PM-005-${key}-card-no-download.png`) }).catch(() => {});
            continue;
          }
          const b = found.btn.first();
          const innerText = ((await b.innerText().catch(() => '')) || '').trim();
          const svgCount = await b.locator('svg').count().catch(() => 0);
          if (innerText.includes('下载')) fails.push(`「${label}」下载按钮仍是文字按钮（可见文本含「下载」：「${innerText}」）`);
          if (svgCount === 0) fails.push(`「${label}」下载按钮内未找到图标元素`);
          await b.hover({ timeout: 3000 }).catch(() => {});
          await uA.page.waitForTimeout(400);
          const tips = await readTooltips(uA.page);
          uiCheck[key] = { innerText, svgCount, tooltips: tips };
          if (!tips.includes('下载会议录像')) fails.push(`「${label}」下载按钮 hover tooltip 实际为 ${JSON.stringify(tips)}（应含精确「下载会议录像」）`);
          await uA.page.screenshot({ path: path.join(outDir, `TC-PM-005-${key}-download-tooltip.png`) }).catch(() => {});
          await uA.page.mouse.move(5, 5).catch(() => {});

          const dlResult = await clickAndVerifyDownload(uA.page, b);
          uiCheck[key].download = dlResult;
          if (!dlResult.ok) fails.push(`点击「${label}」下载图标按钮未拿到有效录制文件（${JSON.stringify(dlResult).slice(0, 220)}）`);
          await uA.page.keyboard.press('Escape').catch(() => {});
        }

        // Negative: no-recording card must NOT show download icon button
        const noCard = cardByTitle(uA.page, noRecTitle);
        if (await noCard.count()) {
          const fNo = await findIconButtonWithTooltip(uA.page, noCard.first(), '下载会议录像');
          if (fNo.found) fails.push('无云录制的历史卡片错误显示了「下载会议录像」按钮');
        } else {
          fails.push('测试用的无录制历史卡片未显示（测试数据异常）');
        }

        record('TC-PM-005', fails.length === 0, fails.length ? fails.join('；') : '本人预定与快速会议云录制均可在历史卡片用「下载会议录像」图标按钮真实下载（Web 域名 200 非空），越权与非录制条件全部正确拦截',
          { recDetails, itemSFields: itemS ? { has_recording: itemS.has_recording, is_owner: itemS.is_owner } : null, itemQFields: itemQ ? { has_recording: itemQ.has_recording, is_owner: itemQ.is_owner } : null, uiCheck });
      } catch (e) {
        record('TC-PM-005', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-PM-006 「查看纪要」图标按钮 + tooltip「查看会议纪要」
    // ------------------------------------------------------------------
    if (shouldRun('TC-PM-006')) {
      try {
        const u = await registerUser(browser, suffix, 'p6', 'user');
        const title = `PM纪要按钮_${suffix}`;
        insertEndedHistory(u, title, 50, 'ended');
        await openHomeTab(u.page, 'history');

        const fails = [];
        const hEl = u.page.locator('h3').filter({ hasText: title }).first();
        if (!(await hEl.count())) {
          fails.push('历史列表未找到测试会议卡片');
          record('TC-PM-006', false, fails.join('；'), {});
        } else {
          const card = hEl.locator('xpath=ancestor::div[.//button][1]').first();
          const btns = card.locator('button:visible');
          const btnTexts = [];
          for (let i = 0; i < (await btns.count()); i++) btnTexts.push(((await btns.nth(i).innerText().catch(() => '')) || '').trim());
          if (btnTexts.some((t) => t.includes('查看纪要'))) fails.push(`历史卡片仍存在含「查看纪要」文字的文字按钮（按钮文本=${JSON.stringify(btnTexts)}）`);

          const found = await findIconButtonWithTooltip(u.page, card, '查看会议纪要');
          if (!found.found) {
            fails.push(`找不到 tooltip 为「查看会议纪要」的图标按钮（当前按钮文本=${JSON.stringify(btnTexts)}）`);
            record('TC-PM-006', false, fails.join('；'), { btnTexts });
          } else {
            const b = found.btn.first();
            const txt = ((await b.innerText().catch(() => '')) || '').trim();
            const svg = await b.locator('svg').count().catch(() => 0);
            if (txt.includes('查看') || txt.includes('纪要')) fails.push(`「查看会议纪要」按钮仍含文字（innerText='${txt}'）`);
            if (svg === 0) fails.push('「查看会议纪要」按钮内无 svg 图标');
            const aria = await b.getAttribute('aria-label');
            await b.hover({ timeout: 3000 }).catch(() => {});
            await u.page.waitForTimeout(400);
            const tips = await readTooltips(u.page);
            if (!tips.includes('查看会议纪要')) fails.push(`hover tooltip 实际为 ${JSON.stringify(tips)}（应精确为「查看会议纪要」）`);
            await u.page.screenshot({ path: path.join(outDir, 'TC-PM-006-minutes-tooltip.png') }).catch(() => {});
            await u.page.mouse.move(5, 5).catch(() => {});

            await b.click({ timeout: 8000 }).catch(() => {});
            await u.page.waitForTimeout(1200);
            const dlg = u.page.locator('[role="dialog"], [aria-label="会议纪要详情"]').filter({ hasText: title }).first();
            const dlgOk = await dlg.isVisible().catch(() => false);
            if (!dlgOk) fails.push('点击「查看会议纪要」图标按钮后未打开包含该会议标题的纪要详情弹窗');
            await u.page.screenshot({ path: path.join(outDir, 'TC-PM-006-minutes-dialog-opened.png') }).catch(() => {});
            if (dlgOk) {
              const closeBtn = u.page.getByRole('button', { name: '关闭', exact: true }).first();
              if (await closeBtn.isVisible().catch(() => false)) await closeBtn.click();
              else await u.page.keyboard.press('Escape').catch(() => {});
              await u.page.waitForTimeout(600);
            }
            if (!fails.length) {
              record('TC-PM-006', true, '「查看纪要」已变为纯图标按钮（含 svg 图标、无可见文字），tooltip 精确为「查看会议纪要」，点击正常打开并关闭纪要详情弹窗', { aria, tooltips: tips, btnTexts });
            } else {
              record('TC-PM-006', false, fails.join('；'), { aria, tooltips: tips, btnTexts, dlgOk });
            }
          }
        }
      } catch (e) {
        record('TC-PM-006', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-PM-007 后台用户管理分页与邮箱跨页查询
    // ------------------------------------------------------------------
    if (shouldRun('TC-PM-007')) {
      try {
        const admin = await registerUser(browser, suffix, 'p7a', 'admin');
        const usernames = [];
        for (let i = 0; i < 23; i++) {
          const un = `pm7u_${suffix}_${String(i).padStart(2, '0')}`;
          usernames.push(un);
          const r = await nodeApi(admin.token, 'POST', '/api/v1/admin/users', { username: un, email: `${un}@example.com`, generate_password: true });
          if (r.status !== 200 && r.status !== 201) throw new Error(`后台创建测试用户 ${un} 失败 HTTP ${r.status}: ${JSON.stringify(r.json).slice(0, 120)}`);
          extraUsernames.add(un);
        }

        await openAdminSection(admin.page, '#/manager', '用户管理');
        const fails = [];
        const reqs = [];
        const onReq = (r) => { if (r.url().includes('/api/v1/admin/users')) reqs.push(r.url()); };
        admin.page.on('request', onReq);

        await admin.page.waitForTimeout(1200);
        const rows1 = await adminItems(admin.page);
        if (rows1.length > 10) fails.push(`用户管理第 1 页渲染行数=${rows1.length}（应 ≤10）`);

        // Click page 2 or next
        const nextBtn = admin.page.locator('button[aria-label="下一页"]:visible').first();
        if (!(await nextBtn.count()) || (await nextBtn.isDisabled())) {
          fails.push('用户管理分页栏「下一页」不存在或不可点击');
        } else {
          await nextBtn.click();
          await admin.page.waitForTimeout(1800);
          const rows2 = await adminItems(admin.page);
          const curPage = await getCurrentPageAria(admin.page);
          const reqPage2 = reqs.some((u0) => /[?&]page=2(&|$)/.test(u0));
          if (!reqPage2) fails.push('点击下一页未发出带 page=2 参数的 /api/v1/admin/users 请求');
          if (curPage !== '2') fails.push(`点击下一页后 aria-current="page" 为「${curPage}」（应=2）`);
          if (rows2.length && rows1.length && rows2[0] === rows1[0]) fails.push('翻到第 2 页后首行数据未变化');
        }

        // Email filter cross-page: reset to page 1, clear filters, search user #23 email
        const resetBtn = admin.page.locator('form[role="search"]').getByRole('button', { name: '重置', exact: true }).first();
        if (await resetBtn.count()) { await resetBtn.click(); await admin.page.waitForTimeout(1500); }
        // Ensure on page 1
        const curPAfterReset = await getCurrentPageAria(admin.page);
        if (curPAfterReset && curPAfterReset !== '1') {
          const p1Btn = admin.page.locator('button[aria-label="第 1 页"]:visible').first();
          if (await p1Btn.count() && !(await p1Btn.isDisabled())) { await p1Btn.click(); await admin.page.waitForTimeout(1500); }
        }

        const page1UsersRes = await nodeApi(admin.token, 'GET', '/api/v1/admin/users?page=1&page_size=10');
        const page1Names = new Set((page1UsersRes.json?.users || []).map((x) => x.username));
        const offPageUser = usernames.find((un) => !page1Names.has(un)) || usernames[22];
        const targetEmail = `${offPageUser}@example.com`;
        const emailInput = admin.page.locator('form[role="search"] input[placeholder="请输入邮箱"]').first();
        if (!(await emailInput.count())) fails.push('用户管理搜索栏找不到邮箱输入框');
        else {
          await emailInput.fill(targetEmail);
          await admin.page.locator('form[role="search"]').getByRole('button', { name: '搜索' }).first().click();
          await admin.page.waitForTimeout(1800);
          const fRows = await adminItems(admin.page);
          const matchedTarget = fRows.filter((t) => t.includes(offPageUser)).length;
          if (fRows.length !== 1 || matchedTarget !== 1) fails.push(`搜索不在第 1 页的用户（${offPageUser}）邮箱时显示 ${fRows.length} 行（应=1 行精确匹配，证明 email 走后端全量筛选而非只筛当前页）`);
          const pagAfterFilter = await countPaginationControls(admin.page);
          if (pagAfterFilter !== 0) fails.push(`筛选后仅剩 1 条结果仍显示分页按钮控件（控件数=${pagAfterFilter}）`);
        }

        if (await resetBtn.count()) { await resetBtn.click(); await admin.page.waitForTimeout(1600); }
        const rowsAfterReset = await adminItems(admin.page);
        const curAfterReset2 = await getCurrentPageAria(admin.page);
        if (rowsAfterReset.length !== 10 && rowsAfterReset.length > 0) fails.push(`重置后当前页行数=${rowsAfterReset.length}（预期恢复 10 条）`);
        if (curAfterReset2 && curAfterReset2 !== '1') fails.push(`重置后当前页未回到 1（当前 aria-current=${curAfterReset2}）`);

        admin.page.off('request', onReq);
        record('TC-PM-007', fails.length === 0, fails.length ? fails.join('；') : '后台用户管理受控分页、page=2 后端请求、邮箱全量筛选与重置回第 1 页全部正确',
          { rows1: rows1.length, targetMatchedEmail: targetEmail.replace(/@.*/, '@<domain>'), rowsAfterReset: rowsAfterReset.length, curAfterReset2 });
      } catch (e) {
        record('TC-PM-007', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-PM-008 后台预定/历史/权限/菜单分页修复
    // ------------------------------------------------------------------
    if (shouldRun('TC-PM-008')) {
      try {
        const admin = await registerUser(browser, suffix, 'p8a', 'admin');
        const fails = [];

        // Create 14 scheduled meetings under a normal test user so admin sees them in /api/v1/admin/meetings/scheduled
        const owner = await registerUser(browser, suffix, 'p8o', 'user');
        const schedItems = [];
        const tag = `PM后台分页预定${suffix}`;
        for (let i = 0; i < 14; i++) schedItems.push(await createSched(owner, `${tag}_${String(i).padStart(2, '0')}`, 120 + i * 4, 30));

        // Insert 56 ended history rows for pagination >5 pages window test
        for (let i = 0; i < 56; i++) {
          insertEndedHistory(owner, `PM后台分页历史_${suffix}_${String(i).padStart(2, '0')}`, 200 + i * 3, 'ended');
        }

        // 1) Admin scheduled page
        await openAdminSection(admin.page, '#/admin/scheduled', '会议预定');
        await admin.page.waitForTimeout(1000);
        const sRows1 = await adminItems(admin.page);
        if (sRows1.length > 10) fails.push(`后台会议预定第 1 页渲染了 ${sRows1.length} 行（>10，疑似全量渲染未按页切片）`);
        const sNext1 = admin.page.locator('button[aria-label="下一页"]:visible').first();
        if (!(await sNext1.count()) || (await sNext1.isDisabled())) {
          fails.push('后台会议预定分页「下一页」不存在或处于 disabled（写死 page=1 无回调）');
        } else {
          await sNext1.click();
          await admin.page.waitForTimeout(1800);
          const sCur = await getCurrentPageAria(admin.page);
          if (sCur !== '2') fails.push(`后台会议预定点下一页后 aria-current="page"='${sCur}'（应=2）`);
        }

        // Search specific tag -> filtered count and reset page 1
        const searchForm = admin.page.locator('form[role="search"]').first();
        const kwInput = searchForm.locator('input').first();
        await kwInput.fill(tag);
        await searchForm.getByRole('button', { name: '搜索' }).first().click();
        await admin.page.waitForTimeout(1600);
        const sFilteredRows = await adminItems(admin.page);
        const sCurAfterSearch = await getCurrentPageAria(admin.page);
        if (sFilteredRows.length !== 10) fails.push(`后台会议预定按标题关键词筛选（命中 14 条）后第 1 页显示 ${sFilteredRows.length} 行（应=10）`);
        if (sCurAfterSearch && sCurAfterSearch !== '1') fails.push(`后台会议预定搜索后页码未重置为 1（当前=${sCurAfterSearch}）`);
        // Reset -> should be back; then test total <= 10 pagination bar hidden via filtering to exact 1 item
        await searchForm.locator('button').filter({ hasText: '重置' }).first().click().catch(() => {});
        await admin.page.waitForTimeout(1400);
        const tagOne = `${tag}_03`;
        await kwInput.fill(tagOne);
        await searchForm.getByRole('button', { name: '搜索' }).first().click();
        await admin.page.waitForTimeout(1500);
        const sOneRows = await adminItems(admin.page);
        const sPagOne = await countPaginationControls(admin.page);
        if (sOneRows.length !== 1) fails.push(`后台会议预定精确关键词搜索命中数异常（=${sOneRows.length}，应=1）`);
        if (sPagOne !== 0) fails.push(`后台会议预定筛选后仅 1 条（≤10）仍显示分页控件（${sPagOne} 个）`);

        // 2) Admin history page - page window up to 6
        await openAdminSection(admin.page, '#/admin/history', '会议历史');
        await admin.page.waitForTimeout(1200);
        const hRows1 = await adminItems(admin.page);
        if (hRows1.length > 10) fails.push(`后台会议历史第 1 页渲染 ${hRows1.length} 行（>10，未按页切片）`);
        // Navigate to page 6 using next button up to 5 clicks
        let reachedPage = 1;
        for (let step = 0; step < 5; step++) {
          const nb = admin.page.locator('button[aria-label="下一页"]:visible').first();
          if (!(await nb.count()) || (await nb.isDisabled())) break;
          await nb.click();
          await admin.page.waitForTimeout(1400);
          const cp = Number(await getCurrentPageAria(admin.page));
          if (cp > reachedPage) reachedPage = cp;
          else break;
        }
        const p6BtnExists = (await admin.page.locator('button[aria-label="第 6 页"]:visible').count()) > 0;
        const curAt6 = await getCurrentPageAria(admin.page);
        if (reachedPage < 6) fails.push(`后台会议历史最多只能翻到第 ${reachedPage} 页（应可翻到第 6 页）`);
        if (!p6BtnExists) fails.push('后台会议历史第 6 页按钮未出现在 DOM 中（页码窗口写死只渲染 1..5）');
        if (curAt6 !== '6') fails.push(`后台会议历史当前页 aria-current="page"='${curAt6}'（应=6）`);
        const hRows6 = await adminItems(admin.page);
        if (hRows6.length > 10) fails.push(`后台会议历史第 6 页渲染 ${hRows6.length} 行（应 ≤10）`);
        if (hRows6.length && hRows1.length && hRows6[0] === hRows1[0]) fails.push('后台会议历史第 6 页首行与第 1 页相同（未真实切换数据）');

        // 3) Permissions & Menus pages generic consistency (total <= pageSize => no pagination controls)
        for (const [hashPath, title] of [['#/admin/permissions', '权限管理'], ['#/admin/menus', '菜单管理']]) {
          await openAdminSection(admin.page, hashPath, title);
          await admin.page.waitForTimeout(1000);
          const rows = await adminItems(admin.page);
          const pagC = await countPaginationControls(admin.page);
          if (rows.length > 10 && pagC === 0) fails.push(`后台「${title}」表格行数=${rows.length} >10 却无分页控件`);
          if (rows.length <= 10 && pagC !== 0) fails.push(`后台「${title}」当前数据行数=${rows.length} ≤10 仍显示分页控件（${pagC} 个）`);
          if (rows.length > 10) {
            if (rows.length > 10) fails.push(`后台「${title}」表格未按页切片（行数=${rows.length}）`);
          }
          // Search filter consistency
          const f = admin.page.locator('form[role="search"]').first();
          if (await f.count()) {
            await f.locator('input').first().fill('zzz_no_match_xyz');
            await f.getByRole('button', { name: '搜索' }).first().click();
            await admin.page.waitForTimeout(1000);
            const rAfter = await adminItems(admin.page);
            const pAfter = await countPaginationControls(admin.page);
            if (rAfter.length !== 0 || pAfter !== 0) fails.push(`后台「${title}」无匹配搜索后行数=${rAfter.length}、分页控件=${pAfter}（应均为 0）`);
            await f.locator('button').filter({ hasText: '重置' }).first().click().catch(() => {});
            await admin.page.waitForTimeout(800);
          }
        }

        record('TC-PM-008', fails.length === 0, fails.length ? fails.join('；') : '后台会议预定/历史/权限/菜单分页全部受控可用、按页切片 ≤10 行、页码窗口支持第 6 页、搜索与页码联动且 ≤10 不出分页控件',
          { sRows1: sRows1.length, sFilteredRows: sFilteredRows.length, sOneRows: sOneRows.length, sPagOne, hRows1: hRows1.length, reachedPage, p6BtnExists, curAt6, hRows6: hRows6.length });
      } catch (e) {
        record('TC-PM-008', false, `执行异常：${redact(e.message)}`);
      }
    }
  } finally {
    cleanupReport = await cleanupAll().catch((e) => ({ error: String(e) }));
    await browser.close().catch(() => {});
  }

  const ran = onlyCase ? results.filter((r) => r.id === onlyCase) : results;
  writeResults({ cleanup: cleanupReport });
  console.log('\n==================== PM 用例汇总 ====================');
  for (const r of ran) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.id}  ${r.name}`);
  console.log(`通过 ${ran.filter((r) => r.pass).length} / ${ran.length}，失败 ${ran.filter((r) => !r.pass).length}，清理核对: ${JSON.stringify(cleanupReport)}，证据目录: ${outDir}`);
  process.exit(ran.length > 0 && ran.every((r) => r.pass) && cleanupReport && !cleanupReport.leftoverTestUsers && !cleanupReport.leftoverRunningTestRooms ? 0 : 1);
}

main().catch((err) => {
  console.error(redact(`PM 脚本异常终止: ${err && err.stack ? err.stack : err}`));
  try { writeResults({ fatalError: String(err && err.message ? err.message : err) }); } catch {}
  process.exit(1);
});
