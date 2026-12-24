#!/usr/bin/env node
/**
 * 通用前端源码侧品牌/全局资源引用审计器（零第三方依赖，Node >= 18）
 *
 * 适用框架：React / Vue / Angular / Svelte / 原生 HTML-MPA / CSS/SCSS/LESS，与打包器无关。
 * 设计原则：
 *  - 纯源码审计：只扫描源码文本与源资源二进制，不读 dist/build，不启动浏览器、不访问 Docker；
 *  - 白名单反证收敛：不靠“尽量多找旧名字”的黑名单，而是规定“只有白名单文件允许碰品牌资源”；
 *  - 配置驱动：项目差异全部放在 JSON 配置里，本脚本可原样复制到任何项目使用。
 *
 * 用法：
 *   node brand-source-audit.mjs --config <config.json> [--root <项目根目录>] [--json]
 *
 * 也可在任意测试框架（Vitest/Jest/node:test）中作为库调用：
 *   import { runAudit } from './brand-source-audit.mjs';
 *   const result = runAudit(config, projectRoot); // => { ok, checkedFiles, checkedAssets, violations }
 */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.vue', '.svelte', '.html', '.css', '.scss', '.less'];
const DEFAULT_EXCLUDE_DIRS = ['node_modules', '.git', 'dist', 'build', '.next', 'out', 'coverage', '__tests__', '__mocks__', '__snapshots__'];

const toPosix = (p) => p.split(path.sep).join('/');

function normalizeRel(p) {
  return toPosix(p).replace(/^\.\//, '');
}

function isMatchInList(relPosix, list = []) {
  for (const item of list) {
    const entry = normalizeRel(item);
    if (entry.endsWith('/')) {
      if (relPosix.startsWith(entry)) return true;
    } else if (relPosix === entry) {
      return true;
    }
  }
  return false;
}

function isDirExcluded(relPosix, excludeDirs) {
  for (const dir of excludeDirs) {
    const d = normalizeRel(dir).replace(/\/$/, '');
    if (relPosix === d || relPosix.startsWith(`${d}/`) || relPosix.includes(`/${d}/`)) return true;
  }
  return false;
}

function walkSourceFiles(absDir, rootDir, opts, out = []) {
  if (!fs.existsSync(absDir)) return out;
  const { extensions, excludeDirs } = opts;
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const full = path.join(absDir, entry.name);
    const rel = normalizeRel(path.relative(rootDir, full));
    if (entry.isDirectory()) {
      if (isDirExcluded(rel, excludeDirs) || isDirExcluded(entry.name, excludeDirs)) continue;
      walkSourceFiles(full, rootDir, opts, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!extensions.includes(ext)) continue;
      if (isDirExcluded(rel, excludeDirs)) continue;
      out.push(rel);
    }
  }
  return out.sort();
}

/**
 * @param {object} config 审计配置
 * @param {string} rootDir 项目根目录（所有 root 相对路径以此为基准）
 */
