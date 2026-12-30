#!/usr/bin/env node
/**
 * MariaDB 字符排序规则回归（TC-COLL-001 ~ TC-COLL-003）。
 *
 * 背景故障（MariaDB Error 1267: illegal mix of collations,
 * utf8mb4_uca1400_ai_ci vs utf8mb4_unicode_ci）：
 *  - 历史会议列表：pnm_scheduled_meetings.room_id 与
 *    pnm_recordings.room_id / pnm_room_artifacts.room_id 的 JOIN/EXISTS；
 *  - 会后归档/历史纪要：pnm_room_info.sid 与
 *    pnm_meeting_minutes.room_sid 的 JOIN；
 *  - 永久兼容还要求 pnm_recordings.room_sid 的 FK 保留。
 *
 * 用法（仓库根目录执行）：
 *   node docs/test/verify-mariadb-collation-regression.mjs
 *   node docs/test/verify-mariadb-collation-regression.mjs --case TC-COLL-001
 *   node docs/test/verify-mariadb-collation-regression.mjs --out-dir <目录>
 *
 * 仅本地 deploy/dev；全量与 --case 单跑；脱敏 JSON/截图；不修改产品源码；
 * 每个用例只操作本轮自建临时账号/测试会议/临时 probe 数据库并清理。
 */
