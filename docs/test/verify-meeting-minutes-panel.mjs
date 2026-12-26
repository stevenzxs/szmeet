#!/usr/bin/env node
/**
 * 会议纪要右侧面板精简、语音转写文字流、周期总结卡片与异步启停黑盒验收（TC-MI-001 ~ TC-MI-007）
 * 来源：2026-12-25/26 用户测试反馈（右侧框精简三区块、转写文字格式与吸底、可折叠总结卡保留、工具栏即启停与异步不卡）。
 *
 * 用法（仓库根目录执行）：
 *   node docs/test/verify-meeting-minutes-panel.mjs                      # 全量 7 条
 *   node docs/test/verify-meeting-minutes-panel.mjs --case TC-MI-002      # 单跑指定用例（自带完整前置）
 *   node docs/test/verify-meeting-minutes-panel.mjs --out-dir <目录>      # 证据目录（默认 gitignored artifacts/test-reports/mi-latest）
 *
 * 安全与边界：
 *  - 仅访问本地 deploy/dev（默认 https://lan-meet.whclaw.top 与 http://127.0.0.1:18080，拒绝非本地）；
 *  - 使用脚本自建的临时测试账号与测试房（绝不使用任何外部粘贴 token）；测完结束测试房、清理残留 agent 任务、测试预定行与临时账号；
 *  - 不打印、不写入 token/JWT/密码/密钥；语音样本复用本地合成中文语音 artifacts/test-reports/synthetic-chinese.wav（不入库）。
 */
import { createHmac, randomUUID } from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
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

const CASE_IDS = ['TC-MI-001', 'TC-MI-002', 'TC-MI-003', 'TC-MI-004', 'TC-MI-005', 'TC-MI-006', 'TC-MI-007', 'TC-MI-008'];
const CASE_NAMES = {
  'TC-MI-001': '面板三段式精简布局，去除假数据/冗余表单徽标，顶部标题+下载图标+关闭图标',
  'TC-MI-002': '开面板即启语音转写与会中总结，转写文字无换行无句中标点且自动吸底',
  'TC-MI-003': '关面板（工具栏再点或右上角关闭图标）即停止语音转写与会中总结',
  'TC-MI-004': '周期总结生成真实可折叠卡片：插入文字流、多张保留不替换、独立折叠展开',
  'TC-MI-005': '页脚启动/停止会中总结图标只控制总结，不关面板也不停语音转写',
  'TC-MI-006': '顶部下载图标按钮导出当前真实转写与总结内容（非假数据）',
  'TC-MI-007': '频繁快速点击工具栏图标：UI 秒开秒关不卡，异步收敛与最后点击严格一致',
  'TC-MI-008': '多人轮流说话时转写文字流带说话人标注且换人自动换段落',
};

const argv = process.argv.slice(2);
const caseIdx = argv.indexOf('--case');
const onlyCase = caseIdx >= 0 ? argv[caseIdx + 1] : null;
if (onlyCase && !CASE_IDS.includes(onlyCase)) {
  console.error(`未知用例 ${onlyCase}`);
  process.exit(2);
}
const outIdx = argv.indexOf('--out-dir');
const outDir = path.resolve(repoRoot, outIdx >= 0 ? argv[outIdx + 1] : 'artifacts/test-reports/mi-latest');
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
    .replace(/MiTest![A-Za-z0-9]+/g, '<redacted-pwd>');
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
    path.join(outDir, 'mi-results.json'),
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

