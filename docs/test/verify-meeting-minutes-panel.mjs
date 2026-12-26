#!/usr/bin/env node
/**
 * 会议纪要右侧面板精简、语音转写文字流、周期总结卡片与异步启停黑盒验收（TC-MI-001 ~ TC-MI-013）
 * 来源：2026-12-25/26 用户测试反馈（右侧框精简三区块、转写文字格式与吸底、可折叠总结卡保留、工具栏即启停与异步不卡；
 *       2026-12-26 第三轮反馈：页脚字幕开关+会中总结图标、手动滚动优先/回底恢复、总结卡折叠不跳动、转写无多余空格并保留语义标点、
 *       打开字幕历史时实时字幕不跑顶）。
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

const CASE_IDS = ['TC-MI-001', 'TC-MI-002', 'TC-MI-003', 'TC-MI-004', 'TC-MI-005', 'TC-MI-006', 'TC-MI-007', 'TC-MI-008', 'TC-MI-009', 'TC-MI-010', 'TC-MI-011', 'TC-MI-012', 'TC-MI-013', 'TC-MI-014', 'TC-MI-015', 'TC-MI-016', 'TC-MI-017'];
const CASE_NAMES = {
  'TC-MI-001': '面板三段式精简布局，去除假数据/冗余表单徽标，顶部标题+下载图标+关闭图标',
  'TC-MI-002': '开面板即启语音转写与会中总结，转写文字无换行无句中标点且自动吸底',
  'TC-MI-003': '关面板（工具栏再点或右上角关闭图标）即停止语音转写与会中总结',
  'TC-MI-004': '周期总结生成真实可折叠卡片：插入文字流、多张保留不替换、独立折叠展开',
  'TC-MI-005': '页脚启动/停止会中总结图标只控制总结，不关面板也不停语音转写',
  'TC-MI-006': '顶部下载图标按钮导出当前真实转写与总结内容（非假数据）',
  'TC-MI-007': '频繁快速点击工具栏图标：UI 秒开秒关不卡，异步收敛与最后点击严格一致',
  'TC-MI-008': '多人轮流说话时转写文字流带说话人标注且换人自动换段落',
  'TC-MI-009': '页脚「字幕开/关」Switch 仅控制本机字幕与字幕历史显隐（不控制后台转写/总结），「会中总结启动/停止」文案同样式无空格',
  'TC-MI-010': '内容区手动滚动后停止自动吸底，滚回底部后恢复跟随文字滚动',
  'TC-MI-011': '语音转写文本中文片段间无多余空格，且保留 ASR 句子标点语义连贯（字幕与会议纪要）',
  'TC-MI-012': '打开左侧字幕历史时中间实时字幕保持在底部原位置不跑顶且不遮挡历史弹层',
  'TC-MI-013': '点击会中总结卡片折叠时标题行位置不跳动（内容向上收缩，点击目标不位移）',
  'TC-MI-014': '会议纪要开启并正常结束后，会议历史列表可下载真实会议纪要（含小结与转写内容）',
  'TC-MI-015': '多人会议主持人静音后其他参会者发言，语音转写仍持续输出文字',
  'TC-MI-016': '右侧会议纪要栏顶部吸顶可折叠「会议纪要」卡片：内容随会议实时更新、展开高度受限不遮转写、标题下载完整纪要',
  'TC-MI-017': '选择会议纪要服务方案「会管服务」后会议纪要功能可用：真实转写与会中总结正常生成（不报 provider 未实现/凭据缺失）',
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

async function portalLoginApi(username, password) {
  const r = await nodePortalApi(null, 'POST', '/api/v1/auth/login', { username, password });
  return { status: r.status, token: r.json?.token || '', json: r.json };
}

async function openPortalHomeByLogin(browser, username, password) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  openContexts.add(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${webBaseUrl}/portal.html#/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('#login-username').fill(username);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: /^登录$/ }).first().click();
  await page.waitForURL(/#\/home/, { timeout: 20000 }).catch(() => {});
  await page.getByRole('tablist', { name: '我的会议列表' }).waitFor({ state: 'visible', timeout: 20000 });
  await page.waitForTimeout(1000);
  return { ctx, page };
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
  // VAD 改为 900ms 后，连续无停顿的循环 TTS 音频会被合成一条超长 final；
  // 会议纪要测试改用「每句后含 1.4s 自然停顿」的合成语音样本（RTT 仍使用原连续样本）
  const wavPath = path.join(repoRoot, 'artifacts/test-reports/synthetic-chinese-pauses.wav');
  if (fs.existsSync(wavPath) && fs.statSync(wavPath).size > 10000) return wavPath;
  // Fallback: generate sentence-paused Chinese speech wav with Windows SAPI SSML if sample absent
  fs.mkdirSync(path.dirname(wavPath), { recursive: true });
  const ssmlPath = path.join(repoRoot, 'artifacts/test-reports/synthetic-chinese-pauses.ssml');
  const psPath = path.join(repoRoot, 'artifacts/test-reports/synthetic-chinese-pauses.ps1');
  const sentence = '大家好，今天我们一起讨论会议纪要和语音识别功能。';
  const ssml =
    '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="zh-CN">' +
    Array.from({ length: 6 }, () => sentence).join('<break time="1400ms"/>') +
    '</speak>';
  fs.writeFileSync(ssmlPath, ssml, 'utf8');
  const wavEsc = wavPath.replace(/\\/g, '\\\\');
  const ssmlEsc = ssmlPath.replace(/\\/g, '\\\\');
  const psScript = [
    'Add-Type -AssemblyName System.Speech',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
    "try { $s.SelectVoiceByHints('Language', 0x0804) } catch {}",
    '$s.Rate = 0',
    `$s.SetOutputToWaveFile('${wavEsc}')`,
    `$ssml = [System.IO.File]::ReadAllText('${ssmlEsc}', [System.Text.Encoding]::UTF8)`,
    '$s.SpeakSsml($ssml)',
    '$s.Dispose()',
  ].join('\n');
  fs.writeFileSync(psPath, psScript, 'ascii');
  const r = spawnSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psPath],
    { encoding: 'utf8', timeout: 90000 },
  );
  if (!fs.existsSync(wavPath) || fs.statSync(wavPath).size < 10000) {
    throw new Error(`合成中文语音样本不存在且生成失败: ${(r.stderr || r.stdout || '').slice(0, 200)}`);
  }
  return wavPath;
}

// Close the previous case's browser contexts and end its rooms before starting
// the next case. Without this, a full-suite run keeps every earlier room's
// synthetic audio streaming into the ASR provider, exhausting the concurrent
// realtime-stream quota by the later cases (observed at TC-MI-014/016).
async function cleanupPreviousCaseResources() {
  for (const c of Array.from(openContexts)) {
    await c.close().catch(() => {});
    openContexts.delete(c);
  }
  const rids = Array.from(trackedRoomIds).filter((r) => /^[0-9a-z-]{1,64}$/i.test(r));
  trackedRoomIds.clear();
  for (const rid of rids) {
    await postSigned('/auth/room/endRoom', { room_id: rid }, 8000).catch(() => null);
  }
  if (rids.length) {
    await sleep(1800);
    try {
      const numRids = rids.filter((r) => /^[0-9]{6,12}$/.test(r));
      if (numRids.length) {
        const paths = numRids.map((r) => `/app/artifacts/meeting_summary/${r}`).join(' ');
        execFileSync('docker', ['exec', 'plugnmeet-dev-plugnmeet-api-1', 'sh', '-c', `rm -rf -- ${paths} 2>/dev/null; true`], { stdio: 'pipe' });
      }
    } catch { /* ignore */ }
  }
}

