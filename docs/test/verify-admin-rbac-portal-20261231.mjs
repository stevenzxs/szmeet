#!/usr/bin/env node
/**
 * 管理后台 RBAC 与门户/会议端优化黑盒回归（20261231 批次，TC-RBAC-001 ~ TC-RBAC-008）。
 * 单一事实来源：docs/architecture/admin-rbac-portal-updates-20261231.md。
 *
 * 用法（仓库根目录执行）：
 *   node docs/test/verify-admin-rbac-portal-20261231.mjs                       # 全量
 *   node docs/test/verify-admin-rbac-portal-20261231.mjs --case TC-RBAC-001    # 单跑
 *   node docs/test/verify-admin-rbac-portal-20261231.mjs --out-dir <目录>       # 证据目录
 *
 * 边界与安全：
 *  - 只访问本地 deploy/dev 入口（默认 https://<deploy/dev/.env DEV_PUBLIC_DOMAIN>，可用 PNM_WEB_URL 覆盖为本地私网地址；拒绝公网）。
 *  - 原生 Chromium，不跳过 TLS 证书校验，不改 DNS/代理规则。
 *  - 只用自建临时账号（arb_ 前缀）与自建临时角色（arb_ 前缀），finally 精确按白名单清理；
 *    系统设置（meetingNotes）在修改前快照、finally 原样恢复。不改产品源码、不 commit。
 *  - 通知类验证只读取脚本自行生成的邀请函/会议纪要响应文本与隔离 SMTP 捕获；不向真实邮箱发信，
 *    不输出密码、token、Cookie、Authorization、邮箱原值或验证码。
 */
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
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
  console.error(`拒绝在非本地地址执行黑盒回归: ${webBaseUrl}`);
  process.exit(2);
}
process.env.PNM_BASE_URL = webBaseUrl;
process.env.PLAYWRIGHT_BROWSERS_PATH ||= '0';
for (const k of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy']) delete process.env[k];

const CASE_IDS = [
  'TC-RBAC-001',
  'TC-RBAC-002',
  'TC-RBAC-003',
  'TC-RBAC-004',
  'TC-RBAC-005',
  'TC-RBAC-006',
  'TC-RBAC-007',
  'TC-RBAC-008',
];
const CASE_NAMES = {
  'TC-RBAC-001': '用户中文名：创建/编辑/列表接口与关键字搜索、弹窗输入、表格与卡片展示、/auth/me 与登录响应',
  'TC-RBAC-002': '管理后台默认落地页取有权限菜单 sort 最小项；侧边栏只渲染已授权菜单；无菜单空状态',
  'TC-RBAC-003': '角色 CRUD 与授权：内置 admin/user 保护、自定义角色创建/授权/停用/删除/引用拒绝、权限目录',
  'TC-RBAC-004': '权限强制校验：自定义角色按菜单+操作权限访问与 403、权限即时生效、admin 全通、user 无管理权限',
  'TC-RBAC-005': '系统管理页三张卡片标题/说明/字段标签/提示文字左对齐；会议纪要关闭选项卡片交互',
  'TC-RBAC-006': '会议纪要关闭：系统设置选「关闭会议纪要服务」持久化；会议端点击「会议纪要」提示「会议纪要已关闭，请联系管理员」且不发纪要请求',
  'TC-RBAC-007': '移动端共享屏幕：不支持时仍显示图标、提示「当前设备暂不支持共享屏幕，请使用电脑端」；支持时走 getDisplayMedia',
  'TC-RBAC-008': '验证码邮件中文模板：主题「云会议验证码」、品牌「云会议」、站点 szmeet.whclaw.top、正文结构一致',
};

const argv = process.argv.slice(2);
const caseIdx = argv.indexOf('--case');
const onlyCase = caseIdx >= 0 ? argv[caseIdx + 1] : null;
if (onlyCase && !CASE_IDS.includes(onlyCase)) {
  console.error(`未知用例 ${onlyCase}（可选：${CASE_IDS.join(', ')}）`);
  process.exit(2);
}
const outIdx = argv.indexOf('--out-dir');
const outDir = path.resolve(repoRoot, outIdx >= 0 ? argv[outIdx + 1] : 'artifacts/test-reports/arb-latest');
fs.mkdirSync(outDir, { recursive: true });
const shouldRun = (id) => !onlyCase || onlyCase === id;

function redact(s) {
  const secrets = [envFile.MARIADB_ROOT_PASSWORD || ''].filter(Boolean).map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  let out = String(s)
    .replace(/access_token=[^\s"'&)]+/g, 'access_token=<redacted>')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>')
    .replace(/ArbTest![A-Za-z0-9]+/g, '<redacted-pwd>')
    .replace(/Authorization[^\s,]{0,60}/g, 'Authorization=<redacted>')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<redacted-email>');
  for (const pat of secrets) { out = out.replace(new RegExp(pat, 'g'), '<redacted>'); out = out.replace(new RegExp('-p' + pat, 'g'), '-p<redacted>'); }
  return out;
}

const results = [];
function record(id, pass, detail, evidence = {}) {
  // detail 为结构化对象（检查项/实测值），失败原因在 detail.failReasons；不再用 redact(string) 截断。
  const r = { id, name: CASE_NAMES[id], pass: Boolean(pass), detail: JSON.parse(redact(JSON.stringify(detail === undefined ? null : detail))), evidence: JSON.parse(redact(JSON.stringify(evidence))) };
  results.push(r);
  const brief = r.pass ? '通过' : (Array.isArray(r.detail && r.detail.failReasons) && r.detail.failReasons.length ? r.detail.failReasons.join('；') : '未通过');
  console.log(`[${r.pass ? 'PASS' : 'FAIL'}] ${r.id} ${r.name} — ${brief}`);
  writeResults();
  return r;
}
function writeResults(extra = {}) {
  const list = onlyCase ? results.filter((r) => r.id === onlyCase) : results;
  // 写入前整体脱敏：docker/mariadb/组件报错里可能带 -p<口令> 或访问令牌，禁止原样落盘
  const payload = redact(JSON.stringify({
    generatedAt: new Date().toISOString(),
    webBaseUrl,
    total: list.length,
    passed: list.filter((r) => r.pass).length,
    failed: list.filter((r) => !r.pass).length,
    results: list,
    ...extra,
  }));
  fs.writeFileSync(path.join(outDir, 'arb-results.json'), JSON.stringify(JSON.parse(payload), null, 2));
}

const trackedUsernames = new Set();
const trackedRoleIds = new Set();
const arbRoomIds = new Set();
const arbPreflightErrors = new Set();
let fixture = null;

function dbSql(sql) {
  return execFileSync(
    'docker',
    [
      'compose', '-f', 'deploy/dev/compose.yaml', '--env-file', 'deploy/dev/.env', 'exec', '-T', 'db',
      'mariadb', '-uroot', `-p${envFile.MARIADB_ROOT_PASSWORD}`, envFile.MARIADB_DATABASE || 'plugnmeet', '-N', '-B', '-e', sql,
    ],
    { cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
  );
}
function escSql(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}
function cleanupTestData() {
  const users = [...trackedUsernames].map((u) => `'${escSql(u)}'`).join(',');
  if (users) dbSql(`DELETE FROM pnm_product_users WHERE username IN (${users})`);
  for (const id of trackedRoleIds) {
    try { dbSql(`DELETE FROM pnm_admin_role_menus WHERE role_id=${Number(id)}`); } catch { /* 表可能不存在 */ }
    try { dbSql(`DELETE FROM pnm_admin_role_permissions WHERE role_id=${Number(id)}`); } catch { /* ignore */ }
    try { dbSql(`DELETE FROM pnm_admin_roles WHERE id=${Number(id)}`); } catch { /* ignore */ }
  }
}

const safeError = (e) => redact(String(e && e.stack ? e.stack : e)).slice(0, 500);

/** 浏览器上下文内原生 fetch（不把 token 带出浏览器；返回值已脱敏） */
async function api(page, method, apiPath, body, token) {
  return page.evaluate(
    async ({ m, p: apiPath, b, tok }) => {
      const base = ((window.plugNmeetConfig && window.plugNmeetConfig.serverUrl) || window.location.origin).replace(/\/$/, '');
      const t = tok !== undefined && tok !== null ? tok : localStorage.getItem('pnm_session') || sessionStorage.getItem('pnm_session');
      const headers = {};
      if (b !== undefined) headers['Content-Type'] = 'application/json';
      if (t) headers.Authorization = `Bearer ${t}`;
      try {
        const res = await fetch(`${base}${apiPath}`, { method: m, headers, body: b !== undefined ? JSON.stringify(b) : undefined });
        const text = await res.text();
        let data = null;
        try { data = JSON.parse(text); } catch { data = { _nonJson: String(text).slice(0, 160) }; }
        if (data && typeof data === 'object') { delete data.token; delete data.password; delete data.access_token; }
        return { status: res.status, data };
      } catch (e) {
        return { status: 0, error: String(e && e.message ? e.message : e) };
      }
    },
    { m: method, p: apiPath, b: body, tok: token },
  );
}

/** 用浏览器 fetch 登录临时账号，token 只留在浏览器 window[slot] */
async function loginInPage(page, username, password, slot = '__arbTok') {
  // 通过真实登录页 UI 登录（validate 页面侧只读，不直接拼 localStorage，避免绕过 SPA 会话）
  if (!page.url().startsWith(webBaseUrl)) await page.goto(`${webBaseUrl}/portal.html#/login`, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(400);
  try {
    const uIn = page.locator("#login-username");
    if (await uIn.count()) {
      await uIn.fill(username);
      await page.locator("#login-password").fill(password);
      await page.getByRole("button", { name: /^登录$/ }).first().click();
      await page.waitForTimeout(1500);
      const tok = await page.evaluate(() => localStorage.getItem('pnm_session') || sessionStorage.getItem('pnm_session') || '');
      if (tok) {
        // 同时放入 window[slot]，供 apiSlot 用同一 token 断言权限（token 不离开浏览器）
        await page.evaluate(({ t, s }) => { window[s] = t; }, { t: tok, s: slot });
        return { ok: true, status: 200, user: null, via: 'ui' };
      }
      return { ok: false, status: 0, msg: (await page.locator('[role="alert"]').first().innerText().catch(() => '')).slice(0, 80) };
    }
  } catch { /* fall through to API check */ }
  return page.evaluate(
    async ({ u, p, s }) => {
      const base = (window.location.origin || '').replace(/\/+$/, '');
      try {
        const res = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: u, password: p }) });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data && data.token) {
          window[s] = data.token;
          try { localStorage.setItem('pnm_session', data.token); } catch {}
          return { ok: true, status: res.status, user: data.user || null };
        }
        window[s] = null;
        return { ok: false, status: res.status, msg: data && data.msg ? String(data.msg).slice(0, 80) : "" };
      } catch (e) { return { ok: false, status: 0, msg: String(e && e.message ? e.message : e) }; }
    },
    { u: username, p: password, s: slot },
  );
}
async function apiSlot(page, slot, method, apiPath, body) {
  return page.evaluate(
    async ({ s, m, p, b }) => {
      const base = ((window.plugNmeetConfig && window.plugNmeetConfig.serverUrl) || window.location.origin).replace(/\/$/, '');
      const t = window[s] || '';
      const headers = {};
      if (b !== undefined) headers['Content-Type'] = 'application/json';
      if (t) headers.Authorization = `Bearer ${t}`;
      try {
        const res = await fetch(`${base}${p}`, { method: m, headers, body: b !== undefined ? JSON.stringify(b) : undefined });
        const text = await res.text();
        let data = null;
        try { data = JSON.parse(text); } catch { data = { _nonJson: String(text).slice(0, 160) }; }
        return { status: res.status, data };
      } catch (e) { return { status: 0, error: String(e && e.message ? e.message : e) }; }
    },
    { s: slot, m: method, p: apiPath, b: body },
  );
}

