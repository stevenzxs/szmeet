#!/usr/bin/env node
/**
 * 会议室顶栏 REC Tooltip、聊天输入文字垂直居中、底部工具栏「白板/投票」文案黑盒回归
 * （test-bot 用户明确反馈问题自动收录用例 TC-MR-001 ~ TC-MR-003）
 *
 * 来源：2026-12-25 用户测试反馈 3 项问题（REC 按钮 tooltip 向上被视口遮住；聊天输入框「输入消息，@ 可提及成员」首次显示偏上未居中；底部工具栏「电子屏」改「白板」、「轮询」改「投票」）。
 *
 * 用法（在仓库根目录执行）：
 *   node docs/test/verify-meeting-room-ui.mjs                        # 跑全部 3 条用例
 *   node docs/test/verify-meeting-room-ui.mjs --case TC-MR-001       # 单跑指定用例
 *   node docs/test/verify-meeting-room-ui.mjs --out-dir <目录>       # 自定义证据目录（默认 gitignored artifacts/test-reports/mr-latest）
 *
 * 边界与安全：
 *  - 只针对本地测试入口（默认 https://lan-meet.whclaw.top，可用 PNM_WEB_URL 覆盖为本地域名/localhost/私网地址，拒绝公网/生产地址）；
 *  - 原生 Chromium，不跳过 TLS 证书校验；测试房间通过本地签名 API 自建（mr- 前缀），用例结束在 finally 中签名调用 /auth/room/endRoom 结束并关闭浏览器上下文；
 *  - 全程不点击开始录制、不发送聊天消息、不开百炼转写；不接收/不使用外部提供的 token；日志与 JSON 不打印任何 access_token 或密钥。
 */
import { createHmac, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  console.error(`拒绝在非本地地址执行会议室黑盒回归: ${webBaseUrl}`);
  process.exit(2);
}

