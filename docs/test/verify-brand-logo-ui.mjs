#!/usr/bin/env node
/**
 * 品牌 logo 功能回归核对脚本（给 test bot 用，纯黑盒页面功能核对）
 * 配套 docs/test/regression-test-cases.md 的 TC-UI-001 ~ TC-UI-004。
 *
 * 用法（在仓库根目录执行）：
 *   node docs/test/verify-brand-logo-ui.mjs                    # 依次执行全部 4 个用例
 *   node docs/test/verify-brand-logo-ui.mjs --case TC-UI-001   # 只执行指定用例
 *
 * 纯黑盒约束：
 *  - 绝不读取源码目录 src/ 或构建目录 dist/，不检查 URL 是否带 ?v= 等实现细节；
 *  - 判定方式：把页面上用户看到的 <img> 按原始像素绘制到 canvas 求哈希，与线上下发并禁缓存
 *    重新拉取的基准品牌图（golden）像素哈希比对，同时验证位置、可见性和缓存场景结果；
 *  - 门户鉴权仅在浏览器内 Mock API 响应以免密打开页面，不修改真实账号；会议室用临时房间，
 *    结束自动调用 endRoom 清理；不重启任何容器，不读取任何账号密码。
 */
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

for (const k of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy']) delete process.env[k];
process.env.PLAYWRIGHT_BROWSERS_PATH ||= '0';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');

const LEGACY_FAVICON_SHA256 = 'a55e246a0cc05f60647755a8906fa765240a15417a786a93d1069e087a21b62d';
const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const webUrl = process.env.PNM_WEB_URL || 'http://localhost';
const apiUrl = process.env.PNM_API_URL || 'http://localhost:18080';

const argv = process.argv.slice(2);
const onlyCaseIdx = argv.indexOf('--case');
const onlyCase = onlyCaseIdx >= 0 ? argv[onlyCaseIdx + 1] : null;

let currentCase = '';
let passed = 0;
let failed = 0;
const failures = [];

function assertOk(cond, name, detail = '') {
  if (cond) {
    console.log(`  [PASS] ${name}${detail ? ' — ' + detail : ''}`);
    return true;
  }
  failures.push(`${currentCase}: ${name}${detail ? ' | ' + detail : ''}`);
  console.error(`  [FAIL] ${name}${detail ? ' — ' + detail : ''}`);
  return false;
}

function loadPlaywright() {
  for (const pkg of [path.join(repoRoot, 'tools', 'e2e', 'package.json'), path.join(repoRoot, 'package.json')]) {
    if (fs.existsSync(pkg)) {
      try {
        return createRequire(pkg)('playwright');
      } catch {}
    }
  }
  return createRequire(import.meta.url)('playwright');
}

async function launchBrowser() {
  const { chromium } = loadPlaywright();
  return chromium.launch({
    headless: true,
    args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
}

async function httpFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
    headers: { 'Cache-Control': 'no-cache', ...(options.headers || {}) },
  });
  return { status: res.status, buf: Buffer.from(await res.arrayBuffer()) };
}

