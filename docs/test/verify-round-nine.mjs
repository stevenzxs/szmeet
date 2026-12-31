#!/usr/bin/env node
/** 本地 deploy/dev 会议纪要反馈基线。支持 --case TC-R9-001|TC-R9-002 和 --out-dir <目录>。 */
import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const cases = new Map([
  ['TC-R9-001', ['右侧纪要面板会中小结状态文案及字幕开关', summaryLabels]],
  ['TC-R9-002', ['会中下载 Markdown 完整、有序保留点击前定稿', downloadTranscript]],
]);
const options = new Map();
for (let i = 2; i < process.argv.length; i += 2) options.set(process.argv[i], process.argv[i + 1]);
const selected = options.get('--case');
if ([...options].some(([key, value]) => !['--case', '--out-dir', '--candidate-dist'].includes(key) || !value || value.startsWith('--')) ||
    (selected && !cases.has(selected))) {
  console.error(`用法：node docs/test/verify-round-nine.mjs [--case ${[...cases.keys()].join('|')}] [--out-dir 目录] [--candidate-dist 目录]`);
  process.exit(2);
}

const outDir = path.resolve(options.get('--out-dir') || 'artifacts/test-reports/round9-latest');
const candidateDist = options.has('--candidate-dist') ? path.resolve(options.get('--candidate-dist')) : null;
const summaryPath = '/api/insights/minutes/meeting-summary';
const panel = (page) => page.locator('[data-minutes-panel="true"], .minutes-panel').first();
const downloadButton = (page) => panel(page).locator('header [data-minutes-header-download], header button[aria-label="下载会议纪要"]').first();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const testSids = new Set();
let fixture;
let browser;

async function configureCandidate(context, servedEntries) {
  await context.route(`${fixture.webBaseUrl}/**`, async (route) => {
    const url = new URL(route.request().url());
    const pathname = decodeURIComponent(url.pathname);
    const meeting = pathname === '/' && url.searchParams.has('access_token');
    if (!meeting && (pathname === '/assets/config.js' || !pathname.startsWith('/assets/'))) return route.fallback();
    const file = path.resolve(candidateDist, meeting ? 'index.html' : `.${pathname}`);
    if (!file.startsWith(candidateDist + path.sep)) return route.abort();
    if (!(await stat(file).catch(() => null))?.isFile()) return route.fulfill({ status: 404 });
    await route.fulfill({ path: file });
    if (meeting || pathname.startsWith('/assets/js/index.')) servedEntries.add(meeting ? 'index.html' : pathname);
  });
}

async function poll(check, timeout = 10000, interval = 400) {
  const deadline = Date.now() + timeout;
  do {
    const value = await check();
    if (value) return value;
    await sleep(interval);
  } while (Date.now() < deadline);
  return null;
}

async function openPanel(page) {
  if (!await panel(page).isVisible()) await page.locator('#main-footer [data-toolbar-key="minutes"]:visible').first().click();
  await panel(page).waitFor({ state: 'visible', timeout: 6500 });
}

async function status(room) {
  const reply = await fixture.minutesApi(room.page, room.meetingToken, 'GET', '/minutes/status');
  return { http: reply.status, summary: reply.json?.summarization_enabled, transcript: reply.json?.transcription_enabled };
}

async function waitForMinutes(room, ready, note) {
  const { page } = room;
  const openedAt = Date.now();
  return poll(async () => {
    note.openStatus = await status(room);
    if (ready(note.openStatus)) return true;
    // Match the existing R8 fixture: an initially auto-opened panel can open
    // before the browser has fully initialized the room session controller.
    if (!note.panelReopened && Date.now() - openedAt > 14000) {
      const toolbar = page.locator('#main-footer [data-toolbar-key="minutes"]:visible').first();
      await toolbar.click();
      await panel(page).waitFor({ state: 'hidden', timeout: 6500 });
      await openPanel(page);
      note.panelReopened = true;
    }
    return false;
  }, 45000, 1000);
}