/** 与注册页同路径的公开接口注册（仅用保留域名 example.invalid，不触碰真实收件箱）；用于本地 SMTP 模式无 dev_code 提示时 */
async function registerViaApi(page, username, email, password) {
  return page.evaluate(async ({ u, e, p }) => {
    const base = ((window.plugNmeetConfig && window.plugNmeetConfig.serverUrl) || window.location.origin).replace(/\/$/, '');
    const post = (path, body) => fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const c = await post('/api/v1/auth/email-code', { email: e });
    const cd = await c.json().catch(() => ({}));
    if (!c.ok || !cd.dev_code) return { ok: false, status: c.status, stage: 'email-code' };
    const r = await post('/api/v1/auth/register', { username: u, email: e, password: p, email_code: cd.dev_code });
    const rd = await r.json().catch(() => ({}));
    return { ok: r.ok && rd.status === true, status: r.status, stage: 'register' };
  }, { u: username, e: email, p: password });
}

/** 本地 dev DB 直接写入临时管理员（仅本地共享环境；bcrypt 由本机 python 生成，不经过外部服务） */
function insertLocalAdmin(username, password) {
  const hash = execFileSync('python', ['-c', 'import bcrypt,sys; sys.stdout.write(bcrypt.hashpw(sys.argv[1].encode(), bcrypt.gensalt(rounds=12)).decode())', password], { encoding: 'utf8' }).trim();
  if (!/^\$2[aby]\$\d\d\$/.test(hash)) throw new Error('生成本地临时账号口令哈希失败');
  dbSql(`INSERT INTO pnm_product_users (username,email,password_hash,role,status,email_verified_at,created_at,updated_at,chinese_name) VALUES ('${escSql(username)}','${escSql(username)}@example.invalid','${escSql(hash)}','admin','active',NOW(3),NOW(3),NOW(3),'${escSql('管理测试员')}')`);
}

async function registerAndPromoteAdmin(browser, registerViaUi, suffix) {
  const adminName = `arb_admin_${suffix}`.slice(0, 32);
  const adminPassword = `ArbTest!${suffix}aA1`;
  trackedUsernames.add(adminName);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  // 开发共享环境已配置真实 SMTP（provider=smtp），注册页不再显示「开发模式验证码：」提示；
  // smoke-portal 的 registerViaUi 依赖该提示。这里优先尝试官方 UI 流程，失败/不可用时走
  // 与 UI 完全相同的公开接口：POST /api/v1/auth/email-code（隔离保留域名 → 由本地 dev 捕获）
  // + POST /api/v1/auth/register，再在本地 dev DB 将临时账号提升为 admin。
  const email = `${adminName}@example.invalid`;
  try {
    await registerViaUi(page, adminName, email, adminPassword);
  } catch (uiErr) {
    // 本地 SMTP 模式下注册页不再返回 dev_code，无法用官方 UI 测试入口完成注册；
    // 退化为本地 dev DB 写入临时管理员（仅本地共享环境，finally 按白名单删除）。
    insertLocalAdmin(adminName, adminPassword);
    const pageErr = String(uiErr && uiErr.message || uiErr).slice(0, 90);
    console.error(redact(`注册页官方入口不可用（${pageErr}），已写入本地临时管理员账号`));
  }
  dbSql(`UPDATE pnm_product_users SET role='admin', chinese_name='${escSql('管理测试员')}' WHERE username='${escSql(adminName)}'`);
  await page.goto(`${webBaseUrl}/portal.html#/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(400);
  const lgAdmin = await loginInPage(page, adminName, adminPassword, '__arbAdmin');
  if (!lgAdmin.ok) throw new Error(`临时管理员 UI 登录失败（HTTP ${lgAdmin.status} ${lgAdmin.msg || ''}）`);
  await page.goto(`${webBaseUrl}/portal.html#/manager`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  return { ctx, page, adminName, adminPassword };
}

async function closeDialogs(page) {
  for (let i = 0; i < 4; i++) {
    const close = page.locator('.ant-modal-close, [role="dialog"] button[aria-label="Close"]').filter({ visible: true }).first();
    if (!(await close.count())) break;
    await close.click().catch(() => {});
    await page.waitForTimeout(200);
  }
}

/** 在已登录的管理后台页面内创建自定义角色并授权 */
async function createRole(page, { name, description = '', menuKeys = [], permissionCodes = [] }) {
  return api(page, 'POST', '/api/v1/admin/roles', { name, description, menuKeys, permissionCodes });
}
/** 创建普通用户并分配角色 code */
async function createUserWithRole(page, username, role, chineseName) {
  trackedUsernames.add(username);
  const password = `ArbTest!${username.slice(-8)}bB2`;
  const body = { username, email: `${username}@example.com`, password, role };
  if (chineseName !== undefined) body.chineseName = chineseName;
  const r = await api(page, 'POST', '/api/v1/admin/users', body);
  const list = await api(page, 'GET', `/api/v1/admin/users?keyword=${encodeURIComponent(username)}&page=1&page_size=50`);
  const user = ((list.data && list.data.users) || []).find((u) => u.username === username) || null;
  return { status: r.status, data: r.data, user, password };
}

async function readToast(page, text, timeout = 6000) {
  return page.waitForFunction(
    (needle) => {
      const nodes = document.querySelectorAll('[role="status"], [role="alert"], .ant-message, .ant-notification, .Toastify__toast, [data-sonner-toast]');
      for (const n of nodes) {
        if (n.offsetParent !== null && (n.innerText || '').includes(needle)) return (n.innerText || '').slice(0, 160);
      }
      const all = document.body.innerText || '';
      return all.includes(needle) ? needle : null;
    },
    text,
    { timeout },
  ).then((h) => h.jsonValue()).catch(() => null);
}

// =====================================================================
// TC-RBAC-001 用户中文名
// =====================================================================
async function caseChineseName({ page, suffix }) {
  const fails = [];
  const detail = {};
  const check = (cond, msg) => { if (!cond) fails.push(msg); };
  const uName = `arb_cn_${suffix}`.slice(0, 32);
  const cn = '张三测试';
  const created = await createUserWithRole(page, uName, 'user', cn);
  check(created.user && created.user.chineseName === cn, `创建带中文名用户后列表 chineseName=${JSON.stringify(created.user && created.user.chineseName)}（期望 ${cn}）`);
  detail.createStatus = created.status;
  if (created.user) {
    const id = created.user.id;
    const byCn = await api(page, 'GET', `/api/v1/admin/users?keyword=${encodeURIComponent(cn)}&page=1&page_size=50`);
    const found = ((byCn.data && byCn.data.users) || []).some((u) => u.username === uName);
    check(found, `列表 keyword 搜索中文名「${cn}」未命中该用户（HTTP ${byCn.status}）`);
    const edit = await api(page, 'PATCH', `/api/v1/admin/users/${id}`, { chineseName: '李四改名' });
    const list2 = await api(page, 'GET', `/api/v1/admin/users?keyword=${encodeURIComponent(uName)}&page=1&page_size=50`);
    const after = ((list2.data && list2.data.users) || []).find((u) => u.username === uName);
    check(edit.status === 200 && after && after.chineseName === '李四改名', `PATCH 修改中文名未持久化（HTTP ${edit.status}, 实际=${JSON.stringify(after && after.chineseName)}）`);
    const logs = await api(page, 'GET', '/api/v1/auth/me');
    // 管理员自身的 me 与登录响应字段
    check(logs.status === 200 && logs.data && logs.data.user && Object.prototype.hasOwnProperty.call(logs.data.user, 'chineseName'), `/auth/me 用户对象缺少 chineseName 字段`);
    // 用目标用户登录验证登录响应与 /auth/me
    const tbl = await page.evaluate(async ({ u, p }) => {
      const base = ((window.plugNmeetConfig && window.plugNmeetConfig.serverUrl) || window.location.origin).replace(/\/$/, '');
      const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: u, password: p }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.token) return { ok: false, status: r.status };
      const meR = await fetch(`${base}/api/v1/auth/me`, { headers: { Authorization: `Bearer ${d.token}` } });
      const me = await meR.json().catch(() => ({}));
      return { ok: true, status: r.status, loginChineseName: d.user ? d.user.chineseName : undefined, meChineseName: me.user ? me.user.chineseName : undefined };
    }, { u: uName, p: created.password });
    check(tbl.ok && tbl.loginChineseName === '李四改名' && tbl.meChineseName === '李四改名', `登录响应/${'/auth/me'} 中文名不一致（登录=${JSON.stringify(tbl.loginChineseName)}, me=${JSON.stringify(tbl.meChineseName)}）`);
    detail.loginAndMe = { loginChineseName: tbl.loginChineseName, meChineseName: tbl.meChineseName };
  }
  // 校验：64 rune 上限 & 超长 400
  const longOk = '中'.repeat(64);
  const longBad = '中'.repeat(65);
  const r64 = await api(page, 'POST', '/api/v1/admin/users', { username: `arb_64_${suffix}`.slice(0, 30), email: `arb64_${suffix}@example.com`, password: 'ArbTest!1aA1', role: 'user', chineseName: longOk });
  trackedUsernames.add(`arb_64_${suffix}`.slice(0, 30));
  const r65 = await api(page, 'POST', '/api/v1/admin/users', { username: `arb_65_${suffix}`.slice(0, 30), email: `arb65_${suffix}@example.com`, password: 'ArbTest!1aA1', role: 'user', chineseName: longBad });
  trackedUsernames.add(`arb_65_${suffix}`.slice(0, 30));
  check(r64.status === 200 && !(r64.data && r64.data.status === false), `64 字符中文名应接受（HTTP ${r64.status}）`);
  check(r65.status === 400, `65 字符中文名应返回 400（实际 HTTP ${r65.status}）`);
  detail.lengthChecks = { r64: r64.status, r65: r65.status };

  // 前端展示：用户管理表格中文名列与弹窗输入
  await page.goto(`${webBaseUrl}/portal.html#/manager?section=users`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  const body = await page.locator('[data-admin-shell] main').innerText().catch(() => '');
  check(body.includes(uName) || body.includes('李四改名'), '用户管理页未渲染测试用户/中文名（先等待列表加载）');
  const tableHeaders = await page.locator('[data-admin-shell] main table thead').innerText().catch(() => '');
  check(/中文名/.test(tableHeaders), `用户管理表格缺少「中文名」列（表头=${JSON.stringify(tableHeaders.slice(0, 120))}）`);
  // 打开新增用户弹窗，确认中文名输入存在
  const addBtn = page.locator('[data-admin-shell] main').getByRole('button', { name: /新增用户|添加用户|新建用户/ }).first();
  if (await addBtn.count()) {
    await addBtn.click();
    await page.waitForTimeout(500);
    const dialogText = await page.locator('[role="dialog"]').filter({ visible: true }).first().innerText().catch(() => '');
    check(dialogText.includes('中文名'), '新增用户弹窗缺少「中文名」输入项');
    await closeDialogs(page);
  } else fails.push('未找到新增用户按钮');
  await page.screenshot({ path: path.join(outDir, 'TC-RBAC-001-users-chinese-name.png') }).catch(() => {});
  return { fails, detail };
}

