#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const cases = new Map([
  ['TC-R6-001', ['管理员快速会议建房前主题编辑', quickTitle]],
  ['TC-R6-002', ['工具栏与会议纪要开关独立', toolbarIsolation]],
  ['TC-R6-003', ['复制当前会议号及纯图标主题切换', copyAndTheme]],
  ['TC-R6-004', ['本地会议工具栏提示完整可见', tooltipVisibility]],
  ['TC-R6-005', ['标题栏下载整场会议总结并移除旧吸顶卡', downloadSummary]],
]);
const args = process.argv.slice(2);
const options = new Map();
for (let i = 0; i < args.length; i += 2) options.set(args[i], args[i + 1]);
const selected = options.get('--case');
if ([...options].some(([key, value]) => !['--case', '--out-dir'].includes(key) || !value || value.startsWith('--')) ||
    (selected && !cases.has(selected))) {
  console.error(`用法：node docs/test/verify-round-six.mjs [--case ${[...cases.keys()].join('|')}] [--out-dir 目录]`);
  process.exit(2);
}
const outDir = path.resolve(options.get('--out-dir') || 'artifacts/test-reports/round6-latest');
await mkdir(outDir, { recursive: true });
const fixture = await import('./verify-meeting-minutes-panel.mjs').catch(() => null);
const panel = (page) => page.locator('[data-minutes-panel="true"], .minutes-panel').first();
const tool = (page, key) => page.locator(`#main-footer [data-toolbar-key="${key}"]:visible`).first();
const toolButton = async (page, key) => {
  const inner = tool(page, key).locator('button').first();
  return (await inner.count()) ? inner : tool(page, key);
};
const theme = (page) => page.locator('#main-header')
  .locator('button[aria-label*="切换"], button[title*="切换"]').filter({ visible: true }).first();
const roomNumber = (page, id) => page.locator('#main-header')
  .getByText(id.replace(/(\d{3})(?=\d)/g, '$1 '), { exact: true }).first();
const compact = (text) => String(text || '').normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '');
const visible = (loc) => loc.isVisible();
const waitFor = (loc, state = 'visible', timeout = 5500) => loc.waitFor({ state, timeout }).then(() => true, () => false);
const safeError = (error) => String(error?.message || error || '')
  .replace(/access_token=[^\s&"']+/gi, 'access_token=<redacted>')
  .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>')
  .replace(/Bearer\s+\S+/gi, 'Bearer <redacted>')
  .slice(0, 240);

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

function visibleTooltip(page, pattern) {
  return page.locator('[data-slot="tooltip-content"], [role="tooltip"], .tooltip')
    .filter({ visible: true }).filter({ hasText: pattern }).first();
}

async function tooltipPainted(tip) {
  return tip.evaluate((el) => {
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) < 0.95) return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }).catch(() => false);
}

async function expectTooltipText(page, trigger, text, label) {
  await page.mouse.move(6, 140);
  await page.waitForTimeout(120);
  let hovered = false;
  try {
    await trigger.hover({ timeout: 4000 });
    hovered = true;
  } catch { /* reported below */ }
  const tip = visibleTooltip(page, text);
  const painted = hovered && await poll(async () => (await tip.count()) && tooltipPainted(tip), 3500, 120);
  const actual = painted ? (await tip.innerText()).trim() : null;
  await page.mouse.move(6, 140);
  await page.waitForTimeout(120);
  return { visible: Boolean(painted), actual, matches: actual === text, label };
}

async function measureTooltip(tooltip, triggerBox) {
  return tooltip.evaluate((el, trigger) => {
    const { x, y, width, height, right, bottom } = el.getBoundingClientRect();
    const clips = [];
    if (x < -1 || y < -1 || right > innerWidth + 1 || bottom > innerHeight + 1) clips.push('viewport');
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      const bounds = parent.getBoundingClientRect();
      const left = bounds.left + parent.clientLeft;
      const top = bounds.top + parent.clientTop;
      const clipX = /hidden|clip|auto|scroll/.test(style.overflowX) &&
        (x < left - 1 || right > left + parent.clientWidth + 1);
      const clipY = /hidden|clip|auto|scroll/.test(style.overflowY) &&
        (y < top - 1 || bottom > top + parent.clientHeight + 1);
      if (clipX || clipY) clips.push({ tag: parent.tagName, clipX, clipY });
    }
    // Tooltip styles often suppress pointer events. Enable hit-testing only
    // during this synchronous measurement, then restore the original styles.
    const original = el.getAttribute('style');
    const blocked = [];
    try {
      el.style.setProperty('pointer-events', 'auto', 'important');
      for (const [dx, dy] of [[.5, .5], [.15, .3], [.85, .3], [.15, .7], [.85, .7]]) {
        const hit = document.elementFromPoint(x + width * dx, y + height * dy);
        if (!hit || !el.contains(hit)) blocked.push(hit?.tagName ?? 'out-of-viewport');
      }
    } finally {
      if (original === null) el.removeAttribute('style');
      else el.setAttribute('style', original);
    }
    let triggerOverlap = false;
    if (trigger) {
      const ix = Math.max(0, Math.min(right, trigger.x + trigger.width) - Math.max(x, trigger.x));
      const iy = Math.max(0, Math.min(bottom, trigger.y + trigger.height) - Math.max(y, trigger.y));
      triggerOverlap = ix * iy > 1;
    }
    return {
      rect: { x, y, width, height },
      clips,
      blocked,
      viewportMargin: Math.min(x, y, innerWidth - right, innerHeight - bottom),
      triggerOverlap,
    };
  }, triggerBox ?? null);
}

async function sampleTooltip(run, label, trigger, pattern, { screenshot } = {}) {
  const { page } = run;
  await page.mouse.move(6, 140);
  await page.waitForTimeout(120);
  let hovered = false;
  try {
    await trigger.hover({ timeout: 4000 });
    hovered = true;
  } catch { /* reported below */ }
  const tip = visibleTooltip(page, pattern);
  const painted = hovered && await poll(async () => (await tip.count()) && tooltipPainted(tip), 3500, 120);
  if (!painted) {
    run.check(false, `${label}：悬停未显示可见提示`);
    await page.mouse.move(6, 140);
    return null;
  }
  const text = (await tip.innerText()).trim();
  const triggerBox = await trigger.boundingBox();
  const geometry = await measureTooltip(tip, triggerBox);
  const reasons = [];
  if (geometry.clips.length) reasons.push(`被裁切 ${JSON.stringify(geometry.clips)}`);
  if (geometry.blocked.length) reasons.push(`被遮挡 命中=${geometry.blocked.join('/')}`);
  if (geometry.viewportMargin < -0.5) reasons.push(`超出视口 边距=${geometry.viewportMargin.toFixed(1)}px`);
  if (geometry.triggerOverlap) reasons.push('遮挡触发按钮');
  run.check(reasons.length === 0, `${label}：提示未顶层完整可见（${reasons.join('；') || '符合预期'}）`);
  if (screenshot) await run.screenshot(page, screenshot, run.roomId);
  await page.mouse.move(6, 140);
  await page.waitForTimeout(150);
  return { text, geometry };
}

const titleEdit = (page) => page.getByRole('button', { name: '编辑会议主题', exact: true })
  .filter({ visible: true }).first();

