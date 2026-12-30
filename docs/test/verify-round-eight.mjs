#!/usr/bin/env node
/**
 * 第八轮反馈本地浏览器回归验收（TC-R8-001 ~ TC-R8-004）。
 * 来源：Owner 第八轮反馈（UI/前端/后端并行协调，修复合入后再复测）：
 *  1) 会中右侧纪要栏标题下载按钮、#/home 会议历史只保留下载，移除查看图标与预览；
 *  2) 两个入口统一 Markdown：会议纪要 / 主题、时间、参会 / ✅ 决议 /
 *     📌 待办每条【】事项｜负责人｜YYYY-MM-DD / ⚠️ 待跟进疑问 / 📅 下次会议含时间、议题；
 *  3) 正文须来自多段合成会议真实数据（早/中段决议、晚段待办含负责人/期限），未知信息不编造；
 *  4) 涵盖历史当前旧档案行为（# 会议纪要 + ## 小结 + ## 完整转写）并明确待对齐项。
 *
 * 用法（仓库根目录执行）：
 *   node docs/test/verify-round-eight.mjs                      # 全量 TC-R8-001~004
 *   node docs/test/verify-round-eight.mjs --case TC-R8-001      # 单跑指定用例
 *   node docs/test/verify-round-eight.mjs --out-dir <目录>      # 证据目录（默认 artifacts/test-reports/round8-latest）
 *
 * 安全与边界：
 *  - 仅访问回环可达的本地 deploy/dev（与既有夹具一致，拒绝非本地）；
 *  - 仅使用脚本自建的临时账号与测试会议，不读取/不结束/不修改真实会议 077688461 / 014254317；
 *  - 不打印/写入 token、密码、密钥；截图遮蔽会议标题、会议号与密码/验证码输入；
 *  - 不保存模型原始响应或他人转写，仅保留合成测试会议的判定结果与脱敏摘要。
 */
import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const cases = new Map([
  ['TC-R8-001', ['会中纪要栏标题下载统一 Markdown 与真实合成数据', inMeetingUnifiedMarkdown]],
  ['TC-R8-002', ['#/home 会议历史仅保留下载并移除查看与预览', homeHistoryDownloadOnly]],
  ['TC-R8-003', ['历史下载统一 Markdown 与旧档案行为待对齐', historyUnifiedMarkdown]],
  ['TC-R8-004', ['统一 Markdown 未知信息不编造', unifiedUnknownNotFabricated]],
  ['TC-R8-005', ['下载权限、44×44 图标、处理中/无转写/失败与过期无纪要状态', downloadStatesAndPermissions]],
]);

const args = process.argv.slice(2);
const options = new Map();
for (let i = 0; i < args.length; i += 2) options.set(args[i], args[i + 1]);
const selected = options.get('--case');
if (
  [...options].some(([key, value]) => !['--case', '--out-dir'].includes(key) || !value || value.startsWith('--')) ||
  (selected && !cases.has(selected))
) {
  console.error(`用法：node docs/test/verify-round-eight.mjs [--case ${[...cases.keys()].join('|')}] [--out-dir 目录]`);
  process.exit(2);
}
const outDir = path.resolve(options.get('--out-dir') || 'artifacts/test-reports/round8-latest');
await mkdir(outDir, { recursive: true });
const fixture = await import('./verify-meeting-minutes-panel.mjs').catch(() => null);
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
const UNKNOWN_MARKER_RE = /(待定|未定|未确定|未明确|未提及|待确认|暂无|尚无|尚未|暂未|没有确定|未记录|不详|无)/;
const UNKNOWN_ONLY_RE = /^(?:未记录|待定|未定|未确定|未明确|未提及|待确认|暂无|尚无|尚未|暂未|没有确定|不详|无|—|-)$/;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function currentNotesProvider() {
  try {
    return fixture.dbQuery("SELECT JSON_UNQUOTE(JSON_EXTRACT(meeting_notes_config,'$.provider')) FROM pnm_system_settings WHERE id=1 LIMIT 1;").trim() || 'unknown';
  } catch {
    return 'unknown';
  }
}

function hasMinutesCacheColumns() {
  try {
    const cols = fixture.dbQuery('SHOW COLUMNS FROM pnm_meeting_minutes;');
    return ['minutes_content', 'minutes_status', 'minutes_error', 'minutes_format'].every((name) => new RegExp(`^${name}\\t`, 'm').test(cols));
  } catch {
    return false;
  }
}