import { randomInt, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const cases = new Map([
  ['TC-COLL-001', ['历史会议列表 recordings/room_artifacts 排序规则 JOIN 兼容', collationHistoryList]],
  ['TC-COLL-002', ['会后归档/历史纪要 room_info.sid 与 meeting_minutes.room_sid JOIN 兼容 + FK 保留', collationArchiveDownload]],
  ['TC-COLL-003', ['MariaDB 排序规则永久机制与 FK/SQL 兼容性巡检', collationPermanentMechanism]],
]);

const args = process.argv.slice(2);
const options = new Map();
for (let i = 0; i < args.length; i += 2) options.set(args[i], args[i + 1]);
const selected = options.get('--case');
if (
  [...options].some(([key, value]) => !['--case', '--out-dir'].includes(key) || !value || value.startsWith('--')) ||
  (selected && !cases.has(selected))
) {
  console.error(`用法：node docs/test/verify-mariadb-collation-regression.mjs [--case ${[...cases.keys()].join('|')}] [--out-dir 目录]`);
  process.exit(2);
}
const outDir = path.resolve(options.get('--out-dir') || 'artifacts/test-reports/coll-latest');
mkdirSync(outDir, { recursive: true });

const fixture = await import('./verify-meeting-minutes-panel.mjs').catch(() => null);
if (!fixture) {
  console.error('无法加载本地测试夹具 verify-meeting-minutes-panel.mjs');
  process.exit(2);
}
const { webBaseUrl, dbQuery } = fixture;
const repoRoot = process.cwd();
const envText = readFileSync(path.join(repoRoot, 'deploy/dev/.env'), 'utf8');
const env = {};
for (const line of envText.split(/\r?\n/)) {
  const match = line.match(/^([A-Za-z0-9_]+)=(.*)$/);
  if (match) env[match[1]] = match[2].trim().replace(/^["']|["']$/g, '');
}
const dbPassword = env.MARIADB_ROOT_PASSWORD || '';

const visible = (loc) => loc.isVisible().catch(() => false);
const waitFor = (fn, timeout = 12000, interval = 250) => {
  const until = Date.now() + timeout;
  return (async () => {
    do {
      const value = await fn();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, interval));
    } while (Date.now() < until);
    return null;
  })();
};
const redact = (text) =>
  String(text ?? '')
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/-p\S+/g, '-p***')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>')
    .replace(/Bearer\s+\S+/gi, 'Bearer <redacted>')
    .replace(/MiTest![A-Za-z0-9]+/g, '<redacted-pwd>')
    .replace(/CollTest![A-Za-z0-9]+/g, '<redacted-pwd>')
    .replace(/access_token=[^\s&"']+/gi, 'access_token=<redacted>');
const safeError = (error) => redact(String(error?.message || error || '')).slice(0, 300);
function sanitize(value, depth = 0) {
  if (depth > 8) return '<depth-limit>';
  if (typeof value === 'string') return redact(value).slice(0, 6000);
  if (Array.isArray(value)) return value.slice(0, 200).map((item) => sanitize(item, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (/^(token|password|authorization|secret|apiKey|api_key|access_token|HASH-SIGNATURE|API-KEY)$/i.test(key)) {
        out[key] = item ? '<redacted>' : item;
      } else {
        out[key] = sanitize(item, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function dbManual(sql, database = null) {
  const cmd = ['compose', '-f', 'deploy/dev/compose.yaml', '--env-file', 'deploy/dev/.env', 'exec', '-T', 'db',
    'mariadb', '-uroot', `-p${dbPassword}`, ...(database ? [database] : []), '-N', '-B'];
  const r = spawnSync('docker', cmd, { cwd: repoRoot, encoding: 'utf8', timeout: 30000, input: sql });
  if (r.status !== 0) {
    throw new Error(redact((r.stderr || r.stdout || '').replace(/-p\S+/g, '-p***').slice(0, 300)));
  }
  return (r.stdout || '').trim();
}

function queryRows(sql, database = null) {
  const out = dbManual(sql, database);
  if (!out) return [];
  return out.split(/\r?\n/).map((line) => line.split('\t'));
}

function sqlProbe(sql, database = 'plugnmeet') {
  try {
    const out = dbManual(sql, database);
    return { ok: true, result: out };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

const TABLES = ['pnm_room_info', 'pnm_recordings', 'pnm_room_artifacts', 'pnm_scheduled_meetings', 'pnm_meeting_minutes', 'pnm_meeting_minutes_entries'];
const COLUMNS = [
  ['pnm_room_info', 'sid'],
  ['pnm_recordings', 'room_id'],
  ['pnm_recordings', 'room_sid'],
  ['pnm_room_artifacts', 'room_id'],
  ['pnm_scheduled_meetings', 'room_id'],
  ['pnm_scheduled_meetings', 'room_sid'],
  ['pnm_meeting_minutes', 'room_id'],
  ['pnm_meeting_minutes', 'room_sid'],
  ['pnm_meeting_minutes_entries', 'room_sid'],
];

function collationSnapshot(database = 'plugnmeet') {
  const tableRows = queryRows(
    `SELECT TABLE_NAME, TABLE_COLLATION FROM information_schema.TABLES WHERE TABLE_SCHEMA='${database}' AND TABLE_NAME IN (${TABLES.map((t) => `'${t}'`).join(',')}) ORDER BY TABLE_NAME;`,
  );
  const columnRows = queryRows(
    `SELECT TABLE_NAME, COLUMN_NAME, COLLATION_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='${database}' AND (${COLUMNS.map(([t, c]) => `(TABLE_NAME='${t}' AND COLUMN_NAME='${c}')`).join(' OR ')}) ORDER BY TABLE_NAME, COLUMN_NAME;`,
  );
  const tables = Object.fromEntries(tableRows.map(([name, coll]) => [name, coll]));
  const columns = columnRows.map(([table, column, collation]) => ({ table, column, collation }));
  const expectedTables = TABLES.every((t) => tables[t] === 'utf8mb4_unicode_ci');
  const expectedColumns = COLUMNS.every(([t, c]) => columns.some((row) => row.table === t && row.column === c && row.collation === 'utf8mb4_unicode_ci'));
  return { tables, columns, allTablesUnicodeCi: expectedTables, allTargetColumnsUnicodeCi: expectedColumns };
}

function recordingFkSnapshot(database = 'plugnmeet') {
  const rows = queryRows(
    `SELECT k.CONSTRAINT_NAME, k.COLUMN_NAME, k.REFERENCED_TABLE_NAME, k.REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE k WHERE k.TABLE_SCHEMA='${database}' AND k.TABLE_NAME='pnm_recordings' AND k.REFERENCED_TABLE_NAME IS NOT NULL AND k.COLUMN_NAME='room_sid' AND k.REFERENCED_TABLE_NAME='pnm_room_info' AND k.REFERENCED_COLUMN_NAME='sid';`,
  );
  const create = queryRows(`SHOW CREATE TABLE pnm_recordings;`, database)[0]?.[1] || '';
  const hasFkInCreate = /FOREIGN KEY\s*\(`?room_sid`?\)\s*REFERENCES\s*`?pnm_room_info`?\s*\(`?sid`?\)/i.test(create);
  return {
    constraintNames: rows.map((row) => row[0]),
    hasRoomSidFk: rows.length > 0,
    hasFkInCreate,
  };
}

function isLocalHost(hostname) {
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1' || hostname === 'lan-meet.whclaw.top';
}

async function checkLocalEnvironment() {
  const url = new URL(webBaseUrl);
  if (!isLocalHost(url.hostname)) return '本脚本仅允许本地 deploy/dev（拒绝非本地 URL）';
  const health = async (target) => {
    const client = target.protocol === 'https:' ? (await import('node:https')).default : (await import('node:http')).default;
    return new Promise((resolve) => {
      const req = client.get(target, { timeout: 5000, rejectUnauthorized: false }, (res) => {
        res.resume();
        resolve(res.statusCode >= 200 && res.statusCode < 300);
      });
      req.on('timeout', () => { req.destroy(); resolve(false); });
      req.on('error', () => resolve(false));
    });
  };
  const checks = await Promise.all([
    health(new URL('/healthCheck', url)),
    health(new URL('http://127.0.0.1:18080/healthCheck')),
  ]);
  if (!checks.every(Boolean)) return '本地 deploy/dev 健康检查失败';
  return '';
}

async function loginPortalUi(browser, username, password) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${webBaseUrl}/portal.html#/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('#login-username').fill(username);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).first().click();
  await page.getByRole('tablist', { name: '我的会议列表' }).waitFor({ state: 'visible', timeout: 15000 });
  return { ctx, page };
}

async function screenshot(page, filename, masks = []) {
  await page.screenshot({
    path: path.join(outDir, filename),
    mask: [page.locator('input[type="password"]'), ...masks],
    maskColor: '#262626',
  }).catch(() => {});
}

// ---------------------------------------------------------------------------
// TC-COLL-001 历史会议列表 recordings/room_artifacts 排序规则 JOIN
// ---------------------------------------------------------------------------
async function collationHistoryList(run) {
  const { browser, note, check } = run;
  const require = createRequire(new URL('../../tools/e2e/package.json', import.meta.url));
  const { chromium } = require('playwright');
  const { registerViaUi } = await import('../../scripts/smoke-portal.mjs');
  const suffix = randomUUID().slice(0, 6);
  const username = `coll_u_${suffix}`;
  const password = `CollTest!${suffix}aA1`;
  const title = `COLL测试_历史列表_${suffix}`;
  const sid = randomUUID();
  let roomId = '';
  for (let i = 0; i < 10 && !roomId; i += 1) {
    const candidate = `9${String(randomInt(0, 100000000)).padStart(8, '0')}`;
    const exists = Number(dbQuery(`SELECT (SELECT COUNT(*) FROM pnm_scheduled_meetings WHERE room_id='${candidate}') + (SELECT COUNT(*) FROM pnm_room_info WHERE roomId='${candidate}');`));
    if (exists === 0) roomId = candidate;
  }
  if (!roomId) throw new Error('无法生成唯一测试会议号');
  const recordId = `coll-rec-${suffix}`;
  const artifactId = `coll-art-${suffix}`;
  let rowId = 0;
  let created = false;
  let browserRef = browser;

  try {
    // Seed a real scheduled history row plus recording/artifact rows for a temp user.
    const regCtx = await chromium.launch({ headless: true, args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
    browserRef = regCtx;
    const regBrowser = regCtx;
    const regCtxPage = await regBrowser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', ignoreHTTPSErrors: true });
    const regPage = await regCtxPage.newPage();
    regPage.setDefaultTimeout(15000);
    await registerViaUi(regPage, username, `${username}@example.com`, password);
    created = true;
    await regCtxPage.close();
    const userId = Number(dbQuery(`SELECT id FROM pnm_product_users WHERE username='${username}' LIMIT 1;`));
    check(userId > 0, '临时测试用户创建失败');

    dbQuery(`INSERT INTO pnm_room_info (room_title, roomId, sid, creation_time, is_running, ended) VALUES ('${title}', '${roomId}', '${sid}', UNIX_TIMESTAMP(), 0, NOW());`);
    rowId = Number(dbQuery(`SELECT id FROM pnm_room_info WHERE sid='${sid}' LIMIT 1;`));
    const now = new Date().toISOString().slice(0, 23).replace('T', ' ');
    dbQuery(
      `INSERT INTO pnm_scheduled_meetings (room_id, title, host_user_id, host_username, nickname, start_time, duration_minutes, password_hash, host_key_hash, status, created_at, updated_at, kind, room_sid) ` +
      `VALUES ('${roomId}', '${title}', ${userId}, '${username}', '${username}', '${now}', 5, '', '', 'ended', '${now}', '${now}', 'quick', '${sid}');`,
    );
    dbQuery(
      `INSERT INTO pnm_recordings (record_id, room_id, room_sid, recorder_id, file_path, size, published, creation_time, room_creation_time) ` +
      `VALUES ('${recordId}', '${roomId}', '${sid}', 'coll-test-recorder', 'coll-test-recording.mp4', 1, 1, UNIX_TIMESTAMP(), UNIX_TIMESTAMP());`,
    );
    dbQuery(
      `INSERT INTO pnm_room_artifacts (artifact_id, room_table_id, room_id, type, metadata) ` +
      `VALUES ('${artifactId}', ${rowId}, '${roomId}', 'MEETING_SUMMARY', '{}');`,
    );

    // SQL collation evidence + exact history list query-shape probes.
    const collations = collationSnapshot();
    note.collations = collations;
    check(collations.allTablesUnicodeCi, '相关表未全部为 utf8mb4_unicode_ci（存在排序规则不一致风险）');
    check(collations.allTargetColumnsUnicodeCi, '相关 JOIN 列未全部为 utf8mb4_unicode_ci');
    const probes = {
      recordingExists: sqlProbe(`SELECT COUNT(*) FROM pnm_scheduled_meetings sm WHERE sm.room_id='${roomId}' AND EXISTS (SELECT 1 FROM pnm_recordings r WHERE r.room_id = sm.room_id AND r.published = 1 AND r.file_path <> '')`),
      summaryExists: sqlProbe(`SELECT COUNT(*) FROM pnm_scheduled_meetings sm WHERE sm.room_id='${roomId}' AND EXISTS (SELECT 1 FROM pnm_room_artifacts s WHERE s.room_id = sm.room_id AND s.type = 'MEETING_SUMMARY')`),
      recordingJoin: sqlProbe(`SELECT COUNT(*) FROM pnm_recordings r JOIN pnm_scheduled_meetings sm ON sm.room_id = r.room_id WHERE sm.room_id='${roomId}'`),
      artifactJoin: sqlProbe(`SELECT COUNT(*) FROM pnm_room_artifacts a JOIN pnm_scheduled_meetings sm ON sm.room_id = a.room_id WHERE sm.room_id='${roomId}'`),
      recordingRoomInfoFkJoin: sqlProbe(`SELECT COUNT(*) FROM pnm_recordings r JOIN pnm_room_info ri ON ri.sid = r.room_sid WHERE r.room_id='${roomId}'`),
    };
    note.sqlProbes = probes;
    for (const [name, probe] of Object.entries(probes)) {
      check(probe.ok, `SQL 兼容性探针 ${name} 失败（疑似 Error 1267/1265）：${probe.error || ''}`);
      check(probe.ok && Number(probe.result) >= 1, `SQL 兼容性探针 ${name} 结果异常：${probe.result}`);
    }

    // Real history list API (uses the exact recordings/artifacts EXISTS + minutes LEFT JOIN).
    const login = await fixture.nodePortalApi(null, 'POST', '/api/v1/auth/login', { username, password });
    const token = login.json?.token || '';
    check(login.status === 200 && Boolean(token), '临时用户门户登录失败');
    const hist = token
      ? await fixture.nodePortalApi(token, 'GET', `/api/v1/meetings/history?page=1&page_size=10&keyword=${encodeURIComponent(title)}`)
      : { status: 0, json: {} };
    const item = Array.isArray(hist.json?.meetings) ? hist.json.meetings.find((m) => String(m.room_id) === String(roomId)) : null;
    note.api = {
      http: hist.status,
      item: item ? { room_id: item.room_id, status: item.status, has_recording: item.has_recording, has_summary: item.has_summary, has_minutes: item.has_minutes } : null,
      error: hist.status >= 400 ? safeError(JSON.stringify(hist.json || {}).slice(0, 160)) : null,
    };
    check(hist.status === 200, `真实历史列表接口 HTTP ${hist.status}（期望 200，疑似排序规则 JOIN 报错）`);
    check(Boolean(item), '真实历史列表未返回自建测试会议');
    check(item?.has_recording === true, '历史列表 has_recording 未识别（recordings 排序规则 JOIN 异常）');
    check(item?.has_summary === true, '历史列表 has_summary 未识别（room_artifacts 排序规则 JOIN 异常）');

    // Real portal browser history list UI.
    const ui = await loginPortalUi(regBrowser, username, password);
    try {
      await ui.page.getByRole('tab', { name: '会议历史', exact: true }).click();
      await ui.page.waitForTimeout(1200);
      const titleEl = ui.page.getByRole('heading', { name: title, exact: true }).first();
      const titleVisible = await waitFor(async () => (await titleEl.count()) && (await visible(titleEl)), 10000, 300);
      const cardInfo = await ui.page.evaluate((targetTitle) => {
        const heading = Array.from(document.querySelectorAll('h1,h2,h3,h4')).find((el) => (el.textContent || '').trim() === targetTitle);
        if (!heading) return { found: false };
        let card = heading;
        while (card && card !== document.body && card.querySelectorAll('button').length === 0) card = card.parentElement;
        return { found: true, text: (card?.innerText || '').replace(/\s+/g, ' ').slice(0, 200) };
      }, title);
      note.ui = { titleVisible: Boolean(titleVisible), card: cardInfo };
      check(Boolean(titleVisible), '真实浏览器会议历史列表未显示自建测试会议');
      check(Boolean(cardInfo.found) && /已录制/.test(cardInfo.text || ''), '真实历史卡片未显示已录制标识（recordings JOIN 结果异常）');
      await screenshot(ui.page, 'TC-COLL-001-history-list.png');
    } finally {
      await ui.ctx.close().catch(() => {});
    }
  } finally {
    try {
      if (artifactId) dbQuery(`DELETE FROM pnm_room_artifacts WHERE artifact_id='${artifactId}';`);
      if (recordId) dbQuery(`DELETE FROM pnm_recordings WHERE record_id='${recordId}';`);
      if (roomId) dbQuery(`DELETE FROM pnm_scheduled_meetings WHERE room_id='${roomId}';`);
      if (sid) dbQuery(`DELETE FROM pnm_room_info WHERE sid='${sid}';`);
      if (created) dbQuery(`DELETE FROM pnm_product_users WHERE username='${username}';`);
    } catch { /* best-effort own rows only */ }
    const leftovers = Number(dbQuery(`SELECT (SELECT COUNT(*) FROM pnm_scheduled_meetings WHERE room_id='${roomId}') + (SELECT COUNT(*) FROM pnm_recordings WHERE record_id='${recordId}') + (SELECT COUNT(*) FROM pnm_room_artifacts WHERE artifact_id='${artifactId}') + (SELECT COUNT(*) FROM pnm_room_info WHERE sid='${sid}') + (SELECT COUNT(*) FROM pnm_product_users WHERE username='${username}');`));
    note.cleanup = { leftoverRows: leftovers };
    check(leftovers === 0, `TC-COLL-001 清理后仍有 ${leftovers} 行残留`);
    if (browserRef) await browserRef.close().catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// TC-COLL-002 会后归档/历史纪要 room_info.sid 与 meeting_minutes.room_sid
// ---------------------------------------------------------------------------
async function collationArchiveDownload(run) {
  const { note, check } = run;
  const require = createRequire(new URL('../../tools/e2e/package.json', import.meta.url));
  const { chromium } = require('playwright');
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  const suffix = randomUUID().slice(0, 6);
  let roomId = '';
  let sid = '';
  let portalUsername = '';
  let cleanupAllCalled = false;
  try {
    const room = await fixture.createHostMeetingWithSpeech(browser, suffix, 'coll', {
      withSpeech: true,
      speechSegments: [{ name: 'coll-synthetic-archive', sentence: '本次会议检查 MariaDB 字符排序规则归档兼容性。' }],
    });
    roomId = room.roomId;
    portalUsername = room.portalUsername;
    const page = room.page;
    const panel = page.locator('[data-minutes-panel="true"], .minutes-panel').first();
    if (!(await visible(panel))) {
      const tool = page.locator('#main-footer [data-toolbar-key="minutes"]:visible').first();
      const btn = (await tool.locator('button').count()) ? tool.locator('button').first() : tool;
      await btn.click().catch(() => {});
    }
    await panel.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
    await waitFor(async () => {
      const status = await fixture.minutesApi(page, room.meetingToken, 'GET', '/minutes/status');
      return status.status === 200 && status.json?.transcription_enabled === true;
    }, 30000, 1000);
    await page.evaluate(() => window.__playSyntheticSpeechSegment?.(0));
    const finalSeen = await waitFor(async () => page.evaluate(() => (window.__transcriptionWsEvents || [])
      .filter((event) => !event.isPartial && /[\u4e00-\u9fff]/.test(event.text)).length > 0), 40000, 1000);
    await page.evaluate(() => window.__setSyntheticAudioPaused?.(true)).catch(() => {});
    check(Boolean(finalSeen), '合成会议未取得 ASR 定稿，归档/下载链路无法继续');
    await screenshot(page, 'TC-COLL-002-before-end.png');

    const endRes = await fixture.postSigned('/auth/room/endRoom', { room_id: roomId });
    check(endRes.status === 200, `结束测试会议失败 HTTP ${endRes.status}`);
    sid = dbQuery(`SELECT sid FROM pnm_room_info WHERE roomId='${roomId}' ORDER BY id DESC LIMIT 1;`).trim();
    check(/^[a-f0-9-]{20,40}$/i.test(sid), '未能读取测试房 SID');

    const login = await fixture.nodePortalApi(null, 'POST', '/api/v1/auth/login', {
      username: portalUsername, password: room.portalPassword,
    });
    const token = login.json?.token || '';
    check(login.status === 200 && Boolean(token), '测试房主门户登录失败');
    const histReady = token
      ? await waitFor(async () => {
        const hist = await fixture.nodePortalApi(token, 'GET', `/api/v1/meetings/history?page=1&page_size=10&keyword=${encodeURIComponent(`MI测试_coll_${suffix}`)}`);
        const item = Array.isArray(hist.json?.meetings) ? hist.json.meetings.find((m) => String(m.room_id) === String(roomId)) : null;
        return item && item.status === 'ended' && item.minutes_status === 'ready' && item.has_minutes === true ? item : null;
      }, 120000, 1500)
      : null;
    check(Boolean(histReady), '会后历史纪要未在 120s 内 ready（归档链路/排序规则 JOIN 可能异常）');

    // SQL compatibility evidence: exact archive/janitor JOIN shape + collation snapshot + FK preservation.
    const collations = {
      roomInfoSid: dbQuery(`SELECT COLLATION_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='plugnmeet' AND TABLE_NAME='pnm_room_info' AND COLUMN_NAME='sid';`).trim(),
      meetingMinutesRoomSid: dbQuery(`SELECT COLLATION_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='plugnmeet' AND TABLE_NAME='pnm_meeting_minutes' AND COLUMN_NAME='room_sid';`).trim(),
      meetingMinutesEntriesRoomSid: dbQuery(`SELECT COLLATION_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='plugnmeet' AND TABLE_NAME='pnm_meeting_minutes_entries' AND COLUMN_NAME='room_sid';`).trim(),
    };
    note.collations = collations;
    check(collations.roomInfoSid === 'utf8mb4_unicode_ci' && collations.meetingMinutesRoomSid === 'utf8mb4_unicode_ci' && collations.meetingMinutesEntriesRoomSid === 'utf8mb4_unicode_ci',
      'room_info.sid 与 meeting_minutes.room_sid 排序规则未统一为 utf8mb4_unicode_ci');
    const archiveProbes = {
      archiveRow: dbQuery(`SELECT COUNT(*) FROM pnm_meeting_minutes WHERE room_sid='${sid}' AND finished=1;`).trim(),
      janitorExistsJoin: sqlProbe(`SELECT COUNT(*) FROM pnm_meeting_minutes mm WHERE mm.room_sid='${sid}' AND EXISTS (SELECT 1 FROM pnm_room_info r WHERE r.id = mm.room_table_id AND r.sid = mm.room_sid AND r.is_running = 0)`),
      directJoin: sqlProbe(`SELECT COUNT(*) FROM pnm_meeting_minutes mm JOIN pnm_room_info r ON r.id = mm.room_table_id AND r.sid = mm.room_sid WHERE mm.room_sid='${sid}'`),
    };
    note.sqlProbes = archiveProbes;
    check(Number(archiveProbes.archiveRow) >= 1, '会后 pnm_meeting_minutes 未写入归档行');
    check(archiveProbes.janitorExistsJoin.ok && Number(archiveProbes.janitorExistsJoin.result) >= 1,
      `归档/重试 JOIN 探针失败：${archiveProbes.janitorExistsJoin.error || archiveProbes.janitorExistsJoin.result}`);
    check(archiveProbes.directJoin.ok && Number(archiveProbes.directJoin.result) >= 1,
      `room_info.sid=meeting_minutes.room_sid JOIN 探针失败：${archiveProbes.directJoin.error || archiveProbes.directJoin.result}`);

    const fk = recordingFkSnapshot();
    note.recordingsFk = fk;
    check(fk.hasRoomSidFk && fk.hasFkInCreate, 'pnm_recordings.room_sid -> pnm_room_info.sid 外键缺失（FK 必须保留）');
    const fkJoin = sqlProbe(`SELECT COUNT(*) FROM pnm_recordings r JOIN pnm_room_info ri ON ri.sid = r.room_sid WHERE r.room_sid <> ''`);
    note.recordingsFkJoin = fkJoin;
    check(fkJoin.ok, `pnm_recordings.room_sid 与 room_info.sid JOIN 失败：${fkJoin.error || ''}`);

    // Real history minutes download through portal API.
    const download = token
      ? await fixture.nodePortalApi(token, 'GET', `/api/v1/meetings/${roomId}/minutes-download`)
      : { status: 0, json: {} };
    const content = typeof download.json?.content === 'string' ? download.json.content : '';
    note.download = {
      http: download.status,
      filename: download.json?.filename || null,
      contentChars: content.length,
      firstLine: content.split(/\r?\n/).find((line) => line.trim())?.trim().slice(0, 60) || '',
      hasMeetingMinutesHeading: /^#\s+会议纪要\s*$/m.test(content),
      hasUnifiedSections: ['讨论要点', '✅ 决议', '📌 待办', '⚠️ 待跟进疑问', '📅 下次会议'].every((name) => content.includes(name)),
      error: download.status >= 400 ? safeError(JSON.stringify(download.json || {}).slice(0, 160)) : null,
    };
    check(download.status === 200 && content.length > 0, `历史纪要下载失败 HTTP ${download.status}：${note.download.error || ''}`);
    check(note.download.hasMeetingMinutesHeading && note.download.hasUnifiedSections, '历史纪要下载内容缺少统一模板/章节');
  } catch (error) {
    run.fail(`TC-COLL-002 执行异常：${safeError(error)}`);
  } finally {
    try {
      if (roomId) {
        const r = await fixture.postSigned('/auth/room/endRoom', { room_id: roomId }, 8000).catch(() => null);
        await r;
      }
      await fixture.cleanupAll();
      cleanupAllCalled = true;
      if (sid) {
        dbQuery(`DELETE FROM pnm_meeting_minutes_entries WHERE room_sid='${sid}';`);
        dbQuery(`DELETE FROM pnm_meeting_minutes WHERE room_sid='${sid}';`);
      }
      if (roomId) {
        dbQuery(`DELETE FROM pnm_meeting_minutes_entries WHERE room_sid IN (SELECT sid FROM pnm_room_info WHERE roomId='${roomId}');`);
        dbQuery(`DELETE FROM pnm_meeting_minutes WHERE room_sid IN (SELECT sid FROM pnm_room_info WHERE roomId='${roomId}');`);
        dbQuery(`DELETE FROM pnm_room_artifacts WHERE room_id='${roomId}';`);
        dbQuery(`DELETE FROM pnm_recordings WHERE room_id='${roomId}';`);
        dbQuery(`DELETE FROM pnm_scheduled_meetings WHERE room_id='${roomId}';`);
        dbQuery(`DELETE FROM pnm_room_info WHERE roomId='${roomId}';`);
      }
      if (portalUsername) {
        dbQuery(`DELETE FROM pnm_product_users WHERE username='${portalUsername}';`);
      }
    } catch { /* best-effort own data */ }
    let leftoverRows = 0;
    try {
      leftoverRows = Number(dbQuery(
        `SELECT (SELECT COUNT(*) FROM pnm_room_info WHERE roomId='${roomId}') + (SELECT COUNT(*) FROM pnm_scheduled_meetings WHERE room_id='${roomId}') + (SELECT COUNT(*) FROM pnm_meeting_minutes WHERE ${sid ? `room_sid='${sid}'` : '1=0'}) + (SELECT COUNT(*) FROM pnm_meeting_minutes_entries WHERE ${sid ? `room_sid='${sid}'` : '1=0'}) + (SELECT COUNT(*) FROM pnm_product_users WHERE username='${portalUsername}');`,
      ));
    } catch { leftoverRows = -1; }
    note.cleanup = { cleanupAllCalled, leftoverRows };
    check(leftoverRows === 0, `TC-COLL-002 清理后仍有 ${leftoverRows} 行残留`);
    await browser.close().catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// TC-COLL-003 永久机制：当前 schema + install.sql 全新初始化 + AutoMigrate 覆盖 + FK
// ---------------------------------------------------------------------------
async function collationPermanentMechanism(run) {
  const { note, check } = run;
  const currentCollations = collationSnapshot();
  note.currentCollations = currentCollations;
  check(currentCollations.allTablesUnicodeCi, '当前数据库相关表未全部为 utf8mb4_unicode_ci');
  check(currentCollations.allTargetColumnsUnicodeCi, '当前数据库相关 JOIN 列未全部为 utf8mb4_unicode_ci');
  const dbDefault = dbManual("SELECT DEFAULT_COLLATION_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='plugnmeet';", null);
  note.databaseDefaultCollation = dbDefault;
  const currentFk = recordingFkSnapshot();
  note.currentFk = currentFk;
  check(currentFk.hasRoomSidFk && currentFk.hasFkInCreate, '当前数据库 pnm_recordings.room_sid FK 缺失');
  const orphanProbe = sqlProbe(`SELECT COUNT(*) FROM pnm_recordings r LEFT JOIN pnm_room_info ri ON ri.sid = r.room_sid WHERE r.room_sid <> '' AND ri.sid IS NULL`);
  note.orphanProbe = orphanProbe;
  check(orphanProbe.ok, `记录表 room_sid -> room_info.sid JOIN 失败：${orphanProbe.error || ''}`);
  check(orphanProbe.ok && Number(orphanProbe.result) === 0, `存在 ${orphanProbe.result} 条 recordings.room_sid 孤立/不匹配记录`);

  // Static permanent-fix evidence: fresh install DDL + startup AutoMigrate coverage.
  const installSql = readFileSync(path.join(repoRoot, 'upstream/plugnmeet-server/sql_dump/install.sql'), 'utf8');
  const roomTables = ['pnm_room_info', 'pnm_recordings', 'pnm_room_artifacts'];
  const roomDdl = [];
  for (const table of roomTables) {
    const match = installSql.match(new RegExp(`CREATE TABLE IF NOT EXISTS \`${table}\`[\\s\\S]*?;\\s*`, 'i'));
    if (match) roomDdl.push(match[0]);
  }
  const installDdlCollations = Object.fromEntries(roomTables.map((table) => {
    const block = installSql.match(new RegExp(`CREATE TABLE IF NOT EXISTS \`${table}\`[\\s\\S]*?;\\s*`, 'i'))?.[0] || '';
    return [table, /COLLATE=utf8mb4_unicode_ci/i.test(block)];
  }));
  const installDdlHasFk = /FOREIGN KEY\s*\(room_sid\)\s*REFERENCES\s*`pnm_room_info`\s*\(sid\)/i.test(installSql);
  const dbService = readFileSync(path.join(repoRoot, 'upstream/plugnmeet-server/pkg/services/db/db_service.go'), 'utf8');
  const alignBody = dbService.match(/func \(s \*DatabaseService\) alignProductTableCollations[\s\S]*?\n\}/)?.[0] || '';
  const autoMigrateCoversProductTargets = ['ScheduledMeeting{}', 'MeetingMinutes{}', 'MeetingMinutesEntry{}'].every((needle) => alignBody.includes(needle));
  const autoMigrateCoversRoomTables = roomTables.some((table) => alignBody.includes(table));
  note.permanentMechanism = {
    installDdlCollations,
    installDdlHasFk,
    roomDdlExtracted: roomDdl.length === roomTables.length,
    autoMigrateCoversProductTargets,
    autoMigrateCoversRoomTables,
    note: 'Fresh install.sql defines room tables unicode_ci + FK; startup AutoMigrate aligns product tables (scheduled/meeting_minutes/entries). Room tables in an already-existing wrong-collation DB are not auto-converted by AutoMigrate, so patrol must keep checking current schema compatibility; manual production ALTER alone is not treated as permanent code/install proof.',
  };
  check(Object.values(installDdlCollations).every(Boolean), 'install.sql 未给全部房间基础表声明 utf8mb4_unicode_ci');
  check(installDdlHasFk, 'install.sql 缺少 pnm_recordings.room_sid -> pnm_room_info.sid FK');
  check(roomDdl.length === roomTables.length, '未能从 install.sql 提取完整房间基础表 DDL');
  check(autoMigrateCoversProductTargets, '启动 AutoMigrate 未覆盖 pnm_scheduled_meetings/pnm_meeting_minutes/pnm_meeting_minutes_entries 排序规则对齐');

  // Materialize fresh install.sql room tables in a temporary database whose
  // server default is MariaDB's utf8mb4_uca1400_ai_ci, then verify FK + JOINs.
  const probeDb = `plugnmeet_coll_probe_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
  const fresh = {};
  try {
    dbManual(`CREATE DATABASE \`${probeDb}\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_uca1400_ai_ci;`, null);
    dbManual(roomDdl.join('\n'), probeDb);
    const freshCollations = collationSnapshot(probeDb);
    const freshRoomTablesUnicodeCi = ['pnm_room_info', 'pnm_recordings', 'pnm_room_artifacts']
      .every((table) => freshCollations.tables[table] === 'utf8mb4_unicode_ci');
    const freshRoomColumnsUnicodeCi = [
      ['pnm_room_info', 'sid'],
      ['pnm_recordings', 'room_id'],
      ['pnm_recordings', 'room_sid'],
      ['pnm_room_artifacts', 'room_id'],
    ].every(([table, column]) => freshCollations.columns.some((row) =>
      row.table === table && row.column === column && row.collation === 'utf8mb4_unicode_ci'));
    fresh.collations = {
      tables: Object.fromEntries(['pnm_room_info', 'pnm_recordings', 'pnm_room_artifacts'].map((table) => [table, freshCollations.tables[table]])),
      columns: freshCollations.columns.filter((row) => ['pnm_room_info', 'pnm_recordings', 'pnm_room_artifacts'].includes(row.table)),
    };
    fresh.freshRoomTablesUnicodeCi = freshRoomTablesUnicodeCi;
    fresh.freshRoomColumnsUnicodeCi = freshRoomColumnsUnicodeCi;
    fresh.fk = recordingFkSnapshot(probeDb);
    check(freshRoomTablesUnicodeCi && freshRoomColumnsUnicodeCi, '全新 install.sql probe 库房间基础表/列排序规则不是 utf8mb4_unicode_ci');
    check(fresh.fk.hasRoomSidFk && fresh.fk.hasFkInCreate, '全新 install.sql probe 库缺少 recordings.room_sid FK');
    const probeSid = `probe-sid-${randomUUID().slice(0, 8)}`;
    dbManual(
      `INSERT INTO pnm_room_info (room_title, roomId, sid, creation_time, is_running, ended) VALUES ('collation probe', '999000001', '${probeSid}', UNIX_TIMESTAMP(), 0, NOW());` +
      `INSERT INTO pnm_recordings (record_id, room_id, room_sid, recorder_id, file_path, size, published, creation_time, room_creation_time) VALUES ('probe-rec', '999000001', '${probeSid}', 'probe', 'probe.mp4', 1, 1, UNIX_TIMESTAMP(), UNIX_TIMESTAMP());` +
      `INSERT INTO pnm_room_artifacts (artifact_id, room_table_id, room_id, type, metadata) SELECT 'probe-art', id, roomId, 'MEETING_SUMMARY', '{}' FROM pnm_room_info WHERE sid='${probeSid}';`,
      probeDb,
    );
    // sqlProbe uses default DB; run fresh probes with probeDb selected.
    fresh.probes = {
      recordingJoin: (() => { try { return { ok: true, result: dbManual(`SELECT COUNT(*) FROM pnm_recordings r JOIN pnm_room_info ri ON ri.sid = r.room_sid WHERE r.room_sid='${probeSid}';`, probeDb) }; } catch (error) { return { ok: false, error: safeError(error) }; } })(),
      artifactJoin: (() => { try { return { ok: true, result: dbManual(`SELECT COUNT(*) FROM pnm_room_artifacts a JOIN pnm_room_info ri ON ri.id = a.room_table_id WHERE a.room_id='999000001';`, probeDb) }; } catch (error) { return { ok: false, error: safeError(error) }; } })(),
    };
    check(fresh.probes.recordingJoin.ok && Number(fresh.probes.recordingJoin.result) === 1,
      `全新 install.sql probe 库 recordings-room_info JOIN 失败：${fresh.probes.recordingJoin.error || fresh.probes.recordingJoin.result}`);
    check(fresh.probes.artifactJoin.ok && Number(fresh.probes.artifactJoin.result) === 1,
      `全新 install.sql probe 库 artifacts-room_info JOIN 失败：${fresh.probes.artifactJoin.error || fresh.probes.artifactJoin.result}`);
  } finally {
    try { dbManual(`DROP DATABASE IF EXISTS \`${probeDb}\`;`, null); } catch { /* best-effort */ }
  }
  note.freshInstallProbe = fresh;
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------
const results = [];
const counts = { pass: 0, fail: 0, unverified: 0 };
const writeResults = () => writeFileSync(
  path.join(outDir, 'mariadb-collation-results.json'),
  `${JSON.stringify(sanitize({ generatedAt: new Date().toISOString(), webBaseUrl, counts, results }), null, 2)}\n`,
  'utf8',
);

let envError = null;
try {
  envError = await checkLocalEnvironment();
} catch (error) {
  envError = safeError(error);
}
if (envError) {
  const msg = `本地 deploy/dev 不可用或非本地环境：${envError}`;
  results.push({ id: selected || 'TC-COLL-001~003', name: 'MariaDB 排序规则回归', status: 'unverified', detail: msg, evidence: {} });
  counts.unverified = 1;
  writeResults();
  console.error(`[UNVERIFIED] ${msg}`);
  process.exit(2);
}

for (const [id, [name, fn]] of cases) {
  if (selected && id !== selected) continue;
  const note = {};
  const failures = [];
  const unverified = [];
  const run = {
    note,
    check(value, message) { if (!value) failures.push(message); },
    fail(message) { failures.push(message); },
    unverified(message) { unverified.push(message); },
  };
  let thrown = null;
  try {
    await fn(run);
  } catch (error) {
    thrown = safeError(error);
    failures.push(`执行异常：${thrown}`);
  }
  let status = 'pass';
  let detail = '符合预期';
  if (failures.length) {
    status = 'fail';
    detail = failures.join('；');
    counts.fail += 1;
  } else if (unverified.length) {
    status = 'unverified';
    detail = unverified.join('；');
    counts.unverified += 1;
  } else {
    counts.pass += 1;
  }
  const result = { id, name, status, detail: redact(detail), evidence: sanitize(note) };
  results.push(result);
  writeResults();
  console.log(`[${status.toUpperCase()}] ${id} ${name}: ${status === 'pass' ? '符合预期' : result.detail}`);
}

const exitCode = counts.fail > 0 ? 1 : (counts.unverified > 0 ? 2 : 0);
const finalSummary = { generatedAt: new Date().toISOString(), webBaseUrl, exitCode, counts, results };
writeFileSync(path.join(outDir, 'mariadb-collation-results.json'), `${JSON.stringify(sanitize(finalSummary), null, 2)}\n`, 'utf8');
console.log(`通过 ${counts.pass}，失败 ${counts.fail}，未验证 ${counts.unverified}；证据：${outDir}`);
process.exit(exitCode);
