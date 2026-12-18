import assert from 'node:assert/strict';
import test from 'node:test';
import { registerViaUi as registerPortalViaUi } from './smoke-portal.mjs';
import { registerViaUi as registerMeetingsViaUi } from './smoke-meetings-ui.mjs';

function createFakePage({ firstAdmin }) {
  const calls = { clicked: [], filled: {}, goto: [], waitedUrl: [] };
  const locators = new Map();
  const makeLocator = (key) => ({
    waitFor: async () => {},
    fill: async (value) => {
      calls.filled[key] = value;
    },
    count: async () => (key === '#reg-code' && firstAdmin ? 0 : 1),
    innerText: async () => '开发模式验证码：654321',
    click: async () => {
      calls.clicked.push(key);
    },
  });
  const get = (key) => {
    if (!locators.has(key)) locators.set(key, makeLocator(key));
    return locators.get(key);
  };
  return {
    calls,
    goto: async (url) => {
      calls.goto.push(url);
    },
    locator: (selector) => get(selector),
    getByRole: (role, { name } = {}) => get(`role:${role}:${String(name)}`),
    waitForURL: async (pattern) => {
      calls.waitedUrl.push(pattern);
    },
  };
}

for (const [label, registerViaUi] of [
  ['smoke-portal', registerPortalViaUi],
  ['smoke-meetings-ui', registerMeetingsViaUi],
]) {
  test(`${label} registerViaUi submits first-admin form without requesting an email code`, async () => {
    const page = createFakePage({ firstAdmin: true });
    const mode = await registerViaUi(page, 'rootadmin', 'root@example.com', 'Password123!');

    assert.equal(mode, 'first-admin');
    assert.equal(page.calls.filled['#reg-username'], 'rootadmin');
    assert.equal(page.calls.filled['#reg-password'], 'Password123!');
    assert.equal(page.calls.filled['#reg-confirm'], 'Password123!');
    assert.equal(page.calls.filled['#reg-email'], 'root@example.com');
    assert.equal(page.calls.filled['#reg-code'], undefined);
    assert.deepEqual(page.calls.clicked, ['role:button:初始化并登录']);
    assert.equal(page.calls.waitedUrl.length, 1);
  });

  test(`${label} registerViaUi uses email verification code flow for normal registration`, async () => {
    const page = createFakePage({ firstAdmin: false });
    const mode = await registerViaUi(page, 'member1', 'member1@example.com', 'Password123!');

    assert.equal(mode, 'user');
    assert.equal(page.calls.filled['#reg-code'], '654321');
    assert.deepEqual(page.calls.clicked, ['role:button:发送验证码', 'role:button:注册并登录']);
    assert.equal(page.calls.waitedUrl.length, 1);
  });
}
