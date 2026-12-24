import test from 'node:test';
import assert from 'node:assert/strict';
import { findHostsMapping, mergeProxyOverride } from './ensure-dev-hosts.mjs';

test('findHostsMapping detects loopback mapping ignoring case and inline comments', () => {
  const hosts = '# 127.0.0.1 commented.example\n127.0.0.1 LAN-MEET.whclaw.top  # LAN entry\n';
  const res = findHostsMapping(hosts, 'lan-meet.whclaw.top');
  assert.deepEqual(res, { present: true, ip: '127.0.0.1', loopback: true });
});

test('findHostsMapping ignores commented-out lines', () => {
  const hosts = '# 127.0.0.1 lan-meet.whclaw.top\n';
  assert.equal(findHostsMapping(hosts, 'lan-meet.whclaw.top').present, false);
});

test('findHostsMapping flags non-loopback mappings separately', () => {
  const hosts = '192.168.100.21 lan-meet.whclaw.top\n';
  assert.deepEqual(findHostsMapping(hosts, 'lan-meet.whclaw.top'), {
    present: true,
    ip: '192.168.100.21',
    loopback: false,
  });
});

test('findHostsMapping matches exact hostname token rather than substring', () => {
  const hosts = '127.0.0.1 not-lan-meet.whclaw.top\n';
  assert.equal(findHostsMapping(hosts, 'lan-meet.whclaw.top').present, false);
});

test('mergeProxyOverride appends domain once and preserves existing entries', () => {
  const once = mergeProxyOverride('localhost;127.*', 'lan-meet.whclaw.top');
  assert.equal(once, 'localhost;127.*;lan-meet.whclaw.top');
  assert.equal(mergeProxyOverride(once, 'lan-meet.whclaw.top'), once);
  assert.equal(mergeProxyOverride('', 'lan-meet.whclaw.top'), 'lan-meet.whclaw.top');
});