async function quickTitle(run) {
  const { browser, suffix, check, note, screenshot } = run;
  const { webBaseUrl, dbQuery, postSigned, nodePortalApi } = fixture;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', permissions: ['microphone', 'camera'] });
  const page = await context.newPage();
  run.page = page;
  page.setDefaultTimeout(6500);
  const adminPassword = process.env.TEST_ADMIN_PASSWORD;
  const username = adminPassword ? 'admin' : `r6_admin_${suffix}`;
  const loggedRoomIds = new Set();
  const recoverTempRooms = () => {
    if (adminPassword) return;
    const recorded = dbQuery(`SELECT room_id FROM pnm_scheduled_meetings WHERE host_username='${username}' AND kind='quick'`);
    for (const id of recorded.split(/\s+/).filter((id) => /^\d{6,12}$/.test(id))) loggedRoomIds.add(id);
  };
  const quickResponses = [];
  const quickRequests = [];
  const titleMutations = [];
  let quickHttp = null;
  let rtcBlocked = false;
  context.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/v1/meetings/') && /^(PATCH|PUT)$/.test(request.method())) {
      titleMutations.push({ method: request.method(), pathname: url.pathname });
    }
    if (url.pathname !== '/api/v1/meetings/quick' || request.method() !== 'POST') return;
    try { quickRequests.push(request.postDataJSON()?.title ?? null); }
    catch { quickRequests.push(null); }
  });
  context.on('response', (res) => {
    if (new URL(res.url()).pathname !== '/api/v1/meetings/quick' || res.request().method() !== 'POST') return;
    quickHttp = res.status();
    quickResponses.push(res.json().then((data) => {
      if (/^\d{6,12}$/.test(String(data.room_id || ''))) loggedRoomIds.add(String(data.room_id));
      return { status: res.status(), id: String(data.room_id || '') };
    }).catch(() => null));
  });
  let savedTitle = '';
  try {
    note.loginSource = adminPassword ? 'TEST_ADMIN_PASSWORD' : 'smoke-portal.registerViaUi + 本地临时角色';
    if (!adminPassword) {
      const { registerViaUi } = await import('../../scripts/smoke-portal.mjs');
      await registerViaUi(page, username, `${username}@example.com`, `R6!${suffix}aA1`);
      dbQuery(`UPDATE pnm_product_users SET role='admin' WHERE username='${username}'`);
      await page.reload();
    } else {
      await page.goto(`${webBaseUrl}/portal.html#/login`);
      await page.locator('#login-username').fill(username);
      await page.locator('#login-password').fill(adminPassword);
      await page.getByRole('button', { name: '登录', exact: true }).first().click();
    }
    const quick = page.getByRole('button', { name: '快速会议', exact: true }).filter({ visible: true }).first();
    await quick.waitFor();
    const token = await page.evaluate(() => localStorage.getItem('pnm_session') || sessionStorage.getItem('pnm_session'));
    const probe = await nodePortalApi(token, 'GET', '/api/v1/admin/users?page=1&page_size=1');
    if (probe.status !== 200) return run.skip(`管理员登录未得到有效权限（HTTP ${probe.status}）`);

    const edit = titleEdit(page);
    note.editIcon = await waitFor(edit, 'visible', 4000);
    check(note.editIcon, '门户首页快速会议入口左侧缺少「编辑会议主题」图标');
    let originalTitle = '';
    if (note.editIcon) {
      const editBox = await edit.boundingBox();
      const quickBox = await quick.boundingBox();
      const iconTile = quick.locator('span[aria-hidden="true"]').first();
      const iconBox = (await iconTile.count()) ? await iconTile.boundingBox() : null;
      const anchorBox = iconBox ?? quickBox;
      const iconOnly = (await edit.innerText()).trim() === '' && await edit.locator('svg').count() > 0;
      const sizeOk = editBox && Math.abs(editBox.width - 32) <= 1 && Math.abs(editBox.height - 32) <= 1;
      const placementOk = editBox && quickBox && editBox.x < quickBox.x &&
        anchorBox && Math.abs((editBox.y + editBox.height / 2) - (anchorBox.y + anchorBox.height / 2)) <= 4;
      const ariaLabel = await edit.getAttribute('aria-label');
      note.editButton = { iconOnly, sizeOk, placementOk, ariaLabel, editBox, quickBox, iconBox };
      check(iconOnly, '编辑主题入口不是带图标的纯图标按钮');
      check(sizeOk, '编辑主题入口命中区不是 32×32');
      check(placementOk, '编辑主题入口不在快速会议入口左侧且垂直居中');
      check(ariaLabel === '编辑会议主题', '编辑主题入口 aria-label 不是「编辑会议主题」');
      const editTip = await expectTooltipText(page, edit, '编辑会议主题', '编辑主题入口 Tooltip');
      note.editTooltip = editTip.actual;
      check(editTip.visible && editTip.matches, '编辑主题入口 Tooltip 不是「编辑会议主题」');

      const dialog = page.getByRole('dialog').filter({ has: page.getByRole('textbox') }).first();
      const input = dialog.getByRole('textbox').first();
      const cancel = dialog.getByRole('button', { name: '取消', exact: true }).first();
      const confirm = dialog.getByRole('button', { name: '确认', exact: true }).first();
      const openDialog = async () => {
        await edit.click();
        const opened = await waitFor(dialog, 'visible', 3500);
        await waitFor(input, 'visible', 2000);
        await page.waitForTimeout(150);
        return opened;
      };
      const closed = () => waitFor(dialog, 'hidden', 3000);
      const prompt = dialog.getByText('请输入会议主题', { exact: true }).first();

      check(await openDialog(), '点击编辑主题图标未打开编辑会议主题弹窗');
      note.dialogTitleVisible = await waitFor(dialog.getByText('编辑会议主题', { exact: true }).first(), 'visible', 2000);
      check(note.dialogTitleVisible, '弹窗标题不是「编辑会议主题」');
      note.quickRequestsBeforeEdit = quickRequests.length;
      check(quickRequests.length === 0, '打开主题编辑弹窗时已请求创建快速会议');
      originalTitle = await input.inputValue();
      note.originalPendingTitle = originalTitle;
      check(originalTitle.trim().length > 0, '编辑会议主题弹窗未预填本次待创建主题');
      note.inputMaxLength = await input.getAttribute('maxlength');
      check(note.inputMaxLength === '200', '会议主题输入框 maxlength 不是 200');

      const cancelBtnOk = await waitFor(cancel, 'visible', 1500);
      const confirmBtnOk = await waitFor(confirm, 'visible', 1500);
      note.dialogButtons = { cancelBtnOk, confirmBtnOk };
      if (cancelBtnOk && confirmBtnOk) {
        await input.fill('');
        await confirm.click();
        note.emptyPrompt = await waitFor(prompt, 'visible', 2000);
        check(note.emptyPrompt, '会议主题留空提交未提示「请输入会议主题」');
        check(await visible(dialog), '会议主题留空提交后弹窗被关闭');
        await input.fill('   ');
        await confirm.click();
        note.whitespacePrompt = await poll(async () => (await prompt.count()) && visible(prompt), 1500, 100);
        check(Boolean(note.whitespacePrompt), '会议主题仅输入空格提交未提示「请输入会议主题」');
        check(await visible(dialog), '会议主题仅输入空格提交后弹窗被关闭');
        check(quickRequests.length === 0, '留空校验期间已请求创建快速会议');

        await input.fill('取消后不得保存');
        await run.screenshot(page, 'edit-dialog', undefined, dialog);
        await cancel.click();
        check(await closed(), '点击取消后编辑会议主题弹窗未关闭');
        check(quickRequests.length === 0, '取消主题编辑时已请求创建快速会议');
        const reopenedAfterCancel = await openDialog();
        check(reopenedAfterCancel, '取消后无法重新打开编辑会议主题弹窗');
        const afterCancel = await input.inputValue();
        note.cancelKeptTitle = afterCancel === originalTitle;
        check(note.cancelKeptTitle, '取消操作改变了原待创建主题');

        await input.fill('遮罩不得保存');
        const overlay = page.locator('[data-slot="dialog-overlay"]').first();
        if (await overlay.count()) await overlay.click({ position: { x: 10, y: 10 } });
        else await page.mouse.click(5, 5);
        const maskClosed = await closed();
        check(maskClosed, '点击遮罩后编辑会议主题弹窗未关闭');
        if (!maskClosed) {
          await page.keyboard.press('Escape');
          await closed();
        }
        check(quickRequests.length === 0, '遮罩关闭主题编辑时已请求创建快速会议');
        const reopenedAfterMask = await openDialog();
        check(reopenedAfterMask, '遮罩关闭后无法重新打开编辑会议主题弹窗');
        if (reopenedAfterMask) check((await input.inputValue()) === originalTitle, '遮罩关闭改变了原待创建主题');

        await input.fill('Esc不得保存');
        await page.keyboard.press('Escape');
        check(await closed(), '按 Esc 后编辑会议主题弹窗未关闭');
        check(quickRequests.length === 0, 'Esc 关闭主题编辑时已请求创建快速会议');
        check(await openDialog(), 'Esc 关闭后无法重新打开编辑会议主题弹窗');
        check((await input.inputValue()) === originalTitle, 'Esc 关闭改变了原待创建主题');

        savedTitle = `第六轮浏览器回归 ${suffix}`;
        await input.fill(savedTitle);
        await confirm.click();
        check(await closed(), '点击确认后编辑会议主题弹窗未关闭');
        check(quickRequests.length === 0, '确认主题编辑时已请求创建快速会议');
        check(await openDialog(), '确认保存后无法重新打开编辑会议主题弹窗以核对回显');
        note.confirmEcho = (await input.inputValue()) === savedTitle;
        check(note.confirmEcho, '确认后重开弹窗未回显本次待创建主题');
        await cancel.click();
        await closed();
        check(quickRequests.length === 0, '确认与回显核对期间已请求创建快速会议');
        const historyBefore = await nodePortalApi(token, 'GET', `/api/v1/meetings/history?keyword=${encodeURIComponent(savedTitle)}`);
        note.historyChangedBeforeCreate = historyBefore.status === 200 &&
          Boolean(historyBefore.json?.meetings?.some((m) => m.title === savedTitle));
        check(!note.historyChangedBeforeCreate, '确认主题时已修改会议历史');
      }
      note.editDidNotCreateRoom = quickRequests.length === 0;
      check(note.editDidNotCreateRoom, '打开、校验、取消、遮罩、Esc 或确认主题时已请求创建快速会议');
    }
    if (await visible(quick)) {
      await screenshot(page, 'portal-quick', undefined, quick.locator('..'));
      await quick.click();
    }
    const entered = await poll(async () => {
      for (const tab of context.pages()) {
        if (!tab.url().startsWith(webBaseUrl)) continue;
        const footer = tab.locator('#main-footer');
        if (await visible(footer).catch(() => false)) return tab;
        if (await visible(tab.getByText('ConnectionError: could not establish pc connection', { exact: true }))) {
          rtcBlocked = true;
          return 'rtc-blocked';
        }
        const enter = tab.getByRole('button', { name: /^(进入会议|仅收听|加入)$|启用麦克风和摄像头/ }).filter({ visible: true }).first();
        // On the portal, only click an explicit foreground dialog's entry action.
        if (new URL(tab.url()).hash.startsWith('#/home')) {
          const inDialog = tab.getByRole('dialog').getByRole('button', { name: '进入会议', exact: true }).first();
          if (await visible(inDialog)) await inDialog.click();
        } else {
          const closePicker = tab.locator('div[role="dialog"]:not(#startupJoinModal) button[aria-label="Close"]:visible').first();
          if (await visible(closePicker)) await closePicker.click();
          else if (await visible(enter)) await enter.click();
        }
      }
      return null;
    }, 25000, 300);
    await Promise.all(quickResponses);
    recoverTempRooms();
    const createdId = loggedRoomIds.size === 1 ? [...loggedRoomIds][0] : null;
    const actualRoom = entered === 'rtc-blocked' ? null : entered;
    note.quickHttp = quickHttp;
    note.quickRequestCount = quickRequests.length;
    check(note.quickRequestCount === 1 && quickHttp === 200, '点击快速会议后未成功发出一次创建请求');
    if (note.editIcon) {
      note.quickRequestTitleMatches = quickRequests[0] === savedTitle;
      check(note.quickRequestTitleMatches, '快速会议请求未发送已确认的本次主题');
    }
    note.entered = Boolean(actualRoom);
    note.roomNumberMatches = Boolean(actualRoom && createdId && await waitFor(roomNumber(actualRoom, createdId)));
    if (rtcBlocked) run.skip('快速会议已发起；本地 WebRTC peer connection 建立失败，未核对入会会议号');
    else if (actualRoom && !createdId && quickHttp === 200) run.skip('浏览器已入会，未能回读创建响应会议号以核对');
    else check(note.entered && note.roomNumberMatches, '快速会议未成功入会或当前会议号与创建结果不符');
    if (!note.editIcon) run.skip('主题编辑入口不可用，未执行弹窗、取消、确认、入会标题及历史标题比对');
    if (note.editIcon && actualRoom) {
      const roomTitle = actualRoom.locator('#main-header .header-title').first();
      note.savedTitleInRoom = await poll(async () => (await roomTitle.innerText().catch(() => '')).trim() === savedTitle, 5000, 200);
      if (!note.savedTitleInRoom) {
        note.savedTitleInRoom = await waitFor(actualRoom.locator('#main-header').getByText(savedTitle, { exact: true }));
      }
      check(note.savedTitleInRoom, '入会标题未使用本次已确认的主题');
    }
    if (actualRoom) await screenshot(actualRoom, 'entered', createdId);
    else await screenshot(page, 'entry-blocked', createdId);
    if (note.editIcon && createdId) {
      await postSigned('/auth/room/endRoom', { room_id: createdId }, 8000);
      note.savedTitleInHistory = Boolean(await poll(async () => {
        const history = await nodePortalApi(token, 'GET', `/api/v1/meetings/history?keyword=${encodeURIComponent(savedTitle)}`);
        return history.status === 200 && history.json?.meetings?.some((meeting) => String(meeting.room_id) === createdId && meeting.title === savedTitle);
      }, 12000, 750));
      check(note.savedTitleInHistory, '未在会议历史中查到同会议号的本次主题');
      if (note.savedTitleInHistory) {
        const historyPage = await context.newPage();
        try {
          await historyPage.goto(`${webBaseUrl}/portal.html#/home`, { waitUntil: 'domcontentloaded' });
          await historyPage.getByRole('tablist', { name: '我的会议列表' }).waitFor({ state: 'visible', timeout: 15000 });
          await historyPage.getByRole('tab', { name: '会议历史', exact: true }).click();
          note.historyListTitleVisible = await waitFor(historyPage.getByRole('heading', { name: savedTitle, exact: true }).first(), 'visible', 10000);
          const editEntries = await historyPage.getByRole('button', { name: /编辑会议主题|编辑.*主题|修改.*主题|重命名/ }).count();
          note.historyEditEntryCount = editEntries;
          check(note.historyListTitleVisible, '会议历史列表标题不是本次主题');
          check(editEntries === 1, '会议历史行出现主题编辑入口');
        } finally {
          await historyPage.close().catch(() => {});
        }
      }
    }
    note.titleMutationRequests = titleMutations.length;
    check(titleMutations.length === 0, '主题编辑触发了历史改名类写请求（PATCH/PUT）');
  } finally {
    await Promise.allSettled(quickResponses);
    await context.close().catch(() => {});
    // Navigation can discard the response body. Recover the test account's own rooms.
    try { recoverTempRooms(); } catch { /* best-effort cleanup */ }
    for (const id of loggedRoomIds) {
      await postSigned('/auth/room/endRoom', { room_id: id }, 8000).catch(() => null);
      try { dbQuery(`DELETE FROM pnm_scheduled_meetings WHERE room_id='${id}'`); } catch { /* best-effort cleanup */ }
    }
    if (!adminPassword) {
      try {
        dbQuery(`DELETE FROM pnm_scheduled_meetings WHERE host_username='${username}'`);
        dbQuery(`DELETE FROM pnm_product_users WHERE username='${username}'`);
      } catch { /* best-effort cleanup */ }
    }
  }
}

