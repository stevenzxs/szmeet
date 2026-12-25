#!/usr/bin/env node
/**
 * 录制弹窗文案、屏幕录制更名、云录制可用性、房间视音流录制黑盒验收（TC-RC-001 ~ TC-RC-004）
 * 来源：2026-12-25 用户录制功能测试反馈。
 *
 * 用法（仓库根目录执行）：
 *   node docs/test/verify-recording-features.mjs                     # 跑全部 4 条（含真实录制产物验收，耗时较长）
 *   node docs/test/verify-recording-features.mjs --case TC-RC-001    # 单跑指定用例
 *   node docs/test/verify-recording-features.mjs --out-dir <目录>    # 证据输出目录（默认 gitignored artifacts/test-reports/rc-latest）
 *
 * 安全与边界：
 *  - 仅访问本地入口（默认 https://lan-meet.whclaw.top，PNM_WEB_URL 可覆盖本地地址，拒绝公网/生产）；
 *  - 使用项目官方门户快速会议入口（POST /api/v1/meetings/quick）创建真实会议并以门户 token 进房；
 *  - 临时账号、测试房、测试产生的录制 DB 行与本次新增录制文件均在 finally 精确清理，绝不动用户已有会议或录制；
 *  - 「屏幕录制」用例拦截 getDisplayMedia 返回 canvas 流，不弹系统选屏窗口、不落本地下载文件；
 *  - 不打印密码、密钥、access_token 或 JWT。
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
const devEnvPath = path.join(repoRoot, 'deploy/dev/.env');

const envFile = {};
for (const line of (await readFile(devEnvPath, 'utf8')).split(/\r?\n/)) {
  const m = line.match(/^([A-Za-z0-9_]+)=(.*)$/);
  if (m) envFile[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
}

const defaultDomain = envFile.DEV_PUBLIC_DOMAIN || 'lan-meet.whclaw.top';
const webBaseUrl = (process.env.PNM_WEB_URL || `https://${defaultDomain}`).replace(/\/$/, '');
const hostname = new URL(webBaseUrl).hostname;
const isLocalHost =
  ['localhost', '127.0.0.1', '::1'].includes(hostname) ||
  hostname === defaultDomain ||
  /\.(local|lan|internal)$/.test(hostname) ||
  /^192\.168\./.test(hostname) ||
  /^10\./.test(hostname) ||
  /^172\.(1[6-9]|2\d|3[01])\./.test(hostname);
if (!isLocalHost) {
  console.error(`拒绝在非本地地址执行录制回归: ${webBaseUrl}`);
  process.exit(2);
}

process.env.PNM_BASE_URL = webBaseUrl;
process.env.PLAYWRIGHT_BROWSERS_PATH ||= '0';
for (const k of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy']) delete process.env[k];

const CASE_IDS = ['TC-RC-001', 'TC-RC-002', 'TC-RC-003', 'TC-RC-004'];
const CASE_NAMES = {
  'TC-RC-001': '录制弹窗无「云记录」「本地录音·此装置」多余文字，「屏幕录制」更名与选项描述准确，含房间视音流选项',
  'TC-RC-002': '「屏幕录制」选项走屏幕捕获 getDisplayMedia 并保存到本地流程可启停（名称与行为一致）',
  'TC-RC-003': '「云录制：全屏」真实可用：不再报无录制设备、能开录停止并产出含音视频轨的录制文件',
  'TC-RC-004': '「房间视音流」录制能力闭环：纯视音布局不渲染界面工具栏，多人房间音视频录制成功产出文件',
};
const argv = process.argv.slice(2);
const caseIdx = argv.indexOf('--case');
const onlyCase = caseIdx >= 0 ? argv[caseIdx + 1] : null;
if (onlyCase && !CASE_IDS.includes(onlyCase)) {
  console.error(`未知用例 ${onlyCase}`);
  process.exit(2);
}
const outIdx = argv.indexOf('--out-dir');
const outDir = path.resolve(repoRoot, outIdx >= 0 ? argv[outIdx + 1] : 'artifacts/test-reports/rc-latest');
fs.mkdirSync(outDir, { recursive: true });

function redact(s) {
  const secrets = [envFile.MARIADB_ROOT_PASSWORD, envFile.PNM_API_SECRET, envFile.PNM_API_KEY].filter(Boolean)
    .map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  let out = String(s)
    .replace(/access_token=[^\s"'&)#]+/g, 'access_token=<redacted>')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>')
    .replace(/RcTest![A-Za-z0-9]+/g, '<redacted-pwd>');
  for (const pat of secrets) out = out.replace(new RegExp(pat, 'g'), '<redacted>');
  return out;
}

const results = [];
function record(id, pass, detail, evidence = {}) {
  const r = { id, name: CASE_NAMES[id], pass: Boolean(pass), detail: redact(detail), evidence: JSON.parse(redact(JSON.stringify(evidence))) };
  results.push(r);
  console.log(`[${r.pass ? 'PASS' : 'FAIL'}] ${r.id} ${r.name} — ${r.detail}`);
  writeResults();
  return r;
}

function writeResults(extra = {}) {
  const list = onlyCase ? results.filter((r) => r.id === onlyCase) : results;
  const ordered = onlyCase ? list : CASE_IDS.map((id) => list.find((r) => r.id === id)).filter(Boolean);
  fs.writeFileSync(
    path.join(outDir, 'rc-results.json'),
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      webBaseUrl,
      total: ordered.length,
      passed: ordered.filter((r) => r.pass).length,
      failed: ordered.filter((r) => !r.pass).length,
      results: ordered,
      ...extra,
    }, null, 2),
  );
}

const shouldRun = (id) => !onlyCase || onlyCase === id;

function dbQuery(sql) {
  return execFileSync(
    'docker',
    ['compose', '-f', 'deploy/dev/compose.yaml', '--env-file', 'deploy/dev/.env', 'exec', '-T', 'db',
      'mariadb', '-uroot', `-p${envFile.MARIADB_ROOT_PASSWORD}`, 'plugnmeet', '-N', '-B', '-e', sql],
    { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();
}

async function postSigned(pathname, payload) {
  const body = JSON.stringify(payload);
  const signature = createHmac('sha256', envFile.PNM_API_SECRET).update(body).digest('hex');
  const res = await fetch(`http://127.0.0.1:18080${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'API-KEY': envFile.PNM_API_KEY, 'HASH-SIGNATURE': signature },
    body,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = {}; }
  return { status: res.status, data };
}

async function apiInPage(page, method, apiPath, body) {
  return page.evaluate(
    async ({ m, p, b }) => {
      const base = ((window.plugNmeetConfig && window.plugNmeetConfig.serverUrl) || window.location.origin).replace(/\/$/, '');
      const t = localStorage.getItem('pnm_session') || sessionStorage.getItem('pnm_session');
      const headers = {};
      if (b !== undefined) headers['Content-Type'] = 'application/json';
      if (t) headers.Authorization = `Bearer ${t}`;
      const r = await fetch(`${base}${p}`, { method: m, headers, body: b !== undefined ? JSON.stringify(b) : undefined });
      const j = await r.json().catch(() => ({}));
      if (j && typeof j === 'object') delete j.token;
      return { status: r.status, data: j };
    },
    { m: method, p: apiPath, b: body },
  );
}

// 注意：quick token 不能从上面脱敏 api 里返回，单独在页面内取 token 保存在 window.__rcQuickToken
async function createPortalQuickRoom(browser, suffix, label) {
  const { registerViaUi } = await import(pathToFileURL(path.join(repoRoot, 'scripts/smoke-portal.mjs')).href);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', permissions: ['microphone', 'camera'] });
  const portalPage = await ctx.newPage();
  const uName = `rcu_${label}_${suffix}`.replace(/[^a-z0-9_]/g, '').slice(0, 32);
  const pwd = `RcTest!${suffix}${label}aA1`;
  await registerViaUi(portalPage, uName, `${uName}@example.com`, pwd);
  dbQuery(`UPDATE pnm_product_users SET role='admin' WHERE username='${uName}'`);
  await portalPage.goto(`${webBaseUrl}/portal.html#/home`, { waitUntil: 'domcontentloaded' });
  await portalPage.waitForTimeout(1500);
  const roomId = await portalPage.evaluate(async () => {
    const base = ((window.plugNmeetConfig && window.plugNmeetConfig.serverUrl) || window.location.origin).replace(/\/$/, '');
    const t = localStorage.getItem('pnm_session') || sessionStorage.getItem('pnm_session');
    const r = await fetch(`${base}/api/v1/meetings/quick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
      body: '{}',
    });
    const j = await r.json();
    window.__rcQuickToken = j.token || '';
    return String(j.room_id || '');
  });
  if (!roomId || !(await portalPage.evaluate(() => Boolean(window.__rcQuickToken)))) {
    await ctx.close().catch(() => {});
    dbQuery(`DELETE FROM pnm_product_users WHERE username='${uName}'`);
    throw new Error('官方门户快速会议创建失败');
  }
  return { ctx, portalPage, roomId, uName };
}

async function ensureInsideRoom(page, allowNoFooter = false) {
  await page.waitForTimeout(1800);
  if (!(await page.locator('#main-footer').isVisible().catch(() => false))) {
    const enableBtn = page.getByRole('button', { name: /启用麦克风和摄像头/ }).first();
    if (await enableBtn.isVisible().catch(() => false)) await enableBtn.click();
    const joinBtn = page.getByRole('button', { name: /^(加入|Join)$/ }).first();
    if (await joinBtn.waitFor({ state: 'visible', timeout: 12000 }).then(() => true).catch(() => false)) await joinBtn.click();
    else {
      const audioOnly = page.getByRole('button', { name: /仅收听/ }).first();
      if (await audioOnly.isVisible().catch(() => false)) await audioOnly.click();
    }
  }
  if (!allowNoFooter) {
    await page.locator('#main-footer').waitFor({ state: 'visible', timeout: 35000 });
  } else {
    await page.waitForFunction(() => Boolean(document.getElementById('main-footer')) || Boolean(document.querySelector('[data-room-av-only]')) || Boolean(document.querySelector('#main-header')), null, { timeout: 35000 });
  }
  await page.waitForTimeout(1200);
}

async function launchRoomFromToken(browser, token, extraQuery = '', permissions = true) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', permissions: permissions ? ['microphone', 'camera'] : [] });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  try {
    await page.goto(`${webBaseUrl}/?access_token=${encodeURIComponent(token)}${extraQuery}`, { waitUntil: 'domcontentloaded' });
    await ensureInsideRoom(page, extraQuery.includes('room_av_only'));
    return { ctx, page };
  } catch (e) {
    await page.screenshot({ path: path.join(outDir, `launch-fail-${Date.now()}.png`) }).catch(() => {});
    await ctx.close().catch(() => {});
    throw e;
  }
}

async function getQuickTokenInCtx(ctx) {
  const pages = ctx.pages();
  const p = pages[0];
  return p.evaluate(() => window.__rcQuickToken || '');
}

async function getJoinTokenSigned(roomId, name, isAdmin) {
  const r = await postSigned('/auth/room/getJoinToken', {
    room_id: roomId,
    user_info: { name, user_id: 'rcu' + randomUUID().replace(/-/g, '').slice(0, 12), is_admin: Boolean(isAdmin) },
  });
  return r.data?.token || '';
}

async function endRoomById(roomId) {
  await postSigned('/auth/room/endRoom', { room_id: roomId }).catch(() => null);
}

async function getRoomRecordingFlag(roomId) {
  try {
    return dbQuery(`SELECT is_recording FROM pnm_room_info WHERE roomId = '${roomId}' LIMIT 1;`) === '1';
  } catch {
    return false;
  }
}

function touchMarker(roomId) {
  execFileSync('docker', ['exec', 'plugnmeet-dev-plugnmeet-api-1', 'touch', `/tmp/rc_marker_${roomId}`], { stdio: 'pipe' });
}

function findNewRecordings(roomId) {
  try {
    const out = execFileSync('docker', ['exec', 'plugnmeet-dev-plugnmeet-api-1', 'sh', '-c', `find /app/recording_files -type f -newer /tmp/rc_marker_${roomId} 2>/dev/null`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    return out ? out.split('\n').filter(Boolean) : [];
  } catch {
    return [];
  }
}

function fileSizeInApi(f) {
  if (!f.startsWith('/app/recording_files/') || f.includes('..')) return 0;
  try {
    return Number(execFileSync('docker', ['exec', 'plugnmeet-dev-plugnmeet-api-1', 'stat', '-c', '%s', f], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim());
  } catch { return 0; }
}

function ffprobeCodecs(filePath) {
  try {
    const ps = execFileSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' }).split('\n').filter(Boolean);
    const recContainer = ps.find((n) => n.includes('recorder'));
    if (recContainer) {
      return execFileSync('docker', ['exec', recContainer, 'ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', filePath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000 }).trim().split(/\s+/).filter(Boolean);
    }
  } catch { /* ignore */ }
  return [];
}