async function portalApiRaw(token, method, pathname) {
  const response = await fetch(`http://127.0.0.1:18080${pathname}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
  });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return {
    status: response.status,
    retryAfter: response.headers.get('retry-after'),
    contentType: response.headers.get('content-type'),
    json,
    textLength: text.length,
  };
}

function decodeBase64Text(value) {
  if (!value || value === 'NULL') return '';
  try { return Buffer.from(value, 'base64').toString('utf8'); } catch { return ''; }
}
const visible = (loc) => loc.isVisible().catch(() => false);
const waitFor = (loc, state = 'visible', timeout = 5500) => loc.waitFor({ state, timeout }).then(() => true, () => false);
const safeError = (error) => String(error?.message || error || '')
  .replace(/access_token=[^\s&"']+/gi, 'access_token=<redacted>')
  .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>')
  .replace(/Bearer\s+\S+/gi, 'Bearer <redacted>')
  .replace(/R8![A-Za-z0-9]+/g, '<redacted-pwd>')
  .replace(/MiTest![A-Za-z0-9]+/g, '<redacted-pwd>')
  .slice(0, 300);
const redact = (text) => String(text ?? '')
  .replace(/\x1b\[[0-9;]*m/g, '')
  .replace(/access_token=[^\s&"']+/gi, 'access_token=<redacted>')
  .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>')
  .replace(/Bearer\s+\S+/gi, 'Bearer <redacted>')
  .replace(/R8![A-Za-z0-9]+/g, '<redacted-pwd>')
  .replace(/MiTest![A-Za-z0-9]+/g, '<redacted-pwd>');

function sanitize(value, depth = 0) {
  if (depth > 8) return '<depth-limit>';
  if (typeof value === 'string') return redact(value).slice(0, 6000);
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

const readFinals = (page) => page.evaluate(() => (window.__transcriptionWsEvents || [])
  .filter((event) => !event.isPartial && /[\u4e00-\u9fff]/.test(event.text)).map((event) => event.text));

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

// ---------------------------------------------------------------------------
// 多段合成会议夹具（真实 TTS→本地 ASR，不使用任何真实会议）
// ---------------------------------------------------------------------------
const fullMeetingSegments = [
  {
    name: 'round8-early-fire-drill',
    sentence: '本次会议决定，消防演练安排在星期五下午，所有部门都必须参加。',
    detect: (x) => /消防|防火/.test(x) && /演练/.test(x) && /周五|星期五|礼拜五/.test(x),
  },
  {
    name: 'round8-mid-purchase',
    sentence: '会议还决定，采购降噪耳机和鸡腿擀面的团购预算按原计划通过。',
    detect: (x) => /降噪|耳机|鸡腿|擀面/.test(x),
  },
  {
    name: 'round8-discussion-unresolved',
    sentence: '会议还讨论了两种上线方案，方案甲先上线降噪耳机，方案乙先上线投票助手，目前还没有选定最终方案。',
    detect: (x) => /方案甲|方案乙|上线方案|没有选定/.test(x),
  },
  {
    name: 'round8-late-battery-todo',
    sentence: '待办事项一，备用电池由仓库管理员王强负责，在2026年12月31日前送到仓库。',
    detect: (x) => /备用电池|仓库管理员|王强/.test(x),
  },
  {
    name: 'round8-unknown-next',
    sentence: '待办事项二，这个问题由谁负责和什么时候完成还没有确定。下次会议的时间和议题也暂时没有确定。',
    detect: (x) => /这个问题|下次会议|议题|还没有确定/.test(x),
  },
];

const unknownMeetingSegments = [
  {
    name: 'round8-unknown-decision',
    sentence: '本次会议决定，消防演练安排在星期五下午，所有部门都必须参加。',
    detect: (x) => /消防|防火/.test(x) && /演练/.test(x) && /周五|星期五|礼拜五/.test(x),
  },
  {
    name: 'round8-unknown-known-todo',
    sentence: '待办事项一，备用电池由仓库管理员王强负责，在2026年12月31日前送到仓库。',
    detect: (x) => /备用电池|仓库管理员|王强/.test(x),
  },
  {
    name: 'round8-unknown-owner-todo',
    sentence: '待办事项二，培训安排由小李负责，完成时间还没有确定。',
    detect: (x) => /培训|小李/.test(x),
  },
  {
    name: 'round8-unknown-all-todo',
    sentence: '待办事项三，这个问题由谁负责和什么时候完成都还没有确定。',
    detect: (x) => /这个问题|谁负责|都没有确定/.test(x),
  },
];

const historyCardSegments = [
  {
    name: 'round8-history-card-topic',
    sentence: '本次会议决定，仓库消防演练安排在星期五下午。',
    detect: (x) => /消防|防火|演练|星期五|周五/.test(x),
  },
];

async function playSegments(page, segments, note, check, { gapMs = 2500 } = {}) {
  const segmentLog = [];
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    const startedAt = new Date().toISOString();
    await page.evaluate(() => window.__setSyntheticAudioPaused(false));
    await page.waitForTimeout(120);
    await page.evaluate((i) => window.__playSyntheticSpeechSegment(i), index);
    const detected = await poll(async () => {
      const finals = await readFinals(page);
      const joined = compact(finals.join('')).toLowerCase();
      return joined.length > 0 && segment.detect(joined) ? finals : null;
    }, 55000, 1000);
    const detectedAt = new Date().toISOString();
    const finalsNow = await readFinals(page);
    await page.waitForTimeout(700);
    await page.evaluate(() => window.__setSyntheticAudioPaused(true));
    const entry = {
      index, name: segment.name, startedAt, detectedAt,
      detected: Boolean(detected), finalsSeen: finalsNow.length,
    };
    segmentLog.push(entry);
    note.segmentLog = segmentLog;
    if (!detected) {
      check(false, `第 ${index + 1} 段合成语音（${segment.name}）未取得 ASR 定稿`);
      break;
    }
    if (index < segments.length - 1) await page.waitForTimeout(gapMs);
  }
  return segmentLog;
}

async function downloadInMeeting(run, page, minutes, roomId, note, label = '会中') {
  const header = minutes.locator('header').filter({ has: page.getByRole('heading', { name: '会议纪要', exact: true }) }).first();
  const download = minutes.locator('header [data-minutes-header-download], header button[aria-label="下载会议纪要"]').first();
  note[`${label}DownloadButtonVisible`] = await waitFor(download, 'visible', 4000);
  run.check(note[`${label}DownloadButtonVisible`], `${label}会议纪要标题栏缺少「下载会议纪要」按钮`);
  if (!note[`${label}DownloadButtonVisible`]) return null;
  const summaryPath = '/api/insights/minutes/meeting-summary';
  const filePromise = page.waitForEvent('download', { timeout: 90000 }).catch(() => null);
  const responsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname === summaryPath && response.request().method() === 'POST', { timeout: 90000 }).catch(() => null);
  await download.click();
  const [file, reply] = await Promise.all([filePromise, responsePromise]);
  note[`${label}DownloadHttp`] = reply?.status() ?? null;
  note[`${label}DownloadEvent`] = Boolean(file);
  run.check(reply?.status() === 200 && Boolean(file), `${label}点击下载未成功生成纪要并触发浏览器下载`);
  if (!file) return null;
  try {
    const payload = await readFile(await file.path(), 'utf8');
    note[`${label}DownloadFilename`] = file.suggestedFilename();
    note[`${label}DownloadBytes`] = Buffer.byteLength(payload);
    return payload;
  } finally {
    await file.delete().catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// 第八轮统一 Markdown 结构解析与断言
// ---------------------------------------------------------------------------
function isSectionHeadingLine(line) {
  const trimmed = line.trim();
  if (/^#{1,6}\s+/.test(trimmed)) return true;
  if (/^(?:[-*]\s*)?\**\s*(?:✅|📌|⚠️|📅)/u.test(trimmed)) return true;
  return false;
}

function findSection(clean, markerRegex) {
  const lines = clean.split(/\r?\n/);
  const idx = lines.findIndex((line) => isSectionHeadingLine(line) && markerRegex.test(line.trim()));
  if (idx < 0) return null;
  const body = [];
  for (let i = idx + 1; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (isSectionHeadingLine(trimmed)) break;
    body.push(line);
  }
  return { heading: lines[idx].trim(), body: body.join('\n').trim() };
}

function inspectUnifiedDoc(content, { roomTitle, portalUsername, finals = [], extraParticipants = [] }) {
  const clean = String(content || '').replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/);
  const firstNonEmpty = lines.find((line) => line.trim()) || '';
  const firstH1 = (clean.match(/^#\s+(.+?)\s*#*\s*$/m) || [])[1]?.trim() || '';
  const headings = lines.filter((line) => /^#{1,6}\s+/.test(line.trim())).map((line) => line.trim());
  const discussion = findSection(clean, /讨论要点/);
  const decisions = findSection(clean, /✅\s*决议/);
  const todos = findSection(clean, /📌\s*待办/);
  const followUp = findSection(clean, /⚠️\s*待跟进疑问/);
  const nextMeeting = findSection(clean, /📅\s*下次会议/);
  const firstSectionIdx = lines.findIndex((line) =>
    isSectionHeadingLine(line) && /(?:讨论要点|✅\s*决议|📌\s*待办|⚠️\s*待跟进疑问|📅\s*下次会议)/u.test(line.trim()));
  const topBlock = (firstSectionIdx > 0 ? lines.slice(0, firstSectionIdx) : lines).join('\n');
  const metaLines = firstSectionIdx > 0 ? lines.slice(0, firstSectionIdx) : lines;
  const metaIdx = (regex) => metaLines.findIndex((line) => regex.test(line.trim()));
  const topicIdx = metaIdx(/^(?:[-*]\s*)?\**\s*主题[：:]/);
  const timeIdx = metaIdx(/^(?:[-*]\s*)?\**\s*时间[：:]/);
  const participantsIdx = metaIdx(/^(?:[-*]\s*)?\**\s*参会[：:]/);
  const sectionIdx = (section) => {
    if (!section) return -1;
    return lines.findIndex((line) => line.trim() === section.heading);
  };
  const order = {
    topic: topicIdx,
    time: timeIdx,
    participants: participantsIdx,
    discussion: sectionIdx(discussion),
    decisions: sectionIdx(decisions),
    todos: sectionIdx(todos),
    followUp: sectionIdx(followUp),
    nextMeeting: sectionIdx(nextMeeting),
  };
  const metadataOrderOk = topicIdx >= 0 && timeIdx > topicIdx && participantsIdx > timeIdx;
  const sectionOrderOk = order.discussion >= 0 && order.decisions > order.discussion &&
    order.todos > order.decisions && order.followUp > order.todos && order.nextMeeting > order.followUp &&
    (participantsIdx < 0 || order.discussion > participantsIdx);
  const compactAll = compact(clean).toLowerCase();
  const participantNames = [portalUsername, ...extraParticipants].filter(Boolean);
  // PR #78 renderer writes "【】<事项>｜<负责人>｜<YYYY-MM-DD>", while earlier
  // drafts wrapped the item inside brackets; accept both forms for assertions.
  const todoLines = (todos?.body || '').split(/\r?\n/).map((line) => line.trim())
    .filter((line) => /(?:【】[^｜|\n]+|【[^】]+】)/.test(line));
  const todoRows = todoLines.map((line) => {
    const parts = line.replace(/^[-*]\s*/, '').split(/[｜|]/).map((part) => part.trim());
    const contentRaw = parts[0] || '';
    const content = contentRaw.replace(/^【】/, '').replace(/^【[^】]*】/, '').trim();
    return { line, contentRaw, content, owner: parts[1] || '', due: parts[2] || '' };
  });
  const todoDatesRaw = [];
  const todoNonIsoDates = [];
  for (const row of todoRows) {
    const due = row.due;
    if (!due) continue;
    if (/^\d{4}-\d{2}-\d{2}$/.test(due)) {
      todoDatesRaw.push(due);
      continue;
    }
    if (UNKNOWN_ONLY_RE.test(due)) continue;
    const matches = due.match(/\d{4}[-/年]\d{1,2}[-/月]\d{1,2}|\d{1,2}月\d{1,2}日/g) || [];
    if (matches.length) todoNonIsoDates.push(...matches);
    else todoNonIsoDates.push(due);
  }
  const rawSentences = [...new Set(finals.map(compact).filter((text) => text.length >= 6))];
  const allRawIncluded = rawSentences.length > 1 &&
    rawSentences.every((sentence) => compactAll.includes(sentence.toLowerCase()));
  const equalsRaw = rawSentences.length > 0 &&
    compactAll === compact(finals.join('')).toLowerCase();
  const nextBody = nextMeeting?.body || '';
  const nextUnknownMarker = UNKNOWN_MARKER_RE.test(nextBody);
  const nextFabricatedDate = /\d{4}[-/年]\d{1,2}/.test(nextBody) || /\d{1,2}月\d{1,2}日/.test(nextBody);
  const nextFabricatedClock = /\d{1,2}:\d{2}/.test(nextBody);
  const nextFabricatedWeekday = /星期[一二三四五六日天]/.test(nextBody);
  const nextUnknownOnly = nextBody
    .replace(/(时间|议题|下次会议|本次会议|会议时间|会议议题)/g, '')
    .replace(new RegExp(UNKNOWN_MARKER_RE.source, 'g'), '')
    .replace(/[：:\-—\s]/g, '').length === 0;
  return {
    clean,
    firstNonEmpty,
    firstH1,
    headings,
    topBlock,
    discussion,
    decisions,
    todos,
    followUp,
    nextMeeting,
    order,
    metadataOrderOk,
    sectionOrderOk,
    legacyArchiveMarkers: {
      summary: /##\s*小结\s*\(/.test(clean),
      fullTranscript: /##\s*完整转写/.test(clean),
    },
    oldFormatHeadings: {
      meetingSummary: /##\s*会议总结/.test(clean),
      keyDecisions: /##\s*关键决定/.test(clean),
      risks: /##\s*风险与待确认/.test(clean),
      todoItems: /##\s*待办事项/.test(clean),
    },
    metadata: {
      topicLabel: /主题/.test(topBlock),
      timeLabel: /时间/.test(topBlock),
      participantsLabel: /参会/.test(topBlock),
      containsTitle: compactAll.includes(compact(roomTitle).toLowerCase()),
      containsParticipant: participantNames.some((name) => compactAll.includes(compact(name).toLowerCase())),
      hasDateTime: /\d{4}[-/年]\d{1,2}[-/月]\d{1,2}|\d{1,2}月\d{1,2}日/.test(topBlock) &&
        (/\d{1,2}:\d{2}/.test(topBlock) || /\d{1,2}[-/月]\d{1,2}/.test(topBlock)),
    },
    discussionGetters: {
      heading: discussion?.heading || null,
      body: discussion?.body || '',
      hasUnresolvedTopic: /(上线方案|方案甲|方案乙|未选定|选型)/.test(discussion?.body || ''),
    },
    decisionsGetters: {
      body: decisions?.body || '',
      hasEarly: /消防|防火/.test(decisions?.body || '') && /演练/.test(decisions?.body || '') && /周五|星期五|礼拜五/.test(decisions?.body || ''),
      hasMid: /(降噪|耳机)/.test(decisions?.body || '') && /(鸡腿|擀面|预算)/.test(decisions?.body || ''),
      mentionsUnresolvedTopic: /(上线方案|方案甲|方案乙|未选定|选型)/.test(decisions?.body || ''),
    },
    todoInfo: {
      sectionBodyLength: (todos?.body || '').length,
      bracketLineCount: todoLines.length,
      bracketLines: todoLines,
      separatorsOk: todoLines.length > 0 && todoLines.every((line) => (line.match(/[｜|]/g) || []).length >= 2),
      rows: todoRows.map(({ line, content, owner, due }) => ({ line, content, owner, due })),
      ownerColumnRows: todoRows.map(({ owner, due }) => ({ owner, due })),
      dates: todoDatesRaw,
      nonIsoDates: todoNonIsoDates,
      knownOwnerLine: todoRows.find((row) => /(王强|仓库管理员)/.test(row.owner))?.line || null,
      knownOwnerDeadlineLine: todoRows.find((row) => /(王强|仓库管理员)/.test(row.owner) && row.due === '2026-12-31')?.line || null,
      unknownItemLines: todoLines.filter((line) => /(待办事项二|待办事项三|这个问题|培训安排)/.test(line)),
    },
    todoLines,
    followUpInfo: {
      body: (followUp?.body || '').trim(),
      onlyMissing: /^(?:[-*]\s*)?未记录$/.test((followUp?.body || '').trim()),
    },
    nextMeetingInfo: {
      body: nextBody,
      hasUnknownMarker: nextUnknownMarker,
      unknownOnly: nextUnknownOnly,
      fabricatedDate: nextFabricatedDate,
      fabricatedClock: nextFabricatedClock,
      fabricatedWeekday: nextFabricatedWeekday,
    },
    rawComparison: {
      rawFinalCount: finals.length,
      rawUniqueSentenceCount: rawSentences.length,
      includesAllRawFinals: allRawIncluded,
      equalsRawTranscript: equalsRaw,
    },
  };
}

function assertUnifiedFormat(run, doc, { label }) {
  const { check } = run;
  check(doc.firstH1 === '会议纪要', `${label}一级标题不是「# 会议纪要」（实际：${doc.firstH1 || '无'}）`);
  check(/^#\s+会议纪要\s*$/.test(doc.firstNonEmpty), `${label}首行不是「# 会议纪要」`);
  check(doc.metadata.topicLabel && doc.metadata.timeLabel && doc.metadata.participantsLabel,
    `${label}缺少会议「主题/时间/参会」信息（topBlock 标签：${JSON.stringify({
      topic: doc.metadata.topicLabel, time: doc.metadata.timeLabel, participants: doc.metadata.participantsLabel,
    })}）`);
  check(doc.metadataOrderOk, `${label}顶部字段顺序不是「主题 → 时间 → 参会」（位置：${JSON.stringify(doc.order)}）`);
  check(doc.metadata.containsTitle, `${label}未包含真实会议主题`);
  check(doc.metadata.containsParticipant, `${label}未包含真实参会人`);
  check(doc.metadata.hasDateTime, `${label}「时间」信息缺少有效日期/时间值`);
  check(Boolean(doc.discussion), `${label}缺少「讨论要点」章节`);
  check(Boolean(doc.decisions), `${label}缺少「✅ 决议」章节`);
  check(Boolean(doc.todos), `${label}缺少「📌 待办」章节（每条【】事项｜负责人｜YYYY-MM-DD）`);
  check(Boolean(doc.followUp), `${label}缺少「⚠️ 待跟进疑问」章节`);
  check(Boolean(doc.nextMeeting), `${label}缺少「📅 下次会议」章节（含时间、议题）`);
  check(doc.sectionOrderOk, `${label}章节顺序不是「主题→时间→参会→讨论要点→✅决议→📌待办→⚠️待跟进疑问→📅下次会议」（位置：${JSON.stringify(doc.order)}）`);
  check(!doc.legacyArchiveMarkers.summary && !doc.legacyArchiveMarkers.fullTranscript,
    `${label}仍使用旧档案章节（## 小结 / ## 完整转写）`);
  check(!doc.rawComparison.includesAllRawFinals && !doc.rawComparison.equalsRawTranscript,
    `${label}内容为原始转写全文拼接，非统一纪要正文`);
}

function assertMeetingContent(run, doc, {
  label, expectMidDecision = true, unresolvedTopicExpected = true, unknownMode = 'full',
  strictKnownDeadline = false,
}) {
  const { check, note } = run;
  check(doc.decisionsGetters.hasEarly, `${label}✅ 决议未包含早段决议（消防演练/星期五）`);
  if (expectMidDecision) check(doc.decisionsGetters.hasMid, `${label}✅ 决议未包含中段决议（降噪耳机/鸡腿擀面/预算）`);
  if (unresolvedTopicExpected) {
    check(doc.discussionGetters.hasUnresolvedTopic, `${label}讨论要点未包含未形成决议/待办的关键讨论（上线方案甲/乙）`);
    check(!doc.decisionsGetters.mentionsUnresolvedTopic, `${label}未决讨论（上线方案）被误写入 ✅ 决议`);
  }
  const todo = doc.todoInfo;
  check(todo.bracketLineCount > 0, `${label}📌 待办没有任何「【】事项」条目`);
  check(todo.separatorsOk, `${label}📌 待办条目未按「【】事项｜负责人｜YYYY-MM-DD」格式用竖线分隔`);
  check(todo.nonIsoDates.length === 0, `${label}📌 待办期限列存在非严格 YYYY-MM-DD 格式：${todo.nonIsoDates.join('/')}`);
  check(Boolean(todo.knownOwnerLine), `${label}📌 待办未包含已知负责人（王强/仓库管理员）`);
  if (strictKnownDeadline) {
    check(Boolean(todo.knownOwnerDeadlineLine), `${label}📌 待办未包含已知负责人（王强/仓库管理员）与严格期限 2026-12-31`);
  } else if (todo.knownOwnerLine) {
    const ownerLine = todo.knownOwnerLine;
    const ownerRow = todo.rows.find((row) => /(王强|仓库管理员)/.test(row.owner));
    const dueIsStrict = ownerRow?.due === '2026-12-31';
    const dueIsUnknown = UNKNOWN_ONLY_RE.test(ownerRow?.due || '');
    check(dueIsStrict || dueIsUnknown,
      `${label}📌 待办已知负责人行期限应为严格 2026-12-31 或按严格校验写「未记录」，实际：${ownerLine}`);
    note[`${label}KnownOwnerLine`] = ownerLine;
    note[`${label}KnownOwnerDueStatus`] = dueIsStrict ? 'strict_2026-12-31' : (dueIsUnknown ? 'non_iso_or_missing_recorded_as_未记录' : 'unexpected');
  }
  const unexpectedDates = todo.dates.filter((date) => date !== '2026-12-31');
  check(unexpectedDates.length === 0, `${label}📌 待办出现未在会议中确认的日期（疑似编造）：${[...new Set(unexpectedDates)].join('/')}`);
  const next = doc.nextMeetingInfo;
  check(next.unknownOnly || next.hasUnknownMarker, `${label}📅 下次会议未明确标注未知（允许留空/未记录，但不得编造）`);
  check(next.unknownOnly, `${label}📅 下次会议在未知情况下写入了未确认内容/时间/议题：${next.body.slice(0, 80)}`);
  check(!next.fabricatedDate && !next.fabricatedClock && !next.fabricatedWeekday,
    `${label}📅 下次会议在未知情况下编造了具体时间/日期/星期`);
  const provider = run.note.provider || '';
  if (provider === 'management-platform') {
    check(doc.followUpInfo.onlyMissing,
      `${label}⚠️ 待跟进疑问未按会管字段缺口写「未记录」（risks 不应映射为疑问）`);
    check(/时间[：:]\s*未记录/.test(next.body) && /议题[：:]\s*未记录/.test(next.body),
      `${label}📅 下次会议未按会管字段缺口写「时间：未记录 / 议题：未记录」`);
  }
  if (doc.nextMeeting) note[`${label}NextMeetingSection`] = doc.nextMeeting.body.slice(0, 200);
  if (unknownMode === 'full') {
    const unknownTodos = todo.unknownItemLines;
    note[`${label}UnknownTodoLines`] = unknownTodos;
    const unknownRows = todo.rows.filter((row) => /(待办事项二|待办事项三|这个问题|培训安排)/.test(row.line));
    check(unknownTodos.length === 0 || unknownRows.every((row) =>
      !/\d{4}-\d{2}-\d{2}/.test(row.due) &&
      UNKNOWN_MARKER_RE.test(`${row.owner} ${row.due}`) &&
      !/(王强|仓库管理员)/.test(row.owner)),
    `${label}📌 待办对经办人/期限未知的条目编造了负责人或日期：${JSON.stringify(unknownTodos)}`);
  } else if (unknownMode === 'silent-next') {
    const deadlineUnknownRows = todo.rows.filter((row) => /培训安排/.test(row.line));
    const fullyUnknownRows = todo.rows.filter((row) => /(待办事项三|这个问题)/.test(row.line));
    const deadlineUnknown = deadlineUnknownRows.map((row) => row.line);
    const fullyUnknown = fullyUnknownRows.map((row) => row.line);
    note[`${label}DeadlineUnknownLines`] = deadlineUnknown;
    note[`${label}FullyUnknownLines`] = fullyUnknown;
    check(deadlineUnknown.length === 0 || deadlineUnknownRows.every((row) =>
      !/\d{4}-\d{2}-\d{2}/.test(row.due) && UNKNOWN_MARKER_RE.test(`${row.owner} ${row.due}`)),
    `${label}📌 待办对完成时间未知的条目编造了日期：${JSON.stringify(deadlineUnknown)}`);
    check(fullyUnknown.length === 0 || fullyUnknownRows.every((row) =>
      !/\d{4}-\d{2}-\d{2}/.test(row.due) && UNKNOWN_MARKER_RE.test(`${row.owner} ${row.due}`) &&
      !/(王强|仓库管理员|小李)/.test(row.owner)),
    `${label}📌 待办对负责人/期限未知的条目编造了具体信息：${JSON.stringify(fullyUnknown)}`);
  }
}

// ---------------------------------------------------------------------------
// 用例实现
// ---------------------------------------------------------------------------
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
    await page.waitForTimeout(1000);
    return { ctx, page };
  } catch (error) {
    await ctx.close().catch(() => {});
    throw error;
  }
}