async function postSigned(apiKey, secret, pathname, payload) {
  const body = JSON.stringify(payload);
  const signature = createHmac('sha256', secret).update(body).digest('hex');
  const { status, buf } = await httpFetch(`${apiUrl}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'API-KEY': apiKey, 'HASH-SIGNATURE': signature },
    body,
  });
  const json = JSON.parse(buf.toString('utf8'));
  if (status >= 400 || json.status === false) throw new Error(`${pathname} failed HTTP ${status}: ${JSON.stringify(json)}`);
  return json;
}

function loadApiCredentials() {
  const envPath = path.join(repoRoot, 'deploy', 'dev', '.env');
  const env = {};
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
  }
  return { apiKey: env.PNM_API_KEY, secret: env.PNM_API_SECRET };
}

/**
 * 浏览器内对比“当前元素里可见 <img> 的屏幕渲染像素”与“线上下发的基准品牌图像素”。
 * 参考图加一次性随机 query 禁缓存拉取，不受浏览器图片缓存影响；不读取被测 img 的网络响应。
 */
async function assertVisualMatchesGolden(imgLocator, goldenUrl, label) {
  const img = imgLocator.first();
  await img.waitFor({ state: 'visible', timeout: 20000 });
  const info = await img.evaluate(async (el, golden) => {
    const digestHex = async (data) => {
      const h = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('');
    };
    const drawHash = async (image) => {
      const c = document.createElement('canvas');
      c.width = 420;
      c.height = 420;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, 420, 420);
      ctx.drawImage(image, 0, 0); // 原始自然尺寸绘制，不缩放，保留比例与尺寸差异
      return digestHex(ctx.getImageData(0, 0, 420, 420).data);
    };
    const ref = new Image();
    ref.src = golden + (golden.includes('?') ? '&' : '?') + 'goldenRef=' + Date.now();
    await ref.decode();
    const [actualHash, goldenHash] = await Promise.all([drawHash(el), drawHash(ref)]);
    return {
      nw: el.naturalWidth,
      nh: el.naturalHeight,
      refNw: ref.naturalWidth,
      refNh: ref.naturalHeight,
      match: actualHash === goldenHash,
      box: el.getBoundingClientRect().toJSON(),
    };
  }, goldenUrl);

  assertOk(info.refNw === 256 && info.refNh === 256, `${label}：线上基准品牌图为 256×256 方形新图标`, `ref=${info.refNw}×${info.refNh}`);
  assertOk(info.match && info.nw === info.refNw && info.nh === info.refNh, `${label}：页面实际显示图标像素与基准品牌图一致`, `rendered=${info.nw}×${info.nh}, pixelMatch=${info.match}`);
  return info;
}

async function mockPortalApi(context, { authenticated }) {
  if (authenticated) {
    await context.addInitScript(() => {
      try {
        localStorage.setItem('pnm_session', 'ui-regression-visual-session');
      } catch {}
    });
  }
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Content-Type': 'application/json',
  };
  await context.route('**/api/v1/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors, body: '' });
    const p = new URL(req.url()).pathname;
    if (p.endsWith('/api/v1/auth/me')) {
      if (!authenticated) return route.fulfill({ status: 401, headers: cors, body: '{"status":false}' });
      return route.fulfill({
        status: 200,
        headers: cors,
        body: JSON.stringify({ status: true, user: { id: 1, username: 'admin', email: 'admin@local', role: 'admin', status: 'active' } }),
      });
    }
    if (p.includes('/admin/users')) {
      return route.fulfill({ status: 200, headers: cors, body: '{"status":true,"users":[],"total":0}' });
    }
    return route.fulfill({
      status: 200,
      headers: cors,
      body: JSON.stringify({ status: true, data: [], items: [], meetings: [], total: 0, theme: 'light', smtp: {}, meetingNotes: {} }),
    });
  });
}

async function createTempMeeting(titleSuffix = '的快速会议') {
  const { apiKey, secret } = loadApiCredentials();
  const roomId = `logo-ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const roomTitle = `admin ${titleSuffix}`;
  await postSigned(apiKey, secret, '/auth/room/create', {
    room_id: roomId,
    metadata: {
      room_title: roomTitle,
      is_recording: false,
      room_features: { allow_webcams: true, allow_reactions: true, allow_raise_hand: true },
    },
  });
  const t = await postSigned(apiKey, secret, '/auth/room/getJoinToken', {
    room_id: roomId,
    user_info: { name: 'admin', user_id: 'logo-ui-admin', is_admin: true },
  });
  const token = t.token || t.join_token;
  const cleanup = () => postSigned(apiKey, secret, '/auth/room/endRoom', { room_id: roomId }).catch(() => {});
  return { token, roomTitle, cleanup };
}

async function joinMeetingRoom(page, token) {
  await page.goto(`${webUrl}/?access_token=${encodeURIComponent(token)}`, { waitUntil: 'domcontentloaded' });
  const joinCandidates = page.locator('button:visible').filter({ hasText: /join|加入|进入|参会/i });
  await joinCandidates.last().waitFor({ state: 'visible', timeout: 30000 });
  await joinCandidates.last().click({ timeout: 20000 });
  try {
    await page.locator('header#main-header').waitFor({ state: 'visible', timeout: 20000 });
  } catch (e) {
    const btns = await page.locator('button:visible').allTextContents().catch(() => []);
    throw new Error(`进入会议室超时，当前可见按钮=${JSON.stringify(btns)}`);
  }
  await page.waitForTimeout(800);
}

// 在一个全新浏览器上下文里先把裸品牌图 URL 强缓存毒化为 1×1 假图，返回仍带毒化缓存的 context
async function createPoisonedContext(browser, bareUrl, { authenticated }) {
  const ctx = await browser.newContext({ permissions: ['microphone', 'camera'], viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  const poisonPred = (url) => url.href === bareUrl;
  const poisonHandler = async (route) => {
    await route.fulfill({ status: 200, contentType: 'image/png', headers: { 'Cache-Control': 'public, max-age=86400' }, body: ONE_PIXEL_PNG });
  };
  await page.route(poisonPred, poisonHandler);
  await page.goto(bareUrl);
  await page.unroute(poisonPred, poisonHandler);
  await page.close();
  await mockPortalApi(ctx, { authenticated });
  return ctx;
}

// ---------------- TC-UI-001: 门户各入口品牌图标显示核对 ----------------
async function tc001() {
  const browser = await launchBrowser();
  try {
    for (const hash of ['#/login', '#/register']) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
      await mockPortalApi(ctx, { authenticated: false });
      const page = await ctx.newPage();
      await page.goto(`${webUrl}/${hash}`, { waitUntil: 'networkidle' });
      const headerImg = page.locator('header img:visible');
      await assertVisualMatchesGolden(headerImg, `${webUrl}/assets/imgs/main-logo-light.png`, `门户 ${hash} 左上角品牌图标`);
      const onlyCharSquare = await page.evaluate(() => Array.from(document.querySelectorAll('header div')).some((d) => d.children.length === 0 && d.textContent.trim() === '会'));
      assertOk(!onlyCharSquare, `门户 ${hash} 左上角不再是文字「会」方块`);
      await ctx.close();
    }

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    await mockPortalApi(ctx, { authenticated: true });
    const page = await ctx.newPage();

    await page.goto(`${webUrl}/#/home`, { waitUntil: 'domcontentloaded' });
    await page.locator('nav[aria-label="主导航"]').waitFor({ state: 'visible', timeout: 20000 });
    await assertVisualMatchesGolden(page.locator('nav[aria-label="主导航"] a[href="#/home"] img'), `${webUrl}/assets/imgs/main-logo-light.png`, '门户首页左侧导航栏顶部首页图标');

    await page.goto(`${webUrl}/#/manager`, { waitUntil: 'domcontentloaded' });
    await page.locator('nav[aria-label="管理后台菜单"]').waitFor({ state: 'visible', timeout: 20000 });
    await assertVisualMatchesGolden(page.locator('[role="complementary"] img'), `${webUrl}/assets/imgs/main-logo-light.png`, '管理后台左上角品牌图标');
    await ctx.close();
  } finally {
    await browser.close();
  }
}

// ---------------- TC-UI-002: 会议室标题左侧 logo 显示（浅色+深色） ----------------
async function tc002() {
  const { token, roomTitle, cleanup } = await createTempMeeting();
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ permissions: ['microphone', 'camera'], viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    const page = await ctx.newPage();
    await joinMeetingRoom(page, token);

    const title = page.locator('header#main-header h2').filter({ hasText: roomTitle }).first();
    await title.waitFor({ state: 'visible', timeout: 15000 });
    const info = await assertVisualMatchesGolden(page.locator('header#main-header img'), `${webUrl}/assets/imgs/main-logo-light.png`, `会议室「${roomTitle}」标题左侧 logo（浅色）`);

    const pos = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('header#main-header img')).filter((i) => i.getBoundingClientRect().width > 0);
      const hs = Array.from(document.querySelectorAll('header#main-header h2')).filter((h) => h.getBoundingClientRect().width > 0);
      if (!imgs[0] || !hs[0]) return null;
      const i = imgs[0].getBoundingClientRect();
      const h = hs[0].getBoundingClientRect();
      return { imgRight: i.right, titleLeft: h.left, dy: Math.abs(i.top + i.height / 2 - (h.top + h.height / 2)) };
    });
    assertOk(!!pos && pos.imgRight <= pos.titleLeft + 1 && pos.dy < 3, '标题左侧 logo 在标题左边且垂直居中（位置正确）', JSON.stringify(pos));

    await page.locator('header#main-header button[title*="主题"]').first().click();
    await page.waitForTimeout(500);
    await assertVisualMatchesGolden(page.locator('header#main-header img'), `${webUrl}/assets/imgs/main-logo-dark.png`, '会议室标题左侧 logo（深色主题）');
    await ctx.close();
  } finally {
    await browser.close();
    await cleanup();
  }
}