function extractFrameToHost(filePath, outName) {
  try {
    const ps = execFileSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' }).split('\n').filter(Boolean);
    const recContainer = ps.find((n) => n.includes('recorder'));
    if (!recContainer || !filePath.startsWith('/app/recording_files/') || filePath.includes('..')) return null;
    const tmp = `/tmp/rc_thumb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.png`;
    try {
      execFileSync('docker', ['exec', recContainer, 'ffmpeg', '-y', '-loglevel', 'error', '-i', filePath, '-ss', '4', '-frames:v', '1', tmp], { timeout: 30000, stdio: 'pipe' });
    } catch {
      execFileSync('docker', ['exec', recContainer, 'ffmpeg', '-y', '-loglevel', 'error', '-i', filePath, '-frames:v', '1', tmp], { timeout: 30000, stdio: 'pipe' });
    }
    const dest = path.join(outDir, outName);
    execFileSync('docker', ['cp', `${recContainer}:${tmp}`, dest], { timeout: 20000, stdio: 'pipe' });
    execFileSync('docker', ['exec', recContainer, 'rm', '-f', tmp], { stdio: 'pipe' });
    return fs.existsSync(dest) ? outName : null;
  } catch {
    return null;
  }
}


function audioMeanVolumeDb(filePath) {
  try {
    const ps = execFileSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' }).split('\n').filter(Boolean);
    const recContainer = ps.find((n) => n.includes('recorder'));
    if (!recContainer || !filePath.startsWith('/app/recording_files/') || filePath.includes('..')) return null;
    const r = spawnSync('docker', ['exec', recContainer, 'ffmpeg', '-i', filePath, '-af', 'volumedetect', '-vn', '-f', 'null', '-'], { encoding: 'utf8', timeout: 30000 });
    const out = `${r.stdout || ''}\n${r.stderr || ''}`;
    const m = out.match(/mean_volume:\s*(-?[0-9.]+|-inf)\s*dB/);
    return m ? (m[1] === '-inf' ? -Infinity : Number(m[1])) : null;
  } catch {
    return null;
  }
}