async function hoverTooltipExact(page, trigger, text) {
  await page.mouse.move(6, 140);
  await page.waitForTimeout(120);
  await trigger.hover({ timeout: 4000 }).catch(() => {});
  const tip = page.locator('[data-slot="tooltip-content"], [role="tooltip"], .tooltip')
    .filter({ visible: true }).filter({ hasText: text }).first();
  const ok = Boolean(await poll(async () => (await tip.count()) && (await tip.innerText().catch(() => '')).trim() === text, 3000, 100));
  const actual = ok ? (await tip.innerText().catch(() => '')).trim() : null;
  await page.mouse.move(6, 140);
  await page.waitForTimeout(100);
  return { visible: ok, actual };
}

async function openPortalHistoryPage(browser, username, password, title) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${fixture.webBaseUrl}/portal.html#/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('#login-username').fill(username);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).first().click();
  await page.getByRole('tablist', { name: '我的会议列表' }).waitFor({ state: 'visible', timeout: 15000 });
  await page.getByRole('tab', { name: '会议历史', exact: true }).click();
  await page.waitForTimeout(1200);
  if (title) {
    await waitFor(page.getByRole('heading', { name: title, exact: true }).first(), 'visible', 10000);
  }
  return { ctx, page };
}

async function readDownloadFile(file) {
  if (!file) return null;
  try {
    const payload = await readFile(await file.path(), 'utf8');
    return { payload, filename: file.suggestedFilename(), bytes: Buffer.byteLength(payload) };
  } finally {
    await file.delete().catch(() => {});
  }
}

