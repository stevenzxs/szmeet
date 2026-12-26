#!/usr/bin/env node
/**
 * 会议预定新开窗口、Message/Toast 浮层提示与预定/历史列表刷新黑盒回归脚本
 * （test-bot 用户明确反馈问题自动收录用例 TC-MT-001 ~ TC-MT-005）
 *
 * 来源：2026-12-24 用户测试反馈 3 组问题：
 *  1) #/manager 会议预定点击「进入会议」期望新开窗口进入会议；
 *  2) 复制链接等提示在页面插入内联提示信息导致原页面抖动，期望统一用 Message 浮层展示；
 *  3) #/manager 取消预定后 #/home 预定会议不刷新；在「预定会议」左侧加刷新图标按钮，一键同时刷新预定与历史两个列表。
 *
 * 用法（在仓库根目录执行）：
 *   node docs/test/verify-meeting-toast-refresh-ui.mjs                     # 跑全部 5 条用例
 *   node docs/test/verify-meeting-toast-refresh-ui.mjs --case TC-MT-002    # 单跑指定用例
 *   node docs/test/verify-meeting-toast-refresh-ui.mjs --out-dir <目录>    # 自定义证据目录（默认 gitignored artifacts/test-reports/mt-latest）
 *
 * 边界与安全：
 *  - 只针对本地测试入口（默认 https://lan-meet.whclaw.top，可用 PNM_WEB_URL 覆盖为 localhost/本地私网地址，拒绝生产/公网地址）；
 *  - 原生 Chromium，不跳过 TLS 证书校验（不开启 ignoreHTTPSErrors）；授予本地 origin 剪贴板权限以真实触发复制提示；
 *  - 通过项目官方本地测试入口（scripts/smoke-portal.mjs 的 registerViaUi）注册临时账号并只在本地 dev DB 提权为 admin；
 *  - 测试创建的预定会议只用于功能验证，进入会议打开的弹窗及时关闭；全局 finally 结束所有测试房间（签名 EndRoom）、取消预定并安全清理测试预定行与临时账号；
 *  - 不调用百炼 ASR、不改 SMTP 设置、不改产品源码；日志/JSON 严格脱敏（不输出密码、JWT、access_token、API Key/Secret）。
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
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

const CASE_IDS = ['TC-MT-001', 'TC-MT-002', 'TC-MT-003', 'TC-MT-004', 'TC-MT-005', 'TC-MT-006'];
const CASE_NAMES = {
  'TC-MT-001': '会议预定页点击「进入会议」（主按钮与更多操作菜单）新开窗口进入会议，原管理页不跳转',
  'TC-MT-002': '复制链接/邀请提示统一用 Message 浮层展示且原页面零抖动（会议预定页与首页）',
  'TC-MT-003': '其他页面提示同样使用 Message 浮层且不抖动（会议历史导出提示与首页预定成功提示）',
  'TC-MT-004': '首页「预定会议」左侧新增刷新图标按钮，一次点击同时刷新预定会议与会议历史列表',
  'TC-MT-005': '双标签页闭环：后台取消预定后回到首页点刷新即移除并进入历史，后端列表联动与防缓存契约',
  'TC-MT-006': '首页刷新会议图标按钮点击后有可见刷新反馈（按钮忙碌/旋转或 Message 提示），且真实拉新两端会议列表',
};
const argv = process.argv.slice(2);
const caseIdx = argv.indexOf('--case');
const onlyCase = caseIdx >= 0 ? argv[caseIdx + 1] : null;
if (onlyCase && !CASE_IDS.includes(onlyCase)) {
  console.error(`未知用例 ${onlyCase}（可选：${CASE_IDS.join(', ')}）`);
  process.exit(2);
}

const outIdx = argv.indexOf('--out-dir');
const outDir = path.resolve(repoRoot, outIdx >= 0 ? argv[outIdx + 1] : 'artifacts/test-reports/mt-latest');
fs.mkdirSync(outDir, { recursive: true });

function redact(s) {
  const secrets = [envFile.MARIADB_ROOT_PASSWORD, envFile.API_SECRET].filter(Boolean)
    .map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  let out = String(s)
    .replace(/access_token=[^\s"'&)#]+/g, 'access_token=<redacted>')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>')
    .replace(/MtTest![A-Za-z0-9]+/g, '<redacted-pwd>');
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
  const ordered = onlyCase ? list : CASE_IDS.map((id) => list.find((r) => r.id === id)).filter(Boolean);
  fs.writeFileSync(
    path.join(outDir, 'mt-results.json'),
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

async function endRoomByApi(roomId) {
  const apiKey = envFile.API_KEY || '';
  const secret = envFile.API_SECRET || '';
  if (!apiKey || !secret || !roomId) return false;
  const body = JSON.stringify({ roomId });
  const sig = crypto.createHmac('sha256', secret).update(body).digest('hex');
  try {
    const res = await fetch('http://127.0.0.1:18080/auth/room/endRoom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'API-KEY': apiKey, 'HASH-SIGNATURE': sig },
      body,
    });
    return res.status === 200;
  } catch {
    return false;
  }
}

const trackedUsernames = new Set();
const trackedMeetings = new Map(); // id(string) -> { id, room_id, title }

async function cleanupAllTestData(page) {
  // 1) End all rooms created for tests via signed server API (idempotent)
  for (const m of trackedMeetings.values()) {
    if (m.room_id) await endRoomByApi(m.room_id);
  }
  // 2) Cancel any still-cancellable scheduled meeting via admin API
  if (page) {
    for (const m of trackedMeetings.values()) {
      try {
        await api(page, 'DELETE', `/api/v1/admin/meetings/scheduled/${encodeURIComponent(m.id)}`);
      } catch {
        // ignore
      }
    }
  }
  // 3) Safely remove test scheduled_meetings rows that have no recordings/artifacts and no running rooms (avoid FK issues)
  const ids = [...trackedMeetings.values()].map((m) => Number(m.id)).filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length) {
    try {
      const idList = ids.join(',');
      const tables = runDbSql('SHOW TABLES;').split(/\r?\n/).map((s) => s.trim());
      if (tables.includes('pnm_scheduled_meetings')) {
        const safeRows = runDbSql(`
          SELECT sm.id FROM pnm_scheduled_meetings sm
          WHERE sm.id IN (${idList})
            AND sm.status IN ('cancelled','ended')
            AND NOT EXISTS (SELECT 1 FROM pnm_recordings r WHERE r.room_id = sm.room_id)
            AND NOT EXISTS (SELECT 1 FROM pnm_room_artifacts a WHERE a.room_id = sm.room_id)
            AND NOT EXISTS (SELECT 1 FROM pnm_room_info ri WHERE ri.roomId = sm.room_id AND ri.is_running = 1)
        `).split(/\r?\n/).map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0);
        if (safeRows.length) {
          runDbSql(`DELETE FROM pnm_scheduled_meetings WHERE id IN (${safeRows.join(',')});`);
        }
      }
    } catch (err) {
      console.error(redact('清理测试预定记录时跳过 SQL 删除（不影响测试结果）: ' + String(err.message || err).split('\n')[0]));
    }
  }
  // 4) Delete temporary admin user rows by exact whitelisted username
  const safeNames = [...trackedUsernames].filter((u) => /^[a-z0-9_]{1,48}$/.test(u));
  if (safeNames.length) {
    try {
      runDbSql(`DELETE FROM pnm_product_users WHERE username IN (${safeNames.map((u) => `'${u}'`).join(',')});`);
    } catch (err) {
      console.error(redact('清理临时测试账号失败: ' + String(err.message || err).split('\n')[0]));
    }
  }
}

/** 浏览器内原生 fetch，不触发 apiRequest 的 401 清 session 副作用；绝不带出 token */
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
          delete data.host_key;
          delete data.access_token;
        }
        return { status: res.status, data, cacheControl: res.headers.get('cache-control') || '' };
      } catch (e) {
        return { status: 0, error: String(e && e.message ? e.message : e), cacheControl: '' };
      }
    },
    { method, apiPath, body, token },
  );
}