function cleanupRoomData(roomId, uNames, files) {
  try { dbQuery(`DELETE FROM pnm_scheduled_meetings WHERE room_id = '${roomId}';`); } catch { /* ignore */ }
  try {
    const fks = dbQuery("SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE REFERENCED_TABLE_NAME='pnm_recordings' AND TABLE_SCHEMA=DATABASE();");
    if (fks === '0') dbQuery(`DELETE FROM pnm_recordings WHERE room_id = '${roomId}';`);
  } catch { /* ignore */ }
  const safeUsers = (uNames || []).filter((u) => /^rcu_[a-z0-9_]{1,28}$/.test(u));
  if (safeUsers.length) {
    try { dbQuery(`DELETE FROM pnm_product_users WHERE username IN (${safeUsers.map((u) => `'${u}'`).join(',')});`); } catch { /* ignore */ }
  }
  for (const f of (files || []).filter((x) => x.startsWith('/app/recording_files/') && !x.includes('..'))) {
    try { execFileSync('docker', ['exec', 'plugnmeet-dev-plugnmeet-api-1', 'rm', '-f', '--', f, `${f}.json`], { stdio: 'pipe' }); } catch { /* ignore */ }
  }
  try { execFileSync('docker', ['exec', 'plugnmeet-dev-plugnmeet-api-1', 'rm', '-f', `/tmp/rc_marker_${roomId}`], { stdio: 'pipe' }); } catch { /* ignore */ }
  try { execFileSync('docker', ['exec', 'plugnmeet-dev-plugnmeet-api-1', 'sh', '-c', 'find /app/recording_files -depth -mindepth 1 -type d -empty -delete 2>/dev/null'], { stdio: 'pipe' }); } catch { /* ignore */ }
}