async function createHostMeetingWithSpeech(browser, suffix, label) {
  await cleanupPreviousCaseResources();
  const { registerViaUi } = await import(pathToFileURL(path.join(repoRoot, 'scripts/smoke-portal.mjs')).href);
  const portalCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  openContexts.add(portalCtx);
  const pp = await portalCtx.newPage();
  const uName = `miu_${label}_${suffix}`.replace(/[^a-z0-9_]/g, '').slice(0, 28);
  const uPwd = `MiTest!${suffix}aA1`;
  await registerViaUi(pp, uName, `${uName}@example.com`, uPwd);
  const uid = Number(dbQuery(`SELECT id FROM pnm_product_users WHERE username='${uName}' LIMIT 1;`));
  testUsers.push({ id: uid, username: uName, password: uPwd });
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
                // protojson 会省略值为 false 的 isPartial，final 帧只带 fromUserName/text，不能要求 isPartial 字段存在
                if (obj && typeof obj.text === 'string' && 'fromUserName' in obj) {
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
    // 测试用合成音频的停顿是数字静音；若 Opus 启用 DTX，静音期间可能停止发送音频帧，导致服务端 VAD
    // 收不到连续静音帧而无法在自然停顿处切句。测试侧关闭 usedtx，保证静音帧持续送达（正常麦克风底噪场景同理）。
    const OrigPC = window.RTCPeerConnection;
    if (OrigPC) {
      window.RTCPeerConnection = new Proxy(OrigPC, {
        construct(Target, args) {
          const pc = new Target(...args);
          const origSetRemote = pc.setRemoteDescription.bind(pc);
          pc.setRemoteDescription = (desc) => {
            if (desc && desc.type === 'answer' && typeof desc.sdp === 'string' && desc.sdp.includes('usedtx=1')) {
              desc = { type: desc.type, sdp: desc.sdp.replace(/usedtx=1/g, 'usedtx=0') };
            }
            return origSetRemote(desc);
          };
          return pc;
        },
      });
    }
    const ensureSyntheticStream = async () => {
      if (baseStream) return baseStream;
      audioContext = new AudioContext();
      const response = await fetch(url);
      const bytes = await response.arrayBuffer();
      const buffer = await audioContext.decodeAudioData(bytes);
      const source = audioContext.createBufferSource();
      const combined = audioContext.createBuffer(1, buffer.length + audioContext.sampleRate, audioContext.sampleRate);
      combined.getChannelData(0).set(buffer.getChannelData(0));
      // 给静音段叠加极低幅值抖动（约 -63dBFS），避免合成音频的纯零静音触发 Opus DTX/不发送静音帧，
      // 从而使服务端 VAD 收不到连续静音帧而无法在自然停顿处切句（正常麦克风底噪即可满足）。
      const combinedCh = combined.getChannelData(0);
      const dither = 24 / 32768;
      for (let i = 0; i < combinedCh.length; i++) combinedCh[i] += i & 1 ? dither : -dither;
      source.buffer = combined;
      source.loop = true;
      const destination = audioContext.createMediaStreamDestination();
      const gainNode = audioContext.createGain();
      source.connect(gainNode);
      gainNode.connect(destination);
      source.start(0);
      baseStream = destination.stream;
      window.__syntheticAudioPaused = false;
      window.__setSyntheticAudioPaused = (paused) => {
        window.__syntheticAudioPaused = Boolean(paused);
        // 通过增益归零输出真实静音帧（不要 suspend AudioContext，否则 RTP 音频帧停止，服务端 VAD 无法收到静音而触发 final）
        gainNode.gain.value = window.__syntheticAudioPaused ? 0 : 1;
        if (!window.__syntheticAudioPaused && audioContext.state === 'suspended') void audioContext.resume();
      };
      // VAD 调整为 900ms 后，测试用的循环 TTS 音频需模拟自然说话停顿（每 N 秒静音约 M 毫秒）才能按句产出 final，
      // 否则连续无停顿语音会合成一条 30s+ 超长 final，延迟周期总结出卡
      window.__naturalPauseTimer = null;
      window.__naturalPausePauseTimer = null;
      window.__startNaturalPauses = (intervalMs = 6000, pauseMs = 1400) => {
        if (window.__naturalPauseTimer) return;
        window.__naturalPauseTimer = window.setInterval(() => {
          if (window.__syntheticAudioPaused) return;
          gainNode.gain.value = 0;
          window.__naturalPausePauseTimer = window.setTimeout(() => {
            if (!window.__syntheticAudioPaused) gainNode.gain.value = 1;
          }, pauseMs);
        }, intervalMs);
      };
      window.__stopNaturalPauses = () => {
        if (window.__naturalPauseTimer) {
          window.clearInterval(window.__naturalPauseTimer);
          window.__naturalPauseTimer = null;
        }
        if (window.__naturalPausePauseTimer) {
          window.clearTimeout(window.__naturalPausePauseTimer);
          window.__naturalPausePauseTimer = null;
        }
        gainNode.gain.value = window.__syntheticAudioPaused ? 0 : 1;
      };
      const resume = () => { if (!window.__syntheticAudioPaused && audioContext.state === 'suspended') void audioContext.resume(); };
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
  return { page, ctx, roomId, meetingToken, portalUsername: uName, portalPassword: uPwd };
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

async function readFooterInfo(page) {
  return page.evaluate(() => {
    const panel = document.querySelector('[data-minutes-panel="true"], .minutes-panel');
    const footer = panel ? panel.querySelector('footer') : null;
    const sw = footer
      ? footer.querySelector(
          '[data-minutes-transcription-toggle], [role="switch"], input[type="checkbox"]',
        )
      : null;
    const summaryBtn = footer ? footer.querySelector('button[data-minutes-summary-toggle]') : null;
    const checked = sw
      ? sw.tagName === 'INPUT'
        ? sw.checked
        : sw.getAttribute('aria-checked') === 'true' ||
          sw.getAttribute('data-state') === 'checked'
      : null;
    const r = sw ? sw.getBoundingClientRect() : null;
    return {
      footerFound: !!footer,
      footerText: footer ? (footer.innerText || '').replace(/\s+/g, ' ').trim() : '',
      switchFound: !!sw,
      switchAttr: sw ? sw.hasAttribute('data-minutes-transcription-toggle') : false,
      switchRole: sw ? sw.getAttribute('role') || sw.tagName.toLowerCase() : null,
      switchAriaChecked: sw ? sw.getAttribute('aria-checked') : null,
      switchAriaLabel: sw ? sw.getAttribute('aria-label') : null,
      switchChecked: checked,
      switchRect: r
        ? { x: r.x, y: r.y, width: r.width, height: r.height }
        : null,
      switchText: sw ? (sw.innerText || '').trim() : '',
      summaryBtnFound: !!summaryBtn,
      summaryBtnText: summaryBtn ? (summaryBtn.innerText || '').trim() : null,
      summaryAria: summaryBtn ? summaryBtn.getAttribute('aria-label') : null,
    };
  });
}

function transcriptionSwitchLocator(page) {
  // 注意：panelSel 含逗号，必须用 :is() 组合，否则选择器列表会被逗号拆开、误匹配面板根节点
  const panelSel = ':is([data-minutes-panel="true"], .minutes-panel)';
  return page
    .locator(
      `${panelSel} footer [data-minutes-transcription-toggle], ${panelSel} [data-minutes-transcription-toggle], ${panelSel} footer [role="switch"], ${panelSel} footer input[type="checkbox"]`,
    )
    .first();
}

async function clickTranscriptionSwitch(page) {
  const loc = transcriptionSwitchLocator(page);
  const inner = loc.locator('[role="switch"], button, input').first();
  if (await inner.count()) await inner.click();
  else await loc.click();
}

async function readLiveSubtitleState(page) {
  return page.evaluate(() => {
    const vis = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return (
        r.width > 0 &&
        r.height > 0 &&
        cs.display !== 'none' &&
        cs.visibility !== 'hidden' &&
        Number(cs.opacity) !== 0
      );
    };
    const rectOf = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: r.x,
        y: r.y,
        top: r.top,
        bottom: r.bottom,
        left: r.left,
        right: r.right,
        width: r.width,
        height: r.height,
      };
    };
    const subTitle = document.querySelector('.sub-title');
    const subInner = document.querySelector('.sub-title > div') || subTitle;
    const history = document.querySelector('.SpeechHistory');
    const service = document.querySelector('.speechService');
    return {
      subTitleFound: !!subTitle,
      subTitleVisible: vis(subInner),
      subTitleRect: rectOf(subInner),
      subTitleText: subTitle
        ? (subTitle.innerText || subTitle.textContent || '').replace(/\s+/g, ' ').trim()
        : '',
      historyVisible: vis(history),
      historyRect: rectOf(history),
      serviceFound: !!service,
      serviceClass: service ? String(service.className) : null,
      viewport: { width: window.innerWidth, height: window.innerHeight },
    };
  });
}

function rectOverlapArea(a, b) {
  if (!a || !b) return 0;
  const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return Math.round(ix * iy);
}

async function readSummaryCardStates(page) {
  return page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('[data-minutes-summary-card]'));
    const content = document.querySelector('[data-minutes-content="true"]');
    const contentRect = content ? content.getBoundingClientRect() : null;
    return {
      contentScrollTop: content ? content.scrollTop : null,
      contentScrollHeight: content ? content.scrollHeight : null,
      contentClientHeight: content ? content.clientHeight : null,
      contentRect: contentRect
        ? {
            top: contentRect.top,
            bottom: contentRect.bottom,
            left: contentRect.left,
            right: contentRect.right,
            height: contentRect.height,
          }
        : null,
      cards: cards.map((card) => {
        const btn = card.querySelector('button[aria-expanded]');
        const r = btn ? btn.getBoundingClientRect() : card.getBoundingClientRect();
        const cr = card.getBoundingClientRect();
        return {
          expanded: btn ? btn.getAttribute('aria-expanded') : null,
          text: (card.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 120),
          headerRect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height },
          cardRect: { top: cr.top, bottom: cr.bottom, height: cr.height },
          inContentViewport: contentRect
            ? r.top >= contentRect.top - 2 && r.bottom <= contentRect.bottom + 2
            : false,
        };
      }),
    };
  });
}

