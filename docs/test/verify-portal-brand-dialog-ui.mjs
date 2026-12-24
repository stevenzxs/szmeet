#!/usr/bin/env node
/**
 * 门户品牌文案与退出对话框黑盒回归脚本（test-bot 用户明确反馈问题自动收录用例 TC-PB-001 ~ TC-PB-005）
 * 来源：用户测试反馈（对应 UI 设计台账 UI-20261224-04）。
 *
 * 用法（在仓库根目录执行）：
 *   node docs/test/verify-portal-brand-dialog-ui.mjs                     # 一次会话内跑全部 5 条用例
 *   node docs/test/verify-portal-brand-dialog-ui.mjs --case TC-PB-003    # 单独执行指定用例
 *   node docs/test/verify-portal-brand-dialog-ui.mjs --out-dir <证据目录> # 自定义截图与 JSON 输出目录（默认 docs/test/reports/pb-evidence）
 *
 * 边界与安全：
 *  - 只针对本地测试入口（默认 https://lan-meet.whclaw.top，可用 PNM_WEB_URL 覆盖为 localhost / 本地私网域名，拒绝生产域名）；
 *  - 原生 Chromium，不跳过 TLS 证书校验，不改 DNS/代理规则（电脑本机如未配置 hosts/代理绕过，先执行 npm run dev:hosts）；
 *  - 通过项目官方本地测试入口（scripts/smoke-portal.mjs 的 registerViaUi）注册临时本地账号进入 #/home，临时账号只在本地 dev DB 提升为 admin 以覆盖 #/manager；
 *  - 全程只访问门户页面，不创建会议室、不连接百炼 ASR、不修改产品配置数据（不点击 SMTP 保存）、不改产品源码；
 *  - 报告/日志/JSON 不输出密码、access_token、Cookie 或 Authorization 头。
 */
import { execFileSync } from 'node:child_process';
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

// 本地环境红线：拒绝生产域名或公网地址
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

const CASE_IDS = ['TC-PB-001', 'TC-PB-002', 'TC-PB-003', 'TC-PB-004', 'TC-PB-005'];
const argv = process.argv.slice(2);
const caseIdx = argv.indexOf('--case');
const onlyCase = caseIdx >= 0 ? argv[caseIdx + 1] : null;
if (onlyCase && !CASE_IDS.includes(onlyCase)) {
  console.error(`未知用例 ${onlyCase}（可选：${CASE_IDS.join(', ')}）`);
  process.exit(2);
}

const outIdx = argv.indexOf('--out-dir');
const outDir = path.resolve(repoRoot, outIdx >= 0 ? argv[outIdx + 1] : 'artifacts/test-reports/pb-latest');
fs.mkdirSync(outDir, { recursive: true });