async function createScheduleViaApi(page, title, offsetMinutes = 20) {
  const startISO = new Date(Date.now() + offsetMinutes * 60 * 1000).toISOString();
  const r = await api(page, 'POST', '/api/v1/meetings/schedule', {
    title,
    start_time: startISO,
    duration_minutes: 30,
  });
  const m = r.data && r.data.meeting ? r.data.meeting : null;
  if (m && m.id) {
    trackedMeetings.set(String(m.id), { id: m.id, room_id: m.room_id, title: m.title });
  }
  return { status: r.status, data: r.data, meeting: m };
}

async function ensureManagerSection(page, label) {
  await page.goto(`${webBaseUrl}/portal.html#/manager`, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('nav[aria-label="管理后台菜单"]').first().waitFor({ state: 'visible', timeout: 25000 });
  await page.waitForTimeout(1200);
  await page.locator('nav[aria-label="管理后台菜单"]').getByRole('button', { name: label, exact: true }).first().click();
  await page.waitForTimeout(1400);
}

async function ensureHomePage(page) {
  await page.goto(`${webBaseUrl}/portal.html#/home`, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: '预定会议', exact: true }).waitFor({ state: 'visible', timeout: 20000 });
  await page.waitForTimeout(1200);
}

/**
 * 给通知区域下方的稳定外层容器打锚点标记：
 * mode = 'card'：选中列表/表格卡片 AdminDataCard 外层容器（位于内联 notice <p> 下方，其 top 只受上方 notice 增删影响）；
 * mode = 'home-list'：选中 #/home tablist 下方的列表容器（紧随 notice 区域之后）。
 */
async function markLayoutAnchor(page, mode) {
  return page.evaluate((m) => {
    document.querySelectorAll('[data-mt-anchor]').forEach((el) => el.removeAttribute('data-mt-anchor'));
    const main = document.querySelector('[data-admin-shell] main');
    let anchor = null;
    if (m === 'card' && main) {
      const inner = main.querySelector('table, article, [data-meeting-card]');
      if (inner) {
        let el = inner.parentElement;
        while (el && el !== main) {
          const cs = getComputedStyle(el);
          if (parseFloat(cs.borderTopWidth) > 0 && parseFloat(cs.borderTopLeftRadius) > 0) {
            anchor = el;
            break;
          }
          el = el.parentElement;
        }
        if (!anchor) anchor = el || inner.parentElement || main;
      } else {
        // 空列表时退化为包含空态提示的卡片容器
        const box = main.querySelector('div.border, div.rounded-\\[10px\\]');
        anchor = box || main;
      }
    } else if (m === 'home-list') {
      const tablist = document.querySelector('[role="tablist"][aria-label="我的会议列表"]');
      const section = tablist ? tablist.closest('section') : null;
      if (section) {
        const candidates = Array.from(section.children).filter((c) => c.className && String(c.className).includes('mt-6'));
        anchor = candidates[0] || section;
      }
    }
    if (!anchor) return { ok: false, docTop: 0, h: 0 };
    anchor.setAttribute('data-mt-anchor', '1');
    window.scrollTo(0, 0);
    const r = anchor.getBoundingClientRect();
    return { ok: true, docTop: Number((r.top + window.scrollY).toFixed(2)), h: Math.round(r.height) };
  }, mode);
}

/**
 * 在提示出现后连续采样 durationMs 毫秒，测量：
 * - 含 targetText 的可见提示是否出现、是否位于 position: fixed 浮层内、是否有 status/aria-live；
 * - 同一锚点 DOM 节点相对文档顶部的 docTop 在出现/持续/消失全过程的最大偏移 maxShiftPx；
 * - 提示是否自动消失（末尾窗口内无可见提示）。
 */