async function inMeetingUnifiedMarkdown(run) {
  const { browser, check, note } = run;
  const room = await run.room({
    withSpeech: true,
    speechSegments: fullMeetingSegments.map(({ name, sentence }) => ({ name, sentence })),
  });
  const { page, roomId, meetingToken, portalUsername } = room;
  const canPlay = await page.evaluate(() => typeof window.__playSyntheticSpeechSegment === 'function');
  if (!canPlay) return run.skip('合成语音播放夹具未就绪，会中统一 Markdown 未验证');
  const minutes = await openMinutesAndWait(page, meetingToken, check, note);
  if (!minutes) return;
  await playSegments(page, fullMeetingSegments, note, check, { gapMs: 2000 });
  await page.waitForTimeout(800);
  const finals = await readFinals(page);
  note.finalsAtClick = finals.length;
  note.syntheticFinalsSample = finals.slice(0, 24).map((text) => text.slice(0, 140));
  check(finals.length >= 4, '会中下载前未取得多段合成语音的 ASR 定稿');

  const download = minutes.locator('header [data-minutes-header-download], header button[aria-label="下载会议纪要"]').first();
  const downloadVisible = await waitFor(download, 'visible', 4000);
  check(downloadVisible, '会中会议纪要标题栏缺少「下载会议纪要」按钮');
  if (!downloadVisible) return;
  const box = await download.boundingBox();
  const sizeOk = Boolean(box && Math.abs(box.width - 44) <= 1 && Math.abs(box.height - 44) <= 1);
  const ariaLabel = await download.getAttribute('aria-label');
  const iconOnly = (await download.innerText()).trim() === '' && (await download.locator('svg').count()) > 0;
  const tooltip = await hoverTooltipExact(page, download, '下载会议纪要');
  note.downloadButton = { box, sizeOk, ariaLabel, iconOnly, tooltip };
  check(sizeOk, '会中下载图标命中区不是 44×44');
  check(ariaLabel === '下载会议纪要', '会中下载按钮 aria-label 不是「下载会议纪要」');
  check(iconOnly, '会中下载按钮不是纯图标');
  check(tooltip.visible && tooltip.actual === '下载会议纪要', '会中下载按钮 Tooltip 不是「下载会议纪要」');

  const summaryPath = '/api/insights/minutes/meeting-summary';
  const summaryRequests = [];
  const onRequest = (request) => {
    if (new URL(request.url()).pathname === summaryPath && request.method() === 'POST') summaryRequests.push(Date.now());
  };
  page.on('request', onRequest);
  let routeHits = 0;
  await page.route('**/api/insights/minutes/meeting-summary', async (route) => {
    routeHits += 1;
    await new Promise((resolve) => setTimeout(resolve, 900));
    await route.continue();
  });
  const filePromise = page.waitForEvent('download', { timeout: 90000 }).catch(() => null);
  const responsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname === summaryPath && response.request().method() === 'POST', { timeout: 90000 }).catch(() => null);
  await download.click();
  const pending = await poll(async () => {
    const state = await download.evaluate((el) => ({
      disabled: el.disabled || el.getAttribute('aria-disabled') === 'true',
      busy: el.getAttribute('aria-busy') === 'true',
    })).catch(() => null);
    return state && (state.disabled || state.busy) ? state : null;
  }, 800, 40);
  const progressText = await poll(async () => {
    const loc = page.getByText('正在生成会议纪要…', { exact: false }).filter({ visible: true }).first();
    if (await loc.count()) return (await loc.innerText().catch(() => '')).trim();
    return null;
  }, 800, 40);
  const otherControls = await page.evaluate(() => {
    const selector = '#main-footer [data-toolbar-key="minutes"] button, #main-footer button[aria-label="静音麦克风"], #main-footer button[aria-label="取消麦克风静音"]';
    return Array.from(document.querySelectorAll(selector))
      .filter((el) => Boolean(el.offsetWidth || el.offsetHeight || el.getClientRects().length))
      .map((el) => ({
        label: (el.getAttribute('aria-label') || el.textContent || '').trim(),
        disabled: el.disabled || el.getAttribute('aria-disabled') === 'true',
      }));
  });
  note.pendingState = { pending: Boolean(pending), progressText, otherControls };
  check(Boolean(pending), '会中下载处理中未禁用当前下载按钮/未显示 busy');
  check(Boolean(progressText && /正在生成会议纪要/.test(progressText)), '会中下载处理中未显示「正在生成会议纪要…」');
  check(otherControls.length === 0 || otherControls.every((item) => !item.disabled),
    '会中下载处理中禁用了下载按钮以外的其他控件');
  const beforeDuplicate = summaryRequests.length;
  if (pending) {
    await download.evaluate((el) => el.click()).catch(() => {});
    await page.waitForTimeout(250);
  }
  note.pendingState.duplicateRequestDelta = summaryRequests.length - beforeDuplicate;
  check(note.pendingState.duplicateRequestDelta === 0, '会中下载处理中重复点击触发了重复请求');
  const [file, reply] = await Promise.all([filePromise, responsePromise]);
  note.inMeetingDownloadHttp = reply?.status() ?? null;
  note.inMeetingDownloadEvent = Boolean(file);
  check(reply?.status() === 200 && Boolean(file), '会中点击下载未成功生成纪要并触发浏览器下载');
  const restored = await poll(async () => {
    const state = await download.evaluate((el) => ({
      disabled: el.disabled || el.getAttribute('aria-disabled') === 'true',
      busy: el.getAttribute('aria-busy') === 'true',
    })).catch(() => null);
    const progress = await page.getByText('正在生成会议纪要…', { exact: false }).filter({ visible: true }).count();
    return state && !state.disabled && !state.busy && progress === 0;
  }, 4000, 150);
  note.pendingState.restored = Boolean(restored);
  check(Boolean(restored), '会中下载完成后按钮未恢复/处理中提示未消失');
  page.off('request', onRequest);
  await page.unroute('**/api/insights/minutes/meeting-summary').catch(() => {});
  if (!file) return;
  const downloaded = await readDownloadFile(file);
  note.inMeetingDownloadFilename = downloaded.filename;
  note.inMeetingDownloadBytes = downloaded.bytes;
  const doc = inspectUnifiedDoc(downloaded.payload, { roomTitle: note.roomTitle, portalUsername, finals });
  note.inMeetingDoc = {
    headings: doc.headings,
    firstH1: doc.firstH1,
    order: doc.order,
    metadataOrderOk: doc.metadataOrderOk,
    sectionOrderOk: doc.sectionOrderOk,
    legacyArchiveMarkers: doc.legacyArchiveMarkers,
    oldFormatHeadings: doc.oldFormatHeadings,
    metadata: doc.metadata,
    discussion: doc.discussionGetters,
    decisions: {
      heading: doc.decisions?.heading || null,
      hasEarly: doc.decisionsGetters.hasEarly,
      hasMid: doc.decisionsGetters.hasMid,
      mentionsUnresolvedTopic: doc.decisionsGetters.mentionsUnresolvedTopic,
      bodyPreview: doc.decisionsGetters.body.slice(0, 220),
    },
    todoInfo: {
      heading: doc.todos?.heading || null,
      sectionBodyLength: doc.todoInfo.sectionBodyLength,
      bracketLineCount: doc.todoInfo.bracketLineCount,
      bracketLines: doc.todoInfo.bracketLines.slice(0, 8),
      separatorsOk: doc.todoInfo.separatorsOk,
      dates: doc.todoInfo.dates,
      nonIsoDates: doc.todoInfo.nonIsoDates,
      hasKnownOwnerDeadline: Boolean(doc.todoInfo.knownOwnerDeadlineLine),
      knownLine: doc.todoInfo.knownOwnerDeadlineLine,
    },
    followUpHeading: doc.followUp?.heading || null,
    nextMeetingHeading: doc.nextMeeting?.heading || null,
    nextMeetingInfo: doc.nextMeetingInfo,
    rawComparison: doc.rawComparison,
  };
  assertUnifiedFormat(run, doc, { label: '会中下载' });
  assertMeetingContent(run, doc, { label: '会中下载', unknownMode: 'full' });

  // Failure feedback: intercept 502 and verify exact new message + recovery + no file.
  await page.route('**/api/insights/minutes/meeting-summary', async (route) => {
    await route.fulfill({
      status: 502, contentType: 'application/json',
      body: JSON.stringify({ status: false, code: 'summary_generation_failed', msg: 'meeting summary generation failed' }),
    });
  });
  let downloadedOnFailure = false;
  const onDownload = () => { downloadedOnFailure = true; };
  page.on('download', onDownload);
  try {
    await download.click();
    const failurePrompt = await poll(async () => {
      const loc = page.getByText('会议纪要下载失败，请重试', { exact: false }).filter({ visible: true }).first();
      if (await loc.count()) return (await loc.innerText().catch(() => '')).trim();
      return null;
    }, 4500, 100);
    const failureRestored = await poll(async () => {
      const state = await download.evaluate((el) => ({
        disabled: el.disabled || el.getAttribute('aria-disabled') === 'true',
        busy: el.getAttribute('aria-busy') === 'true',
      })).catch(() => null);
      return state && !state.disabled && !state.busy;
    }, 4000, 150);
    note.failureFeedback = {
      prompt: failurePrompt || '', downloaded: downloadedOnFailure, restored: Boolean(failureRestored),
    };
    check(Boolean(failurePrompt && /会议纪要下载失败，请重试/.test(failurePrompt)),
      '下载失败未提示「会议纪要下载失败，请重试」');
    check(!downloadedOnFailure, '下载失败仍生成/下载了文件');
    check(Boolean(failureRestored), '下载失败后下载按钮未恢复');
  } finally {
    page.off('download', onDownload);
    await page.unroute('**/api/insights/minutes/meeting-summary').catch(() => {});
  }

  // Permission: ordinary participant sees no download entry/controls and gets 403 from API.
  const guestTk = await fixture.postSigned('/auth/room/getJoinToken', {
    room_id: roomId,
    user_info: {
      name: `R8普通参会者_${run.suffix}`,
      user_id: 'r8g' + randomUUID().replace(/-/g, '').slice(0, 12),
      is_admin: false,
    },
  });
  note.guestTokenHttp = guestTk.status;
  if (!guestTk.json?.token) {
    check(false, '普通参会者加入 token 获取失败');
  } else {
    let guest = null;
    try {
      guest = await joinGuestRoom(browser, fixture.webBaseUrl, guestTk.json.token);
      const guestPanel = panel(guest.page);
      if (!(await waitFor(guestPanel, 'visible', 2500))) await clickTool(guest.page, 'minutes');
      await waitFor(guestPanel, 'visible', 5000);
      await guest.page.waitForTimeout(400);
      const guestHeader = guestPanel.locator('header').first();
      const downloadNodes = await guestPanel.locator('[data-minutes-header-download]').count();
      const downloadButtons = await guestHeader.getByRole('button', { name: /下载会议纪要/ }).count();
      const headerFocusables = await guestHeader.locator('button, a, input, [tabindex], [role="button"]').count();
      const headerText = (await guestHeader.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
      const headerBox = await guestHeader.boundingBox();
      if (headerBox) await guest.page.mouse.move(headerBox.x + headerBox.width - 20, headerBox.y + headerBox.height / 2);
      await guest.page.waitForTimeout(400);
      const hoverTooltip = await guest.page.locator('[data-slot="tooltip-content"], [role="tooltip"], .tooltip')
        .filter({ visible: true }).filter({ hasText: /下载会议纪要/ }).count();
      const guestApi = await fixture.minutesApi(guest.page, guestTk.json.token, 'POST', '/minutes/meeting-summary');
      note.guestPermission = {
        downloadNodes, downloadButtons, headerFocusables, headerText, hoverTooltip,
        apiStatus: guestApi.status, apiCode: guestApi.json?.code ?? null,
      };
      check(downloadNodes === 0 && downloadButtons === 0, '普通参会者纪要标题栏仍渲染下载入口');
      check(headerFocusables === 0, '普通参会者纪要标题栏存在占位/可聚焦下载控件');
      check(headerText === '会议纪要', '普通参会者纪要标题栏文本不是「会议纪要」');
      check(hoverTooltip === 0, '普通参会者纪要标题栏仍出现「下载会议纪要」Tooltip 锚点');
      check(guestApi.status === 403 && guestApi.json?.code === 'summary_forbidden',
        `普通参会者调用会中下载接口未返回 403 summary_forbidden（实际 ${guestApi.status}/${guestApi.json?.code || ''}）`);
      await run.screenshot(guest.page, 'guest-panel', roomId);
    } catch (error) {
      check(false, `普通参会者权限核对异常（${safeError(error)}）`);
    } finally {
      await guest?.ctx.close().catch(() => {});
    }
  }
  note.roleChangeRecheck = {
    verified: false,
    reason: '夹具仅支持通过 /auth/room/getJoinToken 固定 is_admin 加入，缺少稳定的在线授予/取消房间管理员或移交主持人黑盒入口，下载图标角色变化即时重判未单独验证。',
  };
}

