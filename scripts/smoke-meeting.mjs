import { createHmac, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from './render-dev-config.mjs';
import { readFile } from 'node:fs/promises';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.PLAYWRIGHT_BROWSERS_PATH = '0';
const require = createRequire(path.join(rootDir, 'tools/e2e/package.json'));
const { chromium } = require('playwright');

async function postSigned(baseUrl, apiKey, secret, pathname, payload) {
  const body = JSON.stringify(payload);
  const signature = createHmac('sha256', secret).update(body).digest('hex');
  const res = await fetch(`${baseUrl}${pathname}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'API-KEY': apiKey,
      'HASH-SIGNATURE': signature,
    },
    body,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { throw new Error(`${pathname} HTTP ${res.status}: ${text}`); }
  if (!res.ok || json.status === false) {
    throw new Error(`${pathname} failed: HTTP ${res.status} ${JSON.stringify(json)}`);
  }
  return json;
}

export async function createRoomAndTokens(baseUrl, apiKey, secret) {
  const roomId = `p0-${randomUUID().slice(0, 8)}`;
  await postSigned(baseUrl, apiKey, secret, '/auth/room/create', {
    room_id: roomId,
    metadata: {
      room_title: 'P0 Smoke Room',
      is_recording: false,
      room_features: {
        allow_webcams: true,
        allow_screen_share: true,
        allow_view_other_webcams: true,
        allow_view_other_users_list: true,
      },
    },
  });
  const host = await postSigned(baseUrl, apiKey, secret, '/auth/room/getJoinToken', {
    room_id: roomId,
    user_info: { name: 'Host', user_id: 'host-1', is_admin: true },
  });
  const guest = await postSigned(baseUrl, apiKey, secret, '/auth/room/getJoinToken', {
    room_id: roomId,
    user_info: { name: 'Guest', user_id: 'guest-1', is_admin: false },
  });
  const hostToken = host.token || host.join_token;
  const guestToken = guest.token || guest.join_token;
  if (!hostToken || !guestToken) throw new Error('Missing join token in API response');
  return { roomId, hostToken, guestToken };
}

async function waitForParticipantCount(page, count) {
  await page.waitForFunction((expected) => {
    const badge = document.querySelector('button.participants .unseen-message-count')?.textContent?.trim();
    if (badge === String(expected)) return true;
    const panelHeader = Array.from(document.querySelectorAll('div,span,h2,h3,h4,p'))
      .some((el) => el.children.length === 0 && el.textContent?.trim() === `Participants (${expected})`);
    return panelHeader;
  }, count, { timeout: 30000 });
}

async function waitForServer(baseUrl, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/healthCheck`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`Server at ${baseUrl} did not become healthy within ${timeoutMs}ms`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const envPath = path.join(rootDir, 'deploy/dev/.env');
  const examplePath = path.join(rootDir, 'deploy/dev/.env.example');
  const env = {
    ...parseEnv(await readFile(examplePath, 'utf8')),
    ...(await readFile(envPath, 'utf8').then(parseEnv).catch(() => ({}))),
  };
  const baseUrl = process.env.PNM_BASE_URL || 'http://localhost:18080';
  await waitForServer(baseUrl);
  const { roomId, hostToken, guestToken } = await createRoomAndTokens(
    baseUrl,
    env.PNM_API_KEY,
    env.PNM_API_SECRET,
  );
  console.log(`Created room ${roomId}; launching two browser contexts...`);

  const browser = await chromium.launch({
    headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  try {
    const hostCtx = await browser.newContext({ permissions: ['microphone', 'camera'], viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    const guestCtx = await browser.newContext({ permissions: ['microphone', 'camera'], viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();
    hostPage.on('pageerror', (e) => console.error('[host pageerror]', e.message));
    guestPage.on('pageerror', (e) => console.error('[guest pageerror]', e.message));
    hostPage.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.error('[host console]', m.text()); });
    guestPage.on('console', (m) => { if (m.type() === 'error') console.error('[guest console]', m.text()); });

    await hostPage.goto(`${baseUrl}/?access_token=${encodeURIComponent(hostToken)}`, { waitUntil: 'domcontentloaded' });
    await guestPage.goto(`${baseUrl}/?access_token=${encodeURIComponent(guestToken)}`, { waitUntil: 'domcontentloaded' });

    await hostPage.getByRole('button', { name: /Enable Microphone and Camera/i }).click({ timeout: 30000 });
    await guestPage.getByRole('button', { name: /Enable Microphone and Camera/i }).click({ timeout: 30000 });
    await hostPage.getByRole('button', { name: /^Join$/ }).click({ timeout: 30000 });
    await guestPage.getByRole('button', { name: /^Join$/ }).click({ timeout: 30000 });

    await hostPage.locator('button.participants:visible').first().waitFor({ state: 'visible', timeout: 60000 });
    await guestPage.locator('button.participants:visible').first().waitFor({ state: 'visible', timeout: 60000 });
    await waitForParticipantCount(hostPage, 2);
    await waitForParticipantCount(guestPage, 2);

    const guestMic = guestPage.locator('button[aria-label*="microphone" i]:visible').first();
    const beforeLabel = await guestMic.getAttribute('aria-label');
    await guestMic.click();
    await guestPage.waitForFunction((prev) => {
      const els = Array.from(document.querySelectorAll('button[aria-label*="microphone" i]'))
        .filter((el) => el.offsetParent !== null);
      return els.length > 0 && els[0].getAttribute('aria-label') !== prev;
    }, beforeLabel, { timeout: 15000 });

    const evidenceDir = path.join(rootDir, 'docs/operations/evidence');
    await mkdir(evidenceDir, { recursive: true });
    await hostPage.screenshot({ path: path.join(evidenceDir, 'p0-two-participants.png'), fullPage: false });

    await guestCtx.close();
    await waitForParticipantCount(hostPage, 1);
    console.log('SMOKE PASS: 2 participants joined, media toggled, leave propagated');
  } catch (err) {
    const evidenceDir = path.join(rootDir, 'docs/operations/evidence');
    await mkdir(evidenceDir, { recursive: true });
    const pages = browser.contexts().flatMap((c) => c.pages());
    for (let i = 0; i < pages.length; i++) {
      console.error(`[debug page ${i}] url=${pages[i].url()} text=${(await pages[i].locator('body').innerText().catch(() => '')).slice(0, 400)}`);
      await pages[i].screenshot({ path: path.join(evidenceDir, `p0-debug-page-${i}.png`) }).catch(() => {});
    }
    throw err;
  } finally {
    await browser.close();
  }
}
