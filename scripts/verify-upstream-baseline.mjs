import { readFile } from 'node:fs/promises';
import { existsSync, statSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function containsGitDir(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git') return true;
    if (entry.isDirectory() && containsGitDir(path.join(dir, entry.name))) return true;
  }
  return false;
}

export function collectVersionMarkers(componentDir) {
  const markers = [];
  const pkgPath = path.join(componentDir, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
      if (typeof pkg.version === 'string' && pkg.version) markers.push({ file: 'package.json', version: pkg.version });
    } catch {
      markers.push({ file: 'package.json', version: '<invalid-json>' });
    }
  }
  const goVersionPath = path.join(componentDir, 'version', 'version.go');
  if (existsSync(goVersionPath)) {
    const text = readFileSync(goVersionPath, 'utf8');
    const match = /const\s+Version\s*=\s*"([^"]+)"/.exec(text);
    if (match) markers.push({ file: 'version/version.go', version: match[1] });
  }
  const manifestPath = path.join(componentDir, '.release-please-manifest.json');
  if (existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      if (typeof manifest['.'] === 'string' && manifest['.']) markers.push({ file: '.release-please-manifest.json', version: manifest['.'] });
    } catch {
      markers.push({ file: '.release-please-manifest.json', version: '<invalid-json>' });
    }
  }
  return markers;
}

export function resolveTarballUrls(repo, commit, proxy = '') {
  const direct = `https://api.github.com/repos/${repo}/tarball/${commit}`;
  const normalized = proxy.trim();
  if (!normalized) return [direct];
  const prefix = normalized.endsWith('/') ? normalized : `${normalized}/`;
  return [`${prefix}https://github.com/${repo}/archive/${commit}.tar.gz`, direct];
}

export function verifyUpstreamTrees(rootDir, lock) {
  const errors = validateLockfile(lock);
  if (errors.length > 0) return errors;
  for (const c of lock.components) {
    const componentDir = path.join(rootDir, c.path);
    const marker = path.join(componentDir, c.markerFile || 'go.mod');
    if (!existsSync(marker)) errors.push(`${c.name}: missing ${path.relative(rootDir, marker)}`);
    const license = path.join(componentDir, 'LICENSE');
    if (!existsSync(license) || statSync(license).size === 0) {
      errors.push(`${c.name}: missing or empty LICENSE`);
    }
    if (existsSync(componentDir) && containsGitDir(componentDir)) {
      errors.push(`${c.name}: nested .git directory found`);
    }
    const expectedVersion = c.tag.replace(/^v/, '');
    const markers = existsSync(componentDir) ? collectVersionMarkers(componentDir) : [];
    if (markers.length === 0) {
      errors.push(`${c.name}: no version marker (package.json/version/version.go/.release-please-manifest.json) found to verify against lock tag ${c.tag}`);
    }
    for (const marker of markers) {
      if (marker.version !== expectedVersion) {
        errors.push(`${c.name}: version mismatch in ${marker.file}: found ${marker.version}, lock tag expects ${c.tag}`);
      }
    }
  }
  return errors;
}

export function validateLockfile(lock) {
  const errors = [];
  if (!lock || typeof lock !== 'object' || !Array.isArray(lock.components)) {
    return ['lockfile must be an object with a components array'];
  }
  const seen = new Set();
  for (const c of lock.components) {
    if (!c || typeof c.name !== 'string' || c.name.length === 0) {
      errors.push('component missing name');
      continue;
    }
    if (seen.has(c.name)) errors.push(`duplicate component name: ${c.name}`);
    seen.add(c.name);
    if (typeof c.repo !== 'string' || !/^[^/]+\/[^/]+$/.test(c.repo)) {
      errors.push(`${c.name}: repo must be owner/name`);
    }
    if (typeof c.tag !== 'string' || !/^v\d+\.\d+\.\d+/.test(c.tag)) {
      errors.push(`${c.name}: tag must look like vX.Y.Z`);
    }
    if (typeof c.commit !== 'string' || !/^[0-9a-f]{40}$/.test(c.commit)) {
      errors.push(`${c.name}: commit must be a 40-character commit SHA`);
    }
    if (typeof c.path !== 'string' || !c.path.startsWith('upstream/')) {
      errors.push(`${c.name}: path must start with upstream/`);
    }
  }
  return errors;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const lock = JSON.parse(await readFile(path.join(rootDir, 'contracts/upstream.lock.json'), 'utf8'));
  const errors = existsSync(path.join(rootDir, 'upstream'))
    ? verifyUpstreamTrees(rootDir, lock)
    : validateLockfile(lock);
  if (errors.length > 0) {
    for (const e of errors) console.error(`ERROR: ${e}`);
    process.exit(1);
  }
  console.log(`upstream baseline valid: ${lock.components.length} components`);
}