async function homeHistoryDownloadOnly(run) {
  const { browser, check, note } = run;
  const { page, roomId, meetingToken, portalUsername, portalPassword } = await run.room({
    withSpeech: true,
    speechSegments: fullMeetingSegments.map(({ name, sentence }) => ({ name, sentence })),
  });
  const canPlay = await page.evaluate(() => typeof window.__playSyntheticSpeechSegment === 'function');
  if (!canPlay) return run.skip('合成语音播放夹具未就绪，历史卡片入口未验证');
  const minutes = await openMinutesAndWait(page, meetingToken, check, note);
  if (!minutes) return;
  await playSegments(page, fullMeetingSegments, note, check, { gapMs: 2000 });
  await page.waitForTimeout(800);
  const finals = await readFinals(page);
  note.finalsAtClick = finals.length;
  note.syntheticFinalsSample = finals.slice(0, 24).map((text) => text.slice(0, 140));
  const endRes = await fixture.postSigned('/auth/room/endRoom', { room_id: roomId });
  note.endRoomHttp = endRes.status;
  check(endRes.status === 200, '结束测试会议失败');
  const login = await fixture.nodePortalApi(null, 'POST', '/api/v1/auth/login', { username: portalUsername, password: portalPassword });
  const portalToken = login.json?.token || '';
  note.portalLoginHttp = login.status;
  check(login.status === 200 && Boolean(portalToken), '测试房主门户登录失败');
  const historyItem = portalToken ? await poll(async () => {
    const history = await fixture.nodePortalApi(portalToken, 'GET', `/api/v1/meetings/history?page=1&page_size=10&keyword=${encodeURIComponent(note.roomTitle)}`);
    const item = history.json?.meetings?.find((meeting) => String(meeting.room_id) === String(roomId));
    return item && item.status === 'ended' && item.has_minutes === true ? item : null;
  }, 90000, 1000) : null;
  note.historyItem = historyItem ? {
    room_id: historyItem.room_id, status: historyItem.status,
    has_minutes: historyItem.has_minutes, minutes_status: historyItem.minutes_status,
  } : null;
  check(Boolean(historyItem), '会议结束后历史记录未就绪（has_minutes=true）');
  if (historyItem) {
    check(historyItem.minutes_status === 'ready' && historyItem.has_minutes === true,
      `历史记录就绪时 minutes_status 应为 ready 且 has_minutes=true（实际 ${historyItem.minutes_status}/${historyItem.has_minutes}）`);
  }
  if (!historyItem) return;

  const portalContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  let otherContext = null;
  let adminContext = null;
  const otherUsername = `r8_other_${run.suffix}`;
  const adminUsername = `r8_admin_${run.suffix}`;
  try {
    const portalPage = await portalContext.newPage();
    portalPage.setDefaultTimeout(15000);
    const minutesRequests = [];
    portalPage.on('request', (request) => {
      if (/\/api\/v1\/meetings\/\d+\/minutes-download/.test(new URL(request.url()).pathname)) minutesRequests.push(Date.now());
    });
    await portalPage.goto(`${fixture.webBaseUrl}/portal.html#/login`, { waitUntil: 'domcontentloaded' });
    await portalPage.locator('#login-username').fill(portalUsername);
    await portalPage.locator('#login-password').fill(portalPassword);
    await portalPage.getByRole('button', { name: '登录', exact: true }).first().click();
    await portalPage.getByRole('tablist', { name: '我的会议列表' }).waitFor({ state: 'visible', timeout: 15000 });
    await portalPage.getByRole('tab', { name: '会议历史', exact: true }).click();
    await portalPage.waitForTimeout(1500);
    const titleVisible = await waitFor(portalPage.getByRole('heading', { name: note.roomTitle, exact: true }).first(), 'visible', 10000);
    note.historyTitleVisible = titleVisible;
    check(titleVisible, '门户会议历史列表未显示新建测试会议');
    if (!titleVisible) return;

    const cardInfo = await portalPage.evaluate((title) => {
      const heading = Array.from(document.querySelectorAll('h1,h2,h3,h4')).find((el) => (el.textContent || '').trim() === title);
      if (!heading) return { found: false };
      let card = heading;
      while (card && card !== document.body && card.querySelectorAll('button').length === 0) card = card.parentElement;
      const buttons = card ? Array.from(card.querySelectorAll('button')) : [];
      return {
        found: true,
        buttonLabels: buttons.map((button) => (button.getAttribute('aria-label') || button.textContent || '').trim()).filter(Boolean),
        buttons: buttons.map((button) => {
          const rect = button.getBoundingClientRect();
          return {
            ariaLabel: button.getAttribute('aria-label'),
            dataHistoryMinutesDownload: button.hasAttribute('data-history-minutes-download'),
            visible: Boolean(button.offsetWidth || button.offsetHeight || button.getClientRects().length),
            width: rect.width,
            height: rect.height,
          };
        }),
      };
    }, note.roomTitle);
    note.historyCard = cardInfo;
    const viewButton = portalPage.getByRole('button', { name: /查看会议纪要|查看纪要/ }).filter({ visible: true }).first();
    const viewButtonCount = await portalPage.getByRole('button', { name: /查看会议纪要|查看纪要/ }).count();
    const viewLabelCount = await portalPage.locator('[aria-label*="查看会议纪要"], [aria-label*="查看纪要"]').count();
    const viewTextCount = await portalPage.getByText(/查看会议纪要|查看纪要/, { exact: false }).count();
    note.historyViewEntry = { viewButtonCount, viewLabelCount, viewTextCount };
    let previewOpened = false;
    let previewText = '';
    if (viewButtonCount > 0) {
      const clicked = await viewButton.click().then(() => true).catch(() => false);
      if (clicked) {
        const dialog = portalPage.getByRole('dialog').filter({ visible: true }).first();
        previewOpened = await waitFor(dialog, 'visible', 2500);
        if (previewOpened) {
          previewText = (await dialog.innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 160);
          await portalPage.keyboard.press('Escape').catch(() => {});
          await waitFor(dialog, 'hidden', 2000);
        }
      }
    }
    const dialogsAfterCard = await portalPage.getByRole('dialog').filter({ visible: true }).count();
    note.historyPreview = { previewOpened, previewText: redact(previewText), dialogsAfterCard };
    check(viewButtonCount === 0 && viewLabelCount === 0 && viewTextCount === 0,
      '#/home 会议历史仍渲染「查看会议纪要」图标/入口或文案');
    check(!previewOpened && dialogsAfterCard === 0, '#/home 会议历史仍可打开纪要预览弹窗');

    const downloadButton = portalPage.locator('[data-history-minutes-download]:visible, button[aria-label="下载会议纪要"]:visible').first();
    const downloadVisible = await waitFor(downloadButton, 'visible', 5000);
    note.historyDownloadButtonVisible = downloadVisible;
    check(downloadVisible, '#/home 会议历史卡片缺少「下载会议纪要」按钮');
    if (downloadVisible) {
      const dlBox = await downloadButton.boundingBox();
      const dlAria = await downloadButton.getAttribute('aria-label');
      const dlSizeOk = Boolean(dlBox && Math.abs(dlBox.width - 44) <= 1 && Math.abs(dlBox.height - 44) <= 1);
      const dlTooltip = await hoverTooltipExact(portalPage, downloadButton, '下载会议纪要');
      note.historyDownloadButton = { box: dlBox, sizeOk: dlSizeOk, ariaLabel: dlAria, tooltip: dlTooltip };
      check(dlSizeOk, '历史卡片下载图标命中区不是 44×44');
      check(dlAria === '下载会议纪要', '历史卡片下载按钮 aria-label 不是「下载会议纪要」');
      check(dlTooltip.visible && dlTooltip.actual === '下载会议纪要', '历史卡片下载按钮 Tooltip 不是「下载会议纪要」');

      let routeHits = 0;
      await portalPage.route('**/api/v1/meetings/*/minutes-download', async (route) => {
        routeHits += 1;
        await new Promise((resolve) => setTimeout(resolve, 900));
        await route.continue();
      });
      const filePromise = portalPage.waitForEvent('download', { timeout: 90000 }).catch(() => null);
      const responsePromise = portalPage.waitForResponse((response) =>
        /\/api\/v1\/meetings\/\d+\/minutes-download/.test(new URL(response.url()).pathname) &&
        response.request().method() === 'GET', { timeout: 90000 }).catch(() => null);
      await downloadButton.click();
      const pending = await poll(async () => {
        const state = await downloadButton.evaluate((el) => ({
          disabled: el.disabled || el.getAttribute('aria-disabled') === 'true',
          busy: el.getAttribute('aria-busy') === 'true',
        })).catch(() => null);
        return state && (state.disabled || state.busy) ? state : null;
      }, 800, 40);
      const progressText = await poll(async () => {
        const loc = portalPage.getByText('正在准备下载…', { exact: false }).filter({ visible: true }).first();
        if (await loc.count()) return (await loc.innerText().catch(() => '')).trim();
        return null;
      }, 800, 40);
      const refreshBtn = portalPage.locator('button[aria-label="刷新会议列表"]:visible').first();
      const refreshDisabled = (await refreshBtn.count()) ? await refreshBtn.isDisabled().catch(() => false) : false;
      note.historyPending = { pending: Boolean(pending), progressText, refreshDisabled };
      check(Boolean(pending), '历史下载处理中未禁用当前下载按钮/未显示 busy');
      check(Boolean(progressText && /正在准备下载/.test(progressText)), '历史下载处理中未显示「正在准备下载…」');
      check(!refreshDisabled, '历史下载处理中误禁用了当前按钮以外的刷新按钮');
      const beforeDuplicate = minutesRequests.length;
      if (pending) {
        await downloadButton.evaluate((el) => el.click()).catch(() => {});
        await portalPage.waitForTimeout(250);
      }
      note.historyPending.duplicateRequestDelta = minutesRequests.length - beforeDuplicate;
      note.historyPending.routeHits = routeHits;
      check(note.historyPending.duplicateRequestDelta === 0, '历史下载处理中重复点击触发了重复请求');
      const [file, reply] = await Promise.all([filePromise, responsePromise]);
      note.historyUiDownload = {
        http: reply?.status() ?? null,
        triggered: Boolean(file),
        filename: file?.suggestedFilename() ?? '',
      };
      check(reply?.status() === 200 && Boolean(file) && /\.md$/i.test(file.suggestedFilename()),
        '#/home 会议历史点击下载会议纪要未触发 200 .md 下载');
      const restored = await poll(async () => {
        const state = await downloadButton.evaluate((el) => ({
          disabled: el.disabled || el.getAttribute('aria-disabled') === 'true',
          busy: el.getAttribute('aria-busy') === 'true',
        })).catch(() => null);
        const progress = await portalPage.getByText('正在准备下载…', { exact: false }).filter({ visible: true }).count();
        return state && !state.disabled && !state.busy && progress === 0;
      }, 4000, 150);
      note.historyPending.restored = Boolean(restored);
      check(Boolean(restored), '历史下载完成后下载按钮未恢复/处理中提示未消失');
      await portalPage.unroute('**/api/v1/meetings/*/minutes-download').catch(() => {});
      if (file) {
        const downloaded = await readDownloadFile(file);
        note.historyUiDownload.bytes = downloaded.bytes;
        note.historyUiDownload.firstLine = downloaded.payload.replace(/^\uFEFF/, '').split(/\r?\n/).find((line) => line.trim())?.trim().slice(0, 80) || '';
        const doc = inspectUnifiedDoc(downloaded.payload, { roomTitle: note.roomTitle, portalUsername, finals });
        note.historyUiDoc = {
          headings: doc.headings,
          firstH1: doc.firstH1,
          order: doc.order,
          legacyArchiveMarkers: doc.legacyArchiveMarkers,
          metadata: doc.metadata,
          discussion: doc.discussionGetters,
          decisions: doc.decisionsGetters.body.slice(0, 160),
          todoHasKnown: Boolean(doc.todoInfo.knownOwnerDeadlineLine),
          nextMeetingInfo: doc.nextMeetingInfo,
        };
        assertUnifiedFormat(run, doc, { label: '历史页面下载' });
        assertMeetingContent(run, doc, { label: '历史页面下载', unknownMode: 'full' });
      }

      // History failure prompt + restore + no file.
      await portalPage.route('**/api/v1/meetings/*/minutes-download', async (route) => {
        await route.fulfill({
          status: 502, contentType: 'application/json',
          body: JSON.stringify({ status: false, code: 'minutes_download_failed', msg: 'failed' }),
        });
      });
      let failedDownload = false;
      const onDownloadEvent = () => { failedDownload = true; };
      portalPage.on('download', onDownloadEvent);
      try {
        await downloadButton.click();
        const failurePrompt = await poll(async () => {
          const loc = portalPage.getByText('会议纪要下载失败，请重试', { exact: false }).filter({ visible: true }).first();
          if (await loc.count()) return (await loc.innerText().catch(() => '')).trim();
          return null;
        }, 4500, 100);
        const failureRestored = await poll(async () => {
          const state = await downloadButton.evaluate((el) => ({
            disabled: el.disabled || el.getAttribute('aria-disabled') === 'true',
            busy: el.getAttribute('aria-busy') === 'true',
          })).catch(() => null);
          return state && !state.disabled && !state.busy;
        }, 4000, 150);
        note.historyFailure = { prompt: failurePrompt || '', downloaded: failedDownload, restored: Boolean(failureRestored) };
        check(Boolean(failurePrompt && /会议纪要下载失败，请重试/.test(failurePrompt)),
          '历史下载失败未提示「会议纪要下载失败，请重试」');
        check(!failedDownload, '历史下载失败仍生成/下载了文件');
        check(Boolean(failureRestored), '历史下载失败后下载按钮未恢复');
      } finally {
        portalPage.off('download', onDownloadEvent);
        await portalPage.unroute('**/api/v1/meetings/*/minutes-download').catch(() => {});
      }
      await portalPage.waitForTimeout(400);
      const dialogsAfterDownload = await portalPage.getByRole('dialog').filter({ visible: true }).count();
      note.historyPreview.dialogsAfterDownload = dialogsAfterDownload;
      check(dialogsAfterDownload === 0, '点击下载会议纪要后出现纪要预览/弹窗');
    }
    await run.screenshot(portalPage, 'history-card', undefined);

    // Non-owner normal user cannot see or download this meeting's minutes.
    try {
      const { registerViaUi } = await import('../../scripts/smoke-portal.mjs');
      otherContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
      const otherPage = await otherContext.newPage();
      otherPage.setDefaultTimeout(12000);
      await registerViaUi(otherPage, otherUsername, `${otherUsername}@example.com`, `R8!${run.suffix}aA1`);
      const otherToken = await otherPage.evaluate(() => localStorage.getItem('pnm_session') || sessionStorage.getItem('pnm_session'));
      await otherPage.getByRole('tab', { name: '会议历史', exact: true }).click().catch(() => {});
      await otherPage.waitForTimeout(800);
      const otherSeesTitle = (await otherPage.getByText(note.roomTitle, { exact: true }).count()) > 0;
      const otherDownload = await fixture.nodePortalApi(otherToken, 'GET', `/api/v1/meetings/${roomId}/minutes-download`);
      note.otherUserPermission = {
        seesMeetingInHistory: otherSeesTitle,
        apiStatus: otherDownload.status,
      };
      check(!otherSeesTitle, '非属主普通用户在历史列表看到了他人会议');
      check([403, 404].includes(otherDownload.status), `非属主普通用户下载他人纪要未拒绝（HTTP ${otherDownload.status}）`);
    } catch (error) {
      check(false, `非属主普通用户权限核对异常（${safeError(error)}）`);
    } finally {
      await otherContext?.close().catch(() => {});
      try { fixture.dbQuery(`DELETE FROM pnm_product_users WHERE username='${otherUsername}';`); } catch { /* best-effort */ }
    }

    // Independent AdminHistoryPage remains unchanged (view entry + preview still present).
    try {
      const { registerViaUi } = await import('../../scripts/smoke-portal.mjs');
      adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
      const regPage = await adminContext.newPage();
      regPage.setDefaultTimeout(12000);
      await registerViaUi(regPage, adminUsername, `${adminUsername}@example.com`, `R8!${run.suffix}aA1`);
      fixture.dbQuery(`UPDATE pnm_product_users SET role='admin' WHERE username='${adminUsername}';`);
      await adminContext.close();
      adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
      const adminPage = await adminContext.newPage();
      adminPage.setDefaultTimeout(15000);
      await adminPage.goto(`${fixture.webBaseUrl}/portal.html#/login`, { waitUntil: 'domcontentloaded' });
      await adminPage.locator('#login-username').fill(adminUsername);
      await adminPage.locator('#login-password').fill(`R8!${run.suffix}aA1`);
      await adminPage.getByRole('button', { name: '登录', exact: true }).first().click();
      await adminPage.waitForTimeout(1500);
      await adminPage.goto(`${fixture.webBaseUrl}/portal.html#/manager?section=history`, { waitUntil: 'domcontentloaded' });
      await adminPage.waitForTimeout(2500);
      const adminTitleVisible = await waitFor(adminPage.getByText(note.roomTitle, { exact: true }).first(), 'visible', 12000);
      const adminViewButtons = adminPage.getByRole('button', { name: new RegExp(`^查看\\s*${note.roomTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*纪要$`) });
      const adminViewCount = await adminViewButtons.count();
      let adminPreviewOpened = false;
      if (adminTitleVisible && adminViewCount > 0) {
        await adminViewButtons.first().click().catch(() => {});
        const dialog = adminPage.getByRole('dialog').filter({ visible: true }).first();
        adminPreviewOpened = await waitFor(dialog, 'visible', 2500);
        if (adminPreviewOpened) {
          await adminPage.keyboard.press('Escape').catch(() => {});
          await waitFor(dialog, 'hidden', 2000);
        }
      }
      note.adminHistoryPage = {
        titleVisible: adminTitleVisible,
        viewButtonCount: adminViewCount,
        previewOpened: adminPreviewOpened,
      };
      check(adminTitleVisible, 'AdminHistoryPage 独立会议历史页未显示测试会议');
      check(adminViewCount > 0 && adminPreviewOpened, 'AdminHistoryPage 独立查看/预览能力被误移除（应保持独立不变）');
    } catch (error) {
      check(false, `AdminHistoryPage 不变性核对异常（${safeError(error)}）`);
    } finally {
      await adminContext?.close().catch(() => {});
      try { fixture.dbQuery(`DELETE FROM pnm_product_users WHERE username='${adminUsername}';`); } catch { /* best-effort */ }
    }
  } finally {
    await portalContext.close().catch(() => {});
    await otherContext?.close().catch(() => {});
    await adminContext?.close().catch(() => {});
    try { fixture.dbQuery(`DELETE FROM pnm_product_users WHERE username IN ('${otherUsername}','${adminUsername}');`); } catch { /* best-effort */ }
  }
}

