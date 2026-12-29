import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateLockfile, verifyUpstreamTrees, resolveTarballUrls } from './verify-upstream-baseline.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('upstream.lock.json pins exact plugNmeet release commits', async () => {
  const raw = await readFile(path.join(rootDir, 'contracts/upstream.lock.json'), 'utf8');
  const lock = JSON.parse(raw);
  assert.deepEqual(validateLockfile(lock), []);

  const byName = new Map(lock.components.map((c) => [c.name, c]));
  assert.equal(byName.get('plugnmeet-server')?.repo, 'mynaparrot/plugNmeet-server');
  assert.equal(byName.get('plugnmeet-server')?.tag, 'v2.5.7');
  assert.equal(byName.get('plugnmeet-server')?.commit, 'f84dd8b0144c64543ed0735daf19b6b6ec10c9a8');

  assert.equal(byName.get('plugnmeet-client')?.repo, 'mynaparrot/plugNmeet-client');
  assert.equal(byName.get('plugnmeet-client')?.tag, 'v2.5.6');
  assert.equal(byName.get('plugnmeet-client')?.commit, '3f56d49936eebe2a49605878000cdb480c028f96');

  assert.equal(byName.get('plugnmeet-recorder')?.repo, 'mynaparrot/plugNmeet-recorder');
  assert.equal(byName.get('plugnmeet-recorder')?.tag, 'v2.3.2');
  assert.equal(byName.get('plugnmeet-recorder')?.commit, 'aaaf9ba29bebd9c53798a659640fb59eea0b2704');
});

test('gitattributes enforces LF line endings across platforms', async () => {
  const attrs = await readFile(path.join(rootDir, '.gitattributes'), 'utf8');
  assert.match(attrs, /^\* text=auto eol=lf$/m);
});

test('validateLockfile rejects malformed commits and duplicate components', () => {
  const errors = validateLockfile({
    components: [
      { name: 'plugnmeet-server', repo: 'mynaparrot/plugNmeet-server', tag: 'v2.5.7', commit: 'abc', path: 'upstream/plugnmeet-server' },
      { name: 'plugnmeet-server', repo: 'mynaparrot/plugNmeet-server', tag: 'v2.5.7', commit: 'f84dd8b0144c64543ed0735daf19b6b6ec10c9a8', path: 'upstream/plugnmeet-server' },
    ],
  });
  assert.ok(errors.some((e) => e.includes('40-character commit SHA')));
  assert.ok(errors.some((e) => e.includes('duplicate component name')));
});

test('verifyUpstreamTrees finds all imported sources and MIT licenses without nested .git', async () => {
  const raw = await readFile(path.join(rootDir, 'contracts/upstream.lock.json'), 'utf8');
  const lock = JSON.parse(raw);
  assert.deepEqual(verifyUpstreamTrees(rootDir, lock), []);
});

test('verifyUpstreamTrees rejects source trees whose version markers do not match lock tags', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'upstream-baseline-test-'));
  try {
    const componentDir = path.join(tmp, 'upstream/plugnmeet-client');
    await mkdir(componentDir, { recursive: true });
    await writeFile(path.join(componentDir, 'LICENSE'), 'MIT\n');
    await writeFile(path.join(componentDir, 'package.json'), JSON.stringify({ name: 'x', version: '2.6.1' }));
    const lock = {
      components: [
        { name: 'plugnmeet-client', repo: 'mynaparrot/plugNmeet-client', tag: 'v2.5.6', commit: 'b'.repeat(40), path: 'upstream/plugnmeet-client', markerFile: 'package.json' },
      ],
    };
    const errors = verifyUpstreamTrees(tmp, lock);
    assert.ok(errors.some((e) => e.includes('version mismatch') && e.includes('package.json')));
    await writeFile(path.join(componentDir, 'package.json'), JSON.stringify({ name: 'x', version: '2.5.6' }));
    assert.deepEqual(verifyUpstreamTrees(tmp, lock), []);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('resolveTarballUrls uses ghproxy archive URL first with direct GitHub fallback', () => {
  const sha = 'f84dd8b0144c64543ed0735daf19b6b6ec10c9a8';
  const urls = resolveTarballUrls('mynaparrot/plugNmeet-server', sha, 'https://ghproxy.stevenzxs.cn/');
  assert.deepEqual(urls, [
    `https://ghproxy.stevenzxs.cn/https://github.com/mynaparrot/plugNmeet-server/archive/${sha}.tar.gz`,
    `https://api.github.com/repos/mynaparrot/plugNmeet-server/tarball/${sha}`,
  ]);
  assert.deepEqual(resolveTarballUrls('mynaparrot/plugNmeet-server', sha, ''), [
    `https://api.github.com/repos/mynaparrot/plugNmeet-server/tarball/${sha}`,
  ]);
  assert.deepEqual(resolveTarballUrls('mynaparrot/plugNmeet-server', sha), [
    `https://api.github.com/repos/mynaparrot/plugNmeet-server/tarball/${sha}`,
  ]);
});
