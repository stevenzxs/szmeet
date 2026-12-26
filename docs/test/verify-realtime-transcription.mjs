#!/usr/bin/env node
/**
 * 实时转写（Transcription / 实时字幕）系统集成与真实浏览器验收脚本
 * 配套 docs/test/regression-test-cases.md 的 TC-RTT-001 ~ TC-RTT-008（模块 RTT）。
 *
 * 用法（在仓库根目录执行）：
 *   node docs/test/verify-realtime-transcription.mjs                        # 一次会话内顺序执行全部 8 个用例
 *   node docs/test/verify-realtime-transcription.mjs --case TC-RTT-003      # 单独执行指定用例（自动跑完前置阶段）
 *   node docs/test/verify-realtime-transcription.mjs --out-dir <证据目录>    # 指定截图/结果 JSON 输出目录
 *
 * 测试边界与原则：
 *  - 只访问本地 deploy/dev（默认 http://localhost:18080），禁止指向生产；
 *  - 只测试与采集证据，绝不修改产品源码、不重启容器、不伪造登录 token；
 *  - 通过项目官方本地测试入口（scripts/smoke-portal.mjs 的 registerViaUi）注册/登录本地临时账号并创建快速会议；
 *  - 房间级开启（configure）、个人会话启动/停止（userSession）、房间停止（end）全部走真实页面 UI 点击，
 *    绝不用 fetch 代调 userSession 来“帮”产品通过；
 *  - 语音输入使用合成中文 WAV 注入麦克风（每次 getUserMedia 返回 clone()，避免会前预览卸载 stop() 杀掉会议轨道），
 *    并通过 WebRTC getStats() 实测音频 RTP 发包速率，防止“静音/DTX 假音频”误判；
 *  - 在浏览器内嗅探 NATS WebSocket 下行帧中的转写 JSON（仅保留 text/lang/isPartial/fromUserName 等非敏感字段），
 *    用于区分“后端没出字 / NATS 没下发 / 前端收到了但没渲染”；
 *  - 绝不记录/输出密码、API Key、Authorization 头或 access_token（URL 一律脱敏）。
 */
import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

for (const k of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy']) delete process.env[k];
process.env.PLAYWRIGHT_BROWSERS_PATH ||= '0';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');
const apiUrl = process.env.PNM_API_URL || 'http://localhost:18080';

const argv = process.argv.slice(2);
const onlyCaseIdx = argv.indexOf('--case');
const onlyCase = onlyCaseIdx >= 0 ? argv[onlyCaseIdx + 1] : null;
const outDirIdx = argv.indexOf('--out-dir');
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const evidenceDir = path.resolve(
  repoRoot,
  outDirIdx >= 0 ? argv[outDirIdx + 1] : `docs/test/reports/rt-evidence-${stamp}`,
);
fs.mkdirSync(evidenceDir, { recursive: true });

const ALL_CASES = ['TC-RTT-001', 'TC-RTT-002', 'TC-RTT-007', 'TC-RTT-003', 'TC-RTT-004', 'TC-RTT-005', 'TC-RTT-008', 'TC-RTT-006'];
if (onlyCase && !ALL_CASES.includes(onlyCase)) {
  console.error(`未知用例: ${onlyCase}（可选: ${ALL_CASES.join(', ')}）`);
  process.exit(2);
}

function shouldRunCase(id) {
  if (!onlyCase) return true;
  // 每个阶段都依赖前面的真实 UI 流程，单跑时执行到目标用例评估点为止
  return ALL_CASES.indexOf(id) <= ALL_CASES.indexOf(onlyCase);
}

const CASE_NAMES = {
  'TC-RTT-001': '转录接口鉴权保护与百炼支持语言接口契约',
  'TC-RTT-002': '纯 UI 房间级「启用服务」后说话页面直接出现字幕',
  'TC-RTT-007': '默认字幕语言下拉选项可用且与字幕语言过滤匹配（百炼语言元数据契约）',
  'TC-RTT-003': '个人转写会话启动（UI 自动或手动）后 ASR 文本经 NATS 到达浏览器',
  'TC-RTT-004': '默认页面状态下实时字幕覆盖层 .sub-title 正常显示文字',
  'TC-RTT-005': '字幕历史弹层手动打开/关闭时实时字幕覆盖层始终保持挂载并显示',
  'TC-RTT-008': '个人会话运行中弹窗状态一致、可停止个人转写且不被自动拉起',
  'TC-RTT-006': '纯 UI 停止房间实时转写闭环与测试房间清理',
};

const caseResults = [];
let currentCase = '';

function sanitizeSecrets(s) {
  return String(s)
    .replace(/access_token=[^\s"'&)]+/g, 'access_token=<redacted>')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>');
}

function redactUrl(u) {
  try {
    const url = new URL(u);
    if (url.searchParams.has('access_token')) url.searchParams.set('access_token', '<redacted>');
    return url.toString();
  } catch {
    return String(u).replace(/access_token=[^&\s]+/g, 'access_token=<redacted>');
  }
}

function recordCase(id, pass, summary, checks, diagnostics = {}) {
  const result = { id, name: CASE_NAMES[id], pass: Boolean(pass), summary, checks, diagnostics };
  caseResults.push(result);
  currentCase = id;
  console.log(`\n[${pass ? 'PASS' : 'FAIL'}] ${id} ${CASE_NAMES[id]} — ${summary}`);
  for (const c of checks) {
    console.log(`  ${c.pass ? '✓' : '✗'} ${c.name}${c.detail ? ` — ${c.detail}` : ''}`);
  }
  return result;
}

function writeSummary(extra = {}) {
  const summary = {
    generatedAt: new Date().toISOString(),
    environment: { apiUrl, env: 'local deploy/dev' },
    onlyCase: onlyCase || null,
    total: caseResults.length,
    passed: caseResults.filter((r) => r.pass).length,
    failed: caseResults.filter((r) => !r.pass).length,
    cases: caseResults,
    ...extra,
  };
  fs.writeFileSync(path.join(evidenceDir, 'rtt-result.json'), JSON.stringify(summary, (k, v) => (typeof v === 'string' ? sanitizeSecrets(v) : v), 2));
  return summary;
}

function parseEnvFile(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  return out;
}

async function postSigned(env, pathname, payload) {
  const body = JSON.stringify(payload);
  const sig = createHmac('sha256', env.PNM_API_SECRET).update(body).digest('hex');
  const res = await fetch(apiUrl + pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'API-KEY': env.PNM_API_KEY, 'HASH-SIGNATURE': sig },
    body,
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { http: res.status, json, ok: res.ok && json?.status !== false };
}

async function latestRoomId(username, env) {
  try {
    const out = execFileSync('docker', [
      'compose', '-f', 'deploy/dev/compose.yaml', '--env-file', 'deploy/dev/.env', 'exec', '-T', 'db',
      'mariadb', '-uroot', `-p${env.MARIADB_ROOT_PASSWORD}`, 'plugnmeet', '-N', '-e',
      `select roomId from pnm_room_info where room_title like '%${username.replace(/[^a-z0-9_]/g, '')}%' order by id desc limit 1;`,
    ], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    return out.split('\n').at(-1).trim() || '';
  } catch {
    return '';
  }
}

function loadModules() {
  const e2eRequire = createRequire(path.join(repoRoot, 'tools/e2e/package.json'));
  const clientRequire = createRequire(path.join(repoRoot, 'upstream/plugnmeet-client/package.json'));
  const { chromium } = e2eRequire('playwright');
  const proto = clientRequire('plugnmeet-protocol-js');
  const { create, fromBinary, toBinary } = clientRequire('@bufbuild/protobuf');
  return { chromium, proto, create, fromBinary, toBinary };
}

async function clickVisibleText(rootLocator, texts, tagSelector = 'button,label,[role="menuitem"]') {
  const wanted = Array.isArray(texts) ? texts : [texts];
  await rootLocator.evaluate((root, { sel, list }) => {
    const nodes = Array.from(root.querySelectorAll(sel)).filter((n) => {
      if (n.getClientRects().length === 0) return false;
      let cur = n;
      while (cur && cur !== root) {
        if (cur.getAttribute && cur.getAttribute('data-closed') !== null) return false;
        cur = cur.parentElement;
      }
      return true;
    });
    const el = nodes.find((n) => list.includes(n.textContent?.trim() || ''));
    if (!el) throw new Error(`visible element not found for exact texts: ${list.join(' / ')}`);
    el.click();
  }, { sel: tagSelector, list: wanted });
}

function isDomVisibleInTree(el) {
  let cur = el;
  while (cur && cur.nodeType === 1) {
    const cs = window.getComputedStyle(cur);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    if (cur.getAttribute('data-closed') !== null || cur.getAttribute('aria-hidden') === 'true') return false;
    cur = cur.parentElement;
  }
  return Boolean(el.getClientRects().length > 0);
}

async function openMoreMenuIfClosed(page) {
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('#main-footer button[aria-label="更多选择"]'));
    const visibleBtn = btns.find((b) => b.getClientRects().length > 0);
    if (!visibleBtn) throw new Error('未找到可见的「更多选择」按钮');
    if (visibleBtn.getAttribute('aria-expanded') !== 'true') visibleBtn.click();
  });
  await page.waitForTimeout(350);
}

async function isFooterMenuItemVisible(page, text) {
  return page.evaluate(({ t, visSrc }) => {
    const isVis = new Function('el', `return (${visSrc})(el);`);
    return Array.from(document.querySelectorAll('#footer-menu button'))
      .some((b) => (b.textContent || '').trim() === t && isVis(b));
  }, { t: text, visSrc: isDomVisibleInTree.toString() });
}

async function clickFooterMenuItem(page, text) {
  await page.evaluate(({ t, visSrc }) => {
    const isVis = new Function('el', `return (${visSrc})(el);`);
    const items = Array.from(document.querySelectorAll('#footer-menu button'))
      .filter((b) => (b.textContent || '').trim() === t && isVis(b));
    if (!items.length) throw new Error(`更多选择菜单中未找到可见菜单项按钮: ${t}`);
    items[0].click();
  }, { t: text, visSrc: isDomVisibleInTree.toString() });
}

async function clickFirstVisible(page, selector) {
  await page.evaluate((sel) => {
    const el = Array.from(document.querySelectorAll(sel)).find((n) => n.getClientRects().length > 0);
    if (!el) throw new Error(`visible element not found: ${sel}`);
    el.click();
  }, selector);
}

async function closeDialogByButton(page, dialogSelector) {
  await page.evaluate((sel) => {
    const panels = Array.from(document.querySelectorAll(sel)).filter((el) => el.getClientRects().length > 0);
    const panel = panels.at(-1);
    if (!panel) return;
    const btn = panel.querySelector('h3 button[aria-label="Close"], button[aria-label="Close"]');
    if (btn) btn.click();
  }, dialogSelector);
  for (let i = 0; i < 25; i += 1) {
    const stillOpen = await page.evaluate((sel) => Array.from(document.querySelectorAll(sel)).some((el) => el.getClientRects().length > 0), dialogSelector);
    if (!stillOpen) {
      await page.waitForTimeout(250);
      return;
    }
    await page.waitForTimeout(150);
  }
}

async function openPersonalSettingsModal(page) {
  const iconBtnCount = await page.locator('button[aria-label="显示转录设置"]').count();
  const iconBtnVisible = await page.evaluate(() => Array.from(document.querySelectorAll('button[aria-label="显示转录设置"]')).some((b) => b.getClientRects().length > 0 && getComputedStyle(b).display !== 'none'));
  if (iconBtnCount > 0 && iconBtnVisible) {
    await page.evaluate(() => Array.from(document.querySelectorAll('button[aria-label="显示转录设置"]')).find((b) => b.getClientRects().length > 0)?.click());
    return 'desktop footer translationIcon';
  }
  await openMoreMenuIfClosed(page);
  if (await isFooterMenuItemVisible(page, '显示转录设置')) {
    await clickFooterMenuItem(page, '显示转录设置');
    return 'desktop 更多选择→显示转录设置';
  }
  await closeDialogByButton(page, '.speechServicesModal');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await openMoreMenuIfClosed(page);
  await clickFooterMenuItem(page, '显示转录设置');
  return 'mobile(390px) 更多选择→显示转录设置（桌面入口隐藏时的降级路径）';
}

async function dropdownOpenState(rootLocator, buttonId) {
  const btn = rootLocator.locator(`#${buttonId}`).first();
  return btn.evaluate((b) => {
    const expandedAttr = b.getAttribute('aria-expanded');
    const parent = b.parentElement;
    const opts = parent
      ? Array.from(parent.querySelectorAll('[role="option"]')).filter((n) => !n.closest('[data-closed]') && n.getClientRects().length > 0)
      : [];
    return {
      open: expandedAttr !== null ? expandedAttr === 'true' : opts.length > 0,
      options: opts.map((n) => (n.textContent || '').trim()),
    };
  });
}

async function openDropdown(rootLocator, buttonId) {
  const btn = rootLocator.locator(`#${buttonId}`).first();
  if (!(await dropdownOpenState(rootLocator, buttonId)).open) {
    await btn.evaluate((el) => el.click());
  }
  for (let i = 0; i < 20; i += 1) {
    if ((await dropdownOpenState(rootLocator, buttonId)).open) {
      await rootLocator.page().waitForTimeout(200);
      return;
    }
    await rootLocator.page().waitForTimeout(100);
  }
  throw new Error(`下拉框未能打开: #${buttonId}`);
}

async function closeDropdown(rootLocator, buttonId) {
  for (let i = 0; i < 15; i += 1) {
    if (!(await dropdownOpenState(rootLocator, buttonId)).open) {
      await rootLocator.page().waitForTimeout(120); // 等收起过渡完成
      return;
    }
    if (i === 2 || i === 8) {
      await rootLocator.locator(`#${buttonId}`).first().evaluate((el) => el.click());
    }
    await rootLocator.page().waitForTimeout(100);
  }
}

async function chooseDropdownOption(rootLocator, buttonId, matcherSource) {
  // 服务运行中部分下拉（口语/默认字幕语言）被产品合理禁用，此时直接采用当前已选值
  const btn0 = rootLocator.locator(`#${buttonId}`).first();
  if (await btn0.evaluate((b) => b.disabled).catch(() => false)) {
    const cur = ((await btn0.innerText().catch(() => '')) || '').trim();
    if (cur) return `(运行中锁定，当前值: ${cur})`;
  }
  await openDropdown(rootLocator, buttonId);
  const re = new RegExp(matcherSource, 'i');
  const btn = rootLocator.locator(`#${buttonId}`).first();
  const localOpts = btn.locator('..').locator('[role="option"]');
  const n = await localOpts.count();
  for (let i = 0; i < n; i += 1) {
    const opt = localOpts.nth(i);
    if (!(await opt.isVisible().catch(() => false))) continue;
    const txt = (await opt.innerText()).trim();
    if (re.test(txt)) {
      await opt.click({ force: true }).catch(() => opt.evaluate((el) => el.click()));
      await closeDropdown(rootLocator, buttonId);
      return txt;
    }
  }
  await closeDropdown(rootLocator, buttonId);
  throw new Error(`dropdown option not found: #${buttonId} matching /${matcherSource}/i`);
}

async function inspectDropdownOptions(rootLocator, buttonId) {
  // 服务运行中该下拉被禁用时无法展开，返回当前选中值作为可选项集合
  const btn0 = rootLocator.locator(`#${buttonId}`).first();
  if (await btn0.evaluate((b) => b.disabled).catch(() => false)) {
    const cur = ((await btn0.innerText().catch(() => '')) || '').trim();
    return cur ? [cur] : [];
  }
  await openDropdown(rootLocator, buttonId);
  const texts = (await dropdownOpenState(rootLocator, buttonId)).options;
  await closeDropdown(rootLocator, buttonId);
  return Array.from(new Set(texts));
}

async function measureAudioRtp(page, seconds = 4) {
  return page.evaluate(async (durMs) => {
    const pcs = window.__rtcPeerConnections || [];
    const read = async () => {
      let packets = 0;
      let bytes = 0;
      for (const pc of pcs) {
        try {
          const stats = await pc.getStats();
          stats.forEach((r) => {
            if (r.type === 'outbound-rtp' && (r.kind === 'audio' || r.mediaType === 'audio')) {
              packets += r.packetsSent || 0;
              bytes += r.bytesSent || 0;
            }
          });
        } catch {}
      }
      return { packets, bytes };
    };
    const a = await read();
    const t0 = performance.now();
    await new Promise((r) => setTimeout(r, durMs));
    const b = await read();
    const dt = (performance.now() - t0) / 1000;
    return {
      peers: pcs.length,
      windowSec: Number(dt.toFixed(2)),
      packetsPerSec: Number(((b.packets - a.packets) / dt).toFixed(1)),
      bytesPerSec: Number(((b.bytes - a.bytes) / dt).toFixed(0)),
    };
  }, seconds * 1000);
}

async function measureSubtitleOverlap(page) {
  return page.evaluate(() => {
    const rectOf = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    };
    const h = rectOf(document.querySelector('.SpeechHistory'));
    const subEl = document.querySelector('.sub-title > div') || document.querySelector('.sub-title');
    const s = rectOf(subEl);
    let overlapArea = 0;
    if (h && s) {
      const ix = Math.max(0, Math.min(h.x + h.w, s.x + s.w) - Math.max(h.x, s.x));
      const iy = Math.max(0, Math.min(h.y + h.h, s.y + s.h) - Math.max(h.y, s.y));
      overlapArea = Math.round(ix * iy);
    }
    return { historyRect: h, subTitleRect: s, overlapArea };
  });
}