function dbQuery(sql) {
  const r = spawnSync(
    'docker',
    ['compose', '-f', 'deploy/dev/compose.yaml', '--env-file', 'deploy/dev/.env', 'exec', '-T', 'db',
      'mariadb', '-uroot', `-p${envFile.MARIADB_ROOT_PASSWORD}`, 'plugnmeet', '-N', '-B', '-e', sql],
    { cwd: repoRoot, encoding: 'utf8', timeout: 30000 },
  );
  if (r.status !== 0) {
    throw new Error(redact(`DB 查询失败: ${(r.stderr || '').replace(/-p\S+/g, '-p***').slice(0, 180)}`));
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

async function nodePortalApi(token, method, pathname, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${apiDirectUrl}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { json = { _raw: text.slice(0, 120) }; }
  return { status: res.status, json };
}

const testUsers = [];
const trackedRoomIds = new Set();
const openContexts = new Set();

async function cleanupAll() {
  for (const c of openContexts) await c.close().catch(() => {});
  openContexts.clear();
  for (const rid of trackedRoomIds) {
    await postSigned('/auth/room/endRoom', { room_id: rid }, 25000).catch(() => null);
  }
  await sleep(3500);

  const safeUids = testUsers.map((u) => Number(u.id)).filter((n) => Number.isInteger(n) && n > 0);
  const safeRids = Array.from(trackedRoomIds).filter((r) => /^[0-9a-z-]{1,64}$/i.test(r)).map((r) => `'${r}'`);
  try {
    const conds = [];
    if (safeUids.length) conds.push(`host_user_id IN (${safeUids.join(',')})`);
    if (safeRids.length) conds.push(`room_id IN (${safeRids.join(',')})`);
    if (conds.length) dbQuery(`DELETE FROM pnm_scheduled_meetings WHERE ${conds.join(' OR ')};`);
  } catch { /* ignore */ }
  try {
    const names = testUsers.map((u) => u.username).filter((u) => /^miu_[a-z0-9_]+$/.test(u));
    if (names.length) dbQuery(`DELETE FROM pnm_product_users WHERE username IN (${names.map((n) => `'${n}'`).join(',')});`);
  } catch { /* ignore */ }
  // Clean summary wav artifacts of tracked test rooms only (strict numeric room IDs)
  try {
    const numRids = Array.from(trackedRoomIds).filter((r) => /^[0-9]{6,12}$/.test(r));
    if (numRids.length) {
      const paths = numRids.map((r) => `/app/artifacts/meeting_summary/${r}`).join(' ');
      execFileSync('docker', ['exec', 'plugnmeet-dev-plugnmeet-api-1', 'sh', '-c', `rm -rf -- ${paths} 2>/dev/null; true`], { stdio: 'pipe' });
    }
  } catch { /* ignore */ }

  const leftUsers = Number(dbQuery("SELECT COUNT(*) FROM pnm_product_users WHERE username LIKE 'miu\\_%';") || '0');
  const leftRunning = safeRids.length ? Number(dbQuery(`SELECT COUNT(*) FROM pnm_room_info WHERE is_running = 1 AND roomId IN (${safeRids.join(',')});`) || '0') : 0;
  return { leftoverTestUsers: leftUsers, leftoverRunningTestRooms: leftRunning };
}

async function ensureWavSample() {
  const wavPath = path.join(repoRoot, 'artifacts/test-reports/synthetic-chinese.wav');
  if (fs.existsSync(wavPath) && fs.statSync(wavPath).size > 10000) return wavPath;
  // Fallback: generate Chinese speech wav with Windows SAPI if sample absent
  fs.mkdirSync(path.dirname(wavPath), { recursive: true });
  const psScript = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; try { $s.SelectVoiceByHints('Language', 0x0804) } catch {}; $s.Rate = 0; $s.SetOutputToWaveFile('${wavPath.replace(/\\/g, '\\\\')}'); for ($i=0; $i -lt 4; $i++) { $s.Speak('大家好，今天我们一起讨论项目计划，确认产品方向，然后安排下一步工作安排。'); } $s.Dispose()`;
  const r = spawnSync('powershell', ['-NoProfile', '-Command', psScript], { encoding: 'utf8', timeout: 60000 });
  if (!fs.existsSync(wavPath) || fs.statSync(wavPath).size < 10000) {
    throw new Error(`合成中文语音样本不存在且生成失败: ${(r.stderr || r.stdout || '').slice(0, 200)}`);
  }
  return wavPath;
}

async function createHostMeetingWithSpeech(browser, suffix, label) {
  const { registerViaUi } = await import(pathToFileURL(path.join(repoRoot, 'scripts/smoke-portal.mjs')).href);
  const portalCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  openContexts.add(portalCtx);
  const pp = await portalCtx.newPage();
  const uName = `miu_${label}_${suffix}`.replace(/[^a-z0-9_]/g, '').slice(0, 28);
  await registerViaUi(pp, uName, `${uName}@example.com`, `MiTest!${suffix}aA1`);
  const uid = Number(dbQuery(`SELECT id FROM pnm_product_users WHERE username='${uName}' LIMIT 1;`));
  testUsers.push({ id: uid, username: uName });
  const portalToken = await pp.evaluate(() => localStorage.getItem('pnm_session') || sessionStorage.getItem('pnm_session'));
  const q = await nodePortalApi(portalToken, 'POST', '/api/v1/meetings/quick', { title: `MI测试_${label}_${suffix}` });
  if (!q.json?.room_id || !q.json?.token) throw new Error(`创建测试快速会议失败 HTTP ${q.status}`);
  const roomId = String(q.json.room_id);
  const meetingToken = q.json.token;
  trackedRoomIds.add(roomId);
  await portalCtx.close().catch(() => {});
  openContexts.delete(portalCtx);

  const wavBuf = await readFile(await ensureWavSample());
  const speechUrl = 'https://synthetic.local/mi-speech.wav';
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', permissions: ['microphone', 'camera'] });
  openContexts.add(ctx);
  await ctx.route(speechUrl, (route) => route.fulfill({ body: wavBuf, contentType: 'audio/wav' }));
  await ctx.addInitScript(({ url }) => {
    window.__transcriptionWsEvents = [];
    const OrigWS = window.WebSocket;
    window.WebSocket = new Proxy(OrigWS, {
      construct(Target, args) {
        const ws = new Target(...args);
        ws.addEventListener('message', (ev) => {
          const handle = (txt) => {
            if (!txt || !txt.includes('fromUserName')) return;
            for (const line of txt.split('\r\n')) {
              const s = line.indexOf('{');
              const e = line.lastIndexOf('}');
              if (s < 0 || e <= s) continue;
              try {
                const obj = JSON.parse(line.slice(s, e + 1));
                if (obj && typeof obj.text === 'string' && 'isPartial' in obj) {
                  window.__transcriptionWsEvents.push({ ts: Date.now(), text: obj.text.slice(0, 200), isPartial: Boolean(obj.isPartial) });
                  if (window.__transcriptionWsEvents.length > 400) window.__transcriptionWsEvents.shift();
                }
              } catch {}
            }
          };
          try {
            if (typeof ev.data === 'string') handle(ev.data);
            else if (ev.data instanceof ArrayBuffer) handle(new TextDecoder().decode(ev.data));
            else if (ev.data instanceof Blob) ev.data.text().then(handle).catch(() => {});
          } catch {}
        });
        return ws;
      },
    });

    const originalGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    let audioContext = null;
    let baseStream = null;
    const ensureSyntheticStream = async () => {
      if (baseStream) return baseStream;
      audioContext = new AudioContext();
      const response = await fetch(url);
      const bytes = await response.arrayBuffer();
      const buffer = await audioContext.decodeAudioData(bytes);
      const source = audioContext.createBufferSource();
      const combined = audioContext.createBuffer(1, buffer.length + audioContext.sampleRate, audioContext.sampleRate);
      combined.getChannelData(0).set(buffer.getChannelData(0));
      source.buffer = combined;
      source.loop = true;
      const destination = audioContext.createMediaStreamDestination();
      source.connect(destination);
      source.start(0);
      baseStream = destination.stream;
      const resume = () => { if (audioContext.state === 'suspended') void audioContext.resume(); };
      document.addEventListener('click', resume, true);
      window.setInterval(resume, 1000);
      return baseStream;
    };
    navigator.mediaDevices.getUserMedia = async (constraints = {}) => {
      if (constraints.audio) {
        const stream = await ensureSyntheticStream();
        return stream.clone();
      }
      return originalGetUserMedia(constraints);
    };
  }, { url: speechUrl });

  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${webBaseUrl}/?access_token=${encodeURIComponent(meetingToken)}`, { waitUntil: 'domcontentloaded' });
  // Complete preflight landing
  await page.waitForTimeout(1800);
  if (!(await page.locator('#main-footer').isVisible().catch(() => false))) {
    const enableBtn = page.getByRole('button', { name: /启用麦克风和摄像头/ }).first();
    if (await enableBtn.isVisible().catch(() => false)) await enableBtn.click();
    await page.waitForTimeout(1000);
    const pickerClose = page.locator('div[role="dialog"]:not(#startupJoinModal) button[aria-label="Close"]').first();
    if (await pickerClose.isVisible().catch(() => false)) await pickerClose.click().catch(() => {});
    const joinBtn = page.getByRole('button', { name: /^(加入|Join)$/ }).first();
    if (await joinBtn.waitFor({ state: 'visible', timeout: 12000 }).then(() => true).catch(() => false)) await joinBtn.click();
  }
  await page.locator('#main-footer').waitFor({ state: 'visible', timeout: 35000 });
  await page.waitForTimeout(1500);
  return { page, ctx, roomId, meetingToken };
}

async function launchRoomCtxWithSpeech(browser, roomId, token) {
  const wavBuf = await readFile(await ensureWavSample());
  const speechUrl = 'https://synthetic.local/mi8-speech.wav';
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', permissions: ['microphone', 'camera'] });
  openContexts.add(ctx);
  await ctx.route(speechUrl, (route) => route.fulfill({ body: wavBuf, contentType: 'audio/wav' }));
  await ctx.addInitScript(({ url }) => {
    const originalGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    let audioContext = null;
    let baseStream = null;
    const ensureSyntheticStream = async () => {
      if (baseStream) return baseStream;
      audioContext = new AudioContext();
      const response = await fetch(url);
      const bytes = await response.arrayBuffer();
      const buffer = await audioContext.decodeAudioData(bytes);
      const source = audioContext.createBufferSource();
      const combined = audioContext.createBuffer(1, buffer.length + audioContext.sampleRate, audioContext.sampleRate);
      combined.getChannelData(0).set(buffer.getChannelData(0));
      source.buffer = combined;
      source.loop = true;
      const destination = audioContext.createMediaStreamDestination();
      source.connect(destination);
      source.start(0);
      baseStream = destination.stream;
      const resume = () => { if (audioContext.state === 'suspended') void audioContext.resume(); };
      document.addEventListener('click', resume, true);
      window.setInterval(resume, 1000);
      return baseStream;
    };
    navigator.mediaDevices.getUserMedia = async (constraints = {}) => {
      if (constraints.audio) { const stream = await ensureSyntheticStream(); return stream.clone(); }
      return originalGetUserMedia(constraints);
    };
  }, { url: speechUrl });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  try {
    await page.goto(`${webBaseUrl}/?access_token=${encodeURIComponent(token)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    if (!(await page.locator('#main-footer').isVisible().catch(() => false))) {
      const enableBtn = page.getByRole('button', { name: /启用麦克风和摄像头/ }).first();
      if (await enableBtn.isVisible().catch(() => false)) await enableBtn.click();
      await page.waitForTimeout(1000);
      const joinBtn = page.getByRole('button', { name: /^(加入|Join)$/ }).first();
      if (await joinBtn.waitFor({ state: 'visible', timeout: 12000 }).then(() => true).catch(() => false)) await joinBtn.click();
    }
    await page.locator('#main-footer').waitFor({ state: 'visible', timeout: 35000 });
    await page.waitForTimeout(1200);
    return { ctx, page };
  } catch (e) { await ctx.close().catch(() => {}); throw e; }
}

// Call new JSON APIs from inside the room page (raw meeting token in Authorization, matching sendAPIRequest)
async function minutesApi(page, meetingToken, method, subPath, body) {
  return page.evaluate(
    async ({ m, p, b, tk }) => {
      try {
        const headers = { Authorization: tk };
        if (b !== undefined) headers['Content-Type'] = 'application/json';
        const r = await fetch(`/api/insights${p}`, { method: m, headers, body: b !== undefined ? JSON.stringify(b) : undefined });
        const t = await r.text();
        let j = null;
        try { j = JSON.parse(t); } catch { j = { _raw: t.slice(0, 80) }; }
        if (j && typeof j === 'object') {
          delete j.token;
          delete j.access_token;
        }
        return { status: r.status, json: j };
      } catch (e) {
        return { status: -1, json: { err: String(e && e.message ? e.message : e).slice(0, 100) } };
      }
    },
    { m: method, p: subPath, b: body, tk: meetingToken },
  );
}

async function isMinutesOpen(page) {
  const p1 = page.locator('[data-minutes-panel="true"]').first();
  if (await p1.count()) return p1.isVisible().catch(() => false);
  const p2 = page.locator('.minutes-panel').first();
  if (await p2.count()) return p2.isVisible().catch(() => false);
  return false;
}

async function openPanelViaToolbar(page, timeoutMs = 8000) {
  if (await isMinutesOpen(page)) return true;
  const btn = page.locator('#main-footer [data-toolbar-key="minutes"]:visible').first();
  if (!(await btn.count())) return false;
  await btn.click({ timeout: 5000 }).catch(() => {});
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isMinutesOpen(page)) return true;
    await page.waitForTimeout(100);
  }
  return false;
}

function getPanelRoot(page) {
  return page.locator('[data-minutes-panel="true"], .minutes-panel').first();
}

async function readPanelTranscriptText(page) {
  return page.evaluate(() => {
    const segs = Array.from(document.querySelectorAll('[data-minutes-transcript]'));
    return segs.map((e) => (e.innerText || e.textContent || '').trim()).filter(Boolean).join('');
  });
}

async function readTranscriptSegments(page) {
  return page.evaluate(() => {
    const segs = Array.from(document.querySelectorAll('[data-minutes-transcript]'));
    return segs.map((e) => {
      const text = ((e.textContent || '') + '').replace(/\u00a0/g, ' ');
      const br = e.querySelectorAll('br').length;
      const m = text.match(/^([^\n]+?)\(([^()]+)\):\s*([\s\S]*)$/);
      return { text, br, hasNl: text.includes('\n'), speaker: m ? m[1].trim() : '', speakerId: m ? m[2].trim() : '', body: m ? m[3] : text };
    });
  });
}

async function getMinutesStatus(page, meetingToken) {
  const r = await minutesApi(page, meetingToken, 'GET', '/minutes/status');
  return r;
}

async function waitForStatus(page, meetingToken, predicate, timeoutMs = 30000, intervalMs = 1500) {
  const start = Date.now();
  let last = { status: -1, json: null };
  while (Date.now() - start < timeoutMs) {
    last = await getMinutesStatus(page, meetingToken);
    if (last.status === 200 && last.json && predicate(last.json)) return { ok: true, last };
    await page.waitForTimeout(intervalMs);
  }
  return { ok: false, last };
}

// ============================================================================
async function main() {
  const { chromium } = createRequire(path.join(repoRoot, 'tools/e2e/package.json'))('playwright');
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  const suffix = Date.now().toString(36).slice(-5);
  let cleanupReport = null;

  try {
    // ------------------------------------------------------------------
    // TC-MI-001 三段式精简布局与图标按钮
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-001')) {
      try {
        const r = await createHostMeetingWithSpeech(browser, suffix, 'm1');
        const opened = await openPanelViaToolbar(r.page);
        const fails = [];
        if (!opened) fails.push('点击工具栏会议纪要图标后右侧面板未打开');

        const root = getPanelRoot(r.page);
        const markedCount = await r.page.locator('[data-minutes-panel="true"]').count();
        if (!markedCount) fails.push('面板根节点缺少 data-minutes-panel="true" 标记');
        const contentCount = await r.page.locator('[data-minutes-content="true"]').count();
        if (!contentCount) fails.push('内容区缺少 data-minutes-content="true" 滚动容器标记');

        const panelText = (await root.innerText().catch(() => '')).replace(/\s+/g, ' ');
        const forbidden = [
          '会议概览', '转写未开启', 'AI 纪要已开启', '启用会议摘要', '停止服务', '章节',
          '项目拆分', 'VIP 权限与遗漏', 'AI 纪要时间线', 'AI 会议助手 · 刚刚', '行动项',
          '确认项目拆分与负责人', '排查网络与遗漏项并跟进', 'AI 洞察观点',
        ];
        const presentForbidden = forbidden.filter((w) => panelText.includes(w));
        if (presentForbidden.length) fails.push(`面板仍残留应精简掉的文案/假数据：${JSON.stringify(presentForbidden)}`);

        const dlBtn = r.page.locator('[data-minutes-panel="true"] button[aria-label="下载会议纪要"], .minutes-panel button[aria-label="下载会议纪要"]').first();
        if (!(await dlBtn.count())) {
          fails.push('顶部缺少 aria-label="下载会议纪要" 的下载按钮');
        } else {
          const t = ((await dlBtn.innerText()) || '').trim();
          if (t !== '') fails.push(`下载按钮仍带可见文字「${t}」（应纯图标无文字）`);
          if ((await dlBtn.locator('svg').count()) === 0) fails.push('下载按钮内无 svg 图标');
          await dlBtn.hover().catch(() => {});
          // Radix Tooltip 默认 delayDuration=700ms，hover 后需轮询等待出现，避免固定 350ms 时序误判
          const tips = await (async () => {
            const t0 = Date.now();
            while (Date.now() - t0 < 3000) {
              const found = await r.page.evaluate(() => Array.from(document.querySelectorAll('[role="tooltip"]')).filter((e) => e.getClientRects().length > 0).map((e) => (e.innerText || '').trim()));
              if (found.includes('下载会议纪要')) return found;
              await r.page.waitForTimeout(250);
            }
            return r.page.evaluate(() => Array.from(document.querySelectorAll('[role="tooltip"]')).filter((e) => e.getClientRects().length > 0).map((e) => (e.innerText || '').trim()));
          })();
          if (!tips.includes('下载会议纪要')) fails.push(`下载图标 hover tooltip 为 ${JSON.stringify(tips)}（应为「下载会议纪要」）`);
        }

        const closeBtn = r.page.locator('[data-minutes-panel="true"] button[aria-label="关闭会议纪要"], .minutes-panel button[aria-label="关闭会议纪要"]').first();
        if (!(await closeBtn.count())) fails.push('顶部缺少 aria-label="关闭会议纪要" 关闭图标按钮');

        // Settings gear & text export button should be gone from panel header
        const gearBtn = r.page.locator('[data-minutes-panel="true"] button[aria-label*="AI"], [data-minutes-panel="true"] button[aria-label*="设置"], .minutes-panel button[aria-label*="AI"]').count();
        if ((await gearBtn) > 0) fails.push('顶部仍保留 AI/设置齿轮按钮');
        const exportTextBtn = r.page.getByRole('button', { name: '导出', exact: true });
        if ((await exportTextBtn.count()) > 0 && (await exportTextBtn.first().isVisible().catch(() => false))) fails.push('顶部仍保留「导出」文字按钮');

        const footBtn = r.page.locator('button[data-minutes-summary-toggle]').first();
        if (!(await footBtn.count())) fails.push('底部页脚缺少 button[data-minutes-summary-toggle] 会中总结启动/停止图标按钮');
        else {
          const ft = ((await footBtn.innerText()) || '').trim();
          if (ft !== '') fails.push(`底部会中总结按钮带可见文字「${ft}」（应纯图标）`);
        }

        // 卡片标题与 Markdown 渲染断言（会中总结 + 裸 ** 修复）
        const startR = await minutesApi(r.page, r.meetingToken, 'POST', '/minutes/session', { action: 'start_summary', interval_seconds: 15, seq: Date.now() });
        if (startR.status !== 200 || !startR.json?.status) {
          fails.push(`启动 15s 短周期总结失败（HTTP ${startR.status}），无法验证卡片标题与渲染`);
        } else {
          const tc0 = Date.now();
          let cardEls = r.page.locator('[data-minutes-summary-card]');
          while (Date.now() - tc0 < 60000) {
            if ((await cardEls.count()) >= 1) break;
            await r.page.waitForTimeout(2000);
          }
          if (!(await cardEls.count())) {
            fails.push('60s 内未出现任何总结卡片，无法验证标题与 Markdown 渲染');
          } else {
            const card0 = cardEls.nth(0);
            const cardText = ((await card0.innerText()) || '').replace(/\s+/g, ' ');
            if (!cardText.includes('会中总结')) fails.push(`总结卡片标题未显示「会中总结」（当前卡片文本开头=${JSON.stringify(cardText.slice(0, 30))}）`);
            if (cardText.includes('**')) fails.push('总结卡片正文仍显示字面 ** 裸星号（Markdown 未渲染）');
            const strongCount = await card0.locator('strong, b').count();
            if (strongCount === 0) fails.push('总结卡片正文中没有 <strong>/<b> 渲染元素（Markdown 加粗未生效）');
          }
        }
        await r.page.screenshot({ path: path.join(outDir, 'TC-MI-001-panel-layout.png') }).catch(() => {});

        record('TC-MI-001', fails.length === 0, fails.length ? fails.join('；') : '三段式精简布局、假数据清除、图标按钮精确、卡片标题「会中总结」与 Markdown 真实渲染（无裸 ** ）全部符合', { presentForbidden, markedCount, contentCount });
      } catch (e) {
        record('TC-MI-001', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-MI-002 开面板即启转写+总结，真实 ASR 文字格式与吸底
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-002')) {
      try {
        const r = await createHostMeetingWithSpeech(browser, suffix, 'm2');
        const fails = [];
        const opened = await openPanelViaToolbar(r.page);
        if (!opened) fails.push('点击工具栏图标未打开会议纪要面板');

        // Probe status quickly; if endpoint missing fail fast (still capture DOM evidence)
        const sProbe = await getMinutesStatus(r.page, r.meetingToken);
        if (sProbe.status !== 200) {
          fails.push(`会议纪要状态接口 GET /api/insights/minutes/status 不可用（HTTP ${sProbe.status}），开面板未具备后端启停契约`);
          const panelText = ((await getPanelRoot(r.page).innerText().catch(() => '')) || '').slice(0, 120);
          fails.push(`当前页面未出现语音转写文字流（转写文本段数=${await r.page.locator('[data-minutes-transcript]').count()}，面板文本片段=${JSON.stringify(panelText)}）`);
          await r.page.screenshot({ path: path.join(outDir, 'TC-MI-002-no-transcript.png') }).catch(() => {});
          record('TC-MI-002', false, fails.join('；'), { statusApiHttp: sProbe.status });
        } else {
          const st = await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === true && j.summarization_enabled === true, 45000, 1500);
          if (!st.ok) fails.push(`开面板 45s 内服务端转写/总结未同时开启（最后状态 HTTP ${st.last.status} body=${JSON.stringify(st.last.json).slice(0, 160)}）`);

          // Wait for real ASR final transcript to flow into panel
          let text = '';
          const tStart = Date.now();
          while (Date.now() - tStart < 60000) {
            text = await readPanelTranscriptText(r.page);
            const cjkCount = (text.match(/[一-龥]/g) || []).length;
            if (cjkCount >= 6) break;
            await r.page.waitForTimeout(2000);
          }
          const cjkCount = (text.match(/[一-龥]/g) || []).length;
          if (cjkCount < 4) fails.push(`内容区未出现真实语音转写中文文字（60s 内中文字数=${cjkCount}，当前文本=${JSON.stringify(text.slice(0, 80))}）`);

          // Format checks: word-stream (no punctuation at all in body), speaker prefix, no <br>/newline
          const segInfo = await readTranscriptSegments(r.page);
          let brCount = 0;
          let nlCount = 0;
          const punctHits = [];
          const noSpeakerSegs = [];
          for (const sg of segInfo) {
            brCount += sg.br;
            if (sg.hasNl) nlCount++;
            if (!sg.speaker || !sg.speakerId) { noSpeakerSegs.push(sg.text.slice(0, 30)); continue; }
            const punct = sg.body.match(/[\p{P}\p{S}]/u);
            if (punct) punctHits.push({ seg: sg.text.slice(0, 40), punct });
          }
          if (brCount > 0 || nlCount > 0) fails.push(`转写文字存在强制换行（br=${brCount}, 含\n文本段=${nlCount}），违反不换行要求`);
          if (punctHits.length) fails.push(`转写文字正文仍含标点符号（词流要求全文零标点）：${JSON.stringify(punctHits.slice(0, 2))}`);
          if (noSpeakerSegs.length) fails.push(`转写段落缺少「显示名(用户ID): 」说话人标注：${JSON.stringify(noSpeakerSegs.slice(0, 2))}`);

          // Auto-scroll pin-to-bottom check via forced-overflow probe (deterministic, independent of text volume)
          let scrollInfo = { found: false, followed: false };
          if (cjkCount >= 4) {
            scrollInfo = await r.page.evaluate(() => {
              const el = document.querySelector('[data-minutes-content="true"]');
              if (!el) return { found: false, followed: false };
              el.style.maxHeight = '100px';
              el.style.height = '100px';
              el.scrollTop = 0;
              return { found: true, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, scrollTopBeforeFollow: el.scrollTop, overflowY: getComputedStyle(el).overflowY };
            });
            // Trigger a React state update via a harmless mouse move + real incoming ASR update (voice loops continuously)
            const tf0 = Date.now();
            let followedOk = false;
            while (Date.now() - tf0 < 15000) {
              await r.page.mouse.move(100 + (Date.now() % 50), 400);
              await r.page.waitForTimeout(1000);
              const m = await r.page.evaluate(() => {
                const el = document.querySelector('[data-minutes-content="true"]');
                if (!el) return null;
                return { sh: el.scrollHeight, ch: el.clientHeight, st: el.scrollTop };
              });
              if (m && m.sh > m.ch + 10 && (m.sh - (m.st + m.ch)) <= 40 && m.st > 0) { followedOk = true; break; }
            }
            scrollInfo.followed = followedOk;
            if (!followedOk) fails.push(`新转写文字到达时内容区未自动吸底跟随滚动（最新文字未保持可见）`);
          }

          const asrFinalCount = await r.page.evaluate(() => (window.__transcriptionWsEvents || []).filter((e) => !e.isPartial).length);
          const speakerSegs = segInfo.filter((sg) => sg.speaker && sg.speakerId).length;
          await r.page.screenshot({ path: path.join(outDir, 'TC-MI-002-transcript-stream.png') }).catch(() => {});

          record('TC-MI-002', fails.length === 0, fails.length ? fails.join('；') : `开面板即启动语音转写+会中总结；真实 ASR 转写文字（中文 ${cjkCount} 字）无换行无句中标点、自动吸底可见`,
            { cjkCount, asrFinalCount, segCount: segInfo.length, speakerSegs, brCount, nlCount, scrollInfo, statusLast: st.last.json });
        }
      } catch (e) {
        record('TC-MI-002', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-MI-003 关面板即停止语音转写与会中总结（两路径）
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-003')) {
      try {
        const r = await createHostMeetingWithSpeech(browser, suffix, 'm3');
        const fails = [];
        const opened = await openPanelViaToolbar(r.page);
        if (!opened) fails.push('开面板失败');
        const stProbe = await getMinutesStatus(r.page, r.meetingToken);
        if (stProbe.status !== 200) {
          fails.push(`状态接口 GET /api/insights/minutes/status 不存在（HTTP ${stProbe.status}），工具栏开面板未同步启动后端转写/总结，无法停止`);
          record('TC-MI-003', false, fails.join('；'), { statusHttp: stProbe.status });
        } else {
          const stOn1 = await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === true && j.summarization_enabled === true, 40000);
          if (!stOn1.ok) fails.push('开面板后 40s 内转写与总结未进入开启态');

          // Path A: click toolbar again -> panel closes immediately + backend stops
          const tA0 = Date.now();
          await r.page.locator('#main-footer [data-toolbar-key="minutes"]:visible').first().click();
          const clickAMs = Date.now() - tA0;
          let closedFast = !(await isMinutesOpen(r.page));
          const postA0 = Date.now();
          while (!closedFast && Date.now() - postA0 < 500) {
            await r.page.waitForTimeout(40);
            if (!(await isMinutesOpen(r.page))) closedFast = true;
          }
          if (!closedFast || clickAMs > 2000) fails.push(`路径 A 再点工具栏图标后面板未及时关闭（closed=${closedFast}, clickMs=${clickAMs}）`);
          const stOffA = await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === false && j.summarization_enabled === false, 30000);
          if (!stOffA.ok) fails.push(`路径 A 关面板 30s 后服务端转写/总结未全部停止（${JSON.stringify(stOffA.last.json).slice(0, 140)}）`);

          // Path B: reopen via toolbar -> starts again; close via top close icon -> stops
          await openPanelViaToolbar(r.page);
          const stOn2 = await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === true && j.summarization_enabled === true, 40000);
          if (!stOn2.ok) fails.push('再次点工具栏开面板后转写/总结未恢复开启');
          const closeIcon = r.page.locator('[data-minutes-panel="true"] button[aria-label="关闭会议纪要"], .minutes-panel button[aria-label="关闭会议纪要"]').first();
          if (!(await closeIcon.count())) fails.push('找不到右上角 aria-label="关闭会议纪要" 关闭图标');
          else {
            await r.page.screenshot({ path: path.join(outDir, 'TC-MI-003-before-close-icon.png') }).catch(() => {});
            const tB0 = Date.now();
            let clickDiag = '';
            try { await closeIcon.click({ timeout: 8000 }); } catch (ce) { clickDiag = String(ce && ce.message ? ce.message : ce).slice(0, 600); }
            const clickBMs = Date.now() - tB0;
            let closedB = !(await isMinutesOpen(r.page));
            const postB0 = Date.now();
            while (!closedB && Date.now() - postB0 < 500) {
              await r.page.waitForTimeout(40);
              if (!(await isMinutesOpen(r.page))) closedB = true;
            }
            if (!closedB || clickBMs > 2000) fails.push(`路径 B 点右上角关闭图标后面板未及时关闭（closed=${closedB}, clickMs=${clickBMs}）${clickDiag ? ' [click诊断:' + clickDiag.replace(/\s+/g, ' ') + ']' : ''}`);
            const stOffB = await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === false && j.summarization_enabled === false, 30000);
            if (!stOffB.ok) fails.push(`路径 B 关闭图标关面板 30s 后服务端未全部停止（${JSON.stringify(stOffB.last.json).slice(0, 140)}）`);
          }

          record('TC-MI-003', fails.length === 0, fails.length ? fails.join('；') : '工具栏再点关面板与右上角关闭图标关面板均立即关 UI 并在后台停止转写和会中总结', { closedFast });
        }
      } catch (e) {
        record('TC-MI-003', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-MI-004 周期总结卡片保留、插入文字流、独立折叠
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-004')) {
      try {
        const r = await createHostMeetingWithSpeech(browser, suffix, 'm4');
        const fails = [];
        await openPanelViaToolbar(r.page);
        // Start summary with fast 15s interval through official session API
        const startRes = await minutesApi(r.page, r.meetingToken, 'POST', '/minutes/session', { action: 'start_summary', interval_seconds: 15, seq: Date.now() });
        if (startRes.status !== 200 || !startRes.json?.status) {
          fails.push(`周期总结会话接口 POST /api/insights/minutes/session (start_summary, interval_seconds=15) 未实现或失败（HTTP ${startRes.status}，resp=${JSON.stringify(startRes.json).slice(0, 140)}）`);
          const domCards = await r.page.locator('[data-minutes-summary-card]').count();
          fails.push(`面板内可折叠总结卡片数为 ${domCards}（应有真实周期总结卡片）`);
          await r.page.screenshot({ path: path.join(outDir, 'TC-MI-004-no-summary-cards.png') }).catch(() => {});
          record('TC-MI-004', false, fails.join('；'), { startStatus: startRes.status, domCards });
        } else {
          // Poll API for >= 2 cards (allow up to 75s for 2 intervals + LLM latency)
          let cards = [];
          const t0 = Date.now();
          while (Date.now() - t0 < 75000) {
            const cr = await minutesApi(r.page, r.meetingToken, 'GET', '/minutes/summary-cards?since_seq=0');
            cards = (cr.json && Array.isArray(cr.json.cards)) ? cr.json.cards : [];
            if (cards.length >= 2) break;
            await r.page.waitForTimeout(2500);
          }
          if (cards.length < 2) fails.push(`75s 内后端周期总结卡片数量=${cards.length}（应 ≥2 张不同周期总结）`);
          for (const c of cards.slice(0, 2)) {
            if (!c.text || String(c.text).trim().length < 4) fails.push('总结卡片 text 为空或过短');
            if (/Range of input|invalid_parameter|failed/i.test(String(c.text))) fails.push(`总结卡片内容疑似错误信息：${String(c.text).slice(0, 80)}`);
          }

          // Wait UI to render >= 2 cards
          const tu = Date.now();
          let uiCards = r.page.locator('[data-minutes-summary-card]');
          while (Date.now() - tu < 20000) {
            if ((await uiCards.count()) >= 2) break;
            await r.page.waitForTimeout(1000);
          }
          const uiCount = await uiCards.count();
          if (uiCount < 2) fails.push(`UI 页面显示的总结卡片数=${uiCount}（应 ≥2）`);
          else {
            const firstTextBefore = ((await uiCards.nth(0).innerText()) || '').trim();
            await r.page.waitForTimeout(2000);
            const firstTextAfter = ((await uiCards.nth(0).innerText()) || '').trim();
            const secondText = ((await uiCards.nth(1).innerText()) || '').trim();
            if (firstTextBefore !== firstTextAfter || firstTextBefore !== secondText && firstTextBefore === '') fails.push('首张卡片文本异常或被后续卡片替换');
            const distinct = cards.length >= 2 && String(cards[0].text).trim() !== String(cards[1].text).trim();
            if (!distinct) fails.push('连续两张总结卡片文本完全相同（疑似替换或重复内容）');

            // Verify chronological order inside content container: card 0 before card 1
            const orderOk = await r.page.evaluate(() => {
              const list = Array.from(document.querySelectorAll('[data-minutes-summary-card]'));
              if (list.length < 2) return false;
              return Boolean(list[0].compareDocumentPosition(list[1]) & Node.DOCUMENT_POSITION_FOLLOWING);
            });
            if (!orderOk) fails.push('总结卡片未按时间先后顺序排列在内容流中');

            // Independent collapse/expand via aria-expanded button inside card 0
            const c0 = uiCards.nth(0);
            const tog = c0.locator('button[aria-expanded]').first();
            if (!(await tog.count())) {
              fails.push('第 1 张总结卡片缺少 aria-expanded 折叠按钮');
            } else {
              const exp0 = await tog.getAttribute('aria-expanded');
              await tog.click();
              await r.page.waitForTimeout(400);
              const expAfter = await tog.getAttribute('aria-expanded');
              if (exp0 === expAfter) fails.push(`点击第 1 张折叠按钮后 aria-expanded 未变化（仍=${expAfter}）`);
              // Card 1 should not be collapsed by card 0's toggle
              const c1Tog = uiCards.nth(1).locator('button[aria-expanded]').first();
              if (await c1Tog.count()) {
                const exp1 = await c1Tog.getAttribute('aria-expanded');
                if (exp1 !== 'true') fails.push(`折叠第 1 张卡片时第 2 张卡片也被折叠了（aria-expanded=${exp1}）`);
              }
              await tog.click();
              await r.page.waitForTimeout(400);
              if ((await tog.getAttribute('aria-expanded')) !== 'true') fails.push('再次点击后第 1 张卡片未恢复展开');
            }
            await r.page.screenshot({ path: path.join(outDir, 'TC-MI-004-summary-cards.png') }).catch(() => {});
            record('TC-MI-004', fails.length === 0, fails.length ? fails.join('；') : `会中周期总结真实生成 ≥2 张非空卡片（UI ${uiCount} 张保留不替换）、按序插入、独立折叠展开正常`,
              { apiCards: cards.slice(0, 3).map((c) => ({ seq: c.seq, len: String(c.text || '').length })), uiCount, distinct });
          }
        }
      } catch (e) {
        record('TC-MI-004', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-MI-005 页脚按钮只启停会中总结，不关面板不停转写
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-005')) {
      try {
        const r = await createHostMeetingWithSpeech(browser, suffix, 'm5');
        const fails = [];
        await openPanelViaToolbar(r.page);
        const sProbe = await getMinutesStatus(r.page, r.meetingToken);
        const footBtn = r.page.locator('button[data-minutes-summary-toggle]').first();
        if (sProbe.status !== 200 || !(await footBtn.count())) {
          if (sProbe.status !== 200) fails.push(`状态接口不存在（HTTP ${sProbe.status}），开面板未启动总结/转写`);
          if (!(await footBtn.count())) fails.push('底部页脚缺少 button[data-minutes-summary-toggle] 启动/停止会中总结图标按钮');
          record('TC-MI-005', false, fails.join('；'), { statusHttp: sProbe.status, footBtnCount: await footBtn.count() });
        } else {
          await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === true && j.summarization_enabled === true, 40000);
          // Sync button label from status until ready
          let initAria = await footBtn.getAttribute('aria-label');
          const tSync = Date.now();
          while (initAria !== '停止会中总结' && Date.now() - tSync < 8000) {
            await r.page.waitForTimeout(500);
            initAria = await footBtn.getAttribute('aria-label');
          }
          if (initAria !== '停止会中总结') fails.push(`初始运行态页脚按钮 aria-label='${initAria}'（应为「停止会中总结」）`);

          // Stop summary only
          await footBtn.click();
          const tStop = Date.now();
          let stoppedLabel = false;
          while (Date.now() - tStop < 3000) {
            if ((await footBtn.getAttribute('aria-label')) === '启动会中总结') { stoppedLabel = true; break; }
            await r.page.waitForTimeout(100);
          }
          if (!stoppedLabel) fails.push('点击停止会中总结后 3s 内按钮 aria-label 未变为「启动会中总结」');
          await r.page.waitForTimeout(1500);
          if (!(await isMinutesOpen(r.page))) fails.push('点击页脚停止总结按钮后右侧面板被关闭了（不应关面板）');

          const stStop = await waitForStatus(r.page, r.meetingToken, (j) => j.summarization_enabled === false && j.transcription_enabled === true, 20000);
          if (!stStop.ok) fails.push(`停止页脚总结后状态不符（${JSON.stringify(stStop.last.json).slice(0, 140)}，预期 summarization_enabled=false 且 transcription_enabled=true）`);

          // Start summary again
          await footBtn.click();
          const tStartL = Date.now();
          let startLabel = false;
          while (Date.now() - tStartL < 3000) {
            if ((await footBtn.getAttribute('aria-label')) === '停止会中总结') { startLabel = true; break; }
            await r.page.waitForTimeout(100);
          }
          if (!startLabel) fails.push('再次点击启动会中总结后按钮 aria-label 未变回「停止会中总结」');
          const stStart = await waitForStatus(r.page, r.meetingToken, (j) => j.summarization_enabled === true && j.transcription_enabled === true, 20000);
          if (!stStart.ok) fails.push(`页脚重新启动总结后状态不符（${JSON.stringify(stStart.last.json).slice(0, 140)}）`);

          record('TC-MI-005', fails.length === 0, fails.length ? fails.join('；') : '页脚图标只启停会中总结：停总结时面板仍开、语音转写继续，再点恢复总结，aria-label 与状态同步',
            { initAria, stStopBody: stStop.last.json, stStartBody: stStart.last.json });
        }
      } catch (e) {
        record('TC-MI-005', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-MI-006 顶部下载图标导出真实内容
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-006')) {
      try {
        const r = await createHostMeetingWithSpeech(browser, suffix, 'm6');
        await openPanelViaToolbar(r.page);
        const fails = [];
        const dlBtn = r.page.locator('[data-minutes-panel="true"] button[aria-label="下载会议纪要"], .minutes-panel button[aria-label="下载会议纪要"]').first();
        if (!(await dlBtn.count())) {
          fails.push('找不到 aria-label="下载会议纪要" 的顶部图标下载按钮');
          record('TC-MI-006', false, fails.join('；'), {});
        } else {
          // Wait for some real transcript text to exist in panel
          let panelText = '';
          const t0 = Date.now();
          while (Date.now() - t0 < 60000) {
            panelText = await readPanelTranscriptText(r.page);
            if ((panelText.match(/[一-龥]/g) || []).length >= 4) break;
            // Also accept summary card text if summary generated
            const scText = (await r.page.locator('[data-minutes-summary-card]').allInnerTexts().catch(() => [])).join('');
            if (scText.trim().length >= 8) break;
            await r.page.waitForTimeout(2000);
          }
          const cardsText = (await r.page.locator('[data-minutes-summary-card]').allInnerTexts().catch(() => [])).join('\n');
          const visibleCombined = (panelText + ' ' + cardsText).trim();

          const dlPromise = r.page.waitForEvent('download', { timeout: 12000 }).catch(() => null);
          await dlBtn.click({ timeout: 8000 }).catch(() => {});
          const dl = await dlPromise;
          if (!dl) fails.push('点击顶部下载图标未触发文件下载事件');
          else {
            const p = await dl.path();
            const content = p && fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
            if (content.trim().length < 4) fails.push('下载文件内容为空');
            if (content.includes('项目拆分') || content.includes('VIP 权限与遗漏') || content.includes('确认项目拆分与负责人')) fails.push('下载文件仍包含旧的假数据占位内容');
            // Check content reflects actual visible text (at least one 4-char substring of visible text)
            const cleanVis = visibleCombined.replace(/\s+/g, '');
            const cleanFile = content.replace(/\s+/g, '');
            let matchFound = false;
            for (let i = 0; i + 4 <= Math.min(cleanVis.length, 60); i += 2) {
              if (cleanFile.includes(cleanVis.slice(i, i + 4))) { matchFound = true; break; }
            }
            if (cleanVis.length >= 4 && !matchFound) fails.push('下载文件内容未包含当前面板可见的转写/总结文字（导出内容名不副实）');
            await r.page.screenshot({ path: path.join(outDir, 'TC-MI-006-downloaded.png') }).catch(() => {});
            record('TC-MI-006', fails.length === 0, fails.length ? fails.join('；') : `下载图标真实导出当前纪要内容（文件 ${content.length} 字符），与面板可见内容一致且无假数据`,
              { fileChars: content.length, hasTranscriptMatch: matchFound });
          }
        }
      } catch (e) {
        record('TC-MI-006', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-MI-007 频繁点击异步不卡顿、最终状态与最后点击一致
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-007')) {
      try {
        const r = await createHostMeetingWithSpeech(browser, suffix, 'm7');
        // Ensure starting from closed
        while (await isMinutesOpen(r.page)) {
          await r.page.locator('#main-footer [data-toolbar-key="minutes"]:visible').first().click();
          await r.page.waitForTimeout(250);
        }
        const fails = [];

        async function rapidClicks(n) {
          return r.page.evaluate(async (count) => {
            if (!document.querySelector('#main-footer [data-toolbar-key="minutes"]')) return { ok: false, totalMs: -1, maxClickMs: -1 };
            const t0 = performance.now();
            let maxClickMs = 0;
            const states = [];
            for (let i = 0; i < count; i++) {
              const btn = document.querySelector('#main-footer [data-toolbar-key="minutes"]');
              if (!btn) return { ok: false, totalMs: -1, maxClickMs: -1 };
              const c0 = performance.now();
              btn.click();
              const c1 = performance.now();
              maxClickMs = Math.max(maxClickMs, c1 - c0);
              await new Promise((res) => setTimeout(res, 120));
              const cur = document.querySelector('#main-footer [data-toolbar-key="minutes"]');
              states.push(cur ? cur.getAttribute('aria-pressed') : 'missing');
            }
            return { ok: true, totalMs: performance.now() - t0, maxClickMs, states };
          }, n);
        }

        // Round 1: 7 rapid clicks -> ends OPEN
        const r1 = await rapidClicks(7);
        const tAfterR1 = Date.now();
        if (r1.maxClickMs > 120) fails.push(`连点时单次 click 同步阻塞耗时 ${r1.maxClickMs.toFixed(1)}ms（应 <120ms，未异步阻塞主线程）`);
        // Panel should settle open quickly
        let openOk = false;
        while (Date.now() - tAfterR1 < 1500) {
          if (await isMinutesOpen(r.page)) { openOk = true; break; }
          await r.page.waitForTimeout(60);
        }
        if (!openOk) fails.push('连点 7 次后 1.5s 内面板未处于开启态（UI 未立即响应最后点击）');

        const stOpen1 = await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === true && j.summarization_enabled === true, 30000);
        await r.page.waitForTimeout(2000);
        const stOpen2 = await getMinutesStatus(r.page, r.meetingToken);
        if (!stOpen1.ok || !stOpen2.json || stOpen2.json.transcription_enabled !== true || stOpen2.json.summarization_enabled !== true) {
          fails.push(`连点 7 次停在「开」后异步收敛失败（status=${JSON.stringify(stOpen1.last.json).slice(0, 120)}，稳定复查=${JSON.stringify(stOpen2.json).slice(0, 120)}）`);
        }

        // Round 2: from open, 9 rapid clicks (odd count) -> ends CLOSED
        const r2 = await rapidClicks(9);
        if (r2.maxClickMs > 120) fails.push(`第二轮连点单次 click 阻塞耗时 ${r2.maxClickMs.toFixed(1)}ms（应 <120ms）`);
        // Every single click must flip UI deterministically (no dropped/duplicated toggles)
        if (Array.isArray(r1.states) && r1.states.join(',') !== 'true,false,true,false,true,false,true') fails.push(`第一轮连点 7 次状态翻转序列异常: ${JSON.stringify(r1.states)}`);
        if (Array.isArray(r2.states) && r2.states.join(',') !== 'false,true,false,true,false,true,false,true,false') fails.push(`第二轮连点 9 次状态翻转序列异常: ${JSON.stringify(r2.states)}`);
        const tAfterR2 = Date.now();
        let closedOk = false;
        while (Date.now() - tAfterR2 < 1500) {
          if (!(await isMinutesOpen(r.page))) { closedOk = true; break; }
          await r.page.waitForTimeout(60);
        }
        if (!closedOk) fails.push('连点 8 次后 1.5s 内面板未关闭（UI 响应卡顿或状态翻转错误）');

        const stOff1 = await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === false && j.summarization_enabled === false, 30000);
        await r.page.waitForTimeout(2500);
        const stOff2 = await getMinutesStatus(r.page, r.meetingToken);
        if (!stOff1.ok || !stOff2.json || stOff2.json.transcription_enabled !== false || stOff2.json.summarization_enabled !== false) {
          fails.push(`再连点 9 次停在「关」后异步收敛失败（status=${JSON.stringify(stOff1.last.json).slice(0, 120)}，稳定复查=${JSON.stringify(stOff2.json).slice(0, 120)}）`);
        }

        record('TC-MI-007', fails.length === 0, fails.length ? fails.join('；') : '频繁连点（7 次停开、9 次停关）UI 均即时响应无阻塞，后台异步串行收敛且最终状态与最后点击完全一致',
          { r1TotalMs: Math.round(r1.totalMs || -1), r1MaxClickMs: r1.maxClickMs, r1States: r1.states, r2TotalMs: Math.round(r2.totalMs || -1), r2MaxClickMs: r2.maxClickMs, r2States: r2.states });
      } catch (e) {
        record('TC-MI-007', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-MI-008 多人轮流说话：说话人标注 + 换人换段落
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-008')) {
      try {
        const r = await createHostMeetingWithSpeech(browser, suffix, 'm8');
        const fails = [];
        await openPanelViaToolbar(r.page);
        const stProbe = await getMinutesStatus(r.page, r.meetingToken);
        if (stProbe.status !== 200) {
          fails.push(`状态接口不可用（HTTP ${stProbe.status}），无法验证多人转写`);
          record('TC-MI-008', false, fails.join('；'), { statusHttp: stProbe.status });
        } else {
          const guestTkR = await postSigned('/auth/room/getJoinToken', { room_id: r.roomId, user_info: { name: `MI访客_${suffix}`, user_id: 'mig' + randomUUID().replace(/-/g, '').slice(0, 12), is_admin: false } });
          if (!guestTkR.json?.token) throw new Error('guest token 获取失败');
          const gLaunch = await launchRoomCtxWithSpeech(browser, r.roomId, guestTkR.json.token);
          try {
            await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === true, 40000);
            await r.page.waitForTimeout(3000);
            const t0 = Date.now();
            let segs = [];
            let speakers = new Set();
            while (Date.now() - t0 < 90000) {
              segs = await readTranscriptSegments(r.page);
              speakers = new Set(segs.filter((sg) => sg.speaker && sg.speakerId).map((sg) => `${sg.speaker}|${sg.speakerId}`));
              if (speakers.size >= 2) break;
              await r.page.waitForTimeout(2500);
            }
            if (speakers.size < 2) fails.push(`90s 内转写流只检测到 ${speakers.size} 个说话人段落（应 ≥2 个不同说话人）`);
            else {
              const speakerSeq = segs.filter((sg) => sg.speaker && sg.speakerId).map((sg) => `${sg.speaker}|${sg.speakerId}`);
              if (new Set(speakerSeq).size < 2) fails.push('不同说话人未分布在独立段落中');
              for (const sg of segs) {
                if (sg.br > 0 || sg.hasNl) { fails.push('转写段落存在强制换行'); break; }
                if (sg.speaker && sg.speakerId && /[\p{P}\p{S}]/u.test(sg.body)) { fails.push(`转写段落正文含标点：${sg.text.slice(0, 30)}`); break; }
              }
              const perSpeakerCount = {};
              for (const sg of segs) { if (sg.speaker) perSpeakerCount[sg.speaker] = (perSpeakerCount[sg.speaker] || 0) + 1; }
              if (segs.length > 0 && Math.max(...Object.values(perSpeakerCount), 0) === segs.length) fails.push('所有转写都在同一说话人段落中，换人未产生新段落');
            }
            await r.page.screenshot({ path: path.join(outDir, 'TC-MI-008-multi-speaker.png') }).catch(() => {});
            record('TC-MI-008', fails.length === 0, fails.length ? fails.join('；') : `多人轮流说话转写流带说话人标注且换人自动分段（检测到 ${speakers.size} 个说话人、${segs.length} 个段落）`,
              { speakers: Array.from(speakers), segCount: segs.length, sample: segs.slice(0, 4).map((sg) => sg.text.slice(0, 50)) });
          } finally {
            if (gLaunch && gLaunch.ctx) await gLaunch.ctx.close().catch(() => {});
          }
        }
      } catch (e) {
        record('TC-MI-008', false, `执行异常：${redact(e.message)}`);
      }
    }
  } finally {
    cleanupReport = await cleanupAll().catch((e) => ({ error: String(e) }));
    await browser.close().catch(() => {});
  }

  const ran = onlyCase ? results.filter((r) => r.id === onlyCase) : results;
  writeResults({ cleanup: cleanupReport });
  console.log('\n==================== MI 用例汇总 ====================');
  for (const r of ran) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.id}  ${r.name}`);
  console.log(`通过 ${ran.filter((r) => r.pass).length} / ${ran.length}，失败 ${ran.filter((r) => !r.pass).length}，清理核对: ${JSON.stringify(cleanupReport)}，证据目录: ${outDir}`);
  process.exit(ran.length > 0 && ran.every((r) => r.pass) && cleanupReport && !cleanupReport.leftoverTestUsers && !cleanupReport.leftoverRunningTestRooms ? 0 : 1);
}

main().catch((err) => {
  console.error(redact(`MI 脚本异常终止: ${err && err.stack ? err.stack : err}`));
  try { writeResults({ fatalError: String(err && err.message ? err.message : err) }); } catch {}
  process.exit(1);
});