async function historyUnifiedMarkdown(run) {
  const { check, note } = run;
  const { page, roomId, meetingToken, portalUsername, portalPassword } = await run.room({
    withSpeech: true,
    speechSegments: fullMeetingSegments.map(({ name, sentence }) => ({ name, sentence })),
  });
  const canPlay = await page.evaluate(() => typeof window.__playSyntheticSpeechSegment === 'function');
  if (!canPlay) return run.skip('合成语音播放夹具未就绪，历史统一 Markdown 未验证');
  const minutes = await openMinutesAndWait(page, meetingToken, check, note);
  if (!minutes) return;
  await playSegments(page, fullMeetingSegments, note, check, { gapMs: 2000 });
  await page.waitForTimeout(800);
  const finals = await readFinals(page);
  note.finalsAtClick = finals.length;
  note.syntheticFinalsSample = finals.slice(0, 24).map((text) => text.slice(0, 140));
  const endRes = await fixture.postSigned('/auth/room/endRoom', { room_id: roomId });
  note.endRoomHttp = endRes.status;
  check(endRes.status === 200, '结束测试会议失败');
  const login = await fixture.nodePortalApi(null, 'POST', '/api/v1/auth/login', { username: portalUsername, password: portalPassword });
  const portalToken = login.json?.token || '';
  check(login.status === 200 && Boolean(portalToken), '测试房主门户登录失败');
  if (!portalToken) return;

  const historyUrl = `/api/v1/meetings/history?page=1&page_size=10&keyword=${encodeURIComponent(note.roomTitle)}`;
  const downloadPath = `/api/v1/meetings/${roomId}/minutes-download`;
  const readHistoryItem = async () => {
    const history = await fixture.nodePortalApi(portalToken, 'GET', historyUrl);
    return history.json?.meetings?.find((meeting) => String(meeting.room_id) === String(roomId)) || null;
  };

  // History async generation: capture minutes_status transitions, natural 409 minutes_generating, then ready.
  const statusLog = [];
  const statusSeen = [];
  let historyItem = null;
  let naturalGenerating409 = null;
  const startedAt = Date.now();
  while (Date.now() - startedAt < 120000) {
    const item = await readHistoryItem();
    if (item) {
      historyItem = item;
      const hasStatusField = Object.prototype.hasOwnProperty.call(item, 'minutes_status');
      if (hasStatusField && !statusSeen.includes(item.minutes_status)) statusSeen.push(item.minutes_status);
      if (statusLog.length < 24) {
        statusLog.push({
          ms: Date.now() - startedAt,
          status: hasStatusField ? item.minutes_status : null,
          has_minutes: Boolean(item.has_minutes),
          meeting_status: item.status,
        });
      }
      // baseline compatibility: old API has no minutes_status; wait until archive is actually ready
      if (!hasStatusField && item.status === 'ended' && item.has_minutes === true) break;
      if (item.minutes_status === 'generating' && !naturalGenerating409) {
        const raw = await portalApiRaw(portalToken, 'GET', downloadPath);
        naturalGenerating409 = {
          status: raw.status,
          code: raw.json?.code ?? null,
          error: raw.json?.error ?? null,
          msg: raw.json?.msg ?? null,
          retryAfter: raw.retryAfter,
        };
      }
      if (item.status === 'ended' && item.minutes_status === 'ready' && item.has_minutes === true) break;
      if (item.minutes_status === 'unavailable') break;
    }
    await sleep(200);
  }
  const firstItemHasStatus = Boolean(historyItem && Object.prototype.hasOwnProperty.call(historyItem, 'minutes_status'));
  note.historyStatusObserved = {
    statuses: statusSeen,
    log: statusLog,
    minutesStatusPresent: firstItemHasStatus,
    naturalGenerating409,
  };
  check(Boolean(historyItem), '会议结束后历史列表未出现测试会议');
  check(firstItemHasStatus, '历史列表未返回 minutes_status 字段（应为 none/generating/ready/unavailable）');
  if (firstItemHasStatus) {
    const statusRows = statusLog.filter((row) => row.status !== null && row.status !== undefined);
    check(statusRows.length > 0 && statusRows.every((row) => row.has_minutes === (row.status === 'ready')),
      `历史列表 has_minutes 与 minutes_status === ready 不一致：${JSON.stringify(statusRows.slice(0, 8))}`);
    if (naturalGenerating409) {
      note.historyStatusObserved.naturalGenerating409Ok = naturalGenerating409.status === 409 &&
        naturalGenerating409.code === 'minutes_generating' && naturalGenerating409.error === 'minutes_generating' &&
        naturalGenerating409.msg === '会议纪要正在生成中，请稍后重试' && naturalGenerating409.retryAfter === '5';
      check(note.historyStatusObserved.naturalGenerating409Ok,
        '历史异步 generating 期间下载未返回 409 {code:minutes_generating,error:minutes_generating,msg,Retry-After:5}');
    } else {
      note.historyStatusObserved.naturalGeneratingSeen = statusSeen.includes('generating');
    }
  }
  if (firstItemHasStatus && historyItem.minutes_status !== 'ready') {
    const readyItem = await poll(async () => {
      const item = await readHistoryItem();
      return item && item.status === 'ended' && item.minutes_status === 'ready' && item.has_minutes === true ? item : null;
    }, 120000, 1000);
    if (readyItem) historyItem = readyItem;
  }
  note.historyItem = historyItem ? {
    room_id: historyItem.room_id, status: historyItem.status,
    has_minutes: historyItem.has_minutes, minutes_status: historyItem.minutes_status,
  } : null;
  check(Boolean(historyItem) && historyItem.status === 'ended' && historyItem.minutes_status === 'ready' && historyItem.has_minutes === true,
    '历史异步生成未在 120s 内 ready（或 minutes_status/has_minutes 不一致）');

  const apiDownload = await fixture.nodePortalApi(portalToken, 'GET', downloadPath);
  note.historyApiDownload = {
    status: apiDownload.status,
    filename: apiDownload.json?.filename ?? null,
    contentChars: typeof apiDownload.json?.content === 'string' ? apiDownload.json.content.length : 0,
  };
  check(apiDownload.status === 200 && apiDownload.json?.status === true && typeof apiDownload.json?.content === 'string',
    '历史下载接口 GET /api/v1/meetings/:roomId/minutes-download 未返回 200 {status:true,content}');
  if (apiDownload.status === 200 && typeof apiDownload.json?.content === 'string') {
    const doc = inspectUnifiedDoc(apiDownload.json.content, { roomTitle: note.roomTitle, portalUsername, finals });
    const legacyArchiveObserved = doc.legacyArchiveMarkers.summary || doc.legacyArchiveMarkers.fullTranscript;
    note.historyDoc = {
      headings: doc.headings,
      firstH1: doc.firstH1,
      order: doc.order,
      legacyArchiveMarkers: doc.legacyArchiveMarkers,
      oldFormatHeadings: doc.oldFormatHeadings,
      legacyArchiveObserved,
      pendingAlignment: legacyArchiveObserved
        ? '历史下载当前仍沿用旧档案 Markdown（# 会议纪要 + ## 小结 + ## 完整转写）；第八轮统一 Markdown（主题/时间/参会→讨论要点→✅ 决议→📌 待办【】｜负责人｜YYYY-MM-DD→⚠️ 待跟进疑问→📅 下次会议）需后端对齐。'
        : null,
      metadata: doc.metadata,
      discussion: doc.discussionGetters,
      decisions: {
        heading: doc.decisions?.heading || null,
        hasEarly: doc.decisionsGetters.hasEarly,
        hasMid: doc.decisionsGetters.hasMid,
        mentionsUnresolvedTopic: doc.decisionsGetters.mentionsUnresolvedTopic,
      },
      todoInfo: {
        heading: doc.todos?.heading || null,
        bracketLineCount: doc.todoInfo.bracketLineCount,
        bracketLines: doc.todoInfo.bracketLines.slice(0, 8),
        rows: doc.todoInfo.rows.slice(0, 8),
        separatorsOk: doc.todoInfo.separatorsOk,
        dates: doc.todoInfo.dates,
        nonIsoDates: doc.todoInfo.nonIsoDates,
        hasKnownOwnerDeadline: Boolean(doc.todoInfo.knownOwnerDeadlineLine),
      },
      followUpInfo: doc.followUpInfo,
      nextMeetingHeading: doc.nextMeeting?.heading || null,
      nextMeetingInfo: doc.nextMeetingInfo,
      rawComparison: doc.rawComparison,
    };
    check(!legacyArchiveObserved, '历史下载仍返回旧档案格式（## 小结/## 完整转写），统一 Markdown 待后端对齐');
    assertUnifiedFormat(run, doc, { label: '历史下载' });
    assertMeetingContent(run, doc, { label: '历史下载', unknownMode: 'full' });
  }

  const hasCacheColumns = hasMinutesCacheColumns();
  note.cacheColumnsPresent = hasCacheColumns;
  check(hasCacheColumns, 'pnm_meeting_minutes 缺少独立缓存/状态列（minutes_status/minutes_content/minutes_error/minutes_format）');
  const sid = fixture.dbQuery(`SELECT sid FROM pnm_room_info WHERE roomId='${roomId}' ORDER BY id DESC LIMIT 1;`).trim();
  if (!/^[a-f0-9-]{20,40}$/i.test(sid)) {
    check(false, '未能读取测试房 SID，无法验证异步/旧档案转换契约');
    return;
  }

  // Deterministic history 409 minutes_generating (own temp room only).
  if (hasCacheColumns) {
    try {
      fixture.dbQuery(`UPDATE pnm_meeting_minutes SET minutes_status='generating', minutes_content=NULL, minutes_error='' WHERE room_sid='${sid}';`);
      const genResp = await portalApiRaw(portalToken, 'GET', downloadPath);
      note.forcedGenerating409 = {
        status: genResp.status,
        code: genResp.json?.code ?? null,
        error: genResp.json?.error ?? null,
        msg: genResp.json?.msg ?? null,
        retryAfter: genResp.retryAfter,
      };
      check(genResp.status === 409 && genResp.json?.code === 'minutes_generating' &&
        genResp.json?.error === 'minutes_generating' && genResp.json?.msg === '会议纪要正在生成中，请稍后重试' &&
        genResp.retryAfter === '5',
      `历史生成中下载未返回 409 {code:minutes_generating,error:minutes_generating,msg:会议纪要正在生成中，请稍后重试,Retry-After:5}（实际 ${genResp.status}/${genResp.json?.code || ''}/${genResp.retryAfter || ''}）`);
      const genItem = await readHistoryItem();
      note.forcedGeneratingList = genItem ? { minutes_status: genItem.minutes_status, has_minutes: genItem.has_minutes } : null;
      check(genItem && genItem.minutes_status === 'generating' && genItem.has_minutes === false,
        '历史列表 generating 状态与 has_minutes=false 不一致');
    } catch (error) {
      check(false, `历史 generating 409 核对异常（${safeError(error)}）`);
    }
  } else {
    run.skip('数据库缺少独立缓存/状态列，历史生成中 409 与旧档案缓存写入未验证');
  }

  // Old full-transcript archive: entries missing => fallback parse of legacy ## 完整转写,
  // on-demand conversion to unified template, original content kept immutable, cache written.
  try {
    const oldArchive = [
      '# 会议纪要',
      '',
      '## 小结 (10:00:00–10:05:00)',
      '',
      '会议决定消防演练安排在星期五下午，备用电池由仓库管理员王强负责在2026-12-31前送到仓库。',
      '',
      '## 完整转写（UTC）',
      '',
      '[10:00:01] 张三(host): 本次会议决定，消防演练安排在星期五下午，所有部门都必须参加。',
      '[10:02:00] 李四(u-2): 待办事项一，备用电池由仓库管理员王强负责，在2026-12-31前送到仓库。',
      '',
    ].join('\n');
    const oldB64 = Buffer.from(oldArchive, 'utf8').toString('base64');
    fixture.dbQuery(`DELETE FROM pnm_meeting_minutes_entries WHERE room_sid='${sid}';`);
    const cacheReset = hasCacheColumns
      ? ", minutes_content=NULL, minutes_status='', minutes_error='', minutes_format=0"
      : '';
    fixture.dbQuery(`UPDATE pnm_meeting_minutes SET content=FROM_BASE64('${oldB64}'), finished=1${cacheReset} WHERE room_sid='${sid}';`);
    const originalBefore = decodeBase64Text(fixture.dbQuery(`SELECT TO_BASE64(content) FROM pnm_meeting_minutes WHERE room_sid='${sid}';`).trim());
    const legacyItem = await readHistoryItem();
    note.legacyHistoryItem = legacyItem ? { minutes_status: legacyItem.minutes_status, has_minutes: legacyItem.has_minutes } : null;
    if (legacyItem && Object.prototype.hasOwnProperty.call(legacyItem, 'minutes_status')) {
      check(legacyItem.minutes_status === 'ready' && legacyItem.has_minutes === true,
        `可转换旧档案历史项应为 ready/has_minutes=true（实际 ${legacyItem.minutes_status}/${legacyItem.has_minutes}）`);
    }
    const oldRes = await portalApiRaw(portalToken, 'GET', downloadPath);
    note.oldArchiveConversion = {
      status: oldRes.status,
      contentChars: typeof oldRes.json?.content === 'string' ? oldRes.json.content.length : 0,
    };
    check(oldRes.status === 200 && typeof oldRes.json?.content === 'string', '旧档案数据下载接口未返回 200 content');
    if (oldRes.status === 200 && typeof oldRes.json?.content === 'string') {
      const oldDoc = inspectUnifiedDoc(oldRes.json.content, {
        roomTitle: note.roomTitle, portalUsername, finals, extraParticipants: ['张三', '李四'],
      });
      const oldCompact = compact(oldDoc.clean).toLowerCase();
      const oldCleanText = oldDoc.clean;
      note.oldArchiveConversion.headings = oldDoc.headings;
      note.oldArchiveConversion.order = oldDoc.order;
      note.oldArchiveConversion.legacyArchiveMarkers = oldDoc.legacyArchiveMarkers;
      note.oldArchiveConversion.metadata = oldDoc.metadata;
      note.oldArchiveConversion.followUpInfo = oldDoc.followUpInfo;
      note.oldArchiveConversion.todoInfo = {
        bracketLines: oldDoc.todoInfo.bracketLines,
        knownOwnerLine: oldDoc.todoInfo.knownOwnerLine,
        serialized: oldDoc.todoInfo.bracketLines.map((line) => line.replace(/[｜|]/g, ' | ')),
        days: oldDoc.todoInfo.dates,
      };
      note.oldArchiveConversion.decisions = oldDoc.decisionsGetters.body.slice(0, 300);
      note.oldArchiveConversion.discussion = oldDoc.discussionGetters.body.slice(0, 300);
      note.oldArchiveConversion.hasEarlyDecision = /消防|防火/.test(oldCompact) && /演练/.test(oldCompact);
      note.oldArchiveConversion.hasKnownOwner = /(王强|仓库管理员)/.test(oldCleanText);
      note.oldArchiveConversion.hasKnownDeadline = /2026-12-31/.test(oldCleanText);
      note.oldArchiveConversion.nextMeetingInfo = oldDoc.nextMeetingInfo;
      note.oldArchiveConversion.pendingAlignment = '旧档案数据需以可核实内容转换同模板、缺失字段不编造；当前若仍返回旧档案格式则为待对齐失败项。';
      check(!oldDoc.legacyArchiveMarkers.summary && !oldDoc.legacyArchiveMarkers.fullTranscript,
        '旧档案数据下载仍输出旧版格式（## 小结 / ## 完整转写）');
      assertUnifiedFormat(run, oldDoc, { label: '旧档案转换' });
      check(oldDoc.metadata.containsParticipant, '旧档案转换未保留可核实参会人（房主/张三/李四）');
      check(note.oldArchiveConversion.hasEarlyDecision, '旧档案转换未保留可核实早段决议（消防演练）');
      check(note.oldArchiveConversion.hasKnownOwner && note.oldArchiveConversion.hasKnownDeadline,
        '旧档案转换未保留可核实待办负责人（王强/仓库管理员）与期限 2026-12-31');
      assertMeetingContent(run, oldDoc, {
        label: '旧档案转换', expectMidDecision: false, unresolvedTopicExpected: false, unknownMode: 'silent-next',
        strictKnownDeadline: true,
      });
      const originalAfter = decodeBase64Text(fixture.dbQuery(`SELECT TO_BASE64(content) FROM pnm_meeting_minutes WHERE room_sid='${sid}';`).trim());
      note.oldArchiveConversion.originalContentUnchanged = originalAfter === originalBefore;
      check(originalAfter === originalBefore, '旧档案按需转换改写了原 pnm_meeting_minutes.content（原文应不可变）');
      if (hasCacheColumns) {
        const cacheRow = fixture.dbQuery(`SELECT REPLACE(TO_BASE64(COALESCE(minutes_content,'')), CHAR(10), ''), minutes_status, minutes_format, COALESCE(minutes_error,'') FROM pnm_meeting_minutes WHERE room_sid='${sid}';`);
        const cols = cacheRow.split('\t');
        const cached = decodeBase64Text(cols[0]);
        note.oldArchiveConversion.cache = {
          status: cols[1], format: Number(cols[2]), error: cols[3],
          cachedChars: cached.length, matchesResponse: cached === oldRes.json.content,
        };
        check(cols[1] === 'ready' && Number(cols[2]) === 2 && cached === oldRes.json.content,
          '旧档案转换未写入独立统一纪要缓存（minutes_status=ready / minutes_format=2 / minutes_content=返回内容）');
        const cachedResp = await portalApiRaw(portalToken, 'GET', downloadPath);
        note.oldArchiveConversion.secondDownload = {
          status: cachedResp.status,
          identical: cachedResp.json?.content === oldRes.json.content,
        };
        check(cachedResp.status === 200 && cachedResp.json?.content === oldRes.json.content,
          '旧档案缓存命中后再次下载内容不一致');
      }
    }
  } catch (error) {
    check(false, `旧档案数据转换核对异常（${safeError(error)}）`);
  }

  // Stage-cards-only archive (no finals, no ## 完整转写) => 404 minutes_not_found.
  try {
    fixture.dbQuery(`DELETE FROM pnm_meeting_minutes_entries WHERE room_sid='${sid}';`);
    const cardKey = randomUUID();
    const nowUtc = new Date().toISOString().replace('T', ' ').replace('Z', '');
    fixture.dbQuery(
      `INSERT INTO pnm_meeting_minutes_entries (room_sid, entry_key, event_at, window_end, speaker_id, speaker_name, body, accepted_seq) ` +
      `VALUES ('${sid}','${cardKey}','${nowUtc}','${nowUtc}','','','仅阶段小结卡片内容',NULL);`,
    );
    const cardOnly = '# 会议纪要\n\n## 小结 (10:00:00–10:05:00)\n\n仅阶段小结卡片内容\n';
    const cardB64 = Buffer.from(cardOnly, 'utf8').toString('base64');
    const cacheReset = hasCacheColumns
      ? ", minutes_content=NULL, minutes_status='', minutes_error='', minutes_format=0"
      : '';
    fixture.dbQuery(`UPDATE pnm_meeting_minutes SET content=FROM_BASE64('${cardB64}'), finished=1${cacheReset} WHERE room_sid='${sid}';`);
    const cardItem = await readHistoryItem();
    note.stageCardsOnly = {
      historyItem: cardItem ? { minutes_status: cardItem.minutes_status, has_minutes: cardItem.has_minutes } : null,
    };
    if (cardItem && Object.prototype.hasOwnProperty.call(cardItem, 'minutes_status')) {
      check(cardItem.minutes_status === 'none' && cardItem.has_minutes === false,
        `仅阶段卡片归档历史项 minutes_status 应为 none/has_minutes=false（实际 ${cardItem.minutes_status}/${cardItem.has_minutes}）`);
    }
    const cardResp = await portalApiRaw(portalToken, 'GET', downloadPath);
    note.stageCardsOnly.download = {
      status: cardResp.status,
      code: cardResp.json?.code ?? null,
      error: cardResp.json?.error ?? null,
      msg: cardResp.json?.msg ?? null,
    };
    check(cardResp.status === 404 && cardResp.json?.code === 'minutes_not_found' &&
      cardResp.json?.error === 'minutes_not_found' && cardResp.json?.msg === '暂无会议纪要',
    `仅阶段卡片归档下载未返回 404 {code:minutes_not_found,error:minutes_not_found,msg:暂无会议纪要}（实际 ${cardResp.status}/${cardResp.json?.code || ''}/${cardResp.json?.msg || ''}）`);
  } catch (error) {
    check(false, `仅阶段卡片归档核对异常（${safeError(error)}）`);
  }
}