async function sampleToastAndLayout(page, targetText, durationMs = 4300, beforeDocTop = null) {
  return page.evaluate(
    async ({ text, dur, beforeTop }) => {
      const isVisibleEl = (el) => {
        if (!el || !(el instanceof HTMLElement)) return false;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
        return el.getClientRects().length > 0;
      };
      const findToastEl = () => {
        const all = Array.from(document.querySelectorAll('body *')).filter(
          (el) => isVisibleEl(el) && (el.innerText || '').includes(text),
        );
        if (!all.length) return null;
        // 取最内层（文本最贴近提示本身且没有同样包含文本的子元素）节点
        all.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
        for (const cand of all) {
          const childAlsoMatches = Array.from(cand.children).some(
            (ch) => isVisibleEl(ch) && (ch.innerText || '').includes(text),
          );
          if (!childAlsoMatches) return cand;
        }
        return all[0];
      };
      const inspect = () => {
        const el = findToastEl();
        const anchor = document.querySelector('[data-mt-anchor]');
        const docTop = anchor ? Number((anchor.getBoundingClientRect().top + window.scrollY).toFixed(2)) : null;
        const h = anchor ? Math.round(anchor.getBoundingClientRect().height) : null;
        if (!el) return { found: false, fixed: false, statusLive: false, tag: '', docTop, h };
        let cur = el;
        let fixed = false;
        let statusLive = false;
        let fixedTag = '';
        while (cur && cur !== document.documentElement) {
          const cs = getComputedStyle(cur);
          if (cs.position === 'fixed') {
            fixed = true;
            fixedTag = `${cur.tagName.toLowerCase()}.${String(cur.className).slice(0, 60)}`;
          }
          const role = cur.getAttribute && cur.getAttribute('role');
          if (role === 'status' || role === 'alert' || cur.getAttribute('aria-live')) statusLive = true;
          if (cur === document.body) break;
          cur = cur.parentElement;
        }
        return { found: true, fixed, statusLive, tag: fixedTag, docTop, h };
      };

      const samples = [];
      const start = performance.now();
      await new Promise((resolve) => {
        const tick = () => {
          const dt = Math.round(performance.now() - start);
          samples.push({ dt, ...inspect() });
          if (dt >= dur) resolve();
          else setTimeout(tick, 50);
        };
        tick();
      });

      const found = samples.filter((s) => s.found);
      const maxDocTop = samples.reduce((acc, s) => (s.docTop !== null ? Math.max(acc, s.docTop) : acc), -Infinity);
      const minDocTop = samples.reduce((acc, s) => (s.docTop !== null ? Math.min(acc, s.docTop) : acc), Infinity);
      const baseTop = samples.length && samples[0].docTop !== null ? samples[0].docTop : 0;
      const effectiveBase = beforeTop !== null && beforeTop !== undefined ? beforeTop : baseTop;
      const maxShiftPx = maxDocTop !== -Infinity ? Number(Math.max(Math.abs(maxDocTop - effectiveBase), Math.abs(minDocTop - effectiveBase)).toFixed(2)) : 9999;
      const tailSamples = samples.filter((s) => s.dt >= dur - 450);
      const visibleAtEnd = tailSamples.some((s) => s.found);
      const fixedRatio = found.length ? found.filter((s) => s.fixed).length / found.length : 0;
      const statusRatio = found.length ? found.filter((s) => s.statusLive).length / found.length : 0;
      return {
        totalSamples: samples.length,
        foundFrames: found.length,
        fixedRatio: Number(fixedRatio.toFixed(2)),
        statusRatio: Number(statusRatio.toFixed(2)),
        maxShiftPx,
        baseTop: effectiveBase,
        minDocTop: minDocTop === Infinity ? null : minDocTop,
        maxDocTop: maxDocTop === -Infinity ? null : maxDocTop,
        visibleAtEnd,
        sampleTag: (found[0] && found[0].tag) || '',
        brief: samples.filter((_, i) => i % 20 === 0),
      };
    },
    { text: targetText, dur: durationMs, beforeTop: beforeDocTop },
  );
}

function judgeToastProbe(probe) {
  const fails = [];
  if (probe.foundFrames < 4) {
    fails.push(`点击后未观测到提示文案出现（有效帧=${probe.foundFrames}/${probe.totalSamples}）`);
  } else {
    if (probe.fixedRatio < 0.9) {
      fails.push(`提示未使用 fixed 定位浮层（fixed 容器比例=${probe.fixedRatio}，疑似仍在文档流内联插入导致抖动，锚点偏移范围=[${probe.minDocTop}, ${probe.maxDocTop}]）`);
    }
    if (probe.statusRatio < 0.9) {
      fails.push(`提示缺少可访问状态语义 role="status"/role="alert"/aria-live（比例=${probe.statusRatio}）`);
    }
  }
  if (probe.maxShiftPx > 1) {
    fails.push(`提示出现/消失引起原页面布局抖动：锚点文档位置最大偏移=${probe.maxShiftPx}px（要求 ≤1px，基线=${probe.baseTop}，实测范围=[${probe.minDocTop}, ${probe.maxDocTop}]）`);
  }
  if (probe.visibleAtEnd) {
    fails.push('提示在 4 秒内未自动消失（末尾仍可见）');
  }
  return fails;
}

