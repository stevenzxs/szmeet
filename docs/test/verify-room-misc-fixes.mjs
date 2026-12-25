#!/usr/bin/env node
/**
 * 会议室杂项交互与导出中文化黑盒回归（test-bot 用户明确反馈问题自动收录用例 TC-MU-001 ~ TC-MU-004）
 *
 * 来源：2026-12-25 用户测试反馈 4 项问题：
 *  1) 顶栏 REC 按钮 tooltip（开始录制）多余（期望不显示文字提示气泡）；
 *  2) 投票右侧投票框「创建新投票」按钮底部被遮住；
 *  3) 底部工具栏「更多选择」上方的三个点省略号图标右对齐变更为居中；
 *  4) Export Session Data 翻译中文，且 Export Live Session Data 对话框内容翻译成中文。
 *
 * 用法（在仓库根目录执行）：
 *   node docs/test/verify-room-misc-fixes.mjs                        # 跑全部 4 条用例
 *   node docs/test/verify-room-misc-fixes.mjs --case TC-MU-004       # 单跑指定用例
 *   node docs/test/verify-room-misc-fixes.mjs --out-dir <目录>       # 自定义证据目录（默认 gitignored artifacts/test-reports/mu-latest）
 *
 * 边界与安全：
 *  - 只针对本地测试入口（默认 https://lan-meet.whclaw.top，PNM_WEB_URL 可覆盖本地域名/localhost/私网地址，拒绝公网/生产）；
 *  - 原生 Chromium 不跳过 TLS 证书校验；自建 mu- 测试房在每条用例 finally 通过签名接口结束清理；
 *  - 不点录制、不发送消息、不实际提交创建投票（只验证创建弹窗可打开并取消关闭）、不点击导出下载文件（只打开对话框核对中文文案后取消关闭）；
 *  - 不使用外部提供的 token；日志/JSON 不含 token/密钥。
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

const CASE_IDS = ['TC-MU-001', 'TC-MU-002', 'TC-MU-003', 'TC-MU-004'];
const CASE_NAMES = {
  'TC-MU-001': '顶栏 REC 录制按钮不显示多余文字 Tooltip（hover 无气泡弹出）',
  'TC-MU-002': '右侧投票面板「创建新投票」按钮完整可见不被底部遮住且可点击打开创建弹窗',
  'TC-MU-003': '底部工具栏「更多选择」上方三点省略号图标水平居中（不右偏）',
  'TC-MU-004': '头部菜单「Export Session Data」与「Export Live Session Data」对话框内容完整中文化',
};
const argv = process.argv.slice(2);
const caseIdx = argv.indexOf('--case');
const onlyCase = caseIdx >= 0 ? argv[caseIdx + 1] : null;
if (onlyCase && !CASE_IDS.includes(onlyCase)) {
  console.error(`未知用例 ${onlyCase}（可选：${CASE_IDS.join(', ')}）`);
  process.exit(2);
}

const outIdx = argv.indexOf('--out-dir');
const outDir = path.resolve(repoRoot, outIdx >= 0 ? argv[outIdx + 1] : 'artifacts/test-reports/mu-latest');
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
    path.join(outDir, 'mu-results.json'),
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
  try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 80) }; }
  return { status: res.status, data };
}

async function createAndJoinRoomPage(browser, suffix, label) {
  const roomId = `mu-${randomUUID().slice(0, 8)}`;
  const createR = await postSigned('/auth/room/create', {
    room_id: roomId,
    metadata: {
      room_title: `MU测试_${label}_${suffix}`,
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
    user_info: { name: `MUHost_${suffix}`, user_id: `mu-host-${suffix}`, is_admin: true },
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
  const audioOnlyBtn = page.getByRole('button', { name: /仅收听|audio.?only/i }).first();
  if (await audioOnlyBtn.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)) {
    await audioOnlyBtn.click();
  }
  await page.locator('#main-footer').waitFor({ state: 'visible', timeout: 30000 });
  await page.waitForTimeout(1500);
  return { page, ctx, roomId, cleanup, certErrors };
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
  // TC-MU-001 顶栏 REC 按钮不显示多余 Tooltip
  // ------------------------------------------------------------------
  if (shouldRun('TC-MU-001')) {
    let room = null;
    try {
      room = await createAndJoinRoomPage(browser, `${suffix}a`, 'rec');
      const { page } = room;
      const recBtn = page.locator('#main-header button.recorder-icon').first();
      if ((await recBtn.count()) === 0) {
        record('TC-MU-001', false, '顶栏未找到 REC 录制按钮');
      } else {
        const btnStillWorks = await recBtn.isEnabled();
        await recBtn.hover();
        await page.waitForTimeout(450);
        const hoverInfo = await page.evaluate(() => {
          const btn = document.querySelector('#main-header button.recorder-icon');
          const tip = btn ? btn.querySelector('.tooltip') : null;
          const tipVisible = tip ? (() => {
            const cs = getComputedStyle(tip);
            const r = tip.getBoundingClientRect();
            return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0 && r.width > 0 && r.height > 0;
          })() : false;
          const visibleTooltips = Array.from(document.querySelectorAll('.tooltip, [role="tooltip"]'))
            .filter((el) => {
              const cs = getComputedStyle(el);
              return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0 && el.getClientRects().length > 0;
            })
            .map((el) => (el.textContent || '').trim())
            .filter(Boolean);
          return { btnTipExists: Boolean(tip), btnTipVisible: tipVisible, visibleTooltips };
        });
        await page.screenshot({ path: path.join(outDir, 'TC-MU-001-rec-hover.png') }).catch(() => {});
        await page.mouse.move(10, 450);
        await page.waitForTimeout(200);

        const fails = [];
        if (!btnStillWorks) fails.push('REC 按钮不可用（不应因去 tooltip 而禁用功能按钮）');
        if (hoverInfo.btnTipVisible) fails.push('hover 后 REC 按钮内 .tooltip 仍然可见（应移除多余文字提示）');
        const recTips = hoverInfo.visibleTooltips.filter((t) => t.includes('开始录制') || t.includes('停止录制') || t.includes('录制'));
        if (recTips.length) fails.push(`hover 后页面仍出现录制文字 tooltip 气泡：${JSON.stringify(recTips)}`);

        record(
          'TC-MU-001',
          fails.length === 0,
          fails.length ? fails.join('；') : 'hover 顶栏 REC 按钮不再弹出任何「开始录制/停止录制」文字 Tooltip 气泡，按钮本身保持可用',
          { hoverInfo, btnStillWorks },
        );
      }
    } catch (e) {
      record('TC-MU-001', false, `执行异常：${redact(e.message)}`);
    } finally {
      if (room) await room.cleanup();
    }
  }

  // ------------------------------------------------------------------
  // TC-MU-002 投票面板「创建新投票」按钮不被底部遮住且可点击
  // ------------------------------------------------------------------
  if (shouldRun('TC-MU-002')) {
    let room = null;
    try {
      room = await createAndJoinRoomPage(browser, `${suffix}b`, 'poll');
      const { page } = room;
      await page.locator('button[data-toolbar-key="polls"]').first().click();
      await page.waitForTimeout(1000);

      const createBtn = page.locator('button').filter({ hasText: /^创建新投票$/ }).first();
      const btnCount = await createBtn.count();
      const geom = await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('button')).find(
          (b) => (b.innerText || '').trim() === '创建新投票' && b.getClientRects().length > 0,
        );
        if (!btn) return { found: false };
        const br = btn.getBoundingClientRect();
        const footer = document.querySelector('#main-footer')?.getBoundingClientRect();
        const mainArea = document.querySelector('.plugNmeet-app-main-area')?.getBoundingClientRect();
        const wrap = btn.parentElement.getBoundingClientRect();
        const cx = br.left + br.width / 2;
        const cy = br.top + br.height / 2;
        const inViewportCenterY = Math.max(0, Math.min(window.innerHeight - 1, cy));
        const hit = document.elementFromPoint(cx, inViewportCenterY);
        return {
          found: true,
          btnRect: { top: Number(br.top.toFixed(1)), bottom: Number(br.bottom.toFixed(1)), height: Number(br.height.toFixed(1)) },
          wrapRect: { top: Number(wrap.top.toFixed(1)), bottom: Number(wrap.bottom.toFixed(1)) },
          mainAreaBottom: mainArea ? Number(mainArea.bottom.toFixed(1)) : null,
          footerTop: footer ? Number(footer.top.toFixed(1)) : null,
          innerHeight: window.innerHeight,
          hitIsButton: hit ? btn === hit || btn.contains(hit) : false,
          hitInfo: hit ? `${hit.tagName}.${String(hit.className).slice(0, 50)}` : null,
        };
      });

      await page.screenshot({ path: path.join(outDir, 'TC-MU-002-polls-panel-before-click.png') }).catch(() => {});
      const fails = [];
      if (btnCount === 0 || !geom.found) {
        fails.push('投票面板中未找到「创建新投票」按钮');
      } else {
        if (geom.btnRect.height <= 0) fails.push('按钮高度为 0');
        if (geom.btnRect.bottom > geom.innerHeight || geom.btnRect.top < 0) {
          fails.push(`按钮超出视口纵向范围（按钮=${geom.btnRect.top}~${geom.btnRect.bottom}，视口高=${geom.innerHeight}）`);
        }
        if (geom.mainAreaBottom !== null && geom.btnRect.bottom > geom.mainAreaBottom + 1) {
          fails.push(`按钮底部超出主内容可视区域被裁切（按钮 bottom=${geom.btnRect.bottom} > 主内容区 bottom=${geom.mainAreaBottom}）`);
        }
        if (geom.footerTop !== null && geom.btnRect.bottom > geom.footerTop + 1) {
          fails.push(`按钮底部被底部工具栏覆盖（按钮 bottom=${geom.btnRect.bottom} > 工具栏 top=${geom.footerTop}）`);
        }
        if (!geom.hitIsButton) {
          fails.push(`按钮中心点未命中按钮自身（被 "${geom.hitInfo}" 遮挡）`);
        }

        // 仅当几何未被遮时真实点击验证可打开创建弹窗，再取消关闭（不提交任何投票数据）
        if (geom.hitIsButton) {
          try {
            await createBtn.click({ timeout: 5000 });
            await page.waitForTimeout(600);
            const dialogOpened = await page.evaluate(() => {
              const radios = Array.from(document.querySelectorAll('input')).filter((i) => i.getClientRects().length > 0 && (i.type === 'text' || i.type === 'radio'));
              const bodyTxt = document.body.innerText || '';
              return bodyTxt.includes('创建投票') && radios.length > 0;
            });
            await page.screenshot({ path: path.join(outDir, 'TC-MU-002-create-poll-dialog.png') }).catch(() => {});
            if (!dialogOpened) fails.push('点击「创建新投票」后未弹出创建投票表单对话框（说明按钮不可正常点击）');
            // 取消/关闭弹窗，不提交创建
            const cancelInDlg = page.locator('[role="dialog"] button, .modal button').filter({ hasText: /^(取消|关闭)$/ }).first();
            if (await cancelInDlg.count()) await cancelInDlg.click().catch(() => {});
            else await page.keyboard.press('Escape').catch(() => {});
            await page.waitForTimeout(400);
          } catch (clickErr) {
            fails.push(`点击「创建新投票」失败（被遮挡/不可点击）：${String(clickErr.message).split('\n')[0]}`);
          }
        }
      }
      record(
        'TC-MU-002',
        fails.length === 0,
        fails.length
          ? fails.join('；')
          : `「创建新投票」按钮完整落在主内容可视区与工具栏上方（btnBottom=${geom.btnRect.bottom} ≤ footerTop=${geom.footerTop}），中心命中按钮自身且点击可正常弹出创建表单`,
        { geom },
      );
    } catch (e) {
      record('TC-MU-002', false, `执行异常：${redact(e.message)}`);
    } finally {
      if (room) await room.cleanup();
    }
  }

  // ------------------------------------------------------------------
  // TC-MU-003 「更多选择」三点图标水平居中
  // ------------------------------------------------------------------
  if (shouldRun('TC-MU-003')) {
    let room = null;
    try {
      room = await createAndJoinRoomPage(browser, `${suffix}c`, 'more');
      const { page } = room;
      const align = await page.evaluate(() => {
        const item = document.querySelector('[data-toolbar-key="more"]');
        if (!item) return { found: false };
        const labelSpan = Array.from(item.querySelectorAll('span')).find((s) => (s.innerText || '').trim() === '更多选择');
        const menuRoot = item.querySelector('.footer-main-menu') || item.querySelector('.menu');
        const svg = item.querySelector('svg');
        const targetIcon = svg || menuRoot;
        if (!targetIcon || !labelSpan) return { found: false };
        const ir = targetIcon.getBoundingClientRect();
        const lr = labelSpan.getBoundingClientRect();
        // 三点省略号图标内容本身的几何中心（若 svg 内含居中图形，svg rect 中心即图标中心）
        const iconCenterX = ir.left + ir.width / 2;
        const labelCenterX = lr.left + lr.width / 2;
        return {
          found: true,
          iconCenterX: Number(iconCenterX.toFixed(2)),
          labelCenterX: Number(labelCenterX.toFixed(2)),
          deltaX: Number((iconCenterX - labelCenterX).toFixed(2)),
          iconRect: { left: Number(ir.left.toFixed(1)), width: Number(ir.width.toFixed(1)) },
          labelRect: { left: Number(lr.left.toFixed(1)), width: Number(lr.width.toFixed(1)) },
          menuRootLeft: menuRoot ? Number(menuRoot.getBoundingClientRect().left.toFixed(1)) : null,
        };
      });
      await page.screenshot({ path: path.join(outDir, 'TC-MU-003-more-icon-centering.png') }).catch(() => {});
      const fails = [];
      if (!align.found) fails.push('未找到底部「更多选择」工具项或其图标/文字标签');
      else if (Math.abs(align.deltaX) > 2) {
        fails.push(`三点图标相对「更多选择」文字水平未居中（图标中心 X=${align.iconCenterX}，文字中心 X=${align.labelCenterX}，偏差=${align.deltaX}px，要求 |偏差| ≤ 2px）`);
      }
      record(
        'TC-MU-003',
        fails.length === 0,
        fails.length ? fails.join('；') : `三点省略号图标与「更多选择」文字水平居中对齐（图标中心 X=${align.iconCenterX}，文字中心 X=${align.labelCenterX}，偏差=${align.deltaX}px ≤ 2px）`,
        { align },
      );
    } catch (e) {
      record('TC-MU-003', false, `执行异常：${redact(e.message)}`);
    } finally {
      if (room) await room.cleanup();
    }
  }

  // ------------------------------------------------------------------
  // TC-MU-004 Export 菜单与对话框完整中文化
  // ------------------------------------------------------------------
  if (shouldRun('TC-MU-004')) {
    let room = null;
    try {
      room = await createAndJoinRoomPage(browser, `${suffix}d`, 'exp');
      const { page } = room;
      await page.locator('#main-header button[aria-label="菜单"]').first().click();
      await page.waitForTimeout(600);

      const menuInfo = await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll('[role="menuitem"]'))
          .filter((el) => el.getClientRects().length > 0)
          .map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        return { items };
      });
      const exportItemText = menuInfo.items.find((t) => t.includes('Export Session Data') || t.startsWith('导出')) || '';
      const fails = [];
      if (!exportItemText) fails.push(`头部菜单中未找到 Export Session Data / 导出 菜单项（实测菜单项=${JSON.stringify(menuInfo.items)}）`);
      else if (exportItemText.includes('Export') || !exportItemText.includes('导出')) {
        fails.push(`头部菜单该项未中文化（实测文本="${exportItemText}"，期望含「导出」的中文文案如「导出会议数据」）`);
      }

      let dlgInfo = null;
      let clickErrMsg = '';
      try {
        // 始终点击当前菜单中可见的原生 button（避免隐藏菜单项、wrapper role 或精确 accessible name 差异）
        const clickText = exportItemText || 'Export Session Data';
        const candidates = page.locator('button:visible').filter({ hasText: clickText.includes('导出') ? '导出' : 'Export Session Data' });
        let clicked = false;
        const nCand = await candidates.count();
        for (let i = 0; i < nCand; i++) {
          const t = (await candidates.nth(i).innerText()).trim();
          if (t === clickText || (t.includes('导出') && clickText.includes('导出')) || t === 'Export Session Data') {
            await candidates.nth(i).click({ timeout: 6000 });
            clicked = true;
            break;
          }
        }
        if (!clicked && nCand > 0) {
          await candidates.first().click({ timeout: 6000 });
        }
        await page.waitForTimeout(900);
      } catch (e) {
        clickErrMsg = String(e.message || e).split('\n')[0];
      }

      dlgInfo = await page.evaluate(() => {
        const radios = Array.from(document.querySelectorAll('input[type="radio"]')).filter((r) => r.getClientRects().length > 0);
        if (!radios.length) return { found: false };
        let box = radios[0].closest('[role="dialog"]') || radios[0].parentElement;
        while (box.parentElement && Array.from(box.querySelectorAll('button')).filter((b) => b.getClientRects().length > 0).length < 2) {
          box = box.parentElement;
        }
        const visibleText = (box.innerText || '').replace(/\s+/g, ' ').trim();
        const buttons = Array.from(box.querySelectorAll('button')).filter((b) => b.getClientRects().length > 0).map((b) => (b.innerText || '').trim()).filter(Boolean);
        // 连续 ≥4 个英文字母视为英文单词（排除 TXT/CSV 三个字母的文件格式缩写）
        const englishWords = visibleText.match(/[A-Za-z]{4,}/g) || [];
        return {
          found: true,
          visibleText,
          buttons,
          englishWordCount: englishWords.length,
          englishSample: englishWords.slice(0, 12),
        };
      });
      await page.screenshot({ path: path.join(outDir, 'TC-MU-004-export-dialog.png') }).catch(() => {});

      if (!dlgInfo || !dlgInfo.found) {
        fails.push('点击菜单后未打开导出对话框' + (clickErrMsg ? `（点击异常：${clickErrMsg}）` : ''));
      } else {
        if (!dlgInfo.visibleText.includes('导出')) fails.push('对话框内容未体现中文「导出」标题/含义');
        if (dlgInfo.englishWordCount > 0) {
          fails.push(`对话框内仍有 ${dlgInfo.englishWordCount} 处英文单词残留（示例：${dlgInfo.englishSample.join(', ')}）`);
        }
        // 按钮文案应为中文（不允许 Export/OK 等英文按钮）
        const enButtons = dlgInfo.buttons.filter((b) => /[A-Za-z]{3,}/.test(b));
        if (enButtons.length) fails.push(`对话框按钮仍含英文：${JSON.stringify(enButtons)}`);
      }

      // 点击「取消」或中文关闭按钮关闭对话框（绝不点击导出下载文件）
      if (dlgInfo && dlgInfo.found) {
        const closeBtn = page.locator('button').filter({ hasText: /^取消$/ }).last();
        if (await closeBtn.count() && await closeBtn.isVisible().catch(() => false)) {
          await closeBtn.click().catch(() => {});
          await page.waitForTimeout(400);
        }
      }
      record(
        'TC-MU-004',
        fails.length === 0,
        fails.length
          ? fails.join('；')
          : `菜单项显示「${exportItemText}」，导出对话框完整中文化（标题含「导出」，0 个英文单词残留，按钮=${JSON.stringify(dlgInfo.buttons)}）`,
        { menuInfo, exportItemText, dlgInfo },
      );
    } catch (e) {
      record('TC-MU-004', false, `执行异常：${redact(e.message)}`);
    } finally {
      if (room) await room.cleanup();
    }
  }

  await browser.close().catch(() => {});
  const ran = onlyCase ? results.filter((r) => r.id === onlyCase) : results;
  console.log('\n==================== MU 用例汇总 ====================');
  for (const r of ran) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.id}  ${r.name}`);
  console.log(`通过 ${ran.filter((r) => r.pass).length} / ${ran.length}，失败 ${ran.filter((r) => !r.pass).length}，证据目录: ${outDir}`);
  process.exit(ran.length > 0 && ran.every((r) => r.pass) ? 0 : 1);
}

main().catch((err) => {
  console.error(redact(`MU 回归脚本异常终止: ${err && err.stack ? err.stack : err}`));
  try {
    writeResults({ fatalError: String(err && err.message ? err.message : err) });
  } catch {
    // ignore
  }
  process.exit(1);
});