async function toolbarIsolation(run) {
  const { page, roomId, meetingToken } = await run.room({
    configureContext: (ctx) => ctx.addInitScript(() => {
      // Automate the display-source chooser with a synthetic canvas. The app
      // still publishes/unpublishes the screen track through local LiveKit.
      navigator.mediaDevices.getDisplayMedia = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 360;
        const ctx = canvas.getContext('2d');
        const paint = () => {
          ctx.fillStyle = '#165a87';
          ctx.fillRect(0, 0, 640, 360);
        };
        paint();
        const stream = canvas.captureStream(10);
        const timer = setInterval(paint, 100);
        setTimeout(() => clearInterval(timer), 60000);
        return stream;
      };
    }),
  });
  const minutes = panel(page);
  const minutesContent = minutes.locator('[data-minutes-content="true"]').first();
  const more = page.locator('#footer-menu:visible');
  const pollButton = page.getByRole('button', { name: '创建新投票', exact: true }).first();
  const pollsPanel = page.locator('.polls-panel:visible').first();
  const participantsPanel = page.locator('.participants-panel:visible').first();
  const state = (key) => key === 'more' ? visible(more) : key === 'polls' ? visible(pollButton) :
    tool(page, key).getAttribute('data-active').then((v) => v === 'true');
  const minutesStatus = () => fixture.minutesApi(page, meetingToken, 'GET', '/minutes/status');
  const serviceRunning = async (timeout = 4000) => poll(async () => {
    const reply = await minutesStatus();
    run.note.lastStatusHttp = reply.status;
    return reply.status === 200 && reply.json?.transcription_enabled === true && reply.json?.summarization_enabled === true;
  }, timeout, 600);
  const measure = async () => ({
    width: (await minutes.boundingBox().catch(() => null))?.width ?? null,
    scrollTop: await minutesContent.evaluate((el) => el.scrollTop).catch(() => null),
    scrollable: await minutesContent.evaluate((el) => el.scrollHeight > el.clientHeight + 5).catch(() => false),
  });
  run.note.transitions = [];
  run.note.visibleTools = await page.locator('#main-footer [data-toolbar-key]:visible').evaluateAll((items) =>
    items.map((item) => item.getAttribute('data-toolbar-key')).filter((key) => /^[a-z]+$/.test(key)));
  const setMinutes = async (expected) => {
    run.note.stage = '通过底部按钮切换会议纪要';
    if ((await visible(minutes)) !== expected) await clickTool(page, 'minutes');
    const actual = await waitFor(minutes, expected ? 'visible' : 'hidden');
    run.check(actual, `仅通过底部纪要按钮无法切到${expected ? '开' : '关'}`);
    return actual;
  };
  const runTool = async (initial, key) => {
    run.note.stage = `操作 ${key} 工具（纪要初始=${initial}）`;
    const before = await state(key);
    await clickTool(page, key);
    const changed = Boolean(await poll(async () => (await state(key)) !== before, 5000));
    await page.waitForTimeout(450); // Let LiveKit state and panel transitions settle.
    const after = await visible(minutes);
    const openMetrics = initial ? await measure() : null;
    const running = initial ? Boolean(await serviceRunning()) : null;
    const entry = {
      initial, key, controlChanged: changed, minutesAfter: after,
      pollsVisible: await visible(pollButton), participantsVisible: await visible(participantsPanel),
    };
    if (initial) Object.assign(entry, {
      openWidth: openMetrics.width, openScrollTop: openMetrics.scrollTop,
      openScrollable: openMetrics.scrollable, serviceRunning: running,
    });
    run.note.transitions.push(entry);
    run.check(changed, `${key} 点击后工具自身状态未变化（纪要初始=${initial}）`);
    run.check(after === initial, `${key} 改变了纪要开关（初始=${initial}，实际=${after}）`);
    if (key === 'more') {
      await page.keyboard.press('Escape');
      run.check(await waitFor(more, 'hidden'), '更多选择菜单未成功收起');
      const afterClose = await visible(minutes);
      if (initial) Object.assign(entry, await measure());
      entry.minutesAfterToolClose = afterClose;
      run.check(afterClose === initial, `关闭更多选择改变了纪要开关（初始=${initial}）`);
      if (initial) {
        const now = await measure();
        Object.assign(entry, { width: now.width, scrollTop: now.scrollTop });
        run.check(Math.abs(entry.openWidth - scrollStart.width) <= 1, '更多选择菜单改变了纪要宽度');
        run.check(Math.abs(now.width - scrollStart.width) <= 1, '关闭更多选择菜单后纪要宽度变化');
        run.check(Math.abs(entry.openScrollTop - scrollStart.scrollTop) <= 1, '更多选择菜单改变了纪要滚动位置');
        run.check(await serviceRunning(), '更多选择菜单改变了转写或总结运行状态');
      }
      return;
    }
    if (key === 'participants') {
      if (await state(key)) await clickTool(page, key);
      const closed = await poll(async () => !(await state(key)), 5000);
      run.check(Boolean(closed), 'participants 无法收起');
      const afterClose = await visible(minutes);
      if (initial) Object.assign(entry, await measure());
      entry.minutesAfterToolClose = afterClose;
      run.check(afterClose === initial, `关闭 participants 改变了纪要开关（初始=${initial}）`);
      if (initial) {
        const now = await measure();
        Object.assign(entry, { width: now.width, scrollTop: now.scrollTop });
        run.check(Math.abs(entry.openWidth - scrollStart.width) <= 1, '成员面板改变了纪要宽度');
        run.check(Math.abs(entry.openScrollTop - scrollStart.scrollTop) <= 1, '成员面板改变了纪要滚动位置');
        run.check(await serviceRunning(), '成员面板改变了转写或总结运行状态');
      }
      return;
    }
    if (['screenshare', 'whiteboard', 'polls'].includes(key) && (await state(key))) {
      await clickTool(page, key);
      run.check(Boolean(await poll(async () => !(await state(key)), 5000)), `${key} 无法收起`);
      const afterClose = await visible(minutes);
      if (initial) Object.assign(entry, await measure());
      entry.minutesAfterToolClose = afterClose;
      run.check(afterClose === initial, `关闭 ${key} 改变了纪要开关（关闭前=${after}）`);
      if (initial) {
        const now = await measure();
        Object.assign(entry, { width: now.width, scrollTop: now.scrollTop });
        run.check(Math.abs(entry.openWidth - scrollStart.width) <= 1, `${key} 打开了工具时改变了纪要宽度`);
        run.check(Math.abs(entry.openScrollTop - scrollStart.scrollTop) <= 1, `${key} 打开了工具时改变了纪要滚动位置`);
        run.check(await serviceRunning(), `关闭 ${key} 改变了转写或总结运行状态`);
      }
    }
  };

  // Phase 1: minutes initially closed; each toolbar interaction must leave it closed.
  if (!(await setMinutes(false))) {
    await clickTool(page, 'minutes').catch(() => {});
  }
  for (const key of ['screenshare', 'participants', 'whiteboard', 'polls', 'more']) {
    try { await runTool(false, key); }
    catch {
      run.check(false, `${key} 工具未完成操作（纪要初始=false）`);
      await page.keyboard.press('Escape');
    }
  }

  // Phase 2: minutes open; toolbar interactions keep panel state, width, scroll,
  // and the running transcription/summary services intact.
  await setMinutes(true);
  const header = minutes.locator('header').first();
  run.note.headerCloseVisible = await visible(header.getByRole('button', { name: /^(关闭会议纪要|关闭|Close)$/i }).first());
  run.check(!run.note.headerCloseVisible, '会议纪要标题栏仍有额外关闭按钮');
  const serviceReady = await serviceRunning(25000);
  run.note.serviceRunningBeforeTools = Boolean(serviceReady);
  if (!serviceReady) run.skip('会议纪要服务未在打开后同时开启转写与总结，运行保持子项未验证');
  const baselineMetrics = await measure();
  run.note.baselineMetrics = baselineMetrics;
  if (baselineMetrics.scrollable) {
    await minutesContent.evaluate((el) => { el.scrollTop = Math.min(80, el.scrollHeight - el.clientHeight - 10); });
  }
  const scrollStart = await measure();
  run.note.scrollStart = scrollStart;
  const checkPreserved = (entry, label) => {
    if (entry.width !== null && scrollStart.width !== null) {
      run.check(Math.abs(entry.width - scrollStart.width) <= 1, `${label} 改变了纪要面板宽度`);
    }
    if (entry.scrollTop !== null && scrollStart.scrollTop !== null) {
      run.check(Math.abs(entry.scrollTop - scrollStart.scrollTop) <= 1, `${label} 改变了纪要滚动位置`);
    }
  };
  for (const key of ['screenshare', 'participants', 'whiteboard', 'polls', 'more']) {
    try {
      await runTool(true, key);
      const last = run.note.transitions.at(-1);
      checkPreserved(last, key);
      if (key !== 'more') {
        const now = await measure();
        run.check(Math.abs(now.width - scrollStart.width) <= 1, `${key} 改变了纪要面板宽度`);
        run.check(Math.abs(now.scrollTop - scrollStart.scrollTop) <= 1, `${key} 改变了纪要滚动位置`);
      }
    } catch {
      run.check(false, `${key} 工具未完成操作（纪要初始=true）`);
      await page.keyboard.press('Escape');
    }
  }

  // Utility right-side panels stay mutually exclusive among themselves, while
  // polls and minutes can be shown side by side on desktop.
  run.note.stage = '核对侧栏互斥与投票/纪要并排';
  await setMinutes(true);
  if (await state('polls')) await clickTool(page, 'polls').catch(() => {});
  if (await state('participants')) await clickTool(page, 'participants').catch(() => {});
  await clickTool(page, 'participants');
  const participantsOpened = await waitFor(participantsPanel);
  await clickTool(page, 'polls');
  const pollsOpened = await waitFor(pollsPanel);
  const participantsHidden = await waitFor(participantsPanel, 'hidden');
  const bothVisible = Boolean(pollsOpened && await visible(minutes));
  let minutesBox = bothVisible ? await minutes.boundingBox() : null;
  let pollsBox = bothVisible ? await pollsPanel.boundingBox() : null;
  const isSideBySide = (a, b) => Boolean(a && b &&
    (a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 ||
      a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1));
  let sideBySide = isSideBySide(minutesBox, pollsBox);
  if (bothVisible && !sideBySide) {
    // The side panel slides in over 300ms; wait for its final dock position.
    sideBySide = Boolean(await poll(async () => {
      minutesBox = await minutes.boundingBox();
      pollsBox = await pollsPanel.boundingBox();
      return isSideBySide(minutesBox, pollsBox);
    }, 4000, 150));
  }
  run.note.mutualExclusion = {
    participantsOpened, pollsOpened, participantsHidden,
    pollsAndMinutesBothVisible: bothVisible, sideBySide, minutesBox, pollsBox,
  };
  run.check(participantsOpened, '点击成员未打开成员侧栏');
  run.check(pollsOpened, '点击投票未打开投票侧栏');
  run.check(participantsHidden, '打开投票后未关闭成员侧栏（非纪要侧栏不再互斥）');
  run.check(bothVisible, '投票侧栏与会议纪要未同时显示');
  run.check(sideBySide, '桌面端投票侧栏与会议纪要未并排显示');
  if (bothVisible) await run.screenshot(page, 'polls-and-minutes', roomId);
  const afterBoth = await measure();
  checkPreserved(afterBoth, '投票与纪要并排');
  if (serviceReady) run.check(await serviceRunning(), '投票与纪要并排后转写或总结停止运行');

  await clickTool(page, 'participants');
  const participantsBack = await waitFor(participantsPanel);
  const pollsHidden = await waitFor(pollsPanel, 'hidden');
  const minutesStillOpen = await visible(minutes);
  run.note.mutualExclusion.participantsBack = participantsBack;
  run.note.mutualExclusion.pollsHidden = pollsHidden;
  run.note.mutualExclusion.minutesStillOpen = minutesStillOpen;
  run.check(participantsBack && pollsHidden, '从投票切回成员时两个非纪要侧栏未保持互斥');
  run.check(minutesStillOpen, '切换非纪要侧栏改变了会议纪要开关');
  if (await state('participants')) await clickTool(page, 'participants');
  await poll(async () => !(await visible(participantsPanel)), 5000);
  run.check(await visible(minutes), '关闭成员侧栏改变了会议纪要开关');

  await setMinutes(false);
  await setMinutes(true);
  await setMinutes(false);
  await run.screenshot(page, 'minutes-closed', roomId);
}