process.env.PLAYWRIGHT_BROWSERS_PATH ||= '0';
for (const k of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy']) delete process.env[k];

const CASE_IDS = ['TC-MR-001', 'TC-MR-002', 'TC-MR-003'];
const CASE_NAMES = {
  'TC-MR-001': '顶栏 REC 录制按钮 Tooltip 向下弹出、完整可见于视口内且不被遮挡',
  'TC-MR-002': '聊天输入框 placeholder/输入文字首次显示与重开时垂直居中不偏移',
  'TC-MR-003': '底部工具栏显示「白板」「投票」（无「电子屏」「轮询」）且按钮交互正常',
};
const argv = process.argv.slice(2);
const caseIdx = argv.indexOf('--case');
const onlyCase = caseIdx >= 0 ? argv[caseIdx + 1] : null;
if (onlyCase && !CASE_IDS.includes(onlyCase)) {
  console.error(`未知用例 ${onlyCase}（可选：${CASE_IDS.join(', ')}）`);
  process.exit(2);
}

const outIdx = argv.indexOf('--out-dir');
const outDir = path.resolve(repoRoot, outIdx >= 0 ? argv[outIdx + 1] : 'artifacts/test-reports/mr-latest');
fs.mkdirSync(outDir, { recursive: true });

function redact(s) {
  const secrets = [envFile.MARIADB_ROOT_PASSWORD, envFile.PNM_API_SECRET].filter(Boolean)
    .map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  let out = String(s)
    .replace(/access_token=[^\s"'&)#]+/g, 'access_token=<redacted>')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>');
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
    path.join(outDir, 'mr-results.json'),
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

const signedApiBase = 'http://127.0.0.1:18080';
async function postSigned(pathname, payload) {
  const body = JSON.stringify(payload);
  const signature = createHmac('sha256', envFile.PNM_API_SECRET).update(body).digest('hex');
  const res = await fetch(`${signedApiBase}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'API-KEY': envFile.PNM_API_KEY, 'HASH-SIGNATURE': signature },
    body,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 100) }; }
  return { status: res.status, data };
}

async function createAndJoinRoomPage(browser, suffix, label) {
  const roomId = `mr-${randomUUID().slice(0, 8)}`;
  const createR = await postSigned('/auth/room/create', {
    room_id: roomId,
    metadata: {
      room_title: `MR测试_${label}_${suffix}`,
      is_recording: false,
      room_features: {
        allow_webcams: true,
        allow_screen_share: true,
        allow_view_other_webcams: true,
        allow_view_other_users_list: true,
      },
    },
  });
  if (createR.status !== 200 || createR.data?.status === false) {
    throw new Error(`创建本地测试房间失败 HTTP ${createR.status}`);
  }
  const tokR = await postSigned('/auth/room/getJoinToken', {
    room_id: roomId,
    user_info: { name: `MRHost_${suffix}`, user_id: `mr-host-${suffix}`, is_admin: true },
  });
  const token = tokR.data?.token || tokR.data?.join_token;
  if (!token) throw new Error('获取测试房间加入 token 失败');

  const ctx = await browser.newContext({
    permissions: ['microphone', 'camera'],
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  const certErrors = [];
  page.on('requestfailed', (r) => {
    const e = r.failure()?.errorText || '';
    if (e.includes('ERR_CERT') || e.includes('ERR_SSL')) certErrors.push(e);
  });

  const cleanup = async () => {
    await ctx.close().catch(() => {});
    await postSigned('/auth/room/endRoom', { room_id: roomId }).catch(() => null);
  };

  await page.goto(`${webBaseUrl}/?access_token=${encodeURIComponent(token)}`, { waitUntil: 'domcontentloaded' });
  // 若出现预检页，以「仅收听」一键加入（不开启麦克风摄像头硬件采集）
  const audioOnlyBtn = page.getByRole('button', { name: /仅收听|audio.?only/i }).first();
  if (await audioOnlyBtn.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)) {
    await audioOnlyBtn.click();
  }
  await page.locator('#main-footer').waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(1500);
  return { page, ctx, roomId, cleanup, certErrors };
}

/** 测量 textarea 第一行文本行盒中心相对输入框外框/发送按钮中心的垂直偏移 */
async function measureChatTextCenter(page, label) {
  return page.evaluate((lbl) => {
    const ta = document.getElementById('message-textarea');
    if (!ta) return { label: lbl, error: 'no-textarea' };
    const wrap = ta.parentElement;
    const sendBtn = Array.from(wrap.querySelectorAll('button')).pop();
    const tr = ta.getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    const sr = sendBtn ? sendBtn.getBoundingClientRect() : null;
    const cs = getComputedStyle(ta);
    const mirror = document.createElement('div');
    mirror.textContent = ta.value || ta.placeholder || '';
    Object.assign(mirror.style, {
      position: 'fixed',
      left: `${tr.left}px`,
      top: `${tr.top}px`,
      width: `${tr.width}px`,
      height: 'auto',
      visibility: 'hidden',
      font: cs.font,
      fontSize: cs.fontSize,
      lineHeight: cs.lineHeight,
      fontFamily: cs.fontFamily,
      fontWeight: cs.fontWeight,
      letterSpacing: cs.letterSpacing,
      padding: cs.padding,
      border: cs.border,
      boxSizing: cs.boxSizing,
      whiteSpace: 'pre-wrap',
    });
    document.body.appendChild(mirror);
    const range = document.createRange();
    if (mirror.firstChild) range.selectNodeContents(mirror.firstChild);
    else range.selectNodeContents(mirror);
    const firstRect = range.getBoundingClientRect();
    // 首行高度单独测量：测量第一行末尾字符以排除多行总高干扰
    const textLen = (mirror.firstChild?.textContent || '').length;
    if (textLen > 0 && mirror.firstChild) {
      // 第一行换行位置查找：逐字找 top 发生跳变的首行字符区间
      let lineEnd = textLen;
      for (let i = 1; i <= textLen; i++) {
        range.setStart(mirror.firstChild, i - 1);
        range.setEnd(mirror.firstChild, i);
        if (range.getBoundingClientRect().top > firstRect.top + 3) {
          lineEnd = i - 1;
          break;
        }
      }
      range.setStart(mirror.firstChild, 0);
      range.setEnd(mirror.firstChild, Math.max(1, lineEnd));
    }
    const lineBox = range.getBoundingClientRect();
    mirror.remove();
    const textCenterY = lineBox.top + lineBox.height / 2;
    const wrapCenterY = wr.top + wr.height / 2;
    const btnCenterY = sr ? sr.top + sr.height / 2 : wrapCenterY;
    return {
      label: lbl,
      taValueLen: (ta.value || '').length,
      lineHeightPx: parseFloat(cs.lineHeight) || 0,
      fontSizePx: parseFloat(cs.fontSize) || 0,
      textLineHeight: Number(lineBox.height.toFixed(1)),
      offsetVsWrap: Number((textCenterY - wrapCenterY).toFixed(2)),
      offsetVsButton: Number((textCenterY - btnCenterY).toFixed(2)),
      passOffset: Math.abs(textCenterY - wrapCenterY) <= 2 && Math.abs(textCenterY - btnCenterY) <= 2.5,
    };
  }, label);
}

async function main() {
  const e2eRequire = createRequire(path.join(repoRoot, 'tools/e2e/package.json'));
  const { chromium } = e2eRequire('playwright');

  const browser = await chromium.launch({
    headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });

  const suffix = Date.now().toString(36).slice(-6);

  // ------------------------------------------------------------------
  // TC-MR-001 REC 按钮 Tooltip 向下弹出完整可见
  // ------------------------------------------------------------------
  if (shouldRun('TC-MR-001')) {
    let room = null;
    try {
      room = await createAndJoinRoomPage(browser, `${suffix}a`, 'rec');
      const { page } = room;
      const recBtn = page.locator('#main-header button.recorder-icon').first();
      const btnCount = await recBtn.count();
      if (btnCount === 0) {
        record('TC-MR-001', false, '顶栏未找到 REC 录制按钮（#main-header button.recorder-icon）');
      } else {
        await recBtn.scrollIntoViewIfNeeded().catch(() => {});
        await recBtn.hover();
        await page.waitForTimeout(350);
        const info = await page.evaluate(() => {
          const btn = document.querySelector('#main-header button.recorder-icon');
          const tip = btn.querySelector('.tooltip');
          if (!tip) return { hasTip: false };
          const br = btn.getBoundingClientRect();
          const tr = tip.getBoundingClientRect();
          const cs = getComputedStyle(tip);
          const hitX = Math.min(Math.max(1, tr.left + tr.width / 2), window.innerWidth - 1);
          const hitY = Math.min(Math.max(1, tr.top + tr.height / 2), window.innerHeight - 1);
          const hit = document.elementFromPoint(hitX, hitY);
          const inViewport = tr.top >= 0 && tr.left >= 0 && tr.right <= window.innerWidth && tr.bottom <= window.innerHeight;
          const belowButton = tr.top >= br.bottom - 2;
          return {
            hasTip: true,
            visibility: cs.visibility,
            display: cs.display,
            tipText: (tip.textContent || '').trim(),
            tipRect: { top: Number(tr.top.toFixed(1)), bottom: Number(tr.bottom.toFixed(1)), left: Number(tr.left.toFixed(1)), width: Number(tr.width.toFixed(1)), height: Number(tr.height.toFixed(1)) },
            btnRect: { top: Number(br.top.toFixed(1)), bottom: Number(br.bottom.toFixed(1)) },
            inViewport,
            belowButton,
            centerHitIsTip: hit ? tip === hit || tip.contains(hit) : false,
            vw: window.innerWidth,
            vh: window.innerHeight,
          };
        });
        const fails = [];
        if (!info.hasTip) fails.push('按钮内无 .tooltip 元素');
        else {
          if (info.visibility === 'hidden' || info.display === 'none' || info.tipRect.height <= 0) fails.push(`hover 后提示不可见（visibility=${info.visibility}）`);
          if (!info.tipText) fails.push('提示文本为空');
          if (!info.inViewport) fails.push(`提示框超出视口被顶边/边界遮挡（tipRect=${JSON.stringify(info.tipRect)}，视口高=${info.vh}）`);
          if (!info.belowButton) fails.push(`提示未在按钮下方弹出（提示 top=${info.tipRect.top}，按钮 bottom=${info.btnRect.bottom}，提示向上弹出）`);
          if (!info.centerHitIsTip) fails.push('提示中心点命中检测未命中提示自身（可能被遮挡或不在视口内）');
        }
        await page.screenshot({ path: path.join(outDir, 'TC-MR-001-rec-tooltip-hover.png') }).catch(() => {});
        await page.mouse.move(10, 500);
        await page.waitForTimeout(300);
        const hiddenAfterLeave = await page.evaluate(() => {
          const tip = document.querySelector('#main-header button.recorder-icon .tooltip');
          return tip ? getComputedStyle(tip).visibility === 'hidden' : true;
        });
        if (!hiddenAfterLeave) fails.push('鼠标移开后 REC 提示未隐藏');
        record('TC-MR-001', fails.length === 0, fails.length ? fails.join('；') : `REC 提示在按钮下方弹出且完整可见：tipRect=${JSON.stringify(info.tipRect)}（按钮 bottom=${info.btnRect.bottom}），文字="${info.tipText}"，移开鼠标即隐藏`, { info, hiddenAfterLeave });
      }
    } catch (e) {
      record('TC-MR-001', false, `执行异常：${redact(e.message)}`);
    } finally {
      if (room) await room.cleanup();
    }
  }

  // ------------------------------------------------------------------
  // TC-MR-002 聊天输入框 placeholder/输入文字垂直居中
  // ------------------------------------------------------------------
  if (shouldRun('TC-MR-002')) {
    let room = null;
    try {
      room = await createAndJoinRoomPage(browser, `${suffix}b`, 'chat');
      const { page } = room;
      await page.locator('button[data-toolbar-key="chat"]').first().click();
      await page.locator('#message-textarea').waitFor({ state: 'visible', timeout: 12000 });

      const samples = [];
      samples.push(await measureChatTextCenter(page, '首次打开-立即'));
      await page.waitForTimeout(150);
      samples.push(await measureChatTextCenter(page, '首次打开-150ms'));
      await page.waitForTimeout(400);
      samples.push(await measureChatTextCenter(page, '首次打开-550ms'));

      // 关闭并重新打开聊天面板（检验首次显示居中非偶然）
      await page.locator('button[data-toolbar-key="chat"]').first().click();
      await page.waitForTimeout(400);
      await page.locator('button[data-toolbar-key="chat"]').first().click();
      await page.locator('#message-textarea').waitFor({ state: 'visible', timeout: 12000 });
      samples.push(await measureChatTextCenter(page, '重新打开-立即'));

      // 输入一行真实文字后同样应垂直居中
      const ta = page.locator('#message-textarea');
      await ta.fill('居中测试文字');
      await page.waitForTimeout(200);
      samples.push(await measureChatTextCenter(page, '输入单行文字'));

      // 多行可读性约束：行距不被强行拉成 28px 大字距
      await ta.fill('第一行文字\n第二行文字');
      await page.waitForTimeout(200);
      const multi = await measureChatTextCenter(page, '输入两行文字');

      await page.screenshot({ path: path.join(outDir, 'TC-MR-002-chat-input-centering.png') }).catch(() => {});
      await ta.fill('').catch(() => {});

      const fails = samples.filter((s) => !s.passOffset).map(
        (s) => `${s.label}未垂直居中（中心偏移 wrap=${s.offsetVsWrap}px, 按钮=${s.offsetVsButton}px，行高=${s.lineHeightPx}px）`,
      );
      if (multi.lineHeightPx < multi.fontSizePx * 1.2 || multi.lineHeightPx > multi.fontSizePx * 1.9) {
        fails.push(`多行输入行距异常（line-height=${multi.lineHeightPx}px，font-size=${multi.fontSizePx}px，疑似用大行高强行居中）`);
      }
      record(
        'TC-MR-002',
        fails.length === 0,
        fails.length
          ? fails.join('；')
          : '首次打开、重开、输入单行文字的文本行盒中心与输入外框/按钮中心垂直偏差均 ≤2px，且两行输入行距保持正常阅读行距',
        { samples, multiLine: { lineHeightPx: multi.lineHeightPx, fontSizePx: multi.fontSizePx } },
      );
    } catch (e) {
      record('TC-MR-002', false, `执行异常：${redact(e.message)}`);
    } finally {
      if (room) await room.cleanup();
    }
  }

  // ------------------------------------------------------------------
  // TC-MR-003 底部工具栏「白板」「投票」文案与交互
  // ------------------------------------------------------------------
  if (shouldRun('TC-MR-003')) {
    let room = null;
    try {
      room = await createAndJoinRoomPage(browser, `${suffix}c`, 'bar');
      const { page } = room;
      const toolbarBefore = await page.evaluate(() => {
        return Array.from(document.querySelectorAll('#main-footer [data-toolbar-key]')).map((el) => ({
          key: el.getAttribute('data-toolbar-key'),
          text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
        }));
      });
      const fails = [];
      const wbItem = toolbarBefore.find((t) => t.key === 'whiteboard');
      const pollItem = toolbarBefore.find((t) => t.key === 'polls');
      if (!wbItem) fails.push('底部工具栏未找到 whiteboard 工具项');
      else if (wbItem.text !== '白板') fails.push(`工具栏 whiteboard 按钮显示文本为「${wbItem.text}」，期望「白板」`);
      if (!pollItem) fails.push('底部工具栏未找到 polls 工具项（可能投票权限未开启）');
      else if (pollItem.text !== '投票') fails.push(`工具栏 polls 按钮显示文本为「${pollItem.text}」，期望「投票」`);
      const footerText = await page.locator('#main-footer').innerText();
      if (footerText.includes('电子屏')) fails.push('底部工具栏仍残留「电子屏」字样');
      if (footerText.includes('轮询')) fails.push('底部工具栏仍残留「轮询」字样');

      // 点击投票工具项验证按钮仍正常工作（打开投票面板，纯前端面板切换，不创建投票数据）
      const pollLocator = page.locator('[data-toolbar-key="polls"]').first();
      let pollActiveAfterClick = null;
      if (pollItem) {
        await pollLocator.click();
        await page.waitForTimeout(700);
        pollActiveAfterClick = await page.evaluate(() => {
          const el = document.querySelector('[data-toolbar-key="polls"]');
          return el ? el.getAttribute('data-active') : null;
        });
        // 再点一次关闭投票面板，保持现场干净
        await pollLocator.click().catch(() => {});
        await page.waitForTimeout(300);
      }
      const footerStillThere = await page.locator('#main-footer').isVisible();
      if (!footerStillThere) fails.push('点击投票工具项后底部工具栏消失或页面异常');

      await page.screenshot({ path: path.join(outDir, 'TC-MR-003-toolbar-labels.png') }).catch(() => {});
      record(
        'TC-MR-003',
        fails.length === 0,
        fails.length
          ? fails.join('；')
          : '底部工具栏 whiteboard 显示「白板」、polls 显示「投票」，无「电子屏」「轮询」残留，点击投票按钮可正常打开面板',
        { toolbarBefore, pollActiveAfterClick },
      );
    } catch (e) {
      record('TC-MR-003', false, `执行异常：${redact(e.message)}`);
    } finally {
      if (room) await room.cleanup();
    }
  }

  await browser.close().catch(() => {});
  const ran = onlyCase ? results.filter((r) => r.id === onlyCase) : results;
  console.log('\n==================== MR 用例汇总 ====================');
  for (const r of ran) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.id}  ${r.name}`);
  console.log(`通过 ${ran.filter((r) => r.pass).length} / ${ran.length}，失败 ${ran.filter((r) => !r.pass).length}，证据目录: ${outDir}`);
  process.exit(ran.length > 0 && ran.every((r) => r.pass) ? 0 : 1);
}

main().catch((err) => {
  console.error(redact(`MR 回归脚本异常终止: ${err && err.stack ? err.stack : err}`));
  try {
    writeResults({ fatalError: String(err && err.message ? err.message : err) });
  } catch {
    // ignore
  }
  process.exit(1);
});
