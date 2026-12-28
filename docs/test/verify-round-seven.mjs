#!/usr/bin/env node
/**
 * 第七轮反馈本地浏览器回归验收（TC-R7-001 ~ TC-R7-004）。
 * 来源：2026-12-28 第七轮 Owner 反馈：
 *  1) 会议主题编辑应位于多人会议界面顶部标题栏（会议标题左侧 32×32 编辑图标），
 *     弹窗精简（仅标题、字段、输入框、取消/保存），取消/遮罩/Esc 不保存，保存后顶栏与会议历史标题更新并持久化；
 *     `#/home` 快速会议入口左侧编辑图标移除，快速会议恢复为直接按默认标题创建房间；
 *  2) 下载会议纪要文档一级标题应为 `# 会议纪要`，且长会议多段多话题（含时间间隔）下载快照应覆盖截至点击时的全部 final。
 *
 * 用法（仓库根目录执行）：
 *   node docs/test/verify-round-seven.mjs                      # 全量 TC-R7-001~004
 *   node docs/test/verify-round-seven.mjs --case TC-R7-001      # 单跑指定用例
 *   node docs/test/verify-round-seven.mjs --out-dir <目录>      # 证据目录（默认 artifacts/test-reports/round7-latest）
 *
 * 安全与边界：
 *  - 仅访问本地 deploy/dev（默认 https://lan-meet.whclaw.top 与 http://127.0.0.1:18080，拒绝非本地）；
 *  - 只改动自建临时账号/房间/预定行，绝不结束或修改真实房间 077688461 / 014254317；
 *  - 不打印、不写入 token/JWT/密码/密钥；真实案例诊断只写统计与脱敏日志摘要，不保存他人转写或完整模型输出；
 *  - 截图遮蔽会议标题、会议号及密码/验证码输入。
 */
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const cases = new Map([
  ['TC-R7-001', ['会中顶栏标题编辑与权限', inMeetingTitleEdit]],
  ['TC-R7-002', ['#/home 快速会议恢复默认直接建房', homeQuickRestore]],
  ['TC-R7-003', ['下载会议纪要一级标题为会议纪要', downloadTitle]],
  ['TC-R7-004', ['下载整场总结覆盖多段多话题及真实案例诊断', downloadCompleteness]],
]);

const args = process.argv.slice(2);
const options = new Map();
for (let i = 0; i < args.length; i += 2) options.set(args[i], args[i + 1]);
const selected = options.get('--case');
if (
  [...options].some(([key, value]) => !['--case', '--out-dir'].includes(key) || !value || value.startsWith('--')) ||
  (selected && !cases.has(selected))
) {
  console.error(`用法：node docs/test/verify-round-seven.mjs [--case ${[...cases.keys()].join('|')}] [--out-dir 目录]`);
  process.exit(2);
}
const outDir = path.resolve(options.get('--out-dir') || 'artifacts/test-reports/round7-latest');
await mkdir(outDir, { recursive: true });
const fixture = await import('./verify-meeting-minutes-panel.mjs').catch(() => null);
const seededRoomSids = new Set();
const testRoomSids = new Set();

const panel = (page) => page.locator('[data-minutes-panel="true"], .minutes-panel').first();
const tool = (page, key) => page.locator(`#main-footer [data-toolbar-key="${key}"]:visible`).first();
const toolButton = async (page, key) => {
  const inner = tool(page, key).locator('button').first();
  return (await inner.count()) ? inner : tool(page, key);
};
const roomNumber = (page, id) => page.locator('#main-header')
  .getByText(id.replace(/(\d{3})(?=\d)/g, '$1 '), { exact: true }).first();
const compact = (text) => String(text || '').normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '');
const visible = (loc) => loc.isVisible().catch(() => false);
const waitFor = (loc, state = 'visible', timeout = 5500) => loc.waitFor({ state, timeout }).then(() => true, () => false);
const safeError = (error) => String(error?.message || error || '')
  .replace(/access_token=[^\s&"']+/gi, 'access_token=<redacted>')
  .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>')
  .replace(/Bearer\s+\S+/gi, 'Bearer <redacted>')
  .replace(/R7![A-Za-z0-9]+/g, '<redacted-pwd>')
  .replace(/MiTest![A-Za-z0-9]+/g, '<redacted-pwd>')
  .slice(0, 300);

const redact = (text) => String(text ?? '')
  .replace(/\x1b\[[0-9;]*m/g, '')
  .replace(/access_token=[^\s&"']+/gi, 'access_token=<redacted>')
  .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>')
  .replace(/Bearer\s+\S+/gi, 'Bearer <redacted>')
  .replace(/R7![A-Za-z0-9]+/g, '<redacted-pwd>')
  .replace(/MiTest![A-Za-z0-9]+/g, '<redacted-pwd>');

function sanitize(value, depth = 0) {
  if (depth > 8) return '<depth-limit>';
  if (typeof value === 'string') return redact(value).slice(0, 4000);
  if (Array.isArray(value)) return value.slice(0, 200).map((item) => sanitize(item, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (/^(token|password|authorization|secret|apiKey|api_key|access_token)$/i.test(key)) {
        out[key] = item ? '<redacted>' : item;
      } else {
        out[key] = sanitize(item, depth + 1);
      }
    }
    return out;
  }
  return value;
}

async function poll(fn, timeout = 5000, interval = 125) {
  const until = Date.now() + timeout;
  do {
    const value = await fn();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, interval));
  } while (Date.now() < until);
  return null;
}

async function clickTool(page, key) {
  const item = await toolButton(page, key);
  await item.click();
}

async function joinGuestRoom(browser, webBaseUrl, token) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 }, locale: 'zh-CN', permissions: ['microphone', 'camera'],
  });
  const page = await ctx.newPage();
  try {
    page.setDefaultTimeout(12000);
    await page.goto(`${webBaseUrl}/?access_token=${encodeURIComponent(token)}`, { waitUntil: 'domcontentloaded' });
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
    await page.waitForTimeout(1200);
    return { ctx, page };
  } catch (error) {
    await ctx.close().catch(() => {});
    throw error;
  }
}

const readFinals = (page) => page.evaluate(() => (window.__transcriptionWsEvents || [])
  .filter((event) => !event.isPartial && /[\u4e00-\u9fff]/.test(event.text)).map((event) => event.text));

function parseOwnerStatsRow(row) {
  const cols = String(row || '').split('\t');
  const num = (value) => (value === 'NULL' || value === undefined || value === '' ? null : Number(value));
  return {
    total: num(cols[0]),
    finalsWindowEndNull: num(cols[1]),
    summaryCardsWindowEndNotNull: num(cols[2]),
    acceptedSeqNull: num(cols[3]),
    acceptedSeqNegative: num(cols[4]),
    minEventAt: cols[5] === 'NULL' || cols[5] === undefined ? null : cols[5],
    maxEventAt: cols[6] === 'NULL' || cols[6] === undefined ? null : cols[6],
    bodyChars: num(cols[7]),
  };
}

