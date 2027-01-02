#!/usr/bin/env node
/**
 * 2027-01-02 用户三项测试反馈自动收录黑盒回归（TC-FB-001 ~ TC-FB-004）。
 * 来源：用户在 Home Chat 明确反馈的三项问题（test-bot 自动沉淀为可重复执行用例）：
 *   1) 注册/验证码邮件发件人显示「plugNmeet」，期望「云会议」；管理后台系统设置 SMTP 发件人名称字段是否存在/可改。
 *   2) 权限管理页内置「管理员」「普通用户」行的「编辑」「配置授权」入口被禁用 / 授权弹窗只读；期望从「只读」变为「可读可写」。
 *   3) 会议邀请链接（portal.html#/join/<roomId>）被局域网 Android 手机打开后的首页/落地页行为。
 *
 * 用法（仓库根目录执行）：
 *   node docs/test/verify-user-feedback-20270102.mjs                      # 全量
 *   node docs/test/verify-user-feedback-20270102.mjs --case TC-FB-001     # 单跑
 *   node docs/test/verify-user-feedback-20270102.mjs --out-dir <目录>      # 自定义证据目录
 *
 * 边界与安全：
 *  - 只访问本地 deploy/dev（默认 https://<DEV_PUBLIC_DOMAIN>）；拒绝公网地址；不走系统代理；
 *  - 原生 Chromium，校验 TLS 证书（不忽略证书错误）；
 *  - 只读检查 + 本地临时 admin 测试账号（fb_ 前缀，finally 精确清理），不改产品配置与产品源码；
 *  - 绝不向真实邮箱发送验证码，不注册新账号；不输出密码/token/Cookie/邮箱原值。
 */