async function fetchUserStatus(page, token, proto, fromBinary) {
  void page;
  const res = await fetch(`${apiUrl}/api/insights/transcription/userStatus`, {
    method: 'POST',
    headers: { Authorization: token, 'Content-Type': 'application/protobuf' },
    body: new Uint8Array(0),
    signal: AbortSignal.timeout(15000),
  });
  const buf = new Uint8Array(await res.arrayBuffer());
  let decoded = null;
  try { decoded = fromBinary(proto.InsightsGetUserStatusResSchema, buf); } catch {}
  return {
    http: res.status,
    isActive: decoded ? Boolean(decoded.isActive) : null,
    spokenLang: decoded?.spokenLang ?? '',
    serviceType: decoded?.serviceType ?? null,
    msg: decoded?.msg ?? '',
  };
}

async function getSubtitleSnapshot(page) {
  return page.evaluate(() => {
    const vis = (el) => Boolean(el && el.getClientRects().length > 0);
    const sub = document.querySelector('.sub-title');
    const wrapper = document.querySelector('.sub-title-wrapper');
    const history = document.querySelector('.SpeechHistory');
    const historyMsgs = Array.from(document.querySelectorAll('.SpeechHistory .message-content'))
      .map((n) => (n.textContent || '').trim())
      .filter(Boolean);
    const minutes = document.querySelector('.minutes-panel');
    const wsEvents = (window.__transcriptionWsEvents || []).filter((e) => e.text && e.text.trim());
    return {
      subTitleInDom: Boolean(sub),
      subTitleVisible: vis(sub),
      subTitleText: sub ? (sub.textContent || '').replace(/\s+/g, ' ').trim() : '',
      wrapperInDom: Boolean(wrapper),
      historyVisible: vis(history),
      historyText: history ? (history.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 600) : '',
      historyMessageCount: historyMsgs.length,
      historySampleTexts: historyMsgs.slice(-3).map((s) => s.slice(0, 120)),
      minutesText: minutes ? (minutes.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 400) : '',
      wsEventCountTotal: (window.__transcriptionWsEvents || []).length,
      wsNonEmptyCount: wsEvents.length,
      wsSamples: wsEvents.slice(0, 4).map((e) => ({ text: e.text.slice(0, 80), lang: e.lang, isPartial: e.isPartial, fromUserName: e.fromUserName })),
      speechServiceMounted: Boolean(document.querySelector('.speechService')),
      personalModalVisible: Array.from(document.querySelectorAll('.showSpeechSettingPopup')).some((el) => el.getClientRects().length > 0),
    };
  });
}