export function runAudit(config, rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  const extensions = (config.extensions || DEFAULT_EXTENSIONS).map((e) => e.toLowerCase());
  const excludeDirs = [...new Set([...DEFAULT_EXCLUDE_DIRS, ...(config.excludeDirs || [])])];
  const roots = config.roots && config.roots.length ? config.roots : ['src'];
  const rules = config.rules || [];
  const assetChecks = config.assetChecks || [];

  const files = new Set();
  for (const r of roots) {
    const abs = path.isAbsolute(r) ? r : path.join(root, r);
    for (const rel of walkSourceFiles(abs, root, { extensions, excludeDirs })) files.add(rel);
  }
  const sortedFiles = [...files].sort();
  const contents = new Map();

  const ruleResults = [];
  const assetResults = [];
  const allViolations = [];

  for (const rule of rules) {
    const ruleViolations = [];
    const regexFlags = rule.flags || 'g';
    let pattern = null;
    try {
      pattern = new RegExp(rule.pattern, regexFlags);
    } catch (err) {
      const msg = `[${rule.name}] 规则 pattern 正则不合法: ${err.message}`;
      ruleResults.push({ type: rule.type, name: rule.name, ok: false, violations: [msg] });
      allViolations.push(msg);
      continue;
    }

    if (rule.type === 'allowlist') {
      for (const rel of sortedFiles) {
        if (isMatchInList(rel, rule.exclude)) continue;
        if (!contents.has(rel)) contents.set(rel, fs.readFileSync(path.join(root, rel), 'utf8'));
        const text = contents.get(rel);
        pattern.lastIndex = 0;
        const m = pattern.exec(text);
        if (m && !isMatchInList(rel, rule.allowed)) {
          ruleViolations.push(`${rel}: 命中「${rule.name}」非白名单引用（匹配 "${String(m[0]).slice(0, 80)}"）`);
        }
      }
    } else if (rule.type === 'forbid') {
      for (const rel of sortedFiles) {
        if (isMatchInList(rel, rule.exclude)) continue;
        if (!contents.has(rel)) contents.set(rel, fs.readFileSync(path.join(root, rel), 'utf8'));
        const text = contents.get(rel);
        pattern.lastIndex = 0;
        const m = pattern.exec(text);
        if (m) {
          ruleViolations.push(`${rel}: 命中禁用模式「${rule.name}」（匹配 "${String(m[0]).slice(0, 80)}"）`);
        }
      }
    } else if (rule.type === 'requireInMatch') {
      const fileRe = new RegExp(rule.files || '.*', 'g');
      for (const rel of sortedFiles) {
        fileRe.lastIndex = 0;
        if (!fileRe.test(rel)) continue;
        if (isMatchInList(rel, rule.exclude)) continue;
        if (!contents.has(rel)) contents.set(rel, fs.readFileSync(path.join(root, rel), 'utf8'));
        const text = contents.get(rel);
        pattern.lastIndex = 0;
        if (!pattern.test(text)) {
          ruleViolations.push(`${rel}: 缺少必须包含的内容「${rule.name}」`);
        }
      }
    } else {
      ruleViolations.push(`配置错误：未知规则类型 "${rule.type}"（支持 allowlist / forbid / requireInMatch）`);
    }

    ruleResults.push({ type: rule.type, name: rule.name, ok: ruleViolations.length === 0, violations: ruleViolations });
    allViolations.push(...ruleViolations.map((v) => `[${rule.name}] ${v}`));
  }

  for (const item of assetChecks) {
    const abs = path.isAbsolute(item.file) ? item.file : path.join(root, item.file);
    const problems = [];
    if (!fs.existsSync(abs)) {
      problems.push(`文件不存在: ${item.file}`);
    } else {
      const buf = fs.readFileSync(abs);
      const sha = createHash('sha256').update(buf).digest('hex');
      if (item.sha256 && sha !== item.sha256.toLowerCase()) problems.push(`SHA-256 不匹配（期望 ${item.sha256}，实际 ${sha}）`);
      if (Array.isArray(item.notSha256) && item.notSha256.some((s) => s.toLowerCase() === sha)) {
        problems.push(`仍是禁用/旧版文件哈希 ${sha}`);
      }
      if (typeof item.minBytes === 'number' && buf.length < item.minBytes) problems.push(`文件体积过小（${buf.length}B < ${item.minBytes}B），疑似空文件/占位`);
    }
    assetResults.push({ file: item.file, ok: problems.length === 0, violations: problems });
    for (const p of problems) allViolations.push(`[资源文件 ${item.file}] ${p}`);
  }

  return {
    ok: allViolations.length === 0,
    checkedFiles: sortedFiles.length,
    checkedAssets: assetChecks.length,
    ruleResults,
    assetResults,
    violations: allViolations,
  };
}

function loadJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function isMainModule() {
  try {
    return process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const argv = process.argv.slice(2);
  const cIdx = argv.indexOf('--config');
  if (cIdx < 0 || !argv[cIdx + 1]) {
    console.error('用法: node brand-source-audit.mjs --config <config.json> [--root <项目根目录>] [--json]');
    process.exit(2);
  }
  const configPath = path.resolve(argv[cIdx + 1]);
  const rIdx = argv.indexOf('--root');
  const rootDir = rIdx >= 0 && argv[rIdx + 1] ? path.resolve(argv[rIdx + 1]) : process.cwd();
  const asJson = argv.includes('--json');

  const config = loadJson(configPath);
  const result = runAudit(config, rootDir);

  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`源码品牌/资源审计（root=${rootDir}，扫描源码文件 ${result.checkedFiles} 个，资源文件 ${result.checkedAssets} 个）`);
    for (const r of result.ruleResults) {
      console.log(`  ${r.ok ? '[PASS]' : '[FAIL]'} 规则 [${r.type}] ${r.name}${r.ok ? '' : `（${r.violations.length} 处违规）`}`);
    }
    for (const a of result.assetResults) {
      console.log(`  ${a.ok ? '[PASS]' : '[FAIL]'} 资源文件 ${a.file}${a.ok ? '' : ` — ${a.violations.join('; ')}`}`);
    }
    if (result.violations.length) {
      console.log('\n违规明细：');
      for (const v of result.violations) console.log(`  - ${v}`);
    }
    console.log(`\n汇总：${result.ok ? '全部通过 ✅' : '存在漏改/违规 ❌'}（规则违规与资源问题共 ${result.violations.length} 条）`);
  }
  process.exit(result.ok ? 0 : 1);
}