async function unifiedUnknownNotFabricated(run) {
  const { check, note } = run;
  const { page, roomId, meetingToken, portalUsername } = await run.room({
    withSpeech: true,
    speechSegments: unknownMeetingSegments.map(({ name, sentence }) => ({ name, sentence })),
  });
  const canPlay = await page.evaluate(() => typeof window.__playSyntheticSpeechSegment === 'function');
  if (!canPlay) return run.skip('合成语音播放夹具未就绪，未知信息不编造未验证');
  const minutes = await openMinutesAndWait(page, meetingToken, check, note);
  if (!minutes) return;
  await playSegments(page, unknownMeetingSegments, note, check, { gapMs: 2000 });
  await page.waitForTimeout(800);
  const finals = await readFinals(page);
  note.finalsAtClick = finals.length;
  note.syntheticFinalsSample = finals.slice(0, 24).map((text) => text.slice(0, 140));
  const content = await downloadInMeeting(run, page, minutes, roomId, note, 'unknown');
  if (!content) return;
  const doc = inspectUnifiedDoc(content, { roomTitle: note.roomTitle, portalUsername, finals });
  note.unknownDoc = {
    headings: doc.headings,
    firstH1: doc.firstH1,
    order: doc.order,
    metadataOrderOk: doc.metadataOrderOk,
    sectionOrderOk: doc.sectionOrderOk,
    metadata: doc.metadata,
    discussion: doc.discussionGetters,
    decisions: {
      heading: doc.decisions?.heading || null,
      hasEarly: doc.decisionsGetters.hasEarly,
      bodyPreview: doc.decisionsGetters.body.slice(0, 160),
    },
    todoInfo: {
      heading: doc.todos?.heading || null,
      bracketLineCount: doc.todoInfo.bracketLineCount,
      bracketLines: doc.todoInfo.bracketLines.slice(0, 8),
      dates: doc.todoInfo.dates,
      nonIsoDates: doc.todoInfo.nonIsoDates,
      hasKnownOwnerDeadline: Boolean(doc.todoInfo.knownOwnerDeadlineLine),
    },
    nextMeetingHeading: doc.nextMeeting?.heading || null,
    nextMeetingInfo: doc.nextMeetingInfo,
    rawComparison: doc.rawComparison,
  };
  assertUnifiedFormat(run, doc, { label: '未知信息场景' });
  assertMeetingContent(run, doc, {
    label: '未知信息场景', expectMidDecision: false, unresolvedTopicExpected: false, unknownMode: 'silent-next',
  });
  note.providerContract = {
    provider: note.provider,
    managementGapAssertions: note.provider === 'management-platform'
      ? {
        summaryMappedToDiscussionPoints: Boolean(doc.discussionGetters.body),
        decisionsMapped: doc.decisionsGetters.hasEarly,
        risksNotMappedFollowUpOnlyMissing: doc.followUpInfo.onlyMissing,
        nextMeetingMissingPlaceholders: doc.nextMeetingInfo.body,
      }
      : null,
    bailianStrictParsing: note.provider === 'bailian'
      ? { active: true, verifiedByBlackBox: true }
      : {
        active: false,
        verifiedByBlackBox: false,
        reason: '当前系统设置 provider=management-platform；百炼严格 JSON 解析（拒绝非 JSON/未知字段/错误类型/空内容/代码块围栏，失败返回 502 且不落旧/空文件）为后端 provider 契约/单元测试范围（PR #78 bailian/meeting_minutes_test.go），本轮未切换真实系统设置，黑盒未验证。',
      },
  };
  note.fixtureProofScope = {
    proves: [
      '多段合成 TTS→本地 ASR 的真实定稿进入统一模板下载',
      '模板顺序/字段映射/未记录占位/待办三列/讨论要点与决议分栏/未知不编造',
      '会中与历史下载权限、状态提示、异步/旧档案转换/缓存/仅阶段卡片 404 等 API/UI 契约',
    ],
    doesNotProve: [
      '真实 noisy 长会议、多说话人下 provider 语义抽取的准确性与召回率',
      '真实历史旧档案转换的语义质量（本测试使用受控旧文本）',
      '仅经后端单测覆盖的百炼严格 JSON 解析（当前 provider 非 bailian）',
    ],
  };
}