async function summaryLabels(run) {
  const room = await run.room();
  const { page } = room;
  await openPanel(page);
  const footer = panel(page).locator('footer');
  const toggle = footer.locator('[data-minutes-summary-toggle]');
  const subtitles = footer.getByRole('switch', { name: '字幕开关' });
  const subtitleHistory = page.getByRole('button', { name: '字幕历史', exact: true }).first();
  const label = (prefix) => footer.locator(`[data-minutes-${prefix}-label]`).locator('..').textContent();
  if (!await waitForMinutes(room, ({ summary, transcript }) => summary === true && transcript === true, run.note)) {
    run.note.initialLabel = await label('summary');
    await run.screenshot(page, 'startup-unverified', footer);
    run.skip('本地会议未同时启动转写和小结，无法判定停启文案');
    return;
  }
  run.note.states = [];
  for (const [phase, running] of [['initial', true], ['stopped', false], ['restarted', true]]) {
    if (phase !== 'initial') await toggle.click();
    let observed;
    const settled = await poll(async () => {
      observed = await status(room);
      return observed.http === 200 && observed.summary === running && observed.transcript === true;
    }, 25000);
    const expected = running ? '会中小结启动' : '会中小结停止';
    if (candidateDist && settled) await poll(async () => await label('summary') === expected, 5000);
    const snapshot = {
      phase, ...observed,
      summaryLabel: await label('summary'),
      subtitleLabel: await label('transcription'),
      subtitleChecked: await subtitles.getAttribute('aria-checked'),
      panelVisible: await panel(page).isVisible(),
    };
    run.note.states.push(snapshot);
    await run.screenshot(page, phase, footer);
    run.check(settled && snapshot.panelVisible, `${phase} 未完成真实小结状态切换，或影响了转写/面板`);
    run.check(snapshot.summaryLabel === expected, `${phase} 应显示「${expected}」，实际「${snapshot.summaryLabel}」`);
    run.check(snapshot.subtitleChecked === 'true' && snapshot.subtitleLabel === '字幕开', `${phase} 改变了本机字幕开关`);
  }

  run.note.subtitleSwitch = [];
  for (const enabled of [false, true]) {
    await subtitles.click();
    const matches = await poll(async () =>
      await subtitles.getAttribute('aria-checked') === String(enabled) && await subtitleHistory.isVisible() === enabled &&
      (enabled || await page.locator('.sub-title:visible').count() === 0), 8000);
    const observed = await status(room);
    const subtitleLabel = await label('transcription');
    run.note.subtitleSwitch.push({ enabled, displayMatches: Boolean(matches), subtitleLabel, ...observed });
    run.check(matches && subtitleLabel === (enabled ? '字幕开' : '字幕关'), '字幕开关文案或本机字幕/历史显隐发生回归');
    run.check(observed.http === 200 && observed.summary === true && observed.transcript === true, '字幕开关影响了后台转写或小结');
    await run.screenshot(page, enabled ? 'subtitles-on' : 'subtitles-off', footer);
  }
  if (!candidateDist) return;
  const endpoint = '**/api/insights/minutes/session';
  let pendingLabel;
  await page.route(endpoint, async (route) => {
    const request = route.request();
    if (request.method() !== 'POST' || request.postDataJSON()?.action !== 'stop_summary') return route.fallback();
    pendingLabel = await label('summary');
    await route.fulfill({ status: 500, json: { status: false } });
  });
  try {
    await toggle.click();
    const feedback = await poll(() => panel(page).getByText('暂时无法更新会议纪要，请重试。', { exact: true }).isVisible(), 8000);
    const observed = await status(room);
    const after = await label('summary');
    const subtitleChecked = await subtitles.getAttribute('aria-checked');
    run.note.mockStopFailure = { pendingLabel, after, subtitleChecked, feedback: Boolean(feedback), ...observed };
    run.check(pendingLabel === '会中小结启动' && after === '会中小结启动' && feedback &&
      observed.http === 200 && observed.summary === true && observed.transcript === true && subtitleChecked === 'true',
    '模拟停止失败时，状态和字幕应保持，且应提示重试');
    await run.screenshot(page, 'mock-stop-failure', panel(page));
  } finally {
    await page.unroute(endpoint);
  }
}