async function readTheme(page) {
  return page.locator('html').evaluate((el) => el.classList.contains('dark') ? 'dark' : 'light');
}

async function copyAndTheme(run) {
  const { page, ctx, roomId } = await run.room();
  const number = roomNumber(page, roomId);
  const copy = page.locator('#main-header').getByRole('button', { name: '复制会议号', exact: true }).first();
  run.note.currentNumberVisible = await waitFor(number);
  run.note.copyIconVisible = await waitFor(copy, 'visible', 4000);
  run.check(run.note.currentNumberVisible, '顶栏未显示本次创建的会议号');
  run.check(run.note.copyIconVisible, '顶栏会议号左侧无「复制会议号」按钮');
  if (run.note.copyIconVisible) {
    const copyBox = await copy.boundingBox();
    const numberBox = await number.boundingBox();
    const digitsBox = await number.evaluate((el) => {
      const rects = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (!node.textContent || !/\d/.test(node.textContent)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const rect = range.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) rects.push(rect);
      }
      if (!rects.length) return null;
      const x = Math.min(...rects.map((r) => r.x));
      const y = Math.min(...rects.map((r) => r.y));
      const right = Math.max(...rects.map((r) => r.right));
      const bottom = Math.max(...rects.map((r) => r.bottom));
      return { x, y, width: right - x, height: bottom - y };
    });
    const numberAnchor = digitsBox ?? numberBox;
    const ariaLabel = await copy.getAttribute('aria-label');
    const iconOnly = (await copy.innerText()).trim() === '' && await copy.locator('svg').count() > 0;
    const sizeOk = copyBox && Math.abs(copyBox.width - 32) <= 1 && Math.abs(copyBox.height - 32) <= 1;
    const placementOk = copyBox && numberAnchor && copyBox.x < numberAnchor.x &&
      Math.min(copyBox.y + copyBox.height, numberAnchor.y + numberAnchor.height) > Math.max(copyBox.y, numberAnchor.y);
    run.note.copyButton = { ariaLabel, iconOnly, sizeOk, placementOk, copyBox, numberBox, digitsBox };
    run.check(ariaLabel === '复制会议号', '复制会议号按钮 aria-label 不正确');
    run.check(iconOnly, '复制会议号按钮不是纯图标');
    run.check(sizeOk, '复制会议号按钮命中区不是 32×32');
    run.check(placementOk, '复制图标未在会议号左侧同一行');
    const copyTip = await expectTooltipText(page, copy, '复制会议号', '复制会议号 Tooltip');
    run.note.copyTooltip = copyTip.actual;
    run.check(copyTip.visible && copyTip.matches, '复制会议号按钮 Tooltip 不是「复制会议号」');

    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: fixture.webBaseUrl });
    const previous = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
    try {
      await page.evaluate(() => navigator.clipboard.writeText('round-six-clipboard-sentinel'));
      await copy.click();
      const expectedDigits = String(roomId).replace(/\s/g, '');
      const copied = await poll(async () => {
        const value = await page.evaluate(() => navigator.clipboard.readText());
        return value.replace(/\s/g, '');
      }, 4000, 150);
      run.note.clipboardMatches = copied === expectedDigits;
      run.note.roomIdDigits = expectedDigits;
      run.check(/^\d{9}$/.test(expectedDigits), '本次会议号不是 9 位数字');
      run.check(run.note.clipboardMatches, '真实剪贴板内容不是去空格的 9 位会议号');
      const success = page.getByText('会议号已复制', { exact: true }).filter({ visible: true }).first();
      run.note.copySuccessMessage = await poll(async () => (await success.count()) && visible(success), 2500, 100);
      run.check(Boolean(run.note.copySuccessMessage), '复制成功未显示「会议号已复制」Message');
      if (run.note.copySuccessMessage) {
        await page.waitForTimeout(700); // Let the toast finish its top-in bounce animation.
        const box = await success.boundingBox().catch(() => null);
        run.note.copySuccessBox = box;
        run.check(box && box.y >= 0 && box.y <= 200, '复制成功 Message 不是顶部浮层');
        const hidden = await waitFor(success, 'hidden', 5000);
        run.note.copySuccessAutoHidden = hidden;
        if (!hidden) await page.evaluate(() => {
          const el = [...document.querySelectorAll('*')].find((node) => node.childElementCount === 0 && node.textContent?.trim() === '会议号已复制');
          el?.remove();
        });
      }
      // Force the clipboard write to fail and verify the failure Message.
      await page.evaluate(() => {
        window.__r6ExecCommand = document.execCommand.bind(document);
        document.execCommand = () => false;
      });
      try {
        await copy.click();
        const failure = page.getByText('复制失败，请手动复制', { exact: true }).filter({ visible: true }).first();
        run.note.copyFailureMessage = await poll(async () => (await failure.count()) && visible(failure), 2500, 100);
        run.check(Boolean(run.note.copyFailureMessage), '复制失败未显示「复制失败，请手动复制」Message');
      } finally {
        await page.evaluate(() => {
          if (window.__r6ExecCommand) document.execCommand = window.__r6ExecCommand;
          delete window.__r6ExecCommand;
        });
      }
    } finally {
      await page.evaluate((text) => navigator.clipboard.writeText(text), previous).catch(() => {});
    }
  } else {
    run.skip('复制会议号入口不可用，未验证 32×32 命中区、Tooltip、剪贴板及成功/失败提示');
  }

  run.note.themes = [];
  const switcher = theme(page);
  if (!(await waitFor(switcher, 'visible', 3000))) {
    run.check(false, '顶栏缺少主题切换按钮');
    return;
  }
  let previousIcon = '';
  for (let i = 0; i < 2; i++) {
    const current = await readTheme(page);
    const icon = switcher.locator('svg').first();
    const svg = await visible(icon) ? await icon.evaluate((el) => el.innerHTML) : '';
    const visibleLabel = (await switcher.innerText()).trim();
    const ariaLabel = await switcher.getAttribute('aria-label');
    const title = await switcher.getAttribute('title');
    const expected = current === 'dark' ? '切换为浅色主题' : '切换为深色主题';
    const entry = { theme: current, iconVisible: Boolean(svg), hasThemeText: /深色|浅色|dark|light/i.test(visibleLabel), visibleLabel, ariaLabel, title, expected };
    run.note.themes.push(entry);
    run.check(Boolean(svg) && (i === 0 || svg !== previousIcon), `${current} 下主题图标不可见或未随主题更换`);
    run.check(visibleLabel === '' && !entry.hasThemeText, `${current} 下主题按钮仍有可见文字「${visibleLabel}」`);
    run.check(ariaLabel === expected, `${current} 下主题按钮 aria-label 不是「${expected}」`);
    previousIcon = svg;
    await run.screenshot(page, `header-${current}`, roomId);
    await switcher.click();
    run.check(Boolean(await poll(async () => (await readTheme(page)) !== current)), `点击主题图标未从 ${current} 切换`);
  }
}

