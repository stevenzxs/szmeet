import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baseUrl = process.env.PNM_BASE_URL || 'http://localhost:18080';
const suffix = Date.now().toString(36);

async function api(method, pathname, { token, body } = {}) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function waitForHealth(timeoutMs = 120000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/healthCheck`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error('server did not become healthy');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  await waitForHealth();

  const unauth = await api('GET', '/api/v1/auth/me');
  if (unauth.status !== 401) throw new Error(`expected 401 without token, got ${unauth.status}`);

  const email = `p2admin_${suffix}@example.com`;
  const username = `p2admin_${suffix}`;
  const password = 'Password123!';

  const codeRes = await api('POST', '/api/v1/auth/email-code', { body: { email } });
  if (codeRes.status !== 200 || !codeRes.json.dev_code) {
    throw new Error(`email-code failed: ${codeRes.status} ${JSON.stringify(codeRes.json)}`);
  }
  const reg = await api('POST', '/api/v1/auth/register', {
    body: { username, password, email, email_code: codeRes.json.dev_code },
  });
  if (reg.status !== 200 || reg.json.status !== true || !reg.json.token) {
    throw new Error(`register failed: ${reg.status} ${JSON.stringify(reg.json)}`);
  }
  const token = reg.json.token;

  const badLogin = await api('POST', '/api/v1/auth/login', { body: { username, password: 'wrong-password' } });
  if (badLogin.status !== 401) throw new Error(`expected 401 on bad login, got ${badLogin.status}`);

  const login = await api('POST', '/api/v1/auth/login', { body: { username, password } });
  if (login.status !== 200 || login.json.user?.username !== username) {
    throw new Error(`login failed: ${login.status} ${JSON.stringify(login.json)}`);
  }

  const me = await api('GET', '/api/v1/auth/me', { token });
  if (me.status !== 200 || me.json.user?.username !== username) {
    throw new Error(`me failed: ${me.status} ${JSON.stringify(me.json)}`);
  }

  const quick = await api('POST', '/api/v1/meetings/quick', { token, body: { title: 'P2 Auth Smoke' } });
  if (quick.status !== 200 || !quick.json.room_id || !quick.json.token) {
    throw new Error(`quick meeting failed: ${quick.status} ${JSON.stringify(quick.json)}`);
  }

  const join = await api('POST', '/api/v1/meetings/join', { token, body: { room_id: quick.json.room_id } });
  if (join.status !== 200 || !join.json.token) {
    throw new Error(`join meeting failed: ${join.status} ${JSON.stringify(join.json)}`);
  }

  console.log('AUTH SMOKE PASS: register -> login -> quick meeting -> join token');
}