const speechSegments = [
  { name: 'round8-early-fire-drill', sentence: '本次会议决定，消防演练安排在星期五下午，所有部门都必须参加。', marker: /消防|演练/ },
  { name: 'round8-mid-purchase', sentence: '会议还决定，采购降噪耳机和鸡腿擀面的团购预算按原计划通过。', marker: /降噪|耳机|擀面/ },
  { name: 'round8-late-battery-todo', sentence: '待办事项一，备用电池由仓库管理员王强负责，在2026年12月31日前送到仓库。', marker: /备用电池|仓库管理员|王强/ },
];

function finalRows(sid) {
  const rows = fixture.dbQuery(`SELECT HEX(body), accepted_seq FROM pnm_meeting_minutes_entries ` +
    `WHERE room_sid='${sid}' AND window_end IS NULL ORDER BY event_at, id;`);
  return rows ? rows.split('\n').map((row) => {
    const [hex, seq] = row.trim().split('\t');
    return { text: Buffer.from(hex, 'hex').toString('utf8').trim(), accepted: Number(seq) > 0 };
  }).filter(({ text }) => /[\p{L}\p{N}]/u.test(text)) : [];
}

// Same controlled archive fixture approach as TC-R7-004: length/time-span coverage
// does not require waiting 24 real minutes, while the tail still comes from real ASR.
function seedLongArchive(sid, count = 320) {
  const now = Date.now();
  for (let start = 0; start < count; start += 40) {
    const values = Array.from({ length: Math.min(40, count - start) }, (_, index) => {
      const position = start + index;
      const at = new Date(now - 24 * 60000 + position * 4000).toISOString().replace('T', ' ').slice(0, -1);
      const body = `归档第${String(position + 1).padStart(4, '0')}条：逐项核对本次合成演练的测试清单。`;
      return `('${sid}','${randomUUID()}','${at}',NULL,'r9fixture','合成发言人','${body}',NULL)`;
    });
    fixture.dbQuery(`INSERT INTO pnm_meeting_minutes_entries ` +
      `(room_sid, entry_key, event_at, window_end, speaker_id, speaker_name, body, accepted_seq) VALUES ${values.join(',')};`);
  }
  return count;
}