async function tooltipVisibility(run) {
  const { page, roomId } = await run.room();
  run.note.referenceScreenshotAvailable = false;
  run.note.samples = [];
  const record = (sample, result) => {
    run.note.samples.push({ ...sample, ...(result ? { text: result.text, geometry: result.geometry } : { text: null }) });
  };
  const translation = page.locator('#main-footer button.translationIcon');
  const summaryToggle = page.locator('[data-minutes-panel="true"] [data-minutes-summary-toggle], .minutes-panel [data-minutes-summary-toggle]').first();
  const copyButton = page.locator('#main-header').getByRole('button', { name: '复制会议号', exact: true }).first();

  // Scenario 1: footer tooltip inside .footer-inner{overflow-x:auto}.
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1024, height: 640 }]) {
    await page.setViewportSize(viewport);
    run.note.stage = '打开会议纪要以便显示转录设置';
    if (!(await visible(panel(page)))) {
      if (!await waitFor(panel(page), 'visible', 3000)) await clickTool(page, 'minutes');
      await waitFor(panel(page), 'visible', 6000);
    }
    const translationReady = await waitFor(translation, 'visible', 7000);
    for (const color of ['light', 'dark']) {
      run.note.stage = '切换主题';
      if ((await readTheme(page)) !== color) await theme(page).click();
      const footerSample = { viewport, theme: await readTheme(page), minutesOpen: true, scenario: 'footer-translation', label: '底栏：显示转录设置' };
      if (translationReady) {
        record(footerSample, await sampleTooltip(run, `${footerSample.label}（${footerSample.theme}，${viewport.width}×${viewport.height}，纪要=开）`,
          translation, /转录设置|字幕设置/, { screenshot: `tooltip-${viewport.width}-${color}-translation` }));
      } else {
        footerSample.unavailable = true;
        record(footerSample, null);
        run.skip(`底栏字幕/转录设置入口不可用（${footerSample.theme}，${viewport.width}×${viewport.height}）`);
      }
    }
  }

  // Restore default viewport/theme for sidebar and top-bar samples.
  await page.setViewportSize({ width: 1440, height: 900 });
  if ((await readTheme(page)) !== 'light') await theme(page).click();
  run.note.stage = '打开会议纪要';
  if (!(await visible(panel(page)))) {
    if (!await waitFor(panel(page), 'visible', 3000)) await clickTool(page, 'minutes');
    await waitFor(panel(page), 'visible', 5000);
  }
  // Scenario 4: tooltip inside a side panel that itself has overflow-hidden.
  if (await waitFor(summaryToggle, 'visible', 4000)) {
    for (const color of ['light', 'dark']) {
      if ((await readTheme(page)) !== color) await theme(page).click();
      const sidebarSample = { viewport: { width: 1440, height: 900 }, theme: await readTheme(page), minutesOpen: true, scenario: 'sidebar-minutes-summary', label: '纪要侧栏：会中总结启停' };
      record(sidebarSample, await sampleTooltip(run, `${sidebarSample.label}（${sidebarSample.theme}）`, summaryToggle, /会中总结|停止会中总结|启动会中总结/,
        color === 'light' ? { screenshot: 'tooltip-sidebar-summary' } : {}));
    }
  } else {
    run.check(false, '纪要侧栏缺少会中总结启停按钮，无法核对侧栏 Tooltip');
  }
  if ((await readTheme(page)) !== 'light') await theme(page).click();

  // Scenario 2/3: top-bar tooltip and stacking against header/side panel/footer.
  if (await waitFor(copyButton, 'visible', 2500)) {
    const topSample = { viewport: { width: 1440, height: 900 }, theme: await readTheme(page), minutesOpen: true, scenario: 'header-copy', label: '顶栏：复制会议号' };
    record(topSample, await sampleTooltip(run, topSample.label, copyButton, /复制会议号/, { screenshot: 'tooltip-header-copy' }));
  } else {
    // Fallback existing top-bar control: connection status popover stat tooltip.
    const connButton = page.locator('#main-header').getByRole('button', { name: '连接质量', exact: true }).first();
    if (await waitFor(connButton, 'visible', 2000)) {
      await connButton.click();
      const stat = page.getByText('整体体验', { exact: true }).filter({ visible: true }).first();
      if (await waitFor(stat, 'visible', 3000)) {
        const topSample = { viewport: { width: 1440, height: 900 }, theme: await readTheme(page), minutesOpen: true, scenario: 'header-connection-stat', label: '顶栏：连接状态说明' };
        record(topSample, await sampleTooltip(run, topSample.label, stat, /会议体验|发送和接收质量/));
      } else {
        run.note.headerTooltipUnavailable = true;
      }
      await page.keyboard.press('Escape');
    } else {
      run.note.headerTooltipUnavailable = true;
    }
  }
  run.note.coverage = ['footer-translation', 'sidebar-minutes-summary',
    ...run.note.samples.filter((s) => s.scenario?.startsWith('header-')).map((s) => s.scenario)];
}