// =====================================================================
// TC-RBAC-002 默认落地页 & 侧边栏
// =====================================================================
async function caseDefaultLanding({ page, suffix }) {
  const fails = [];
  const detail = {};
  const check = (cond, msg) => { if (!cond) fails.push(msg); };
  // 1) admin 访问 #/manager：应落 sort 最小的有权限菜单
  const menusR = await api(page, 'GET', '/api/v1/admin/menus');
  const allMenus = (menusR.data && (menusR.data.menus || menusR.data.items || menusR.data)) || [];
  const active = (Array.isArray(allMenus) ? allMenus : []).filter((m) => !m.status || m.status === '正常' || m.status === 'active');
  const sorted = [...active].sort((a, b) => Number(a.sort) - Number(b.sort));
  const expectedKey = sorted[0] && (sorted[0].key || sorted[0].path);
  detail.adminMenus = sorted.map((m) => ({ key: m.key, sort: m.sort }));
  await page.goto(`${webBaseUrl}/portal.html#/manager`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  const hash1 = await page.evaluate(() => location.hash);
  check(/#\/manager\?section=/.test(hash1), `访问 #/manager 后未重写到带 section 的地址（实际=${hash1.slice(0, 80)}）`);
  if (expectedKey) check(hash1.includes(`section=${encodeURIComponent(expectedKey)}`), `admin 默认落地 section 应取 sort 最小项（期望 ${expectedKey}，实际=${hash1.slice(0, 120)}）`);
  else fails.push('无法读取菜单列表以校验默认落地项');

  // 2) 自定义角色仅有「系统管理」菜单权限时：默认落地到 settings，侧边栏仅显示该项
  const roleName = `arb_role_landing_${suffix}`;
  const roleResp = await createRole(page, { name: roleName, menuKeys: ['settings'], permissionCodes: ['settings:read'] });
  if (roleResp.status === 200 || roleResp.status === 201) {
    const role = roleResp.data && (roleResp.data.role || roleResp.data);
    if (role && role.id) trackedRoleIds.add(String(role.id)); else {
      const rl = await api(page, 'GET', '/api/v1/admin/roles');
      const rr = ((rl.data && (rl.data.roles || rl.data)) || []).find((r) => r.name === roleName);
      if (rr) trackedRoleIds.add(String(rr.id));
    }
    const uName = `arb_lan_${suffix}`.slice(0, 32);
    const u = await createUserWithRole(page, uName, role ? role.code : '', '');
    const ctx2 = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    const p2 = await ctx2.newPage();
    p2.setDefaultTimeout(12000);
    const lg = await loginInPage(p2, uName, u.password, '__arbTok2');
    check(lg.ok, `自定义角色用户登录失败（HTTP ${lg.status}）`);
    await p2.goto(`${webBaseUrl}/portal.html#/home`, { waitUntil: 'domcontentloaded' });
    await p2.waitForTimeout(800);
    await p2.evaluate(() => { location.hash = '#/manager'; });
    await p2.waitForTimeout(1500);
    const hash2 = await p2.evaluate(() => location.hash);
    check(hash2.includes('section=settings'), `仅有系统管理菜单权限的用户默认落地应为 settings（实际=${hash2.slice(0, 120)}）`);
    const navLabels = await p2.evaluate(() => Array.from(document.querySelectorAll('nav[aria-label="管理后台菜单"] button')).map((b) => (b.innerText || '').trim()).filter(Boolean));
    detail.limitedRoleSidebar = navLabels;
    check(navLabels.length === 1 && /系统管理/.test(navLabels[0] || ''), `侧边栏应只显示已授权的「系统管理」（实际=${JSON.stringify(navLabels)}）`);
    await p2.screenshot({ path: path.join(outDir, 'TC-RBAC-002-limited-sidebar.png') }).catch(() => {});
    await ctx2.close();
  } else {
    fails.push(`无法创建仅含系统管理权限的自定义角色（HTTP ${roleResp.status}）`);
  }

  // 3) 普通 user 角色访问 #/manager：无菜单权限时显示空状态，不跳回 users
  const userOnly = await createUserWithRole(page, `arb_empty_${suffix}`.slice(0, 32), 'user', '');
  const ctx3 = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const p3 = await ctx3.newPage();
  const lg3 = await loginInPage(p3, userOnly.user ? userOnly.user.username : `arb_empty_${suffix}`.slice(0, 32), userOnly.password, '__arbTok3');
  if (lg3.ok) {
    await p3.goto(`${webBaseUrl}/portal.html#/manager`, { waitUntil: 'domcontentloaded' });
    await p3.waitForTimeout(1500);
    const hash3 = await p3.evaluate(() => location.hash);
    const body3 = await p3.locator('body').innerText().catch(() => '');
    detail.emptyHash = hash3.slice(0, 120);
    check(!hash3.includes('section=users'), `无权限用户不应跳回 users（实际=${hash3.slice(0, 120)}）`);
    check(body3.includes('暂无可访问的管理菜单') || hash3.includes('#/home') || body3.includes('无权'), `无菜单权限用户应显示「暂无可访问的管理菜单」空状态或回门户首页（实际 hash=${hash3.slice(0, 80)}）`);
    await p3.screenshot({ path: path.join(outDir, 'TC-RBAC-002-empty-state.png') }).catch(() => {});
  } else {
    fails.push(`普通 user 用户登录失败（HTTP ${lg3.status}）`);
  }
  await ctx3.close();
  return { fails, detail };
}

// =====================================================================
// TC-RBAC-003 角色 CRUD 与授权
// =====================================================================
async function caseRolesCrud({ page, suffix }) {
  const fails = [];
  const detail = {};
  const builtinEvidence = {};
  detail.builtin = builtinEvidence;
  const check = (cond, msg) => { if (!cond) fails.push(msg); };
  const list0 = await api(page, 'GET', '/api/v1/admin/roles');
  const roles0 = (list0.data && (list0.data.roles || list0.data)) || [];
  check(list0.status === 200 && Array.isArray(roles0), `GET /admin/roles 失败（HTTP ${list0.status}）`);
  const adminR = roles0.find((r) => r.code === 'admin');
  const userR = roles0.find((r) => r.code === 'user');
  check(Boolean(adminR) && adminR.isBuiltin === true, '内置 admin 角色缺失或 isBuiltin!=true');
  check(Boolean(userR) && userR.isBuiltin === true, '内置 user 角色缺失或 isBuiltin!=true');
  detail.builtinCount = roles0.filter((r) => r.isBuiltin).length;
  check(adminR && Array.isArray(adminR.permissionCodes) && adminR.permissionCodes.length > 0, '内置 admin 应返回全部操作权限 code');
  check(userR && Array.isArray(userR.permissionCodes) && userR.permissionCodes.length === 0, `内置 user 不应有管理权限（实际=${JSON.stringify(userR && userR.permissionCodes)}）`);
  // 权限目录
  const permR = await api(page, 'GET', '/api/v1/admin/permissions');
  const groups = (permR.data && (permR.data.groups || permR.data.permissions || permR.data)) || [];
  check(permR.status === 200 && Array.isArray(groups) && groups.length >= 6, `GET /admin/permissions 目录异常（HTTP ${permR.status}, 分组数=${Array.isArray(groups) ? groups.length : 'n/a'}）`);
  const allPerms = [];
  for (const g of Array.isArray(groups) ? groups : []) for (const it of g.items || []) allPerms.push(it.code);
  for (const code of ['users:read', 'users:create', 'users:update', 'roles:read', 'roles:create', 'roles:update', 'roles:delete', 'settings:read', 'settings:update']) {
    check(allPerms.includes(code), `操作权限目录缺少 ${code}`);
  }
  // 自定义角色 CRUD
  const name = `arb_role_crud_${suffix}`;
  const created = await createRole(page, { name, description: '回归临时角色', menuKeys: ['users', 'history'], permissionCodes: ['users:read', 'history:read'] });
  check(created.status === 200 || created.status === 201, `创建自定义角色失败（HTTP ${created.status}）`);
  let role = created.data && (created.data.role || created.data);
  if (!role || !role.id) {
    const l = await api(page, 'GET', '/api/v1/admin/roles');
    role = ((l.data && (l.data.roles || l.data)) || []).find((r) => r.name === name);
  }
  check(Boolean(role && role.id), '创建后的自定义角色无法在列表中找到');
  if (role && role.id) {
    trackedRoleIds.add(String(role.id));
    check(role.isBuiltin === false, '自定义角色 isBuiltin 应为 false');
    check(Array.isArray(role.menuKeys) && role.menuKeys.includes('users') && role.menuKeys.includes('history'), `自定义角色 menuKeys 未保存（${JSON.stringify(role.menuKeys)}）`);
    check(Array.isArray(role.permissionCodes) && role.permissionCodes.includes('users:read') && role.permissionCodes.includes('history:read'), `自定义角色 permissionCodes 未保存（${JSON.stringify(role.permissionCodes)}）`);
    const dupName = await createRole(page, { name, menuKeys: [], permissionCodes: [] });
    check(dupName.status === 400, `重名角色应返回 400（实际 HTTP ${dupName.status}）`);
    const badKey = await createRole(page, { name: `arb_role_bad_${suffix}`, menuKeys: ['no_such_menu'], permissionCodes: ['users:read'] });
    check(badKey.status === 400, `非法 menuKey 应返回 400（实际 HTTP ${badKey.status}）`);
    const badPerm = await createRole(page, { name: `arb_role_badperm_${suffix}`, menuKeys: [], permissionCodes: ['no_such_perm'] });
    check(badPerm.status === 400, `非法 permissionCode 应返回 400（实际 HTTP ${badPerm.status}）`);
    const patched = await api(page, 'PATCH', `/api/v1/admin/roles/${role.id}`, { name: `${name}_x`, description: '改名', menuKeys: ['scheduled'], permissionCodes: ['scheduled:read'] });
    const afterP = (await api(page, 'GET', '/api/v1/admin/roles')).data;
    const rp = ((afterP && (afterP.roles || afterP)) || []).find((r) => r.id === role.id);
    check(patched.status === 200 && rp && rp.name === `${name}_x` && rp.menuKeys.includes('scheduled') && rp.permissionCodes.includes('scheduled:read'), `PATCH 修改名称/授权未持久化（HTTP ${patched.status}, name=${rp && rp.name}, menus=${JSON.stringify(rp && rp.menuKeys)}）`);
    // 内置角色（2027-01-02 规格 docs/architecture/user-feedback-20270102-fixes.md §2）：可编辑/授权（code 只读、
    // 不可删除、内置 admin 不可停用且须保留 roles:read+roles:update），编辑后即时生效，测完按快照原样恢复。
    const normPerm = (r) => ({ name: r.name, description: r.description || '', status: r.status, menuKeys: [...(r.menuKeys || [])].sort(), permissionCodes: [...(r.permissionCodes || [])].sort() });
    for (const builtin of [adminR, userR].filter(Boolean)) {
      const snap = normPerm(builtin);
      builtinEvidence[builtin.code] = { snapshot: snap, steps: {} };
      const ev = builtinEvidence[builtin.code].steps;
      const restore = async () => {
        const rr = await api(page, 'PATCH', `/api/v1/admin/roles/${builtin.id}`, { name: snap.name, description: snap.description, status: snap.status, menuKeys: snap.menuKeys, permissionCodes: snap.permissionCodes });
        check(rr.status === 200, `恢复内置角色 ${builtin.code} 快照失败（HTTP ${rr.status}）`);
      };
      try {
        // 内置角色仍不可删除（DELETE → 400）
        const de = await api(page, 'DELETE', `/api/v1/admin/roles/${builtin.id}`);
        ev.deleteStatus = de.status;
        check(de.status === 400, `删除内置角色 ${builtin.code} 应返回 400（实际 HTTP ${de.status}）`);
        // code 只读：PATCH 试图改 code → 400（且 code 不变）
        const badCode = await api(page, 'PATCH', `/api/v1/admin/roles/${builtin.id}`, { code: `${builtin.code}_hack` });
        ev.codeReadonlyStatus = badCode.status;
        check(badCode.status === 400, `修改内置角色 ${builtin.code} 的 code 应返回 400（实际 HTTP ${badCode.status}）`);
        // 重名校验（内置角色名唯一）
        const dup = await api(page, 'PATCH', `/api/v1/admin/roles/${builtin.id}`, { name: builtin.code === 'admin' ? userR.name : adminR.name });
        ev.duplicateNameStatus = dup.status;
        check(dup.status === 400, `内置角色 ${builtin.code} 改名为已存在角色名应返回 400（实际 HTTP ${dup.status}）`);
        if (builtin.code === 'admin') {
          // admin 不可停用
          const dis = await api(page, 'PATCH', `/api/v1/admin/roles/${builtin.id}`, { status: 'disabled' });
          ev.adminDisableStatus = dis.status;
          check(dis.status === 400, `停用内置 admin 角色应返回 400（实际 HTTP ${dis.status}）`);
          // 必须保留 roles:read + roles:update
          for (const must of ['roles:read', 'roles:update']) {
            const miss = await api(page, 'PATCH', `/api/v1/admin/roles/${builtin.id}`, { permissionCodes: snap.permissionCodes.filter((c) => c !== must) });
            ev[`adminMissing_${must.replace(':', '_')}`] = miss.status;
            check(miss.status === 400, `内置 admin 移除 ${must} 应返回 400（实际 HTTP ${miss.status}）`);
          }
          // 可编辑描述 + 菜单 + 权限集合（保留 roles:read/roles:update，其余保持快照值）
          const editablePerm = snap.permissionCodes;
          const pe = await api(page, 'PATCH', `/api/v1/admin/roles/${builtin.id}`, { description: `arb_内置管理员_${suffix}`, status: 'active', menuKeys: snap.menuKeys, permissionCodes: editablePerm });
          ev.adminEditStatus = pe.status;
          check(pe.status === 200, `编辑内置 admin 角色（描述/菜单/权限）应成功（实际 HTTP ${pe.status} ${String(pe.data && pe.data.msg || '').slice(0, 80)}）`);
          const afterAdmin = ((await api(page, 'GET', '/api/v1/admin/roles')).data.roles || []).find((r) => r.id === builtin.id);
          check(afterAdmin && afterAdmin.description === `arb_内置管理员_${suffix}` && JSON.stringify([...(afterAdmin.permissionCodes || [])].sort()) === JSON.stringify([...editablePerm].sort()), '内置 admin 编辑后的描述/权限未持久化');
          // 编辑后当前管理员仍能访问 RBAC 接口（即时生效，不锁死）
          const selfAfter = await api(page, 'GET', '/api/v1/admin/roles');
          ev.adminSelfAccessAfterEdit = selfAfter.status;
          check(selfAfter.status === 200, `调整内置 admin 权限后仍应可访问 /admin/roles（实际 HTTP ${selfAfter.status}）`);
        } else {
          // 内置 user 可编辑名称/描述并授权；授权后该角色用户可访问，收回后立即 403
          const uName = `arb_builtin_${suffix}`.slice(0, 32);
          const ru = await createUserWithRole(page, uName, 'user', '');
          if (ru.user && ru.user.id) {
            const loginUser = async () => {
              // 登录响应不返回明文 token（仅 httpOnly/Set-Cookie 或登录页写入 session），这里按 UI 同路径登录页读取会话（token 不落 JSON）
              const r = await page.evaluate(async ({ u, pw }) => {
                const base = (window.location.origin || '').replace(/\/+$/, '');
                const res = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: u, password: pw }) });
                const d = await res.json().catch(() => ({}));
                return { status: res.status, ok: res.ok && d && d.status !== false, token: d && d.token ? d.token : (res.ok ? '__cookie__' : '') };
              }, { u: uName, pw: ru.password });
              return r;
            };
            const lgBefore = await loginUser();
            check(lgBefore.status === 200 && Boolean(lgBefore.token), `临时普通用户登录失败（HTTP ${lgBefore.status}）`);
            if (lgBefore.token) {
              const before = await api(page, 'GET', '/api/v1/admin/roles', undefined, lgBefore.token);
              ev.userUnauthorizedStatus = before.status;
              check(before.status === 403 || before.status === 401, `未授权的内置 user 访问 /admin/roles 应被拒（实际 HTTP ${before.status}）`);
            }
            const editedName = `普通用户_${suffix}`;
            const gu = await api(page, 'PATCH', `/api/v1/admin/roles/${builtin.id}`, { name: editedName, description: `arb_授权_${suffix}`, status: 'active', menuKeys: ['users'], permissionCodes: ['users:read'] });
            ev.userGrantStatus = gu.status;
            check(gu.status === 200, `内置 user 授权应成功（实际 HTTP ${gu.status} ${String(gu.data && gu.data.msg || '').slice(0, 80)}）`);
            const afterU = ((await api(page, 'GET', '/api/v1/admin/roles')).data.roles || []).find((r) => r.id === builtin.id);
            check(afterU && afterU.name === editedName && (afterU.permissionCodes || []).includes('users:read') && (afterU.menuKeys || []).includes('users'), '内置 user 编辑后的名称/授权未持久化');
            if (lgBefore.token) {
              const after = await api(page, 'GET', '/api/v1/admin/users?page=1&page_size=5', undefined, lgBefore.token);
              ev.userAccessAfterGrant = after.status;
              check(after.status === 200, `授权后内置 user 应可访问对应接口 /admin/users（实际 HTTP ${after.status}）`);
            }
            const rv = await api(page, 'PATCH', `/api/v1/admin/roles/${builtin.id}`, { name: snap.name, description: snap.description, status: snap.status, menuKeys: [], permissionCodes: [] });
            ev.userRevokeStatus = rv.status;
            check(rv.status === 200, `收回内置 user 授权应成功（实际 HTTP ${rv.status}）`);
            if (lgBefore.token) {
              const revoked = await api(page, 'GET', '/api/v1/admin/users?page=1&page_size=5', undefined, lgBefore.token);
              ev.userAccessAfterRevoke = revoked.status;
              check(revoked.status === 403, `收回授权后内置 user 应立即失去权限（/admin/users 期望 403，实际 HTTP ${revoked.status}）`);
            }
          } else {
            check(false, `创建内置 user 验证账号失败（HTTP ${ru.status}）`);
          }
        }
      } finally {
        await restore();
        const back = ((await api(page, 'GET', '/api/v1/admin/roles')).data.roles || []).find((r) => r.id === builtin.id);
        ev.restoredMatchesSnapshot = Boolean(back && JSON.stringify(normPerm(back)) === JSON.stringify(snap));
        check(back && JSON.stringify(normPerm(back)) === JSON.stringify(snap), `内置角色 ${builtin.code} 恢复后与快照不一致`);
      }
    }
    // 引用保护：停用后仍被用户引用不能删除
    const refUser = await createUserWithRole(page, `arb_ref_${suffix}`.slice(0, 32), rp ? rp.code : role.code, '');
    const delUsed = await api(page, 'DELETE', `/api/v1/admin/roles/${role.id}`);
    check(delUsed.status === 400, `仍被用户使用的角色删除应返回 400（实际 HTTP ${delUsed.status}）`);
    // 改为无效角色：用户 PATCH role 校验保持
    const badRoleUser = await api(page, 'PATCH', `/api/v1/admin/users/${refUser.user && refUser.user.id}`, { role: 'superuser' });
    check(badRoleUser.status === 400, `PATCH 用户为不存在角色应返回 400（实际 HTTP ${badRoleUser.status}）`);
    // 停自定义角色后删除仍被引用 -> 400；解除引用后删除 200
    const disable = await api(page, 'PATCH', `/api/v1/admin/roles/${role.id}`, { status: 'disabled' });
    check(disable.status === 200, `停用自定义角色失败（HTTP ${disable.status}）`);
    if (refUser.user) await api(page, 'PATCH', `/api/v1/admin/users/${refUser.user.id}`, { role: 'user' });
    const delOk = await api(page, 'DELETE', `/api/v1/admin/roles/${role.id}`);
    check(delOk.status === 200, `解除引用后删除自定义角色应成功（实际 HTTP ${delOk.status}）`);
    if (delOk.status === 200) trackedRoleIds.delete(String(role.id));
  }
  // 后端契约（2027-01-02 规格 docs/architecture/user-feedback-20270102-fixes.md §2，已由上方实测验证）：
  //  - UpdateRole 不再因 IsBuiltin 整体拒绝；内置 admin 停用 / 去掉 roles:read|roles:update → 400；code 不可改；重名 400；
  //  - ResolveAccess 统一按角色 status+授权查库（内置 admin/user 不再硬编码），授权/收回即时生效；
  //  - DeleteRole 对内置角色仍返回 400；finally 按快照恢复内置角色并校验一致，不残留共享环境修改。
  detail.backendContract = {
    'models/product_admin_role.go UpdateRole': 'builtin 可改 name/description/status/menuKeys/permissionCodes；admin 不可停用且须保留 roles:read+roles:update；code 只读',
    'models/product_admin_role.go ResolveAccess': '统一读取 admin_roles.status + admin_role_menus/admin_role_permissions；status=disabled → 无权限',
    'models/product_admin_role.go DeleteRole': '内置角色仍返回 400',
  };
  return { fails, detail };
}