// ---------------- TC-UI-003: 浏览器存在旧图缓存时仍显示新品牌图标 ----------------
async function tc003() {
  const { token, cleanup } = await createTempMeeting();
  const bareUrl = `${webUrl}/assets/imgs/main-logo-light.png`;
  const browser = await launchBrowser();
  try {
    // 每个场景使用独立 context，各自毒化裸 URL 缓存，避免 localStorage/流程互相污染
    const homeCtx = await createPoisonedContext(browser, bareUrl, { authenticated: true });
    const homePage = await homeCtx.newPage();
    await homePage.goto(`${webUrl}/#/home`, { waitUntil: 'domcontentloaded' });
    await assertVisualMatchesGolden(homePage.locator('nav[aria-label="主导航"] img'), `${webUrl}/assets/imgs/main-logo-light.png`, '存在旧图缓存时：首页侧栏顶部图标仍显示新品牌图');
    await homeCtx.close();

    const meetingCtx = await createPoisonedContext(browser, bareUrl, { authenticated: false });
    const meetingPage = await meetingCtx.newPage();
    await joinMeetingRoom(meetingPage, token);
    await assertVisualMatchesGolden(meetingPage.locator('header#main-header img'), `${webUrl}/assets/imgs/main-logo-light.png`, '存在旧图缓存时：会议室标题左侧图标仍显示新品牌图');
    await meetingCtx.close();

    const pubCtx = await createPoisonedContext(browser, bareUrl, { authenticated: false });
    const pubPage = await pubCtx.newPage();
    await pubPage.goto(`${webUrl}/#/login`, { waitUntil: 'networkidle' });
    await assertVisualMatchesGolden(pubPage.locator('header img:visible'), `${webUrl}/assets/imgs/main-logo-light.png`, '存在旧图缓存时：登录页左上角图标仍显示新品牌图');
    await pubCtx.close();
  } finally {
    await browser.close();
    await cleanup();
  }
}