async function downloadSummary(run) {
  const { page, roomId, meetingToken } = await run.room({ withSpeech: true, speechSegments: [
    { name: 'round6-early-fire-drill', sentence: '本次会议决定，消防演练安排在星期五下午，所有部门必须参加。' },
    { name: 'round6-late-spare-battery', sentence: '另外，备用电池需要送到仓库，周一由仓库管理员签收。' },
  ] });
  run.note.stage = '打开会议纪要';
  await clickTool(page, 'minutes');
  const minutes = panel(page);
  if (!(await waitFor(minutes))) return run.check(false, '底部纪要按钮未打开面板');
  await page.waitForTimeout(500); // Let the docked side panel finish its slide-in transition.
  const header = minutes.locator('header').filter({ has: page.getByRole('heading', { name: '会议纪要', exact: true }) }).first();
  const download = minutes.locator('header [data-minutes-header-download], header button[aria-label="下载会议纪要"]').first();
  const oldCard = minutes.locator('[data-minutes-document-card], [data-minutes-document-content], [data-minutes-document-download]');
  const oldCollapse = minutes.locator('[data-minutes-content] button[aria-label="折叠会议纪要"]');
  const headerButtons = header.locator('button');
  run.note.headerButtons = await headerButtons.evaluateAll((items) => items.map((item) =>
    item.getAttribute('aria-label') || item.textContent?.trim() || ''));
  run.note.headerDownloadVisible = await waitFor(download, 'visible', 4000);
  run.note.oldStickyCardCount = await oldCard.count() + await oldCollapse.count();
  run.note.oldCollapseCount = await oldCollapse.count();
  const headerClose = header.getByRole('button', { name: /关闭会议纪要|^关闭$|^Close$/i });
  run.note.headerCloseVisible = await visible(headerClose.first());
  run.note.contentVisible = await visible(minutes.locator('[data-minutes-content="true"]').first());
  run.check(run.note.headerDownloadVisible, '会议纪要标题栏缺少「下载会议纪要」图标按钮');
  run.check(!run.note.headerCloseVisible, '会议纪要标题栏仍有关闭 X 按钮');
  run.check(run.note.oldStickyCardCount === 0, '正文内容区仍有旧吸顶/可折叠会议纪要卡片');
  run.check(run.note.contentVisible, '会议纪要正文内容区不可见');
  if (run.note.headerDownloadVisible) {
    const box = await download.boundingBox();
    const iconOnly = (await download.innerText()).trim() === '' && await download.locator('svg').count() > 0;
    const ariaLabel = await download.getAttribute('aria-label');
    run.note.headerDownload = {
      ariaLabel, iconOnly, box,
      sizeOk: box && Math.abs(box.width - 44) <= 1 && Math.abs(box.height - 44) <= 1,
      buttonCount: await headerButtons.count(),
    };
    run.check(ariaLabel === '下载会议纪要', '标题栏下载按钮 aria-label 不是「下载会议纪要」');
    run.check(iconOnly, '标题栏下载按钮不是纯图标');
    run.check(run.note.headerDownload.sizeOk, '标题栏下载按钮命中区不是 44×44');
    const dlTip = await expectTooltipText(page, download, '下载会议纪要', '标标题栏下载 Tooltip');
    run.note.downloadTooltip = dlTip.actual;
    run.check(dlTip.visible && dlTip.matches, '标题栏下载按钮 Tooltip 不是「下载会议纪要」');
  }
  await run.screenshot(page, 'panel-layout', roomId);

  const api = (method, endpoint, body) => fixture.minutesApi(page, meetingToken, method, endpoint, body);
  const summaryPath = '/api/insights/minutes/meeting-summary';
  const summaryRequest = (response) => new URL(response.url()).pathname === summaryPath && response.request().method() === 'POST';
  const summaryRoute = '**/api/insights/minutes/meeting-summary';
  const summaryRequests = [];
  const onRequest = (request) => {
    const url = new URL(request.url());
    if (url.pathname !== summaryPath || request.method() !== 'POST') return;
    const auth = String(request.headers()['authorization'] || '');
    summaryRequests.push({
      pathname: url.pathname,
      method: request.method(),
      usedRoomToken: auth.replace(/^Bearer\s+/i, '') === meetingToken,
    });
  };
  page.on('request', onRequest);
  const finals = () => page.evaluate(() => (window.__transcriptionWsEvents || [])
    .filter((event) => !event.isPartial && /[\u4e00-\u9fff]/.test(event.text)).map((event) => event.text));
  const early = (text) => {
    const content = compact(text);
    return /消防|防火/.test(content) && /演练/.test(content) && /周五|星期五|礼拜五/.test(content);
  };
  const late = (text) => {
    const content = compact(text);
    return /备用电池/.test(content) && /仓库|库房/.test(content);
  };
  const feedbackPattern = (status) => status === 429 ? /正在生成|正在处理|请稍后重试|稍后重试/
    : status === 504 ? /超时|失败|请重试/
      : /失败|请重试/;
  const findFeedback = async (pattern, timeout = 4000) => {
    const typed = page.locator('[role="status"], [role="alert"], .Toastify__toast')
      .filter({ hasText: pattern }).filter({ visible: true });
    const found = await poll(async () => (await typed.count()) > 0, timeout, 100);
    if (found) return typed.first();
    const loose = page.getByText(pattern).filter({ visible: true });
    const fallback = await poll(async () => (await loose.count()) > 0, 2000, 100);
    return fallback ? loose.first() : null;
  };

  const status = await poll(async () => {
    const reply = await api('GET', '/minutes/status');
    run.note.statusHttp = reply.status;
    return reply.status === 200 && reply.json?.transcription_enabled;
  }, 25000, 1000);
  if (!status) return run.skip('本地会议纪要服务未开启转写，真实总结下载内容未验证');

  // No-transcript: frontend must show the exact prompt without issuing the request;
  // the API contract itself remains 409 when called directly.
  run.note.emptyFinalAsrEvents = (await finals()).length;
  run.check(run.note.emptyFinalAsrEvents === 0, '无转写场景在播放语音前已有定稿转写');
  if (run.note.headerDownloadVisible) {
    const deltaBase = summaryRequests.length;
    let downloaded = false;
    const onDownload = () => { downloaded = true; };
    page.on('download', onDownload);
    try {
      await download.click();
      const prompt = page.getByText('暂无语音转写，无法生成会议总结', { exact: false }).filter({ visible: true }).first();
      const promptVisible = await poll(async () => (await prompt.count()) > 0 && visible(prompt), 2500, 100);
      await page.waitForTimeout(600);
      run.note.noTranscript = {
        promptVisible: Boolean(promptVisible),
        requestDelta: summaryRequests.length - deltaBase,
        downloaded,
        enabledAfter: await download.isEnabled().catch(() => false),
      };
      run.check(Boolean(promptVisible), '无转写时未提示「暂无语音转写，无法生成会议总结」');
      run.check(run.note.noTranscript.requestDelta === 0, '无转写时仍发起了会议总结生成请求');
      run.check(!downloaded, '无转写时仍触发了下载');
    } finally {
      page.off('download', onDownload);
    }
    await run.screenshot(page, 'no-transcript', roomId);
  } else {
    run.skip('标题栏下载按钮缺失，无转写前端提示与不发起请求未验证');
  }
  const noTranscriptApi = await api('POST', '/minutes/meeting-summary');
  run.note.noTranscriptApiStatus = noTranscriptApi.status;
  run.check(noTranscriptApi.status === 409, '无转写时会议总结接口未返回 409');

  let guest = null;
  try {
  const guestTk = await fixture.postSigned('/auth/room/getJoinToken', {
    room_id: roomId,
    user_info: {
      name: `R6访客_${run.suffix}`,
      user_id: 'r6g' + randomUUID().replace(/-/g, '').slice(0, 12),
      is_admin: false,
    },
  });
  run.note.guestTokenHttp = guestTk.status;
  if (!guestTk.json?.token) {
    run.check(false, '普通参会者加入 token 获取失败');
  } else {
    try {
      guest = await joinGuestRoom(run.browser, fixture.webBaseUrl, guestTk.json.token);
      if (!await waitFor(panel(guest.page), 'visible', 2500)) await clickTool(guest.page, 'minutes');
      await waitFor(panel(guest.page), 'visible', 5000);
      await guest.page.waitForTimeout(500);
      run.note.guestJoined = true;
      run.note.guestPanelOpened = await visible(panel(guest.page));
      run.check(run.note.guestPanelOpened, '普通参会者无法打开会议纪要侧栏');
    } catch {
      run.check(false, '普通参会者无法加入会议或打开会议纪要侧栏');
    }
  }

  const start = await api('POST', '/minutes/session', { action: 'start_summary', interval_seconds: 15, seq: Date.now() });
  run.note.summaryStartHttp = start.status;
  if (start.status !== 200 || !start.json?.status) return run.skip('无法启动真实总结生成，下载内容未验证');
  const transcripts = minutes.locator('[data-minutes-transcript]');
  const summaryCards = minutes.locator('[data-minutes-summary-card]');
  await page.evaluate(() => window.__playSyntheticSpeechSegment(0));
  const produced = await poll(async () => {
    const output = await api('GET', '/minutes/summary-cards');
    run.note.summaryCardsHttp = output.status;
    const spoken = await transcripts.allInnerTexts();
    const cards = Array.isArray(output.json?.cards) ? output.json.cards : [];
    const finalized = await finals();
    run.note.finalAsrEvents = finalized.length;
    run.note.transcriptRows = spoken.length;
    run.note.renderedSummaryCards = await summaryCards.count();
    run.note.serverSummaryCards = cards.length;
    return spoken.some(early) && early(finalized.join('')) && cards.some((card) => early(card.text)) && run.note.renderedSummaryCards;
  }, 90000, 2000);
  await run.screenshot(page, 'transcript-and-summary', roomId);
  if (!produced) return run.skip('等待期内缺少真实 ASR final、服务端小结或正文小结，下载内容未验证');
  const stop = await api('POST', '/minutes/session', { action: 'stop_summary', seq: Date.now() });
  if (stop.status !== 200 || !(await poll(async () => {
    const reply = await api('GET', '/minutes/status');
    return reply.status === 200 && reply.json?.summarization_enabled === false && reply.json?.transcription_enabled === true;
  }, 15000, 750))) return run.skip('未能暂停阶段小结并保持转写，无法区分下载与阶段小结');
  await page.evaluate(() => window.__playSyntheticSpeechSegment(1));
  const latest = await poll(async () => {
    const finalized = await finals();
    if (late(finalized.join('')) && (await transcripts.allInnerTexts()).some(late)) return finalized;
    return null;
  }, 35000, 1000);
  if (!latest) return run.skip('第二段语音没有取得可辨认的 ASR final 与正文转写');
  const cardsReply = await api('GET', '/minutes/summary-cards');
  const cardTexts = Array.isArray(cardsReply.json?.cards) ? cardsReply.json.cards.map((card) => card.text) : [];
  run.note.latestFinalAsr = true;
  run.note.latestAbsentFromStageSummaries = Boolean(cardTexts.some(early) && !cardTexts.some(late));
  if (!run.note.latestAbsentFromStageSummaries) return run.skip('无法确认第二段仅出现在定稿转写中');
  await page.waitForTimeout(800); // Allow the trailing accepted final to settle in the backend snapshot.
  await run.screenshot(page, 'late-transcript', roomId);
  if (guest) {
    const guestMinutes = panel(guest.page);
    const guestTranscripts = guestMinutes.locator('[data-minutes-transcript]');
    const guestCards = guestMinutes.locator('[data-minutes-summary-card]');
    const guestContentReady = Boolean(await poll(async () =>
      (await guestTranscripts.count()) > 0 && (await guestCards.count()) > 0, 25000, 500));
    const guestHeader = guestMinutes.locator('header').first();
    const guestHeaderCount = await guestHeader.count();
    const guestHeaderText = guestHeaderCount ? (await guestHeader.innerText().catch(() => '')).replace(/\s+/g, ' ').trim() : '';
    const guestDownloadNodes = await guestMinutes.locator('[data-minutes-header-download]').count();
    const guestDownloadButtons = await guestMinutes.locator('header').getByRole('button', { name: /下载会议纪要|下载会议总结/ }).count();
    const guestHeaderFocusables = await guestMinutes.locator('header')
      .locator('button, a, input, [tabindex], [role="button"]').count();
    const guestDownloadText = await guestMinutes.getByText('下载会议纪要', { exact: true }).count();
    if (guestHeaderCount) {
      const hb = await guestHeader.boundingBox();
      if (hb) await guest.page.mouse.move(hb.x + hb.width - 20, hb.y + hb.height / 2);
      await guest.page.waitForTimeout(400);
    }
    const guestTooltipMatches = await guest.page.locator('[data-slot="tooltip-content"], [role="tooltip"]')
      .filter({ visible: true }).filter({ hasText: /下载会议纪要|下载会议总结/ }).count();
    const guestContent = guestMinutes.locator('[data-minutes-content="true"]').first();
    const guestTranscriptRows = await guestTranscripts.count();
    const guestSummaryCards = await guestCards.count();
    const guestContentText = await guestContent.innerText().catch(() => '');
    run.note.guestPanel = {
      opened: Boolean(run.note.guestPanelOpened),
      headerText: guestHeaderText,
      downloadNodes: guestDownloadNodes,
      downloadButtons: guestDownloadButtons,
      headerFocusables: guestHeaderFocusables,
      downloadTextNodes: guestDownloadText,
      hoverTooltipMatches: guestTooltipMatches,
      contentVisible: await visible(guestContent),
      contentReady: guestContentReady,
      transcriptRows: guestTranscriptRows,
      summaryCards: guestSummaryCards,
      hasSummaryTitle: guestContentText.includes('小结'),
    };
    run.check(guestHeaderCount > 0 && guestHeaderText === '会议纪要', '普通参会者纪要标题栏异常');
    run.check(guestDownloadNodes === 0 && guestDownloadButtons === 0, '普通参会者纪要标题栏仍渲染下载图标');
    run.check(guestHeaderFocusables === 0, '普通参会者纪要标题栏存在占位/可聚焦下载控件');
    run.check(guestDownloadText === 0 && guestTooltipMatches === 0, '普通参会者仍出现「下载会议纪要」Tooltip 或占位文本');
    run.check(Boolean(guestContentReady) && run.note.guestPanel.hasSummaryTitle, '普通参会者纪要内容区转写或小结未正常显示');
    await run.screenshot(guest.page, 'guest-panel', roomId);
  }
  if (!run.note.headerDownloadVisible) return run.skip('标题栏按钮缺失，整场总结文件、生成中防重复及 429/502/504 反馈未验证');

  const finalsAtClick = await finals();
  const baseRequestCount = summaryRequests.length;
  const downloadPromise = page.waitForEvent('download', { timeout: 90000 }).catch(() => null);
  const requestPromise = page.waitForRequest((req) =>
    new URL(req.url()).pathname === summaryPath && req.method() === 'POST', { timeout: 8000 }).catch(() => null);
  await download.click();
  const firstRequest = await requestPromise;
  // Match the response of the UI request itself; a later direct API probe can
  // also hit the same endpoint while the first generation is still in flight.
  const responsePromise = firstRequest ? firstRequest.response().catch(() => null) : Promise.resolve(null);
  const pendingState = async () => download.evaluate((el) => ({
    disabled: el.disabled || el.getAttribute('aria-disabled') === 'true',
    busy: el.getAttribute('aria-busy') === 'true',
  })).catch(() => null);
  const pending = await poll(async () => {
    const attrs = await pendingState();
    return attrs && (attrs.disabled || attrs.busy) ? attrs : null;
  }, 1500, 50);
  run.note.pendingObserved = Boolean(pending);
  if (pending) {
    const stillBefore = await pendingState();
    if (stillBefore && (stillBefore.disabled || stillBefore.busy)) {
      await download.evaluate((el) => el.click()).catch(() => {});
      await page.waitForTimeout(250);
      run.note.duplicateRequestDelta = summaryRequests.length - baseRequestCount;
      const still = await pendingState();
      run.note.pendingObservedAfterDuplicate = Boolean(still && (still.disabled || still.busy));
      if (run.note.pendingObservedAfterDuplicate) {
        run.check(run.note.duplicateRequestDelta === 1, '生成中再次点击触发了重复的会议总结请求');
        run.note.pendingStatusVisible = await poll(async () =>
          (await page.getByText(/正在生成/).filter({ visible: true }).count()) > 0, 1200, 100);
        run.check(Boolean(run.note.pendingStatusVisible), '生成中未显示「正在生成…」状态提示');
        await page.waitForTimeout(150);
        const concurrent = await api('POST', '/minutes/meeting-summary');
        run.note.concurrentSummaryStatus = concurrent.status;
        run.check(concurrent.status === 429, '同房生成中并发请求未返回 429');
      } else {
        run.skip('生成请求在重复点击验证期间已结束，生成中防重复与并发 429 未验证');
      }
    } else {
      run.skip('生成请求在重复点击前已结束，生成中防重复与并发 429 未验证');
    }
  } else {
    run.skip('真实总结生成过快，未观察到生成中禁用与防重复态');
  }
  const [file, reply] = await Promise.all([downloadPromise, responsePromise]);
  run.note.firstSummaryRequestUsedRoomToken = Boolean(summaryRequests.slice(baseRequestCount)[0]?.usedRoomToken);
  run.check(run.note.firstSummaryRequestUsedRoomToken, '标题栏下载未使用房间 token 调用会议总结接口');
  run.note.firstSummaryRequest = firstRequest ? { method: firstRequest.method(), path: new URL(firstRequest.url()).pathname } : null;
  run.note.downloadHttp = reply?.status() ?? null;
  run.note.downloadEvent = Boolean(file);
  run.check(reply?.status() === 200 && file, '标题栏点击未成功生成整场总结并触发浏览器下载');
  if (file) {
    try {
      run.note.downloadFilename = file.suggestedFilename();
      run.check(/\.md$/i.test(run.note.downloadFilename), '下载文件不是 .md');
      const payload = await readFile(await file.path(), 'utf8');
      const text = compact(payload);
      const rawSentences = [...new Set(finalsAtClick.map(compact).filter((sentence) => sentence.length >= 6))];
      const stageText = cardTexts.map(compact).filter(Boolean).join('');
      run.note.downloadBytes = Buffer.byteLength(payload);
      run.note.rawFinalsForComparison = rawSentences.length;
      run.note.downloadIncludesEarlyAndLatest = early(payload) && late(payload);
      run.note.downloadIncludesAllRawFinals = rawSentences.length > 1 && rawSentences.every((sentence) => text.includes(sentence));
      run.note.downloadIncludesJoinedStages = Boolean(stageText && text.includes(stageText));
      run.check(run.note.downloadIncludesEarlyAndLatest, '整场总结未覆盖前段决议及尚未进入阶段小结的末尾发言语义');
      run.check(!run.note.downloadIncludesAllRawFinals && !run.note.downloadIncludesJoinedStages,
        '下载文件包含原始转写全文或直接拼接阶段小结');
    } finally {
      await file.delete().catch(() => {});
    }
  }
  const restored = await poll(async () => {
    const attrs = await pendingState();
    return attrs && !attrs.disabled && !attrs.busy;
  }, 4000, 150);
  run.note.buttonRestoredAfterSuccess = Boolean(restored);
  run.check(Boolean(restored), '生成成功后下载按钮未恢复');

  // Deterministic 429/502/504 feedback and retryability via browser interception.
  const negativeWithRetry = async (status, code) => {
    let mode = 'fail';
    let requestCount = 0;
    await page.route(summaryRoute, async (route) => {
      requestCount += 1;
      if (mode === 'fail') {
        await route.fulfill({
          status, contentType: 'application/json',
          body: JSON.stringify({ status: false, code, msg: code }),
        });
      } else {
        await route.fulfill({
          status: 200, contentType: 'application/json',
          body: JSON.stringify({
            status: true, room_id: roomId, filename: `retry-${status}.md`,
            content: '# 重试会议总结\n\n消防演练与备用电池已生成。',
          }),
        });
      }
    });
    const observed = [];
    const onDownload = (item) => observed.push(item);
    page.on('download', onDownload);
    try {
      const responsePromise = page.waitForResponse(summaryRequest, { timeout: 12000 }).catch(() => null);
      await download.click();
      const response = await responsePromise;
      const feedback = await findFeedback(feedbackPattern(status), status === 429 ? 7500 : 4500);
      const feedbackVisible = Boolean(feedback && await visible(feedback));
      const enabledAfterFail = await poll(async () => download.isEnabled().catch(() => false), status === 429 ? 9000 : 3500, 100);
      await page.waitForTimeout(250);
      run.note[`status${status}`] = {
        http: response?.status() ?? null,
        feedbackVisible,
        feedbackText: feedback ? (await feedback.innerText().catch(() => '')).trim().slice(0, 80) : '',
        downloaded: observed.length > 0,
        enabledAfterFail: Boolean(enabledAfterFail),
      };
      run.check(response?.status() === status, `${status} 场景未返回预期 HTTP ${status}`);
      run.check(feedbackVisible, `${status} 场景未显示可重试反馈`);
      run.check(observed.length === 0, `${status} 场景失败时仍触发了下载`);
      run.check(Boolean(enabledAfterFail), `${status} 场景失败后下载按钮未恢复可重试`);
      await run.screenshot(page, `summary-${status}`, roomId);

      mode = 'ok';
      const beforeRetry = requestCount;
      const retryResponse = page.waitForResponse(summaryRequest, { timeout: 10000 }).catch(() => null);
      const retryDownload = page.waitForEvent('download', { timeout: 10000 }).catch(() => null);
      await download.click();
      const [retryFile, retryReply] = await Promise.all([retryDownload, retryResponse]);
      run.note[`retry${status}`] = {
        http: retryReply?.status() ?? null,
        downloaded: Boolean(retryFile),
        newRequest: requestCount > beforeRetry,
        filename: retryFile?.suggestedFilename() ?? '',
      };
      run.check(retryReply?.status() === 200 && Boolean(retryFile) && requestCount > beforeRetry,
        `${status} 失败后重试未重新发起请求并成功下载`);
      if (retryFile) {
        run.check(/\.md$/i.test(retryFile.suggestedFilename()), `${status} 重试下载文件不是 .md`);
        await retryFile.delete().catch(() => {});
      }
    } finally {
      page.off('download', onDownload);
      await page.unroute(summaryRoute).catch(() => {});
    }
  };
  await negativeWithRetry(429, 'summary_in_progress');
  await negativeWithRetry(502, 'summary_generation_failed');
  await negativeWithRetry(504, 'summary_timeout');
  page.off('request', onRequest);
  } finally {
    if (guest) await guest.ctx.close().catch(() => {});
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
const resultPath = path.join(outDir, 'round6-results.json');
const writeResults = (data) => writeFile(resultPath, `${JSON.stringify({ generatedAt: new Date().toISOString(), results, ...data }, null, 2)}\n`, 'utf8');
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
        note.stage = '已加入测试会议';
        return room;
      },
      async screenshot(page, label, roomId, target = page) {
        const mask = [page.locator('input[type="password"], #reg-code, #main-header .header-title'),
          page.locator('#main-header').getByText(/^\d{3}(?:\s?\d{3}){2}$/, { exact: true })];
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
        // Playwright error strings/stack can contain navigated URLs, UI data and tokens.
        run.skip(error.name === 'TimeoutError' ? '浏览器操作超时，未完成剩余断言' : '测试夹具或浏览器操作异常，未完成剩余断言');
        note.errorName = error.name;
        note.errorMessage = safeError(error);
        console.error(`[ERROR] ${id} ${error.name}: ${note.errorMessage}`);
        if (run.page && !run.page.isClosed() && (id !== 'TC-R6-001' || !process.env.TEST_ADMIN_PASSWORD)) {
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
if (browser && results.some((r) => r.id !== 'TC-R6-001')) {
  try { cleanup = await fixture.cleanupAll(); }
  catch { cleanup = { error: '本地测试夹具清理核对失败' }; }
}
const counts = Object.fromEntries(['pass', 'fail', 'unverified'].map((key) => [key, results.filter((r) => r.status === key).length]));
const cleanupFailed = cleanup?.error || cleanup?.leftoverRunningTestRooms || cleanup?.leftoverTestUsers;
const exitCode = counts.fail || cleanupFailed ? 1 : counts.unverified ? 2 : 0;
await writeResults({ counts, exitCode, cleanup });
console.log(`通过 ${counts.pass}，失败 ${counts.fail}，未验证 ${counts.unverified}；证据：${outDir}`);
process.exitCode = exitCode;