function inspectMarkdown(markdown, finals) {
  const lines = markdown.replace(/^\uFEFF/, '').split(/\r?\n/);
  const fields = ['主题', '时间', '参会'].map((name) => lines.findIndex((line) => line.startsWith(`${name}：`)));
  const headings = lines.flatMap((line, index) => /^##\s/.test(line) ? [{ line: line.trimEnd(), index }] : []);
  const expected = ['讨论内容', '讨论要点', '✅ 决议', '📌 待办', '⚠️ 待跟进疑问', '📅 下次会议'].map((name) => `## ${name}：`);
  const rawIndex = headings.findIndex(({ line }) => line === expected[0]);
  const raw = headings[rawIndex];
  const body = raw ? lines.slice(raw.index + 1, headings[rawIndex + 1]?.index).join('\n') : '';
  let offset = 0;
  const unmatched = [];
  for (const [index, entry] of finals.entries()) {
    const found = body.indexOf(entry.text, offset);
    if (found < 0) unmatched.push(index + 1);
    else offset = found + entry.text.length;
  }
  const headingNames = headings.map(({ line }) => line);
  return {
    h1Correct: lines.find((line) => line.trim()) === '# 会议纪要',
    existingSectionsCorrect: headingNames.filter((line) => line !== expected[0]).join('\n') === expected.slice(1).join('\n'),
    discussionSectionCount: headingNames.filter((line) => line === expected[0]).length,
    rawInPosition: rawIndex === 0 && fields[0] > 0 && fields[1] > fields[0] && fields[2] > fields[1] && fields[2] < raw.index && headings[1]?.line === expected[1],
    rawChars: body.trim().length, matchedFinals: finals.length - unmatched.length,
    firstUnmatchedPositions: unmatched.slice(0, 10), lastFinalMatchedInOrder: !unmatched.includes(finals.length),
    headings: headingNames.filter((line) => expected.includes(line)),
  };
}

async function checkGuest(run, room) {
  const reply = await fixture.postSigned('/auth/room/getJoinToken', {
    room_id: room.roomId,
    user_info: { name: '合成参会者', user_id: `r9g${randomUUID().slice(0, 8)}`, is_admin: false },
  });
  const token = reply.json?.token;
  if (!token) {
    run.skip(`普通参会者测试凭据未生成（HTTP ${reply.status}）`);
    return;
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', permissions: ['microphone', 'camera'] });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(`${fixture.webBaseUrl}/?access_token=${encodeURIComponent(token)}`, { waitUntil: 'domcontentloaded' });
    if (!await poll(() => page.locator('#main-footer').isVisible(), 2500)) {
      const enable = page.getByRole('button', { name: /启用麦克风和摄像头/ }).first();
      if (await enable.isVisible()) await enable.click();
      const closer = page.locator('div[role="dialog"]:not(#startupJoinModal) button[aria-label="Close"]').first();
      if (await closer.isVisible()) await closer.click();
      const join = page.getByRole('button', { name: /^(加入|Join)$/ }).first();
      if (await poll(() => join.isVisible(), 6000)) await join.click();
    }
    await page.locator('#main-footer').waitFor({ state: 'visible', timeout: 20000 });
    await openPanel(page);
    const header = panel(page).locator('header').first();
    const controls = await header.locator('button, a, [tabindex], [role="button"]').count();
    const guestApi = await fixture.minutesApi(page, token, 'POST', '/minutes/meeting-summary');
    run.note.guest = { headerControls: controls, http: guestApi.status, forbiddenCode: guestApi.json?.code === 'summary_forbidden' };
    run.check(controls === 0 && guestApi.status === 403 && run.note.guest.forbiddenCode, '普通参会者会中下载权限与既有门禁不符');
    await run.screenshot(page, 'guest-header', header);
  } finally {
    await context.close();
  }
}

async function downloadTranscript(run) {
  const room = await run.room({ speechSegments });
  const { page, sid } = room;
  await openPanel(page);
  const download = downloadButton(page);
  if (!await poll(() => download.isVisible(), 6500)) {
    run.check(false, '房主标题栏没有会中下载入口');
    run.skip('无法检查实际下载的 Markdown');
    return;
  }
  if (!await waitForMinutes(room, ({ transcript }) => transcript === true, run.note)) {
    await run.screenshot(page, 'startup-unverified', panel(page));
    run.skip('本地房间未开启转写，未验证文件内容');
    return;
  }
  run.note.seededArchiveRows = seedLongArchive(sid);
  run.note.speechStages = [];
  for (const [index, segment] of speechSegments.entries()) {
    const before = finalRows(sid).length;
    await page.evaluate((i) => {
      window.__setSyntheticAudioPaused(false);
      return window.__playSyntheticSpeechSegment(i);
    }, index);
    const matched = await poll(() => finalRows(sid).slice(before).some(({ text, accepted }) => accepted && segment.marker.test(text)), 45000, 1500);
    run.note.speechStages.push({ stage: index + 1, accepted: Boolean(matched) });
    if (!matched) {
      await run.screenshot(page, 'speech-unverified', panel(page));
      run.skip(`第 ${index + 1} 段合成语音未取得已接纳 final，长会议完整性未验证`);
      return;
    }
    await sleep(2200);
  }
  await page.evaluate(() => window.__setSyntheticAudioPaused(true));
  await sleep(3500);
  const finals = finalRows(sid);
  run.note.snapshot = {
    readBeforeClickAt: new Date().toISOString(), count: finals.length,
    realAccepted: finals.filter(({ accepted }) => accepted).length,
    lastIsRealTail: Boolean(finals.at(-1)?.accepted && speechSegments.at(-1).marker.test(finals.at(-1).text)),
  };
  if (!run.note.snapshot.lastIsRealTail) run.skip('快照最后一条未命中合成尾段，尾部覆盖前提未验证');
  const response = page.waitForResponse((res) => new URL(res.url()).pathname === summaryPath && res.request().method() === 'POST', { timeout: 90000 }).catch(() => null);
  const file = page.waitForEvent('download', { timeout: 90000 }).catch(() => null);
  await download.click();
  const reply = await response;
  run.note.downloadHttp = reply?.status() ?? null;
  const artifact = reply?.status() === 200 ? await file : null;
  if (!artifact) {
    run.check(false, '点击后未成功下载 Markdown');
    run.skip('未取得下载文件，无法核对正文');
  } else {
    try {
      const markdown = await readFile(await artifact.path(), 'utf8');
      const result = inspectMarkdown(markdown, finals);
      run.note.document = { ...result, bytes: Buffer.byteLength(markdown), markdownExtension: /\.md$/i.test(artifact.suggestedFilename()) };
      run.check(run.note.document.markdownExtension && result.h1Correct && result.existingSectionsCorrect, '下载文件格式、一级标题或既有章节发生回归');
      run.check(result.discussionSectionCount === 1 && result.rawInPosition, '缺少唯一的「## 讨论内容：」，或它不在参会字段之后、讨论要点之前');
      run.check(result.matchedFinals === finals.length, `讨论内容未按顺序完整保留定稿：匹配 ${result.matchedFinals}/${finals.length}，包含末条=${result.lastFinalMatchedInOrder}`);
    } finally {
      await artifact.delete();
    }
  }
  await run.screenshot(page, 'host-panel', panel(page));
  await checkGuest(run, room);
}

await mkdir(outDir, { recursive: true });
const results = [];
let unavailable;
try {
  fixture = await import('./verify-meeting-minutes-panel.mjs');
  const url = new URL(fixture.webBaseUrl);
  const addresses = await lookup(url.hostname.replace(/^\[|\]$/g, ''), { all: true });
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !addresses.length || !addresses.every(({ address }) => address.startsWith('127.') || address === '::1')) {
    throw new Error('需要回环 HTTPS 入口');
  }
  const checks = await Promise.all([new URL('/healthCheck', url), 'http://127.0.0.1:18080/healthCheck']
    .map((endpoint) => fetch(endpoint, { redirect: 'error', signal: AbortSignal.timeout(5000) })));
  if (!checks.every((response) => response.ok) || fixture.dbQuery('SELECT 1;') !== '1') throw new Error('本地健康检查未通过');
  const require = createRequire(new URL('../../tools/e2e/package.json', import.meta.url));
  browser = await require('playwright').chromium.launch({ headless: true, args: [
    '--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  ] });
} catch {
  unavailable = '本地 deploy/dev 回环入口、Docker 数据库、HTTPS/API 健康检查或 Chromium 启动条件未满足';
}

let cleanup;
try {
  for (const [id, [name, test]] of cases) {
    if (selected && selected !== id) continue;
    const evidence = {};
    const failures = [];
    const unverified = [];
    const screenshots = [];
    let hostPage;
    const run = {
      note: evidence,
      check(value, message) { if (!value) failures.push(message); },
      skip(message) { unverified.push(message); },
      async room(opts) {
        evidence.stage = '创建并加入独立测试房';
        const suffix = randomUUID().slice(0, 8);
        const servedEntries = new Set();
        const room = await fixture.createHostMeetingWithSpeech(browser, suffix, id.toLowerCase(), candidateDist ? {
          ...opts, configureContext: (context) => configureCandidate(context, servedEntries),
        } : opts);
        hostPage = room.page;
        evidence.stage = '测试房已加入';
        if (!/^\d{6,12}$/.test(room.roomId)) throw new Error('非预期测试房 ID');
        const sid = fixture.dbQuery(`SELECT sid FROM pnm_room_info WHERE roomId='${room.roomId}' ORDER BY id DESC LIMIT 1;`);
        if (!/^[a-f0-9-]{36}$/i.test(sid)) throw new Error('测试房归档标识不可用');
        testSids.add(sid);
        if (candidateDist) {
          evidence.candidateEntries = [...servedEntries];
          run.check(servedEntries.has('index.html') && evidence.candidateEntries.some((entry) => entry.startsWith('/assets/js/index.')),
            '浏览器未确认载入候选会议入口');
        }
        room.page.setDefaultTimeout(8000);
        return { ...room, sid };
      },
      async screenshot(page, label, target) {
        const filename = `${id}-${label}.png`;
        const mask = [page.locator('#main-header, input[type="password"], #reg-code, [data-minutes-transcript]')];
        await target.screenshot({ path: path.join(outDir, filename), timeout: 5000, mask, maskColor: '#262626' });
        screenshots.push(filename);
      },
    };
    if (unavailable) run.skip(unavailable);
    else {
      try { await test(run); }
      catch (error) {
        evidence.error = error.name;
        run.skip('测试夹具或浏览器未完成剩余断言（参见最后阶段与截图）');
        if (hostPage && !hostPage.isClosed() && await panel(hostPage).isVisible().catch(() => false)) {
          await run.screenshot(hostPage, 'interrupted', panel(hostPage)).catch(() => {});
        }
      }
    }
    const result = failures.length ? 'fail' : unverified.length ? 'unverified' : 'pass';
    results.push({ id, name, status: result, failures, unverified, evidence, screenshots });
    console.log(`[${result.toUpperCase()}] ${id} ${[...failures, ...unverified].join('；') || '符合预期'}`);
  }
} finally {
  if (browser) {
    try {
      await browser.close();
      cleanup = await fixture.cleanupAll();
      for (const sid of testSids) {
        fixture.dbQuery(`DELETE FROM pnm_meeting_minutes_entries WHERE room_sid='${sid}';`);
        fixture.dbQuery(`DELETE FROM pnm_meeting_minutes WHERE room_sid='${sid}';`);
      }
      const inTestRooms = [...testSids].map((sid) => `'${sid}'`).join(',');
      if (inTestRooms) {
        cleanup.leftoverTestEntries = Number(fixture.dbQuery(`SELECT COUNT(*) FROM pnm_meeting_minutes_entries WHERE room_sid IN (${inTestRooms});`));
        cleanup.leftoverTestDocuments = Number(fixture.dbQuery(`SELECT COUNT(*) FROM pnm_meeting_minutes WHERE room_sid IN (${inTestRooms});`));
      }
    } catch { cleanup = { error: '测试房清理核对失败' }; }
  }
}
const counts = Object.fromEntries(['pass', 'fail', 'unverified'].map((key) => [key, results.filter((result) => result.status === key).length]));
const exitCode = counts.fail || Object.values(cleanup ?? {}).some(Boolean) ? 1 : counts.unverified ? 2 : 0;
await writeFile(path.join(outDir, 'round9-results.json'), `${JSON.stringify({ generatedAt: new Date().toISOString(), counts, exitCode, cleanup, results }, null, 2)}\n`);
console.log(`通过 ${counts.pass}，失败 ${counts.fail}，未验证 ${counts.unverified}；证据：${outDir}`);
process.exitCode = exitCode;