/** 精确定位符合位置要求的刷新按钮 Locator（与 evaluate 检查使用同一判据） */
async function locateRefreshButtonNearTab(page) {
  const info = await page.evaluate(() => {
    const tab = Array.from(document.querySelectorAll('[role="tab"], button')).find(
      (b) => (b.innerText || '').trim() === '预定会议',
    );
    if (!tab) return { ok: false, reason: '未找到「预定会议」tab' };
    const tr = tab.getBoundingClientRect();
    const btns = Array.from(document.querySelectorAll('button')).map((b, idx) => ({ b, idx }));
    const matches = [];
    for (const { b, idx } of btns) {
      const aria = b.getAttribute('aria-label') || '';
      const title = b.getAttribute('title') || '';
      if (!aria.includes('刷新') && !title.includes('刷新')) continue;
      const r = b.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(b).visibility === 'hidden') continue;
      const centerYDiff = Math.abs(r.top + r.height / 2 - (tr.top + tr.height / 2));
      const leftOfTab = r.right <= tr.left + 16; // 整体在 tab 左侧（允许少量相邻间距容差）
      matches.push({ idx, aria: aria || title, hasSvg: Boolean(b.querySelector('svg')), centerYDiff, leftOfTab, tabLeft: tr.left, btnRight: r.right });
    }
    const good = matches.find((m) => m.leftOfTab && m.centerYDiff < 35) || null;
    return { ok: Boolean(good), good, matches };
  });
  if (!info.ok) return { locator: null, info };
  return { locator: page.locator('button').nth(info.good.idx), info };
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
  const adminName = `mt_admin_${suffix}`.slice(0, 32);
  const adminPassword = `MtTest!${suffix}aA1`;
  trackedUsernames.add(adminName);

  let ctx = null;
  let page = null;
  const certErrors = [];

  try {
    ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(webBaseUrl).origin });
    page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    page.on('requestfailed', (r) => {
      const e = r.failure()?.errorText || '';
      if (e.includes('ERR_CERT') || e.includes('ERR_SSL')) certErrors.push(e);
    });

    await registerViaUi(page, adminName, `${adminName}@example.com`, adminPassword);
    promoteTempUserToAdmin(adminName);

    // ------------------------------------------------------------------
    // TC-MT-001 进入会议新开窗口（主按钮 + 下拉菜单）
    // ------------------------------------------------------------------
    if (shouldRun('TC-MT-001')) {
      const fails = [];
      const check = (cond, msg) => { if (!cond) fails.push(msg); };
      const resultsPerMode = [];
      try {
        const modes = [
          { key: 'action', label: '列表操作区主按钮' },
          { key: 'dropdown', label: '更多操作下拉菜单' },
        ];
        for (const mode of modes) {
          const title = `mt_open_${mode.key}_${suffix}`;
          const created = await createScheduleViaApi(page, title, 20);
          check(Boolean(created.meeting && created.meeting.id), `${mode.label}：创建测试预定会议失败（HTTP ${created.status}）`);
          if (!created.meeting) continue;

          // 每次独立干净进入会议预定页（防止上一模式若旧实现跳转走影响下一次）
          await page.goto(`${webBaseUrl}/portal.html#/manager`, { waitUntil: 'domcontentloaded' });
          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.locator('nav[aria-label="管理后台菜单"]').first().waitFor({ state: 'visible', timeout: 20000 });
          await page.locator('nav[aria-label="管理后台菜单"]').getByRole('button', { name: '会议预定', exact: true }).click();

          const card = page.locator('[data-admin-shell] main article').filter({ hasText: title }).first();
          await card.waitFor({ state: 'visible', timeout: 15000 });
          await page.waitForTimeout(400);

          const pagesBefore = new Set(ctx.pages());
          let popupPromise = ctx.waitForEvent('page', { timeout: 9000 }).catch(() => null);

          if (mode.key === 'action') {
            await card.getByRole('button', { name: '进入会议', exact: true }).first().click();
          } else {
            await card.getByRole('button', { name: `${title} 更多操作` }).click();
            await page.getByRole('menuitem', { name: '进入会议', exact: true }).click();
          }

          const newPage = await popupPromise;
          await page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
          await page.waitForTimeout(2000);

          const origUrl = page.url();
          const origInAdmin = (await page.locator('[data-admin-shell]').count().catch(() => 0)) > 0;
          const adminStillOnSchedule = await page.locator('nav[aria-label="管理后台菜单"]').first().isVisible().catch(() => false);

          let newUrlSummary = '未打开新窗口';
          let newPageOriginOk = false;
          if (newPage) {
            await newPage.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
            await newPage.waitForTimeout(800);
            try {
              const u = new URL(newPage.url());
              newUrlSummary = `${u.origin}${u.pathname}（query 参数已脱敏省略）`;
              newPageOriginOk = u.origin === new URL(webBaseUrl).origin && !newPage.url().includes('#/manager');
            } catch {
              newUrlSummary = '无法解析新窗口 URL';
            }
          }

          check(Boolean(newPage), `「进入会议」（${mode.label}）未新开窗口/标签页，未触发 context 的 page 事件`);
          check(
            origUrl.includes('#/manager') && !origUrl.includes('access_token') && origInAdmin && adminStillOnSchedule,
            `原管理页未保留在会议预定页：点击后原页面 url=${redact(origUrl).split('?')[0]}${origUrl.includes('#') ? '#' + origUrl.split('#')[1] : ''}，仍在后台外壳=${origInAdmin}，菜单可见=${adminStillOnSchedule}`,
          );
          if (newPage) {
            check(newPageOriginOk, `${mode.label} 新窗口未打开到会议端页面（实际=${newUrlSummary}）`);
          }

          resultsPerMode.push({
            mode: mode.label,
            newPageOpened: Boolean(newPage),
            origPageKeptOnManager: origUrl.includes('#/manager') && !origUrl.includes('access_token'),
            origStillAdminShell: origInAdmin,
            newUrlSummary,
          });

          // 关闭本次测试打开的所有新页面，并把原页面恢复回 #/manager（旧实现原页被跳走后恢复）
          for (const p of ctx.pages()) {
            if (!pagesBefore.has(p)) await p.close().catch(() => {});
          }
          await page.goto(`${webBaseUrl}/portal.html#/manager`, { waitUntil: 'domcontentloaded' }).catch(() => {});
          await page.waitForTimeout(500);
        }
        await page.screenshot({ path: path.join(outDir, 'TC-MT-001-manager-kept.png') }).catch(() => {});
      } catch (e) {
        fails.push(`执行异常：${e.message}`);
        // 恢复页面回管理后台，便于后续用例与 finally 清理
        await page.goto(`${webBaseUrl}/portal.html#/manager`, { waitUntil: 'domcontentloaded' }).catch(() => {});
      } finally {
        // 清理本用例产生的运行中房间（点击进会已把房间启动）
        for (const m of trackedMeetings.values()) {
          if (String(m.title).startsWith('mt_open_')) {
            await endRoomByApi(m.room_id);
          }
        }
      }
      record('TC-MT-001', fails.length === 0, fails.length ? fails.join('；') : '主按钮与更多操作菜单的「进入会议」均新开标签页进入会议端，原 #/manager 会议预定页 URL 与列表保持不动', { modes: resultsPerMode });
    }

    // ------------------------------------------------------------------
    // TC-MT-002 复制链接提示浮层化且无抖动（会议预定 + 首页）
    // ------------------------------------------------------------------
    if (shouldRun('TC-MT-002')) {
      const fails = [];
      const check = (cond, msg) => { if (!cond) fails.push(msg); };
      const probes = [];
      try {
        const tCopy = `mt_copy_${suffix}`;
        const created = await createScheduleViaApi(page, tCopy, 25);
        check(Boolean(created.meeting), '创建用于复制链接测试的预定会议失败');

        // 场景 1：#/manager 会议预定「复制链接」
        await ensureManagerSection(page, '会议预定');
        const kwInput = page.locator('#scheduled-kw');
        if (await kwInput.count()) {
          await kwInput.fill(tCopy);
          await page.locator('form[role="search"]').getByRole('button', { name: '搜索', exact: true }).click();
        }
        await page.locator('[data-admin-shell] main article').filter({ hasText: tCopy }).first().waitFor({ state: 'visible', timeout: 15000 });
        await page.waitForTimeout(500);
        const base1 = await markLayoutAnchor(page, 'card');
        check(base1.ok, '会议预定页未能标记布局锚点（数据卡片容器）');
        const copyBtn = page.locator('[data-admin-shell] main article').filter({ hasText: tCopy }).first().getByRole('button', { name: '复制链接', exact: true }).first();
        await copyBtn.scrollIntoViewIfNeeded().catch(() => {});
        await copyBtn.click();
        const p1 = await sampleToastAndLayout(page, '已复制', 4300, base1.docTop);
        const f1 = judgeToastProbe(p1);
        for (const msg of f1) fails.push(`会议预定复制链接：${msg}`);
        probes.push({ scene: '会议预定-复制链接', ...p1, fails: f1 });
        await page.screenshot({ path: path.join(outDir, 'TC-MT-002-scheduled-copy-toast.png') }).catch(() => {});

        // 场景 2：#/home 复制邀请链接
        await ensureHomePage(page);
        const homeCard = page.locator('div[data-meeting-card]').filter({ hasText: tCopy }).first();
        await homeCard.waitFor({ state: 'visible', timeout: 15000 });
        const base2 = await markLayoutAnchor(page, 'home-list');
        check(base2.ok, '首页未能标记布局锚点（列表容器）');
        const copyInviteBtn = homeCard.locator('button[aria-label*="复制"]').first();
        await copyInviteBtn.click();
        const p2 = await sampleToastAndLayout(page, '已复制', 4300, base2.docTop);
        const f2 = judgeToastProbe(p2);
        for (const msg of f2) fails.push(`首页复制邀请：${msg}`);
        probes.push({ scene: '首页-复制邀请链接', ...p2, fails: f2 });
        await page.screenshot({ path: path.join(outDir, 'TC-MT-002-home-copy-toast.png') }).catch(() => {});
      } catch (e) {
        fails.push(`执行异常：${e.message}`);
      }
      record('TC-MT-002', fails.length === 0, fails.length ? fails.join('；') : '会议预定复制链接与首页复制邀请均弹出 fixed 浮层 Message（带状态语义），出现到消失全过程列表锚点零偏移且自动消失', { probes });
    }

    // ------------------------------------------------------------------
    // TC-MT-003 其他页面提示浮层化且无抖动（会议历史导出 + 首页预定成功）
    // ------------------------------------------------------------------
    if (shouldRun('TC-MT-003')) {
      const fails = [];
      const check = (cond, msg) => { if (!cond) fails.push(msg); };
      const probes = [];
      try {
        // 先准备一条已取消会议，使会议历史列表非空（cancelled 状态会进入 ListHistory）
        const tHist = `mt_hist_${suffix}`;
        const created = await createScheduleViaApi(page, tHist, 30);
        check(Boolean(created.meeting), '准备历史测试数据失败');
        if (created.meeting) {
          await api(page, 'DELETE', `/api/v1/admin/meetings/scheduled/${created.meeting.id}`);
          await page.waitForTimeout(500);
        }

        await ensureManagerSection(page, '会议历史');
        await page.locator('[data-admin-shell] main').getByRole('button', { name: /导出记录/ }).first().waitFor({ state: 'visible', timeout: 15000 });
        await page.waitForTimeout(800);
        // 拦截临时 <a download> click 避免真实下载文件，仅触发页面 setNotice 逻辑
        await page.evaluate(() => {
          if (!window.__mtOrigAnchorClick) {
            window.__mtOrigAnchorClick = HTMLAnchorElement.prototype.click;
            HTMLAnchorElement.prototype.click = function () {
              if (this && this.download) return;
              return window.__mtOrigAnchorClick.call(this);
            };
          }
        });
        const baseH = await markLayoutAnchor(page, 'card');
        check(baseH.ok, '会议历史页未能标记布局锚点');
        await page.locator('[data-admin-shell] main').getByRole('button', { name: /导出记录/ }).first().click();
        const p3 = await sampleToastAndLayout(page, '已导出', 4300, baseH.docTop);
        await page.evaluate(() => {
          if (window.__mtOrigAnchorClick) HTMLAnchorElement.prototype.click = window.__mtOrigAnchorClick;
        });
        const f3 = judgeToastProbe(p3);
        for (const msg of f3) fails.push(`会议历史导出提示：${msg}`);
        probes.push({ scene: '会议历史-导出记录提示', ...p3, fails: f3 });
        await page.screenshot({ path: path.join(outDir, 'TC-MT-003-history-export-toast.png') }).catch(() => {});

        // 场景 2：首页「预定会议」对话框点「预定」成功后的提示（不入会、不跳转）
        await ensureHomePage(page);
        const newTitle = `mt_home_new_${suffix}`;
        await page.getByRole('button', { name: '预定会议', exact: true }).first().click();
        const dlg = page.locator('[role="dialog"][aria-label="预定会议"], [data-slot="dialog-content"]:visible').last();
        await dlg.waitFor({ state: 'visible', timeout: 8000 });
        await dlg.locator('#sch-title').fill(newTitle);
        // 对话框打开后先打锚点（对话框 fixed 不影响背景列表 top；关闭对话框后采样全程锚点不变）
        const baseH2 = await markLayoutAnchor(page, 'home-list');
        check(baseH2.ok, '首页预定前未能标记列表锚点');
        await dlg.getByRole('button', { name: '预定', exact: true }).click();
        await page.locator('[data-slot="dialog-content"]:visible, [role="dialog"]:visible').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});

        // 记录新建会议 id 以便 finally 清理
        const foundNew = await api(page, 'GET', `/api/v1/meetings/scheduled`);
        if (foundNew.data && Array.isArray(foundNew.data.meetings)) {
          const mNew = foundNew.data.meetings.find((m) => m.title === newTitle);
          if (mNew) trackedMeetings.set(String(mNew.id), { id: mNew.id, room_id: mNew.room_id, title: mNew.title });
        }

        const p4 = await sampleToastAndLayout(page, '预定成功', 4300, baseH2.docTop);
        const f4 = judgeToastProbe(p4);
        for (const msg of f4) fails.push(`首页预定成功提示：${msg}`);
        probes.push({ scene: '首页-预定成功提示', ...p4, fails: f4 });
        await page.screenshot({ path: path.join(outDir, 'TC-MT-003-home-scheduled-toast.png') }).catch(() => {});
      } catch (e) {
        fails.push(`执行异常：${e.message}`);
      }
      record('TC-MT-003', fails.length === 0, fails.length ? fails.join('；') : '会议历史导出提示与首页预定成功提示均为 fixed Message 浮层，不引起列表位置抖动且自动消失', { probes });
    }

    // ------------------------------------------------------------------
    // TC-MT-004 首页「预定会议」左侧刷新按钮一键同时刷新两个列表
    // ------------------------------------------------------------------
    if (shouldRun('TC-MT-004')) {
      const fails = [];
      const check = (cond, msg) => { if (!cond) fails.push(msg); };
      const tKeep = `mt_keep_${suffix}`;
      const tCancel = `mt_tocancel_${suffix}`;
      let cancelTarget = null;
      try {
        const c1 = await createScheduleViaApi(page, tKeep, 35);
        const c2 = await createScheduleViaApi(page, tCancel, 40);
        check(Boolean(c1.meeting && c2.meeting), '创建刷新测试会议失败');
        cancelTarget = c2.meeting;

        await ensureHomePage(page);
        // 确保初始列表已加载出两条测试会议（若初始早于创建已完成——ensureHomePage 在创建后调用会重新加载；再确认 S2 可见）
        await page.getByRole('tab', { name: '预定会议', exact: true }).click();
        const s2CardBefore = page.locator('div[data-meeting-card]').filter({ hasText: tCancel }).first();
        await s2CardBefore.waitFor({ state: 'visible', timeout: 12000 }).catch(() => {});
        const s2VisibleBefore = await s2CardBefore.isVisible().catch(() => false);
        check(s2VisibleBefore, '初始首页预定列表未显示刚创建的测试会议');

        // 查找刷新图标按钮
        const { locator: refreshBtn, info } = await locateRefreshButtonNearTab(page);
        check(Boolean(refreshBtn), `「预定会议」左侧未找到刷新图标按钮（要求 aria-label/title 含「刷新」、带图标且在预定会议 tab 左侧同一行；实测匹配=${JSON.stringify(info.matches || [])}）`);

        // 在后台通过 API 取消 S2（不经页面按钮），使服务端状态变化：预定减少、历史增加
        if (cancelTarget) {
          const delR = await api(page, 'DELETE', `/api/v1/meetings/scheduled/${cancelTarget.id}`);
          check(delR.status === 200, `后台取消测试预定 S2 失败（HTTP ${delR.status}）`);
        }

        // 统计点击刷新后两个列表接口的请求次数
        const reqCount = { scheduled: 0, history: 0 };
        const onReq = (req) => {
          const u = req.url();
          if (req.method() !== 'GET') return;
          if (/\/api\/v1\/meetings\/scheduled(\?|$)/.test(u)) reqCount.scheduled += 1;
          if (/\/api\/v1\/meetings\/history(\?|$)/.test(u)) reqCount.history += 1;
        };
        page.on('request', onReq);
        try {
          if (refreshBtn) {
            await refreshBtn.click();
          }
          await page.waitForTimeout(2500);
        } finally {
          page.off('request', onReq);
        }

        check(reqCount.scheduled >= 1, `点击刷新后未重新请求预定会议接口 GET /api/v1/meetings/scheduled（次数=${reqCount.scheduled}）`);
        check(reqCount.history >= 1, `点击刷新后未同时重新请求会议历史接口 GET /api/v1/meetings/history（次数=${reqCount.history}，要求一次点击同时刷新两个列表）`);

        // 当前停留在「预定会议」tab 验证 DOM 已更新（S2 消失）
        const s2After = await page.locator('div[data-meeting-card]').filter({ hasText: tCancel }).count();
        const stillShowsCancelItem = await page.evaluate((t) => {
          const cards = Array.from(document.querySelectorAll('div[data-meeting-card]'));
          return cards.some((c) => (c.innerText || '').includes(t) && c.getClientRects().length > 0);
        }, tCancel);
        check(!stillShowsCancelItem && s2After === 0, `点击刷新后首页「预定会议」列表仍显示已取消的会议「${tCancel}」（匹配卡片数=${s2After}）`);

        // 切到「会议历史」tab，无需再点刷新/重载即能看到已取消的 S2
        await page.getByRole('tab', { name: '会议历史', exact: true }).click();
        await page.waitForTimeout(800);
        const histText = await page.evaluate(() => {
          const sec = document.querySelector('[role="tablist"][aria-label="我的会议列表"]')?.closest('section');
          return sec ? (sec.innerText || '').replace(/\s+/g, ' ') : '';
        });
        check(histText.includes(tCancel), `切到「会议历史」tab 未立即看到已取消的测试会议「${tCancel}」（历史列表未同步刷新）`);
        check(/已取消|已结束/.test(histText), '会议历史中新取消的会议未显示状态标签（已取消/已结束）');

        await page.screenshot({ path: path.join(outDir, 'TC-MT-004-home-history-after-refresh.png') }).catch(() => {});
        record('TC-MT-004', fails.length === 0, fails.length ? fails.join('；') : '刷新图标按钮位于「预定会议」左侧且带图标，一次点击同时重新请求 scheduled 与 history 接口，预定列表移除取消项、历史列表无需重载即可见「已取消」记录', { reqCount, refreshInfo: info.good || null, s2CardsAfter: s2After });
      } catch (e) {
        fails.push(`执行异常：${e.message}`);
        record('TC-MT-004', false, fails.join('；'), { refreshInfo: null });
      }
    }

    // ------------------------------------------------------------------
    // TC-MT-005 双标签页取消 → 首页点刷新闭环 + 后端取消联动与防缓存契约
    // ------------------------------------------------------------------
    if (shouldRun('TC-MT-005')) {
      const fails = [];
      const check = (cond, msg) => { if (!cond) fails.push(msg); };
      let mgrPage = null;
      const tSync = `mt_sync_${suffix}`;
      try {
        const c = await createScheduleViaApi(page, tSync, 45);
        check(Boolean(c.meeting && c.meeting.id), '创建双标签页测试会议失败');
        const mtgId = c.meeting && c.meeting.id;
        const mtgRoomId = c.meeting && c.meeting.room_id;

        // 标签页 A（主 page）：打开 #/home 并确认能看到该会议
        await ensureHomePage(page);
        await page.getByRole('tab', { name: '预定会议', exact: true }).click();
        await page.locator('div[data-meeting-card]').filter({ hasText: tSync }).first().waitFor({ state: 'visible', timeout: 12000 });

        // 标签页 B：打开 #/manager 会议预定并点 UI 取消 -> 确认删除
        mgrPage = await ctx.newPage();
        mgrPage.setDefaultTimeout(10000);
        await mgrPage.goto(`${webBaseUrl}/portal.html#/manager`, { waitUntil: 'domcontentloaded' });
        await mgrPage.locator('nav[aria-label="管理后台菜单"]').first().waitFor({ state: 'visible', timeout: 20000 });
        await mgrPage.locator('nav[aria-label="管理后台菜单"]').getByRole('button', { name: '会议预定', exact: true }).click();
        const mCard = mgrPage.locator('[data-admin-shell] main article').filter({ hasText: tSync }).first();
        await mCard.waitFor({ state: 'visible', timeout: 15000 });
        await mCard.getByRole('button', { name: '取消', exact: true }).first().click();
        const delDlg = mgrPage.locator('[data-slot="dialog-content"]:visible, [role="dialog"]:visible').last();
        await delDlg.waitFor({ state: 'visible', timeout: 8000 });
        await delDlg.getByRole('button', { name: '确认删除', exact: true }).click();
        await mgrPage.locator('[data-slot="dialog-content"]:visible, [role="dialog"]:visible').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
        await mgrPage.waitForTimeout(1200);

        // 确认后台确实取消了（标签页 B 列表中已消失）
        const stillInMgr = await mgrPage.locator('[data-admin-shell] main article').filter({ hasText: tSync }).count();
        check(stillInMgr === 0, `管理端点击确认删除后会议预定列表仍残留该会议（卡片数=${stillInMgr}）`);

        // 后端取消联动接口契约检查（用户侧两个接口 + 4 个接口的 Cache-Control 防缓存响应头）
        const userSched = await api(page, 'GET', '/api/v1/meetings/scheduled');
        const userHist = await api(page, 'GET', '/api/v1/meetings/history');
        const adminSched = await api(page, 'GET', '/api/v1/admin/meetings/scheduled');
        const adminHist = await api(page, 'GET', '/api/v1/admin/meetings/history');

        const uSchedHas = (userSched.data?.meetings || []).some((m) => m.room_id === mtgRoomId || m.id === mtgId);
        const uHistMatch = (userHist.data?.meetings || []).find((m) => m.room_id === mtgRoomId);
        check(!uSchedHas, '后端取消后 GET /api/v1/meetings/scheduled 仍返回该已取消会议');
        check(Boolean(uHistMatch) && uHistMatch.status === 'cancelled', `后端取消后 GET /api/v1/meetings/history 未包含该会议或状态非 cancelled（实际=${uHistMatch ? uHistMatch.status : '未找到'}）`);

        const ccMap = {
          userScheduled: userSched.cacheControl,
          userHistory: userHist.cacheControl,
          adminScheduled: adminSched.cacheControl,
          adminHistory: adminHist.cacheControl,
        };
        for (const [k, v] of Object.entries(ccMap)) {
          check(/no-store|no-cache/.test(String(v)), `列表接口 ${k} 缺少防缓存响应头 Cache-Control: no-store/no-cache（实际="${v}"）`);
        }

        // 回到标签页 A：先记录未做任何刷新时是否仍是旧列表（证明问题 3「不会刷新」是否存在），再找新刷新按钮点击
        await page.bringToFront();
        await page.waitForTimeout(800);
        const staleBeforeAction = await page.evaluate((t) => {
          const cards = Array.from(document.querySelectorAll('div[data-meeting-card]'));
          return cards.some((c) => (c.innerText || '').includes(t) && c.getClientRects().length > 0);
        }, tSync);

        const { locator: homeRefreshBtn, info } = await locateRefreshButtonNearTab(page);
        check(Boolean(homeRefreshBtn), '取消预定回到 #/home 后，左侧「预定会议」旁仍无刷新图标按钮');
        if (homeRefreshBtn) {
          await homeRefreshBtn.click();
          await page.waitForTimeout(2000);
        }
        const staleAfterRefresh = await page.evaluate((t) => {
          const cards = Array.from(document.querySelectorAll('div[data-meeting-card]'));
          return cards.some((c) => (c.innerText || '').includes(t) && c.getClientRects().length > 0);
        }, tSync);

        check(!staleAfterRefresh, `在 #/home 点击刷新后，预定会议列表仍显示刚在 #/manager 取消的会议「${tSync}」（刷新按钮未真正拉新列表）`);

        await page.getByRole('tab', { name: '会议历史', exact: true }).click();
        await page.waitForTimeout(800);
        const homeHasInHist = await page.evaluate((t) => (document.body.innerText || '').includes(t), tSync);
        check(homeHasInHist, `在 #/home 刷新并切到「会议历史」后，未看到刚取消的会议「${tSync}」`);

        await page.screenshot({ path: path.join(outDir, 'TC-MT-005-home-after-sync-refresh.png') }).catch(() => {});
        record(
          'TC-MT-005',
          fails.length === 0,
          fails.length
            ? fails.join('；')
            : '标签页 B 在 #/manager 取消后，标签页 A 的 #/home 点击左侧刷新按钮即移除该预定并在历史列表显示；后端两个列表即时联动且 4 个列表接口均带防缓存响应头',
          { staleBeforeAction, staleAfterRefresh, ccMap },
        );
      } catch (e) {
        fails.push(`执行异常：${e.message}`);
        record('TC-MT-005', false, fails.join('；'), {});
      } finally {
        if (mgrPage) await mgrPage.close().catch(() => {});
      }
    }

    // ------------------------------------------------------------------
    // TC-MT-006 首页刷新会议按钮：可见刷新反馈 + 真实拉新列表
    // ------------------------------------------------------------------
    if (shouldRun('TC-MT-006')) {
      const fails = [];
      const check = (cond, msg) => { if (!cond) fails.push(msg); };
      let probe = null;
      try {
        await ensureHomePage(page);
        await page.getByRole('tab', { name: '预定会议', exact: true }).click();
        await page.waitForTimeout(600);
        const title = `mt_refresh6_${suffix}`;
        const created = await createScheduleViaApi(page, title, 50);
        check(Boolean(created.meeting), `创建刷新测试会议失败（HTTP ${created.status}）`);
        const beforeVisible = await page.evaluate(
          (t) => Array.from(document.querySelectorAll('div[data-meeting-card]')).some((c) => (c.innerText || '').includes(t)),
          title,
        );
        check(!beforeVisible, '页面加载后新创建会议已出现，无法验证刷新按钮真实拉新（初始列表应尚未包含）');
        const { locator: refreshBtn, info } = await locateRefreshButtonNearTab(page);
        check(Boolean(refreshBtn), `「预定会议」左侧未找到刷新图标按钮（matches=${JSON.stringify(info.matches || [])}）`);
        if (refreshBtn) {
          const reqCount = { scheduled: 0, history: 0 };
          const onReq = (req) => {
            const u = req.url();
            if (req.method() !== 'GET') return;
            if (/\/api\/v1\/meetings\/scheduled(\?|$)/.test(u)) reqCount.scheduled += 1;
            if (/\/api\/v1\/meetings\/history(\?|$)/.test(u)) reqCount.history += 1;
          };
          page.on('request', onReq);
          await page.evaluate(() => {
            window.__mt6Samples = [];
            const t0 = performance.now();
            window.__mt6Timer = setInterval(() => {
              const btn = Array.from(document.querySelectorAll('button')).find((b) =>
                (b.getAttribute('aria-label') || b.getAttribute('title') || '').includes('刷新'),
              );
              const spinner = btn ? btn.querySelector('svg') : null;
              const toastEl = Array.from(document.querySelectorAll('div, p, span')).find((el) => {
                const cs = getComputedStyle(el);
                const r = el.getBoundingClientRect();
                return cs.position === 'fixed' && r.width > 0 && r.height > 0 && /刷新/.test(el.innerText || '') && (el.innerText || '').trim().length < 30;
              });
              window.__mt6Samples.push({
                t: Math.round(performance.now() - t0),
                disabled: btn ? btn.disabled : null,
                spinning: spinner ? (spinner.getAttribute('class') || '').includes('animate-spin') : false,
                ariaBusy: btn ? btn.getAttribute('aria-busy') : null,
                toast: toastEl ? (toastEl.innerText || '').trim().slice(0, 30) : '',
              });
            }, 20);
          });
          await refreshBtn.click();
          await page.waitForTimeout(1500);
          await page.evaluate(() => clearInterval(window.__mt6Timer));
          page.off('request', onReq);
          await page.waitForTimeout(800);
          const samples = await page.evaluate(() => window.__mt6Samples || []);
          const busySamples = samples.filter((s) => s.disabled || s.spinning || s.ariaBusy === 'true' || s.toast);
          const busySpan = busySamples.length ? busySamples[busySamples.length - 1].t - busySamples[0].t : 0;
          const toastSeen = samples.some((s) => s.toast);
          probe = { reqCount, sampleCount: samples.length, busyCount: busySamples.length, busySpan, toastSeen, busySample: busySamples[0] || null };
          check(reqCount.scheduled >= 1, `点击刷新后未请求预定会议接口（次数 ${reqCount.scheduled}）`);
          check(reqCount.history >= 1, `点击刷新后未请求会议历史接口（次数 ${reqCount.history}）`);
          const afterVisible = await page.evaluate(
            (t) => Array.from(document.querySelectorAll('div[data-meeting-card]')).some((c) => (c.innerText || '').includes(t)),
            title,
          );
          check(afterVisible, `点击刷新后列表未出现服务端新增会议「${title}」（页面数据未刷新）`);
          check(
            busySpan >= 250 || toastSeen,
            `点击刷新后无可见刷新反馈（刷新按钮禁用/旋转仅 ${busySpan}ms <250ms，且未出现刷新 Message 浮层；按钮点击后应进入可感知的刷新中状态或提示已刷新）`,
          );
        }
        await page.screenshot({ path: path.join(outDir, 'TC-MT-006-home-refresh.png') }).catch(() => {});
        record(
          'TC-MT-006',
          fails.length === 0,
          fails.length
            ? fails.join('；')
            : `首页刷新按钮点击后可见刷新反馈（忙碌/旋转 ${probe.busySpan}ms${probe.toastSeen ? ' + Message 提示' : ''}）并真实刷新两端列表（新增会议出现）`,
          probe || {},
        );
      } catch (e) {
        fails.push(`执行异常：${e.message}`);
        record('TC-MT-006', false, fails.join('；'), probe || {});
      }
    }
  } finally {
    try {
      await cleanupAllTestData(page);
      const roomIds = [...trackedMeetings.values()].map((m) => String(m.room_id)).filter((x) => /^\d{6,12}$/.test(x));
      const runRows = roomIds.length
        ? runDbSql(`SELECT COUNT(*) FROM pnm_room_info WHERE is_running = 1 AND roomId IN (${roomIds.map((r) => `'${r}'`).join(',')});`).trim()
        : '0';
      console.log(`MT test rooms still running after cleanup: ${runRows}`);
    } catch (err) {
      console.error(redact(`全局清理异常: ${String(err.message || err).split('\n')[0]}`));
    }
    if (ctx) await ctx.close().catch(() => {});
    await browser.close().catch(() => {});
    writeResults({ certErrors });
  }

  const ran = onlyCase ? results.filter((r) => r.id === onlyCase) : results;
  console.log('\n==================== MT 用例汇总 ====================');
  for (const r of ran) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.id}  ${r.name}`);
  console.log(`通过 ${ran.filter((r) => r.pass).length} / ${ran.length}，失败 ${ran.filter((r) => !r.pass).length}，证据目录: ${outDir}`);
  process.exit(ran.length > 0 && ran.every((r) => r.pass) ? 0 : 1);
}

main().catch((err) => {
  console.error(redact(`MT 回归脚本异常终止: ${err && err.stack ? err.stack : err}`));
  try {
    writeResults({ fatalError: String(err && err.message ? err.message : err) });
  } catch {
    // ignore
  }
  process.exit(1);
});