import { randomUUID } from 'node:crypto';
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
for (const k of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy']) delete process.env[k];

const CASE_IDS = ['TC-FB-001', 'TC-FB-002', 'TC-FB-003', 'TC-FB-004'];
const CASE_NAMES = {
  'TC-FB-001': '验证码邮件发件人显示名称「plugNmeet」反馈：发件人应为「云会议」，且管理后台 SMTP 发件人名称字段可见/可修改',
  'TC-FB-002': '权限管理页内置管理员/普通用户：编辑与配置授权入口期望从「只读」变为「可读可写」',
  'TC-FB-003': '邀请链接 portal.html#/join/<roomId> 落地行为：已登录用户是否自动进入「加入会议」流程',
  'TC-FB-004': '邀请链接未登录/新设备落地行为：是否先登录，登录后是否自动进入加入会议流程',
};
const argv = process.argv.slice(2);
const caseIdx = argv.indexOf('--case');
const onlyCase = caseIdx >= 0 ? argv[caseIdx + 1] : null;
if (onlyCase && !CASE_IDS.includes(onlyCase)) {
  console.error(`未知用例 ${onlyCase}（可选：${CASE_IDS.join(', ')}）`);
  process.exit(2);
}
const outIdx = argv.indexOf('--out-dir');
const outDir = path.resolve(repoRoot, outIdx >= 0 ? argv[outIdx + 1] : 'artifacts/test-reports/fb-latest');
fs.mkdirSync(outDir, { recursive: true });
const shouldRun = (id) => !onlyCase || onlyCase === id;

function redact(s) {
  let out = String(s)
    .replace(/access_token=[^\s"'&)]+/g, 'access_token=<redacted>')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g, '<redacted-jwt>')
    .replace(/FbTest![A-Za-z0-9]+/g, '<redacted-pwd>')
    .replace(/Authorization[^\s,]{0,80}/g, 'Authorization=<redacted>')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<redacted-email>');
  const pw = envFile.MARIADB_ROOT_PASSWORD || '';
  if (pw) out = out.split(pw).join('<redacted>');
  return out;
}

const results = [];
function writeResults(extra = {}) {
  const list = onlyCase ? results.filter((r) => r.id === onlyCase) : results;
  const payload = redact(JSON.stringify({
    generatedAt: new Date().toISOString(),
    webBaseUrl,
    total: list.length,
    passed: list.filter((r) => r.pass).length,
    failed: list.filter((r) => !r.pass).length,
    results: list,
    ...extra,
  }));
  fs.writeFileSync(path.join(outDir, 'fb-results.json'), JSON.stringify(JSON.parse(payload), null, 2));
}
function record(id, pass, detail, evidence = {}) {
  // 注意：detail 为结构化对象（检查项/实测值），失败原因在 detail.fails 或 failDetail；不再用 redact(string) 截断。
  const r = { id, name: CASE_NAMES[id], pass: Boolean(pass), detail: JSON.parse(redact(JSON.stringify(detail === undefined ? null : detail))), evidence: JSON.parse(redact(JSON.stringify(evidence))) };
  results.push(r);
  const brief = r.pass ? '通过' : (Array.isArray(r.detail && r.detail.failReasons) && r.detail.failReasons.length ? r.detail.failReasons.join('；') : '未通过');
  console.log(`[${r.pass ? 'PASS' : 'FAIL'}] ${r.id} ${r.name} — ${brief}`);
  writeResults();
  return r;
}

const trackedUsernames = new Set();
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
const escSql = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

function insertLocalAdmin(username, password) {
  const hash = execFileSync('python', ['-c', 'import bcrypt,sys; sys.stdout.write(bcrypt.hashpw(sys.argv[1].encode(), bcrypt.gensalt(rounds=12)).decode())', password], { encoding: 'utf8' }).trim();
  if (!/^\$2[aby]\$\d\d\$/.test(hash)) throw new Error('生成本地临时账号口令哈希失败');
  dbSql(`INSERT INTO pnm_product_users (username,email,password_hash,role,status,email_verified_at,created_at,updated_at) VALUES ('${escSql(username)}','${escSql(username)}@example.invalid','${escSql(hash)}','admin','active',NOW(),NOW(),NOW())`);
  trackedUsernames.add(username);
}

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

async function loginViaUi(page, username, password) {
  await page.goto(`${webBaseUrl}/portal.html#/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('#login-username').waitFor({ state: 'visible', timeout: 20000 });
  await page.locator('#login-username').fill(username);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: /^登录$/ }).first().click();
  await page.waitForURL(/#\/home/, { timeout: 20000 });
}

async function openPermissionsPage(page) {
  await page.goto(`${webBaseUrl}/portal.html#/manager?section=permissions`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  // 若默认落到其他 section，则显式切换
  const heading = page.getByRole('heading', { name: '权限管理' }).first();
  if (!(await heading.isVisible().catch(() => false))) {
    await page.goto(`${webBaseUrl}/portal.html#/manager`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
    const nav = page.getByRole('button', { name: '权限管理' }).first();
    if (await nav.count()) await nav.click();
    await page.waitForTimeout(800);
  }
  await page.getByText('角色管理', { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(1200);
}

const safeError = (e) => redact(String(e && e.stack ? e.stack : e)).slice(0, 400);

// =====================================================================
// TC-FB-001 验证码邮件发件人显示名称
// =====================================================================
async function caseEmailFromName({ page }) {
  const fails = [];
  const detail = {};
  const check = (cond, msg) => { if (!cond) fails.push(msg); };
  // 1) 本地 dev DB 系统设置 SMTP fromName 当前值（只读；不打印地址等敏感项）
  let dbFromName = null;
  try {
    dbFromName = dbSql("SELECT COALESCE(JSON_UNQUOTE(JSON_EXTRACT(smtp_config, '$.fromName')), '') FROM pnm_system_settings WHERE id=1").trim();
  } catch (e) { detail.dbQueryError = redact(String(e.message || e)).slice(0, 120); }
  detail.systemSettingsSmtpFromName = dbFromName;
  // 2) 运行配置 /config.yaml product_auth.email.from_name
  let runtimeFromName = null;
  try {
    const out = execFileSync('docker', ['exec', 'plugnmeet-dev-plugnmeet-api-1', 'sh', '-c', "grep -A1 '^product_auth:' -n /config.yaml | head -1; awk '/^product_auth:/{f=1} f&&/from_name:/{print; exit}' /config.yaml"], { encoding: 'utf8', cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'] });
    const m = out.match(/from_name:\s*"?([^"\n]+)"?/);
    runtimeFromName = m ? m[1].trim() : null;
  } catch (e) { detail.runtimeConfigError = redact(String(e.message || e)).slice(0, 120); }
  detail.runtimeFromName = runtimeFromName;
  // 3) 代码路径确认（只读）：注册验证码邮件的发件人来源 = 管理员保存的 system-settings SMTP（authoritative）
  const codePath = {
    'product_email_code.go': 'sendVerificationCode() 优先 GetSMTPRuntimeConfig(ctx)（管理员保存的 SMTP 配置）→ mailer.SendSMTPMessage(*smtpCfg, ...)',
    'services/systemsettings/model.go': 'GetSMTPRuntimeConfig 从 pnm_system_settings.smtp_config 读取 FromName',
    'services/mailer/smtp.go': 'BuildSMTPMessage 写入 "From: <fromName> <<from>>" 头',
  };
  detail.codePath = codePath;

  // 4) UI：管理后台「系统管理」页是否提供 SMTP 发件人名称字段（可读/可写）
  let fromNameInputCount = 0;
  let settingsVisibleFromName = null;
  let systemSettingsSmtp = null;
  try {
    await page.goto(`${webBaseUrl}/portal.html#/manager?section=settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    const bodyText = await page.locator('body').innerText();
    detail.settingsPageHasSmtpCard = bodyText.includes('邮件验证码') || bodyText.includes('发件') || bodyText.includes('SMTP');
    fromNameInputCount = await page.locator('input[id*="fromName" i], input[name*="fromName" i], input[aria-label*="发件人" i], input[placeholder*="发件人"]').count();
    settingsVisibleFromName = await page.evaluate(() => {
      const labels = Array.from(document.querySelectorAll('label'));
      return labels.some((l) => /发件人名称|发件人/.test(l.textContent || ''));
    });
    systemSettingsSmtp = await api(page, 'GET', '/api/v1/admin/system-settings');
    const smtp = systemSettingsSmtp && systemSettingsSmtp.data && systemSettingsSmtp.data.smtp;
    detail.settingsSmtpFromName = smtp && typeof smtp.fromName === 'string' ? smtp.fromName : null;
    detail.settingsSmtpFromNamePresent = Boolean(smtp && 'fromName' in smtp);
    await page.screenshot({ path: path.join(outDir, 'TC-FB-001-system-settings.png') }).catch(() => {});
  } catch (e) { detail.uiError = redact(String(e.message || e)).slice(0, 120); }

  // 判定：
  //  - 期望（owner 反馈）：验证码邮件发件人显示「云会议」→ 运行时生效的 SMTP 配置（管理员保存的 system-settings 优先）必须为「云会议」；
  //  - 同时验证管理后台是否提供可编辑的发件人名称字段，若字段不存在则无法在界面修正该值。
  check(runtimeFromName === '云会议', `运行配置 product_auth.email.from_name 期望「云会议」（实际 ${JSON.stringify(runtimeFromName)}）`);
  check(dbFromName === '云会议', `管理员保存的 SMTP 配置（system-settings，注册验证码邮件 authoritative 来源）fromName 期望「云会议」（实际 ${JSON.stringify(dbFromName)}）`);
  check(detail.settingsSmtpFromNamePresent === true && detail.settingsSmtpFromName === '云会议', `GET /admin/system-settings smtp.fromName 期望「云会议」（实际 ${JSON.stringify(detail.settingsSmtpFromName)}）`);
  check(fromNameInputCount > 0 && settingsVisibleFromName === true, `管理后台系统设置页应提供「发件人名称」可编辑字段（输入框数=${fromNameInputCount}，标签存在=${settingsVisibleFromName}）`);
  return { fails, detail };
}

// =====================================================================
// TC-FB-002 权限管理页内置角色可读可写（owner 反馈）
// =====================================================================
async function caseBuiltinRolesWritable({ page }) {
  const fails = [];
  const detail = {};
  const check = (cond, msg) => { if (!cond) fails.push(msg); };
  await openPermissionsPage(page);
  await page.screenshot({ path: path.join(outDir, 'TC-FB-002-permissions-page.png') }).catch(() => {});

  // 读取角色列表 API：内置 admin / user 仍应为 isBuiltin=true（保护口径），便于报告区分
  const rolesR = await api(page, 'GET', '/api/v1/admin/roles');
  const roles = (rolesR.data && (rolesR.data.roles || rolesR.data)) || [];
  detail.builtinRoles = roles.filter((r) => r.isBuiltin).map((r) => ({ code: r.code, name: r.name, isBuiltin: r.isBuiltin, menus: (r.menuKeys || []).length, perms: (r.permissionCodes || []).length }));

  // 找到角色表格行：按角色名称/role code 定位
  const findRow = async (name) => {
    const row = page.locator('tr', { hasText: name }).filter({ has: page.locator('button') }).first();
    if (await row.count()) return row;
    return page.locator('article', { hasText: name }).filter({ has: page.locator('button') }).first();
  };
  const rows = {};
  for (const [key, name] of [['admin', '管理员'], ['user', '普通用户']]) {
    const row = await findRow(name);
    const exists = (await row.count()) > 0;
    rows[key] = { name, rowExists: exists };
    if (!exists) { check(false, `无法在权限管理页定位「${name}」角色行`); continue; }
    const editBtn = row.locator('button[aria-label="编辑角色"], button[title="编辑角色"], button[aria-label*="编辑角色"]').first();
    const authBtn = row.locator('button[aria-label="配置授权"], button[title="配置授权"], button[aria-label*="配置授权"]').first();
    const editCount = await editBtn.count();
    const authCount = await authBtn.count();
    rows[key].editButtonExists = editCount > 0;
    rows[key].authButtonExists = authCount > 0;
    rows[key].editDisabled = editCount > 0 ? await editBtn.isDisabled() : null;
    rows[key].editAriaDisabled = editCount > 0 ? await editBtn.getAttribute('aria-disabled') : null;
    rows[key].authDisabled = authCount > 0 ? await authBtn.isDisabled() : null;
    // 期望：编辑与配置授权入口均为可点击（不被 disabled / aria-disabled 禁用）
    check(editCount > 0 && rows[key].editDisabled === false && rows[key].editAriaDisabled !== 'true', `内置「${name}」编辑入口期望可点击（存在=${editCount}，disabled=${rows[key].editDisabled}，aria-disabled=${rows[key].editAriaDisabled}）`);
    check(authCount > 0 && rows[key].authDisabled === false, `内置「${name}」配置授权入口期望可点击（存在=${authCount}，disabled=${rows[key].authDisabled}）`);

    // 打开配置授权弹窗：检查复选框是否 disabled、提示语、是否有保存按钮
    if (authCount > 0) {
      await authBtn.click().catch(() => {});
      await page.waitForTimeout(800);
      const dialog = page.locator('[data-slot="dialog-content"]').last();
      const dialogText = (await dialog.count()) ? await dialog.innerText().catch(() => '') : '';
      const disabledCheckboxes = await dialog.locator('input[type="checkbox"][disabled], button[role="checkbox"][disabled], [role="checkbox"][aria-disabled="true"], [data-slot="checkbox"][disabled]').count();
      const totalCheckboxes = await dialog.locator('input[type="checkbox"], button[role="checkbox"], [role="checkbox"], [data-slot="checkbox"]').count();
      rows[key].authDialog = {
        opened: dialogText.length > 0,
        textHead: dialogText.replace(/\s+/g, ' ').slice(0, 120),
        totalCheckboxes,
        disabledCheckboxes,
        hasSaveButton: /保存/.test(dialogText),
        hasCloseOnly: /关闭/.test(dialogText) && !/保存/.test(dialogText),
        hasReadonlyHint: /不可编辑|始终拥有全部菜单/.test(dialogText),
      };
      await page.screenshot({ path: path.join(outDir, `TC-FB-002-auth-dialog-${key}.png`) }).catch(() => {});
      check(dialogText.length > 0, `内置「${name}」配置授权弹窗未能打开`);
      check(totalCheckboxes > 0 && disabledCheckboxes === 0, `内置「${name}」配置授权弹窗复选框期望可写（总数=${totalCheckboxes}，禁用=${disabledCheckboxes}）`);
      check(rows[key].authDialog.hasSaveButton === true && rows[key].authDialog.hasCloseOnly === false, `内置「${name}」配置授权弹窗底部应提供「保存」按钮（hasSaveButton=${rows[key].authDialog.hasSaveButton}）`);
      check(rows[key].authDialog.hasReadonlyHint === false, `内置「${name}」配置授权弹窗不应再出现只读提示「管理员始终拥有全部菜单与操作权限，不可编辑」/「不可编辑」`);
      // 真实保存：不改变勾选状态（不会触发后端保护/权限变化）直接点「保存」，验证 PATCH 成功并写回
      if (rows[key].authDialog.hasSaveButton) {
        const saveBtn = dialog.locator('button:has-text("保存")').last();
        const [saveResp] = await Promise.all([
          page.waitForResponse((r) => /\/api\/v1\/admin\/roles\/[^/]+$/.test(r.url()) && r.request().method() === 'PATCH', { timeout: 10000 }).catch(() => null),
          saveBtn.click().catch(() => {}),
        ]);
        rows[key].authSave = {
          status: saveResp ? saveResp.status() : 0,
          method: 'PATCH /api/v1/admin/roles/<id>',
        };
        await page.waitForTimeout(900);
        const stillOpen = (await dialog.count()) > 0 && (await dialog.isVisible().catch(() => false));
        rows[key].authSave.dialogClosedAfterSave = !stillOpen;
        const dialogErrText = stillOpen ? ((await dialog.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').slice(0, 160) : '';
        rows[key].authSave.dialogErrText = dialogErrText;
        check(rows[key].authSave.status === 200, `内置「${name}」配置授权点「保存」应成功（PATCH 实际 HTTP ${rows[key].authSave.status}${dialogErrText ? `，弹窗提示=${dialogErrText}` : ''}）`);
        check(rows[key].authSave.dialogClosedAfterSave === true, `内置「${name}」配置授权保存成功后弹窗应关闭（后端 200 后仍停留）`);
        await page.screenshot({ path: path.join(outDir, `TC-FB-002-auth-dialog-${key}-after-save.png`) }).catch(() => {});
      }
      // 关闭弹窗（保存成功后已关闭时此步为 no-op）
      await dialog.locator('button[aria-label="Close"], button:has-text("关闭"), button:has-text("取消")').last().click().catch(() => {});
      await page.waitForTimeout(400);
    }

    // 点击编辑角色：期望打开编辑弹窗且字段可编辑（非只读）
    if (editCount > 0 && rows[key].editDisabled === false) {
      await editBtn.click().catch(() => {});
      await page.waitForTimeout(700);
      const dialog = page.locator('[data-slot="dialog-content"]').last();
      const dialogText = (await dialog.count()) ? await dialog.innerText().catch(() => '') : '';
      const nameInput = dialog.locator('#role-edit-name').first();
      const descInput = dialog.locator('#role-edit-description').first();
      rows[key].editDialog = {
        opened: dialogText.length > 0,
        textHead: dialogText.replace(/\s+/g, ' ').slice(0, 100),
        nameEditable: (await nameInput.count()) > 0 ? !(await nameInput.isDisabled()) : null,
        descEditable: (await descInput.count()) > 0 ? !(await descInput.isDisabled()) : null,
        hasSaveButton: /保存/.test(dialogText),
      };
      check(rows[key].editDialog.opened && rows[key].editDialog.nameEditable === true, `内置「${name}」编辑弹窗应可编辑角色名称（opened=${rows[key].editDialog.opened}，nameEditable=${rows[key].editDialog.nameEditable}）`);
      await page.screenshot({ path: path.join(outDir, `TC-FB-002-edit-dialog-${key}.png`) }).catch(() => {});
      await dialog.locator('button[aria-label="Close"], button:has-text("取消"), button:has-text("关闭")').last().click().catch(() => {});
      await page.waitForTimeout(300);
    }
  }
  detail.rows = rows;

  // 后端契约（2027-01-02 规格 docs/architecture/user-feedback-20270102-fixes.md §2）：
  //  - UpdateRole 不再因 IsBuiltin 整体拒绝；内置 admin 停用 / 去掉 roles:read|roles:update → 400；code 不可改；重名 400；
  //  - ResolveAccess 统一按角色 status+授权查库（内置 admin/user 不再硬编码）；
  //  - DeleteRole 对内置角色仍返回 400。详细后端契约由 TC-RBAC-003 覆盖并恢复快照。
  detail.backendContract = {
    'models/product_admin_role.go UpdateRole': 'builtin 可改 name/description/status/menuKeys/permissionCodes；admin 不可停用且须保留 roles:read+roles:update；code 只读',
    'models/product_admin_role.go ResolveAccess': '统一读取 admin_roles.status + admin_role_menus/admin_role_permissions；status=disabled → 无权限',
    'models/product_admin_role.go DeleteRole': '内置角色仍返回 400',
  };
  return { fails, detail };
}

// =====================================================================
// TC-FB-003 邀请链接（已登录用户）落地行为
// =====================================================================
async function makeActiveRoom(page) {
  // 用临时 admin 在浏览器内创建快速会议，得到运行中 room_id，然后结束它
  return page.evaluate(async () => {
    const base = (window.plugNmeetConfig && window.plugNmeetConfig.serverUrl) || window.location.origin;
    const t = localStorage.getItem('pnm_session') || sessionStorage.getItem('pnm_session') || '';
    const post = (p, b) => fetch(`${base.replace(/\/$/, '')}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` }, body: JSON.stringify(b || {}) }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => ({})) }));
    const created = await post('/api/v1/meetings/quick', { title: 'fb_邀请链接回归' });
    if (created.status !== 200 || !created.data || !created.data.room_id) return { ok: false, status: created.status, msg: created.data && created.data.msg };
    const rid = created.data.room_id;
    // 邀请链接格式：与 scheduleUtils.buildMeetingLink 和 admin meeting_link 一致
    const link = `${location.origin}/portal.html#/join/${rid}`;
    return { ok: true, roomId: rid, link };
  });
}

async function caseInviteLinkAuthed({ page }) {
  const fails = [];
  const detail = {};
  const check = (cond, msg) => { if (!cond) fails.push(msg); };
  const room = await makeActiveRoom(page);
  if (!room.ok) { check(false, `创建临时快速会议失败：HTTP ${room.status} ${room.msg || ''}`); return { fails, detail }; }
  detail.roomId = room.roomId;
  detail.link = `${webBaseUrl}/portal.html#/join/<roomId>`;
  // 新开页面模拟「手机点开邀请链接」的已登录浏览器：复制当前登录态 token 到新 context 不可跨 context，
  // 因此在同一 context 打开新页签：localStorage 同源共享。
  const invitePage = await page.context().newPage();
  invitePage.setDefaultTimeout(12000);
  try {
    await invitePage.goto(`${webBaseUrl}/portal.html#/join/${room.roomId}`, { waitUntil: 'domcontentloaded' });
    await invitePage.waitForTimeout(2500);
    const landedUrl = invitePage.url();
    const bodyText = (await invitePage.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
    const dialogVisible = await invitePage.locator('[data-slot="dialog-content"], [role="dialog"]').filter({ visible: true }).count();
    const dialogText = dialogVisible ? (await invitePage.locator('[data-slot="dialog-content"], [role="dialog"]').filter({ visible: true }).first().innerText().catch(() => '')).replace(/\s+/g, ' ') : '';
    const roomInputPrefilled = await invitePage.locator('#join-dlg-room, #home-room-input').evaluateAll((els) => els.map((e) => e.value)).catch(() => []);
    detail.landedUrl = landedUrl.replace(/access_token=[^\s"'&)]+/, 'access_token=<redacted>');
    detail.landedHash = await invitePage.evaluate(() => location.hash).catch(() => '');
    detail.bodyHead = bodyText.slice(0, 140);
    detail.dialogVisible = dialogVisible;
    detail.dialogTextHead = dialogText.slice(0, 120);
    detail.roomInputValues = roomInputPrefilled;
    detail.pageTitle = await invitePage.title().catch(() => '');
    await invitePage.screenshot({ path: path.join(outDir, 'TC-FB-003-invite-landing-authed.png') }).catch(() => {});

    // 期望（邀请链接语义）：用户点开邀请链接后应直接进入该会议的「加入会议」流程（自动弹出加入会议弹窗并预填会议号，
    // 或自动 join 进入会议页面），而不是停在「我的会议」首页且会议号未预填。
    const autoJoined = /access_token=/.test(invitePage.url());
    const joinDialogWithRoom = dialogVisible > 0 && dialogText.includes('加入会议') && roomInputPrefilled.some((v) => String(v) === String(room.roomId));
    const homeInputPrefilled = roomInputPrefilled.some((v) => String(v) === String(room.roomId));
    check(autoJoined || joinDialogWithRoom || homeInputPrefilled,
      `点开邀请链接后未进入加入会议流程（落地 hash=${detail.landedHash}，弹窗=${dialogVisible}，会议号预填=${JSON.stringify(roomInputPrefilled)}；应为自动打开加入会议弹窗并预填 ${room.roomId} 或直接入会）`);
  } finally {
    await invitePage.close().catch(() => {});
  }
  // 清理：结束临时快速会议（通过 API endRoom；随后 DB 清理兜底）
  try {
    // 清理：结束临时快速会议并删除测试房间记录
    dbSql(`UPDATE pnm_room_info SET is_running=0 WHERE roomId='${escSql(room.roomId)}'`).toString();
  } catch { /* ignore */ }
  try { dbSql(`DELETE FROM pnm_room_info WHERE roomId='${escSql(room.roomId)}'`); } catch { /* ignore */ }
  return { fails, detail };
}

// =====================================================================
// TC-FB-004 邀请链接（未登录新设备）落地行为
// =====================================================================
async function caseInviteLinkAnon({ browser, roomId, adminUsername, adminPassword }) {
  const fails = [];
  const detail = {};
  const check = (cond, msg) => { if (!cond) fails.push(msg); };
  if (!roomId) { check(false, '缺少运行中的临时会议号（上一用例未创建成功）'); return { fails, detail }; }
  const anonCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', isMobile: true, hasTouch: true });
  const p = await anonCtx.newPage();
  p.setDefaultTimeout(12000);
  try {
    await p.goto(`${webBaseUrl}/portal.html#/join/${roomId}`, { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(2500);
    const landedUrl = p.url();
    const bodyText = (await p.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
    detail.landedUrl = landedUrl.replace(/access_token=[^\s"'&)]+/, 'access_token=<redacted>');
    detail.landedHash = await p.evaluate(() => location.hash).catch(() => '');
    detail.bodyHead = bodyText.slice(0, 160);
    detail.pageTitle = await p.title().catch(() => '');
    await p.screenshot({ path: path.join(outDir, 'TC-FB-004-invite-landing-anon-mobile.png') }).catch(() => {});
    // 未登录设备点开邀请链接：期望先落到登录页，并在登录后保留目标会议进入加入流程（至少应引导到登录而非直接 404/空白）
    const showsLogin = (await p.locator('#login-username').count()) > 0 && bodyText.includes('登录');
    check(showsLogin, `未登录设备点开邀请链接应展示登录页（实际 hash=${detail.landedHash}，body=${detail.bodyHead.slice(0, 80)}）`);
    if (showsLogin) {
      // 登录页是否携带 join 目标提示？记录 hash 是否被改写为 #/login 丢掉了 roomId
      detail.loginPreservesTarget = /join\//.test(detail.landedHash);
      // 登录后回跳（2027-01-02 规格 §3）：真实在未登录设备 UI 用临时 admin 登录，
      // 期望回到 #/join/<roomId>、自动打开加入会议弹窗并预填会议号，登录参数被消费清除。
      await p.locator('#login-username').fill(adminUsername);
      await p.locator('#login-password').fill(adminPassword);
      await Promise.all([
        p.waitForFunction(() => !location.hash.startsWith('#/login'), null, { timeout: 15000 }).catch(() => null),
        p.getByRole('button', { name: /^登录$/ }).first().click(),
      ]);
      await p.waitForTimeout(2200);
      const afterHash = await p.evaluate(() => location.hash).catch(() => '');
      detail.afterLoginHash = afterHash.replace(/access_token=[^&]+/, 'access_token=<redacted>');
      const afterBody = (await p.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
      const visibleDialogs = p.locator('[data-slot="dialog-content"], [role="dialog"]').filter({ visible: true });
      const afterDialogVisible = await visibleDialogs.count();
      const afterDialogText = afterDialogVisible ? ((await visibleDialogs.first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ') : '';
      const afterInputs = await p.locator('#join-dlg-room, #home-room-input').evaluateAll((els) => els.map((e) => e.value)).catch(() => []);
      detail.afterLogin = {
        hash: detail.afterLoginHash,
        dialogVisible: afterDialogVisible,
        dialogTextHead: afterDialogText.slice(0, 120),
        roomInputValues: afterInputs,
        returnedToJoin: afterHash.includes(`/join/${roomId}`),
        redirectParamConsumed: !/[?&]redirect=/.test(afterHash),
      };
      await p.screenshot({ path: path.join(outDir, 'TC-FB-004-after-login-mobile.png') }).catch(() => {});
      check(detail.afterLogin.returnedToJoin || afterInputs.some((v) => String(v) === String(roomId)),
        `未登录点邀请链接登录后应回跳到原会议 #/join/${roomId}（实际 hash=${detail.afterLoginHash.slice(0, 140)}）`);
      check(afterDialogVisible > 0 && afterDialogText.includes('加入会议') && afterInputs.some((v) => String(v) === String(roomId)),
        `登录回跳后应自动打开「加入会议」弹窗并预填会议号（弹窗=${afterDialogVisible}，输入框值=${JSON.stringify(afterInputs)}）`);
      check(detail.afterLogin.redirectParamConsumed === true, `登录成功后登录重定向参数应被清除（实际 hash=${detail.afterLoginHash.slice(0, 140)}）`);
    }
  } finally {
    await anonCtx.close().catch(() => {});
  }
  return { fails, detail };
}

async function main() {
  const e2eRequire = createRequire(path.join(repoRoot, 'tools/e2e/package.json'));
  const { chromium } = e2eRequire('playwright');
  const browser = await chromium.launch({ headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const suffix = randomUUID().replace(/-/g, '').slice(0, 8);
  const adminName = `fb_admin_${suffix}`;
  const adminPassword = `FbTest!${suffix}aA1`;
  let adminCtx = null;
  let roomIdForAnon = null;
  try {
    insertLocalAdmin(adminName, adminPassword);
    adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
    const page = await adminCtx.newPage();
    page.setDefaultTimeout(15000);
    await loginViaUi(page, adminName, adminPassword);

    const runners = [
      ['TC-FB-001', () => caseEmailFromName({ page })],
      ['TC-FB-002', () => caseBuiltinRolesWritable({ page })],
      ['TC-FB-003', () => caseInviteLinkAuthed({ page })],
      ['TC-FB-004', () => caseInviteLinkAnon({ browser, roomId: roomIdForAnon, adminUsername: adminName, adminPassword })],
    ];
    for (const [id, fn] of runners) {
      if (!shouldRun(id)) continue;
      try {
        const { fails, detail } = await fn();
        if (id === 'TC-FB-003' && detail && detail.roomId) roomIdForAnon = detail.roomId;
        if (fails.length) detail.failReasons = fails;
        record(id, fails.length === 0, detail, {});
      } catch (e) {
        record(id, false, { failReasons: [`执行异常：${String(e && e.message ? e.message : e).slice(0, 180)}`], stack: safeError(e) }, {});
      }
    }
  } finally {
    try {
      if (trackedUsernames.size) {
        dbSql(`DELETE FROM pnm_product_users WHERE username IN (${[...trackedUsernames].map((u) => `'${escSql(u)}'`).join(',')})`);
      }
    } catch (e) { console.error(redact(`测试账号清理失败：${String(e.message || e).slice(0, 120)}`)); }
    if (roomIdForAnon) {
      try { dbSql(`UPDATE pnm_room_info SET is_running=0 WHERE roomId='${escSql(roomIdForAnon)}'`); } catch { /* ignore */ }
      try { dbSql(`DELETE FROM pnm_room_info WHERE roomId='${escSql(roomIdForAnon)}'`); } catch { /* ignore */ }
    }
    // 兜底：清理本脚本产生的临时房间记录（只按本脚本房间标题/本脚本 admin 用户名派生范围，不碰共享数据）
    try {
      if (trackedUsernames.size) {
        const rows = dbSql(`SELECT id,roomId FROM pnm_room_info WHERE room_title='fb_邀请链接回归' OR room_title LIKE '%fb_admin_%'`).trim().split('\n').filter(Boolean);
        for (const row of rows) {
          const [, rid] = row.split('\t');
          if (rid) { try { dbSql(`UPDATE pnm_room_info SET is_running=0 WHERE roomId='${escSql(rid)}'`); } catch { /* ignore */ } }
        }
      }
    } catch { /* ignore */ }
    writeResults({ cleanup: { accounts: trackedUsernames.size, rooms: roomIdForAnon ? 1 : 0 } });
    if (adminCtx) await adminCtx.close().catch(() => {});
    await browser.close().catch(() => {});
  }
  const ran = onlyCase ? results.filter((r) => r.id === onlyCase) : results;
  console.log('\n==================== 用户反馈用例汇总 ====================');
  for (const r of ran) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.id}  ${r.name}`);
  console.log(`通过 ${ran.filter((r) => r.pass).length} / ${ran.length}，失败 ${ran.filter((r) => !r.pass).length}，证据目录: ${outDir}`);
  process.exit(ran.length > 0 && ran.every((r) => r.pass) ? 0 : 1);
}

main().catch((err) => {
  console.error(redact(`用户反馈回归脚本异常终止：${err && err.stack ? err.stack : err}`));
  writeResults({ fatalError: String(err && err.message ? err.message : err) });
  process.exit(2);
});