async function readDocumentCard(page) {
  return page.evaluate(() => {
    const card = document.querySelector('[data-minutes-document-card]');
    if (!card) return { found: false };
    const rectOf = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height, width: r.width };
    };
    const contentArea = document.querySelector('[data-minutes-content="true"]');
    const toggle = card.querySelector('button[aria-expanded]');
    const dl = card.querySelector('[data-minutes-document-download]');
    const body = card.querySelector('[data-minutes-document-content]');
    const styles = getComputedStyle(card);
    return {
      found: true,
      rect: rectOf(card),
      contentRect: rectOf(contentArea),
      contentScrollTop: contentArea ? contentArea.scrollTop : null,
      contentScrollHeight: contentArea ? contentArea.scrollHeight : null,
      toggleFound: !!toggle,
      expanded: toggle ? toggle.getAttribute('aria-expanded') : null,
      downloadFound: !!dl,
      downloadAria: dl ? dl.getAttribute('aria-label') : null,
      bodyFound: !!body,
      bodyVisible: body ? body.getClientRects().length > 0 : false,
      bodyText: body ? (body.innerText || body.textContent || '').replace(/\s+/g, ' ').trim() : '',
      text: (card.innerText || card.textContent || '').replace(/\s+/g, ' ').trim(),
      position: styles.position,
      stickyTop: styles.top,
    };
  });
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

        const dlBtn = r.page.locator('[data-minutes-document-download], [data-minutes-panel="true"] button[aria-label="下载会议纪要"], .minutes-panel button[aria-label="下载会议纪要"]').first();
        if (!(await dlBtn.count())) {
          fails.push('缺少下载会议纪要按钮（新吸顶纪要卡标题 [data-minutes-document-download] 或现有 aria-label="下载会议纪要" 下载按钮）');
        } else {
          const t = ((await dlBtn.innerText()) || '').trim();
          if (t !== '') fails.push(`下载按钮仍带可见文字「${t}」（应纯图标无文字）`);
          if ((await dlBtn.locator('svg').count()) === 0) fails.push('下载按钮内无 svg 图标');
          // Radix Tooltip 默认 delayDuration=700ms，hover 后需轮询等待出现；偶发首次 hover 未触发时移开鼠标重试
          const tips = await (async () => {
            for (let attempt = 0; attempt < 3; attempt++) {
              await r.page.mouse.move(5, 5).catch(() => {});
              await r.page.waitForTimeout(150);
              await dlBtn.hover({ timeout: 5000 }).catch(() => {});
              const t0 = Date.now();
              while (Date.now() - t0 < 3000) {
                const found = await r.page.evaluate(() => Array.from(document.querySelectorAll('[role="tooltip"]')).filter((e) => e.getClientRects().length > 0).map((e) => (e.innerText || '').trim()));
                if (found.includes('下载会议纪要')) return found;
                await r.page.waitForTimeout(250);
              }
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
            if (!cardText.includes('小结')) fails.push(`总结卡片标题未显示「小结」（当前卡片文本开头=${JSON.stringify(cardText.slice(0, 30))}）`);
            if (cardText.includes('会中总结')) fails.push('总结卡片仍显示旧标题「会中总结」（应为「小结」）');
            if (cardText.includes('**')) fails.push('总结卡片正文仍显示字面 ** 裸星号（Markdown 未渲染）');
            const strongCount = await card0.locator('strong, b').count();
            if (strongCount === 0) fails.push('总结卡片正文中没有 <strong>/<b> 渲染元素（Markdown 加粗未生效）');
          }
        }
        await r.page.screenshot({ path: path.join(outDir, 'TC-MI-001-panel-layout.png') }).catch(() => {});

        record('TC-MI-001', fails.length === 0, fails.length ? fails.join('；') : '三段式精简布局、假数据清除、图标按钮精确、卡片标题「小结」与 Markdown 真实渲染（无裸 ** ）全部符合', { presentForbidden, markedCount, contentCount });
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

          // Format checks（2026-12-26 第三轮新口径：中文片段之间不得以空格分隔；保留 ASR 句子标点，不得剥离标点）, speaker prefix, no <br>/newline
          const segInfo = await readTranscriptSegments(r.page);
          let brCount = 0;
          let nlCount = 0;
          const cjkGapHits = [];
          const noSpeakerSegs = [];
          for (const sg of segInfo) {
            brCount += sg.br;
            if (sg.hasNl) nlCount++;
            if (!sg.speaker || !sg.speakerId) { noSpeakerSegs.push(sg.text.slice(0, 30)); continue; }
            const gap = sg.body.match(/[\u4e00-\u9fff。，、！？；：]\s+[\u4e00-\u9fff]/u);
            if (gap) cjkGapHits.push({ seg: sg.text.slice(0, 50), gap: gap[0] });
          }
          if (brCount > 0 || nlCount > 0) fails.push(`转写文字存在强制换行（br=${brCount}, 含\n文本段=${nlCount}），违反不换行要求`);
          if (cjkGapHits.length) fails.push(`转写文字中文片段之间仍有额外空格（中文应直接相连，不应人工插入空格）：${JSON.stringify(cjkGapHits.slice(0, 2))}`);
          if (noSpeakerSegs.length) fails.push(`转写段落缺少「显示名(用户ID): 」说话人标注：${JSON.stringify(noSpeakerSegs.slice(0, 2))}`);
          const combinedBody = segInfo.filter((sg) => sg.speaker && sg.speakerId).map((sg) => sg.body).join('');
          const cjkInBody = (combinedBody.match(/[\u4e00-\u9fff]/g) || []).length;
          if (cjkInBody >= 10 && !/[。！？]/.test(combinedBody)) {
            fails.push(`转写正文未保留 ASR 句子标点（。！？被剥离），句子边界丢失会导致语义不连贯：${JSON.stringify(combinedBody.slice(0, 60))}`);
          }

          // Auto-scroll pin-to-bottom check via forced-overflow probe (deterministic, independent of text volume)
          let scrollInfo = { found: false, followed: false };
          if (cjkCount >= 4) {
            scrollInfo = await r.page.evaluate(() => {
              const el = document.querySelector('[data-minutes-content="true"]');
              if (!el) return { found: false, followed: false };
              el.style.maxHeight = '100px';
              el.style.height = '100px';
              // 新需求：只有处于底部时才自动跟随；先把滚动条置于底部，验证新文字到达时保持吸底
              el.scrollTop = el.scrollHeight;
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

          record('TC-MI-002', fails.length === 0, fails.length ? fails.join('；') : `开面板即启动语音转写+会中总结；真实 ASR 转写文字（中文 ${cjkCount} 字）无换行、中文无多余空格且保留句子标点、底部时自动吸底可见`,
            { cjkCount, asrFinalCount, segCount: segInfo.length, speakerSegs, brCount, nlCount, cjkGapHits, combinedBodySample: combinedBody.slice(0, 120), scrollInfo, statusLast: st.last.json });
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
          while (Date.now() - t0 < 90000) {
            const cr = await minutesApi(r.page, r.meetingToken, 'GET', '/minutes/summary-cards?since_seq=0');
            cards = (cr.json && Array.isArray(cr.json.cards)) ? cr.json.cards : [];
            if (cards.length >= 2) break;
            await r.page.waitForTimeout(2500);
          }
          // Wait UI to render >= 2 cards
          const tu = Date.now();
          let uiCards = r.page.locator('[data-minutes-summary-card]');
          while (Date.now() - tu < 30000) {
            if ((await uiCards.count()) >= 2) break;
            await r.page.waitForTimeout(1000);
          }
          const uiCount = await uiCards.count();
          // 轮询刚结束时第 2 张卡可能恰好生成，UI 已出现 2 张时再刷新一次 API 避免计数滞后
          if (uiCount >= 2 || cards.length < 2) {
            const crFinal = await minutesApi(r.page, r.meetingToken, 'GET', '/minutes/summary-cards?since_seq=0');
            const finalCards = crFinal.json && Array.isArray(crFinal.json.cards) ? crFinal.json.cards : [];
            if (finalCards.length > cards.length) cards = finalCards;
          }
          if (cards.length < 2) fails.push(`90s 内后端周期总结卡片数量=${cards.length}（应 ≥2 张不同周期总结）`);
          for (const c of cards.slice(0, 2)) {
            if (!c.text || String(c.text).trim().length < 4) fails.push('总结卡片 text 为空或过短');
            if (/Range of input|invalid_parameter|failed/i.test(String(c.text))) fails.push(`总结卡片内容疑似错误信息：${String(c.text).slice(0, 80)}`);
          }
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
        const dlBtn = r.page.locator('[data-minutes-document-download], [data-minutes-panel="true"] button[aria-label="下载会议纪要"], .minutes-panel button[aria-label="下载会议纪要"]').first();
        if (!(await dlBtn.count())) {
          fails.push('找不到下载会议纪要按钮（[data-minutes-document-download] 或 aria-label="下载会议纪要"）');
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
                if (sg.speaker && sg.speakerId && /[\u4e00-\u9fff。，、！？；：]\s+[\u4e00-\u9fff]/u.test(sg.body)) { fails.push(`转写段落中文片段间含多余空格：${sg.text.slice(0, 40)}`); break; }
              }
              const multiBody = segs.filter((sg) => sg.speaker && sg.speakerId).map((sg) => sg.body).join('');
              if ((multiBody.match(/[\u4e00-\u9fff]/g) || []).length >= 10 && !/[。！？]/.test(multiBody)) fails.push('多人转写正文未保留 ASR 句子标点（语义边界丢失）');
              const perSpeakerCount = {};
              for (const sg of segs) { if (sg.speaker) perSpeakerCount[sg.speaker] = (perSpeakerCount[sg.speaker] || 0) + 1; }
              if (segs.length > 0 && Math.max(...Object.values(perSpeakerCount), 0) === segs.length) fails.push('所有转写都在同一说话人段落中，换人未产生新段落');
            }
            await r.page.screenshot({ path: path.join(outDir, 'TC-MI-008-multi-speaker.png') }).catch(() => {});
            record('TC-MI-008', fails.length === 0, fails.length ? fails.join('；') : `多人轮流说话转写流带说话人标注且换人自动分段（检测到 ${speakers.size} 个说话人、${segs.length} 个段落），中文无多余空格且保留句末标点`,
              { speakers: Array.from(speakers), segCount: segs.length, sample: segs.slice(0, 4).map((sg) => sg.text.slice(0, 50)) });
          } finally {
            if (gLaunch && gLaunch.ctx) await gLaunch.ctx.close().catch(() => {});
          }
        }
      } catch (e) {
        record('TC-MI-008', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-MI-009 页脚字幕开关仅控制本机字幕/字幕历史显示；文案样式与无空格规范
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-009')) {
      try {
        const r = await createHostMeetingWithSpeech(browser, suffix, 'm9');
        const fails = [];
        const opened = await openPanelViaToolbar(r.page);
        if (!opened) fails.push('点击工具栏图标未打开会议纪要面板');
        const stOn = await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === true && j.summarization_enabled === true, 45000);
        if (!stOn.ok) fails.push(`开面板后 45s 内转写与总结未同时开启（${JSON.stringify(stOn.last.json).slice(0, 120)}）`);
        let live0 = null;
        const tLive = Date.now();
        while (Date.now() - tLive < 30000) {
          live0 = await readLiveSubtitleState(r.page);
          if (live0.subTitleVisible && live0.subTitleText) break;
          await r.page.waitForTimeout(1000);
        }
        if (!live0 || !live0.subTitleVisible || !live0.subTitleText) fails.push('开面板后 30s 内实时字幕未显示，无法验证字幕开关显隐');

        const detail = await r.page.evaluate(() => {
          const panel = document.querySelector('[data-minutes-panel="true"], .minutes-panel');
          const footer = panel?.querySelector('footer');
          const sw = footer?.querySelector('[data-minutes-transcription-toggle]');
          const sumBtn = footer?.querySelector('button[data-minutes-summary-toggle]');
          const styleOf = (el) => {
            const cs = getComputedStyle(el);
            return { color: cs.color, fontWeight: cs.fontWeight, fontSize: cs.fontSize };
          };
          const transLabel = footer?.querySelector('[data-minutes-transcription-label]');
          const transStatus = footer?.querySelector('[data-minutes-transcription-status]');
          const sumLabel = footer?.querySelector('[data-minutes-summary-label]');
          const sumStatus = footer?.querySelector('[data-minutes-summary-status]');
          const groupText = (el) => (el?.parentElement?.textContent || '').replace(/\s+/g, '').trim();
          const histBtn = Array.from(document.querySelectorAll('button[aria-label="字幕历史"]')).find((b) => b.getClientRects().length > 0);
          const svc = document.querySelector('.speechService');
          return {
            footerFound: !!footer,
            footerText: (footer?.textContent || '').replace(/\s+/g, ' ').trim(),
            transLabelText: transLabel?.textContent?.trim() || '',
            transStatusText: transStatus?.textContent?.trim() || '',
            transGroupText: groupText(transLabel),
            transGap: transLabel && transStatus ? Math.round(transStatus.getBoundingClientRect().left - transLabel.getBoundingClientRect().right) : null,
            sumLabelText: sumLabel?.textContent?.trim() || '',
            sumStatusText: sumStatus?.textContent?.trim() || '',
            sumGroupText: groupText(sumLabel),
            sumGap: sumLabel && sumStatus ? Math.round(sumStatus.getBoundingClientRect().left - sumLabel.getBoundingClientRect().right) : null,
            transStyle: transLabel && transStatus ? { label: styleOf(transLabel), status: styleOf(transStatus) } : null,
            sumStyle: sumLabel && sumStatus ? { label: styleOf(sumLabel), status: styleOf(sumStatus) } : null,
            switchFound: !!sw,
            switchChecked: sw ? sw.getAttribute('aria-checked') === 'true' : null,
            switchRole: sw ? sw.getAttribute('role') || sw.tagName.toLowerCase() : null,
            summaryBtnFound: !!sumBtn,
            summaryBtnText: sumBtn ? (sumBtn.innerText || '').trim() : null,
            summaryAria: sumBtn?.getAttribute('aria-label') || null,
            historyBtnVisible: !!histBtn,
            serviceVisible: svc ? svc.getClientRects().length > 0 : false,
          };
        });
        if (!detail.footerFound) fails.push('右侧面板缺少底部页脚区(footer)');
        if (!['字幕开', '字幕关'].includes(detail.transGroupText)) {
          fails.push(`页脚字幕文案应为「字幕开」或「字幕关」（文字同样样式且不用空格隔开；实际 group="${detail.transGroupText}"，label="${detail.transLabelText}"，status="${detail.transStatusText}"，footer="${detail.footerText.slice(0, 80)}"）`);
        }
        if (!['会中总结启动', '会中总结停止'].includes(detail.sumGroupText)) {
          fails.push(`页脚会中总结文案应为「会中总结启动」或「会中总结停止」（文字同样样式且不用空格隔开；实际 group="${detail.sumGroupText}"，label="${detail.sumLabelText}"，status="${detail.sumStatusText}"）`);
        }
        if (detail.sumLabelText && detail.sumLabelText !== '会中总结') fails.push(`页脚会中总结标签应为「会中总结」（实际="${detail.sumLabelText}"）`);
        if (detail.transLabelText && detail.transLabelText !== '字幕') fails.push(`页脚字幕标签应为「字幕」（实际="${detail.transLabelText}"）`);
        if (detail.sumStatusText && detail.sumStatusText !== '停止') {
          fails.push(`会中总结运行中状态应为「停止」（实际 status="${detail.sumStatusText}"，完整应显示「会中总结停止」）`);
        }
        if (detail.transGap !== null && Math.abs(detail.transGap) > 2) {
          fails.push(`页脚「字幕」与状态文字之间仍有可见间隙（${detail.transGap}px；要求不用空格/间隙隔开，应相邻显示「字幕开/关」）`);
        }
        if (detail.sumGap !== null && Math.abs(detail.sumGap) > 2) {
          fails.push(`页脚「会中总结」与状态文字之间仍有可见间隙（${detail.sumGap}px；要求不用空格/间隙隔开，应相邻显示「会中总结启动/停止」）`);
        }
        if (detail.transStyle && (detail.transStyle.label.color !== detail.transStyle.status.color || detail.transStyle.label.fontWeight !== detail.transStyle.status.fontWeight || detail.transStyle.label.fontSize !== detail.transStyle.status.fontSize)) {
          fails.push(`页脚「字幕」与状态文字样式不一致（label=${JSON.stringify(detail.transStyle.label)}, status=${JSON.stringify(detail.transStyle.status)}）`);
        }
        if (detail.sumStyle && (detail.sumStyle.label.color !== detail.sumStyle.status.color || detail.sumStyle.label.fontWeight !== detail.sumStyle.status.fontWeight || detail.sumStyle.label.fontSize !== detail.sumStyle.status.fontSize)) {
          fails.push(`页脚「会中总结」与状态文字样式不一致（label=${JSON.stringify(detail.sumStyle.label)}, status=${JSON.stringify(detail.sumStyle.status)}）`);
        }
        if (!detail.summaryBtnFound) fails.push('页脚缺少现有会中总结图标按钮 button[data-minutes-summary-toggle]');
        else {
          if (detail.summaryBtnText !== '') fails.push(`会中总结图标按钮应保持纯图标无文字（当前按钮内文字=${JSON.stringify(detail.summaryBtnText)}）`);
          if (detail.summaryAria !== '停止会中总结') fails.push(`会中总结运行态按钮 aria-label='${detail.summaryAria}'（应为「停止会中总结」）`);
        }
        const swLoc = transcriptionSwitchLocator(r.page);
        let uiDiag = { switchFound: detail.switchFound };
        if (!(await swLoc.count())) {
          fails.push('页脚缺少字幕开关（switch：需带 data-minutes-transcription-toggle 或 role="switch"）');
        } else {
          if (detail.switchChecked !== true) fails.push(`运行态字幕 switch 未处于开启态（checked=${detail.switchChecked}）`);
          if (detail.switchRole && !['switch', 'checkbox'].includes(detail.switchRole)) fails.push(`字幕开关元素角色为 ${detail.switchRole}（应为 switch/checkbox）`);
          if (!detail.historyBtnVisible) fails.push('开启状态下未显示左侧「字幕历史」图标按钮');
          // 关闭字幕显示（仅本机显示，不影响后台转写/总结）
          await clickTranscriptionSwitch(r.page);
          const tOff = Date.now();
          let uiOff = false;
          while (Date.now() - tOff < 4000) {
            const fi = await readFooterInfo(r.page);
            if (fi.switchChecked === false) { uiOff = true; break; }
            await r.page.waitForTimeout(150);
          }
          if (!uiOff) fails.push('点击字幕开关后 4s 内开关 UI 未切换为关闭态');
          await r.page.waitForTimeout(1200);
          if (!(await isMinutesOpen(r.page))) fails.push('关闭字幕显示后面板被关闭（应保持打开）');
          await r.page.waitForTimeout(2500);
          const stStillOn = await getMinutesStatus(r.page, r.meetingToken);
          if (stStillOn.status !== 200 || stStillOn.json?.transcription_enabled !== true || stStillOn.json?.summarization_enabled !== true) {
            fails.push(`关闭字幕显示后后台状态被改变（实际=${JSON.stringify(stStillOn.json).slice(0, 140)}，期望 transcription_enabled=true 且 summarization_enabled=true；字幕开关只应控制本机显示/隐藏）`);
          }
          const subOff = await readLiveSubtitleState(r.page);
          if (subOff.subTitleVisible) fails.push('关闭字幕显示后本机实时字幕 .sub-title 仍可见');
          const histVisibleOff = await r.page.evaluate(() => Array.from(document.querySelectorAll('button[aria-label="字幕历史"]')).some((b) => b.getClientRects().length > 0));
          if (histVisibleOff) fails.push('关闭字幕显示后本机「字幕历史」图标按钮仍可见');
          const svcVisibleOff = await r.page.evaluate(() => { const s = document.querySelector('.speechService'); return s ? s.getClientRects().length > 0 : false; });
          if (svcVisibleOff) fails.push('关闭字幕显示后本机字幕组件 .speechService 仍可见');
          const lenBefore = (await readTranscriptSegments(r.page)).reduce((n, s) => n + s.body.length, 0);
          let grew = false;
          let lenAfter = lenBefore;
          const tGrow = Date.now();
          while (Date.now() - tGrow < 30000) {
            await r.page.waitForTimeout(1500);
            lenAfter = (await readTranscriptSegments(r.page)).reduce((n, s) => n + s.body.length, 0);
            if (lenAfter > lenBefore + 2) { grew = true; break; }
          }
          if (!grew) fails.push(`关闭字幕显示后 30s 内会议纪要转写文字未继续增长（${lenBefore}→${lenAfter} 字；后台转写不应被字幕显示开关影响）`);
          // 重新开启字幕显示
          await clickTranscriptionSwitch(r.page);
          const tOn = Date.now();
          let uiOn = false;
          while (Date.now() - tOn < 4000) {
            const fi = await readFooterInfo(r.page);
            if (fi.switchChecked === true) { uiOn = true; break; }
            await r.page.waitForTimeout(150);
          }
          if (!uiOn) fails.push('再次点击字幕开关后 4s 内开关 UI 未恢复开启态');
          const tResume = Date.now();
          let resumed = false;
          while (Date.now() - tResume < 25000) {
            const sub = await readLiveSubtitleState(r.page);
            const histVisibleOn = await r.page.evaluate(() => Array.from(document.querySelectorAll('button[aria-label="字幕历史"]')).some((b) => b.getClientRects().length > 0));
            if (histVisibleOn && (sub.subTitleVisible || sub.subTitleFound)) { resumed = true; break; }
            await r.page.waitForTimeout(1000);
          }
          if (!resumed) fails.push('重新开启字幕显示 25s 内未恢复左侧字幕历史按钮/实时字幕显示');
          const stAfter = await getMinutesStatus(r.page, r.meetingToken);
          if (stAfter.status !== 200 || stAfter.json?.transcription_enabled !== true || stAfter.json?.summarization_enabled !== true) {
            fails.push(`重新开启字幕显示后后台状态异常（实际=${JSON.stringify(stAfter.json).slice(0, 140)}）`);
          }
          uiDiag = { switchFound: true, uiOff, uiOn, lenBefore, lenAfter, grew, stStillOn: stStillOn.json, stAfter: stAfter.json };
        }
        await r.page.screenshot({ path: path.join(outDir, 'TC-MI-009-footer-switches.png') }).catch(() => {});
        record('TC-MI-009', fails.length === 0, fails.length ? fails.join('；') : '页脚文案与样式符合新规范（字幕开/关、会中总结启动/停止、同一样式无空格）；字幕 Switch 仅控制本机实时字幕与字幕历史显隐，面板不关、后台转写/总结保持开启且转写继续增长',
          { footer: detail, uiDiag });
      } catch (e) {
        record('TC-MI-009', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-MI-010 手动滚动后停止自动吸底，滚回底部恢复跟随
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-010')) {
      try {
        const r = await createHostMeetingWithSpeech(browser, suffix, 'm10');
        const fails = [];
        const diag = {};
        await openPanelViaToolbar(r.page);
        const stOn = await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === true, 45000);
        if (!stOn.ok) fails.push('开面板后 45s 内转写未开启，无法验证滚动跟随');
        await r.page.evaluate(() => {
          const el = document.querySelector('[data-minutes-content="true"]');
          if (el) { el.style.maxHeight = '120px'; el.style.height = '120px'; }
        });
        let overflow = { sh: 0, ch: 0 };
        const tOv = Date.now();
        while (Date.now() - tOv < 60000) {
          overflow = await r.page.evaluate(() => {
            const el = document.querySelector('[data-minutes-content="true"]');
            return el ? { sh: el.scrollHeight, ch: el.clientHeight, st: el.scrollTop } : { sh: 0, ch: 0, st: 0 };
          });
          if (overflow.sh > overflow.ch + 80) break;
          await r.page.waitForTimeout(1200);
        }
        diag.overflow = overflow;
        if (!(overflow.sh > overflow.ch + 80)) {
          fails.push(`60s 内内容区未产生足够可滚动溢出（scrollHeight=${overflow.sh}, clientHeight=${overflow.ch}，需 >80px），无法验证手动滚动`);
        } else {
          // 先滚到底部建立跟随状态
          await r.page.evaluate(() => {
            const el = document.querySelector('[data-minutes-content="true"]');
            if (el) { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event('scroll', { bubbles: true })); }
          });
          await r.page.waitForTimeout(600);
          // 模拟用户手动向上滚动（真实鼠标滚轮；失败时再程序化滚动兜底）
          const box = await r.page.locator('[data-minutes-content="true"]').first().boundingBox();
          if (box) await r.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await r.page.mouse.wheel(0, -260);
          await r.page.waitForTimeout(500);
          const readScroll = () => r.page.evaluate(() => {
            const el = document.querySelector('[data-minutes-content="true"]');
            const finals = (window.__transcriptionWsEvents || []).filter((e) => !e.isPartial).length;
            if (!el) return null;
            return {
              st: el.scrollTop,
              sh: el.scrollHeight,
              ch: el.clientHeight,
              dist: el.scrollHeight - el.clientHeight - el.scrollTop,
              textLen: (el.innerText || '').length,
              finals,
            };
          });
          let up = await readScroll();
          if (!up || up.dist < 40) {
            await r.page.evaluate(() => {
              const el = document.querySelector('[data-minutes-content="true"]');
              if (el) {
                el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight - 80);
                el.dispatchEvent(new Event('scroll', { bubbles: true }));
              }
            });
            await r.page.waitForTimeout(400);
            up = await readScroll();
          }
          diag.afterManualUp = up;
          if (!up || up.dist < 40) {
            fails.push('无法让内容区停留在非底部位置（手动向上滚动未生效），无法验证滚动跟随暂停');
          } else {
            const baseline = up;
            let afterUp = null;
            const tNew = Date.now();
            while (Date.now() - tNew < 25000) {
              await r.page.waitForTimeout(1000);
              afterUp = await readScroll();
              if (afterUp && (afterUp.finals > baseline.finals || afterUp.textLen > baseline.textLen + 1 || afterUp.sh > baseline.sh + 5)) break;
            }
            diag.whileScrolledUp = afterUp;
            if (!afterUp || !(afterUp.finals > baseline.finals || afterUp.textLen > baseline.textLen + 1 || afterUp.sh > baseline.sh + 5)) {
              fails.push('25s 内未等到新的转写文字到达，无法验证手动滚动期间的跟随暂停');
            } else {
              const stDelta = Math.abs(afterUp.st - baseline.st);
              if (stDelta > 8 || afterUp.dist < 40) {
                fails.push(`用户手动向上滚动后新文字到达时滚动条被拉回/跳动（scrollTop ${baseline.st.toFixed(0)}→${afterUp.st.toFixed(0)}，距底部 ${baseline.dist.toFixed(0)}→${afterUp.dist.toFixed(0)}，应保持用户滚动位置不动）`);
              }
            }
            // 滚回底部，验证恢复自动跟随
            if (box) await r.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await r.page.mouse.wheel(0, 5000);
            await r.page.waitForTimeout(600);
            let backBottom = await readScroll();
            if (!backBottom || backBottom.dist > 12) {
              await r.page.evaluate(() => {
                const el = document.querySelector('[data-minutes-content="true"]');
                if (el) { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event('scroll', { bubbles: true })); }
              });
              await r.page.waitForTimeout(500);
              backBottom = await readScroll();
            }
            let followed = false;
            let followSnap = null;
            const tFollow = Date.now();
            while (Date.now() - tFollow < 25000) {
              await r.page.waitForTimeout(1000);
              const cur = await readScroll();
              followSnap = cur;
              const changed = cur && backBottom && (cur.finals > backBottom.finals || cur.textLen > backBottom.textLen + 1 || cur.sh > backBottom.sh + 5);
              if (changed && cur.sh > cur.ch + 10 && cur.dist <= 40 && cur.st > 0) { followed = true; break; }
            }
            diag.backToBottom = backBottom;
            diag.afterFollow = followSnap;
            if (!followed) fails.push('用户把滚动条滚回底部后，新文字到达时未恢复自动吸底跟随（距底部未保持 ≤40px）');
          }
        }
        await r.page.screenshot({ path: path.join(outDir, 'TC-MI-010-manual-scroll.png') }).catch(() => {});
        record('TC-MI-010', fails.length === 0, fails.length ? fails.join('；') : '内容区手动向上滚动后新转写到达滚动位置保持不动（不再被拉回底部），滚回底部后恢复自动吸底跟随', diag);
      } catch (e) {
        record('TC-MI-010', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-MI-011 转写文本中文片段间无多余空格并保留 ASR 句子标点
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-011')) {
      try {
        const r = await createHostMeetingWithSpeech(browser, suffix, 'm11');
        const fails = [];
        await openPanelViaToolbar(r.page);
        const stOn = await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === true, 45000);
        if (!stOn.ok) fails.push('开面板后 45s 内转写未开启，无法验证转写文本格式');
        const t0 = Date.now();
        let finals = [];
        let segs = [];
        let subInfo = null;
        let lastPauseAt = 0;
        let pauseCount = 0;
        while (Date.now() - t0 < 90000) {
          finals = await r.page.evaluate(() => (window.__transcriptionWsEvents || []).filter((e) => !e.isPartial).map((e) => e.text));
          segs = await readTranscriptSegments(r.page);
          subInfo = await readLiveSubtitleState(r.page);
          const cjk = segs.reduce((n, s) => n + (s.body.match(/[\u4e00-\u9fff]/g) || []).length, 0);
          if (finals.length >= 2 && cjk >= 10 && subInfo.subTitleVisible && subInfo.subTitleText) break;
          // VAD 调大到 900ms 后连续合成语音（无长停顿）可能长时间只产出 1 条长 final；
          // 通过短暂静音（暂停合成音频 2.2s）模拟自然停顿，触发多条 final 以验证跨 final 中文拼接规则
          if (finals.length < 2 && Date.now() - lastPauseAt > 8000 && (subInfo.subTitleText || cjk >= 2)) {
            lastPauseAt = Date.now();
            pauseCount++;
            await r.page.evaluate(() => window.__setSyntheticAudioPaused?.(true));
            await r.page.waitForTimeout(2200);
            await r.page.evaluate(() => window.__setSyntheticAudioPaused?.(false));
            await r.page.waitForTimeout(800);
            continue;
          }
          await r.page.waitForTimeout(1500);
        }
        const cjkBody = segs.map((s) => s.body).join('');
        const cjkCount = (cjkBody.match(/[\u4e00-\u9fff]/g) || []).length;
        if (finals.length < 2) fails.push(`90s 内 ASR final 事件不足 2 条（实际 ${finals.length}，模拟停顿 ${pauseCount} 次仍不足），无法验证多句拼接`);
        if (cjkCount < 8) fails.push(`90s 内会议纪要中文转写不足（${cjkCount} 字），无法验证转写文本格式`);
        const segGapHits = [];
        for (const sg of segs) {
          const gap = sg.body.match(/[\u4e00-\u9fff。，、！？；：]\s+[\u4e00-\u9fff]/u);
          if (gap) segGapHits.push({ seg: sg.text.slice(0, 60), gap: gap[0] });
        }
        if (segGapHits.length) fails.push(`会议纪要转写正文中文片段之间仍有空格：${JSON.stringify(segGapHits.slice(0, 2))}`);
        if (cjkCount >= 8 && !/[。！？]/.test(cjkBody)) fails.push(`会议纪要转写正文未保留 ASR 句子标点（当前正文=${JSON.stringify(cjkBody.slice(0, 80))}）`);
        const normCjk = (s) => String(s).replace(/\s+/g, '');
        const subText = subInfo?.subTitleText || '';
        const rawFinalWithPunct = finals.find((t) => /[。！？]/.test(t));
        if (rawFinalWithPunct) {
          const trimmed = rawFinalWithPunct.trim();
          const foundIntact = segs.some((sg) => normCjk(sg.body).includes(normCjk(trimmed))) || normCjk(subText).includes(normCjk(trimmed));
          if (!foundIntact) fails.push(`ASR 原始句子「${trimmed.slice(0, 40)}」在会议纪要/字幕中未完整保留（标点或文字被改写/剥离）`);
        }
        const subGap = subText.match(/[\u4e00-\u9fff。，、！？；：]\s+[\u4e00-\u9fff]/u);
        if (subGap) fails.push(`实时字幕 .sub-title 中文句子/片段之间出现多余空格：${JSON.stringify(subGap[0])}（当前字幕=${JSON.stringify(subText.slice(0, 80))}）`);
        if (!/[。！？]/.test(subText)) fails.push(`实时字幕未保留 ASR 句子标点（当前字幕=${JSON.stringify(subText.slice(0, 80))}）`);
        await r.page.screenshot({ path: path.join(outDir, 'TC-MI-011-transcript-format.png') }).catch(() => {});
        record('TC-MI-011', fails.length === 0, fails.length ? fails.join('；') : `转写文本格式符合新口径：会议纪要（${cjkCount} 字）与实时字幕中文片段间无多余空格、完整保留 ASR 句子及句末标点（final ${finals.length} 条）`,
          { finals: finals.slice(0, 6), segs: segs.map((s) => s.text.slice(0, 80)), subTitleText: subText.slice(0, 160), segGapHits, pauseCount });
      } catch (e) {
        record('TC-MI-011', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-MI-012 打开字幕历史时实时字幕保持底部原位不跑顶
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-012')) {
      try {
        const r = await createHostMeetingWithSpeech(browser, suffix, 'm12');
        const fails = [];
        await openPanelViaToolbar(r.page);
        await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === true, 45000);
        let before = null;
        const t0 = Date.now();
        while (Date.now() - t0 < 30000) {
          before = await readLiveSubtitleState(r.page);
          if (before.subTitleVisible && before.subTitleText) break;
          await r.page.waitForTimeout(1000);
        }
        if (!before || !before.subTitleVisible || !before.subTitleText) {
          fails.push('30s 内实时字幕未出现，无法验证打开字幕历史时的位置');
        } else {
          await r.page.evaluate(() => {
            const btn = Array.from(document.querySelectorAll('button[aria-label="字幕历史"]')).find((b) => b.getClientRects().length > 0);
            if (!btn) throw new Error('未找到可见的「字幕历史」图标按钮');
            btn.click();
          });
          await r.page.waitForFunction(() => Boolean(document.querySelector('.SpeechHistory')), null, { timeout: 5000 }).catch(() => {});
          await r.page.waitForTimeout(900);
          let openState = await readLiveSubtitleState(r.page);
          const tWait = Date.now();
          while (Date.now() - tWait < 12000 && !(openState.subTitleVisible && openState.subTitleText)) {
            await r.page.waitForTimeout(500);
            openState = await readLiveSubtitleState(r.page);
          }
          if (!openState.historyVisible) fails.push('点击字幕历史按钮后 .SpeechHistory 弹层未打开');
          if (!openState.subTitleVisible || !openState.subTitleText) {
            fails.push('打开字幕历史后实时字幕不可见或为空');
          } else {
            const dy = (openState.subTitleRect?.top ?? 0) - (before.subTitleRect?.top ?? 0);
            const centerY = (openState.subTitleRect.top + openState.subTitleRect.bottom) / 2;
            if (Math.abs(dy) > 40) fails.push(`打开字幕历史后实时字幕位置跳动（top ${before.subTitleRect.top.toFixed(0)}→${openState.subTitleRect.top.toFixed(0)}，位移 ${dy.toFixed(0)}px，应保持底部原位不跑顶）`);
            if (centerY < openState.viewport.height * 0.55) fails.push(`打开字幕历史后实时字幕跑到屏幕上半区（中心 y=${centerY.toFixed(0)}，视口高 ${openState.viewport.height}）`);
            const ov = rectOverlapArea(openState.subTitleRect, openState.historyRect);
            if (ov > 0) fails.push(`打开字幕历史后实时字幕与历史弹层重叠（重叠面积 ${ov}px²）`);
          }
          await r.page.locator('.SpeechHistory h2 button').last().evaluate((el) => el.click()).catch(() => {});
          await r.page.waitForFunction(() => !document.querySelector('.SpeechHistory'), null, { timeout: 5000 }).catch(() => {});
          await r.page.waitForTimeout(700);
          let closedState = await readLiveSubtitleState(r.page);
          const tC = Date.now();
          while (Date.now() - tC < 10000 && !(closedState.subTitleVisible && closedState.subTitleText)) {
            await r.page.waitForTimeout(500);
            closedState = await readLiveSubtitleState(r.page);
          }
          if (!closedState.subTitleVisible || !closedState.subTitleText) {
            fails.push('关闭字幕历史后实时字幕不可见或为空');
          } else if (before.subTitleRect && closedState.subTitleRect && Math.abs(closedState.subTitleRect.top - before.subTitleRect.top) > 40) {
            fails.push(`关闭字幕历史后实时字幕位置未回到原底部位置（${before.subTitleRect.top.toFixed(0)}→${closedState.subTitleRect.top.toFixed(0)}）`);
          }
          await r.page.screenshot({ path: path.join(outDir, 'TC-MI-012-history-subtitle-position.png') }).catch(() => {});
          record('TC-MI-012', fails.length === 0, fails.length ? fails.join('；') : `打开字幕历史时实时字幕保持在底部原位（top ${before.subTitleRect.top.toFixed(0)}→${openState.subTitleRect.top.toFixed(0)}px，与历史弹层不重叠），关闭后位置不变`,
            { before: before.subTitleRect, open: openState.subTitleRect, history: openState.historyRect, closed: closedState.subTitleRect, viewport: openState.viewport });
        }
        if (fails.length && !results.some((x) => x.id === 'TC-MI-012')) {
          record('TC-MI-012', false, fails.join('；'), {});
        }
      } catch (e) {
        record('TC-MI-012', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-MI-013 点击会中总结卡片折叠时标题行不跳动（向上收缩）
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-013')) {
      try {
        const r = await createHostMeetingWithSpeech(browser, suffix, 'm13');
        const fails = [];
        await openPanelViaToolbar(r.page);
        await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === true, 45000);
        await r.page.evaluate(() => {
          const el = document.querySelector('[data-minutes-content="true"]');
          if (el) { el.style.maxHeight = '420px'; el.style.height = '420px'; }
        });
        const startRes = await minutesApi(r.page, r.meetingToken, 'POST', '/minutes/session', { action: 'start_summary', interval_seconds: 15, seq: Date.now() });
        if (startRes.status !== 200 || !startRes.json?.status) fails.push(`启动 15s 短周期总结失败（HTTP ${startRes.status}）`);
        const tCard = Date.now();
        let cardCount = 0;
        while (Date.now() - tCard < 80000) {
          cardCount = await r.page.locator('[data-minutes-summary-card]').count();
          if (cardCount >= 1) break;
          await r.page.waitForTimeout(2000);
        }
        if (!cardCount) {
          fails.push('80s 内未生成任何会中总结卡片，无法验证折叠锚定');
          record('TC-MI-013', false, fails.join('；'), { cardCount, startStatus: startRes.status });
        } else {
          await r.page.evaluate(() => {
            window.__stopNaturalPauses?.();
            window.__setSyntheticAudioPaused?.(true);
          });
          await r.page.waitForTimeout(2000);
          let stable = false;
          let lastSig = '';
          let stableCount = 0;
          const tStable = Date.now();
          while (Date.now() - tStable < 12000) {
            const sig = await r.page.evaluate(() => {
              const el = document.querySelector('[data-minutes-content="true"]');
              return el ? `${el.scrollHeight}|${(el.innerText || '').length}|${document.querySelectorAll('[data-minutes-summary-card]').length}` : 'none';
            });
            if (sig === lastSig) {
              stableCount++;
              if (stableCount >= 2) { stable = true; break; }
            } else {
              stableCount = 0;
            }
            lastSig = sig;
            await r.page.waitForTimeout(1500);
          }
          await r.page.evaluate(() => {
            const el = document.querySelector('[data-minutes-content="true"]');
            if (el) { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event('scroll', { bubbles: true })); }
          });
          await r.page.waitForTimeout(500);
          let cardStates = await readSummaryCardStates(r.page);
          let targetIndex = cardStates.cards.findIndex((c) => c.expanded === 'true' && c.inContentViewport);
          if (targetIndex < 0) {
            await r.page.evaluate(() => {
              const btns = Array.from(document.querySelectorAll('[data-minutes-summary-card] button[aria-expanded="true"]'));
              const btn = btns[btns.length - 1];
              if (btn) btn.scrollIntoView({ block: 'center' });
            });
            await r.page.waitForTimeout(500);
            cardStates = await readSummaryCardStates(r.page);
            targetIndex = cardStates.cards.findIndex((c) => c.expanded === 'true' && c.inContentViewport);
          }
          if (targetIndex < 0) {
            fails.push('找不到位于内容区可视范围内的展开态总结卡片标题行');
            record('TC-MI-013', false, fails.join('；'), { cardCount, cardStates });
          } else {
            const cardLoc = r.page.locator('[data-minutes-summary-card]').nth(targetIndex);
            const headerBtn = cardLoc.locator('button[aria-expanded]').first();
            const before = cardStates.cards[targetIndex];
            const beforeScroll = { st: cardStates.contentScrollTop, sh: cardStates.contentScrollHeight, ch: cardStates.contentClientHeight };
            await headerBtn.click();
            await r.page.waitForTimeout(600);
            const afterStates = await readSummaryCardStates(r.page);
            const after = afterStates.cards[targetIndex];
            const dy = after.headerRect.top - before.headerRect.top;
            const cardHeightDelta = after.cardRect.height - before.cardRect.height;
            if (after.expanded !== 'false') fails.push(`点击总结卡片折叠按钮后 aria-expanded=${after.expanded}（应为 false）`);
            if (Math.abs(dy) > 6) fails.push(`点击折叠后卡片标题行位置跳动 ${dy.toFixed(0)}px（top ${before.headerRect.top.toFixed(0)}→${after.headerRect.top.toFixed(0)}，点击目标位移；应原地向上收缩，位移 ≤6px）`);
            if (cardHeightDelta > -10) fails.push(`点击折叠后卡片高度未明显收缩（height ${before.cardRect.height.toFixed(0)}→${after.cardRect.height.toFixed(0)}）`);
            await r.page.screenshot({ path: path.join(outDir, 'TC-MI-013-collapse-anchor.png') }).catch(() => {});
            record('TC-MI-013', fails.length === 0, fails.length ? fails.join('；') : `点击会中总结卡片折叠后标题行保持原位（top 位移 ${dy.toFixed(1)}px），卡片高度 ${before.cardRect.height.toFixed(0)}→${after.cardRect.height.toFixed(0)}px 向上收缩，点击目标不跳动`,
              { targetIndex, cardCount, stable, before: { headerRect: before.headerRect, cardRect: before.cardRect, expanded: before.expanded }, after: { headerRect: after.headerRect, cardRect: after.cardRect, expanded: after.expanded }, dy, beforeScroll, afterScroll: { st: afterStates.contentScrollTop, sh: afterStates.contentScrollHeight, ch: afterStates.contentClientHeight } });
          }
        }
      } catch (e) {
        record('TC-MI-013', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-MI-014 会议纪要开启并正常结束后，历史列表可下载真实会议纪要
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-014')) {
      try {
        const r = await createHostMeetingWithSpeech(browser, suffix, 'm14');
        const fails = [];
        const diag = {};
        const norm = (x) => String(x || '').replace(/\s+/g, '');
        await openPanelViaToolbar(r.page);
        await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === true, 45000);
        const startRes = await minutesApi(r.page, r.meetingToken, 'POST', '/minutes/session', { action: 'start_summary', interval_seconds: 15, seq: Date.now() });
        if (startRes.status !== 200 || !startRes.json?.status) fails.push(`启动 15s 短周期总结失败（HTTP ${startRes.status}）`);
        let segs = [];
        let cardCount = 0;
        let cards = [];
        const tWait = Date.now();
        while (Date.now() - tWait < 100000) {
          segs = await readTranscriptSegments(r.page);
          cardCount = await r.page.locator('[data-minutes-summary-card]').count();
          if (cardCount >= 1) {
            const cr = await minutesApi(r.page, r.meetingToken, 'GET', '/minutes/summary-cards?since_seq=0');
            cards = Array.isArray(cr.json?.cards) ? cr.json.cards : [];
          }
          const cjk = segs.reduce((n, s) => n + (s.body.match(/[\u4e00-\u9fff]/g) || []).length, 0);
          if (cjk >= 8 && cardCount >= 1 && cards.length >= 1) break;
          await r.page.waitForTimeout(2000);
        }
        const sampleBody = segs.map((s) => s.body).find((b) => (b.match(/[\u4e00-\u9fff]/g) || []).length >= 4) || '';
        const sumHan = (String(cards[0]?.text || '').replace(/[#*`>\-]/g, ' ').match(/[\u4e00-\u9fff]{4,}/) || [''])[0];
        if (!sampleBody) fails.push('100s 内未获取到会议转写中文内容');
        if (!sumHan) fails.push('100s 内未生成小结卡片内容（GET /minutes/summary-cards 为空）');
        const endRes = await postSigned('/auth/room/endRoom', { room_id: r.roomId });
        diag.endStatus = endRes.status;
        if (endRes.status !== 200) fails.push(`调用结束会议接口失败（HTTP ${endRes.status}）`);
        const loginRes = await portalLoginApi(r.portalUsername, r.portalPassword);
        if (loginRes.status !== 200 || !loginRes.token) fails.push(`临时房主门户登录失败（HTTP ${loginRes.status}）`);
        let histItem = null;
        const tHist = Date.now();
        while (Date.now() - tHist < 45000) {
          const hr = await nodePortalApi(loginRes.token, 'GET', '/api/v1/meetings/history?page=1&page_size=10');
          const list = Array.isArray(hr.json?.meetings) ? hr.json.meetings : [];
          histItem = list.find((m) => String(m.room_id) === String(r.roomId)) || null;
          if (histItem && histItem.has_minutes === true && histItem.status === 'ended') break;
          await r.page.waitForTimeout(2000);
        }
        diag.historyItem = histItem;
        if (!histItem) fails.push('会议结束后 45s 内门户历史列表 GET /api/v1/meetings/history 未出现该会议');
        else {
          if (histItem.status !== 'ended') fails.push(`会议正常结束后历史记录状态=${histItem.status}（应为 ended）`);
          if (histItem.has_minutes !== true) fails.push(`会议结束后历史记录 has_minutes=${histItem.has_minutes}（应为 true，表示已持久化会议纪要可下载）`);
        }
        let apiDownload = null;
        if (loginRes.token) {
          apiDownload = await nodePortalApi(loginRes.token, 'GET', `/api/v1/meetings/${r.roomId}/minutes-download`);
          if (apiDownload.status !== 200 || apiDownload.json?.status !== true || typeof apiDownload.json?.content !== 'string') {
            fails.push(`GET /api/v1/meetings/:roomId/minutes-download 契约不符：HTTP ${apiDownload.status} body=${JSON.stringify(apiDownload.json).slice(0, 160)}（期望 200 且 status=true, content 为非空纪要文本）`);
          } else {
            const content = apiDownload.json.content;
            const contentNorm = norm(content);
            if (!content.includes('会议纪要')) fails.push('后端下载纪要缺少「会议纪要」标题');
            if (sampleBody && !contentNorm.includes(norm(sampleBody).slice(0, 6))) fails.push(`后端下载纪要未包含会议转写片段「${norm(sampleBody).slice(0, 6)}」`);
            if (sumHan && !contentNorm.includes(norm(sumHan).slice(0, 6))) fails.push(`后端下载纪要未包含会议小结片段「${sumHan.slice(0, 8)}」`);
          }
        }
        let uiDownload = '';
        try {
          const portal = await openPortalHomeByLogin(browser, r.portalUsername, r.portalPassword);
          try {
            await portal.page.getByRole('tab', { name: '会议历史', exact: true }).click();
            await portal.page.waitForTimeout(1000);
            const targetTitle = `MI测试_m14_${suffix}`;
            const titleEl = portal.page.getByRole('heading', { name: targetTitle, exact: true }).first();
            const titleFound = await titleEl.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false);
            if (!titleFound) fails.push(`首页会议历史列表未显示该已结束会议「${targetTitle}」`);
            else {
              // 刷新一次确保后端最新历史/纪要字段已反映到列表
              const refreshBtn = portal.page.locator('button[aria-label="刷新会议列表"]:visible').first();
              if (await refreshBtn.count()) {
                await refreshBtn.click().catch(() => {});
                await portal.page.waitForTimeout(1500);
              }
              const dlBtn = portal.page.locator('[data-history-minutes-download]:visible, button[aria-label="下载会议纪要"]:visible').first();
              if (!(await dlBtn.count())) {
                fails.push('会议历史列表该会议卡片缺少下载会议纪要按钮（[data-history-minutes-download] 或 aria-label="下载会议纪要"）');
              } else {
                const dlPromise = portal.page.waitForEvent('download', { timeout: 12000 }).catch(() => null);
                await dlBtn.click().catch(() => {});
                const dl = await dlPromise;
                if (!dl) fails.push('点击历史列表下载会议纪要按钮未触发文件下载');
                else {
                  const p = await dl.path();
                  uiDownload = p && fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
                  if (!uiDownload.includes('会议纪要')) fails.push('历史列表下载文件缺少「会议纪要」标题');
                  if (sampleBody && !norm(uiDownload).includes(norm(sampleBody).slice(0, 6))) fails.push('历史列表下载文件未包含会议转写内容');
                  if (sumHan && !norm(uiDownload).includes(norm(sumHan).slice(0, 6))) fails.push('历史列表下载文件未包含会议小结内容');
                }
              }
            }
            await portal.page.screenshot({ path: path.join(outDir, 'TC-MI-014-history-minutes-download.png') }).catch(() => {});
          } finally {
            await portal.ctx.close().catch(() => {});
            openContexts.delete(portal.ctx);
          }
        } catch (e) {
          fails.push(`历史列表 UI 验收异常：${redact(e.message)}`);
        }
        record(
          'TC-MI-014',
          fails.length === 0,
          fails.length
            ? fails.join('；')
            : `会议纪要开启并正常结束后，历史列表 has_minutes=true 且可下载真实会议纪要（API ${apiDownload?.json?.content?.length || 0} 字符、UI 下载 ${uiDownload.length} 字符，含转写与小结内容）`,
          {
            ...diag,
            apiDownloadStatus: apiDownload?.status,
            apiDownloadLen: apiDownload?.json?.content?.length || 0,
            uiDownloadLen: uiDownload.length,
            sampleBody: sampleBody.slice(0, 24),
            sumHan: sumHan.slice(0, 16),
          },
        );
      } catch (e) {
        record('TC-MI-014', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-MI-016 右侧纪要栏顶部吸顶可折叠「会议纪要」卡片
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-016')) {
      try {
        const r = await createHostMeetingWithSpeech(browser, suffix, 'm16');
        const fails = [];
        const norm = (x) => String(x || '').replace(/\s+/g, '');
        await openPanelViaToolbar(r.page);
        await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === true, 45000);
        const startRes = await minutesApi(r.page, r.meetingToken, 'POST', '/minutes/session', { action: 'start_summary', interval_seconds: 15, seq: Date.now() });
        if (startRes.status !== 200 || !startRes.json?.status) fails.push(`启动 15s 短周期总结失败（HTTP ${startRes.status}）`);
        let doc = { found: false };
        let segs = [];
        let cardCount = 0;
        const tWait = Date.now();
        while (Date.now() - tWait < 100000) {
          doc = await readDocumentCard(r.page);
          segs = await readTranscriptSegments(r.page);
          cardCount = await r.page.locator('[data-minutes-summary-card]').count();
          const cjk = segs.reduce((n, s) => n + (s.body.match(/[\u4e00-\u9fff]/g) || []).length, 0);
          if (doc.found && cjk >= 8 && cardCount >= 1) break;
          await r.page.waitForTimeout(2000);
        }
        const cjk = segs.reduce((n, s) => n + (s.body.match(/[\u4e00-\u9fff]/g) || []).length, 0);
        if (!doc.found) {
          fails.push('右侧会议纪要栏顶部缺少吸顶可折叠「会议纪要」卡片 [data-minutes-document-card]');
        } else {
          if (cjk < 8) fails.push(`100s 内会议纪要转写中文不足（${cjk} 字）`);
          if (cardCount < 1) fails.push('100s 内未生成小结卡片，无法验证会议纪要卡片聚合内容');
          if (!doc.text.includes('会议纪要')) fails.push(`顶部卡片未显示「会议纪要」标题（当前文本开头=${JSON.stringify(doc.text.slice(0, 40))}）`);
          if (!doc.toggleFound) fails.push('会议纪要卡片缺少可折叠切换按钮 button[aria-expanded]');
          if (!doc.downloadFound) fails.push('会议纪要卡片标题缺少下载按钮 [data-minutes-document-download]');
          if (doc.expanded === 'false') {
            await r.page.locator('[data-minutes-document-card] button[aria-expanded]').first().click().catch(() => {});
            await r.page.waitForTimeout(400);
          }
          const expandedDoc = await readDocumentCard(r.page);
          if (expandedDoc.bodyVisible && expandedDoc.rect && expandedDoc.rect.height > 200) {
            fails.push(`会议纪要卡片展开高度过高（${expandedDoc.rect.height.toFixed(0)}px > 200px，应限制高度避免盖住语音转写内容）`);
          }
          const sampleBody = segs.map((s) => s.body).find((b) => (b.match(/[\u4e00-\u9fff]/g) || []).length >= 4) || '';
          const summaryTexts = await r.page.locator('[data-minutes-summary-card]').allInnerTexts().catch(() => []);
          const sumSample = String(summaryTexts[0] || '').replace(/\s+/g, ' ');
          const sumHan = (sumSample.match(/[\u4e00-\u9fff]{4,}/g) || ['']).sort((a, b) => b.length - a.length)[0] || '';
          const docNorm = norm(expandedDoc.bodyText);
          if (sampleBody && !docNorm.includes(norm(sampleBody).slice(0, 6))) {
            fails.push(`会议纪要卡片内容未包含当前转写文字片段「${norm(sampleBody).slice(0, 6)}」（内容开头=${JSON.stringify(expandedDoc.bodyText.slice(0, 100))}）`);
          }
          if (sumHan && !docNorm.includes(norm(sumHan).slice(0, 6))) {
            fails.push(`会议纪要卡片内容未包含当前小结片段「${sumHan.slice(0, 8)}」（内容开头=${JSON.stringify(expandedDoc.bodyText.slice(0, 100))}）`);
          }
          const contentH = await r.page.evaluate(() => {
            const el = document.querySelector('[data-minutes-content="true"]');
            return el ? { top: el.getBoundingClientRect().top, height: el.getBoundingClientRect().height, scrollHeight: el.scrollHeight } : null;
          });
          if (contentH && expandedDoc.rect && contentH.scrollHeight < expandedDoc.rect.height + 40) {
            fails.push(`面板内容区内容高度不足以验证「展开不遮挡转写」（contentScrollHeight=${contentH.scrollHeight}, cardHeight=${expandedDoc.rect.height.toFixed(0)}）`);
          }
          // 吸顶：固定内容区高度并滚动后，卡片仍固定在内容区顶部
          await r.page.evaluate(() => {
            const el = document.querySelector('[data-minutes-content="true"]');
            if (el) { el.style.maxHeight = '360px'; el.style.height = '360px'; }
          });
          await r.page.waitForTimeout(400);
          const beforeScroll = await readDocumentCard(r.page);
          await r.page.evaluate(() => {
            const el = document.querySelector('[data-minutes-content="true"]');
            if (el) { el.scrollTop = Math.min(160, Math.max(0, el.scrollHeight - el.clientHeight)); el.dispatchEvent(new Event('scroll', { bubbles: true })); }
          });
          await r.page.waitForTimeout(500);
          const afterScroll = await readDocumentCard(r.page);
          if (afterScroll.contentScrollTop > 20) {
            const topShift = beforeScroll.rect && afterScroll.rect ? Math.abs(afterScroll.rect.top - beforeScroll.rect.top) : 999;
            const nearContentTop = afterScroll.contentRect && afterScroll.rect ? afterScroll.rect.top <= afterScroll.contentRect.top + 80 : false;
            if (topShift > 12 || !nearContentTop) {
              fails.push(`滚动内容区后会议纪要卡片未吸顶（滚动前 top=${beforeScroll.rect?.top?.toFixed(0)}，滚动后 top=${afterScroll.rect?.top?.toFixed(0)}，content.top=${afterScroll.contentRect?.top?.toFixed(0)}，scrollTop=${afterScroll.contentScrollTop}）`);
            }
          } else {
            fails.push('强制内容区溢出后无法滚动（contentScrollTop 未增长），无法验证吸顶');
          }
          // 内容随会议持续更新
          const bodyBefore = afterScroll.bodyText || '';
          let updated = false;
          let bodyAfter = bodyBefore;
          const tUpd = Date.now();
          while (Date.now() - tUpd < 30000) {
            await r.page.waitForTimeout(2000);
            const d = await readDocumentCard(r.page);
            bodyAfter = d.bodyText || '';
            if (bodyAfter !== bodyBefore && bodyAfter.length >= bodyBefore.length && bodyAfter.length > bodyBefore.length) {
              updated = true;
              break;
            }
          }
          if (!updated) fails.push('会议纪要卡片内容未随会议继续更新（30s 内正文长度未增长）');
          // 折叠/展开
          const toggle = r.page.locator('[data-minutes-document-card] button[aria-expanded]').first();
          if (await toggle.count()) {
            await toggle.click().catch(() => {});
            await r.page.waitForTimeout(400);
            const collapsed = await readDocumentCard(r.page);
            if (collapsed.expanded !== 'false') fails.push(`点击会议纪要卡片标题后 aria-expanded=${collapsed.expanded}（应为 false）`);
            if (collapsed.bodyVisible && collapsed.rect && expandedDoc.rect && collapsed.rect.height >= expandedDoc.rect.height - 20) {
              fails.push('点击折叠后会议纪要卡片正文未收起');
            }
            await toggle.click().catch(() => {});
            await r.page.waitForTimeout(400);
            if ((await readDocumentCard(r.page)).expanded !== 'true') fails.push('再次点击后会议纪要卡片未恢复展开');
          }
          // 点击标题下载
          let downloadChars = 0;
          const dlBtn = r.page.locator('[data-minutes-document-download]').first();
          if (!(await dlBtn.count())) {
            fails.push('会议纪要卡片标题缺少可点击的下载按钮 [data-minutes-document-download]');
          } else {
            const dlPromise = r.page.waitForEvent('download', { timeout: 12000 }).catch(() => null);
            await dlBtn.click().catch(() => {});
            const dl = await dlPromise;
            if (!dl) fails.push('点击会议纪要卡片标题下载按钮未触发文件下载');
            else {
              const p = await dl.path();
              const content = p && fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
              downloadChars = content.length;
              const contentNorm = norm(content);
              if (!content.includes('会议纪要')) fails.push('下载的会议纪要文件缺少「会议纪要」标题');
              if (content.trim().length < 20) fails.push(`下载的会议纪要文件内容过短（${content.length} 字符）`);
              if (sampleBody && !contentNorm.includes(norm(sampleBody).slice(0, 6))) fails.push('下载的会议纪要文件未包含当前转写内容');
              if (sumHan && !contentNorm.includes(norm(sumHan).slice(0, 6))) fails.push('下载的会议纪要文件未包含当前小结内容');
            }
          }
          await r.page.screenshot({ path: path.join(outDir, 'TC-MI-016-document-card.png') }).catch(() => {});
          record(
            'TC-MI-016',
            fails.length === 0,
            fails.length
              ? fails.join('；')
              : `顶部吸顶可折叠「会议纪要」卡片符合要求：展开高度 ${expandedDoc.rect.height.toFixed(0)}px ≤200px 不遮转写、内容含转写与小结并随会议更新、滚动吸顶、点击标题下载完整纪要（${downloadChars} 字符）`,
            {
              expandedHeight: expandedDoc.rect?.height,
              stickyDelta: afterScroll.contentRect && afterScroll.rect ? afterScroll.rect.top - afterScroll.contentRect.top : null,
              downloadChars,
              summarySample: sumHan.slice(0, 12),
              bodySample: sampleBody.slice(0, 20),
            },
          );
        }
        if (fails.length && !results.some((x) => x.id === 'TC-MI-016')) {
          record('TC-MI-016', false, fails.join('；'), {});
        }
      } catch (e) {
        record('TC-MI-016', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-MI-015 多人会议主持人静音，其他参会者发言转写仍持续输出
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-015')) {
      try {
        const r = await createHostMeetingWithSpeech(browser, suffix, 'm15');
        const fails = [];
        const guestDisplay = `MI静音访客_${suffix}`;
        let gLaunch = null;
        try {
          await r.page.waitForTimeout(2500);
          // 先由主持人点击底部麦克风按钮静音，再开启会议纪要并让其他参会者加入发言
          const micBtn = r.page.locator('#main-footer button[aria-label="静音麦克风"]:visible').first();
          if (!(await micBtn.count())) {
            fails.push('未找到底部工具栏静音麦克风按钮（aria-label="静音麦克风"）');
          } else {
            await micBtn.click();
            const tMute = Date.now();
            let muted = false;
            while (Date.now() - tMute < 5000) {
              if (await r.page.locator('#main-footer button[aria-label="取消麦克风静音"]:visible').count()) {
                muted = true;
                break;
              }
              await r.page.waitForTimeout(150);
            }
            if (!muted) fails.push('点击静音麦克风后按钮未变为「取消麦克风静音」（主持人静音未生效）');
          }
          // 其他参会者在主持人静音状态下加入会议并发言
          const guestTkR = await postSigned('/auth/room/getJoinToken', {
            room_id: r.roomId,
            user_info: {
              name: guestDisplay,
              user_id: 'mig' + randomUUID().replace(/-/g, '').slice(0, 12),
              is_admin: false,
            },
          });
          if (!guestTkR.json?.token) throw new Error('guest token 获取失败');
          gLaunch = await launchRoomCtxWithSpeech(browser, r.roomId, guestTkR.json.token);
          await r.page.waitForTimeout(1500);
          const opened = await openPanelViaToolbar(r.page);
          if (!opened) fails.push('点击工具栏图标未打开会议纪要面板');
          const stOn = await waitForStatus(r.page, r.meetingToken, (j) => j.transcription_enabled === true, 45000);
          if (!stOn.ok) fails.push('开面板后 45s 内转写未开启');
          await r.page.waitForTimeout(1500);
          let segsBefore = [];
          segsBefore = await readTranscriptSegments(r.page);
          const isGuest = (s) => Boolean(s.speaker && s.speaker.includes('静音访客'));
          const guestBeforeText = segsBefore.filter(isGuest).reduce((n, s) => n + s.body.length, 0);
          const guestBeforeCjk = segsBefore.filter(isGuest).reduce((n, s) => n + (s.body.match(/[一-龥]/g) || []).length, 0);
          let guestAfter = [];
          const tAfter = Date.now();
          let snap = null;
          while (Date.now() - tAfter < 60000) {
            await r.page.waitForTimeout(1500);
            const segsNow = await readTranscriptSegments(r.page);
            const guestSegs = segsNow.filter(isGuest);
            const guestNowText = guestSegs.reduce((n, s) => n + s.body.length, 0);
            const guestNowCjk = guestSegs.reduce((n, s) => n + (s.body.match(/[一-龥]/g) || []).length, 0);
            snap = { segCount: segsNow.length, guestSegCount: guestSegs.length, guestNowText, guestNowCjk };
            if (guestNowCjk >= 4 && guestNowText > guestBeforeText + 2) {
              guestAfter = guestSegs;
              break;
            }
          }
          if (!guestAfter.length) {
            const segsEnd = await readTranscriptSegments(r.page);
            const sub = await readLiveSubtitleState(r.page);
            fails.push(
              `主持人静音后 60s 内其他参会者发言未产生新的转写文字（访客静音前文字=${guestBeforeText}/中文=${guestBeforeCjk}，结束后访客段落=${segsEnd.filter(isGuest).length}，全部段落=${JSON.stringify(segsEnd.map((s) => s.text.slice(0, 40)))}，实时字幕=${JSON.stringify((sub.subTitleText || '').slice(0, 60))}）`,
            );
          } else {
            const subNow = await readLiveSubtitleState(r.page);
            const subCjk = (subNow.subTitleText || '').match(/[一-龥]/g) || [];
            if (!subNow.subTitleVisible || subCjk.length < 2) {
              fails.push(`主持人静音后其他参会者发言时实时字幕 .sub-title 无可见中文文字（visible=${subNow.subTitleVisible}, text=${JSON.stringify((subNow.subTitleText || '').slice(0, 80))}）`);
            }
          }
          await r.page.screenshot({ path: path.join(outDir, 'TC-MI-015-host-muted-guest-speaks.png') }).catch(() => {});
          record(
            'TC-MI-015',
            fails.length === 0,
            fails.length
              ? fails.join('；')
              : `主持人静音后其他参会者继续发言，语音转写持续输出（访客段落 ${guestAfter.length} 段）`,
            {
              segsBeforeCount: segsBefore.length,
              guestBeforeText,
              guestBeforeCjk,
              snap,
              guestAfter: guestAfter.map((s) => s.text.slice(0, 60)),
            },
          );
        } finally {
          if (gLaunch && gLaunch.ctx) await gLaunch.ctx.close().catch(() => {});
        }
      } catch (e) {
        record('TC-MI-015', false, `执行异常：${redact(e.message)}`);
      }
    }

    // ------------------------------------------------------------------
    // TC-MI-017 选择「会管服务」方案后会议纪要功能可用（转写/会中总结）
    // ------------------------------------------------------------------
    if (shouldRun('TC-MI-017')) {
      try {
        const fails = [];
        const diag = {};
        let snapshotRaw = null;
        const escSql = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        try {
          snapshotRaw = dbQuery('SELECT meeting_notes_config FROM pnm_system_settings WHERE id=1;');
          const snapCfg = JSON.parse(snapshotRaw);
          const mgmt = snapCfg?.configs?.['management-platform'] || {};
          diag.configured = {
            platformUrl: Boolean(mgmt.platformUrl),
            summaryUrl: Boolean(mgmt.summaryUrl),
            minutesUrl: Boolean(mgmt.minutesUrl),
            apiKeyConfigured: Boolean(mgmt.apiKey),
          };
          if (!mgmt.platformUrl || !mgmt.summaryUrl) {
            fails.push('本地系统设置未配置会管服务 URL（platformUrl/summaryUrl），无法验收选择会管服务后的会议纪要功能');
          }
          dbQuery("UPDATE pnm_system_settings SET meeting_notes_config = JSON_SET(meeting_notes_config, '$.enabled', true, '$.provider', 'management-platform') WHERE id=1;");
          await sleep(500);
          const r = await createHostMeetingWithSpeech(browser, suffix, 'm17');
          const opened = await openPanelViaToolbar(r.page);
          if (!opened) fails.push('点击工具栏会议纪要图标未打开会议纪要面板');
          const st = await waitForStatus(
            r.page,
            r.meetingToken,
            (j) => j.transcription_enabled === true && j.summarization_enabled === true && j.running === true,
            45000,
          );
          diag.status = st.last?.json || st.last || null;
          if (!st.ok) {
            fails.push(`选择会管服务后打开会议纪要 45s 内转写/总结未就绪（last=${JSON.stringify(st.last?.json || st.last).slice(0, 200)}；期望 transcription_enabled=true, summarization_enabled=true, running=true，不得因会管 provider 未实现/凭据缺失/未传 enabled 被禁用而报错）`);
          }
          let segs = [];
          let cjk = 0;
          const tAudio = Date.now();
          const audioWait = st.ok ? 60000 : 15000;
          while (Date.now() - tAudio < audioWait) {
            segs = await readTranscriptSegments(r.page);
            cjk = segs.reduce((n, s) => n + (s.body.match(/[\u4e00-\u9fff]/g) || []).length, 0);
            if (cjk >= 8) break;
            await r.page.waitForTimeout(1500);
          }
          diag.transcript = { segments: segs.length, cjk, sample: segs.map((s) => s.body).join('').slice(0, 40) };
          if (cjk < 8) fails.push(`选择会管服务后 ${Math.round(audioWait / 1000)}s 内会议纪要未出现真实转写中文（中文 ${cjk} 字；应通过会管服务 ASR WebSocket URL 完成语音转写）`);
          let cardCount = 0;
          let cardText = '';
          if (cjk >= 8) {
            const startRes = await minutesApi(r.page, r.meetingToken, 'POST', '/minutes/session', { action: 'start_summary', interval_seconds: 15, seq: Date.now() });
            if (startRes.status !== 200 || !startRes.json?.status) {
              fails.push(`选择会管服务后 POST /minutes/session start_summary 失败（HTTP ${startRes.status} body=${JSON.stringify(startRes.json).slice(0, 160)}）`);
            } else {
              const tSum = Date.now();
              while (Date.now() - tSum < 120000) {
                cardCount = await r.page.locator('[data-minutes-summary-card]').count();
                if (cardCount >= 1) {
                  cardText = ((await r.page.locator('[data-minutes-summary-card]').first().innerText()) || '').replace(/\s+/g, ' ').trim();
                  if ((cardText.match(/[\u4e00-\u9fff]/g) || []).length >= 4) break;
                }
                await r.page.waitForTimeout(2000);
              }
              const cardCjk = (cardText.match(/[\u4e00-\u9fff]/g) || []).length;
              diag.summary = { cardCount, hasCjk: cardCjk >= 4, sample: cardText.slice(0, 80) };
              if (cardCount < 1 || cardCjk < 4) {
                fails.push(`选择会管服务后 120s 内未生成包含中文的小结卡片（cardCount=${cardCount}, text=${JSON.stringify(cardText.slice(0, 80))}；应调用会管服务会议总结 URL 生成）`);
              }
            }
          }
          const bodyText = ((await r.page.locator('body').innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
          const badMarkers = ['management-platform provider not yet implemented', 'credentials unavailable', 'bailian provider requires api_key', '会议纪要请求失败'];
          const hitBad = badMarkers.filter((m) => bodyText.includes(m));
          if (hitBad.length) fails.push(`页面出现错误提示：${JSON.stringify(hitBad)}`);
          await r.page.screenshot({ path: path.join(outDir, 'TC-MI-017-management-platform-minutes.png') }).catch(() => {});
          diag.provider = 'management-platform';
        } finally {
          try {
            if (snapshotRaw) dbQuery(`UPDATE pnm_system_settings SET meeting_notes_config='${escSql(snapshotRaw)}' WHERE id=1;`);
          } catch (e) {
            fails.push(`恢复会议纪要系统设置失败：${redact(e.message)}`);
          }
        }
        record(
          'TC-MI-017',
          fails.length === 0,
          fails.length
            ? fails.join('；')
            : `选择会管服务方案后会议纪要功能可用：转写/总结状态 running，真实转写中文 ${diag.transcript?.cjk || 0} 字，生成会管小结卡片 ${diag.summary?.cardCount || 0} 张`,
          diag,
        );
      } catch (e) {
        record('TC-MI-017', false, `执行异常：${redact(e.message)}`);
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