async function openRecordingModal(page) {
  await page.locator('#main-header button.recorder-icon').first().click();
  await page.locator('input[name="recording-type"]').first().waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(400);
}

function getModalRoot(page) {
  return page.locator('div:has(input[name="recording-type"]):has(button[type="submit"])').last();
}

async function readOptionBlocks(page) {
  return page.evaluate(() => {
    return Array.from(document.querySelectorAll('input[name="recording-type"]')).map((r) => {
      const card = r.closest('div.relative.my-2') || r.parentElement?.parentElement?.parentElement || r.parentElement;
      const labelEl = r.id ? document.querySelector(`label[for="${r.id}"]`) : null;
      return {
        id: r.id,
        value: String(r.value),
        label: labelEl ? (labelEl.innerText || '').trim() : '',
        blockText: card ? (card.innerText || '').replace(/\s+/g, ' ').trim() : '',
      };
    });
  });
}

async function selectRadioByLabelText(modal, matchText) {
  const labels = modal.locator('label');
  const n = await labels.count();
  for (let i = 0; i < n; i++) {
    const t = (await labels.nth(i).innerText()).trim();
    if (t.includes(matchText)) {
      const forId = await labels.nth(i).getAttribute('for');
      await modal.locator(`label[for="${forId}"]`).click();
      return true;
    }
  }
  return false;
}

async function clickModalStartRecording(modal) {
  await modal.locator('button[type="submit"]').filter({ hasText: '开始录制' }).first().click();
}