async function collectOwnerCaseDiagnosis() {
  const { dbQuery } = fixture;
  const OWNER_ROOM = '077688461';
  const OWNER_SID = '85d01fd3-9426-4801-a651-aa799d3272f7';
  const URL_TOKEN_ROOM = '014254317';
  const safeSql = (value) => String(value).replace(/[^a-zA-Z0-9_-]/g, '');
  const q = (sql) => dbQuery(sql);

  const roomInfo = (roomId) => {
    const cols = q(`SELECT roomId, sid, is_running, created, ended FROM pnm_room_info WHERE roomId='${safeSql(roomId)}' LIMIT 1;`).split('\t');
    return cols.length >= 5 ? { roomId: cols[0], sid: cols[1], isRunning: cols[2] === '1', created: cols[3], ended: cols[4] } : null;
  };
  const scheduled = (roomId) => {
    const cols = q(`SELECT room_id, host_username, status, kind, created_at FROM pnm_scheduled_meetings WHERE room_id='${safeSql(roomId)}' LIMIT 1;`).split('\t');
    return cols.length >= 5 ? { roomId: cols[0], hostUsername: cols[1], status: cols[2], kind: cols[3], createdAt: cols[4] } : null;
  };
  const minutesRow = (roomId, sid) => {
    const cols = q(`SELECT room_table_id, finished, CHAR_LENGTH(content) FROM pnm_meeting_minutes WHERE room_id='${safeSql(roomId)}' AND room_sid='${safeSql(sid)}' LIMIT 1;`).split('\t');
    return cols.length >= 3 ? { roomTableId: Number(cols[0]), finished: cols[1] === '1', contentChars: Number(cols[2]) } : null;
  };
  const entriesStats = (sid) => parseOwnerStatsRow(q(
    `SELECT COUNT(*), SUM(window_end IS NULL), SUM(window_end IS NOT NULL), SUM(accepted_seq IS NULL), ` +
    `SUM(accepted_seq < 0), MIN(event_at), MAX(event_at), COALESCE(SUM(CHAR_LENGTH(body)), 0) ` +
    `FROM pnm_meeting_minutes_entries WHERE room_sid='${safeSql(sid)}';`,
  ));

  const ownerRoom = roomInfo(OWNER_ROOM);
  const urlTokenRoom = roomInfo(URL_TOKEN_ROOM);

  const topicPatterns = [
    ['thirtyYuanQuality', /30\s*块|三十块/],
    ['noiseCancellingHeadphones', /降噪/],
    ['chickenLegNoodles', /鸡腿|擀面/],
    ['xuGeFile', /徐哥|中版/],
    ['platformChange', /平台/],
    ['iso27001', /ISO\s*27001/i],
    ['serverRoomChecklist', /机房|设备清单/],
    ['votingAssistant', /投票/],
  ];
  const topicCounts = {};
  for (const [key, pattern] of topicPatterns) {
    const sqlPattern = key === 'thirtyYuanQuality' ? '30块|30 块|三十块'
      : key === 'noiseCancellingHeadphones' ? '降噪'
        : key === 'chickenLegNoodles' ? '鸡腿|擀面'
          : key === 'xuGeFile' ? '徐哥|中版'
            : key === 'platformChange' ? '平台'
              : key === 'iso27001' ? 'ISO27001|ISO 27001|iso27001'
                : key === 'serverRoomChecklist' ? '机房|设备清单'
                  : '投票';
    const likeClauses = sqlPattern.split('|').map((p) => `body LIKE '%${p.replace(/'/g, '')}%'`).join(' OR ');
    const value = q(`SELECT COUNT(*) FROM pnm_meeting_minutes_entries WHERE room_sid='${safeSql(OWNER_SID)}' AND window_end IS NULL AND (${likeClauses});`);
    topicCounts[key] = { pattern: String(pattern), rows: Number(value) };
  }

  // Log summary: only sanitized matched lines, no transcript/token.
  let logEvidence = { matchedLines: [], error: null };
  try {
    const grep = spawnSync('docker', [
      'exec', 'plugnmeet-dev-plugnmeet-api-1', 'sh', '-c',
      "grep -a -E 'management platform meeting summary generation failed|HTTP 500|meeting-summary|minutes request failed' /app/log/plugNmeet.log | grep -a '2026-12-28T05:5' | head -20",
    ], { encoding: 'utf8', timeout: 20000 });
    const lines = (grep.stdout || '').split(/\r?\n/).map((line) => redact(line).trim()).filter(Boolean).slice(0, 10);
    logEvidence = { matchedLines: lines, error: grep.status === 0 || lines.length ? null : safeError(grep.stderr || '无匹配日志') };
  } catch (error) {
    logEvidence = { matchedLines: [], error: safeError(error) };
  }

  let config = null;
  try {
    const raw = q('SELECT meeting_notes_config FROM pnm_system_settings WHERE id=1 LIMIT 1;').trim();
    const parsed = JSON.parse(raw);
    const mgmt = parsed?.configs?.['management-platform'] || {};
    config = {
      enabled: parsed?.enabled ?? null,
      provider: parsed?.provider ?? null,
      platformUrl: mgmt.platformUrl || null,
      summaryUrl: mgmt.summaryUrl || null,
      minutesUrl: mgmt.minutesUrl || null,
      apiKeyConfigured: Boolean(mgmt.apiKey),
      secretsOmitted: true,
    };
  } catch (error) {
    config = { error: safeError(error) };
  }

  // Optional read-only probe: POST the full owner transcript (kept only in memory)
  // to the configured minutesUrl with meetingId=637 to confirm the platform can
  // process the full text and mention the late topics. Raw text/response is never written.
  let fullTranscriptProbe = { attempted: false };
  if (config?.minutesUrl && ownerRoom?.sid === OWNER_SID) {
    try {
      const b64Rows = q(
        `SELECT TO_BASE64(body) FROM pnm_meeting_minutes_entries WHERE room_sid='${safeSql(OWNER_SID)}' AND window_end IS NULL ORDER BY event_at, id;`,
      ).split(/\r?\n/).filter(Boolean);
      const transcript = b64Rows.map((line) => Buffer.from(line, 'base64').toString('utf8').trim()).filter(Boolean).join('\n');
      const meetingId = 637;
      const started = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 70000);
      try {
        const res = await fetch(config.minutesUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ meetingId, text: transcript }),
          signal: controller.signal,
        });
        const rawBody = await res.text();
        let json = null;
        try { json = JSON.parse(rawBody); } catch { json = null; }
        const resultText = compact([
          json?.minutes?.title, json?.minutes?.summary, json?.minutes?.decisions, json?.minutes?.risks,
          JSON.stringify(json?.todos ?? ''),
        ].filter(Boolean).join(' ')).toLowerCase();
        fullTranscriptProbe = {
          attempted: true,
          meetingId,
          inputFinalCount: b64Rows.length,
          inputChars: transcript.length,
          httpStatus: res.status,
          latencyMs: Date.now() - started,
          code: json?.code ?? null,
          resultTitle: typeof json?.minutes?.title === 'string' ? json.minutes.title.slice(0, 80) : null,
          resultMentions: {
            fireDrill: /消防|防火/.test(resultText),
            headphones: /降噪|耳机/.test(resultText),
            chicken: /鸡腿|擀面/.test(resultText),
            xuGeFile: /徐哥|中版/.test(resultText),
            iso27001: /iso|27001|信息安全/.test(resultText),
            serverRoomChecklist: /机房|设备清单/.test(resultText),
            votingAssistant: /投票/.test(resultText),
          },
          rawTranscriptOrResponseSaved: false,
        };
      } finally {
        clearTimeout(timer);
      }
    } catch (error) {
      fullTranscriptProbe = { attempted: true, error: safeError(error), rawTranscriptOrResponseSaved: false };
    }
  }

  const diagnosis = {
    generatedAt: new Date().toISOString(),
    scope: 'read-only DB statistics + sanitized log summary + in-memory minutesUrl probe; no tokens/keys; no transcript text saved',
    ownerRoom: {
      roomId: OWNER_ROOM,
      ...ownerRoom,
      scheduled: scheduled(OWNER_ROOM),
      minutes: ownerRoom ? minutesRow(OWNER_ROOM, ownerRoom.sid) : null,
      entries: ownerRoom ? entriesStats(ownerRoom.sid) : null,
      topicRows: topicCounts,
    },
    urlTokenRoom: {
      roomId: URL_TOKEN_ROOM,
      ...urlTokenRoom,
      scheduled: scheduled(URL_TOKEN_ROOM),
      minutes: urlTokenRoom ? minutesRow(URL_TOKEN_ROOM, urlTokenRoom.sid) : null,
      entries: urlTokenRoom ? entriesStats(urlTokenRoom.sid) : null,
    },
    relationship: 'URL token 指向的 room_id=014254317 与 077688461 均为 admin 的快速会议且创建时间相近；014254317 已结束且转写 0 条，077688461 仍在会且包含全部转写，Owner 贴出的 URL token 对应另一空房间，内容来自 077688461。',
    logEvidence,
    meetingNotesConfig: config,
    fullTranscriptProbe,
    realRoomTouched: false,
  };
  const diagnosisPath = path.join(outDir, 'round7-owner-case-diagnosis.json');
  await writeFile(diagnosisPath, `${JSON.stringify(diagnosis, null, 2)}\n`, 'utf8');
  return {
    path: path.relative(process.cwd(), diagnosisPath).replace(/\\/g, '/'),
    summary: {
      ownerRoomFinals: diagnosis.ownerRoom.entries?.finalsWindowEndNull ?? null,
      ownerRoomRange: diagnosis.ownerRoom.entries
        ? [diagnosis.ownerRoom.entries.minEventAt, diagnosis.ownerRoom.entries.maxEventAt]
        : null,
      urlTokenRoomEntries: diagnosis.urlTokenRoom.entries?.finalsWindowEndNull ?? null,
      urlTokenRoomFinished: diagnosis.urlTokenRoom.minutes?.finished ?? null,
      logMatched: logEvidence.matchedLines.length,
      probe: fullTranscriptProbe.attempted
        ? { httpStatus: fullTranscriptProbe.httpStatus ?? null, mentions: fullTranscriptProbe.resultMentions ?? null }
        : fullTranscriptProbe,
    },
  };
}