async function downloadStatesAndPermissions(run) {
  const { browser, check, note } = run;
  const { page, roomId, meetingToken, portalUsername, portalPassword } = await run.room({
    withSpeech: true,
    speechSegments: historyCardSegments.map(({ name, sentence }) => ({ name, sentence })),
  });
  const canPlay = await page.evaluate(() => typeof window.__playSyntheticSpeechSegment === 'function');
  if (!canPlay) return run.skip('合成语音播放夹具未就绪，无转写状态未验证');
  const minutes = await openMinutesAndWait(page, meetingToken, check, note);
  if (!minutes) return;
  // Do not play any synthetic speech segment: staged silence => no finalized transcript.
  await page.waitForTimeout(1500);
  const finalsBefore = await readFinals(page);
  note.emptyTranscriptFinals = finalsBefore.length;
  check(finalsBefore.length === 0, '无转写场景在未播放语音前已出现 ASR 定稿');
  const summaryPath = '/api/insights/minutes/meeting-summary';
  const summaryRequests = [];
  const onRequest = (request) => {
    if (new URL(request.url()).pathname === summaryPath && request.method() === 'POST') summaryRequests.push(Date.now());
  };
  page.on('request', onRequest);
  const download = minutes.locator('header [data-minutes-header-download], header button[aria-label="下载会议纪要"]').first();
  const downloadVisible = await waitFor(download, 'visible', 4000);
  check(downloadVisible, '会中会议纪要标题栏缺少「下载会议纪要」按钮');
  if (downloadVisible) {
    let downloaded = false;
    const onDownload = () => { downloaded = true; };
    page.on('download', onDownload);
    try {
      await download.click();
      const prompt = await poll(async () => {
        const loc = page.getByText('暂无可用转写，无法生成会议纪要', { exact: false }).filter({ visible: true }).first();
        if (await loc.count()) return (await loc.innerText().catch(() => '')).trim();
        return null;
      }, 4000, 100);
      await page.waitForTimeout(400);
      const restored = await download.isEnabled().catch(() => false);
      note.noTranscriptUi = { prompt: prompt || '', requestDelta: summaryRequests.length, downloaded, restored };
      check(Boolean(prompt && /暂无可用转写，无法生成会议纪要/.test(prompt)),
        '会中无可用转写提示不是「暂无可用转写，无法生成会议纪要」');
      check(summaryRequests.length <= 1,
        `会中无可用转写时发起了多余请求（应至多 1 次以取得 409 no_transcript 提示，实际 ${summaryRequests.length}）`);
      check(!downloaded, '会中无可用转写时仍触发了文件下载');
      check(restored, '会中无可用转写提示后下载按钮未恢复');
    } finally {
      page.off('download', onDownload);
    }
    const directApi = await fixture.minutesApi(page, meetingToken, 'POST', '/minutes/meeting-summary');
    note.noTranscriptApi = { status: directApi.status, code: directApi.json?.code ?? null };
    check(directApi.status === 409 && directApi.json?.code === 'no_transcript',
      `无转写直接调用会中下载接口未返回 409 no_transcript（实际 ${directApi.status}/${directApi.json?.code || ''}）`);
  }
  page.off('request', onRequest);

  // End room without minutes; history knows no minutes should hide download; stale state should prompt & refresh.
  const endRes = await fixture.postSigned('/auth/room/endRoom', { room_id: roomId });
  note.endRoomHttp = endRes.status;
  check(endRes.status === 200, '结束测试会议失败');
  const login = await fixture.nodePortalApi(null, 'POST', '/api/v1/auth/login', { username: portalUsername, password: portalPassword });
  const portalToken = login.json?.token || '';
  check(login.status === 200 && Boolean(portalToken), '测试房主门户登录失败');
  const historyItem = portalToken ? await poll(async () => {
    const history = await fixture.nodePortalApi(portalToken, 'GET', `/api/v1/meetings/history?page=1&page_size=10&keyword=${encodeURIComponent(note.roomTitle)}`);
    const item = history.json?.meetings?.find((meeting) => String(meeting.room_id) === String(roomId));
    return item && item.status === 'ended' ? item : null;
  }, 45000, 1500) : null;
  note.noMinutesHistoryItem = historyItem ? {
    status: historyItem.status, has_minutes: historyItem.has_minutes, minutes_status: historyItem.minutes_status,
  } : null;
  check(Boolean(historyItem) && historyItem.has_minutes !== true, '无纪要测试会议的 ended 历史项 has_minutes 应为 false');
  if (historyItem) {
    check(historyItem.minutes_status === 'none', `无纪要历史项 minutes_status 应为 none（实际 ${historyItem.minutes_status}）`);
  }
  if (!historyItem) return;
  const noMinutesApi = await portalApiRaw(portalToken, 'GET', `/api/v1/meetings/${roomId}/minutes-download`);
  note.noMinutesApi404 = {
    status: noMinutesApi.status,
    code: noMinutesApi.json?.code ?? null,
    error: noMinutesApi.json?.error ?? null,
    msg: noMinutesApi.json?.msg ?? null,
  };
  check(noMinutesApi.status === 404 && noMinutesApi.json?.code === 'minutes_not_found' &&
    noMinutesApi.json?.error === 'minutes_not_found' && noMinutesApi.json?.msg === '暂无会议纪要',
  `无纪要历史下载未返回 404 {code:minutes_not_found,error:minutes_not_found,msg:暂无会议纪要}（实际 ${noMinutesApi.status}/${noMinutesApi.json?.code || ''}/${noMinutesApi.json?.error || ''}/${noMinutesApi.json?.msg || ''}）`);

  const portalContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  try {
    const portalPage = await portalContext.newPage();
    portalPage.setDefaultTimeout(15000);
    let injectStale = false;
    const historyCalls = [];
    await portalPage.route('**/api/v1/meetings/history**', async (route) => {
      historyCalls.push(Date.now());
      const response = await route.fetch();
      let json = null;
      try { json = await response.json(); } catch { json = null; }
      if (json && injectStale) {
        for (const meeting of json.meetings || []) {
          if (String(meeting.room_id) === String(roomId)) {
            meeting.has_minutes = true;
            meeting.minutes_status = 'ready';
          }
        }
      }
      await route.fulfill({ response, json });
    });
    await portalPage.goto(`${fixture.webBaseUrl}/portal.html#/login`, { waitUntil: 'domcontentloaded' });
    await portalPage.locator('#login-username').fill(portalUsername);
    await portalPage.locator('#login-password').fill(portalPassword);
    await portalPage.getByRole('button', { name: '登录', exact: true }).first().click();
    await portalPage.getByRole('tablist', { name: '我的会议列表' }).waitFor({ state: 'visible', timeout: 15000 });
    await portalPage.getByRole('tab', { name: '会议历史', exact: true }).click();
    await portalPage.waitForTimeout(1200);
    const titleVisible = await waitFor(portalPage.getByRole('heading', { name: note.roomTitle, exact: true }).first(), 'visible', 10000);
    const downloadSelector = '[data-history-minutes-download]:visible, button[aria-label="下载会议纪要"]:visible';
    const hiddenWhenKnownNoMinutes = (await portalPage.locator(downloadSelector).count()) === 0;
    note.historyNoMinutes = { titleVisible, hiddenWhenKnownNoMinutes };
    check(titleVisible, '无纪要测试会议未出现在历史列表');
    check(hiddenWhenKnownNoMinutes, '历史明知无纪要时仍显示下载入口');

    // Simulate stale list state: API says has_minutes=true while server has no minutes.
    injectStale = true;
    const refreshBtn = portalPage.locator('button[aria-label="刷新会议列表"]:visible').first();
    if (await refreshBtn.count()) await refreshBtn.click().catch(() => {});
    await portalPage.waitForTimeout(1200);
    const staleDownload = portalPage.locator(downloadSelector).first();
    const staleVisible = await waitFor(staleDownload, 'visible', 5000);
    note.staleHistory = { injectedDownloadVisible: staleVisible };
    check(staleVisible, '过期状态（注入 has_minutes=true）未渲染下载入口，无法验证过期无纪要提示');
    if (staleVisible) {
      injectStale = false;
      let staleDownloaded = false;
      const onStaleDownload = () => { staleDownloaded = true; };
      portalPage.on('download', onStaleDownload);
      try {
        const callsBeforeClick = historyCalls.length;
        await staleDownload.click();
        const prompt = await poll(async () => {
          const loc = portalPage.getByText('暂无会议纪要', { exact: false }).filter({ visible: true }).first();
          if (await loc.count()) return (await loc.innerText().catch(() => '')).trim();
          return null;
        }, 5000, 120);
        await portalPage.waitForTimeout(1500);
        const hiddenAfterRefresh = (await portalPage.locator(downloadSelector).count()) === 0;
        note.staleHistory = {
          ...note.staleHistory,
          prompt: prompt || '',
          downloaded: staleDownloaded,
          hiddenAfterRefresh,
          historyCallsAfterClick: historyCalls.length - callsBeforeClick,
        };
        check(Boolean(prompt && /暂无会议纪要/.test(prompt)), '列表状态过期且服务端确认无纪要时未提示「暂无会议纪要」');
        check(!staleDownloaded, '过期无纪要时仍下载了空文件/旧文件');
        check(hiddenAfterRefresh, '过期无纪要刷新后下载入口仍未隐藏');
      } finally {
        portalPage.off('download', onStaleDownload);
      }
    }
    await portalPage.unroute('**/api/v1/meetings/history**').catch(() => {});
    await run.screenshot(portalPage, 'stale-no-minutes', undefined);
  } finally {
    await portalContext.close().catch(() => {});
  }
  note.roleChangeRecheck = {
    verified: false,
    reason: '本用例验证主持人/普通参会者固定权限与历史无纪要/过期状态；下载图标随在线角色变化即时重判因无稳定角色切换入口未单独验证。',
  };
}

// ---------------------------------------------------------------------------
// 入口/健康检查与运行器（与既有 R6/R7 脚本一致）
// ---------------------------------------------------------------------------
async function checkHealth(url) {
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
const resultPath = path.join(outDir, 'round8-results.json');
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
          const title = fixture.dbQuery(`SELECT room_title FROM pnm_room_info WHERE roomId='${room.roomId}' ORDER BY id DESC LIMIT 1;`).trim();
          const created = fixture.dbQuery(`SELECT created FROM pnm_room_info WHERE roomId='${room.roomId}' ORDER BY id DESC LIMIT 1;`).trim();
          note.roomId = room.roomId;
          note.roomTitle = title;
          note.roomCreatedDb = created;
          note.portalUsername = room.portalUsername;
        } catch { /* evidence best-effort */ }
        note.stage = '已加入测试会议';
        note.provider = currentNotesProvider();
        note.cacheColumnsPresent = hasMinutesCacheColumns();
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
        if (run.page && !run.page.isClosed()) {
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
const testMinutesCleanup = { sids: 0, entriesDeleted: 0, documentsDeleted: 0 };
if (fixture && testRoomSids.size > 0) {
  try {
    for (const sid of testRoomSids) {
      if (!/^[a-f0-9-]{20,40}$/i.test(sid)) continue;
      const count = Number(fixture.dbQuery(`SELECT COUNT(*) FROM pnm_meeting_minutes_entries WHERE room_sid='${sid}';`) || 0);
      const beforeDocs = Number(fixture.dbQuery(`SELECT COUNT(*) FROM pnm_meeting_minutes WHERE room_sid='${sid}';`) || 0);
      fixture.dbQuery(`DELETE FROM pnm_meeting_minutes_entries WHERE room_sid='${sid}';`);
      fixture.dbQuery(`DELETE FROM pnm_meeting_minutes WHERE room_sid='${sid}';`);
      testMinutesCleanup.sids += 1;
      testMinutesCleanup.entriesDeleted += count;
      testMinutesCleanup.documentsDeleted += beforeDocs;
    }
  } catch {
    testMinutesCleanup.error = '测试房转写/纪要数据清理失败';
  }
}
const counts = Object.fromEntries(['pass', 'fail', 'unverified'].map((key) => [key, results.filter((r) => r.status === key).length]));
const cleanupFailed = cleanup?.error || cleanup?.leftoverRunningTestRooms || cleanup?.leftoverTestUsers || testMinutesCleanup.error;
const exitCode = counts.fail || cleanupFailed ? 1 : counts.unverified ? 2 : 0;
await writeResults({ counts, exitCode, cleanup, testMinutesCleanup });
console.log(`通过 ${counts.pass}，失败 ${counts.fail}，未验证 ${counts.unverified}；证据：${outDir}`);
process.exitCode = exitCode;