async function main() {
  const e2eRequire = createRequire(path.join(repoRoot, 'tools/e2e/package.json'));
  const { chromium } = e2eRequire('playwright');
  const browser = await chromium.launch({ headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const suffix = Date.now().toString(36).slice(-5);

  // ------------------------------------------------------------------
  // TC-RC-001 弹窗文案与选项结构
  // ------------------------------------------------------------------
  if (shouldRun('TC-RC-001')) {
    let room = null;
    let files = [];
    try {
      room = await createPortalQuickRoom(browser, suffix, 'dlg');
      const { ctx, portalPage } = room;
      const tk = await getQuickTokenInCtx(ctx);
      await portalPage.close();
      const { page } = await launchRoomFromToken(browser, tk, '', true);
      await page.locator('#main-header button.recorder-icon').first().click();
      await page.locator('input[name="recording-type"]').first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(500);

      const options = await readOptionBlocks(page);
      const dialogText = options.map((o) => o.blockText).join('\n');
      const allText = (await page.locator('body').innerText());
      await page.screenshot({ path: path.join(outDir, 'TC-RC-001-recording-dialog.png') }).catch(() => {});

      const fails = [];
      for (const bad of ['云记录', '本地录音', '此装置']) {
        if (allText.includes(bad)) fails.push(`弹窗仍包含应删除文字「${bad}」`);
      }
      const cloudFull = options.find((o) => o.label.includes('云录制：全屏'));
      const screenOpt = options.find((o) => o.label === '屏幕录制');
      const avOpt = options.find((o) => o.label.includes('房间视音流'));
      if (options.some((o) => o.label.includes('录制到您的计算机'))) fails.push('仍存在未更名选项「录制到您的计算机」');
      if (!screenOpt) fails.push(`未找到更名为「屏幕录制」的选项（当前选项=${JSON.stringify(options.map((o) => o.label))}）`);
      else {
        if (!screenOpt.blockText.includes('屏幕')) fails.push('「屏幕录制」描述未说明录屏幕');
        if (!screenOpt.blockText.includes('设备')) fails.push('「屏幕录制」描述未说明保存到设备');
      }
      if (!cloudFull) fails.push('未找到「云录制：全屏」选项');
      if (!avOpt) fails.push('缺少只录会议视音流的「房间视音流录制」选项');
      else {
        if (!avOpt.blockText.includes('视频')) fails.push('房间视音流描述未提及视频');
        if (!/(音频|语音|声音|发言)/.test(avOpt.blockText)) fails.push('房间视音流描述未提及多人音频/发言');
        if (!/桌面/.test(avOpt.blockText)) fails.push('房间视音流描述未说明与录桌面的区别（不录桌面）');
      }
      void dialogText;
      record('TC-RC-001', fails.length === 0, fails.length ? fails.join('；') : `弹窗无多余分组文字与旧名，选项准确：${JSON.stringify(options.map((o) => o.label))}`, { options });
      await page.context().close().catch(() => {});
    } catch (e) {
      record('TC-RC-001', false, `执行异常：${redact(e.message)}`);
    } finally {
      if (room) {
        await endRoomById(room.roomId);
        cleanupRoomData(room.roomId, [room.uName], files);
      }
    }
  }

  // ------------------------------------------------------------------
  // TC-RC-002 「屏幕录制」名称与 getDisplayMedia 行为一致
  // ------------------------------------------------------------------
  if (shouldRun('TC-RC-002')) {
    let room = null;
    let screenCtx = null;
    try {
      room = await createPortalQuickRoom(browser, suffix, 'scr');
      const { ctx: roomOwnerCtx } = room;
      const tk = await getQuickTokenInCtx(roomOwnerCtx);
      await roomOwnerCtx.close();

      screenCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', permissions: ['microphone', 'camera'] });
      await screenCtx.addInitScript(() => {
        window.__getDisplayMediaCalls = 0;
        let canvas = null;
        const getCanvasStream = () => {
          if (!canvas) {
            canvas = document.createElement('canvas');
            canvas.width = 640; canvas.height = 360;
            const c2d = canvas.getContext('2d');
            let n = 0;
            setInterval(() => { c2d.fillStyle = `hsl(${(n++ * 17) % 360},70%,50%)`; c2d.fillRect(0, 0, 640, 360); }, 100);
          }
          return canvas.captureStream(10);
        };
        if (navigator.mediaDevices) {
          navigator.mediaDevices.getDisplayMedia = async () => {
            window.__getDisplayMediaCalls += 1;
            return getCanvasStream();
          };
        }
        const origClick = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () { if (this && this.download) return; return origClick.call(this); };
      });
      const mp = await screenCtx.newPage();
      await mp.goto(`${webBaseUrl}/?access_token=${encodeURIComponent(tk)}`, { waitUntil: 'domcontentloaded' });
      await ensureInsideRoom(mp, false);

      await mp.locator('#main-header button.recorder-icon').first().click();
      await mp.locator('input[name="recording-type"]').first().waitFor({ state: 'visible', timeout: 10000 });
      await mp.waitForTimeout(300);
      const labels = (await readOptionBlocks(mp)).map((o) => o.label);
      const fails = [];
      const modal = getModalRoot(mp);
      const picked = await selectRadioByLabelText(modal, '屏幕录制');
      if (!picked) fails.push(`找不到「屏幕录制」选项（当前选项=${JSON.stringify(labels)}）`);
      else {
        await clickModalStartRecording(modal);
        await mp.waitForTimeout(2000);
        const calls = await mp.evaluate(() => window.__getDisplayMediaCalls || 0);
        if (calls < 1) fails.push('开始「屏幕录制」后未调用 getDisplayMedia');
        const stopAppeared = await mp.locator('#main-header button.recorder-icon[aria-label="停止录制"]').waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false);
        if (!stopAppeared) fails.push('开始后未进入「停止录制」状态');
        await mp.screenshot({ path: path.join(outDir, 'TC-RC-002-screen-recording-active.png') }).catch(() => {});
        if (stopAppeared) {
          await mp.locator('#main-header button.recorder-icon').first().click();
          await mp.waitForTimeout(2000);
          if (await mp.locator('#main-header button.recorder-icon[aria-label="停止录制"]').isVisible().catch(() => false)) fails.push('停止后未恢复正常状态');
        }
      }
      record('TC-RC-002', fails.length === 0, fails.length ? fails.join('；') : '「屏幕录制」确实走 getDisplayMedia 屏幕捕获可正常启停（已 mock 避免真实桌面弹窗与下载）', { labels });
    } catch (e) {
      record('TC-RC-002', false, `执行异常：${redact(e.message)}`);
    } finally {
      if (screenCtx) await screenCtx.close().catch(() => {});
      if (room) {
        await endRoomById(room.roomId);
        cleanupRoomData(room.roomId, [room.uName], []);
      }
    }
  }

  // ------------------------------------------------------------------
  // TC-RC-003 云录制真实可用闭环
  // ------------------------------------------------------------------
  if (shouldRun('TC-RC-003')) {
    let room = null;
    let files = [];
    let roomCtx = null;
    try {
      room = await createPortalQuickRoom(browser, suffix, 'cld');
      const tk = await getQuickTokenInCtx(room.ctx);
      await room.ctx.close();
      room.ctx = null;
      const launched = await launchRoomFromToken(browser, tk, '', true);
      roomCtx = launched.ctx;
      const mainPage = launched.page;
      await mainPage.waitForTimeout(1000);

      touchMarker(room.roomId);
      await openRecordingModal(mainPage);
      const modal = getModalRoot(mainPage);
      await selectRadioByLabelText(modal, '云录制：全屏');
      await clickModalStartRecording(modal);

      let startFailed = '';
      for (let i = 0; i < 20; i++) {
        await mainPage.waitForTimeout(500);
        const txt = await mainPage.locator('body').innerText();
        if (txt.includes('没有可用的录制设备') || txt.includes('no-recorder-available')) {
          startFailed = '页面提示「没有可用的录制设备」（本地无可用录制服务）';
          break;
        }
      }
      if (startFailed) {
        record('TC-RC-003', false, `云录制开始失败：${startFailed}`, {});
      } else {
        let started = false;
        for (let i = 0; i < 60; i++) {
          if (await getRoomRecordingFlag(room.roomId)) { started = true; break; }
          await mainPage.waitForTimeout(1000);
        }
        if (!started) {
          await mainPage.screenshot({ path: path.join(outDir, 'TC-RC-003-cloud-not-started.png') }).catch(() => {});
          record('TC-RC-003', false, '云录制开始后 60s 内房间未进入 is_recording=1 录制态（且无设备/未启动）');
        } else {
          await mainPage.waitForTimeout(10000);
          await mainPage.screenshot({ path: path.join(outDir, 'TC-RC-003-cloud-recording-active.png') }).catch(() => {});
          await mainPage.locator('#main-header button.recorder-icon').first().click({ timeout: 20000 }).catch(() => {});
          let stopped = false;
          for (let i = 0; i < 60; i++) {
            await mainPage.waitForTimeout(2000);
            if (!(await getRoomRecordingFlag(room.roomId))) { await mainPage.waitForTimeout(5000); stopped = true; break; }
          }
          files = findNewRecordings(room.roomId).filter((f) => /\.(mp4|webm|mkv)$/i.test(f));
          const sizes = files.map((f) => ({ f, size: fileSizeInApi(f) }));
          const nonEmpty = sizes.filter((x) => x.size > 20000);
          const codecs = nonEmpty.length ? ffprobeCodecs(nonEmpty[0].f) : [];
          const frameFile = nonEmpty.length ? extractFrameToHost(nonEmpty[0].f, 'TC-RC-003-recorded-frame.png') : null;
          const meanVolDb = nonEmpty.length ? audioMeanVolumeDb(nonEmpty[0].f) : null;
          const fails = [];
          if (!stopped) fails.push('停止后 120s 内未退出录制态');
          if (!nonEmpty.length) fails.push(`未找到本次新增非空录制文件（${JSON.stringify(sizes)}）`);
          if (nonEmpty.length && codecs.length && (!codecs.includes('video') || !codecs.includes('audio'))) fails.push(`产物缺少音视频轨（${JSON.stringify(codecs)}）`);
          if (meanVolDb === null || meanVolDb === -Infinity || meanVolDb < -60) fails.push(`音轨静音或未测得有效音量（mean_volume=${meanVolDb}dB）`);
          record('TC-RC-003', fails.length === 0, fails.length ? fails.join('；') : `云录制端到端可用：开录→录制约 10s→停止收尾→产出文件 ${nonEmpty.map((x) => `${path.basename(x.f)}(${x.size}B)`).join(',')}，ffprobe=${JSON.stringify(codecs)}，音轨 mean_volume=${meanVolDb}dB（非静音）`, { stopped, sizes, codecs, meanVolDb, frameFile });
        }
      }
    } catch (e) {
      record('TC-RC-003', false, `执行异常：${redact(e.message)}`);
    } finally {
      if (roomCtx) await roomCtx.close().catch(() => {});
      if (room) {
        await endRoomById(room.roomId);
        await new Promise((r) => setTimeout(r, 3000));
        cleanupRoomData(room.roomId, [room.uName], files);
      }
    }
  }

  // ------------------------------------------------------------------
  // TC-RC-004 房间视音流录制闭环（纯视音布局 + 多人房间音视频录制）
  // ------------------------------------------------------------------
  if (shouldRun('TC-RC-004')) {
    let room = null;
    let mainCtx = null;
    let guestCtx = null;
    let layoutCtx = null;
    let files = [];
    try {
      room = await createPortalQuickRoom(browser, suffix, 'av');
      const tk = await getQuickTokenInCtx(room.ctx);
      // 主持人经门户 token 开 fake 音视频进房
      const launchedHost = await launchRoomFromToken(browser, tk, '', true);
      mainCtx = launchedHost.ctx;
      const mainPage = launchedHost.page;

      // 非主持人参与者经签名 token 带 fake 音视频进房
      const guestTk = await getJoinTokenSigned(room.roomId, `RCGuest_${suffix}`, false);
      const launchedGuest = await launchRoomFromToken(browser, guestTk, '', true);
      guestCtx = launchedGuest.ctx;
      await mainPage.waitForTimeout(2000);

      // Part A：纯视音布局（参数 room_av_only=1 打开并经正常预检进房）
      const viewTk = await getJoinTokenSigned(room.roomId, `RCView_${suffix}`, false);
      const launchedView = await launchRoomFromToken(browser, viewTk, '&room_av_only=1', true);
      layoutCtx = launchedView.ctx;
      const layoutPage = launchedView.page;

      const layoutInfo = await layoutPage.evaluate(() => {
        const marked = document.querySelector('[data-room-av-only="true"], [data-room-av-only="1"], [data-room-av-only]');
        const footer = document.getElementById('main-footer');
        const footerVisible = footer ? footer.getClientRects().length > 0 && getComputedStyle(footer).display !== 'none' : false;
        const chatInput = document.getElementById('message-textarea');
        const chatVisible = chatInput ? chatInput.getClientRects().length > 0 : false;
        return { hasMarker: Boolean(marked), footerVisible, chatVisible };
      });
      await layoutPage.screenshot({ path: path.join(outDir, 'TC-RC-004-room-av-only-layout.png') }).catch(() => {});

      const normalFooterVisible = await mainPage.locator('#main-footer').isVisible().catch(() => false);
      const partAFails = [];
      if (!layoutInfo.hasMarker) partAFails.push('带 room_av_only=1 进房后未渲染纯视音录制布局标记 data-room-av-only');
      if (layoutInfo.footerVisible || layoutInfo.chatVisible) partAFails.push(`纯视音布局仍显示界面工具栏（footer=${layoutInfo.footerVisible}, chat=${layoutInfo.chatVisible}）`);
      if (!normalFooterVisible) partAFails.push('正常页面底部工具栏异常不可见');

      await openRecordingModal(mainPage);
      const avOptionExists = (await readOptionBlocks(mainPage)).some((o) => o.label.includes('房间视音流'));

      if (partAFails.length || !avOptionExists) {
        if (!avOptionExists) partAFails.push('录制弹窗无「房间视音流」录制选项');
        record('TC-RC-004', false, partAFails.join('；'), { layoutInfo, avOptionExists });
      } else {
        const modal = getModalRoot(mainPage);
        await selectRadioByLabelText(modal, '房间视音流');
        touchMarker(room.roomId);
        await clickModalStartRecording(modal);
        let started = false;
        for (let i = 0; i < 60; i++) {
          await mainPage.waitForTimeout(1000);
          if (await getRoomRecordingFlag(room.roomId)) { started = true; break; }
        }
        if (!started) {
          record('TC-RC-004', false, '选择「房间视音流录制」后 60s 内未进入 is_recording=1 录制态', { layoutInfo });
        } else {
          await mainPage.waitForTimeout(10000);
          await mainPage.locator('#main-header button.recorder-icon').first().click({ timeout: 20000 }).catch(() => {});
          let stopped = false;
          for (let i = 0; i < 60; i++) {
            await mainPage.waitForTimeout(2000);
            if (!(await getRoomRecordingFlag(room.roomId))) { await mainPage.waitForTimeout(5000); stopped = true; break; }
          }
          files = findNewRecordings(room.roomId).filter((f) => /\.(mp4|webm|mkv)$/i.test(f));
          const sizes = files.map((f) => ({ f, size: fileSizeInApi(f) }));
          const nonEmpty = sizes.filter((x) => x.size > 20000);
          const codecs = nonEmpty.length ? ffprobeCodecs(nonEmpty[0].f) : [];
          const frameFile = nonEmpty.length ? extractFrameToHost(nonEmpty[0].f, 'TC-RC-004-recorded-frame.png') : null;
          const meanVolDb = nonEmpty.length ? audioMeanVolumeDb(nonEmpty[0].f) : null;
          const fails = [];
          if (!stopped) fails.push('停止后未正常退出录制态');
          if (!nonEmpty.length) fails.push(`未产出非空录制文件（${JSON.stringify(sizes)}）`);
          if (nonEmpty.length && codecs.length && (!codecs.includes('video') || !codecs.includes('audio'))) fails.push(`产物缺少音视频轨（${JSON.stringify(codecs)}）`);
          if (meanVolDb === null || meanVolDb === -Infinity || meanVolDb < -60) fails.push(`音轨静音或未测得有效音量（mean_volume=${meanVolDb}dB）`);
          record('TC-RC-004', fails.length === 0, fails.length ? fails.join('；') : `房间视音流录制闭环通过：纯视音布局（无工具栏）生效，多人房间视音录制成功产出文件 ${nonEmpty.map((x) => `${path.basename(x.f)}(${x.size}B)`).join(',')}，流=${JSON.stringify(codecs)}，音轨 mean_volume=${meanVolDb}dB（非静音）`, { layoutInfo, sizes, codecs, meanVolDb, frameFile });
        }
      }
    } catch (e) {
      record('TC-RC-004', false, `执行异常：${redact(e.message)}`);
    } finally {
      if (layoutCtx) await layoutCtx.close().catch(() => {});
      if (guestCtx) await guestCtx.close().catch(() => {});
      if (mainCtx) await mainCtx.close().catch(() => {});
      if (room) {
        if (room.ctx) await room.ctx.close().catch(() => {});
        await endRoomById(room.roomId);
        await new Promise((r) => setTimeout(r, 3000));
        cleanupRoomData(room.roomId, [room.uName], files);
      }
    }
  }

  await browser.close().catch(() => {});
  const ran = onlyCase ? results.filter((r) => r.id === onlyCase) : results;
  console.log('\n==================== RC 用例汇总 ====================');
  for (const r of ran) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.id}  ${r.name}`);
  console.log(`通过 ${ran.filter((r) => r.pass).length} / ${ran.length}，失败 ${ran.filter((r) => !r.pass).length}，证据目录: ${outDir}`);
  process.exit(ran.length > 0 && ran.every((r) => r.pass) ? 0 : 1);
}

main().catch((err) => {
  console.error(redact(`RC 脚本异常终止: ${err && err.stack ? err.stack : err}`));
  try { writeResults({ fatalError: String(err && err.message ? err.message : err) }); } catch {}
  process.exit(1);
});