async function inMeetingTitleEdit(run) {
  const { browser, suffix, check, note, screenshot } = run;
  const { postSigned, nodePortalApi, webBaseUrl } = fixture;
  let room;
  try {
    room = await run.room({ withSpeech: false });
  } catch (error) {
    return run.skip(`测试会议创建或入会超时，未验证会中标题编辑（${safeError(error)}）`);
  }
  const { page, roomId, portalUsername, portalPassword, meetingToken } = room;
  const header = page.locator('#main-header');
  const titleEl = header.locator('.header-title').first();
  if (!(await waitFor(header, 'visible', 8000))) return run.skip('会议顶栏未出现，未验证会中标题编辑');
  await waitFor(titleEl, 'visible', 4000);
  const currentTitle = (target = titleEl) => target.innerText().catch(() => '').then((text) => text.trim());
  const initialTitle = await currentTitle();
  note.initialTitle = initialTitle;
  check(initialTitle.length > 0, '入会后顶栏未显示当前会议主题');
  await screenshot(page, 'before-edit', roomId);

  let guest = null;
  let guestTk = null;
  const apiWrites = [];
  const apiResponses = [];
  const titleResponses = [];
  const onRequest = (request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith('/api/') || ['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return;
    const auth = String(request.headers()['authorization'] || '');
    const authHeaderName = Object.keys(request.headers()).find((name) => name.toLowerCase() === 'authorization') || 'authorization';
    const authScheme = /^Bearer\s+/i.test(auth) ? 'bearer' : auth ? 'raw' : 'none';
    let body = null;
    try { body = request.postData(); } catch { /* body unavailable */ }
    apiWrites.push({
      method: request.method(),
      pathname: url.pathname,
      body: body ? body.slice(0, 800) : null,
      authHeaderName,
      authScheme,
      at: Date.now(),
    });
  };
  const onResponse = (response) => {
    const request = response.request();
    const url = new URL(response.url());
    if (!url.pathname.startsWith('/api/') || ['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return;
    apiResponses.push({ method: request.method(), pathname: url.pathname, status: response.status(), at: Date.now() });
    if (url.pathname === '/api/room/updateTitle') {
      titleResponses.push(response.json()
        .then((json) => ({ status: response.status(), json }))
        .catch(() => ({ status: response.status(), json: null })));
    }
  };
  page.on('request', onRequest);
  page.on('response', onResponse);
  const roomApiFetch = (targetPage, token, method, pathname, body) => targetPage.evaluate(async ({ token, method, pathname, body }) => {
    const headers = { Authorization: token };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    try {
      const response = await fetch(pathname, {
        method, headers, body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const text = await response.text();
      let json = null;
      try { json = JSON.parse(text); } catch { json = null; }
      return { status: response.status, json };
    } catch (error) {
      return { status: -1, json: null, error: String(error && error.message ? error.message : error).slice(0, 120) };
    }
  }, { token, method, pathname, body });
  const findToastText = (text, timeout = 6000) => poll(async () => {
    const typed = page.locator('[role="status"], [role="alert"], .Toastify__toast, [data-sonner-toast]')
      .filter({ hasText: text }).filter({ visible: true });
    if (await typed.count()) {
      const value = (await typed.first().innerText().catch(() => '')).trim();
      if (value) return value.slice(0, 100);
    }
    const loose = page.getByText(text, { exact: false }).filter({ visible: true });
    if (await loose.count()) {
      const value = (await loose.first().innerText().catch(() => '')).trim();
      if (value) return value.slice(0, 100);
    }
    return null;
  }, timeout, 100);
  try {
    const edit = header.getByRole('button', { name: '编辑会议主题', exact: true }).filter({ visible: true }).first();
    const editCandidates = await header.getByRole('button', { name: /编辑会议主题|编辑主题|修改主题/ }).count();
    note.editButtonCandidates = editCandidates;
    const editVisible = await waitFor(edit, 'visible', 3500);
    note.editIconVisible = editVisible;
    check(editVisible, '多人会议顶栏标题左侧缺少「编辑会议主题」编辑图标');
    if (!editVisible) {
      run.skip('顶栏编辑图标缺失，弹窗校验、取消/遮罩/Esc、保存后顶栏与历史标题、普通参会者权限均未验证');
      return;
    }

    const editBox = await edit.boundingBox();
    const titleBox = await titleEl.boundingBox();
    const headerBox = await header.boundingBox();
    const editIconOnly = (await edit.innerText()).trim() === '' && (await edit.locator('svg').count()) > 0;
    const sizeOk = Boolean(editBox && Math.abs(editBox.width - 32) <= 1 && Math.abs(editBox.height - 32) <= 1);
    const sameRow = Boolean(editBox && titleBox && Math.abs((editBox.y + editBox.height / 2) - (titleBox.y + titleBox.height / 2)) <= 4);
    const gapPx = editBox && titleBox ? titleBox.x - (editBox.x + editBox.width) : null;
    const leftOfTitle = Boolean(editBox && titleBox && editBox.x + editBox.width <= titleBox.x + 12 && gapPx >= 0);
    const insideHeader = Boolean(editBox && headerBox &&
      editBox.x >= headerBox.x - 1 && editBox.y >= headerBox.y - 1 &&
      editBox.x + editBox.width <= headerBox.x + headerBox.width + 1 &&
      editBox.y + editBox.height <= headerBox.y + headerBox.height + 1);
    const ariaLabel = await edit.getAttribute('aria-label');
    const titleRowButtons = await titleEl.locator('xpath=..').locator('button').count();
    note.editGeometry = {
      editBox, titleBox, headerBox, gapPx,
      sizeOk, sameRow, leftOfTitle, insideHeader, iconOnly: editIconOnly, ariaLabel, titleRowButtons,
    };
    check(editIconOnly, '顶栏编辑入口不是带图标的纯图标按钮');
    check(sizeOk, '顶栏编辑图标命中区不是 32×32');
    check(sameRow && leftOfTitle && insideHeader, '顶栏编辑图标不在会议标题左侧同一行或超出顶栏');
    check(ariaLabel === '编辑会议主题', '顶栏编辑入口 aria-label 不是「编辑会议主题」');

    // Ordinary participant joins while the host still has the initial title.
    guestTk = await postSigned('/auth/room/getJoinToken', {
      room_id: roomId,
      user_info: {
        name: `R7普通参会者_${suffix}`,
        user_id: 'r7g' + randomUUID().replace(/-/g, '').slice(0, 12),
        is_admin: false,
      },
    });
    note.guestTokenHttp = guestTk.status;
    if (!guestTk.json?.token) {
      check(false, '普通参会者加入 token 获取失败');
    } else {
      try {
        guest = await joinGuestRoom(browser, webBaseUrl, guestTk.json.token);
        const guestHeader = guest.page.locator('#main-header');
        const guestTitleEl = guestHeader.locator('.header-title').first();
        await waitFor(guestHeader, 'visible', 8000);
        await waitFor(guestTitleEl, 'visible', 4000);
        await guest.page.waitForTimeout(500);
        const guestEditButtons = await guestHeader.getByRole('button', { name: /编辑会议主题|编辑主题|修改主题/ }).count();
        const guestEditLabels = await guestHeader.locator('[aria-label*="编辑"]').count();
        const guestEditText = await guestHeader.getByText('编辑会议主题', { exact: true }).count();
        const guestTitleRowButtons = await guestTitleEl.locator('xpath=..').locator('button').count();
        const guestTitleRowFocusables = await guestTitleEl.locator('xpath=..')
          .locator('button, a, input, [tabindex], [role="button"]').count();
        const guestHeaderButtons = await guestHeader.locator('button').evaluateAll((items) =>
          items.map((item) => (item.getAttribute('aria-label') || item.textContent || '').trim()).filter(Boolean).slice(0, 20));
        const guestBox = await guestTitleEl.boundingBox();
        await guest.page.mouse.move(6, 140);
        if (guestBox) await guest.page.mouse.move(guestBox.x - 40, guestBox.y + guestBox.height / 2);
        await guest.page.waitForTimeout(450);
        const guestEditTooltip = await guest.page.locator('[data-slot="tooltip-content"], [role="tooltip"], .tooltip')
          .filter({ visible: true }).filter({ hasText: /编辑会议主题/ }).count();
        note.guestInitial = {
          joined: true,
          headerTitle: await currentTitle(guestTitleEl),
          editButtons: guestEditButtons,
          editLabels: guestEditLabels,
          editTexts: guestEditText,
          titleRowButtons: guestTitleRowButtons,
          titleRowFocusables: guestTitleRowFocusables,
          hoverTooltipMatches: guestEditTooltip,
          headerButtons: guestHeaderButtons,
        };
        check(guestEditButtons === 0 && guestEditLabels === 0 && guestEditText === 0, '普通参会者顶栏仍渲染主题编辑入口');
        check(guestTitleRowButtons === 0 && guestTitleRowFocusables === 0, '普通参会者标题左侧仍存在占位/禁用态/可聚焦编辑控件');
        check(guestEditTooltip === 0, '普通参会者标题左侧仍出现「编辑会议主题」Tooltip 锚点');
        check(note.guestInitial.headerTitle === initialTitle, '普通参会者入会后顶栏标题与当前主题不一致');
        await run.screenshot(guest.page, 'guest-header-initial', roomId);
      } catch (error) {
        check(false, `普通参会者无法加入会议或核对编辑入口（${safeError(error)}）`);
      }
    }

    const dialog = page.getByRole('dialog').filter({ has: page.getByRole('textbox') }).first();
    const input = dialog.getByRole('textbox').first();
    const cancel = dialog.getByRole('button', { name: '取消', exact: true }).first();
    const save = dialog.locator('[data-meeting-title-save="true"], button[type="submit"]').first();
    const prompt = dialog.getByText('请输入会议主题', { exact: true }).first();
    const openDialog = async () => {
      await edit.click();
      const opened = await waitFor(dialog, 'visible', 3500);
      await waitFor(input, 'visible', 2000);
      await page.waitForTimeout(150);
      return opened;
    };
    const closed = () => waitFor(dialog, 'hidden', 3500);
    const titleUpdateWrites = (fromIndex = 0) => apiWrites.slice(fromIndex).filter((write) =>
      write.pathname === '/api/room/updateTitle' ||
      (write.body && /取消不应保存的主题|遮罩不应保存的主题|Esc不应保存的主题|第七轮会中改题|失败保留草稿改题/.test(write.body)));
    const noToastOrErrorAfterClose = async () => {
      await page.waitForTimeout(250);
      const successToast = await page.locator('[role="status"], .Toastify__toast')
        .filter({ visible: true }).filter({ hasText: /会议主题已更新/ }).count();
      const errorVisible = await dialog.isVisible().catch(() => false)
        ? await dialog.getByText(/请输入会议主题|会议主题更新失败，请重试/).filter({ visible: true }).count()
        : 0;
      return { successToast, errorVisible };
    };

    const opened = await openDialog();
    check(opened, '点击顶栏编辑图标未打开「编辑会议主题」弹窗');
    if (!opened) {
      run.skip('编辑会议主题弹窗未打开，弹窗与保存/权限断言未验证');
      return;
    }
    note.dialogTitleVisible = await waitFor(dialog.getByText('编辑会议主题', { exact: true }).first(), 'visible', 2000);
    check(note.dialogTitleVisible, '弹窗标题不是「编辑会议主题」');
    const fieldLabelVisible = await waitFor(dialog.getByText('会议主题', { exact: true }).first(), 'visible', 2000);
    note.fieldLabelVisible = fieldLabelVisible;
    check(fieldLabelVisible, '弹窗缺少「会议主题」字段标签');
    const prefilled = await input.inputValue();
    note.prefilledTitle = prefilled;
    check(prefilled === initialTitle, '编辑会议主题弹窗未预填当前会议主题');
    note.inputMaxLength = await input.getAttribute('maxlength');
    check(note.inputMaxLength === '200', '会议主题输入框 maxlength 不是 200');
    const placeholder = await input.getAttribute('placeholder');
    note.inputPlaceholder = placeholder;
    check(placeholder === null || placeholder === '', '会议主题输入框仍保留 placeholder（第七轮要求去除）');

    const closeVisible = await dialog.locator('button[aria-label="关闭"], button[aria-label="Close"]')
      .filter({ visible: true }).count();
    const closeAll = await dialog.locator('button[aria-label="关闭"], button[aria-label="Close"]').count();
    const closeNamed = await dialog.getByRole('button', { name: /^(关闭|Close)$/i }).filter({ visible: true }).count();
    const dialogButtons = await dialog.getByRole('button').filter({ visible: true }).evaluateAll((items) =>
      items.map((item) => (item.getAttribute('aria-label') || item.textContent || '').trim()).filter(Boolean));
    note.dialogCloseControl = { closeVisible, closeAll, closeNamed };
    note.dialogButtonsVisible = dialogButtons;
    check(closeVisible === 0 && closeNamed === 0, '编辑会议主题弹窗右上角仍渲染关闭 X 按钮');
    check(dialogButtons.length === 2 && dialogButtons.includes('取消') && dialogButtons.includes('保存'),
      '编辑会议主题弹窗可见按钮应仅保留「取消」「保存」');

    const dialogText = (await dialog.innerText()).replace(/\s+/g, ' ').trim();
    const redundant1 = '修改本次主题；取消或关闭保留原主题，确认后需点击「快速会议」才创建房间。';
    const redundant2 = '仅用于本次待创建会议，最多 200 个字符；留空时提示请输入会议主题。';
    note.redundantText = {
      hasLine1: dialogText.includes(redundant1),
      hasLine2: dialogText.includes(redundant2),
      hasCancelHint: dialogText.includes('取消或关闭保留原主题'),
      hasPendingHint: dialogText.includes('仅用于本次待创建会议'),
      dialogTextLength: dialogText.length,
    };
    check(!note.redundantText.hasLine1 && !note.redundantText.hasLine2 &&
      !note.redundantText.hasCancelHint && !note.redundantText.hasPendingHint,
    '编辑会议主题弹窗仍包含两行多余说明文字');

    const cancelVisible = await waitFor(cancel, 'visible', 1500);
    check(cancelVisible, '编辑会议主题弹窗缺少「取消」按钮');
    if (!cancelVisible) {
      run.skip('弹窗缺少取消按钮，校验与保存断言未完整验证');
      return;
    }

    // Unmodified direct close: cancel without edits must not request or prompt.
    const unchangedStart = apiWrites.length;
    await cancel.click();
    check(await closed(), '未修改点击取消后编辑会议主题弹窗未关闭');
    check((await currentTitle()) === initialTitle, '未修改取消改变了当前会议主题');
    let quiet = await noToastOrErrorAfterClose();
    note.unmodifiedCancel = {
      writeRequests: titleUpdateWrites(unchangedStart).length,
      successToast: quiet.successToast,
      errorVisible: quiet.errorVisible,
    };
    check(note.unmodifiedCancel.writeRequests === 0, '未修改点击取消仍发起了主题更新请求');
    check(quiet.successToast === 0 && quiet.errorVisible === 0, '未修改点击取消仍出现提示');

    // Unmodified save (same trimmed title) must close without request or toast.
    check(await openDialog(), '未修改取消后无法重新打开编辑会议主题弹窗');
    const unchangedSaveStart = apiWrites.length;
    await save.click();
    check(await closed(), '未修改点击保存后编辑会议主题弹窗未关闭');
    check((await currentTitle()) === initialTitle, '未修改保存改变了当前会议主题');
    quiet = await noToastOrErrorAfterClose();
    note.unmodifiedSave = {
      writeRequests: titleUpdateWrites(unchangedSaveStart).length,
      successToast: quiet.successToast,
      errorVisible: quiet.errorVisible,
    };
    check(note.unmodifiedSave.writeRequests === 0, '未修改点击保存仍发起了主题更新请求');
    check(quiet.successToast === 0 && quiet.errorVisible === 0, '未修改点击保存仍出现提示');

    // Empty / whitespace validation keeps dialog open and input focused.
    check(await openDialog(), '未修改保存后无法重新打开编辑会议主题弹窗');
    const writesStart = apiWrites.length;
    await input.fill('');
    await save.click();
    note.emptyPromptVisible = await waitFor(prompt, 'visible', 2000);
    check(note.emptyPromptVisible, '会议主题留空提交未提示「请输入会议主题」');
    check(await visible(dialog), '会议主题留空提交后弹窗被关闭');
    note.emptyFocusRetained = Boolean(await poll(async () => input.evaluate((el) => document.activeElement === el), 1500, 100));
    check(note.emptyFocusRetained, '会议主题留空提交后输入框未保留聚焦');
    await input.fill('   ');
    await save.click();
    note.whitespacePromptVisible = Boolean(await poll(async () => (await prompt.count()) && (await visible(prompt)), 1500, 100));
    check(note.whitespacePromptVisible, '会议主题仅输入空格提交未提示「请输入会议主题」');
    check(await visible(dialog), '会议主题仅输入空格提交后弹窗被关闭');
    note.whitespaceFocusRetained = Boolean(await poll(async () => input.evaluate((el) => document.activeElement === el), 1500, 100));
    check(note.whitespaceFocusRetained, '会议主题仅输入空格提交后输入框未保留聚焦');
    note.validationWriteRequests = titleUpdateWrites(writesStart).length;
    check(note.validationWriteRequests === 0, '空值校验期间触发了主题更新写请求');

    await input.fill('取消不应保存的主题');
    await cancel.click();
    check(await closed(), '点击取消后编辑会议主题弹窗未关闭');
    check((await currentTitle()) === initialTitle, '取消操作改变了当前会议主题');
    check(await openDialog(), '取消后无法重新打开编辑会议主题弹窗');
    check((await input.inputValue()) === initialTitle, '取消后重开弹窗未回显原会议主题');
    await screenshot(page, 'edit-dialog', roomId, dialog);

    await input.fill('遮罩不应保存的主题');
    const overlay = page.locator('[data-slot="dialog-overlay"]').first();
    if (await overlay.count()) await overlay.click({ position: { x: 10, y: 10 } });
    else await page.mouse.click(5, 5);
    const maskClosed = await closed();
    check(maskClosed, '点击遮罩后编辑会议主题弹窗未关闭');
    if (!maskClosed) {
      await page.keyboard.press('Escape');
      await closed();
    }
    check((await currentTitle()) === initialTitle, '遮罩关闭改变了当前会议主题');
    check(await openDialog(), '遮罩关闭后无法重新打开编辑会议主题弹窗');
    check((await input.inputValue()) === initialTitle, '遮罩关闭后重开弹窗未回显原会议主题');

    await input.fill('Esc不应保存的主题');
    await page.keyboard.press('Escape');
    check(await closed(), '按 Esc 后编辑会议主题弹窗未关闭');
    check((await currentTitle()) === initialTitle, 'Esc 关闭改变了当前会议主题');
    check(await openDialog(), 'Esc 关闭后无法重新打开编辑会议主题弹窗');
    check((await input.inputValue()) === initialTitle, 'Esc 关闭后重开弹窗未回显原会议主题');

    note.cancelOverlayEscWriteRequests = titleUpdateWrites(writesStart).length;
    check(note.cancelOverlayEscWriteRequests === 0, '取消/遮罩/Esc 流程触发了主题更新写请求');

    // Save with a delayed route to observe disabled/loading state; then verify success contract.
    const newTitle = `第七轮会中改题 ${suffix}`;
    let delayActive = true;
    await page.route('**/api/room/updateTitle', async (route) => {
      if (delayActive) await new Promise((resolve) => setTimeout(resolve, 700));
      await route.continue();
    });
    const saveWriteStart = apiWrites.length;
    const saveResponseStart = apiResponses.length;
    const titleResponseStart = titleResponses.length;
    await input.fill(newTitle);
    const successToastPromise = findToastText('会议主题已更新', 8000);
    await save.click();
    const pending = await poll(async () => {
      const info = await save.evaluate((el) => ({
        disabled: el.disabled || el.getAttribute('aria-disabled') === 'true',
        busy: el.getAttribute('aria-busy') === 'true',
        text: (el.textContent || '').trim(),
      })).catch(() => null);
      return info && (info.disabled || info.busy) ? info : null;
    }, 600, 40);
    note.savePending = pending;
    check(Boolean(pending), '保存中「保存」按钮未禁用/未显示进行中状态');
    if (pending) {
      const beforeDup = apiWrites.filter((write) => write.pathname === '/api/room/updateTitle').length;
      await save.evaluate((el) => el.click()).catch(() => {});
      await page.waitForTimeout(200);
      note.saveDuplicateRequestDelta = apiWrites.filter((write) => write.pathname === '/api/room/updateTitle').length - beforeDup;
      check(note.saveDuplicateRequestDelta === 0, '保存中重复点击触发了重复的主题更新请求');
    }
    note.dialogClosedAfterSave = await closed();
    check(note.dialogClosedAfterSave, '点击保存后编辑会议主题弹窗未关闭');
    const updated = await poll(async () => (await currentTitle()) === newTitle, 8000, 150);
    note.topBarTitleBefore = initialTitle;
    note.topBarTitleAfter = await currentTitle();
    note.topBarTitleUpdated = Boolean(updated);
    check(Boolean(updated), '保存后顶栏会议主题未更新为新主题');
    const successToast = await successToastPromise;
    note.successToast = successToast || '';
    check(Boolean(successToast), '保存成功未显示顶部 Message「会议主题已更新」');
    delayActive = false;
    await page.unroute('**/api/room/updateTitle').catch(() => {});
    await page.waitForTimeout(250);

    const writesDuringSave = apiWrites.slice(saveWriteStart);
    const updateWrite = writesDuringSave.find((write) => write.pathname === '/api/room/updateTitle') ||
      writesDuringSave.find((write) => write.body && write.body.includes(newTitle)) || null;
    note.saveWriteRequests = writesDuringSave.map((write) => ({
      method: write.method,
      pathname: write.pathname,
      authScheme: write.authScheme,
      bodyContainsNewTitle: Boolean(write.body && write.body.includes(newTitle)),
    }));
    note.titleUpdateRequestCaptured = Boolean(updateWrite);
    if (updateWrite) {
      let parsedBody = null;
      try { parsedBody = JSON.parse(updateWrite.body || '{}'); } catch { parsedBody = null; }
      note.titleUpdateRequest = {
        method: updateWrite.method,
        pathname: updateWrite.pathname,
        authHeaderName: updateWrite.authHeaderName,
        authScheme: updateWrite.authScheme,
        bodyTitle: parsedBody?.title ?? null,
      };
      check(updateWrite.method === 'POST' && updateWrite.pathname === '/api/room/updateTitle',
        '主题更新请求不是 POST /api/room/updateTitle');
      check(updateWrite.authScheme === 'raw' && updateWrite.authHeaderName.toLowerCase() === 'authorization',
        '主题更新请求未使用房间 raw token（Authorization 直传，不带 Bearer）');
      check(parsedBody && parsedBody.title === newTitle, '主题更新请求体不是 {"title":新主题}');
    } else {
      check(false, '未捕获 POST /api/room/updateTitle 请求');
    }
    const titleReply = titleResponses.length > titleResponseStart
      ? await titleResponses[titleResponses.length - 1]
      : null;
    note.titleApiResponse = titleReply ? {
      status: titleReply.status,
      statusField: titleReply.json?.status ?? null,
      roomId: titleReply.json?.room_id ?? null,
      title: titleReply.json?.title ?? null,
      code: titleReply.json?.code ?? null,
    } : null;
    check(titleReply?.status === 200 && titleReply.json?.status === true &&
      String(titleReply.json?.room_id) === roomId && titleReply.json?.title === newTitle,
    '主题更新接口响应不符合 200 {status:true, room_id, title} 契约');
    await screenshot(page, 'after-edit', roomId);

    // Persistence: history API, DB tables and portal history page.
    const login = await nodePortalApi(null, 'POST', '/api/v1/auth/login', { username: portalUsername, password: portalPassword });
    note.portalLoginHttp = login.status;
    const portalToken = login.json?.token || '';
    if (!portalToken) {
      check(false, '测试房主账号登录失败，无法核对会议历史标题');
    } else {
      note.historyTitleUpdated = Boolean(await poll(async () => {
        const history = await nodePortalApi(portalToken, 'GET', `/api/v1/meetings/history?keyword=${encodeURIComponent(newTitle)}`);
        return history.status === 200 && history.json?.meetings?.some((meeting) => String(meeting.room_id) === roomId && meeting.title === newTitle);
      }, 12000, 750));
      check(note.historyTitleUpdated, '保存后会议历史 API 标题未更新为新主题');
      try {
        note.scheduledTitleInDb = fixture.dbQuery(`SELECT title FROM pnm_scheduled_meetings WHERE room_id='${roomId}' LIMIT 1;`).trim();
        note.roomTitleInDb = fixture.dbQuery(`SELECT room_title FROM pnm_room_info WHERE roomId='${roomId}' ORDER BY id DESC LIMIT 1;`).trim();
      } catch (error) {
        note.dbReadError = safeError(error);
      }
      check(note.scheduledTitleInDb === newTitle, '保存后会议历史数据表标题未持久化为新主题');
      check(note.roomTitleInDb === newTitle, '保存后房间实例标题未持久化为新主题');
      const historyContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
      try {
        const historyPage = await historyContext.newPage();
        historyPage.setDefaultTimeout(12000);
        await historyPage.goto(`${webBaseUrl}/portal.html#/login`, { waitUntil: 'domcontentloaded' });
        await historyPage.locator('#login-username').fill(portalUsername);
        await historyPage.locator('#login-password').fill(portalPassword);
        await historyPage.getByRole('button', { name: '登录', exact: true }).first().click();
        await historyPage.getByRole('tablist', { name: '我的会议列表' }).waitFor({ state: 'visible', timeout: 15000 });
        await historyPage.getByRole('tab', { name: '会议历史', exact: true }).click();
        note.historyPageTitleVisible = await waitFor(historyPage.getByRole('heading', { name: newTitle, exact: true }).first(), 'visible', 10000);
        check(note.historyPageTitleVisible, '门户会议历史页面标题未显示新主题');
        await run.screenshot(historyPage, 'history-title', undefined);
      } finally {
        await historyContext.close().catch(() => {});
      }
    }

    // Online guest: top bar receives the broadcast new title; edit entry still absent; API replay 403.
    if (guest) {
      const guestTitleEl = guest.page.locator('#main-header .header-title').first();
      const guestBroadcast = await poll(async () => (await guestTitleEl.innerText().catch(() => '')).trim() === newTitle, 10000, 200);
      note.guestBroadcastTitle = Boolean(guestBroadcast);
      check(Boolean(guestBroadcast), '保存后在线普通参会者顶栏未同步更新为新主题');
      const guestEditStill = await guest.page.locator('#main-header').getByRole('button', { name: /编辑会议主题|编辑主题|修改主题/ }).count();
      note.guestEditAfterSave = guestEditStill;
      check(guestEditStill === 0, '保存后普通参会者顶栏出现主题编辑入口');
      await run.screenshot(guest.page, 'guest-header-updated', roomId);
      if (guestTk?.json?.token) {
        const deniedTitle = `越权改题 ${suffix}`;
        const replay = await roomApiFetch(guest.page, guestTk.json.token, 'POST', '/api/room/updateTitle', { title: deniedTitle });
        note.guestApiReplay = {
          method: 'POST', pathname: '/api/room/updateTitle',
          status: replay.status,
          code: replay.json?.code ?? null,
          msgPreview: redact(replay.json?.msg || replay.error || '').slice(0, 80),
        };
        check(replay.status === 403 && replay.json?.code === 'room_title_forbidden',
          `普通参会者调用主题更新接口未返回 403 room_title_forbidden（实际 ${replay.status}/${replay.json?.code || ''}）`);
        const guestTitleAfterDeny = (await guestTitleEl.innerText().catch(() => '')).trim();
        check(guestTitleAfterDeny === newTitle, '普通参会者越权请求后在线顶栏标题被修改');
      }
    } else {
      run.skip('普通参会者未加入，在线广播与接口 403 未验证');
    }

    // Host API validation contract (empty / >200) must not change the title.
    const emptyProbe = await roomApiFetch(page, meetingToken, 'POST', '/api/room/updateTitle', { title: '   ' });
    const longProbe = await roomApiFetch(page, meetingToken, 'POST', '/api/room/updateTitle', { title: '长'.repeat(201) });
    note.apiValidation = {
      empty: { status: emptyProbe.status, code: emptyProbe.json?.code ?? null, msg: emptyProbe.json?.msg ?? null },
      tooLong: { status: longProbe.status, code: longProbe.json?.code ?? null, msg: longProbe.json?.msg ?? null },
    };
    check(emptyProbe.status === 400 && emptyProbe.json?.code === 'room_title_empty',
      `空标题 API 未返回 400 room_title_empty（实际 ${emptyProbe.status}/${emptyProbe.json?.code || ''}）`);
    check(longProbe.status === 400 && longProbe.json?.code === 'room_title_too_long',
      `超 200 字符 API 未返回 400 room_title_too_long（实际 ${longProbe.status}/${longProbe.json?.code || ''}）`);
    check((await currentTitle()) === newTitle, '非法主题 API 请求改变了当前顶栏主题');
    try {
      note.afterValidationDbTitle = fixture.dbQuery(`SELECT title FROM pnm_scheduled_meetings WHERE room_id='${roomId}' LIMIT 1;`).trim();
    } catch { /* evidence only */ }
    check(note.afterValidationDbTitle === newTitle, '非法主题 API 请求改变了会议历史持久化标题');

    // Failure UI: 500 -> keep dialog/input, inline error, original title; then retry succeeds.
    const failDraft = `失败保留草稿改题 ${suffix}`;
    await page.route('**/api/room/updateTitle', async (route) => {
      await route.fulfill({
        status: 500, contentType: 'application/json',
        body: JSON.stringify({ status: false, code: 'room_title_update_failed', msg: '会议主题更新失败，请重试' }),
      });
    });
    check(await openDialog(), '保存成功后无法重新打开编辑会议主题弹窗');
    await input.fill(failDraft);
    await save.click();
    const errorLocator = dialog.locator('[data-meeting-title-error="true"]').filter({ visible: true }).first();
    let errorVisible = await waitFor(errorLocator, 'visible', 3000);
    if (!errorVisible) {
      errorVisible = await waitFor(dialog.getByText('会议主题更新失败，请重试', { exact: true }).first(), 'visible', 1000);
    }
    const errorText = errorVisible ? (await errorLocator.innerText().catch(() => '')).trim() : '';
    note.failureUi = {
      dialogStillOpen: await visible(dialog),
      errorVisible: Boolean(errorVisible),
      errorText: errorText || (errorVisible ? '会议主题更新失败，请重试' : ''),
      inputRetained: (await input.inputValue()) === failDraft,
      hostTitle: await currentTitle(),
      guestTitle: guest ? (await guest.page.locator('#main-header .header-title').first().innerText().catch(() => '')).trim() : null,
    };
    check(note.failureUi.dialogStillOpen, '保存失败后编辑会议主题弹窗被关闭');
    check(errorVisible && /会议主题更新失败，请重试/.test(note.failureUi.errorText || ''), '保存失败未在弹窗内提示「会议主题更新失败，请重试」');
    check(note.failureUi.inputRetained, '保存失败后未保留用户输入');
    check(note.failureUi.hostTitle === newTitle, '保存失败后顶栏会议主题被修改');
    check(!guest || note.failureUi.guestTitle === newTitle, '保存失败后在线参会者顶栏主题被修改');
    await screenshot(page, 'edit-failed', roomId, dialog);

    await page.unroute('**/api/room/updateTitle').catch(() => {});
    const retryToastPromise = findToastText('会议主题已更新', 8000);
    const retryWriteStart = apiWrites.length;
    await save.click();
    const retryClosed = await closed();
    const retryUpdated = await poll(async () => (await currentTitle()) === failDraft, 8000, 150);
    const retryToast = await retryToastPromise;
    note.retryAfterFailure = {
      dialogClosed: retryClosed,
      hostTitle: await currentTitle(),
      toast: retryToast || '',
      updateRequests: apiWrites.slice(retryWriteStart).filter((write) => write.pathname === '/api/room/updateTitle').length,
    };
    check(retryClosed && Boolean(retryUpdated), '失败后修改重试未成功更新会议主题');
    check(Boolean(retryToast), '失败后重试成功未显示「会议主题已更新」Message');
    check(note.retryAfterFailure.updateRequests === 1, '失败后重试未恰好发起一次主题更新请求');
    const retryHistory = Boolean(await poll(async () => {
      if (!portalToken) return false;
      const history = await nodePortalApi(portalToken, 'GET', `/api/v1/meetings/history?keyword=${encodeURIComponent(failDraft)}`);
      return history.status === 200 && history.json?.meetings?.some((meeting) => String(meeting.room_id) === roomId && meeting.title === failDraft);
    }, 10000, 700));
    note.retryHistoryUpdated = retryHistory;
    check(retryHistory, '失败后重试成功的标题未持久化到会议历史');
    try {
      note.finalScheduledTitleInDb = fixture.dbQuery(`SELECT title FROM pnm_scheduled_meetings WHERE room_id='${roomId}' LIMIT 1;`).trim();
    } catch { /* evidence only */ }
    check(note.finalScheduledTitleInDb === failDraft, '失败后重试成功的标题未持久化到会议历史数据表');
    if (guest) {
      const guestFinal = Boolean(await poll(async () =>
        (await guest.page.locator('#main-header .header-title').first().innerText().catch(() => '')).trim() === failDraft, 10000, 200));
      note.guestBroadcastRetry = guestFinal;
      check(guestFinal, '失败后重试成功未向在线普通参会者广播更新标题');
    }
    note.roleChangeRecheck = {
      verified: false,
      reason: '测试夹具仅通过 /auth/room/getJoinToken 的 is_admin 固定加入角色，当前没有可稳定触发的在线授予/取消房间管理员或移交主持人的黑盒入口；本轮仅验证主持人固定视角与普通参会者固定视角。',
    };
    note.unauthorizedBrowserClose = '弹窗右上角无关闭 X；关闭仅由取消/遮罩/Esc 提供（已断言）。';
  } finally {
    page.off('request', onRequest);
    page.off('response', onResponse);
    await page.unroute('**/api/room/updateTitle').catch(() => {});
    await guest?.ctx.close().catch(() => {});
  }
}

async function homeQuickRestore(run) {
  const { browser, suffix, check, note, screenshot } = run;
  const { webBaseUrl, dbQuery, postSigned, nodePortalApi } = fixture;
  const adminPassword = process.env.TEST_ADMIN_PASSWORD;
  const username = adminPassword ? 'admin' : `r7_admin_${suffix}`;
  const password = `R7!${suffix}aA1`;
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }, locale: 'zh-CN', permissions: ['microphone', 'camera'],
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  const loggedRoomIds = new Set();
  const recoverTempRooms = () => {
    if (adminPassword) return;
    try {
      const recorded = dbQuery(`SELECT room_id FROM pnm_scheduled_meetings WHERE host_username='${username}' AND kind='quick'`);
      for (const id of recorded.split(/\s+/).filter((id) => /^\d{6,12}$/.test(id))) loggedRoomIds.add(id);
    } catch { /* best-effort cleanup */ }
  };
  const quickRequests = [];
  const quickResponses = [];
  let quickHttp = null;
  const onRequest = (request) => {
    const url = new URL(request.url());
    if (url.pathname !== '/api/v1/meetings/quick' || request.method() !== 'POST') return;
    let body = null;
    try { body = request.postDataJSON(); } catch { body = null; }
    quickRequests.push({ title: body && Object.prototype.hasOwnProperty.call(body, 'title') ? body.title : null, keys: body && typeof body === 'object' ? Object.keys(body) : [] });
  };
  const onResponse = (response) => {
    const url = new URL(response.url());
    if (url.pathname !== '/api/v1/meetings/quick' || response.request().method() !== 'POST') return;
    quickHttp = response.status();
    quickResponses.push(response.json().then((data) => {
      if (/^\d{6,12}$/.test(String(data.room_id || ''))) loggedRoomIds.add(String(data.room_id));
      return { status: response.status(), roomId: String(data.room_id || ''), hasToken: Boolean(data.token) };
    }).catch(() => null));
  };
  context.on('request', onRequest);
  context.on('response', onResponse);
  let enteredPage = null;
  try {
    note.loginSource = adminPassword ? 'TEST_ADMIN_PASSWORD' : 'smoke-portal.registerViaUi + 本地临时角色';
    if (!adminPassword) {
      const { registerViaUi } = await import('../../scripts/smoke-portal.mjs');
      await registerViaUi(page, username, `${username}@example.com`, password);
      dbQuery(`UPDATE pnm_product_users SET role='admin' WHERE username='${username}'`);
      await page.reload();
    } else {
      await page.goto(`${webBaseUrl}/portal.html#/login`, { waitUntil: 'domcontentloaded' });
      await page.locator('#login-username').fill(username);
      await page.locator('#login-password').fill(password);
      await page.getByRole('button', { name: '登录', exact: true }).first().click();
    }
    const quick = page.getByRole('button', { name: '快速会议', exact: true }).filter({ visible: true }).first();
    await quick.waitFor({ state: 'visible', timeout: 15000 });
    const token = await page.evaluate(() => localStorage.getItem('pnm_session') || sessionStorage.getItem('pnm_session'));
    const probe = await nodePortalApi(token, 'GET', '/api/v1/admin/users?page=1&page_size=1');
    note.probeHttp = probe.status;
    if (probe.status !== 200) return run.skip(`管理员登录未得到有效权限（HTTP ${probe.status}）`);

    const homeEdit = page.getByRole('button', { name: '编辑会议主题', exact: true });
    const homeEditCount = await homeEdit.count();
    const homeEditLabels = await page.locator('button[aria-label*="编辑会议主题"], button[aria-label*="编辑主题"]').count();
    const homeEditText = await page.getByText('编辑会议主题', { exact: true }).count();
    const quickCellButtons = await quick.locator('xpath=..').locator('button').count();
    const quickGridLabels = await quick.locator('xpath=..').locator('button').evaluateAll((items) =>
      items.map((item) => (item.getAttribute('aria-label') || item.textContent || '').trim()).filter(Boolean));
    note.homeQuick = {
      editButtons: homeEditCount,
      editLabels: homeEditLabels,
      editTexts: homeEditText,
      quickCellButtons,
      quickButtonLabels: quickGridLabels,
    };
    check(homeEditCount === 0 && homeEditLabels === 0 && homeEditText === 0, '#/home 快速会议入口左侧仍存在「编辑会议主题」图标或入口');
    check(quickCellButtons === 4 && ['加入会议', '预定会议', '快速会议', '会议号'].every((label) => quickGridLabels.includes(label)),
      '#/home 快捷入口按钮集合异常（应仅加入会议/预定会议/快速会议/会议号 4 项，无编辑图标）');
    await screenshot(page, 'portal-home', undefined);

    const defaultTitle = `${username} 的快速会议`;
    note.defaultTitle = defaultTitle;
    const dialog = page.getByRole('dialog').filter({ has: page.getByRole('textbox') }).first();
    let dialogSeen = false;
    const dialogWatch = (async () => {
      for (let i = 0; i < 8; i += 1) {
        if (await dialog.isVisible().catch(() => false)) { dialogSeen = true; return; }
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
    })();
    const quickResponsePromise = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/api/v1/meetings/quick' && response.request().method() === 'POST', { timeout: 8000 }).catch(() => null);
    const clickedAt = Date.now();
    await quick.click();
    const quickResponse = await quickResponsePromise;
    note.quickResponseMs = quickResponse ? Date.now() - clickedAt : null;
    await dialogWatch;
    note.preCreateDialogSeen = dialogSeen;
    await Promise.allSettled(quickResponses);
    recoverTempRooms();
    const createdId = loggedRoomIds.size === 1 ? [...loggedRoomIds][0] : null;
    note.quickHttp = quickHttp;
    note.quickRequestCount = quickRequests.length;
    note.quickRequest = quickRequests[0] || null;
    check(!dialogSeen, '点击快速会议时仍弹出建房前编辑会议主题对话框');
    check(note.quickRequestCount === 1 && quickHttp === 200, '点击快速会议后未成功发出一次创建请求');
    const requestTitle = quickRequests[0]?.title;
    note.requestTitleIsDefault = requestTitle === null || requestTitle === undefined || requestTitle === '' || requestTitle === defaultTitle;
    check(note.requestTitleIsDefault, '快速会议请求携带了非默认主题');

    let rtcBlocked = false;
    enteredPage = await poll(async () => {
      for (const tab of context.pages()) {
        if (!tab.url().startsWith(webBaseUrl)) continue;
        if (await tab.locator('#main-footer').isVisible().catch(() => false)) return tab;
        if (await tab.getByText('ConnectionError: could not establish pc connection', { exact: true }).isVisible().catch(() => false)) {
          rtcBlocked = true;
          return 'rtc-blocked';
        }
        const enter = tab.getByRole('button', { name: /^(进入会议|仅收听|加入)$|启用麦克风和摄像头/ }).filter({ visible: true }).first();
        if (new URL(tab.url()).hash.startsWith('#/home')) {
          const inDialog = tab.getByRole('dialog').getByRole('button', { name: '进入会议', exact: true }).first();
          if (await inDialog.isVisible().catch(() => false)) await inDialog.click();
        } else {
          const closePicker = tab.locator('div[role="dialog"]:not(#startupJoinModal) button[aria-label="Close"]:visible').first();
          if (await closePicker.isVisible().catch(() => false)) await closePicker.click();
          else if (await enter.isVisible().catch(() => false)) await enter.click();
        }
      }
      return null;
    }, 30000, 300);
    const entered = enteredPage && enteredPage !== 'rtc-blocked' ? enteredPage : null;
    note.rtcBlocked = rtcBlocked;
    note.entered = Boolean(entered);
    if (rtcBlocked) {
      run.skip('快速会议已发起；本地 WebRTC peer connection 建立失败，未核对入会标题与会议号');
    } else if (!entered) {
      check(false, '点击快速会议后未成功入会');
    } else {
      await entered.waitForTimeout(1200);
      const roomTitle = (await entered.locator('#main-header .header-title').first().innerText().catch(() => '')).trim();
      note.roomHeaderTitle = roomTitle;
      note.roomHeaderTitleIsDefault = roomTitle === defaultTitle;
      const roomNumberMatches = Boolean(createdId && await waitFor(roomNumber(entered, createdId), 'visible', 6000));
      note.createdRoomIdCaptured = Boolean(createdId);
      note.roomNumberMatches = roomNumberMatches;
      check(note.roomHeaderTitleIsDefault, '快速会议未以默认主题创建房间');
      if (createdId) check(roomNumberMatches, '快速会议入会后顶栏会议号与创建结果不符');
      else run.skip('未能回读快速会议创建响应会议号以核对顶栏会议号');
      const history = await poll(async () => {
        const reply = await nodePortalApi(token, 'GET', `/api/v1/meetings/history?keyword=${encodeURIComponent(defaultTitle)}`);
        return reply.status === 200 && reply.json?.meetings?.some((meeting) =>
          String(meeting.room_id) === createdId && meeting.title === defaultTitle);
      }, 10000, 700);
      note.historyDefaultTitle = Boolean(history);
      check(Boolean(history), '快速会议默认主题未出现在会议历史');
      await run.screenshot(entered, 'entered', createdId || undefined);
    }
  } finally {
    context.off('request', onRequest);
    context.off('response', onResponse);
    await Promise.allSettled(quickResponses);
    await context.close().catch(() => {});
    try { recoverTempRooms(); } catch { /* best-effort cleanup */ }
    for (const id of loggedRoomIds) {
      try {
        const sid = dbQuery(`SELECT sid FROM pnm_room_info WHERE roomId='${id}' ORDER BY id DESC LIMIT 1;`).trim();
        if (/^[a-f0-9-]{20,40}$/i.test(sid)) testRoomSids.add(sid);
      } catch { /* best-effort cleanup */ }
      await postSigned('/auth/room/endRoom', { room_id: id }, 8000).catch(() => null);
      try { dbQuery(`DELETE FROM pnm_scheduled_meetings WHERE room_id='${id}';`); } catch { /* best-effort cleanup */ }
    }
    if (!adminPassword) {
      try {
        dbQuery(`DELETE FROM pnm_scheduled_meetings WHERE host_username='${username}';`);
        dbQuery(`DELETE FROM pnm_product_users WHERE username='${username}';`);
      } catch { /* best-effort cleanup */ }
    }
  }
}

async function openMinutesAndWait(page, meetingToken, check, note) {
  await clickTool(page, 'minutes');
  const minutes = panel(page);
  if (!(await waitFor(minutes, 'visible', 6000))) {
    check(false, '底部纪要按钮未打开会议纪要面板');
    return null;
  }
  await page.waitForTimeout(500);
  let retriggered = false;
  const waitStartedAt = Date.now();
  const status = await poll(async () => {
    const reply = await fixture.minutesApi(page, meetingToken, 'GET', '/minutes/status');
    note.statusHttp = reply.status;
    if (reply.json && typeof reply.json === 'object') {
      note.lastMinutesStatus = {
        running: Boolean(reply.json.running),
        transcription_enabled: Boolean(reply.json.transcription_enabled),
        summarization_enabled: Boolean(reply.json.summarization_enabled),
      };
    }
    if (reply.status === 200 && reply.json?.transcription_enabled) return true;
    // Recover a transient local-agent signal-connection failure once by toggling
    // the minutes panel off/on (re-triggers the same start request).
    if (!retriggered && Date.now() - waitStartedAt >= 14000) {
      retriggered = true;
      note.minutesRetriggered = true;
      await clickTool(page, 'minutes').catch(() => {});
      await page.waitForTimeout(1200);
      await clickTool(page, 'minutes').catch(() => {});
      await page.waitForTimeout(800);
    }
    return false;
  }, 45000, 1000);
  if (!status) {
    check(false, '本地会议纪要服务未开启转写，真实下载未验证');
    return null;
  }
  return minutes;
}

async function downloadTitle(run) {
  const { check, note, screenshot } = run;
  const { page, roomId, meetingToken } = await run.room({
    withSpeech: true,
    speechSegments: [
      { name: 'round7-title-topic', sentence: '本次会议主要讨论会议纪要的标题规范和验收要求。' },
    ],
  });
  const canPlay = await page.evaluate(() => typeof window.__playSyntheticSpeechSegment === 'function');
  if (!canPlay) return run.skip('合成语音播放夹具未就绪，下载标题未验证');
  const minutes = await openMinutesAndWait(page, meetingToken, check, note);
  if (!minutes) return;
  await page.evaluate(() => window.__playSyntheticSpeechSegment(0));
  const spoken = await poll(async () => {
    const finals = await readFinals(page);
    const rows = await minutes.locator('[data-minutes-transcript]').allInnerTexts();
    return finals.length > 0 && /会议纪要|标题|规范|验收/.test(compact(finals.join('')).toLowerCase()) && rows.length > 0;
  }, 60000, 1000);
  if (!spoken) return run.skip('60s 内未取得真实 ASR final 与面板转写，下载标题未验证');
  await page.evaluate(() => window.__setSyntheticAudioPaused(true));
  await page.waitForTimeout(1000);
  note.finalCountAtClick = (await readFinals(page)).length;
  const header = minutes.locator('header').filter({ has: page.getByRole('heading', { name: '会议纪要', exact: true }) }).first();
  const download = minutes.locator('header [data-minutes-header-download], header button[aria-label="下载会议纪要"]').first();
  note.downloadButtonVisible = await waitFor(download, 'visible', 4000);
  check(note.downloadButtonVisible, '会议纪要标题栏缺少「下载会议纪要」按钮');
  if (!note.downloadButtonVisible) {
    run.skip('下载按钮缺失，下载标题未验证');
    return;
  }
  await screenshot(page, 'panel', roomId);
  const summaryPath = '/api/insights/minutes/meeting-summary';
  const filePromise = page.waitForEvent('download', { timeout: 90000 }).catch(() => null);
  const responsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname === summaryPath && response.request().method() === 'POST', { timeout: 90000 }).catch(() => null);
  await download.click();
  const [file, reply] = await Promise.all([filePromise, responsePromise]);
  note.downloadHttp = reply?.status() ?? null;
  note.downloadEvent = Boolean(file);
  check(reply?.status() === 200 && Boolean(file), '点击下载未成功生成会议纪要并触发浏览器下载');
  if (file) {
    try {
      const payload = await readFile(await file.path(), 'utf8');
      const clean = payload.replace(/^\uFEFF/, '');
      const lines = clean.split(/\r?\n/);
      const firstNonEmpty = lines.find((line) => line.trim()) || '';
      const firstH1 = (clean.match(/^#\s+(.+?)\s*#*\s*$/m) || [])[1]?.trim() || '';
      note.downloadFilename = file.suggestedFilename();
      note.downloadBytes = Buffer.byteLength(payload);
      note.firstNonEmptyLine = firstNonEmpty.slice(0, 80);
      note.firstH1 = firstH1;
      note.headings = lines.filter((line) => /^#{1,3}\s+/.test(line)).map((line) => line.trim()).slice(0, 12);
      check(/\.md$/i.test(note.downloadFilename), '下载文件不是 .md');
      check(firstH1 === '会议纪要', `下载会议纪要一级标题不是「# 会议纪要」（实际：${firstH1 || '无'}）`);
      check(!/会议转写内容整理|会议总结/.test(firstH1), '下载会议纪要一级标题仍为旧口径（会议转写内容整理/会议总结）');
      check(/^#\s+会议纪要\s*$/.test(firstNonEmpty), '下载文件首行不是「# 会议纪要」');
    } finally {
      await file.delete().catch(() => {});
    }
  }
}

const earlyTopic = (text) => {
  const x = compact(text).toLowerCase();
  return /消防|防火/.test(x) && /演练/.test(x) && /周五|星期五|礼拜五/.test(x);
};
const lateTopic = (text) => {
  const x = compact(text).toLowerCase();
  return /机房|设备清单/.test(x) && /投票/.test(x);
};
const isoTopic = (text) => /iso|27001|信息安全/.test(compact(text).toLowerCase());
const midTopics = (text) => {
  const x = compact(text).toLowerCase();
  return {
    headphones: /降噪|耳机/.test(x),
    noodles: /鸡腿|擀面/.test(x),
    xuGe: /徐哥|中版/.test(x),
    platform: /平台修改|回归测试/.test(x),
  };
};
const longMeetingSegments = [
  {
    name: 'round7-t1-fire-drill',
    sentence: '本次会议先决定，消防演练安排在星期五下午，所有部门都必须参加。',
    detect: (text) => earlyTopic(text),
  },
  {
    name: 'round7-t2-headphones',
    sentence: '接下来讨论采购降噪耳机和鸡腿擀面的团购预算。',
    detect: (text) => /降噪|耳机|鸡腿|擀面/.test(compact(text).toLowerCase()),
  },
  {
    name: 'round7-t3-xuge-file',
    sentence: '然后确认徐哥中版文件和平台修改的验收安排。',
    detect: (text) => /徐哥|中版/.test(compact(text).toLowerCase()),
  },
  {
    name: 'round7-t4-regression-doc',
    sentence: '同时安排平台修改上线前的回归测试和文档更新。',
    detect: (text) => /回归测试|文档更新|责任人/.test(compact(text).toLowerCase()),
  },
  {
    name: 'round7-t5-iso-room-vote',
    sentence: '最后重点核对ISO27001审核、机房设备清单和投票助手。',
    detect: (text) => lateTopic(text),
  },
];

// Long-meeting fixture: seed archived finals for our own temporary test room only.
// Owner's real case had 339+ finals / ~3k chars over ~24 minutes; live TTS cannot
// produce that span in a reasonable test window, so we keep the real staged speech
// above and additionally seed archived final rows (window_end IS NULL) with
// timestamps spanning 24 minutes and distinct early/middle/late topics. Cleanup
// deletes only rows matching our temporary room SID.
const seedFillerBodies = [
  '我们继续看一下下一条安排', '这里需要再确认一下细节', '这个部分先记录下来',
  '时间上要留出一些余量', '请大家补充一下意见', '这个问题会后单独沟通',
  '流程还需要再走一遍', '数据口径要统一整理', '相关人员都要知会一下',
  '我们按顺序继续往下讨论', '这一项由负责人跟进落地', '需要把材料提前准备好',
  '目前没有其他补充内容', '我们加快一点进度', '这个结论先记在纪要里',
  '现场确认后再同步结果', '相关文档需要及时更新', '我们回到刚才的话题',
];
const seedTopicBodies = [
  '先讨论三十块钱质量的问题', '采购降噪耳机需要对比价格', '鸡腿擀面团购预算要确认',
  '徐哥中版文件需要尽快定稿', '平台修改的验收范围要明确', '最后核对ISO27001审核资料',
  '机房设备清单要逐项核对', '投票助手的使用流程要确认', '大家确认一下责任人分工',
];

async function seedLongMeetingFinals(sid, rowCount = 320) {
  const now = Date.now();
  const totalSpanMs = 24 * 60 * 1000;
  const stepMs = Math.floor(totalSpanMs / rowCount);
  const rows = [];
  for (let i = 0; i < rowCount; i += 1) {
    const at = new Date(now - totalSpanMs + i * stepMs);
    const pad = (n, w = 2) => String(n).padStart(w, '0');
    const ts = `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())} ` +
      `${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}:${pad(at.getUTCSeconds())}.${pad(at.getUTCMilliseconds(), 3)}000`;
    let body;
    if (i === 0) body = '会议开始先决定消防演练安排在星期五下午';
    else if (i < 40) body = seedTopicBodies[i % 4];
    else if (i > rowCount - 30) body = seedTopicBodies[5 + (i % 4)];
    else if (i % 17 === 0) body = seedTopicBodies[(i / 17) % seedTopicBodies.length];
    else body = seedFillerBodies[i % seedFillerBodies.length];
    const safeBody = String(body).replace(/['\\]/g, '');
    rows.push({ at, body: safeBody, key: randomUUID(), ts });
  }
  // Ensure the latest seeded final is a late-topic marker.
  rows[rows.length - 1].body = '最后核对ISO27001审核和机房设备清单以及投票助手';
  const chunkSize = 40;
  for (let start = 0; start < rows.length; start += chunkSize) {
    const chunk = rows.slice(start, start + chunkSize);
    const values = chunk.map((row) =>
      `('${sid}','${row.key}','${row.ts}',NULL,'u-r7seed','R7测试说话人','${row.body}',NULL)`).join(',');
    fixture.dbQuery(
      `INSERT INTO pnm_meeting_minutes_entries ` +
      `(room_sid, entry_key, event_at, window_end, speaker_id, speaker_name, body, accepted_seq) VALUES ${values};`,
    );
  }
  const totalChars = rows.reduce((sum, row) => sum + row.body.length, 0);
  return {
    seededRows: rows.length,
    seededChars: totalChars,
    spanMinutes: totalSpanMs / 60000,
    avgGapMs: stepMs,
    firstBodyPreview: rows[0].body,
    lastBodyPreview: rows[rows.length - 1].body,
  };
}

async function downloadCompleteness(run) {
  const { check, note, screenshot } = run;
  const { page, roomId, meetingToken } = await run.room({
    withSpeech: true,
    speechSegments: longMeetingSegments.map(({ name, sentence }) => ({ name, sentence })),
  });
  const canPlay = await page.evaluate(() => typeof window.__playSyntheticSpeechSegment === 'function');
  if (!canPlay) return run.skip('合成语音播放夹具未就绪，整场总结完整性未验证');
  const minutes = await openMinutesAndWait(page, meetingToken, check, note);
  if (!minutes) return;
  const api = (method, endpoint, body) => fixture.minutesApi(page, meetingToken, method, endpoint, body);

  const startSummary = await api('POST', '/minutes/session', { action: 'start_summary', interval_seconds: 15, seq: Date.now() });
  note.summaryStartHttp = startSummary.status;

  const segmentLog = [];
  const playSegment = async (index) => {
    const segment = longMeetingSegments[index];
    const startedAt = new Date().toISOString();
    await page.evaluate(() => window.__setSyntheticAudioPaused(false));
    await page.waitForTimeout(120);
    await page.evaluate((i) => window.__playSyntheticSpeechSegment(i), index);
    const detected = await poll(async () => {
      const finals = await readFinals(page);
      const joined = compact(finals.join('')).toLowerCase();
      return joined.length > 0 && segment.detect(joined);
    }, 50000, 1000);
    const detectedAt = new Date().toISOString();
    const finalsNow = await readFinals(page);
    await page.waitForTimeout(800);
    await page.evaluate(() => window.__setSyntheticAudioPaused(true));
    const entry = {
      index, name: segment.name, startedAt, detectedAt, detected: Boolean(detected), finalsSeen: finalsNow.length,
    };
    segmentLog.push(entry);
    note.segmentLog = segmentLog;
    return entry;
  };

  let stageEarlyCard = null;
  let stageCardTexts = [];
  try {
    const first = await playSegment(0);
    check(first.detected, '第一段（早期话题）未取得 ASR 定稿');
    const cardsReplyPromise = poll(async () => {
      const reply = await api('GET', '/minutes/summary-cards');
      const cards = Array.isArray(reply.json?.cards) ? reply.json.cards.map((card) => String(card.text || '')) : [];
      return cards.some((text) => earlyTopic(text)) ? { reply, cards } : null;
    }, 80000, 2000);
    const cardsReply = await cardsReplyPromise;
    if (cardsReply) {
      stageEarlyCard = cardsReply.cards.find((text) => earlyTopic(text)) || null;
      stageCardTexts = cardsReply.cards;
      note.stageSummary = {
        generated: true,
        cardCount: cardsReply.cards.length,
        coversEarly: cardsReply.cards.some((text) => earlyTopic(text)),
        coversLate: cardsReply.cards.some((text) => lateTopic(text)),
      };
    } else {
      note.stageSummary = { generated: false };
      run.skip('阶段小结未在 80s 窗口内生成，未验证下载内容非阶段小结合集');
    }
    const stop = await api('POST', '/minutes/session', { action: 'stop_summary', seq: Date.now() });
    note.summaryStopHttp = stop.status;
    const summaryStopped = await poll(async () => {
      const reply = await api('GET', '/minutes/status');
      return reply.status === 200 && reply.json?.summarization_enabled === false && reply.json?.transcription_enabled === true;
    }, 15000, 750);
    if (!summaryStopped) run.skip('未能暂停阶段小结并保持转写，下载与阶段小结区分未完全验证');

    for (let i = 1; i < longMeetingSegments.length; i += 1) {
      if (i > 0) {
        const gapMs = i === longMeetingSegments.length - 1 ? 4000 : 5000;
        await page.waitForTimeout(gapMs);
        if (segmentLog[i - 1]) segmentLog[i - 1].gapAfterMs = gapMs;
      }
      const entry = await playSegment(i);
      check(entry.detected, `第 ${i + 1} 段（${longMeetingSegments[i].name}）未取得 ASR 定稿`);
      if (!entry.detected) break;
    }
    await page.waitForTimeout(1200);
    const finalsAtClick = await readFinals(page);
    const finalsJoined = compact(finalsAtClick.join('')).toLowerCase();
    note.finalsAtClick = finalsAtClick.length;
    note.finalsAtClickEarly = earlyTopic(finalsJoined);
    note.finalsAtClickLate = lateTopic(finalsJoined);
    check(note.finalsAtClickEarly && note.finalsAtClickLate, '点击下载前浏览器侧未同时收到最早与最晚话题的定稿转写');
  } finally {
    await page.evaluate(() => window.__setSyntheticAudioPaused(true)).catch(() => {});
  }

  // Seed an Owner-scale archived transcript for our own temporary test room
  // (339+ finals / ~3k chars / ~24 min span) with early/middle/late topics and time gaps.
  let testSid = '';
  try {
    testSid = fixture.dbQuery(`SELECT sid FROM pnm_room_info WHERE roomId='${roomId}' ORDER BY id DESC LIMIT 1;`).trim();
    if (/^[a-zA-Z0-9-]+$/.test(testSid)) {
      seededRoomSids.add(testSid);
      const seeded = await seedLongMeetingFinals(testSid, 320);
      note.seededTranscript = seeded;
      check(seeded.seededRows >= 300 && seeded.seededChars >= 2500, '长会议转写夹具规模不足（应 ≥300 条 ≥2500 字）');
    } else {
      check(false, '未能读取测试房 SID，长会议历史转写夹具未写入');
    }
  } catch (error) {
    run.skip(`长会议历史转写夹具写入失败，服务端长快照完整性未完整验证（${safeError(error)}）`);
  }

  // Server-side snapshot evidence for our test room at click time (DB read-only).
  try {
    const sid = testSid || fixture.dbQuery(`SELECT sid FROM pnm_room_info WHERE roomId='${roomId}' ORDER BY id DESC LIMIT 1;`).trim();
    if (/^[a-zA-Z0-9-]+$/.test(sid)) {
      const stats = parseOwnerStatsRow(fixture.dbQuery(
        `SELECT COUNT(*), SUM(window_end IS NULL), SUM(window_end IS NOT NULL), SUM(accepted_seq IS NULL), ` +
        `SUM(accepted_seq < 0), MIN(event_at), MAX(event_at), COALESCE(SUM(CHAR_LENGTH(body)), 0) ` +
        `FROM pnm_meeting_minutes_entries WHERE room_sid='${sid}';`,
      ));
      const latestRows = Number(fixture.dbQuery(
        `SELECT COUNT(*) FROM pnm_meeting_minutes_entries WHERE room_sid='${sid}' AND window_end IS NULL ` +
        `AND (body LIKE '%投票%' OR body LIKE '%机房%' OR body LIKE '%设备清单%' OR body LIKE '%27001%' OR body LIKE '%ISO%');`,
      ));
      const earlyRows = Number(fixture.dbQuery(
        `SELECT COUNT(*) FROM pnm_meeting_minutes_entries WHERE room_sid='${sid}' AND window_end IS NULL ` +
        `AND (body LIKE '%消防%' OR body LIKE '%演练%') AND (body LIKE '%星期五%' OR body LIKE '%周五%');`,
      ));
      note.testRoomSnapshot = { ...stats, latestTopicRows: latestRows, earlyTopicRows: earlyRows };
      check(stats.finalsWindowEndNull >= 300, '长会议夹具在服务端数据库中的已定稿条数不足 300');
      check(earlyRows > 0, '点击下载前服务端数据库中没有最早话题的已定稿转写');
      check(latestRows > 0, '点击下载前服务端数据库中没有最晚话题的已定稿转写');
    }
  } catch (error) {
    run.skip(`测试房服务端快照统计读取失败，数据库侧完整性未验证（${safeError(error)}）`);
  }

  await screenshot(page, 'late-transcript', roomId);
  const header = minutes.locator('header').filter({ has: page.getByRole('heading', { name: '会议纪要', exact: true }) }).first();
  const download = minutes.locator('header [data-minutes-header-download], header button[aria-label="下载会议纪要"]').first();
  note.downloadButtonVisible = await waitFor(download, 'visible', 4000);
  check(note.downloadButtonVisible, '会议纪要标题栏缺少「下载会议纪要」按钮');
  if (!note.downloadButtonVisible) {
    run.skip('下载按钮缺失，整场总结完整性与标题未验证');
  } else {
    const summaryPath = '/api/insights/minutes/meeting-summary';
    const filePromise = page.waitForEvent('download', { timeout: 90000 }).catch(() => null);
    const responsePromise = page.waitForResponse((response) =>
      new URL(response.url()).pathname === summaryPath && response.request().method() === 'POST', { timeout: 90000 }).catch(() => null);
    await download.click();
    const [file, reply] = await Promise.all([filePromise, responsePromise]);
    note.downloadHttp = reply?.status() ?? null;
    note.downloadEvent = Boolean(file);
    check(reply?.status() === 200 && Boolean(file), '点击下载未成功生成整场会议纪要并触发浏览器下载');
    if (file) {
      try {
        const payload = await readFile(await file.path(), 'utf8');
        const clean = payload.replace(/^\uFEFF/, '');
        const lines = clean.split(/\r?\n/);
        const firstNonEmpty = lines.find((line) => line.trim()) || '';
        const firstH1 = (clean.match(/^#\s+(.+?)\s*\#*\s*$/m) || [])[1]?.trim() || '';
        const compactPayload = compact(clean).toLowerCase();
        const early = earlyTopic(clean);
        const late = lateTopic(clean);
        const iso = isoTopic(clean);
        const mids = midTopics(clean);
        const rawSentences = [...new Set((await readFinals(page)).map(compact).filter((text) => text.length >= 6))];
        const rawJoined = compact((await readFinals(page)).join('')).toLowerCase();
        const allRawIncluded = rawSentences.length > 1 && rawSentences.every((sentence) => compactPayload.includes(sentence.toLowerCase()));
        const equalsRaw = rawJoined.length > 0 && compactPayload === rawJoined;
        note.downloadFilename = file.suggestedFilename();
        note.downloadBytes = Buffer.byteLength(payload);
        note.firstH1 = firstH1;
        note.headings = lines.filter((line) => /^#{1,3}\s+/.test(line)).map((line) => line.trim()).slice(0, 12);
        note.contentCoverage = {
          early,
          late,
          iso,
          mids,
          rawFinalsCount: rawSentences.length,
          includesAllRawFinals: allRawIncluded,
          equalsRawTranscript: equalsRaw,
          downloadedCompactChars: compactPayload.length,
          seededRawChars: note.seededTranscript?.seededChars ?? null,
        };
        const rawDbChars = Number(note.testRoomSnapshot?.bodyChars || 0);
        const payloadShorterThanRaw = rawDbChars > 0 ? compactPayload.length < rawDbChars * 0.8 : true;
        note.contentCoverage.payloadShorterThanRawTranscript = payloadShorterThanRaw;
        check(/\.md$/i.test(note.downloadFilename), '下载文件不是 .md');
        check(firstH1 === '会议纪要', `下载整场总结一级标题不是「# 会议纪要」（实际：${firstH1 || '无'}）`);
        check(/^#\s+会议纪要\s*$/.test(firstNonEmpty), '下载整场总结首行不是「# 会议纪要」');
        check(early && late, '下载整场总结未同时覆盖最早与最晚关键话题（仅前段或缺少后段）');
        check(!allRawIncluded && !equalsRaw && payloadShorterThanRaw, '下载文件包含全部原始定稿转写拼接，非整场综合总结');
        if (stageCardTexts.length > 0) {
          const stageCoverEarly = stageCardTexts.some((text) => earlyTopic(text));
          const stageCoverLate = stageCardTexts.some((text) => lateTopic(text));
          note.stageSummary = { ...note.stageSummary, coversEarly: stageCoverEarly, coversLate: stageCoverLate };
          check(late, '下载总结仅覆盖阶段小结中的前段话题，缺少后段未入小结的话题');
        }
      } finally {
        await file.delete().catch(() => {});
      }
    }
  }

  try {
    const diagnosis = await collectOwnerCaseDiagnosis();
    note.ownerCaseDiagnosis = diagnosis;
  } catch (error) {
    run.skip(`真实案例诊断证据采集失败（${safeError(error)}）`);
  }
}

async function checkHealth(url) {
  // Load the module after the fixture has stripped proxy variables so the
  // local loopback check does not inherit an environment HTTP proxy.
  const client = url.protocol === 'https:' ? (await import('node:https')).default : (await import('node:http')).default;
  return new Promise((resolve) => {
    const req = client.get(url, { timeout: 5000 }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 300);
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

async function localEndpoint() {
  const url = new URL(fixture.webBaseUrl);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return false;
  const addresses = await lookup(url.hostname.replace(/^\[|\]$/g, ''), { all: true });
  if (!addresses.length || !addresses.every(({ address }) => address.startsWith('127.') || address === '::1')) return false;
  const checks = await Promise.all([
    checkHealth(new URL('/healthCheck', url)),
    checkHealth(new URL('http://127.0.0.1:18080/healthCheck')),
  ]);
  return checks.every(Boolean);
}

let browser;
let unavailable;
try {
  if (!fixture || !(await localEndpoint())) {
    unavailable = '本地 deploy/dev 健康检查或回环解析失败';
  } else {
    const require = createRequire(new URL('../../tools/e2e/package.json', import.meta.url));
    const { chromium } = require('playwright');
    browser = await chromium.launch({ headless: true, args: [
      '--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    ] });
  }
} catch {
  unavailable = '无法连接本地 deploy/dev 或启动 Playwright Chromium';
}

const results = [];
const resultPath = path.join(outDir, 'round7-results.json');
const writeResults = (data) => writeFile(resultPath, `${JSON.stringify(sanitize({ generatedAt: new Date().toISOString(), results, ...data }), null, 2)}\n`, 'utf8');
try {
  for (const [id, [name, test]] of cases) {
    if (selected && id !== selected) continue;
    const failures = [];
    const unverified = [];
    const note = {};
    const screenshots = [];
    const suffix = randomUUID().slice(0, 8);
    const run = {
      browser, suffix, note,
      check(value, message) { if (!value) failures.push(message); },
      skip(message) { unverified.push(message); },
      async room(opts) {
        note.stage = '通过临时账号创建并加入测试会议';
        let room;
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            room = await fixture.createHostMeetingWithSpeech(browser, `${suffix}${attempt}`, id.toLowerCase(), { withSpeech: false, ...opts });
            break;
          } catch (error) {
            if (error.name !== 'TimeoutError' || attempt === 3) throw error;
            note.roomSetupRetried = true;
            note.roomSetupAttempts = attempt;
          }
        }
        room.page.setDefaultTimeout(6500);
        run.page = room.page;
        run.roomId = room.roomId;
        try {
          const sid = fixture.dbQuery(`SELECT sid FROM pnm_room_info WHERE roomId='${room.roomId}' ORDER BY id DESC LIMIT 1;`).trim();
          if (/^[a-f0-9-]{20,40}$/i.test(sid)) testRoomSids.add(sid);
        } catch { /* best-effort cleanup */ }
        note.stage = '已加入测试会议';
        return room;
      },
      async screenshot(page, label, roomId, target = page) {
        const mask = [
          page.locator('input[type="password"], #reg-code, #main-header .header-title'),
          page.locator('#main-header').getByText(/^\d{3}(?:\s?\d{3}){2}$/, { exact: true }),
        ];
        if (roomId) mask.push(roomNumber(page, roomId));
        const filename = `${id}-${label}.png`;
        await target.screenshot({ path: path.join(outDir, filename), mask, maskColor: '#262626', timeout: 5000 });
        screenshots.push(filename);
      },
    };
    if (unavailable) {
      run.skip(unavailable);
    } else {
      try {
        await test(run);
      } catch (error) {
        run.skip(error.name === 'TimeoutError' ? '浏览器操作超时，未完成剩余断言' : '测试夹具或浏览器操作异常，未完成剩余断言');
        note.errorName = error.name;
        note.errorMessage = safeError(error);
        console.error(`[ERROR] ${id} ${error.name}: ${note.errorMessage}`);
        if (run.page && !run.page.isClosed() && id !== 'TC-R7-002') {
          await run.screenshot(run.page, 'interrupted', run.roomId).catch(() => {});
        }
      }
    }
    const status = failures.length ? 'fail' : unverified.length ? 'unverified' : 'pass';
    results.push({ id, name, status, failures, unverified, evidence: note, screenshots });
    await writeResults({ inProgress: true });
    console.log(`[${status.toUpperCase()}] ${id} ${name}: ${[...failures, ...unverified].join('；') || '符合预期'}`);
  }
} finally {
  await browser?.close();
}

let cleanup;
if (browser && fixture) {
  try { cleanup = await fixture.cleanupAll(); }
  catch { cleanup = { error: '本地测试夹具清理核对失败' }; }
}
let testMinutesCleanup = { sids: 0, entriesDeleted: 0, documentsDeleted: 0 };
const allTestSids = new Set([...testRoomSids, ...seededRoomSids]);
if (fixture && allTestSids.size > 0) {
  try {
    for (const sid of allTestSids) {
      if (!/^[a-f0-9-]{20,40}$/i.test(sid)) continue;
      const count = Number(fixture.dbQuery(`SELECT COUNT(*) FROM pnm_meeting_minutes_entries WHERE room_sid='${sid}';`) || 0);
      const beforeDocs = Number(fixture.dbQuery(`SELECT COUNT(*) FROM pnm_meeting_minutes WHERE room_sid='${sid}';`) || 0);
      fixture.dbQuery(`DELETE FROM pnm_meeting_minutes_entries WHERE room_sid='${sid}';`);
      fixture.dbQuery(`DELETE FROM pnm_meeting_minutes WHERE room_sid='${sid}';`);
      testMinutesCleanup.sids += 1;
      testMinutesCleanup.entriesDeleted += count;
      testMinutesCleanup.documentsDeleted += beforeDocs;
    }
  } catch (error) {
    testMinutesCleanup.error = '测试房转写/纪要数据清理失败';
  }
}
const counts = Object.fromEntries(['pass', 'fail', 'unverified'].map((key) => [key, results.filter((r) => r.status === key).length]));
const cleanupFailed = cleanup?.error || cleanup?.leftoverRunningTestRooms || cleanup?.leftoverTestUsers || testMinutesCleanup.error;
const exitCode = counts.fail || cleanupFailed ? 1 : counts.unverified ? 2 : 0;
await writeResults({ counts, exitCode, cleanup, testMinutesCleanup });
console.log(`通过 ${counts.pass}，失败 ${counts.fail}，未验证 ${counts.unverified}；证据：${outDir}`);
process.exitCode = exitCode;
