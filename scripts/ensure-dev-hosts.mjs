#!/usr/bin/env node
/**
 * 确保电脑本机能直接通过 DEV_PUBLIC_DOMAIN 访问本地 HTTPS 服务。
 * 背景：本机 WSL2 mirrored 网络默认 hostAddressLoopback=false，Windows 自己无法通过 LAN IP 回环到 WSL 监听的端口；
 * 公网 DNS 中 DEV_PUBLIC_DOMAIN 指向 LAN IP 供手机局域网访问，而电脑本机通过 hosts 把该域名指到 127.0.0.1（两者互不冲突）。
 *
 * 已管理员运行时直接追加；非管理员运行时给出一条可直接复制的管理员 PowerShell 命令并以退出码 3 提示需授权执行。
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { appendFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PUBLIC_DOMAIN, parseEnv } from './render-dev-config.mjs';

export function findHostsMapping(hostsContent, domain) {
  const target = domain.toLowerCase();
  for (const rawLine of hostsContent.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    const ip = parts[0];
    const names = parts.slice(1).map((n) => n.toLowerCase());
    if (names.includes(target)) return { present: true, ip, loopback: ip === '127.0.0.1' || ip === '::1' };
  }
  return { present: false, ip: null, loopback: false };
}

export function mergeProxyOverride(existing, domain) {
  const entries = String(existing || '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!entries.some((e) => e.toLowerCase() === domain.toLowerCase())) {
    entries.push(domain);
  }
  return entries.join(';');
}

function readRegValue(name) {
  try {
    const out = execFileSync(
      'reg',
      ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings', '/v', name],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const m = out.match(new RegExp(`${name}\\s+REG_\\w+\\s+([^\\r\\n]+)`));
    return m ? m[1].trim() : '';
  } catch {
    return '';
  }
}

/**
 * When a Windows user proxy is enabled (e.g. Clash on 127.0.0.1), domain requests bypass only if the domain
 * is in ProxyOverride (127.* / 192.168.* bypass rules do not match domain hostnames). HKCU needs no admin rights.
 */
export function ensureUserProxyBypass(domain) {
  if (process.platform !== 'win32') return false;
  const enabled = readRegValue('ProxyEnable');
  if (!enabled.endsWith('0x1')) return true;
  const current = readRegValue('ProxyOverride');
  const merged = mergeProxyOverride(current, domain);
  if (merged === current) return true;
  try {
    execFileSync(
      'reg',
      ['add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings', '/v', 'ProxyOverride', '/t', 'REG_SZ', '/d', merged, '/f'],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    // Notify running WinINet/Chromium processes that proxy settings changed.
    execFileSync('powershell.exe', [
      '-NoProfile', '-Command',
      'Add-Type -Namespace WinInet -Name Opt -MemberDefinition \'[DllImport("wininet.dll")] public static extern bool InternetSetOption(System.IntPtr h, int opt, System.IntPtr buf, int len);\'; [WinInet.Opt]::InternetSetOption([System.IntPtr]::Zero, 39, [System.IntPtr]::Zero, 0) | Out-Null; [WinInet.Opt]::InternetSetOption([System.IntPtr]::Zero, 37, [System.IntPtr]::Zero, 0) | Out-Null',
    ], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000 });
    console.log(`Added ${domain} to Windows user ProxyOverride (bypass proxy for LAN domain on this PC).`);
  } catch (err) {
    console.warn(`ProxyOverride updated in registry (refresh notification skipped: ${err.message.split('\n')[0]})`);
  }
  return true;
}

export function isElevatedWindows() {
  try {
    const out = execFileSync('whoami', ['/groups'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    // S-1-16-12288 = High Mandatory Level (elevated administrator token)
    return out.includes('S-1-16-12288');
  } catch {
    return false;
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const envPath = path.join(rootDir, 'deploy/dev/.env');
  const dotEnv = existsSync(envPath) ? parseEnv(await readFile(envPath, 'utf8')) : {};
  const domain = process.env.DEV_PUBLIC_DOMAIN || dotEnv.DEV_PUBLIC_DOMAIN || DEFAULT_PUBLIC_DOMAIN;

  if (process.platform !== 'win32') {
    console.log(`Non-Windows host: ensure ${domain} resolves to 127.0.0.1 locally (or LAN IP when loopback works).`);
    process.exit(0);
  }

  const hostsPath = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/drivers/etc/hosts');
  ensureUserProxyBypass(domain);
  const content = await readFile(hostsPath, 'utf8');
  const existing = findHostsMapping(content, domain);
  if (existing.present && existing.loopback) {
    console.log(`hosts and proxy bypass ready for ${domain} — host PC access to https://${domain} is ready.`);
    process.exit(0);
  }

  if (existing.present && !existing.loopback) {
    console.warn(`hosts already has a non-loopback entry for ${domain} -> ${existing.ip}; leaving existing line unchanged.`);
    process.exit(3);
  }

  if (!isElevatedWindows()) {
    const psCmd = `Add-Content -Path "$env:windir\\System32\\drivers\\etc\\hosts" -Value "127.0.0.1 ${domain}" -Encoding ASCII`;
    console.error(`电脑本机 hosts 尚未映射 ${domain} 到 127.0.0.1（WSL mirrored 模式本机回环需要）。`);
    console.error('请在「管理员 PowerShell」中执行下面这一行后重试：\n');
    console.error(psCmd + '\n');
    process.exit(3);
  }

  const suffix = content.endsWith('\n') ? '' : '\n';
  await appendFile(hostsPath, `${suffix}127.0.0.1 ${domain}\n`, 'utf8');
  console.log(`Added "127.0.0.1 ${domain}" to ${hostsPath}.`);
}
