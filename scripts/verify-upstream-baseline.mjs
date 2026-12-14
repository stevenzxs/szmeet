import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  const errors = validateLockfile(lock);
  if (errors.length > 0) {
    for (const e of errors) console.error(`ERROR: ${e}`);
    process.exit(1);
  }
  console.log(`upstream lockfile valid: ${lock.components.length} components`);
}