function redact(s) {
  const pw = envFile.MARIADB_ROOT_PASSWORD || '';
  return String(s)
    .replace(/access_token=[^\s"'&)]+/g, 'access_token=<redacted>')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>')
    .replace(pw ? new RegExp(pw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g') : /$^/, '<redacted>');
}

const results = [];
function record(id, name, pass, detail, evidence = {}) {
  const r = { id, name, pass: Boolean(pass), detail: redact(detail), evidence: JSON.parse(redact(JSON.stringify(evidence))) };
  results.push(r);
  console.log(`[${r.pass ? 'PASS' : 'FAIL'}] ${r.id} ${r.name} — ${r.detail}`);
  return r;
}

const shouldRun = (id) => !onlyCase || onlyCase === id;
const allResultsJsonPath = path.join(outDir, 'pb-results.json');
function writeResults(extra = {}) {
  const list = onlyCase ? results.filter((r) => r.id === onlyCase) : results;
  fs.writeFileSync(
    allResultsJsonPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        webBaseUrl,
        total: list.length,
        passed: list.filter((r) => r.pass).length,
        failed: list.filter((r) => !r.pass).length,
        results: list,
        ...extra,
      },
      null,
      2,
    ),
  );
}

function promoteTempUserToAdmin(username) {
  try {
    execFileSync(
      'docker',
      [
        'compose', '-f', 'deploy/dev/compose.yaml', '--env-file', 'deploy/dev/.env', 'exec', '-T', 'db',
        'mariadb', '-uroot', `-p${envFile.MARIADB_ROOT_PASSWORD}`, 'plugnmeet', '-e',
        `UPDATE pnm_product_users SET role='admin' WHERE username='${username.replace(/[^a-z0-9_]/g, '')}'`,
      ],
      { cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (err) {
    throw new Error(`本地临时账号提权失败: ${redact(err.message).split('\n')[0]}`);
  }
}

async function installDialogSampler(page) {
  await page.evaluate(() => {
    window.__pbDialogSamplesPromise = new Promise((resolve) => {
      const samples = [];
      let firstTs = null;
      let doneFlag = false;
      let rafId = null;
      const take = (tag) => {
        for (const el of Array.from(document.querySelectorAll('[data-slot="dialog-content"]'))) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            const ts = performance.now();
            if (firstTs === null) firstTs = ts;
            samples.push({
              tag,
              offsetMs: Number((ts - firstTs).toFixed(2)),
              cx: r.left + r.width / 2,
              cy: r.top + r.height / 2,
              w: Math.round(r.width),
              h: Math.round(r.height),
            });
          }
        }
      };
      const finish = () => {
        if (doneFlag) return;
        doneFlag = true;
        clearTimeout(capTimer);
        obs.disconnect();
        if (rafId !== null) cancelAnimationFrame(rafId);
        resolve({ vw: window.innerWidth, vh: window.innerHeight, samples });
      };
      const loop = () => {
        if (doneFlag) return;
        take('raf');
        if (firstTs !== null && performance.now() - firstTs >= 850) finish();
        else rafId = requestAnimationFrame(loop);
      };
      const obs = new MutationObserver(() => {
        if (firstTs === null && document.querySelector('[data-slot="dialog-content"]')) {
          firstTs = performance.now();
          take('mutation-first');
          rafId = requestAnimationFrame(loop);
        }
      });
      obs.observe(document.body, { childList: true, subtree: true });
      const capTimer = setTimeout(() => { take('cap-timeout'); finish(); }, 3500);
    });
  });
}

async function measureDialogOffsets(page, screenshotName) {
  const data = await page.evaluate(() => window.__pbDialogSamplesPromise);
  let maxAxisOffset = 0;
  let maxDist = 0;
  for (const s of data.samples) {
    const ax = Math.abs(s.cx - data.vw / 2);
    const ay = Math.abs(s.cy - data.vh / 2);
    maxAxisOffset = Math.max(maxAxisOffset, ax, ay);
    maxDist = Math.max(maxDist, Math.hypot(ax, ay));
  }
  await page.screenshot({ path: path.join(outDir, screenshotName) }).catch(() => {});
  return { ...data, sampleCount: data.samples.length, maxAxisOffset, maxDist };
}

async function main() {
  const e2eRequire = createRequire(path.join(repoRoot, 'tools/e2e/package.json'));
  const { chromium } = e2eRequire('playwright');
  const { registerViaUi } = await import(pathToFileURL(path.join(repoRoot, 'scripts/smoke-portal.mjs')).href);

  const browser = await chromium.launch({
    headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });

  const certErrors = [];
  let sharedCtx = null;
  let sharedPage = null;
  let tempUsername = '';
  let firstPassword = '';

  try {
    // TC-PB-001 与登录页 title 需要真实未登录态页面，用独立无痕上下文
    if (shouldRun('TC-PB-001') || shouldRun('TC-PB-002')) {
      const anonCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
      const anonPage = await anonCtx.newPage();
      anonPage.on('requestfailed', (r) => {
        const e = r.failure()?.errorText || '';
        if (e.includes('ERR_CERT') || e.includes('ERR_SSL')) certErrors.push(e);
      });
      try {
        await anonPage.goto(`${webBaseUrl}/#/login`, { waitUntil: 'domcontentloaded' });
        await anonPage.locator('#login-username').waitFor({ state: 'visible', timeout: 20000 });
        const bodyText = await anonPage.locator('body').innerText();
        if (shouldRun('TC-PB-001')) {
          const pass =
            !bodyText.includes('会聚会议') &&
            bodyText.includes('云会议') &&
            bodyText.includes('登录云会议，开始或加入视频会议');
          await anonPage.screenshot({ path: path.join(outDir, 'TC-PB-001-login-brand.png') });
          record('TC-PB-001', '登录页品牌主标题与副标题显示「云会议」且无旧品牌残留', pass,
            `含「云会议」=${bodyText.includes('云会议')}，含「会聚会议」=${bodyText.includes('会聚会议')}，副标题正确=${bodyText.includes('登录云会议，开始或加入视频会议')}`);
        }
        if (shouldRun('TC-PB-002')) {
          globalThis.__pbLoginTitle = await anonPage.title();
          globalThis.__pbLoginTagTitle = await anonPage.locator('title').textContent();
        }
      } finally {
        await anonCtx.close();
      }
    }

    // 共享登录态上下文（通过官方本地 UI 注册临时账号）
    if (shouldRun('TC-PB-002') || shouldRun('TC-PB-003') || shouldRun('TC-PB-004') || shouldRun('TC-PB-005')) {
      sharedCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
      sharedPage = await sharedCtx.newPage();
      sharedPage.on('requestfailed', (r) => {
        const e = r.failure()?.errorText || '';
        if (e.includes('ERR_CERT') || e.includes('ERR_SSL')) certErrors.push(e);
      });
      const suffix = Date.now().toString(36);
      tempUsername = `pb_${suffix}`.slice(0, 24);
      firstPassword = `PbTest!${suffix}aA1`;
      await registerViaUi(sharedPage, tempUsername, `${tempUsername}@example.com`, firstPassword);
      promoteTempUserToAdmin(tempUsername);
    }

    if (shouldRun('TC-PB-002')) {
      await sharedPage.goto(`${webBaseUrl}/#/home`, { waitUntil: 'domcontentloaded' });
      await sharedPage.waitForTimeout(1500);
      const homeTitle = await sharedPage.title();
      await sharedPage.goto(`${webBaseUrl}/#/manager`, { waitUntil: 'domcontentloaded' });
      await sharedPage.waitForTimeout(2000);
      const managerUrl = sharedPage.url();
      const managerTitle = await sharedPage.title();
      const pass =
        globalThis.__pbLoginTitle === '云会议' &&
        (globalThis.__pbLoginTagTitle || '').trim() === '云会议' &&
        homeTitle === '云会议' &&
        managerTitle === '云会议' &&
        managerUrl.includes('#/manager');
      await sharedPage.screenshot({ path: path.join(outDir, 'TC-PB-002-browser-title.png') }).catch(() => {});
      record('TC-PB-002', '门户各路由（#/login、#/home、#/manager）浏览器标签标题均为「云会议」', pass,
        `#/login title="${globalThis.__pbLoginTitle}"（<title>标签="${(globalThis.__pbLoginTagTitle || '').trim()}"），#/home title="${homeTitle}"，#/manager title="${managerTitle}"（url=${managerUrl}）`);
    }

    if (shouldRun('TC-PB-003')) {
      await sharedPage.goto(`${webBaseUrl}/#/home`, { waitUntil: 'domcontentloaded' });
      await sharedPage.locator('nav button[aria-label="退出登录"]:visible').first().waitFor({ state: 'visible', timeout: 20000 });
      await sharedPage.waitForTimeout(800);

      // 与当前 aria-label 解耦定位 Logo 链接，保证旧版本/回归时也会真实触发 hover
      const logoLink = sharedPage.locator('nav a[href="#/home"]:visible').first();
      const effectiveLogo = (await logoLink.count()) > 0 ? logoLink : sharedPage.locator('nav a:visible').first();
      const readOpenTips = () => sharedPage.evaluate(() =>
        Array.from(document.querySelectorAll('[role="tooltip"]'))
          .filter((el) => {
            const cs = getComputedStyle(el);
            const st = el.getAttribute('data-state');
            return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0' && st !== 'closed' && el.getClientRects().length > 0;
          })
          .map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim()),
      );
      const bodyTextExTips = () => sharedPage.evaluate(() => {
        const clone = document.body.cloneNode(true);
        clone.querySelectorAll('[role="tooltip"]').forEach((n) => n.remove());
        return clone.innerText || '';
      });

      await sharedPage.mouse.move(700, 300);
      await sharedPage.waitForTimeout(500);
      const defaultOpenTips = await readOpenTips(); // 默认未悬停不应有常驻 Tooltip
      const newAriaCount = await sharedPage.locator('nav a[aria-label="云会议首页"]:visible').count();
      const oldAriaCount = await sharedPage.locator('[aria-label="会聚会议首页"]').count();

      await effectiveLogo.hover();
      await sharedPage.waitForFunction(() =>
        Array.from(document.querySelectorAll('[role="tooltip"]')).some((el) => {
          const cs = getComputedStyle(el);
          return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0' && el.getAttribute('data-state') !== 'closed' && el.getClientRects().length > 0;
        }),
      null, { timeout: 4000 }).catch(() => {});
      const visibleTipTexts = await readOpenTips();
      const tipText = visibleTipTexts[0] || '';
      await sharedPage.screenshot({ path: path.join(outDir, 'TC-PB-003-logo-tooltip.png') });

      // 按 Esc（无障碍键盘关闭）或点击外部空白处后 Tooltip 应关闭
      await sharedPage.keyboard.press('Escape');
      await sharedPage.mouse.click(700, 300);
      await sharedPage.waitForTimeout(600);
      const afterLeaveTips = await readOpenTips();
      const bodyText = await bodyTextExTips();
      const defaultNotPersistent = defaultOpenTips.length === 0;
      const stillVisibleTips = afterLeaveTips;
      const pass = newAriaCount > 0 && oldAriaCount === 0 && tipText === '云会议' && defaultNotPersistent && stillVisibleTips.length === 0 && !bodyText.includes('会聚会议');
      record('TC-PB-003', '首页左侧 Logo 悬浮 Tooltip 显示「云会议」，aria-label 为「云会议首页」且默认不常驻', pass,
        `新 aria-label 数=${newAriaCount}, 旧 aria-label 数=${oldAriaCount}, 默认常驻Tooltip=${JSON.stringify(defaultOpenTips)}, 悬浮可见 Tooltip=${JSON.stringify(visibleTipTexts)}, Esc/点击后打开状态Tooltip=${JSON.stringify(stillVisibleTips)}, 静态页面含旧文案=${bodyText.includes('会聚会议')}`);
    }

    if (shouldRun('TC-PB-004')) {
      await sharedPage.goto(`${webBaseUrl}/#/manager`, { waitUntil: 'domcontentloaded' });
      await sharedPage.waitForTimeout(2500);
      if (!sharedPage.url().includes('#/manager')) {
        await sharedPage.reload({ waitUntil: 'domcontentloaded' });
        await sharedPage.waitForTimeout(2000);
      }
      const finalUrl = sharedPage.url();
      const bodyText = await sharedPage.locator('body').innerText();
      const fieldIssues = await sharedPage.locator('input:visible, textarea:visible').evaluateAll((els) =>
        els
          .map((e) => ({ v: e.value || '', p: e.getAttribute('placeholder') || '' }))
          .filter((x) => x.v.includes('会聚会议') || x.p.includes('会聚会议')),
      );
      const titleOk = (await sharedPage.title()) === '云会议';
      const pass = finalUrl.includes('#/manager') && bodyText.includes('云会议') && !bodyText.includes('会聚会议') && fieldIssues.length === 0 && titleOk;
      await sharedPage.screenshot({ path: path.join(outDir, 'TC-PB-004-manager-brand.png') });
      record('TC-PB-004', '管理后台（#/manager）可见品牌文字与标题为「云会议」，无「会聚会议」残留', pass,
        `URL=${finalUrl}, title="${await sharedPage.title()}", 可见文本含云会议=${bodyText.includes('云会议')}, 可见文本含旧文案=${bodyText.includes('会聚会议')}, 含旧文案输入框=${fieldIssues.length}`);
    }

    if (shouldRun('TC-PB-005')) {
      await sharedPage.goto(`${webBaseUrl}/#/home`, { waitUntil: 'domcontentloaded' });
      const logoutBtn = sharedPage.locator('button[aria-label="退出登录"]:visible').first();
      await logoutBtn.waitFor({ state: 'visible', timeout: 20000 });

      // 第一次打开：测量 + 取消关闭
      await installDialogSampler(sharedPage);
      await logoutBtn.click();
      const homeM1 = await measureDialogOffsets(sharedPage, 'TC-PB-005-home-dialog-open.png');
      await sharedPage.getByRole('button', { name: '取消', exact: true }).last().click();
      await sharedPage.locator('[data-slot="dialog-content"]').first().waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
      await sharedPage.waitForTimeout(300);
      const cancelOk = sharedPage.url().includes('#/home') && (await sharedPage.locator('button[aria-label="退出登录"]:visible').count()) > 0;

      // 第二次打开：再次测量（验证可重复无跳变），然后点「确认退出」真实登出
      await installDialogSampler(sharedPage);
      await sharedPage.locator('button[aria-label="退出登录"]:visible').first().click();
      const homeM2 = await measureDialogOffsets(sharedPage, 'TC-PB-005-home-dialog-reopen.png');
      await sharedPage.getByRole('button', { name: '确认退出', exact: true }).last().click();
      await sharedPage.locator('#login-username').waitFor({ state: 'visible', timeout: 20000 });
      const logoutOk = true;
      const logoutTitle = await sharedPage.title();

      // 用刚注册的账号通过真实登录表单再登录一次，验证 #/manager 入口的退出弹窗也居中
      const reloginOk = await (async () => {
        await sharedPage.locator('#login-username').fill(tempUsername);
        await sharedPage.locator('#login-password').fill(firstPassword);
        await sharedPage.getByRole('button', { name: '登录', exact: true }).click();
        await sharedPage.waitForURL(/#\/home/, { timeout: 20000 });
        return true;
      })().catch(() => false);

      let managerMaxAxis = null;
      let managerMaxDist = null;
      if (reloginOk) {
        await sharedPage.goto(`${webBaseUrl}/#/manager`, { waitUntil: 'domcontentloaded' });
        await sharedPage.waitForTimeout(2000);
        const mLogout = sharedPage.locator('button[aria-label="退出登录"]:visible').first();
        if (await mLogout.isVisible().catch(() => false)) {
          await installDialogSampler(sharedPage);
          await mLogout.click();
          const mm = await measureDialogOffsets(sharedPage, 'TC-PB-005-manager-dialog-open.png');
          managerMaxAxis = mm.maxAxisOffset;
          managerMaxDist = mm.maxDist;
          await sharedPage.getByRole('button', { name: '取消', exact: true }).last().click().catch(() => {});
        }
      }

      const pass =
        homeM1.sampleCount >= 8 &&
        homeM1.maxAxisOffset <= 2 &&
        homeM1.maxDist <= 2 &&
        homeM2.maxAxisOffset <= 2 &&
        homeM2.maxDist <= 2 &&
        cancelOk &&
        logoutOk &&
        logoutTitle === '云会议' &&
        (managerMaxAxis === null || (managerMaxAxis <= 2 && managerMaxDist <= 2));

      record('TC-PB-005', '退出登录确认对话框首帧视口居中无跳变（≤2px）且取消/确认退出功能正常', pass,
        `#home首测 帧数=${homeM1.sampleCount} 最大轴向偏移=${homeM1.maxAxisOffset.toFixed(3)}px 最大中心偏移=${homeM1.maxDist.toFixed(3)}px；重开最大中心偏移=${homeM2.maxDist.toFixed(3)}px；#/manager弹窗最大中心偏移=${managerMaxDist === null ? 'n/a' : managerMaxDist.toFixed(3)}px；取消关闭=${cancelOk}，确认退出回登录页=${logoutOk}(title="${logoutTitle}")`,
        { homeM1: { sampleCount: homeM1.sampleCount, maxAxisOffset: homeM1.maxAxisOffset, maxDist: homeM1.maxDist, first: homeM1.samples[0], last: homeM1.samples.at(-1) }, homeM2: { sampleCount: homeM2.sampleCount, maxDist: homeM2.maxDist }, managerMaxAxis, managerMaxDist });
    }
  } catch (err) {
    record('TC-PB-FATAL', '验收脚本执行异常', false, String(err.message || err).split('\n')[0]);
  } finally {
    if (sharedCtx) await sharedCtx.close().catch(() => {});
    await browser.close();
  }

  writeResults({ testAccount: tempUsername ? `${tempUsername}（本地临时 admin 测试账号，不含密码）` : '(未注册)', certErrors });
  const evaluated = onlyCase ? results.filter((r) => r.id === onlyCase) : results.filter((r) => r.id !== 'TC-PB-FATAL');
  const fatal = results.some((r) => r.id === 'TC-PB-FATAL') || evaluated.length === 0;
  console.log('\n==================== PB 用例汇总 ====================');
  for (const r of evaluated) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.id}  ${r.name}`);
  console.log(`证据目录: ${outDir}`);
  process.exit(fatal || evaluated.some((r) => !r.pass) ? 1 : 0);
}

main().catch((err) => {
  console.error(redact(err.stack || err.message));
  process.exit(2);
});
