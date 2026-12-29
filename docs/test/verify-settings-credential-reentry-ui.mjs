#!/usr/bin/env node
/**
 * 系统设置凭证 DI 密钥不一致修复后的本地浏览器回归（TC-CRED-001）。
 *
 * 覆盖：
 *  - 旧 v0.3.10 DI 错误密钥（配置文件路径）加密的存量凭证被识别为「需重新录入」；
 *  - 管理后台系统设置页显示重新录入提示，API 不泄露密文/明文；
 *  - 管理员通过真实浏览器重新录入百炼 ASR/LLM 凭据并保存后，服务端用当前
 *    Client.Secret 重新加密，needsReentry 标志清除，SMTP 遗留凭证仍独立标记；
 *  - 测试结束精确恢复 pnm_system_settings 原快照并删除临时管理员账号。
 *
 * 安全与边界：
 *  - 仅访问本地 deploy/dev（回环健康检查），拒绝非本地 URL；
 *  - 只使用合成哑凭据/合成旧密文，不读取、不输出任何真实凭据或 token；
 *  - 不创建会议、不访问真实会议、不修改产品配置；最终恢复设置快照。
 *
 * 用法：node docs/test/verify-settings-credential-reentry-ui.mjs [--out-dir 目录]
 */
import { createCipheriv, randomBytes, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const args = process.argv.slice(2);
const options = new Map();
for (let i = 0; i < args.length; i += 2) options.set(args[i], args[i + 1]);
if ([...options].some(([key, value]) => key !== '--out-dir' || !value || value.startsWith('--'))) {
  console.error('用法：node docs/test/verify-settings-credential-reentry-ui.mjs [--out-dir 目录]');
  process.exit(2);
}
const outDir = path.resolve(options.get('--out-dir') || 'artifacts/test-reports/credential-reentry-latest');
await mkdir(outDir, { recursive: true });

const fixture = await import('./verify-meeting-minutes-panel.mjs').catch(() => null);
if (!fixture) {
  console.error('无法加载本地测试夹具 verify-meeting-minutes-panel.mjs');
  process.exit(2);
}
const { webBaseUrl, dbQuery } = fixture;

const results = [];
const failures = [];
const evidence = {};
const check = (value, message) => {
  if (!value) failures.push(message);
  return Boolean(value);
};
const sanitize = (value) => {
  if (typeof value === 'string') {
    return value
      .replace(/synthetic-[a-z0-9-]+/gi, '<redacted-synthetic-secret>')
      .replace(/[A-Za-z0-9+/]{20,}={0,2}/g, '<redacted-base64>')
      .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>')
      .slice(0, 400);
  }
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = sanitize(item);
    return out;
  }
  return value;
};
const writeResults = () =>
  writeFile(
    path.join(outDir, 'credential-reentry-results.json'),
    `${JSON.stringify(sanitize({ generatedAt: new Date().toISOString(), webBaseUrl, passed: results.filter((r) => r.pass).length, failed: results.filter((r) => !r.pass).length, results, evidence }), null, 2)}\n`,
    'utf8',
  );
const waitFor = (fn, timeout = 12000, interval = 250) => {
  const until = Date.now() + timeout;
  return (async () => {
    do {
      const value = await fn();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, interval));
    } while (Date.now() < until);
    return null;
  })();
};

