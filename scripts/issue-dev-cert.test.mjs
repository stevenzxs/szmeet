import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveCertRequestConfig } from './issue-dev-cert.mjs';
import { DEFAULT_PUBLIC_DOMAIN } from './render-dev-config.mjs';

test('resolveCertRequestConfig uses default domain and DP_Id/DP_Key', () => {
  const cfg = resolveCertRequestConfig({ DP_Id: 'id-1', DP_Key: 'key-1' });
  assert.deepEqual(cfg, { domain: DEFAULT_PUBLIC_DOMAIN, dpId: 'id-1', dpKey: 'key-1' });
});

test('resolveCertRequestConfig respects explicit domain and case variants', () => {
  const cfg = resolveCertRequestConfig({ DEV_PUBLIC_DOMAIN: 'meet.internal', dp_id: 'id-2', dp_key: 'key-2' });
  assert.equal(cfg.domain, 'meet.internal');
  assert.equal(cfg.dpId, 'id-2');
  assert.equal(cfg.dpKey, 'key-2');
});