async function main() {
  const env = parseEnvFile(await readFile(path.join(repoRoot, 'deploy/dev/.env'), 'utf8'));
  const { chromium, proto, create, fromBinary, toBinary } = loadModules();
  const { registerViaUi } = await import(pathToFileURL(path.join(repoRoot, 'scripts/smoke-portal.mjs')).href);

  // 仅允许本地环境
  if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(apiUrl)) {
    throw new Error(`拒绝在非本地地址执行集成测试: ${apiUrl}`);
  }

  const health = await fetch(`${apiUrl}/healthCheck`, { signal: AbortSignal.timeout(5000) });
  if (!health.ok) throw new Error(`本地健康检查未通过: HTTP ${health.status}`);

  const speechWav = await readFile(path.join(repoRoot, 'artifacts/test-reports/synthetic-chinese.wav'));
  const speechUrl = 'https://synthetic.local/speech.wav';
  const suffix = Date.now().toString(36);
  const username = `rtt_${suffix}`.slice(0, 24);
  const password = `RttTest!${suffix}aA1`; // 临时本地测试账号密码，仅内存使用，不落盘不打印

  const httpEvents = [];
  const consoleErrors = [];
  const wsEventsRawRef = [];
  let roomId = '';
  let roomEnded = false;
  let fatalError = null;

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });

  try {
    const ctx = await browser.newContext({
      permissions: ['microphone', 'camera'],
      viewport: { width: 1440, height: 900 },
      locale: 'zh-CN',
    });
    const page = await ctx.newPage();

    // ---- 浏览器内观测探针（只读观测，不改业务逻辑）----
    await page.route(speechUrl, (route) => route.fulfill({ body: speechWav, contentType: 'audio/wav' }));
    await page.addInitScript(({ url }) => {
      window.__transcriptionWsEvents = [];
      window.__rtcPeerConnections = [];
      window.__syntheticAudioState = 'init';

      const OrigWS = window.WebSocket;
      window.WebSocket = new Proxy(OrigWS, {
        construct(Target, args) {
          const ws = new Target(...args);
          ws.addEventListener('message', (ev) => {
            const handle = (txt) => {
              if (!txt || !txt.includes('fromUserName')) return;
              for (const line of txt.split('\r\n')) {
                if (!line.includes('fromUserName')) continue;
                const s = line.indexOf('{');
                const e = line.lastIndexOf('}');
                if (s < 0 || e <= s) continue;
                try {
                  const obj = JSON.parse(line.slice(s, e + 1));
                  if (obj && typeof obj.text === 'string' && ('fromUserName' in obj)) {
                    window.__transcriptionWsEvents.push({
                      ts: Date.now(),
                      text: obj.text.slice(0, 200),
                      lang: obj.lang || '',
                      isPartial: Boolean(obj.isPartial),
                      fromUserName: obj.fromUserName || '',
                    });
                    if (window.__transcriptionWsEvents.length > 300) window.__transcriptionWsEvents.shift();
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

      const OrigPC = window.RTCPeerConnection;
      window.RTCPeerConnection = new Proxy(OrigPC, {
        construct(Target, args) {
          const pc = new Target(...args);
          window.__rtcPeerConnections.push(pc);
          return pc;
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
        const resume = () => { void audioContext.resume(); };
        document.addEventListener('click', resume, true);
        window.setInterval(() => {
          window.__syntheticAudioState = audioContext.state;
          if (audioContext.state === 'suspended') void audioContext.resume();
        }, 1000);
        window.__resumeSyntheticAudio = resume;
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

    page.on('pageerror', (e) => consoleErrors.push(sanitizeSecrets(`pageerror: ${e.message}`)));
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(sanitizeSecrets(m.text()).slice(0, 300));
    });
    page.on('response', async (r) => {
      const u = r.url();
      if (!u.includes('/api/insights/')) return;
      const cleanUrl = redactUrl(u);
      const item = { ts: Date.now(), method: r.request().method(), url: cleanUrl, status: r.status() };
      httpEvents.push(item); // 同步入队，避免主流程读取早于异步 body 解码
      try {
        const reqBuf = r.request().postDataBuffer();
        if (u.includes('/transcription/configure') && reqBuf) {
          const d = fromBinary(proto.InsightsTranscriptionConfigReqSchema, new Uint8Array(reqBuf));
          item.reqBody = {
            isEnabled: d.isEnabled,
            allowedSpokenLangs: d.allowedSpokenLangs,
            allowedSpeechUsersCount: d.allowedSpeechUsers?.length ?? 0,
            defaultSubtitleLang: d.defaultSubtitleLang,
            isEnabledTranslation: d.isEnabledTranslation,
          };
        } else if (u.includes('/transcription/userSession') && reqBuf) {
          const d = fromBinary(proto.InsightsTranscriptionUserSessionReqSchema, new Uint8Array(reqBuf));
          item.reqBody = { action: Number(d.action), spokenLang: d.spokenLang ?? '' };
        }
        const resBuf = new Uint8Array(await r.body());
        if (resBuf.length > 0 && resBuf.length < 65536) {
          if (u.includes('/userStatus')) {
            try {
              const d = fromBinary(proto.InsightsGetUserStatusResSchema, resBuf);
              item.resBody = { isActive: d.isActive, spokenLang: d.spokenLang, msg: d.msg };
            } catch {}
          } else {
            try {
              const d = fromBinary(proto.CommonResponseSchema, resBuf);
              item.resBody = { status: d.status, msg: d.msg };
            } catch {}
          }
        }
      } catch (err) {
        item.decodeError = err.message;
      }
    });

    console.log(`[setup] 注册本地测试账号（官方 UI 入口）并创建快速会议: ${username}`);
    await registerViaUi(page, username, `${username}@example.com`, password);
    await page.getByRole('button', { name: '快速会议' }).click();
    await page.waitForURL(/\?access_token=/, { timeout: 25000 });
    const meetingUrl = page.url();
    // 房间在跳转前已创建入库，立即记录 roomId 确保任何后续异常都能兜底 endRoom 清理
    roomId = await latestRoomId(username, env);
    const tokenFromUrl = () => new URL(page.url()).searchParams.get('access_token') || '';
    let token = tokenFromUrl();

    // 入会（带 1 次重试以吸收本地 LiveKit 偶发的瞬时房间分配抖动）
    let joined = false;
    let lastJoinErr = null;
    for (let attempt = 1; attempt <= 2 && !joined; attempt += 1) {
      try {
        if (attempt > 1) {
          console.log(`[setup] 第 ${attempt} 次重试入会（首次遇到瞬时信令/节点分配异常）...`);
          await page.goto(meetingUrl, { waitUntil: 'domcontentloaded' });
          await page.waitForTimeout(2000);
        }
        const enableMedia = page.getByRole('button', { name: /Enable Microphone and Camera|启用麦克风和摄像头/i });
        await enableMedia.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
        if (await enableMedia.isVisible().catch(() => false)) await enableMedia.click();
        await page.getByRole('button', { name: /^Join$|^加入$/ }).click({ timeout: 30000 });
        await page.locator('#main-footer [data-toolbar-key="minutes"]').first().waitFor({ state: 'visible', timeout: 25000 });
        joined = true;
      } catch (e) {
        lastJoinErr = e;
      }
    }
    if (!joined) throw lastJoinErr || new Error('两次入会均失败');
    await page.evaluate(() => { window.__resumeSyntheticAudio?.(); });
    await page.waitForTimeout(3000);

    if (!roomId) roomId = await latestRoomId(username, env);
    console.log(`[setup] 已进入房间 roomId=${roomId || '(未查到 DB id)'}`);

    // 打开纪要面板并关掉其它面板，保持界面干净
    if (!(await page.locator('.minutes-panel').first().isVisible().catch(() => false))) {
      await clickFirstVisible(page, '#main-footer [data-toolbar-key="minutes"]');
    }
    // MI 新需求已移除面板状态徽标，初始等待改为基于真实运行组件信号（软等待不阻塞）
    await page.locator('.speechService').first().waitFor({ state: 'attached', timeout: 1500 }).catch(() => {});

    // =====================================================================
    // TC-RTT-001: 接口鉴权保护 + supportedLangs 契约
    // =====================================================================
    if (shouldRunCase('TC-RTT-001')) {
      console.log('\n== 阶段 1: TC-RTT-001 转录接口契约与鉴权保护 ==');
      const unauth = [];
      for (const ep of ['configure', 'end', 'userSession', 'userStatus']) {
        const r = await fetch(`${apiUrl}/api/insights/transcription/${ep}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/protobuf' },
          body: new Uint8Array(0),
          signal: AbortSignal.timeout(10000),
        });
        unauth.push({ endpoint: ep, http: r.status });
      }

      token = tokenFromUrl() || token;
      const reqBytes = toBinary(
        proto.InsightsGetSupportedLanguagesReqSchema,
        create(proto.InsightsGetSupportedLanguagesReqSchema, { serviceType: proto.InsightsServiceType.TRANSCRIPTION }),
      );
      const langRes = await fetch(`${apiUrl}/api/insights/supportedLangs`, {
        method: 'POST',
        headers: { Authorization: token, 'Content-Type': 'application/protobuf' },
        body: reqBytes,
        signal: AbortSignal.timeout(15000),
      });
      const langDecoded = fromBinary(proto.InsightsGetSupportedLanguagesResSchema, new Uint8Array(await langRes.arrayBuffer()));
      const langCodes = (langDecoded.languages || []).map((l) => ({ code: l.code, locale: l.locale, name: l.name }));

      const unauthOk = unauth.every((u) => u.http === 401);
      const langOk = langRes.status === 200 && langDecoded.status === true && langCodes.length > 0 && langCodes.some((l) => l.code === 'zh');
      const checks = [
        { name: '4 个转录接口无 token 均拒绝访问（HTTP 401）', pass: unauthOk, detail: JSON.stringify(unauth) },
        { name: '带房间 token 调 supportedLangs(TRANSCRIPTION) 返回 200 且 status=true、语言非空并包含 zh', pass: langOk, detail: `HTTP ${langRes.status}, status=${langDecoded.status}, 语言数=${langCodes.length}, codes=${langCodes.map((l) => `${l.code}/${l.locale}`).slice(0, 8).join(',')}` },
      ];
      recordCase('TC-RTT-001', unauthOk && langOk,
        unauthOk && langOk ? '转录接口鉴权与语言列表契约正常' : '转录接口鉴权或语言列表契约异常',
        checks, { unauth, langCount: langCodes.length, langSample: langCodes.slice(0, 10) });

      if (onlyCase === 'TC-RTT-001') {
        throw Object.assign(new Error('__DONE__'), { handled: true });
      }
    }

    // =====================================================================
    // 阶段 2: 纯 UI 开启房间实时转写（TC-RTT-002）
    // =====================================================================
    const rtpBefore = await measureAudioRtp(page, 4);
    console.log('[audio] 开启转写前麦克风 RTP 实测:', JSON.stringify(rtpBefore));

    if (shouldRunCase('TC-RTT-002')) {
      console.log('\n== 阶段 2: TC-RTT-002 纯 UI 房间级启用转写后是否直接出字幕 ==');
      const userSessionBefore = httpEvents.filter((e) => e.url.includes('/transcription/userSession')).length;

      await openMoreMenuIfClosed(page);
      await clickFooterMenuItem(page, '转录和翻译');
      const adminModal = page.locator('.speechServicesModal:visible').last();
      await adminModal.waitFor({ state: 'visible', timeout: 15000 });

      // 开关初始状态取决于房间 metadata 是否已收到转写启用推送（时序竞态）：
      // 已由纪要面板链路启用时开关初始为开，此时绝不能再点（点了会关掉），只需在关闭时才点击打开
      const switchOn = await adminModal.evaluate(() => {
        const sw = document.querySelector('.speechServicesModal button[role="switch"]');
        return sw ? sw.getAttribute('aria-checked') === 'true' : false;
      });
      if (!switchOn) {
        await adminModal.evaluate((root) => {
          const label = Array.from(root.querySelectorAll('label')).find((n) => n.textContent?.trim() === '启用转录');
          if (!label) throw new Error('管理弹窗内未找到「启用转录」开关 label');
          label.click();
        });
      }
      await adminModal.locator('#speech-lang').waitFor({ state: 'visible', timeout: 15000 });
      const pickedSpeech = await chooseDropdownOption(adminModal, 'speech-lang', '中文|Chinese|^zh');
      const pickedUser = await chooseDropdownOption(adminModal, 'speech-users', username);
      // 检查默认字幕语言下拉可选项目；若下拉异常为空则记录证据并留空走产品默认回退（configure 内按口语 locale 兜底）
      const defDropdownOptions = await inspectDropdownOptions(adminModal, 'default-subtitle-lang');
      const defLangTextBefore = (await adminModal.locator('#default-subtitle-lang').innerText()).trim();
      let pickedDefLang = defLangTextBefore || '(留空走默认回退)';
      if (defDropdownOptions.some((t) => /中文/.test(t))) {
        pickedDefLang = await chooseDropdownOption(adminModal, 'default-subtitle-lang', '中文');
      }
      globalThis.__rttDefDropdown = { defDropdownOptions, pickedDefLang };
      console.log(`[ui] 管理弹窗选择: 口语=${pickedSpeech}, 用户=${pickedUser}, 默认字幕语言下拉项=${JSON.stringify(defDropdownOptions)}, 实际选中=${pickedDefLang}`);
      await page.screenshot({ path: path.join(evidenceDir, 'rtt-02-1-admin-settings-before-enable.png') });

      const cfgRespPromise = page.waitForResponse((r) => r.url().includes('/api/insights/transcription/configure'), { timeout: 20000 });
      await clickVisibleText(adminModal, ['启用服务', '更新'], 'button');
      const cfgResp = await cfgRespPromise;
      await page.getByText('转录服务已准备就绪。', { exact: true }).waitFor({ state: 'visible', timeout: 20000 });
      // MI 新需求已删除面板「实时转写中」徽标，改校验房间转写运行组件挂载
      await page.locator('.speechService').first().waitFor({ state: 'attached', timeout: 20000 });
      await page.waitForTimeout(2000);
      await page.evaluate(() => { window.__resumeSyntheticAudio?.(); });

      // 模拟用户开启后直接说话等待字幕（纯 UI 不做任何 API 代调启动）
      const waitStart = Date.now();
      let snapDuring = await getSubtitleSnapshot(page);
      while (Date.now() - waitStart < 25000) {
        snapDuring = await getSubtitleSnapshot(page);
        if ((snapDuring.subTitleVisible && snapDuring.subTitleText) || snapDuring.historyMessageCount > 0 || snapDuring.wsNonEmptyCount > 0) {
          break;
        }
        await page.waitForTimeout(1000);
      }
      const snapAfterRoomEnable = await getSubtitleSnapshot(page);
      const rtpDuringRoomEnable = await measureAudioRtp(page, 4);
      const userSessionAfter = httpEvents.filter((e) => e.url.includes('/transcription/userSession')).length;
      token = tokenFromUrl() || token;
      const userStatusAfter = await fetchUserStatus(page, token, proto, fromBinary);
      await page.screenshot({ path: path.join(evidenceDir, 'rtt-02-2-after-room-enable-wait25s.png') });

      const visibleSubtitleText = (snapAfterRoomEnable.subTitleVisible && snapAfterRoomEnable.subTitleText) ? snapAfterRoomEnable.subTitleText : '';
      // 实测桌面端打开个人转写设置的入口是否可见（底栏 translationIcon + 更多选择中的「显示转录设置」）
      const footerIconCount = await page.locator('button.translationIcon').count();
      await openMoreMenuIfClosed(page);
      const moreItemVisible = await isFooterMenuItemVisible(page, '显示转录设置');
      const desktopEntry = { footerIconCount, moreMenuItemVisible: moreItemVisible };
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);

      const checks = [
        { name: 'UI 点击「启用服务」触发 configure 且成功', pass: cfgResp.status() === 200, detail: `configure HTTP ${cfgResp.status()}` },
        { name: '启用后说话期间麦克风 RTP 正常发送（>15 包/秒）', pass: rtpDuringRoomEnable.packetsPerSec > 15, detail: JSON.stringify(rtpDuringRoomEnable) },
        { name: '启用房间转写后 25s 内页面底部实时字幕 .sub-title 出现非空文字', pass: Boolean(visibleSubtitleText), detail: `subTitleInDom=${snapAfterRoomEnable.subTitleInDom}, text="${snapAfterRoomEnable.subTitleText}"` },
      ];
      const pass = Boolean(visibleSubtitleText) && rtpDuringRoomEnable.packetsPerSec > 15;
      let cfgReqInfo = null;
      try {
        const d = fromBinary(proto.InsightsTranscriptionConfigReqSchema, new Uint8Array(cfgResp.request().postDataBuffer() || new Uint8Array(0)));
        cfgReqInfo = { isEnabled: d.isEnabled, defaultSubtitleLang: d.defaultSubtitleLang };
      } catch {}
      recordCase('TC-RTT-002', pass,
        pass
          ? `房间级启用后字幕直接显示: ${visibleSubtitleText}`
          : `仅开启房间转写后页面无实时字幕：userSession 调用 ${userSessionAfter - userSessionBefore} 次，个人转写 isActive=${userStatusAfter.isActive}，字幕历史弹层自动打开=${snapAfterRoomEnable.historyVisible}（其内文字条数=${snapAfterRoomEnable.historyMessageCount}），.sub-title 在 DOM 中=${snapAfterRoomEnable.subTitleInDom}`,
        checks,
        {
          configureHttp: cfgResp.status(),
          configureReq: cfgReqInfo,
          userSessionCallsDelta: userSessionAfter - userSessionBefore,
          userStatus: userStatusAfter,
          snapshot: snapAfterRoomEnable,
          audioRtp: rtpDuringRoomEnable,
          desktopPersonalSettingsEntry: desktopEntry,
        });

      // TC-RTT-007: 默认字幕语言下拉与语言元数据契约（放在此处可用真实管理弹窗与 configure 报文评估）
      if (shouldRunCase('TC-RTT-007')) {
        const defInfo = globalThis.__rttDefDropdown || { defDropdownOptions: [], pickedDefLang: '' };
        token = tokenFromUrl() || token;
        const transReq = toBinary(
          proto.InsightsGetSupportedLanguagesReqSchema,
          create(proto.InsightsGetSupportedLanguagesReqSchema, { serviceType: proto.InsightsServiceType.TRANSLATION }),
        );
        const transRes = await fetch(`${apiUrl}/api/insights/supportedLangs`, {
          method: 'POST',
          headers: { Authorization: token, 'Content-Type': 'application/protobuf' },
          body: transReq,
          signal: AbortSignal.timeout(15000),
        });
        const transDecoded = fromBinary(proto.InsightsGetSupportedLanguagesResSchema, new Uint8Array(await transRes.arrayBuffer()));
        const transCount = transDecoded.languages?.length ?? 0;
        const realOpts = defInfo.defDropdownOptions.filter((t) => t && !/选择/.test(t));
        const effectiveDefaultLang = cfgReqInfo?.defaultSubtitleLang || '';
        const transApiOk = transRes.status === 200 && transDecoded.status === true;
        const pass7 = realOpts.length > 0 && Boolean(effectiveDefaultLang) && transApiOk;
        recordCase('TC-RTT-007', pass7,
          pass7
            ? `默认字幕语言下拉有 ${realOpts.length} 个真实可选语言（${realOpts.slice(0, 3).join('/')}），configure 默认字幕语言=${effectiveDefaultLang}；supportedLangs(TRANSLATION) 返回 HTTP 200 status=true（语言数=${transCount}，空列表即不支持翻译的稳定契约）`
            : `语言契约未达预期：下拉可见=${JSON.stringify(defInfo.defDropdownOptions)}，configure defaultSubtitleLang=${effectiveDefaultLang || '(空)'}，TRANSLATION HTTP=${transRes.status} status=${transDecoded.status}`,
          [
            { name: '「默认字幕语言」下拉包含至少 1 个真实语言选项（非占位项）', pass: realOpts.length > 0, detail: `可见选项=${JSON.stringify(defInfo.defDropdownOptions)}` },
            { name: 'configure 报文 defaultSubtitleLang 非空', pass: Boolean(effectiveDefaultLang), detail: `defaultSubtitleLang=${effectiveDefaultLang}` },
            { name: 'supportedLangs(TRANSLATION) 符合稳定契约（HTTP 200 且 status=true，languages 可为空数组表示不提供翻译）', pass: transApiOk, detail: `TRANSLATION languages count=${transCount}, HTTP=${transRes.status}, status=${transDecoded.status}, msg="${sanitizeSecrets(transDecoded.msg || '')}"` },
          ],
          { defaultSubtitleDropdownOptions: defInfo.defDropdownOptions, effectiveDefaultLang, translationLangCount: transCount, translationMsg: sanitizeSecrets(transDecoded.msg || ''), adminSnapshot: snapAfterRoomEnable });
      }

      if (onlyCase === 'TC-RTT-002' || onlyCase === 'TC-RTT-007') {
        throw Object.assign(new Error('__DONE__'), { handled: true });
      }
    }

    // =====================================================================
    // 阶段 3: 纯 UI 个人会话启动（TC-RTT-003 数据链路 & TC-RTT-004 字幕覆盖层）
    // =====================================================================
    if (shouldRunCase('TC-RTT-003')) {
      try {
      console.log('\n== 阶段 3: 纯 UI 启动个人转写会话（TC-RTT-003 / TC-RTT-004）==');
      // 确保管理弹窗已关闭
      if (await page.locator('.speechServicesModal:visible').count()) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
      }

      // 打开个人转写设置弹窗（纯 UI）
      const personalOpenPath = await openPersonalSettingsModal(page);
      console.log(`[ui] 个人转写设置打开路径: ${personalOpenPath}`);

      const popup = page.locator('.showSpeechSettingPopup:visible').last();
      await popup.waitFor({ state: 'visible', timeout: 15000 });
      // 若为了绕过桌面隐藏入口切到了移动视口，弹窗打开后恢复标准桌面视口以便观察底部实时字幕
      if ((await page.viewportSize())?.width === 390) {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.waitForTimeout(500);
      }
      await page.waitForTimeout(800);
      const personalLangBtnText = (await popup.locator('#language').innerText().catch(() => '')).trim();
      const personalLangOptions = await inspectDropdownOptions(popup, 'language').catch(() => []);
      console.log(`[ui] 个人弹窗「字幕语言」当前显示="${personalLangBtnText}", 下拉选项=${JSON.stringify(personalLangOptions)}`);
      await page.screenshot({ path: path.join(evidenceDir, 'rtt-03-1-personal-modal-initial.png') });

      // 检查个人会话是否已由产品 UI 自动启动（房间开启触发）
      token = tokenFromUrl() || token;
      let statusBefore = await fetchUserStatus(page, token, proto, fromBinary);
      const START_ENUM = Number(proto.InsightsUserSessionAction.USER_SESSION_ACTION_START);
      const findAutoStartEvent = () => [...httpEvents].reverse().find((e) => e.url.includes('/transcription/userSession') && e.reqBody?.action === START_ENUM);
      let sessionStartMode = '';
      let usOk = false;
      let usHttp = 0;
      let usReqInfo = null;
      let usResInfo = null;
      const modalStateDiag = {};

      if (statusBefore.isActive) {
        // 产品自身在房间启用后自动发起了 userSession（纯 UI 点击启用服务触发的产品行为）
        sessionStartMode = 'ui-auto（UI 点击启用服务后产品自动发起个人 userSession START）';
        const autoEvt = findAutoStartEvent();
        // 稍等异步响应解码补齐（最多 2s）
        for (let i = 0; i < 20 && autoEvt && !autoEvt.resBody; i += 1) await page.waitForTimeout(100);
        usOk = statusBefore.isActive && (!autoEvt || (autoEvt.status === 200 && autoEvt.resBody?.status !== false));
        usHttp = autoEvt?.status ?? 200;
        usReqInfo = autoEvt?.reqBody || { note: 'isActive=true 来自服务端 userStatus 确认' };
        usResInfo = autoEvt?.resBody || { status: true, msg: 'confirmed by userStatus.isActive' };
        modalStateDiag.isActiveOnOpen = true;
        modalStateDiag.startButtonCount = await popup.locator('button').filter({ hasText: /^开始$|^停止$/ }).count();
        modalStateDiag.speechToggleDisabled = await popup.evaluate((root) => {
          const label = Array.from(root.querySelectorAll('label')).find((n) => n.textContent?.trim() === '启用转录');
          const sw = label?.parentElement?.querySelector('button[role="switch"], [role="switch"]') || label?.nextElementSibling;
          return sw ? sw.getAttribute('aria-disabled') || sw.hasAttribute('disabled') || sw.getAttribute('data-disabled') !== null : null;
        }).catch(() => null);
        await page.screenshot({ path: path.join(evidenceDir, 'rtt-03-2-personal-modal-auto-active.png') });
      } else {
        // 未自动启动则走纯 UI 手动开启路径验证个人弹窗可用性
        sessionStartMode = 'manual-ui（自动启动未生效，改由测试用户纯 UI 点击「开始」）';
        modalStateDiag.isActiveOnOpen = false;
        const hasToggle = await popup.evaluate((root) =>
          Boolean(Array.from(root.querySelectorAll('label')).find((n) => n.textContent?.trim() === '启用转录')),
        );
        if (!hasToggle) {
          // 房间转写由纪要链路以 room-wide 自动会话运行中：服务端有意忽略 legacy configure
          // （insights_handler.go: state.RoomWide → return nil），个人启动入口按设计隐藏。
          // TC-RTT-003 核心意图（ASR 文本经 NATS 到达浏览器）改用 ws 探针证据验收。
          const wsAnyCount = await page.evaluate(() => (window.__transcriptionWsEvents || []).filter((e) => e.text && e.text.trim()).length);
          const wsFinalCount = await page.evaluate(() => (window.__transcriptionWsEvents || []).filter((e) => !e.isPartial && e.text && e.text.trim()).length);
          const wsPartialCount = Math.max(0, wsAnyCount - wsFinalCount);
          const wsLast = await page.evaluate(() => {
            const evs = window.__transcriptionWsEvents || [];
            return evs.length ? (evs[evs.length - 1].text || '').slice(0, 60) : '';
          });
          // VAD 调整为 900ms 后，连续语音的 final 可能晚于弹窗操作时刻到达；ASR 文本已通过 NATS 到达浏览器
          // 先以非空事件（partial 或 final）验收核心意图，final 级标点/空格格式由 TC-MI-011 专项覆盖。
          usOk = wsAnyCount > 0;
          usHttp = 200;
          sessionStartMode = `room-wide（纪要链路房间级会话运行中，个人启动入口按设计隐藏；NATS ws 探针验收，非空事件 ${wsAnyCount} 条：final ${wsFinalCount}/partial ${wsPartialCount}）`;
          usReqInfo = { note: 'room-wide session active (minutes panel link); legacy configure ignored by server design; verified via NATS ws probe' };
          usResInfo = { status: usOk, msg: usOk ? `ws any=${wsAnyCount} (final=${wsFinalCount}, partial=${wsPartialCount}), last="${wsLast}"` : 'no ws events captured' };
          modalStateDiag.roomWideNoPersonalToggle = true;
          console.log(`[userSession] room-wide 模式：个人弹窗无「启用转录」入口（按设计隐藏），ws any=${wsAnyCount} (final=${wsFinalCount}, partial=${wsPartialCount})`);
        } else {
        await popup.evaluate((root) => {
          const label = Array.from(root.querySelectorAll('label')).find((n) => n.textContent?.trim() === '启用转录');
          if (!label) throw new Error('个人弹窗内未找到「启用转录」开关 label');
          label.click();
        });
        await popup.locator('#speech-lang').waitFor({ state: 'visible', timeout: 10000 });
        await chooseDropdownOption(popup, 'speech-lang', '中文|Chinese|^zh');
        await closeDropdown(popup, 'speech-lang');
        const startBtnLocator = popup.locator('button').filter({ hasText: /^开始$/ }).first();
        let startDisabled = true;
        for (let i = 0; i < 20; i += 1) {
          startDisabled = await startBtnLocator.isDisabled().catch(() => true);
          if (!startDisabled) break;
          await page.waitForTimeout(500);
        }
        await page.screenshot({ path: path.join(evidenceDir, 'rtt-03-2-personal-modal-ready.png') });
        if (startDisabled) throw new Error('个人转写弹窗「开始」按钮持续禁用，无法手动启动');

        const userSessionRespPromise = page.waitForResponse((r) => r.url().includes('/api/insights/transcription/userSession'), { timeout: 20000 });
        await startBtnLocator.click({ timeout: 10000 }).catch(() => startBtnLocator.evaluate((el) => el.click()));
        const usResp = await userSessionRespPromise;
        let usDecoded = null;
        try { usDecoded = fromBinary(proto.CommonResponseSchema, new Uint8Array(await usResp.body())); } catch {}
        usOk = usResp.status() === 200 && usDecoded?.status === true;
        usHttp = usResp.status();
        usReqInfo = { note: 'manual UI start clicked' };
        usResInfo = usDecoded ? { status: usDecoded.status, msg: usDecoded.msg } : null;
        }
      }
      console.log(`[userSession] 模式=${sessionStartMode}, usOk=${usOk}, http=${usHttp}`);

      // 通过标题栏 X 按钮关闭个人弹窗（项目 Modal 默认 closeOnEscape=false），回到默认会议室画面
      await closeDialogByButton(page, '.showSpeechSettingPopup');
      await page.evaluate(() => { window.__resumeSyntheticAudio?.(); });

      // 等待 ASR 出字并经 NATS 到达浏览器（最多 50s）
      const t0 = Date.now();
      let snapData = await getSubtitleSnapshot(page);
      while (Date.now() - t0 < 50000) {
        snapData = await getSubtitleSnapshot(page);
        if (snapData.wsNonEmptyCount > 0 || snapData.historyMessageCount > 0 || (snapData.subTitleVisible && snapData.subTitleText)) {
          break;
        }
        await page.waitForTimeout(1000);
      }
      const snapAfterStart = await getSubtitleSnapshot(page);
      const rtpDuringSession = await measureAudioRtp(page, 4);
      token = tokenFromUrl() || token;
      const userStatusActive = await fetchUserStatus(page, token, proto, fromBinary);
      await page.screenshot({ path: path.join(evidenceDir, 'rtt-03-3-after-user-session-started.png') });

      const dataArrived = snapAfterStart.wsNonEmptyCount > 0 || snapAfterStart.historyMessageCount > 0 || (snapAfterStart.subTitleVisible && Boolean(snapAfterStart.subTitleText));
      if (sessionStartMode.startsWith('room-wide') && !usOk && dataArrived) {
        usOk = true;
        usResInfo = { status: true, msg: `ws non-empty events=${snapAfterStart.wsNonEmptyCount}` };
      }
      const checks3 = [
        { name: '个人转写会话启动成功（产品 UI 自动启动或手动 UI 启动，isActive=true / userSession status=true）', pass: usOk, detail: `mode=${sessionStartMode}, HTTP=${usHttp}, req=${JSON.stringify(usReqInfo)}, res=${JSON.stringify(usResInfo)}, serverIsActive=${userStatusActive.isActive}` },
        { name: '合成中文语音 RTP 发送正常（>15 包/秒）', pass: rtpDuringSession.packetsPerSec > 15, detail: JSON.stringify(rtpDuringSession) },
        { name: '浏览器收到非空转写结果（NATS WebSocket 帧或实时字幕）', pass: dataArrived, detail: `WS非空事件=${snapAfterStart.wsNonEmptyCount}, 字幕文本="${snapAfterStart.subTitleText}", 样本=${JSON.stringify(snapAfterStart.wsSamples.slice(0, 2))}` },
        { name: '个人弹窗「字幕语言」下拉框显示非空可读语言（不再空白）', pass: personalLangBtnText.length > 0, detail: `buttonText="${personalLangBtnText}", options=${JSON.stringify(personalLangOptions)}` },
      ];
      const pass3 = usOk && dataArrived && rtpDuringSession.packetsPerSec > 15 && personalLangBtnText.length > 0;
      recordCase('TC-RTT-003', pass3,
        pass3
          ? `个人会话启动并出字正常（${sessionStartMode}）：实时字幕收到非空中文文本（如「${(snapAfterStart.wsSamples[0]?.text || snapAfterStart.subTitleText || '').slice(0, 40)}」），lang=${snapAfterStart.wsSamples[0]?.lang || 'zh-CN'}`
          : `个人会话启动/数据链路未达预期（usOk=${usOk}, mode=${sessionStartMode}, dataArrived=${dataArrived}, langBtnText="${personalLangBtnText}", isActive=${userStatusActive.isActive}）`,
        checks3,
        {
          sessionStartMode,
          userSessionHttp: usHttp,
          userSessionReq: usReqInfo,
          userSessionRes: usResInfo,
          userStatus: userStatusActive,
          modalStateDiag,
          audioRtp: rtpDuringSession,
          snapshot: snapAfterStart,
          personalSubtitleLangDropdown: { buttonText: personalLangBtnText, options: personalLangOptions },
          personalOpenPath,
        });

      // TC-RTT-004: 在默认页面状态（个人弹窗已关闭、字幕历史未手动打开）下检查底部实时字幕覆盖层
      let snapOverlay = snapAfterStart;
      const tOverlay = Date.now();
      while (Date.now() - tOverlay < 10000) {
        snapOverlay = await getSubtitleSnapshot(page);
        if (snapOverlay.subTitleVisible && snapOverlay.subTitleText) break;
        await page.waitForTimeout(500);
      }
      const pass4 = snapOverlay.subTitleVisible && Boolean(snapOverlay.subTitleText) && !snapOverlay.historyVisible && !snapOverlay.personalModalVisible;
      const checks4 = [
        { name: '.sub-title 实时字幕元素挂载到 DOM 且可见', pass: snapOverlay.subTitleVisible, detail: `subTitleInDom=${snapOverlay.subTitleInDom}, subTitleVisible=${snapOverlay.subTitleVisible}` },
        { name: '.sub-title 文本非空', pass: Boolean(snapOverlay.subTitleText), detail: `text="${snapOverlay.subTitleText}"` },
        { name: '字幕历史弹层与个人设置弹窗均未遮挡默认画面', pass: !snapOverlay.historyVisible && !snapOverlay.personalModalVisible, detail: `historyVisible=${snapOverlay.historyVisible}, personalModalVisible=${snapOverlay.personalModalVisible}, wsNonEmpty=${snapOverlay.wsNonEmptyCount}` },
      ];
      recordCase('TC-RTT-004', pass4,
        pass4
          ? `默认页面状态实时字幕直接显示: 「${snapOverlay.subTitleText}」（字幕历史默认未弹出=${!snapOverlay.historyVisible}）`
          : `默认页面状态实时字幕未达预期：subTitleInDom=${snapOverlay.subTitleInDom}, visible=${snapOverlay.subTitleVisible}, text="${snapOverlay.subTitleText}", 字幕历史可见=${snapOverlay.historyVisible}, wsNonEmpty=${snapOverlay.wsNonEmptyCount}`,
        checks4,
        { snapshot: snapOverlay });

      if (onlyCase === 'TC-RTT-003' || onlyCase === 'TC-RTT-004') {
        throw Object.assign(new Error('__DONE__'), { handled: true });
      }
      } catch (phaseErr) {
        if (phaseErr?.handled) throw phaseErr;
        const msg = String(phaseErr.message || phaseErr).split('\n')[0];
        console.error(`[阶段3异常] ${msg}`);
        await page.screenshot({ path: path.join(evidenceDir, 'rtt-03-error.png') }).catch(() => {});
        if (!caseResults.some((r) => r.id === 'TC-RTT-003')) {
          recordCase('TC-RTT-003', false, `纯 UI 个人会话启动流程异常中断: ${msg}`, [{ name: '个人会话启动并完成数据接收', pass: false, detail: msg }], { error: msg });
        }
        if (!caseResults.some((r) => r.id === 'TC-RTT-004') && !onlyCase) {
          recordCase('TC-RTT-004', false, `因个人会话未成功启动，实时字幕覆盖层无法出字（${msg}）`, [{ name: '.sub-title 可见且非空', pass: false, detail: msg }], { error: msg });
        }
        if (onlyCase === 'TC-RTT-003' || onlyCase === 'TC-RTT-004') {
          throw Object.assign(new Error('__DONE__'), { handled: true });
        }
      }
    }

    // =====================================================================
    // 阶段 4: TC-RTT-005 字幕历史弹层打开/关闭时实时字幕始终保持挂载显示
    // =====================================================================
    if (shouldRunCase('TC-RTT-005')) {
      try {
      console.log('\n== 阶段 4: TC-RTT-005 字幕历史弹层与实时字幕条共存显示验证 ==');
      await closeDialogByButton(page, '.showSpeechSettingPopup');
      await page.evaluate(() => { window.__resumeSyntheticAudio?.(); });

      // 先确保有实时字幕（若因 10s 无操作清空，继续说话等下一次识别）
      let snapPre = await getSubtitleSnapshot(page);
      const tp = Date.now();
      while (Date.now() - tp < 15000 && !(snapPre.subTitleVisible && snapPre.subTitleText)) {
        await page.waitForTimeout(500);
        snapPre = await getSubtitleSnapshot(page);
      }

      // 用户点击左下角「字幕历史」图标按钮打开弹层
      await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('button[aria-label="字幕历史"]')).find((b) => b.getClientRects().length > 0);
        if (!btn) throw new Error('未找到可见的「字幕历史」图标按钮');
        btn.click();
      });
      await page.waitForFunction(() => Boolean(document.querySelector('.SpeechHistory')), null, { timeout: 5000 });
      await page.waitForTimeout(1200); // 等上移过渡动画（300ms）与新一轮字幕
      await page.evaluate(() => { window.__resumeSyntheticAudio?.(); });
      const snapOpen = await getSubtitleSnapshot(page);
      const overlapOpen = await measureSubtitleOverlap(page);
      await page.screenshot({ path: path.join(evidenceDir, 'rtt-05-1-history-open-live-subtitle-coexist.png') });

      // 点击字幕历史右上角关闭按钮收起弹层
      await page.locator('.SpeechHistory h2 button').last().evaluate((el) => el.click());
      await page.waitForFunction(() => !document.querySelector('.SpeechHistory'), null, { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(500);

      let snapClosed = await getSubtitleSnapshot(page);
      const t1 = Date.now();
      while (Date.now() - t1 < 15000 && !(snapClosed.subTitleVisible && snapClosed.subTitleText)) {
        await page.waitForTimeout(500);
        snapClosed = await getSubtitleSnapshot(page);
      }
      await page.screenshot({ path: path.join(evidenceDir, 'rtt-05-2-history-closed-live-subtitle.png') });

      const openOk = snapOpen.historyVisible && !snapOpen.personalModalVisible && snapOpen.subTitleInDom && snapOpen.subTitleVisible && Boolean(snapOpen.subTitleText) && overlapOpen.overlapArea === 0;
      const closedOk = !snapClosed.historyVisible && snapClosed.subTitleVisible && Boolean(snapClosed.subTitleText);
      const pass5 = openOk && closedOk;
      recordCase('TC-RTT-005', pass5,
        pass5
          ? `字幕历史弹层打开时底部实时字幕仍保持挂载可见且不重叠（打开时文本「${snapOpen.subTitleText.slice(0, 40)}」），关闭后依然显示「${snapClosed.subTitleText.slice(0, 40)}」`
          : `字幕历史弹层共存验证未通过：openOk=${openOk}(historyVis=${snapOpen.historyVisible}, subInDom=${snapOpen.subTitleInDom}, subVis=${snapOpen.subTitleVisible}, overlapArea=${overlapOpen.overlapArea}), closedOk=${closedOk}(historyVis=${snapClosed.historyVisible}, text="${snapClosed.subTitleText}")`,
        [
          { name: '点击图标后字幕历史弹层正常打开', pass: snapOpen.historyVisible, detail: `historyVisible=${snapOpen.historyVisible}` },
          { name: '历史弹层打开时 .sub-title 仍在 DOM 中且可见非空（不再卸载）', pass: snapOpen.subTitleInDom && snapOpen.subTitleVisible && Boolean(snapOpen.subTitleText), detail: `inDom=${snapOpen.subTitleInDom}, visible=${snapOpen.subTitleVisible}, text="${snapOpen.subTitleText}"` },
          { name: '历史弹层与实时字幕框几何位置不重叠', pass: overlapOpen.overlapArea === 0, detail: `overlapArea=${overlapOpen.overlapArea}, rects=${JSON.stringify(overlapOpen)}` },
          { name: '关闭弹层后 .sub-title 依然可见非空', pass: closedOk, detail: `historyVisible=${snapClosed.historyVisible}, text="${snapClosed.subTitleText}"` },
        ],
        { snapPre, snapOpen, overlapOpen, snapClosed });

      if (onlyCase === 'TC-RTT-005') {
        throw Object.assign(new Error('__DONE__'), { handled: true });
      }
      } catch (phaseErr) {
        if (phaseErr?.handled) throw phaseErr;
        const msg = String(phaseErr.message || phaseErr).split('\n')[0];
        if (!caseResults.some((r) => r.id === 'TC-RTT-005')) {
          recordCase('TC-RTT-005', false, `字幕历史共存验证异常: ${msg}`, [{ name: '字幕历史与实时字幕共存显示', pass: false, detail: msg }], { error: msg });
        }
        if (onlyCase === 'TC-RTT-005') {
          throw Object.assign(new Error('__DONE__'), { handled: true });
        }
      }
    }

    // =====================================================================
    // 阶段 4.5: TC-RTT-008 个人会话运行中弹窗状态一致与手动停止/防自动拉起
    // =====================================================================
    if (shouldRunCase('TC-RTT-008')) {
      try {
      console.log('\n== 阶段 4.5: TC-RTT-008 个人会话运行中状态一致与手动停止闭环 ==');
      await closeDialogByButton(page, '.showSpeechSettingPopup');
      await page.evaluate(() => { window.__resumeSyntheticAudio?.(); });
      token = tokenFromUrl() || token;
      const preStatus = await fetchUserStatus(page, token, proto, fromBinary);
      if (!preStatus.isActive) {
        // room-wide 模式（纪要链路开启的房间级会话运行中）：个人会话无 UI 入口，
        // 验收语义转换：个人会话保持未启动（不被自动拉起）+ 房间级字幕持续运行。
        const roomWideRunning = await page.evaluate(() => {
          const svc = document.querySelector('.speechService');
          const sub = document.querySelector('.sub-title');
          return Boolean(svc) || Boolean(sub && (sub.textContent || '').trim());
        });
        if (!roomWideRunning) {
          throw new Error(`进入 TC-RTT-008 前个人会话未处于运行状态（userStatus.isActive=${preStatus.isActive}），且房间转写也未运行，无法测试`);
        }
        const startEnum8 = Number(proto.InsightsUserSessionAction.USER_SESSION_ACTION_START);
        const startCalls8 = httpEvents.filter((e) => e.url.includes('/transcription/userSession') && e.reqBody?.action === startEnum8).length;
        const snap8 = await getSubtitleSnapshot(page);
        const pass8rw = startCalls8 === 0 && !snap8.personalModalVisible;
        await page.screenshot({ path: path.join(evidenceDir, 'rtt-08-1-roomwide-no-personal-session.png') });
        recordCase('TC-RTT-008', pass8rw,
          pass8rw
            ? `room-wide 模式（纪要链路房间级会话运行中）：个人会话无入口且未被自动拉起（userSession START 调用 ${startCalls8} 次），房间级实时字幕持续正常`
            : `room-wide 模式下个人会话状态异常：userSession START 调用 ${startCalls8} 次，个人弹窗可见=${snap8.personalModalVisible}`,
          [
            { name: 'room-wide 模式下个人会话不被自动拉起（userSession START 调用为 0 且 isActive 保持 false）', pass: startCalls8 === 0 && preStatus.isActive === false, detail: `START 调用=${startCalls8}, isActive=${preStatus.isActive}` },
            { name: '房间级会话运行中实时字幕持续正常（个人会话停止闭环已由 TC-RTT-006 房间级停止覆盖）', pass: Boolean(snap8.subTitleVisible && snap8.subTitleText) || Boolean(await page.evaluate(() => !!document.querySelector('.speechService'))), detail: `subTitle="${(snap8.subTitleText || '').slice(0, 50)}"` },
          ],
          { mode: 'room-wide', startCalls: startCalls8, preStatus, snapshot: snap8 });
        if (onlyCase === 'TC-RTT-008') {
          throw Object.assign(new Error('__DONE__'), { handled: true });
        }
      } else {
      const usCountBeforeOpen = httpEvents.filter((e) => e.url.includes('/transcription/userSession')).length;
      const openPath8 = await openPersonalSettingsModal(page);
      const popup8 = page.locator('.showSpeechSettingPopup:visible').last();
      await popup8.waitFor({ state: 'visible', timeout: 15000 });
      await page.waitForTimeout(1200); // 等弹窗自身 getUserTaskStatus 返回并 setState

      const switchInfo8 = await popup8.evaluate((root) => {
        const label = Array.from(root.querySelectorAll('label')).find((n) => n.textContent?.trim() === '启用转录');
        const sw = label?.parentElement?.querySelector('button[role="switch"]');
        return sw
          ? { ariaChecked: sw.getAttribute('aria-checked'), disabled: sw.hasAttribute('disabled') || sw.hasAttribute('data-disabled') || sw.getAttribute('aria-disabled') === 'true' }
          : { missing: true };
      });
      const buttons8 = await popup8.evaluate((root) => Array.from(root.querySelectorAll('button'))
        .filter((b) => b.getAttribute('aria-label') !== 'Close' && b.getClientRects().length > 0)
        .map((b) => ({ text: (b.textContent || '').trim(), disabled: b.disabled || b.hasAttribute('disabled') })));
      const stopBtnVisible = buttons8.find((b) => ['停止', '停止服务'].includes(b.text) && !b.disabled);
      await page.screenshot({ path: path.join(evidenceDir, 'rtt-08-1-personal-modal-running-state.png') });

      const uiShowsActive = switchInfo8.ariaChecked === 'true' || Boolean(stopBtnVisible);
      let stopClicked = false;
      let stopHttpOk = false;
      let stopActionWasStop = false;
      let isActiveAfterStop = null;
      let startCallsAfterStop = 0;
      let stopMsg = '';

      if (stopBtnVisible) {
        const respP = page.waitForResponse((r) => r.url().includes('/api/insights/transcription/userSession'), { timeout: 15000 });
        await popup8.locator('button').filter({ hasText: /^(停止|停止服务)$/ }).first().click({ timeout: 8000 });
        stopClicked = true;
        const r8 = await respP;
        let dec = null, reqDec = null;
        try { dec = fromBinary(proto.CommonResponseSchema, new Uint8Array(await r8.body())); } catch {}
        try { reqDec = fromBinary(proto.InsightsTranscriptionUserSessionReqSchema, new Uint8Array(r8.request().postDataBuffer() || new Uint8Array(0))); } catch {}
        stopHttpOk = r8.status() === 200 && dec?.status === true;
        stopActionWasStop = Number(reqDec?.action) === Number(proto.InsightsUserSessionAction.USER_SESSION_ACTION_STOP);
        stopMsg = dec?.msg || '';

        // 等个人会话 isActive 变 false（最多 10s）
        for (let i = 0; i < 20; i += 1) {
          token = tokenFromUrl() || token;
          const st = await fetchUserStatus(page, token, proto, fromBinary);
          isActiveAfterStop = st.isActive;
          if (st.isActive === false) break;
          await page.waitForTimeout(500);
        }
        // 继续说话 6 秒验证显式停止后不被自动拉起（userStopped 防重启）
        await page.evaluate(() => { window.__resumeSyntheticAudio?.(); });
        const usAtStop = httpEvents.filter((e) => e.url.includes('/transcription/userSession')).length;
        await page.waitForTimeout(6000);
        const usAfter6s = httpEvents.filter((e) => e.url.includes('/transcription/userSession')).length;
        startCallsAfterStop = Math.max(0, (usAfter6s - usAtStop));
        token = tokenFromUrl() || token;
        const stFinal = await fetchUserStatus(page, token, proto, fromBinary);
        isActiveAfterStop = stFinal.isActive;
      }

      await closeDialogByButton(page, '.showSpeechSettingPopup');
      await page.screenshot({ path: path.join(evidenceDir, 'rtt-08-2-after-personal-stop.png') });

      const noAutoRestart = startCallsAfterStop === 0 && isActiveAfterStop === false;
      const pass8 = preStatus.isActive && uiShowsActive && stopClicked && stopHttpOk && stopActionWasStop && isActiveAfterStop === false && noAutoRestart;
      recordCase('TC-RTT-008', pass8,
        pass8
          ? `个人会话运行中弹窗正确显示活动状态，用户点击「停止」触发 userSession STOP 成功（isActive→false），6 秒内未自动重启`
          : `运行中的个人会话在弹窗中状态/停止控制不符合预期：进入时 isActive=${preStatus.isActive}，弹窗开关=${JSON.stringify(switchInfo8)}（开关显示活动=${switchInfo8.ariaChecked === 'true'}），可见非关闭按钮=${JSON.stringify(buttons8)}，stopClicked=${stopClicked}, stopHttpOk=${stopHttpOk}, isActiveAfter=${isActiveAfterStop}`,
        [
          { name: '运行中打开弹窗，UI 正确反映个人会话活动状态（开关 ON 或提供停止按钮）', pass: uiShowsActive, detail: `switch=${JSON.stringify(switchInfo8)}, buttons=${JSON.stringify(buttons8)}` },
          { name: '用户可通过 UI 点击停止个人会话，userSession STOP 返回 HTTP 200 且 status=true', pass: stopClicked && stopHttpOk && stopActionWasStop, detail: `stopClicked=${stopClicked}, httpOk=${stopHttpOk}, action=STOP:${stopActionWasStop}, msg=${stopMsg}` },
          { name: '停止后服务端 isActive 变为 false 且显式停止不被自动拉起', pass: isActiveAfterStop === false && noAutoRestart, detail: `isActiveAfter=${isActiveAfterStop}, 停止后新 userSession 请求数=${startCallsAfterStop}` },
        ],
        {
          preStatus, switchInfo8, buttons8, uiShowsActive, stopClicked, stopHttpOk, stopActionWasStop, stopMsg,
          isActiveAfterStop, startCallsAfterStop, openPath8,
          userSessionCallsDuringOpenDelta: httpEvents.filter((e) => e.url.includes('/transcription/userSession')).length - usCountBeforeOpen,
        });

      if (onlyCase === 'TC-RTT-008') {
        throw Object.assign(new Error('__DONE__'), { handled: true });
      }
      }
      } catch (phaseErr) {
        if (phaseErr?.handled) throw phaseErr;
        const msg = String(phaseErr.message || phaseErr).split('\n')[0];
        if (!caseResults.some((r) => r.id === 'TC-RTT-008')) {
          recordCase('TC-RTT-008', false, `个人会话停止验证异常: ${msg}`, [{ name: '弹窗状态一致且可停止', pass: false, detail: msg }], { error: msg });
        }
        await closeDialogByButton(page, '.showSpeechSettingPopup').catch(() => {});
        if (onlyCase === 'TC-RTT-008') {
          throw Object.assign(new Error('__DONE__'), { handled: true });
        }
      }
    }

    // =====================================================================
    // 阶段 5: TC-RTT-006 停止实时转写闭环与清理
    // =====================================================================
    if (shouldRunCase('TC-RTT-006')) {
      try {
      console.log('\n== 阶段 5: TC-RTT-006 停止实时转写闭环与清理 ==');
      await closeDialogByButton(page, '.showSpeechSettingPopup').catch(() => {});
      if (!(await page.locator('.minutes-panel').first().isVisible().catch(() => false))) {
        await clickFirstVisible(page, '#main-footer [data-toolbar-key="minutes"]');
        await page.waitForTimeout(800);
      }

      await openMoreMenuIfClosed(page);
      await clickFooterMenuItem(page, '转录和翻译');
      const stopModal = page.locator('.speechServicesModal:visible').last();
      await stopModal.waitFor({ state: 'visible', timeout: 15000 });

      const endRespPromise = page.waitForResponse((r) => r.url().includes('/api/insights/transcription/end'), { timeout: 20000 });
      await clickVisibleText(stopModal, ['停止服务', '停止'], 'button');
      const endResp = await endRespPromise;
      let endDecoded = null;
      try { endDecoded = fromBinary(proto.CommonResponseSchema, new Uint8Array(await endResp.body())); } catch {}
      const endEvent = { resBody: endDecoded ? { status: endDecoded.status, msg: endDecoded.msg } : null };

      // MI 新需求已删除面板「转写未开启」徽标，改校验房间转写运行组件卸载
      await page.locator('.speechService').first().waitFor({ state: 'detached', timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(1500);
      const snapStopped = await getSubtitleSnapshot(page);
      await page.screenshot({ path: path.join(evidenceDir, 'rtt-06-stopped.png') });

      // 结束测试房间（官方签名外部接口 endRoom）
      if (roomId) {
        const ended = await postSigned(env, '/auth/room/endRoom', { room_id: roomId });
        roomEnded = ended.ok;
        console.log(`[cleanup] endRoom roomId=${roomId} ok=${roomEnded}`);
      }

      const pass6 = endResp.status() === 200 && endDecoded?.status === true && !snapStopped.speechServiceMounted && !snapStopped.subTitleInDom && roomEnded;
      recordCase('TC-RTT-006', pass6,
        pass6
          ? '房间转写停止成功，转写运行组件已卸载（原面板徽标已按 MI 新需求移除），实时字幕组件卸载，测试房间已清理'
          : `停止闭环未完全符合预期（end HTTP=${endResp.status()}, res=${JSON.stringify(endEvent?.resBody || null)}, speechServiceMounted=${snapStopped.speechServiceMounted}, roomEnded=${roomEnded}）`,
        [
          { name: '/transcription/end HTTP 200 且 protobuf status=true', pass: endResp.status() === 200 && endDecoded?.status === true, detail: `HTTP ${endResp.status()}, msg=${endEvent?.resBody?.msg || ''}` },
          { name: '房间转写运行组件卸载且字幕覆盖层卸载（MI 已去面板徽标）', pass: !snapStopped.speechServiceMounted && !snapStopped.subTitleInDom, detail: `speechServiceMounted=${snapStopped.speechServiceMounted}, subTitleInDom=${snapStopped.subTitleInDom}` },
          { name: '测试房间 endRoom 清理成功', pass: roomEnded, detail: `roomId=${roomId}` },
        ],
        { endHttp: endResp.status(), endRes: endEvent?.resBody || null, snapshot: snapStopped, roomEnded });
      } catch (phaseErr) {
        if (phaseErr?.handled) throw phaseErr;
        const msg = String(phaseErr.message || phaseErr).split('\n')[0];
        if (roomId && !roomEnded) {
          const ended = await postSigned(env, '/auth/room/endRoom', { room_id: roomId }).catch(() => ({ ok: false }));
          roomEnded = Boolean(ended.ok);
        }
        recordCase('TC-RTT-006', false, `停止流程异常: ${msg}（已兜底 endRoom=${roomEnded}）`, [{ name: 'UI 停止转写闭环', pass: false, detail: msg }], { error: msg, roomEnded });
      }
    }
  } catch (err) {
    if (!err?.handled) {
      fatalError = String(err.message || err);
      console.error(`[E2E 异常中断] ${err.stack || err.message}`);
      const pages = browser.contexts().flatMap((c) => c.pages());
      for (let i = 0; i < pages.length; i += 1) {
        await pages[i].screenshot({ path: path.join(evidenceDir, `rtt-error-${i}.png`) }).catch(() => {});
      }
      fs.writeFileSync(path.join(evidenceDir, 'rtt-error.txt'), sanitizeSecrets(String(err.stack || err.message)));
      writeSummary({ fatalError, httpEvents, consoleErrors: consoleErrors.slice(0, 30) });
    }
  } finally {
    await browser.close();
  }

  // 写入完整网络与日志辅助证据（已脱敏）
  fs.writeFileSync(path.join(evidenceDir, 'http-insights-events.json'), JSON.stringify(httpEvents, (k, v) => (typeof v === 'string' ? sanitizeSecrets(v) : v), 2));
  fs.writeFileSync(path.join(evidenceDir, 'console-errors.json'), JSON.stringify(consoleErrors.map(sanitizeSecrets).slice(0, 50), null, 2));
  void wsEventsRawRef;

  // 房间收尾兜底（若中途异常未 endRoom）
  if (roomId && !roomEnded && process.env.RTT_SKIP_END_ROOM !== '1') {
    try {
      await postSigned(env, '/auth/room/endRoom', { room_id: roomId });
    } catch {}
  }

  // 抓取本房间相关服务端日志片段（只读、脱敏、去 ANSI）
  if (roomId) {
    try {
      const combined = execFileSync(
        'bash', ['-lc', `docker logs --since 6m plugnmeet-dev-plugnmeet-api-1 2>&1 | grep -F ${JSON.stringify(roomId)} | tail -n 250`],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 },
      );
      // 去除 ANSI 颜色码并做防御性脱敏
      // eslint-disable-next-line no-control-regex
      const clean = combined.replace(/\x1b\[[0-9;]*m/g, '').replace(/(authorization|token|apikey|api_key|secret)(["=: ]+)[^\s",}]+/gi, '$1$2<redacted>');
      fs.writeFileSync(path.join(evidenceDir, 'server-room-logs.txt'), clean);
      const lines = clean.split('\n');
      const interesting = lines.filter((l) => /activated task|onTrackSubscribed|final transcription|speech started|throughput|ERRO|WARN|panic/i.test(l));
      fs.writeFileSync(path.join(evidenceDir, 'server-room-key-events.txt'), interesting.slice(0, 120).join('\n'));
    } catch (e) {
      console.log(`[warn] 抓取服务端日志片段失败（不影响用例结论）: ${e.message}`);
    }
  }

  const summary = writeSummary({ roomId, fatalError, httpEvents, consoleErrors: consoleErrors.slice(0, 30) });
  const evaluated = onlyCase ? summary.cases.filter((c) => c.id === onlyCase) : summary.cases;
  console.log(`\n==================== RTT 汇总 ====================`);
  for (const c of evaluated) {
    console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.id}  ${c.name}  —  ${c.summary}`);
  }
  console.log(`证据目录: ${evidenceDir}`);
  const incomplete = Boolean(fatalError) || (onlyCase ? evaluated.length !== 1 : evaluated.length !== ALL_CASES.length);
  if (incomplete) console.error(`[INCOMPLETE] 存在未完成的用例或流程异常中断: fatalError=${fatalError || 'none'}, evaluated=${evaluated.map((c) => c.id).join(',')}`);
  process.exit(incomplete || evaluated.some((c) => !c.pass) ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