// Local-only boundary: web URL must resolve to loopback and local API health must pass.
async function assertLocalEnvironment() {
  const url = new URL(webBaseUrl);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return '非法 web URL 协议';
  if (url.hostname !== 'lan-meet.whclaw.top') {
    const addresses = await lookup(url.hostname, { all: true }).catch(() => []);
    if (!addresses.length || !addresses.every(({ address }) => address.startsWith('127.') || address === '::1')) {
      return '本脚本仅允许本地 deploy/dev（拒绝非本地域名）';
    }
  }
  const health = async (target) => {
    const client = target.protocol === 'https:' ? (await import('node:https')).default : (await import('node:http')).default;
    return new Promise((resolve) => {
      const req = client.get(target, { timeout: 5000, rejectUnauthorized: false }, (res) => {
        res.resume();
        resolve(res.statusCode >= 200 && res.statusCode < 300);
      });
      req.on('timeout', () => { req.destroy(); resolve(false); });
      req.on('error', () => resolve(false));
    });
  };
  const checks = await Promise.all([
    health(new URL('/healthCheck', url)),
    health(new URL('http://127.0.0.1:18080/healthCheck')),
  ]);
  if (!checks.every(Boolean)) return '本地 deploy/dev 健康检查失败';
  return '';
}

// AES-256-GCM compatible with pkg/systemsettings/crypto.EncryptSecret using the
// old erroneous DI key (config file path "/config.yaml", zero-padded to 32 bytes).
function encryptLegacyTestCiphertext(plaintext) {
  const key = Buffer.alloc(32);
  Buffer.from('/config.yaml', 'utf8').copy(key);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([nonce, ciphertext, tag]).toString('base64');
}

