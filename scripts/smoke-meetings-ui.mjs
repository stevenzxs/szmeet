import { execFileSync } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from './render-dev-config.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.PLAYWRIGHT_BROWSERS_PATH = '0';

const baseUrl = process.env.PNM_BASE_URL || 'http://localhost:18080';
const suffix = Date.now().toString(36);
const adminUser = `p3admin_${suffix}`.slice(0, 30);
const mainTitle = `P3 产品评审会 ${suffix}`;
const cancelTitle = `P3 待取消会议 ${suffix}`;
const password = 'Password123!';
const evidenceDir = path.join(rootDir, 'docs/operations/evidence');

const EXPECTED_TOOLBAR = [
  'mic',
  'webcam',
  'screenshare',
  'invite',
  'participants',
  'chat',
  'layout',
  'whiteboard',
  'polls',
  'minutes',
  'leave',
];

function dockerCompose(args, input) {
  try {
    return execFileSync(
      'docker',
      ['compose', '-f', 'deploy/dev/compose.yaml', '--env-file', 'deploy/dev/.env', ...args],
      { cwd: rootDir, stdio: ['pipe', 'pipe', 'pipe'], input },
    );
  } catch (err) {
    console.error('[docker compose stderr]', err.stderr?.toString());
    throw err;
  }
}

function promoteToAdmin(env, username) {
  const sql = `UPDATE pnm_product_users SET role='admin' WHERE username='${username.replace(/[^a-z0-9_]/g, '')}'`;
  dockerCompose([
    'exec', '-T', 'db',
    'mariadb', '-uroot', `-p${env.MARIADB_ROOT_PASSWORD}`, 'plugnmeet', '-e', sql,
  ]);
}