// =====================================================================
// TC-RBAC-004 权限强制校验与即时生效
// =====================================================================
async function caseRbacEnforce({ page, suffix }) {
  const fails = [];
  const detail = {};
  const check = (cond, msg) => { if (!cond) fails.push(msg); };
  const roleName = `arb_role_enforce_${suffix}`;
  const roleResp = await createRole(page, { name: roleName, menuKeys: ['users'], permissionCodes: ['users:read'] });
  let role = roleResp.data && (roleResp.data.role || roleResp.data);
  if (!role || !role.id) role = ((await api(page, 'GET', '/api/v1/admin/roles')).data.roles || []).find((r) => r.name === roleName);
  if (!role || !role.id) { fails.push(`无法创建测试角色（HTTP ${roleResp.status}）`); return { fails, detail }; }
  trackedRoleIds.add(String(role.id));
  const code = role.code;
  const uName = `arb_enforce_${suffix}`.slice(0, 32);
  const u = await createUserWithRole(page, uName, code, '');
  const browser = page.context().browser();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const p = await ctx.newPage();
  p.setDefaultTimeout(12000);
  try {
    const lg = await loginInPage(p, uName, u.password, '__arbE');
    check(lg.ok, `受限角色用户登录失败（HTTP ${lg.status}）`);
    if (lg.ok) {
      // 有 users:read → 200；无 users:create → 403；无 roles:read → 403；无 settings:read → 403
      const rUsers = await apiSlot(p, '__arbE', 'GET', '/api/v1/admin/users?page=1&page_size=10');
      check(rUsers.status === 200, `有 users:read 的列表应 200（实际 HTTP ${rUsers.status}）`);
      const rCreateUser = await apiSlot(p, '__arbE', 'POST', '/api/v1/admin/users', { username: `arb_deny_${suffix}`, email: `arb_deny_${suffix}@example.com`, password: 'ArbTest!1aA1', role: 'user' });
      check(rCreateUser.status === 403, `无 users:create 创建用户应 403（实际 HTTP ${rCreateUser.status}）`);
      const rRoles = await apiSlot(p, '__arbE', 'GET', '/api/v1/admin/roles');
      check(rRoles.status === 403, `无 roles:read 读取角色应 403（实际 HTTP ${rRoles.status}）`);
      const rSettings = await apiSlot(p, '__arbE', 'GET', '/api/v1/admin/system-settings');
      check(rSettings.status === 403, `无 settings:read 读取系统设置应 403（实际 HTTP ${rSettings.status}）`);
      const rPutSettings = await apiSlot(p, '__arbE', 'PUT', '/api/v1/admin/system-settings/meeting-notes', { provider: 'off' });
      check(rPutSettings.status === 403, `无 settings:update 修改系统设置应 403（实际 HTTP ${rPutSettings.status}）`);
      const meR = await apiSlot(p, '__arbE', 'GET', '/api/v1/auth/me');
      const myMenus = ((meR.data && meR.data.menus) || []).map((m) => m.key || m.path);
      const myPerms = (meR.data && meR.data.permissions) || [];
      check(myMenus.includes('users') && !myMenus.includes('settings'), `/auth/me 菜单应只含 users（实际=${JSON.stringify(myMenus)}）`);
      check(myPerms.includes('users:read') && !myPerms.includes('users:create'), `/auth/me permissions 应只含 users:read（实际=${JSON.stringify(myPerms)}）`);
      detail.beforeChange = { users: rUsers.status, createUser: rCreateUser.status, roles: rRoles.status, settings: rSettings.status, putSettings: rPutSettings.status, myMenus, myPerms };
      // 前端侧边栏只展示已授权菜单，且页面上不出现无权限操作按钮
      await p.goto(`${webBaseUrl}/portal.html#/manager?section=users`, { waitUntil: 'domcontentloaded' });
      await p.waitForTimeout(1500);
      const navLabels = await p.evaluate(() => Array.from(document.querySelectorAll('nav[aria-label="管理后台菜单"] button')).map((b) => (b.innerText || '').trim()).filter(Boolean));
      check(navLabels.length === 1 && /用户管理/.test(navLabels[0] || ''), `受限用户侧边栏应只显示用户管理（实际=${JSON.stringify(navLabels)}）`);
      const mainText = await p.locator('[data-admin-shell] main').innerText().catch(() => '');
      check(!/新增用户|添加用户|新建用户/.test(mainText), '无 users:create 权限时页面不应显示新增用户按钮');
      await p.screenshot({ path: path.join(outDir, 'TC-RBAC-004-limited-users.png') }).catch(() => {});
      // 即时生效：授予 users:create 后不重新登录，旧 token 再次创建应通过（200）并立即反映在 /auth/me
      const grant = await api(page, 'PATCH', `/api/v1/admin/roles/${role.id}`, { permissionCodes: ['users:read', 'users:create'] });
      check(grant.status === 200, `管理员授予 users:create 失败（HTTP ${grant.status}）`);
      // 授权后旧 token（不重新登录）应立即生效：不 reload 页面，仅用同一 window.__arbE token 调接口
      const me2 = await apiSlot(p, '__arbE', 'GET', '/api/v1/auth/me');
      check(((me2.data && me2.data.permissions) || []).includes('users:create'), '授权后 /auth/me 未即时反映 users:create（无需重新登录）');
      const createdName = `arb_granted_${suffix}`.slice(0, 30);
      trackedUsernames.add(createdName);
      const rCreate2 = await apiSlot(p, '__arbE', 'POST', '/api/v1/admin/users', { username: createdName, email: `${createdName}@example.com`, password: 'ArbTest!1aA1', role: 'user' });
      check(rCreate2.status === 200, `授权后旧 token 创建用户应成功（实际 HTTP ${rCreate2.status}）`);
      // 收回权限后立即 403
      const revoke = await api(page, 'PATCH', `/api/v1/admin/roles/${role.id}`, { permissionCodes: ['users:read'] });
      check(revoke.status === 200, `管理员收回 users:create 失败（HTTP ${revoke.status}）`);
      const rCreate3 = await apiSlot(p, '__arbE', 'POST', '/api/v1/admin/users', { username: `arb_revoked_${suffix}`.slice(0, 30), email: `arb_revoked_${suffix}@example.com`, password: 'ArbTest!1aA1', role: 'user' });
      check(rCreate3.status === 403, `收回权限后旧 token 再创建应 403（实际 HTTP ${rCreate3.status}）`);
      detail.dynamic = { afterGrant: rCreate2.status, afterRevoke: rCreate3.status };
    }
    // 内置 user 角色无任何管理权限
    const plain = await createUserWithRole(page, `arb_plain_${suffix}`.slice(0, 32), 'user', '');
    const lg2 = await loginInPage(p, plain.user ? plain.user.username : `arb_plain_${suffix}`.slice(0, 32), plain.password, '__arbPlain');
    if (lg2.ok) {
      const pm = await apiSlot(p, '__arbPlain', 'GET', '/api/v1/admin/users?page=1&page_size=5');
      check(pm.status === 403, `内置 user 访问 /admin/users 应 403（实际 HTTP ${pm.status}）`);
      const pr = await apiSlot(p, '__arbPlain', 'GET', '/api/v1/admin/roles');
      check(pr.status === 403, `内置 user 访问 /admin/roles 应 403（实际 HTTP ${pr.status}）`);
      const pme = await apiSlot(p, '__arbPlain', 'GET', '/api/v1/auth/me');
      const pMenus = (pme.data && pme.data.menus) || [];
      const pPerms = (pme.data && pme.data.permissions) || [];
      check(pMenus.length === 0 && pPerms.length === 0, `/auth/me 对内置 user 应返回空菜单与空权限（实际 menus=${JSON.stringify(pMenus)}, perms=${JSON.stringify(pPerms)}）`);
      detail.plainUser = { users: pm.status, roles: pr.status, menus: pMenus.length, perms: pPerms.length };
    } else fails.push(`普通 user 登录失败（HTTP ${lg2.status}）`);
    // 内置 admin 全通
    const adminOk = [];
    for (const [m, pth] of [['GET', '/api/v1/admin/users?page=1&page_size=5'], ['GET', '/api/v1/admin/roles'], ['GET', '/api/v1/admin/permissions'], ['GET', '/api/v1/admin/menus'], ['GET', '/api/v1/admin/system-settings']]) {
      const r = await api(page, m, pth);
      adminOk.push({ m, pth, status: r.status });
      check(r.status === 200, `内置 admin 访问 ${pth} 应 200（实际 HTTP ${r.status}）`);
    }
    detail.adminAllPass = adminOk;
  } finally {
    await ctx.close().catch(() => {});
  }
  return { fails, detail };
}