async function main() {
  const localError = await assertLocalEnvironment();
  if (localError) {
    results.push({ id: 'TC-CRED-001', name: '系统设置凭证 DI 修复与安全重新录入', pass: false, detail: localError });
    await writeResults();
    console.error(localError);
    process.exit(2);
  }

  const require = createRequire(new URL('../../tools/e2e/package.json', import.meta.url));
  const { chromium } = require('playwright');
  const { registerViaUi } = await import('../../scripts/smoke-portal.mjs');
  const suffix = randomUUID().slice(0, 8);
  const adminUsername = `cred_admin_${suffix}`.slice(0, 32);
  const adminPassword = `CredTest!${suffix}aA1`;
  let adminCreated = false;

  // Snapshot the entire settings row in memory only; never write secret fields to output.
  const rowCount = Number(dbQuery('SELECT COUNT(*) FROM pnm_system_settings WHERE id=1;').trim() || '0');
  let snapshot = null;
  if (rowCount > 0) {
    const raw = dbQuery(
      "SELECT COALESCE(TO_BASE64(theme),''), COALESCE(TO_BASE64(smtp_config),''), COALESCE(TO_BASE64(meeting_notes_config),''), COALESCE(updated_by,0), COALESCE(DATE_FORMAT(updated_at,'%Y-%m-%d %H:%i:%s.%f'),'') FROM pnm_system_settings WHERE id=1;",
    ).trim();
    const parts = raw.split('\t');
    snapshot = {
      themeB64: parts[0] || '',
      smtpB64: parts[1] || '',
      notesB64: parts[2] || '',
      updatedBy: parts[3] || '0',
      updatedAt: parts[4] || '',
    };
  }
  evidence.snapshotPresent = Boolean(snapshot);

  let browser;
  let adminContext;
  try {
    // Synthetic legacy credentials encrypted with the old DI-bug key.
    const legacyAsrPlain = `synthetic-legacy-asr-${suffix}`;
    const legacyLlmPlain = `synthetic-legacy-llm-${suffix}`;
    const legacySmtpPlain = `synthetic-legacy-smtp-${suffix}`;
    const legacyAsrCipher = encryptLegacyTestCiphertext(legacyAsrPlain);
    const legacyLlmCipher = encryptLegacyTestCiphertext(legacyLlmPlain);
    const legacySmtpCipher = encryptLegacyTestCiphertext(legacySmtpPlain);
    const legacyNotes = {
      enabled: true,
      provider: 'bailian',
      prompt: '',
      configs: {
        bailian: {
          asrApiKey: legacyAsrCipher,
          asrAppKey: 'qwen-audio-synthetic',
          summaryEndpoint: 'https://example.invalid/v1/chat/completions',
          workspaceId: `ws-synthetic-${suffix}`,
          llmApiKey: legacyLlmCipher,
          llmModelId: 'qwen-synthetic',
        },
      },
    };
    const legacySmtp = {
      server: 'smtp.example.invalid',
      port: 465,
      encryption: 'SSL/TLS',
      username: `smtp-${suffix}@example.invalid`,
      password: legacySmtpCipher,
      fromAddress: `smtp-${suffix}@example.invalid`,
      fromName: 'Synthetic Test',
    };
    const b64 = (text) => Buffer.from(text, 'utf8').toString('base64');
    if (rowCount > 0) {
      dbQuery(
        `UPDATE pnm_system_settings SET theme='light', smtp_config=FROM_BASE64('${b64(JSON.stringify(legacySmtp))}'), meeting_notes_config=FROM_BASE64('${b64(JSON.stringify(legacyNotes))}'), updated_by=0 WHERE id=1;`,
      );
    } else {
      dbQuery(
        `INSERT INTO pnm_system_settings (id, theme, smtp_config, meeting_notes_config, updated_by) VALUES (1,'light',FROM_BASE64('${b64(JSON.stringify(legacySmtp))}'),FROM_BASE64('${b64(JSON.stringify(legacyNotes))}'),0);`,
      );
    }

    browser = await chromium.launch({
      headless: true,
      args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    });
    // Register a temporary local admin account through the official UI flow and promote it in local DB.
    const regCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN', ignoreHTTPSErrors: true });
    const regPage = await regCtx.newPage();
    regPage.setDefaultTimeout(15000);
    await registerViaUi(regPage, adminUsername, `${adminUsername}@example.com`, adminPassword);
    adminCreated = true;
    dbQuery(`UPDATE pnm_product_users SET role='admin' WHERE username='${adminUsername}';`);
    await regCtx.close();

    adminContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN', ignoreHTTPSErrors: true });
    const page = await adminContext.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(`${webBaseUrl}/portal.html#/login`, { waitUntil: 'domcontentloaded' });
    await page.locator('#login-username').fill(adminUsername);
    await page.locator('#login-password').fill(adminPassword);
    await page.getByRole('button', { name: '登录', exact: true }).first().click();
    await page.waitForTimeout(1200);
    await page.goto(`${webBaseUrl}/portal.html#/manager?section=settings`, { waitUntil: 'domcontentloaded' });
    await page.getByText('会议纪要服务方案', { exact: true }).first().waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForTimeout(800);

    const getSettings = () =>
      page.evaluate(async () => {
        const token = localStorage.getItem('pnm_session') || sessionStorage.getItem('pnm_session');
        const response = await fetch('/api/v1/admin/system-settings', {
          headers: { Authorization: `Bearer ${token}` },
        });
        return { status: response.status, data: await response.json() };
      });
    const warningLocator = (id) => page.locator(`#${id}-status[data-settings-needs-reentry="true"]`);
    const warningText = '已保存的凭证无法用当前服务器密钥解密，请重新输入后保存。';

    // 1) Legacy ciphertext warning visible in real admin UI, and API returns flags without secrets.
    const initialWarnings = {
      asr: await warningLocator('bailian-asrApiKey').count(),
      llm: await warningLocator('bailian-llmApiKey').count(),
      smtp: await warningLocator('smtp-password').count(),
    };
    evidence.initialWarnings = initialWarnings;
    check(initialWarnings.asr === 1 && initialWarnings.llm === 1 && initialWarnings.smtp === 1,
      `遗留凭证重新录入提示未同时显示在百炼 ASR/LLM 与 SMTP 字段（实际 ${JSON.stringify(initialWarnings)}）`);
    const asrWarningText = await page.locator('#bailian-asrApiKey-status').innerText().catch(() => '');
    check(asrWarningText.includes(warningText), '百炼 ASR 字段提示文案不符合预期');
    const bodyText = await page.locator('body').innerText();
    check(!bodyText.includes(legacyAsrPlain) && !bodyText.includes(legacyLlmPlain) && !bodyText.includes(legacySmtpPlain) &&
      !bodyText.includes(legacyAsrCipher) && !bodyText.includes(legacyLlmCipher),
    '页面泄露了遗留凭据明文或密文');
    const initialApi = await getSettings();
    evidence.initialApi = {
      status: initialApi.status,
      smtpPasswordConfigured: initialApi.data?.smtp?.passwordConfigured,
      smtpPasswordNeedsReentry: initialApi.data?.smtp?.passwordNeedsReentry,
      asrConfigured: initialApi.data?.meetingNotes?.configs?.bailian?.asrApiKeyConfigured,
      asrNeedsReentry: initialApi.data?.meetingNotes?.configs?.bailian?.asrApiKeyNeedsReentry,
      llmConfigured: initialApi.data?.meetingNotes?.configs?.bailian?.llmApiKeyConfigured,
      llmNeedsReentry: initialApi.data?.meetingNotes?.configs?.bailian?.llmApiKeyNeedsReentry,
    };
    const initialApiText = JSON.stringify(initialApi.data);
    check(initialApi.status === 200, `GET /admin/system-settings 返回 ${initialApi.status}`);
    check(initialApi.data?.smtp?.passwordNeedsReentry === true, 'SMTP 遗留密码未被标记 needsReentry');
    check(initialApi.data?.meetingNotes?.configs?.bailian?.asrApiKeyNeedsReentry === true,
      '百炼 ASR 遗留密钥未被标记 needsReentry');
    check(initialApi.data?.meetingNotes?.configs?.bailian?.llmApiKeyNeedsReentry === true,
      '百炼 LLM 遗留密钥未被标记 needsReentry');
    check(!initialApiText.includes(legacyAsrPlain) && !initialApiText.includes(legacyLlmPlain) &&
      !initialApiText.includes(legacySmtpPlain) && !initialApiText.includes(legacyAsrCipher) &&
      !initialApiText.includes(legacyLlmCipher) && !initialApiText.includes(legacySmtpCipher),
    '系统设置 API 响应泄露了凭据明文或密文');
    await page.screenshot({
      path: path.join(outDir, 'TC-CRED-001-legacy-warning.png'),
      mask: [page.locator('input[type="password"]')],
      maskColor: '#262626',
    }).catch(() => {});

    // 2) Re-enter ASR key through the real UI: only that field's warning clears, LLM/SMTP remain.
    const newAsr = `synthetic-reentry-asr-${suffix}`;
    const newLlm = `synthetic-reentry-llm-${suffix}`;
    await page.locator('#bailian-asrApiKey').fill(newAsr);
    await page.locator('#bailian-asrApiKey').press('Tab');
    const asrFlagCleared = await waitFor(async () => {
      const res = await getSettings();
      return res.data?.meetingNotes?.configs?.bailian?.asrApiKeyNeedsReentry === false ? res : null;
    }, 15000, 300);
    const warningAsrGone = await waitFor(async () => (await warningLocator('bailian-asrApiKey').count()) === 0, 8000, 200);
    evidence.afterAsrReentry = {
      flagCleared: Boolean(asrFlagCleared),
      warningGone: Boolean(warningAsrGone),
      llmStillWarns: (await warningLocator('bailian-llmApiKey').count()) === 1,
      smtpStillWarns: (await warningLocator('smtp-password').count()) === 1,
    };
    check(Boolean(asrFlagCleared), '重新录入百炼 ASR Key 后 asrApiKeyNeedsReentry 未清除');
    check(Boolean(warningAsrGone), '重新录入百炼 ASR Key 后字段提示未消失');
    check(evidence.afterAsrReentry.llmStillWarns && evidence.afterAsrReentry.smtpStillWarns,
      '重新录入 ASR Key 不应影响 LLM/SMTP 的独立重新录入状态');
    const afterAsrApiText = JSON.stringify((await getSettings()).data);
    check(!afterAsrApiText.includes(newAsr), '重新录入 ASR Key 后 API 响应泄露明文');

    // 3) Re-enter LLM key; both meeting-notes warnings clear, SMTP legacy warning remains.
    await page.locator('#bailian-llmApiKey').fill(newLlm);
    await page.locator('#bailian-llmApiKey').press('Tab');
    const llmFlagCleared = await waitFor(async () => {
      const res = await getSettings();
      return res.data?.meetingNotes?.configs?.bailian?.llmApiKeyNeedsReentry === false ? res : null;
    }, 15000, 300);
    const warningLlmGone = await waitFor(async () => (await warningLocator('bailian-llmApiKey').count()) === 0, 8000, 200);
    evidence.afterLlmReentry = {
      flagCleared: Boolean(llmFlagCleared),
      warningGone: Boolean(warningLlmGone),
      smtpStillWarns: (await warningLocator('smtp-password').count()) === 1,
    };
    check(Boolean(llmFlagCleared), '重新录入百炼 LLM Key 后 llmApiKeyNeedsReentry 未清除');
    check(Boolean(warningLlmGone), '重新录入百炼 LLM Key 后字段提示未消失');
    check(evidence.afterLlmReentry.smtpStillWarns, '会议纪要凭据重录后不应误清 SMTP 遗留凭证提示');

    // 4) Reload: flags stay cleared, secrets never echoed; stored ciphertext changed and plaintext absent.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByText('会议纪要服务方案', { exact: true }).first().waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForTimeout(800);
    const reloadedWarnings = {
      asr: await warningLocator('bailian-asrApiKey').count(),
      llm: await warningLocator('bailian-llmApiKey').count(),
      smtp: await warningLocator('smtp-password').count(),
    };
    const reloadedApi = await getSettings();
    const reloadedText = await page.locator('body').innerText();
    const reloadedApiText = JSON.stringify(reloadedApi.data);
    evidence.afterReload = {
      warnings: reloadedWarnings,
      asrNeedsReentry: reloadedApi.data?.meetingNotes?.configs?.bailian?.asrApiKeyNeedsReentry,
      llmNeedsReentry: reloadedApi.data?.meetingNotes?.configs?.bailian?.llmApiKeyNeedsReentry,
      smtpNeedsReentry: reloadedApi.data?.smtp?.passwordNeedsReentry,
      asrInputValueLength: (await page.locator('#bailian-asrApiKey').inputValue().catch(() => '')).length,
    };
    check(reloadedWarnings.asr === 0 && reloadedWarnings.llm === 0 && reloadedWarnings.smtp === 1,
      `刷新后重新录入提示状态不正确（实际 ${JSON.stringify(reloadedWarnings)}）`);
    check(reloadedApi.data?.meetingNotes?.configs?.bailian?.asrApiKeyNeedsReentry === false &&
      reloadedApi.data?.meetingNotes?.configs?.bailian?.llmApiKeyNeedsReentry === false,
    '刷新后重新录入的凭据 needsReentry 标志未持久清除');
    check(reloadedApi.data?.smtp?.passwordNeedsReentry === true, '刷新后 SMTP 遗留凭证标记应保留');
    check(evidence.afterReload.asrInputValueLength === 0, '密码输入框回显了已保存密钥');
    check(!reloadedText.includes(newAsr) && !reloadedText.includes(newLlm) &&
      !reloadedText.includes(legacyAsrPlain) && !reloadedText.includes(legacyLlmPlain),
    '刷新后页面泄露了凭据明文');
    check(!reloadedApiText.includes(newAsr) && !reloadedApiText.includes(newLlm),
      '刷新后系统设置 API 泄露了凭据明文');

    // Stored ciphertext must be new (not the legacy ciphertext) and not plaintext.
    const storedRaw = dbQuery(
      "SELECT COALESCE(TO_BASE64(meeting_notes_config),'') FROM pnm_system_settings WHERE id=1;",
    ).trim();
    const storedNotesText = Buffer.from(storedRaw, 'base64').toString('utf8');
    evidence.storedConfig = {
      plaintextAbsent: !storedNotesText.includes(newAsr) && !storedNotesText.includes(newLlm),
      legacyCipherAbsent: !storedNotesText.includes(legacyAsrCipher) && !storedNotesText.includes(legacyLlmCipher),
    };
    check(evidence.storedConfig.plaintextAbsent, '数据库保存的会议纪要配置仍包含明文凭据');
    check(evidence.storedConfig.legacyCipherAbsent, '重新录入后数据库仍保留旧错误密钥密文');
    await page.screenshot({
      path: path.join(outDir, 'TC-CRED-001-reentry-cleared.png'),
      mask: [page.locator('input[type="password"]')],
      maskColor: '#262626',
    }).catch(() => {});
  } catch (error) {
    check(false, `执行异常：${String(error?.message || error).replace(/synthetic-[a-z0-9-]+/gi, '<redacted>').slice(0, 240)}`);
  } finally {
    try {
      if (snapshot) {
        dbQuery(
          `UPDATE pnm_system_settings SET theme=FROM_BASE64('${snapshot.themeB64}'), smtp_config=FROM_BASE64('${snapshot.smtpB64}'), meeting_notes_config=FROM_BASE64('${snapshot.notesB64}'), updated_by=${Number(snapshot.updatedBy) || 0}, updated_at='${snapshot.updatedAt.replace(/'/g, '')}' WHERE id=1;`,
        );
      } else if (rowCount === 0) {
        dbQuery('DELETE FROM pnm_system_settings WHERE id=1;');
      }
      if (adminCreated) {
        dbQuery(`DELETE FROM pnm_product_users WHERE username='${adminUsername}';`);
      }
    } catch {
      // Best-effort restore; recorded below.
      evidence.cleanupError = true;
    }
    if (adminContext) await adminContext.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    // Verify snapshot restore without outputting secret values.
    if (snapshot) {
      const rawAfter = dbQuery(
        "SELECT COALESCE(TO_BASE64(theme),''), COALESCE(TO_BASE64(smtp_config),''), COALESCE(TO_BASE64(meeting_notes_config),''), COALESCE(updated_by,0) FROM pnm_system_settings WHERE id=1;",
      ).trim();
      const now = rawAfter.split('\t');
      evidence.snapshotRestored =
        now[0] === snapshot.themeB64 &&
        now[1] === snapshot.smtpB64 &&
        now[2] === snapshot.notesB64 &&
        now[3] === snapshot.updatedBy;
      check(evidence.snapshotRestored === true, '系统设置快照未能精确恢复');
    }
    const leftover = dbQuery(`SELECT COUNT(*) FROM pnm_product_users WHERE username='${adminUsername}';`).trim();
    check(Number(leftover) === 0, '临时管理员账号未清理');
  }

  const passed = failures.length === 0;
  results.push({
    id: 'TC-CRED-001',
    name: '系统设置凭证 DI 修复与安全重新录入（旧密文提示→浏览器重录→持久清除）',
    pass: passed,
    detail: passed
      ? '遗留凭证在管理后台被标记并提示重新录入；浏览器重新录入百炼 ASR/LLM 凭据后 needsReentry 清除且持久化，SMTP 遗留标记独立保留；前后端与数据库均无明文/密文泄露；设置快照与临时账号已恢复清理'
      : failures.join('；'),
    evidence: sanitize(evidence),
  });
  await writeResults();
  console.log(passed ? '[PASS] TC-CRED-001' : `[FAIL] TC-CRED-001 ${failures.join('；')}`);
  process.exit(passed ? 0 : 1);
}

await main();