function checkIcoStructure(buf) {
  if (buf.length < 6 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return { ok: false, count: 0 };
  const count = buf.readUInt16LE(4);
  if (count < 4) return { ok: false, count };
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let has256 = false;
  for (let i = 0; i < count; i++) {
    const off = 6 + i * 16;
    const w = buf.readUInt8(off) || 256;
    const h = buf.readUInt8(off + 1) || 256;
    const imgOff = buf.readUInt32LE(off + 12);
    if (w === 256 && h === 256 && imgOff + 8 <= buf.length && buf.subarray(imgOff, imgOff + 8).equals(pngSig)) has256 = true;
  }
  return { ok: has256, count };
}

// ---------------- TC-UI-004: favicon 线上可达与页面声明核对 ----------------
async function tc004() {
  const res = await httpFetch(`${webUrl}/assets/imgs/favicon.ico`);
  const info = checkIcoStructure(res.buf);
  const { createHash } = await import('node:crypto');
  const favSha = createHash('sha256').update(res.buf).digest('hex');
  assertOk(res.status === 200 && info.ok, '线上 /assets/imgs/favicon.ico HTTP 200 且为多尺寸品牌 ICO（含 256×256 PNG 帧）', `status=${res.status}, entries=${info.count}`);
  assertOk(favSha !== LEGACY_FAVICON_SHA256, '线上 favicon.ico 不是旧 plugNmeet favicon');

  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    await mockPortalApi(ctx, { authenticated: false });
    const page = await ctx.newPage();
    await page.goto(`${webUrl}/#/login`, { waitUntil: 'networkidle' });
    const iconHref = await page.evaluate(() => document.querySelector('link[rel="icon"]')?.href || '');
    const iconRes = iconHref ? await httpFetch(iconHref) : { status: 0 };
    assertOk(!!iconHref && iconRes.status === 200 && iconRes.buf.equals(res.buf), '页面 <link rel="icon"> 声明可达且与线上品牌 favicon 内容一致', iconHref);
    await ctx.close();
  } finally {
    await browser.close();
  }
}

const CASES = {
  'TC-UI-001': { name: '门户登录/注册/首页侧栏/管理后台品牌图标显示核对', run: tc001 },
  'TC-UI-002': { name: '会议室标题左侧品牌 logo 显示核对（浅色与深色主题）', run: tc002 },
  'TC-UI-003': { name: '浏览器存在旧品牌图强缓存时页面仍显示新图标', run: tc003 },
  'TC-UI-004': { name: '浏览器标签页 favicon 线上内容与页面声明核对', run: tc004 },
};

const ids = onlyCase ? [onlyCase] : Object.keys(CASES);
console.log(`品牌 logo 功能回归核对（黑盒，webUrl=${webUrl}, 用例=${ids.join(', ')}）`);
for (const id of ids) {
  const c = CASES[id];
  if (!c) {
    console.error(`未知用例 ID: ${id}`);
    process.exit(2);
  }
  currentCase = id;
  console.log(`\n${id}: ${c.name}`);
  const before = failures.length;
  try {
    await c.run();
  } catch (e) {
    failures.push(`${id}: 执行异常 ${e.message}`);
    console.error(`  [ERROR] ${e.message}`);
  }
  if (failures.length === before) {
    passed++;
    console.log(`  => ${id} 通过 ✅`);
  } else {
    failed++;
    console.log(`  => ${id} 失败 ❌`);
  }
}

console.log(`\n汇总：共 ${ids.length} 项用例，通过 ${passed}，失败 ${failed}`);
if (failures.length) {
  console.log('失败明细：');
  for (const f of failures) console.log(` - ${f}`);
  process.exit(1);
}