// =====================================================================
// TC-RBAC-005 系统管理页左对齐
// =====================================================================
async function caseLeftAlign({ page }) {
  const fails = [];
  const detail = { cards: [] };
  const check = (cond, msg) => { if (!cond) fails.push(msg); };
  await page.goto(`${webBaseUrl}/portal.html#/manager?section=settings`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const main = page.locator('[data-admin-shell] main').first();
  await main.getByText('会议纪要服务方案', { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(600);
  // 三张卡片：外观主题 / 邮箱 SMTP / 会议纪要服务方案标题所在卡片
  const info = await main.evaluate(() => {
    const headings = Array.from(document.querySelectorAll('[data-admin-shell] main h1, [data-admin-shell] main h2, [data-admin-shell] main h3, [data-admin-shell] main h4'));
    const targets = ['外观主题', '邮箱 SMTP', '会议纪要服务方案'];
    const out = [];
    for (const name of targets) {
      const h = headings.find((x) => (x.textContent || '').trim().includes(name));
      if (!h) { out.push({ name, found: false }); continue; }
      const card = h.closest('section') || h.closest('article') || h.closest('[class*="card" i]') || h.parentElement;
      const c = card || h;
      const cs = getComputedStyle(c);
      const centerAligned = cs.textAlign === 'center' || cs.textAlign === 'end' || cs.textAlign === 'right' || cs.alignItems === 'center';
      // 收集卡片内所有文本元素的 text-align / 居中判定
      const offenders = [];
      for (const el of c.querySelectorAll('*')) {
        if (!(el instanceof HTMLElement)) continue;
        const text = (el.textContent || '').trim();
        if (!text) continue;
        const st = getComputedStyle(el);
        const centered = st.textAlign === 'center' || st.textAlign === 'end' || st.textAlign === 'right';
        if (centered) offenders.push({ tag: el.tagName, text: text.slice(0, 24), align: st.textAlign });
      }
      out.push({
        name,
        found: true,
        tag: c.tagName,
        className: String(c.className || '').slice(0, 80),
        alignItems: cs.alignItems,
        textAlign: cs.textAlign,
        centerAligned,
        offenderCount: offenders.length,
        offenders: offenders.slice(0, 5),
      });
    }
    return out;
  });
  detail.cards = info;
  for (const c of info) {
    if (!c.found) { fails.push(`未找到「${c.name}」卡片标题`); continue; }
    check(!c.centerAligned, `「${c.name}」卡片存在居中/右对齐布局（alignItems=${c.alignItems}, textAlign=${c.textAlign}）`);
    check(c.offenderCount === 0, `「${c.name}」卡片内有 ${c.offenderCount} 个文本元素居中/右对齐：${JSON.stringify(c.offenders)}`);
  }
  await main.screenshot({ path: path.join(outDir, 'TC-RBAC-005-settings-left-align.png') }).catch(() => {});
  return { fails, detail };
}

// =====================================================================
// TC-RBAC-006 关闭会议纪要：设置三卡片选项 + 会议端提示且不发请求
// =====================================================================
/**
 * 自行创建的临时会议夹具（不依赖 registerViaUi 的 dev_code 提示）：
 * 本地 dev DB 写入临时普通用户 → 真实登录页 UI 登录 → 门户快速会议接口建房间 → 会议页 access_token 加入。
 * 语义与 verify-meeting-minutes-panel.createHostMeetingWithSpeech 对齐（preflight 启用/加入、等 #main-footer）。
 */
async function createArbMeeting(browser, label, { configureContext } = {}) {
  const suffix = `${Date.now().toString(36).slice(-6)}${Math.random().toString(36).slice(2, 4)}`;
  const uName = `arb_m_${label}_${suffix}`.replace(/[^a-z0-9_]/g, '').slice(0, 28);
  const uPwd = `ArbMeet!${suffix}aA1`;
  trackedUsernames.add(uName);
  const hash = execFileSync('python', ['-c', 'import bcrypt,sys; sys.stdout.write(bcrypt.hashpw(sys.argv[1].encode(), bcrypt.gensalt(rounds=10)).decode())', uPwd], { encoding: 'utf8' }).trim();
  if (!/^\$2[aby]\$\d\d\$/.test(hash)) throw new Error('生成本地临时会议账号口令哈希失败');
  dbSql(`INSERT INTO pnm_product_users (username,email,password_hash,role,status,email_verified_at,created_at,updated_at,chinese_name) VALUES ('${escSql(uName)}','${escSql(uName)}@example.invalid','${escSql(hash)}','user','active',NOW(3),NOW(3),NOW(3),'')`);
  // 经真实登录页 UI 登录拿到会话 token（不直接拼 localStorage）
  const pctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const pp = await pctx.newPage();
  pp.setDefaultTimeout(15000);
  await pp.goto(`${webBaseUrl}/portal.html#/login`, { waitUntil: 'domcontentloaded' });
  await pp.waitForTimeout(400);
  await pp.locator('#login-username').fill(uName);
  await pp.locator('#login-password').fill(uPwd);
  await pp.getByRole('button', { name: /^登录$/ }).first().click();
  await pp.waitForURL(/#\/home/, { timeout: 20000 }).catch(() => {});
  const portalToken = await pp.evaluate(() => localStorage.getItem('pnm_session') || sessionStorage.getItem('pnm_session') || '');
  await pctx.close().catch(() => {});
  if (!portalToken) throw new Error(`临时会议账号（${uName}）UI 登录未取得会话`);
  const q = await fixture.nodePortalApi(portalToken, 'POST', '/api/v1/meetings/quick', { title: `ARB测试_${label}_${suffix}` });
  if (!q.json?.room_id || !q.json?.token) throw new Error(`创建测试快速会议失败 HTTP ${q.status}`);
  const roomId = String(q.json.room_id);
  const meetingToken = q.json.token;
  arbRoomIds.add(roomId);
  try { fixture.trackedRoomIds?.add?.(roomId); } catch { /* ignore */ }
  try { fixture.createdRoomIds?.add?.(roomId); } catch { /* ignore */ }
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', permissions: ['microphone', 'camera'] });
  await configureContext?.(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  // 预检错误只记录（如逐字翻译 404），由调用方截图取证；不阻断后续观察
  page.on('response', (res) => {
    try { if (res.status() >= 400 && /\/(api|auth)\//.test(new URL(res.url()).pathname)) arbPreflightErrors.add(`${res.status()} ${new URL(res.url()).pathname}`); } catch { /* ignore */ }
  });
  const diag = { pageErrors: [], consoleErrors: [], failedRequests: [] };
  page.on('pageerror', (e) => { if (diag.pageErrors.length < 6) diag.pageErrors.push(String(e && e.message || e).slice(0, 200)); });
  page.on('console', (m) => {
    if (m.type() === 'error' && diag.consoleErrors.length < 6) {
      // 去掉可能含 access_token 的 URL 片段后再记录
      diag.consoleErrors.push(redact(m.text()).slice(0, 200));
    }
  });
  page.on('requestfailed', (req) => {
    if (diag.failedRequests.length < 6) diag.failedRequests.push(`${req.method()} ${redact(req.url()).slice(0, 120)} ${String(req.failure()?.errorText || '').slice(0, 40)}`);
  });
  await page.goto(`${webBaseUrl}/?access_token=${encodeURIComponent(meetingToken)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  // 预检页流程：启用麦克风和摄像头 → 关闭设备选择器（若有）→ 点 #startupJoinModal 内的「加入」→ 进入房间。
  // 先点「加入」再等待设备列表就绪；结束后若进房失败再退化为点「以仅收听模式加入」。
  const footerVisible = () => page.locator('#main-footer').isVisible().catch(() => false);
  if (!(await footerVisible())) {
    const enableBtn = page.getByRole('button', { name: /启用麦克风和摄像头/ }).first();
    if (await enableBtn.isVisible().catch(() => false)) {
      await enableBtn.click().catch(() => {});
      await page.waitForTimeout(2600);
    }
    const pc = page.locator('div[role="dialog"]:not(#startupJoinModal) button[aria-label="Close"]').first();
    if (await pc.isVisible().catch(() => false)) await pc.click().catch(() => {});
    await page.waitForTimeout(500);
    const join = page.locator('#startupJoinModal').getByText(/^(加入|Join)$/).first();
    if (await join.isVisible().catch(() => false)) await join.click({ force: true }).catch(() => {});
    await page.waitForTimeout(1200);
    const pc2 = page.locator('div[role="dialog"]:not(#startupJoinModal) button[aria-label="Close"]').first();
    if (await pc2.isVisible().catch(() => false)) await pc2.click().catch(() => {});
    if (!(await page.locator('#main-footer').waitFor({ state: 'visible', timeout: 6000 }).then(() => true).catch(() => false))) {
      // 兜底：如「加入」仍停留在预检页，点「以仅收听模式加入」（不涉及麦克风/摄像头，控件不变）
      const listenOnly = page.locator('#startupJoinModal').getByText(/以仅收听模式加入/).first();
      if (await listenOnly.isVisible().catch(() => false)) await listenOnly.click({ force: true }).catch(() => {});
    }
  }
  try {
    await page.locator('#main-footer').waitFor({ state: 'visible', timeout: 20000 });
  } catch (joinErr) {
    const bodyNow = await page.locator('body').innerText().catch(() => '');
    const firstMsg = String(joinErr && joinErr.message || joinErr).split(String.fromCharCode(10))[0].slice(0, 100);
    throw new Error(`会议预检后未进入房间（${firstMsg}；diag=${JSON.stringify(diag)}；url=${redact(page.url()).slice(0, 90)}；body=${bodyNow.replace(/\s+/g, ' ').slice(0, 160)}）`);
  }
  await page.waitForTimeout(1500);
  return { page, ctx, roomId, meetingToken, portalUsername: uName, diag };
}

async function caseMeetingNotesOff({ page }) {
  const fails = [];
  const detail = {};
  const check = (cond, msg) => { if (!cond) fails.push(msg); };
  if (!fixture) { fails.push('无法加载会议夹具 verify-meeting-minutes-panel.mjs'); return { fails, detail }; }
  let snapshotRaw = null;
  try { snapshotRaw = dbSql('SELECT meeting_notes_config FROM pnm_system_settings WHERE id=1;').trim(); } catch (e) { fails.push(`读取会议纪要配置快照失败：${String(e.message || e).slice(0, 80)}`); }
  try {
    // 1) 系统设置页面：三个方案卡片，含「关闭会议纪要服务」
    await page.goto(`${webBaseUrl}/portal.html#/manager?section=settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    const main = page.locator('[data-admin-shell] main').first();
    await main.getByText('会议纪要服务方案', { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    const text = await main.innerText().catch(() => '');
    check(text.includes('阿里百炼') && text.includes('会管服务'), '系统设置会议纪要服务方案缺少阿里百炼/会管服务卡片');
    check(text.includes('关闭会议纪要服务'), '系统设置会议纪要服务方案缺少第三选项「关闭会议纪要服务」');
    const offCard = page.locator('[data-admin-shell] main').getByText('关闭会议纪要服务', { exact: true }).first();
    if (await offCard.count()) {
      await offCard.click();
      await page.waitForTimeout(1200);
      const notes = (await api(page, 'GET', '/api/v1/admin/system-settings')).data?.meetingNotes || null;
      detail.afterClickOffCard = { provider: notes && notes.provider, enabled: notes && notes.enabled };
      check(notes && (notes.provider === 'off' || notes.enabled === false), `点击「关闭会议纪要服务」卡片后后端 meetingNotes 未关闭（provider=${notes && notes.provider}, enabled=${notes && notes.enabled}）`);
      // 关闭后字段表单隐藏，显示关闭说明
      const offText = await main.innerText().catch(() => '');
      const ctxText = await main.innerText().catch(() => '');
      const fieldsHidden = !/平台地址|workspaceId|API Key|App ID|App Secret/i.test(ctxText.replace(/关闭会议纪要服务[\s\S]{0,40}/g, ''));
      detail.fieldsHiddenWhenOff = fieldsHidden;
      check(fieldsHidden, '选择「关闭会议纪要服务」后仍显示供应商配置字段（应隐藏且不请求）');
      check(!offText.includes('workspaceId') && !/API Key/.test(offText), '关闭卡片仍包含 workspaceId/API Key 字段文案');
      await main.screenshot({ path: path.join(outDir, 'TC-RBAC-006-settings-off-card.png') }).catch(() => {});
    } else fails.push('未找到「关闭会议纪要服务」卡片');
    // 2) 接口：PUT provider=off 保留其他 provider 配置、enabled=false、GET 一致
    const before = (await api(page, 'GET', '/api/v1/admin/system-settings')).data?.meetingNotes || {};
    const cfgSnapshot = JSON.stringify(before.configs || {});
    const put = await api(page, 'PUT', '/api/v1/admin/system-settings/meeting-notes', { provider: 'off' });
    const after = (await api(page, 'GET', '/api/v1/admin/system-settings')).data?.meetingNotes || {};
    detail.putOff = { putStatus: put.status, provider: after.provider, enabled: after.enabled, configsPreserved: JSON.stringify(after.configs || {}) === cfgSnapshot };
    check(put.status === 200, `PUT meeting-notes provider=off 应 200（实际 HTTP ${put.status}）`);
    check(after.provider === 'off' && after.enabled === false, `关闭后 GET 应为 provider=off enabled=false（实际 provider=${after.provider}, enabled=${after.enabled}）`);
    check(JSON.stringify(after.configs || {}) === cfgSnapshot, '关闭时未保留其他 provider 配置（configs 发生变化）');
    // 房间信息暴露关闭状态
    const host = await createArbMeeting(page.context().browser(), 'off', {});
    if (!host || !host.roomId || !host.meetingToken) { fails.push('无法创建测试会议房间'); return { fails, detail }; }
    try {
      // 会议端：真实浏览器进入房间（夹具已完成加入前流程并打开底部工具栏），点击「会议纪要」，应出现中文关闭提示，且不发纪要/转写请求
      const rp = host.page;
      const notesRequests = [];
      rp.on('request', (req) => {
        const u = req.url();
        if (/(minutes|transcription|insights|summary)/i.test(u) && /\/api\//.test(u)) notesRequests.push(`${req.method()} ${u.split('?')[0].replace(/^https?:\/\/[^/]+/, '').slice(0, 80)}`);
      });
      const footer = rp.locator('#main-footer');
      await footer.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
      const btn = footer.locator('[data-toolbar-key="minutes"]').filter({ visible: true }).first();
      if (await btn.count()) {
        await (await btn.locator('button').count() ? btn.locator('button').first() : btn).click();
        const toast = await readToast(rp, '会议纪要已关闭，请联系管理员', 6000);
        detail.meetingToast = toast;
        check(Boolean(toast), '关闭状态下点击会议纪要未出现提示「会议纪要已关闭，请联系管理员」');
        await rp.waitForTimeout(800);
        const reqAfterClick = [...notesRequests];
        detail.notesRequests = reqAfterClick;
        check(reqAfterClick.length === 0, `关闭状态下点击会议纪要后仍发起纪要/转写请求：${JSON.stringify(reqAfterClick)}`);
      } else {
        fails.push('会议端未找到底部工具栏「会议纪要」入口');
      }
      await rp.screenshot({ path: path.join(outDir, 'TC-RBAC-006-meeting-notes-off-toast.png') }).catch(() => {});
    } finally {
      await host.ctx?.close().catch(() => {});
    }
  } catch (e) {
    fails.push(`执行异常：${String(e.message || e).slice(0, 160)}`);
  } finally {
    try {
      if (snapshotRaw) dbSql(`UPDATE pnm_system_settings SET meeting_notes_config='${escSql(snapshotRaw)}' WHERE id=1;`);
    } catch (e) { fails.push(`恢复会议纪要配置异常：${String(e.message || e).slice(0, 80)}`); }
  }
  return { fails, detail };
}

// =====================================================================
// TC-RBAC-007 移动端共享屏幕入口
// =====================================================================
async function caseMobileScreenShare({ page }) {
  const fails = [];
  const detail = {};
  const check = (cond, msg) => { if (!cond) fails.push(msg); };
  if (!fixture) { fails.push('无法加载会议夹具 verify-meeting-minutes-panel.mjs'); return { fails, detail }; }
  const host = await createArbMeeting(page.context().browser(), 'mob', { configureContext: async (ctx) => {
    // 模拟“不支持屏幕捕获”的移动端能力：getDisplayMedia 不存在
    await ctx.addInitScript(() => {
      try {
        const md = navigator.mediaDevices || {};
        const proxy = new Proxy(md, { get(t, k) { const v = t[k]; return k === 'getDisplayMedia' ? undefined : (typeof v === 'function' ? v.bind(t) : v); } });
        Object.defineProperty(navigator, 'mediaDevices', { value: proxy, configurable: true });
      } catch { /* ignore */ }
    });
  } });
  if (!host || !host.roomId || !host.meetingToken) { fails.push('无法创建测试会议房间'); return { fails, detail }; }
  detail.preflightErrors = [...arbPreflightErrors];
  try {
    const mp = host.page;
    await mp.screenshot({ path: path.join(outDir, 'TC-RBAC-007-pre-join.png') }).catch(() => {});
    await mp.setViewportSize({ width: 390, height: 844 });
    await mp.waitForTimeout(1500);
    await mp.screenshot({ path: path.join(outDir, 'TC-RBAC-007-mobile-joined.png') }).catch(() => {});
    await mp.waitForTimeout(1200);
    const footer = mp.locator('#main-footer');
    await footer.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    const entry = footer.locator('[data-toolbar-key="screenshare"]').filter({ visible: true }).first();
    const entryByLabel = footer.getByRole('button', { name: /共享屏幕|屏幕共享|Share Screen/ }).filter({ visible: true }).first();
    const entryVisible = (await entry.isVisible().catch(() => false)) || (await entryByLabel.isVisible().catch(() => false));
    detail.mobileEntryVisible = entryVisible;
    detail.mobileMediaDevices = await mp.evaluate(() => typeof navigator.mediaDevices?.getDisplayMedia).catch(() => 'unknown');
    check(entryVisible, '移动端不支持屏幕捕获时共享屏幕图标应仍然可见（不能一律隐藏）');
    if (entryVisible) {
      const target = (await entry.isVisible().catch(() => false)) ? (await entry.locator('button').count() ? entry.locator('button').first() : entry) : entryByLabel;
      await target.click();
      const toast = await readToast(mp, '当前设备暂不支持共享屏幕，请使用电脑端', 6000);
      detail.mobileToast = toast;
      check(Boolean(toast), '移动端不支持屏幕捕获时点击共享屏幕未提示「当前设备暂不支持共享屏幕，请使用电脑端」');
    }
    await mp.screenshot({ path: path.join(outDir, 'TC-RBAC-007-mobile-screenshare.png') }).catch(() => {});
    await host.ctx?.close().catch(() => {});
    // 桌面端能力检测正向：桌面视口下 getDisplayMedia 存在时应能触发（夹具 context 已注入 mock，不真实共享）
    const desk = await createArbMeeting(page.context().browser(), 'desk', { configureContext: async (ctx) => {
      await ctx.addInitScript(() => {
        window.__arbGdmCalls = 0;
        try { Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { value: async () => { window.__arbGdmCalls += 1; throw new Error('arb-mock'); }, configurable: true }); } catch { /* ignore */ }
      });
    } });
    try {
      if (!desk || !desk.roomId || !desk.meetingToken) { fails.push('无法创建桌面端测试会议房间'); return { fails, detail }; }
      const dp = desk.page;
      const dEntry = dp.locator('#main-footer [data-toolbar-key="screenshare"]').filter({ visible: true }).first();
      if (await dEntry.count()) {
        const dn = await dEntry.locator('button').count() ? dEntry.locator('button').first() : dEntry;
        await dn.click();
        await dp.waitForTimeout(1200);
        const calls = await dp.evaluate(() => window.__arbGdmCalls || 0);
        detail.desktopGdmCalls = calls;
        check(calls >= 1, '支持屏幕捕获的桌面端点击共享屏幕未调用 getDisplayMedia');
      } else fails.push('桌面端未找到共享屏幕入口');
      await dp.screenshot({ path: path.join(outDir, 'TC-RBAC-007-desktop-screenshare.png') }).catch(() => {});
    } finally { await desk?.ctx?.close().catch(() => {}); }
  } catch (e) {
    fails.push(`执行异常：${String(e.message || e).slice(0, 160)}`);
  } finally {
    await host?.ctx?.close().catch(() => {});
  }
  return { fails, detail };
}

// =====================================================================
// TC-RBAC-008 中文验证码邮件模板
// =====================================================================
async function caseChineseEmail() {
  const fails = [];
  const detail = {};
  const check = (cond, msg) => { if (!cond) fails.push(msg); };
  // 只读核对：后端中文模板常量（mailer.go，被第二处发送路径 product_email_code.go 共享调用）
  // + 运行态：通过本地 admin 的 SMTP 测试邮件接口向本地隔离收件箱（example.invalid，由隔离 SMTP 捕获）
  // 或读取 dev 容器配置记录 provider；不向真实邮箱发信、不输出邮箱/验证码。
  const files = ['upstream/plugnmeet-server/pkg/services/mailer/mailer.go'];
  const found = {};
  for (const rel of files) {
    try {
      const text = await readFile(path.join(repoRoot, rel), 'utf8');
      found[rel] = {
        subject: /VerificationCodeSubject\s*=\s*"云会议验证码"/.test(text),
        brand: text.includes('云会议（szmeet.whclaw.top）'),
        body: text.includes('您正在使用云会议') && text.includes('本次验证码为：') && text.includes('验证码 10 分钟内有效。请勿将验证码泄露给他人。') && text.includes('如非本人操作，请忽略本邮件。'),
      };
    } catch { found[rel] = { error: 'missing' }; }
  }
  // 第二处发送路径是否复用同一常量/同一正文（不再各自硬编码英文模板）
  let second = { usesShared: false, hasChineseFallback: false };
  try {
    const s2 = await readFile(path.join(repoRoot, 'upstream/plugnmeet-server/pkg/models/product_email_code.go'), 'utf8');
    second = {
      usesShared: s2.includes('mailer.VerificationCodeSubject') && s2.includes('mailer.VerificationCodeBody'),
      hasChineseFallback: /云会议验证码/.test(s2) && /szmeet\.whclaw\.top/.test(s2),
    };
  } catch { second = { error: 'missing' }; }
  // SMTP 测试邮件（复用中文模板）：systemsettings 的 sendSMTPEmail 主题/正文
  let smtpTest = { subjectChinese: false, bodyChinese: false, sharedTemplate: false };
  try {
    const s3 = await readFile(path.join(repoRoot, 'upstream/plugnmeet-server/pkg/services/systemsettings/model.go'), 'utf8');
    smtpTest = {
      subjectChinese: /\[\s*云会议\s*\]\s*SMTP\s*配置测试/.test(s3),
      bodyChinese: /云会议（szmeet\.whclaw\.top）/.test(s3),
      sharedTemplate: /VerificationCodeSubject|VerificationCodeBody/.test(s3),
    };
  } catch { smtpTest = { error: 'missing' }; }
  detail.templateSource = found;
  detail.secondPath = second;
  detail.smtpTest = smtpTest;
  for (const [rel, v] of Object.entries(found)) {
    check(v.subject && v.brand && v.body, `${rel} 中文验证码模板不完整（${JSON.stringify(v)}）`);
  }
  check(second.usesShared || second.hasChineseFallback, `第二处发送路径未复用中文验证码模板（${JSON.stringify(second)}）`);
  check(smtpTest.subjectChinese && smtpTest.bodyChinese, `SMTP 测试邮件未使用中文主题/正文（${JSON.stringify(smtpTest)}）`);
  // 运行态：记录当前 dev 配置的邮件 provider 与 from_name（脱敏，仅记录是否中文品牌名）
  let cfg = '';
  try { cfg = execFileSync('docker', ['exec', 'plugnmeet-dev-plugnmeet-api-1', 'cat', '/config.yaml'], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }); } catch { cfg = ''; }
  const provider = cfg.match(/^    provider:\s*["']?(smtp|log)["']?/m)?.[1] || 'unknown';
  const fromName = cfg.match(/^    from_name:\s*["']?([^"'\r\n]+)["']?/m)?.[1]?.trim() || '';
  detail.devMailProvider = provider;
  detail.fromNameIsChineseBrand = fromName === '云会议';
  check(fromName === '云会议', `本地 dev 配置 from_name 应为「云会议」（实际=${fromName ? '非云会议' : '缺失'}，provider=${provider}）`);
  return { fails, detail };
}

// =====================================================================
async function main() {
  const e2eRequire = createRequire(path.join(repoRoot, 'tools/e2e/package.json'));
  const { chromium } = e2eRequire('playwright');
  const { registerViaUi } = await import(`./../../../scripts/smoke-portal.mjs`).catch(() => import(`file:///${path.join(repoRoot, 'scripts/smoke-portal.mjs').replace(/\\/g, '/')}`));
  const browser = await chromium.launch({ headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  fixture = await import('./verify-meeting-minutes-panel.mjs').catch(() => null);
  const suffix = Date.now().toString(36).slice(-7);
  let admin = null;
  let recordCleanup = null;
  try {
    admin = await registerAndPromoteAdmin(browser, registerViaUi, suffix);
    const { page } = admin;
    const runners = [
      ['TC-RBAC-001', () => caseChineseName({ page, suffix })],
      ['TC-RBAC-002', () => caseDefaultLanding({ page, suffix })],
      ['TC-RBAC-003', () => caseRolesCrud({ page, suffix })],
      ['TC-RBAC-004', () => caseRbacEnforce({ page, suffix })],
      ['TC-RBAC-005', () => caseLeftAlign({ page })],
      ['TC-RBAC-006', () => caseMeetingNotesOff({ page })],
      ['TC-RBAC-007', () => caseMobileScreenShare({ page })],
      ['TC-RBAC-008', () => caseChineseEmail()],
    ];
    for (const [id, fn] of runners) {
      if (!shouldRun(id)) continue;
      try {
        const { fails, detail } = await fn();
        if (fails.length) detail.failReasons = fails.slice(0, 12);
        record(id, fails.length === 0, detail, {});
      } catch (e) {
        record(id, false, { failReasons: [`执行异常：${String(e && e.message ? e.message : e).slice(0, 200)}`], stack: safeError(e) }, {});
      }
    }
  } finally {
    // 先结束本脚本自建的临时会议房间（room/endRoom 仅对已加入房间有效，失败忽略）
    try {
      for (const rid of arbRoomIds) {
        if (fixture) await fixture.postSigned('/auth/room/endRoom', { room_id: rid }, 8000).catch(() => null);
      }
      if (arbRoomIds.size) await new Promise((r) => setTimeout(r, 1500));
    } catch { /* ignore */ }
    try {
      const rids = [...arbRoomIds].filter((r) => /^[0-9a-z-]{1,64}$/i.test(r)).map((r) => `'${escSql(r)}'`);
      if (rids.length) {
        try { dbSql(`DELETE FROM pnm_scheduled_meetings WHERE room_id IN (${rids.join(',')})`); } catch { /* ignore */ }
        try { dbSql(`DELETE FROM pnm_room_info WHERE roomId IN (${rids.join(',')})`); } catch { /* ignore */ }
      }
    } catch { /* ignore */ }
    try { cleanupTestData(); } catch (e) { console.error(redact(`测试数据清理失败：${String(e.message || e).slice(0, 120)}`)); }
    try {
      const mf = await import('./verify-meeting-minutes-panel.mjs');
      const cr = await mf.cleanupAll();
      recordCleanup = { ok: true, ...cr };
    } catch (e) { recordCleanup = { ok: false, error: String(e.message || e).slice(0, 120) }; }
    try { writeResults({ cleanup: recordCleanup }); } catch { /* ignore */ }
    if (admin) await admin.ctx.close().catch(() => {});
    await browser.close().catch(() => {});
  }
  const ran = onlyCase ? results.filter((r) => r.id === onlyCase) : results;
  console.log('\n==================== RBAC 批次用例汇总 ====================');
  for (const r of ran) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.id}  ${r.name}`);
  console.log(`通过 ${ran.filter((r) => r.pass).length} / ${ran.length}，失败 ${ran.filter((r) => !r.pass).length}，证据目录: ${outDir}`);
  process.exit(ran.length > 0 && ran.every((r) => r.pass) ? 0 : 1);
}

main().catch((err) => {
  console.error(redact(`RBAC 回归脚本异常终止：${err && err.stack ? err.stack : err}`));
  writeResults({ fatalError: String(err && err.message ? err.message : err) });
  process.exit(2);
});