export async function registerViaUi(page, username, email, userPassword = password) {
  await page.goto(`${baseUrl}/portal.html#/register`, { waitUntil: 'domcontentloaded' });
  // #reg-username only mounts after the bootstrap-status probe leaves 'checking'.
  await page.locator('#reg-username').waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('#reg-username').fill(username);
  await page.locator('#reg-password').fill(userPassword);
  await page.locator('#reg-confirm').fill(userPassword);
  await page.locator('#reg-email').fill(email);
  if ((await page.locator('#reg-code').count()) === 0) {
    await page.getByRole('button', { name: '创建管理员账户', exact: true }).click();
    await page.waitForURL(/#\/home/, { timeout: 15000 });
    return 'first-admin';
  }
  await page.getByRole('button', { name: '发送验证码' }).click();
  const hint = page.locator('text=开发模式验证码：');
  await hint.waitFor({ state: 'visible', timeout: 15000 });
  const code = (await hint.innerText()).replace('开发模式验证码：', '').trim();
  await page.locator('#reg-code').fill(code);
  await page.getByRole('button', { name: '注册', exact: true }).click();
  await page.waitForURL(/#\/home/, { timeout: 15000 });
  return 'user';
}

async function scheduleMeeting(page, title, withPassword = false) {
  await page.getByRole('button', { name: '预定会议', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: '预定会议' });
  await dialog.waitFor({ state: 'visible', timeout: 10000 });
  await dialog.locator('#sch-title').fill(title);
  await dialog.locator('#sch-nick').fill('主持人');
  if (withPassword) {
    await dialog.getByRole('checkbox', { name: '入会密码' }).check();
    await dialog.locator('#sch-pwd').fill('Room@2026');
  }
  await dialog.getByRole('button', { name: '预定', exact: true }).click();
  await dialog.waitFor({ state: 'hidden', timeout: 15000 });
}

async function waitPanelSettled(page, selector) {
  await page.locator(selector).waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForFunction(
    (sel) => {
      const el = document.querySelector(sel);
      if (!el || el.hasAttribute('data-enter')) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.right <= window.innerWidth + 1 && r.left >= 0;
    },
    selector,
    { timeout: 5000 },
  );
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const require = createRequire(path.join(rootDir, 'tools/e2e/package.json'));
  const { chromium } = require('playwright');
  const envText = await readFile(path.join(rootDir, 'deploy/dev/.env'), 'utf8');
  const env = parseEnv(envText);
  await mkdir(evidenceDir, { recursive: true });

  const browser = await chromium.launch({
    headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });

  try {
    const ctx = await browser.newContext({
      permissions: ['microphone', 'camera', 'clipboard-read', 'clipboard-write'],
      viewport: { width: 1440, height: 900 },
      locale: 'zh-CN',
      acceptDownloads: true,
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('[p3 pageerror]', e.message));
    page.on('console', (m) => { if (m.type() === 'error') console.error('[p3 console]', m.text()); });
    page.on('response', (r) => { if (r.status() >= 400) console.error('[p3 http]', r.status(), r.url()); });

    // 1. Register first user (admin) and schedule a password-protected meeting via dialog.
    await registerViaUi(page, adminUser, `${adminUser}@example.com`);
    promoteToAdmin(env, adminUser);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: '我的会议' }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: '预定会议', exact: true }).first().click();
    const dialog = page.getByRole('dialog', { name: '预定会议' });
    await dialog.waitFor({ state: 'visible', timeout: 10000 });
    await page.screenshot({ path: path.join(evidenceDir, 'p3-schedule-dialog-light.png') });
    await dialog.locator('#sch-title').fill(mainTitle);
    await dialog.locator('#sch-nick').fill('主持人');
    await dialog.getByRole('checkbox', { name: '入会密码' }).check();
    await dialog.locator('#sch-pwd').fill('Room@2026');
    await dialog.getByRole('button', { name: '预定', exact: true }).click();
    await dialog.waitFor({ state: 'hidden', timeout: 15000 });
    const scheduledCard = page.locator('[data-meeting-card]', { hasText: mainTitle }).first();
    await scheduledCard.waitFor({ state: 'visible', timeout: 15000 });
    await page.screenshot({ path: path.join(evidenceDir, 'p3-home-scheduled-light.png') });

    const roomIdText = await scheduledCard.locator('p', { hasText: '会议号' }).innerText();
    const roomId = roomIdText.match(/会议号\s*([\d\s]{9,})/)?.[1]?.replace(/\s/g, '');
    if (!roomId) throw new Error(`could not parse room id from: ${roomIdText}`);

    // Schedule a second meeting to delete from admin scheduled page.
    await scheduleMeeting(page, cancelTitle);
    await page.locator('[data-meeting-card]', { hasText: cancelTitle }).first().waitFor({ timeout: 15000 });

    // 2. Enter the scheduled meeting from home, verify toolbar order & panels.
    await scheduledCard.getByRole('button', { name: '进入会议', exact: true }).click();
    await page.waitForURL(/\?access_token=/, { timeout: 20000 });
    const enableBtn = page.getByRole('button', { name: /Enable Microphone and Camera|启用麦克风和摄像头/i });
    await enableBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    if (await enableBtn.isVisible()) {
      await enableBtn.click();
    }
    await page.getByRole('button', { name: /^Join$|^加入$/ }).click({ timeout: 30000 });
    await page.locator('#main-footer [data-toolbar-key="mic"]').waitFor({ state: 'visible', timeout: 30000 });

    const keys = await page.locator('#main-footer [data-toolbar-key]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-toolbar-key')).filter((k) => k && k !== 'more'),
    );
    if (JSON.stringify(keys) !== JSON.stringify(EXPECTED_TOOLBAR)) {
      throw new Error(`toolbar order mismatch: got ${JSON.stringify(keys)}`);
    }
    const participantsLabel = await page.locator('#main-footer [data-toolbar-key="participants"]').innerText();
    if (!/成员\(1\)/.test(participantsLabel)) {
      throw new Error(`expected 成员(1), got: ${participantsLabel}`);
    }
    await page.screenshot({ path: path.join(evidenceDir, 'p3-room-toolbar-light.png') });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForFunction(() => {
        const footer = document.querySelector('#main-footer');
        const inner = footer?.querySelector('.footer-inner');
        if (!footer || !inner) return false;
        const bounds = footer.getBoundingClientRect();
        return Math.abs(bounds.bottom - window.innerHeight) <= 2 && inner.clientWidth > 0;
      });
      const reachability = await page.locator('.footer-inner').evaluate((rail) => {
        const leave = rail.querySelector('[data-toolbar-key="leave"]');
        if (!leave) return { found: false };
        rail.scrollLeft = rail.scrollWidth;
        const item = leave.getBoundingClientRect();
        const bounds = rail.getBoundingClientRect();
        return {
          found: true,
          visible: item.right <= bounds.right + 1 && item.left >= bounds.left - 1,
          scrollable: rail.scrollWidth > rail.clientWidth,
        };
      });
      if (!reachability.found || (width < 500 && (!reachability.scrollable || !reachability.visible))) {
        throw new Error(`toolbar leave action is unreachable at ${width}px: ${JSON.stringify(reachability)}`);
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // Invite dialog: large room id + copy.
    await page.locator('#main-footer [data-toolbar-key="invite"]').click();
    const inviteDialog = page.getByRole('dialog', { name: '邀请参加会议' });
    await inviteDialog.getByRole('button', { name: '复制完整邀请信息' }).waitFor({ state: 'visible', timeout: 10000 });
    const formattedId = roomId.replace(/(\d{3})(?=\d)/g, '$1 ');
    await inviteDialog.getByText(formattedId, { exact: true }).waitFor({ timeout: 10000 });
    await inviteDialog.getByRole('button', { name: '复制', exact: true }).first().click();
    const clipRoom = await page.evaluate(() => navigator.clipboard.readText());
    if (clipRoom.trim() !== roomId) throw new Error(`clipboard room id mismatch: ${clipRoom}`);
    await page.screenshot({ path: path.join(evidenceDir, 'p3-invite-light.png') });
    await inviteDialog.getByRole('button', { name: '关闭', exact: true }).click();
    await inviteDialog.getByRole('button', { name: '复制完整邀请信息' }).waitFor({ state: 'hidden', timeout: 10000 });

    // Chat docks left and participants dock right simultaneously.
    const setToolbarPanel = async (key, open) => {
      const item = page.locator(`#main-footer [data-toolbar-key="${key}"]`);
      const isOpen = (await item.getAttribute('data-active')) === 'true';
      if (isOpen !== open) await item.click();
    };
    await setToolbarPanel('chat', true);
    await setToolbarPanel('participants', true);
    await waitPanelSettled(page, '.chat-panel');
    await waitPanelSettled(page, '.participants-panel');
    await page.screenshot({ path: path.join(evidenceDir, 'p3-chat-participants-light.png') });
    await setToolbarPanel('chat', false);
    await setToolbarPanel('participants', false);
    await page.locator('.chat-panel').waitFor({ state: 'hidden', timeout: 10000 });
    await page.locator('.participants-panel').waitFor({ state: 'hidden', timeout: 10000 });

    // Layout menu: switch speaker-first then sidebar thumbnails.
    await page.locator('#main-footer [data-toolbar-key="layout"]').click();
    await page.getByRole('menuitem', { name: /演讲者优先/ }).click();
    await page.locator('#main-footer [data-toolbar-key="layout"]').click();
    await page.getByRole('menuitem', { name: /缩略图侧栏/ }).click();
    await page.keyboard.press('Escape');

    // Minutes panel (right docked) + dark theme.
    await page.locator('#main-footer [data-toolbar-key="minutes"]').click();
    await waitPanelSettled(page, '.minutes-panel');
    await page.locator('.minutes-panel').getByRole('heading', { name: '会议概览' }).waitFor({ timeout: 10000 });
    await page.locator('.minutes-panel').getByText('未开启 AI 会议纪要服务', { exact: true }).waitFor({ timeout: 10000 });
    await page.screenshot({ path: path.join(evidenceDir, 'p3-room-minutes-light.png') });
    const minutesGeometry = await page.locator('.minutes-panel').evaluate((panel) => {
      const scroll = panel.querySelector('.overflow-y-auto');
      const footer = panel.lastElementChild;
      const pr = panel.getBoundingClientRect();
      const fr = footer.getBoundingClientRect();
      return {
        panelBottom: pr.bottom,
        footerBottom: fr.bottom,
        footerTop: fr.top,
        scrollHeight: scroll?.scrollHeight ?? 0,
        clientHeight: scroll?.clientHeight ?? 0,
      };
    });
    // The 450px minutes drawer keeps an 18px bottom inset around the pinned AI assistant bar.
    if (Math.abs(minutesGeometry.footerBottom - minutesGeometry.panelBottom) > 20) {
      throw new Error(`minutes assistant footer is not pinned to panel bottom: ${JSON.stringify(minutesGeometry)}`);
    }

    await page.locator('#main-header button[aria-label="切换主题"]').click();
    await page.waitForFunction(() => document.body.classList.contains('dark'), null, { timeout: 10000 });
    await page.screenshot({ path: path.join(evidenceDir, 'p3-room-minutes-dark.png') });
    await page.locator('.minutes-panel').getByRole('button', { name: '关闭会议纪要' }).click();
    await page.locator('.minutes-panel').waitFor({ state: 'hidden', timeout: 10000 });
    await page.screenshot({ path: path.join(evidenceDir, 'p3-room-toolbar-dark.png') });

    // Leave meeting (host chooses "leave only", not end for everyone).
    await page.locator('#main-footer [data-toolbar-key="leave"]').click();
    await page.locator('label[for="leave-meeting-option"]').click();
    await page.getByRole('button', { name: '离开会议', exact: true }).last().click();
    await page.waitForURL(/\/(portal\.html)?(#\/home)?$/, { timeout: 30000 }).catch(async () => {
      await page.goto(`${baseUrl}/portal.html#/home`, { waitUntil: 'domcontentloaded' });
    });

    // 3. Admin scheduled page: copy link, delete second meeting with confirmation.
    if (!page.url().includes('/portal.html')) {
      await page.goto(`${baseUrl}/portal.html#/home`, { waitUntil: 'domcontentloaded' });
    }
    await page.getByRole('heading', { name: '我的会议' }).waitFor({ timeout: 15000 });
    await page.evaluate(() => { window.location.hash = '#/admin/scheduled'; });
    await page.waitForURL(/#\/admin\/scheduled/, { timeout: 10000 });
    await page.getByRole('heading', { name: '会议预定' }).waitFor({ timeout: 15000 });
    // The primary room was ended by the leave-flow above, so the admin
    // scheduled list should contain the still-scheduled cancellation fixture.
    const adminCard = page.locator('[data-meeting-card]', { hasText: cancelTitle }).first();
    await adminCard.waitFor({ state: 'visible', timeout: 15000 });
    await adminCard.getByRole('button', { name: '复制链接', exact: true }).click();
    const clipLink = await page.evaluate(() => navigator.clipboard.readText());
    if (!clipLink.includes('#/join/')) throw new Error(`unexpected meeting link: ${clipLink}`);
    await page.screenshot({ path: path.join(evidenceDir, 'p3-admin-scheduled-light.png') });

    const deleteCard = page.locator('[data-meeting-card]', { hasText: cancelTitle }).first();
    await deleteCard.getByRole('button', { name: '取消', exact: true }).click();
    await page.getByRole('button', { name: '确认删除', exact: true }).click();
    await deleteCard.waitFor({ state: 'hidden', timeout: 15000 });

    // 4. Admin history: no download button without recording; seeded recording enables real download.
    await page.evaluate(() => { window.location.hash = '#/admin/history'; });
    await page.waitForURL(/#\/admin\/history/, { timeout: 10000 });
    await page.getByRole('heading', { name: '会议历史' }).waitFor({ timeout: 15000 });
    const historyRow = page.locator('tr', { hasText: mainTitle });
    await historyRow.waitFor({ state: 'visible', timeout: 15000 });
    await historyRow.getByText('无录制', { exact: true }).waitFor({ timeout: 10000 });
    if (await historyRow.getByRole('button', { name: '下载会议录制' }).count() !== 0) {
      throw new Error('download recording button must not render without a published recording');
    }
    await page.screenshot({ path: path.join(evidenceDir, 'p3-admin-history-no-recording.png') });

    const recordId = `rec-e2e-${suffix}`;
    const relPath = `e2e/${roomId}.mp4`;
    const payload = `p3-e2e-recording-${roomId}`;
    dockerCompose([
      'exec', '-T', 'plugnmeet-api', 'sh', '-c',
      `mkdir -p /app/recording_files/e2e && printf '%s' '${payload}' > /app/recording_files/${relPath}`,
    ]);
    const safeRoom = roomId.replace(/[^0-9]/g, '');
    dockerCompose([
      'exec', '-T', 'db',
      'mariadb', '-uroot', `-p${env.MARIADB_ROOT_PASSWORD}`, 'plugnmeet', '-e',
      `INSERT INTO pnm_recordings (record_id, room_id, room_sid, recorder_id, file_path, size, published, creation_time) SELECT '${recordId}', ri.\`roomId\`, ri.sid, 'recorder-e2e', '${relPath}', ${payload.length}, 1, ${Math.floor(Date.now() / 1000)} FROM pnm_room_info ri WHERE ri.\`roomId\` = '${safeRoom}' ORDER BY ri.id DESC LIMIT 1`,
    ]);

    await page.reload({ waitUntil: 'domcontentloaded' });
    const recordedRow = page.locator('tr', { hasText: mainTitle });
    await recordedRow.getByText('已录制', { exact: true }).waitFor({ timeout: 15000 });
    const downloadBtn = recordedRow.getByRole('button', { name: '下载会议录制' });
    await downloadBtn.waitFor({ state: 'visible', timeout: 10000 });
    await page.screenshot({ path: path.join(evidenceDir, 'p3-admin-history-with-recording.png') });

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 20000 }),
      downloadBtn.click(),
    ]);
    const downloadPath = await download.path();
    const downloadedContent = await readFile(downloadPath, 'utf8');
    if (downloadedContent !== payload) {
      throw new Error(`downloaded recording content mismatch: ${downloadedContent}`);
    }

    // Verify cancelled meeting cannot be joined via API (400).
    const cancelCheck = await page.evaluate(async () => {
      const token = sessionStorage.getItem('pnm_session') || localStorage.getItem('pnm_session');
      const list = await fetch('/api/v1/meetings/history', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());
      const cancelled = (list.meetings || []).find((m) => m.title.startsWith('P3 待取消会议') && m.status === 'cancelled');
      if (!cancelled) return { found: false };
      const join = await fetch('/api/v1/meetings/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ room_id: cancelled.room_id }),
      });
      return { found: true, status: cancelled.status, joinStatus: join.status };
    });
    if (!cancelCheck.found || cancelCheck.status !== 'cancelled' || cancelCheck.joinStatus !== 400) {
      throw new Error(`cancelled meeting verification failed: ${JSON.stringify(cancelCheck)}`);
    }

    console.log('MEETINGS UI SMOKE PASS: schedule -> room toolbar/invite/layout/minutes/themes -> admin scheduled/history -> recording download -> cancel rejected');
  } catch (err) {
    const pages = browser.contexts().flatMap((c) => c.pages());
    for (let i = 0; i < pages.length; i++) {
      console.error(`[p3 debug ${i}] url=${pages[i].url()} text=${(await pages[i].locator('body').innerText().catch(() => '')).slice(0, 600)}`);
      await pages[i].screenshot({ path: path.join(evidenceDir, `p3-debug-${i}.png`) }).catch(() => {});
    }
    throw err;
  } finally {
    await browser.close();
  }
}
