import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePortalRootRouting } from './verify-caddy-portal-routing.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFile(path.join(rootDir, p), 'utf8');

const validDevCaddyfile = `http://meet.localhost {
	@portalRoot {
		path /
		not {
			query access_token=*
		}
	}
	rewrite @portalRoot /portal.html
	handle {
		root * /srv/client
		file_server
	}
}
`;

const validLocalCaddyfile = `http://meet.localhost {
	@portalRoot {
		path /
		not {
			query access_token=*
		}
	}
	rewrite @portalRoot /portal.html
	reverse_proxy static:80
}
`;

const validProductionCaddyfile = `{$SZMEET_DOMAIN:szmeet.example.com} {
	@portalRoot {
		path /
		not {
			query access_token=*
		}
	}
	rewrite @portalRoot /portal.html

	handle_path /ws* {
		reverse_proxy nats:8222
	}

	handle {
		reverse_proxy plugnmeet-api:8080
	}
}

{$LIVEKIT_DOMAIN:livekit.example.com} {
	reverse_proxy livekit:7880
}
`;

const devOptions = { site: 'meet.localhost', staticRoot: '/srv/client' };
const localOptions = { site: 'meet.localhost', proxy: 'static:80' };
const productionOptions = {
  site: 'szmeet.example.com',
  proxy: 'plugnmeet-api:8080',
  wsProxy: 'nats:8222',
  extraSites: [{ site: 'livekit.example.com', proxy: 'livekit:7880' }],
};

test('validatePortalRootRouting accepts portal root rewrites that exclude access_token joins', () => {
  assert.deepEqual(validatePortalRootRouting(validDevCaddyfile, devOptions), []);
  assert.deepEqual(validatePortalRootRouting(validLocalCaddyfile, localOptions), []);
  assert.deepEqual(validatePortalRootRouting(validProductionCaddyfile, productionOptions), []);
});

test('validatePortalRootRouting rejects root rewrites that hijack /?access_token=... joins', () => {
  const unguarded = `http://meet.localhost {
	@root path /
	rewrite @root /portal.html
	reverse_proxy static:80
}
`;
  const errors = validatePortalRootRouting(unguarded, localOptions);
  assert.ok(errors.some((e) => e.includes('access_token')), errors.join('\n'));

  const inlinePathOnly = `http://meet.localhost {
	@portalRoot path /
	rewrite @portalRoot /portal.html
	reverse_proxy static:80
}
`;
  const inlineErrors = validatePortalRootRouting(inlinePathOnly, localOptions);
  assert.ok(inlineErrors.some((e) => e.includes('access_token')), inlineErrors.join('\n'));
});

test('validatePortalRootRouting rejects root matchers that also match subpaths or only some query strings', () => {
  const wildcardPath = validDevCaddyfile.replace('\t\tpath /', '\t\tpath /*');
  assert.ok(
    validatePortalRootRouting(wildcardPath, devOptions).some((e) => e.includes('path /')),
  );

  const specificTokenOnly = validDevCaddyfile.replace('query access_token=*', 'query access_token=guest');
  assert.ok(
    validatePortalRootRouting(specificTokenOnly, devOptions).some((e) => e.includes('access_token')),
  );

  const positiveTokenMatch = validDevCaddyfile.replace('not {\n\t\t\tquery access_token=*\n\t\t}', 'query access_token=*');
  assert.ok(
    validatePortalRootRouting(positiveTokenMatch, devOptions).some((e) => e.includes('not')),
  );
});

test('validatePortalRootRouting rejects /ws* proxy routes that do not strip the /ws prefix', () => {
  const plainHandle = validProductionCaddyfile.replace('handle_path /ws*', 'handle /ws*');
  const plainErrors = validatePortalRootRouting(plainHandle, productionOptions);
  assert.ok(plainErrors.some((e) => e.includes('handle_path') || e.includes('strip_prefix')), plainErrors.join('\n'));

  const shorthand = validProductionCaddyfile.replace(
    'handle_path /ws* {\n\t\treverse_proxy nats:8222\n\t}',
    'reverse_proxy /ws* nats:8222',
  );
  const shorthandErrors = validatePortalRootRouting(shorthand, productionOptions);
  assert.ok(shorthandErrors.some((e) => e.includes('strip_prefix')), shorthandErrors.join('\n'));

  const explicitStrip = validProductionCaddyfile.replace(
    'handle_path /ws* {\n\t\treverse_proxy nats:8222\n\t}',
    'handle /ws* {\n\t\turi strip_prefix /ws\n\t\treverse_proxy nats:8222\n\t}',
  );
  assert.deepEqual(validatePortalRootRouting(explicitStrip, productionOptions), []);
});

test('validatePortalRootRouting rejects production configs missing NATS WS, app, or LiveKit routes', () => {
  const noWs = validProductionCaddyfile.replace('reverse_proxy nats:8222', 'reverse_proxy plugnmeet-api:8080');
  assert.ok(validatePortalRootRouting(noWs, productionOptions).some((e) => e.includes('nats:8222')));

  const wsOnlyApp = validProductionCaddyfile.replace('handle {\n\t\treverse_proxy plugnmeet-api:8080\n\t}', '');
  assert.ok(validatePortalRootRouting(wsOnlyApp, productionOptions).some((e) => e.includes('plugnmeet-api:8080')));

  const noApp = validProductionCaddyfile.replace('reverse_proxy plugnmeet-api:8080\n\t}', '');
  assert.ok(validatePortalRootRouting(noApp, productionOptions).some((e) => e.includes('plugnmeet-api:8080')));

  const noLivekit = validProductionCaddyfile.replace('reverse_proxy livekit:7880', 'respond "ok"');
  assert.ok(validatePortalRootRouting(noLivekit, productionOptions).some((e) => e.includes('livekit:7880')));
});

test('validatePortalRootRouting rejects hardcoded secrets in production Caddy examples', () => {
  const withSecret = validProductionCaddyfile.replace(
    'reverse_proxy livekit:7880',
    'header X-Api-Key "sk-live-1234567890abcdef"\n\treverse_proxy livekit:7880',
  );
  assert.ok(validatePortalRootRouting(withSecret, productionOptions).some((e) => e.includes('secret')));
});

test('deploy/dev/Caddyfile routes / to Portal on both LAN HTTPS domain and localhost', async () => {
  const caddy = await read('deploy/dev/Caddyfile');
  assert.deepEqual(
    validatePortalRootRouting(caddy, {
      site: 'lan-meet.whclaw.top',
      staticRoot: '/srv/client',
      wsProxy: 'nats:8222',
      extraSites: [{ site: 'localhost', staticRoot: '/srv/client', wsProxy: 'nats:8222' }],
    }),
    [],
  );
});

test('deploy/dev gateway proxies /download/* recording downloads to the API before the static file_server', async () => {
  const caddy = await read('deploy/dev/Caddyfile');
  // Every web entry site block must reverse-proxy /download/* to the API so
  // recording download tokens are served by plugnmeet-server, not the static
  // file_server catch-all. The handle must appear before the path-less
  // `handle {` directive.
  const blocks = caddy
    .split(/\n(?=\S)/)
    .filter((chunk) => /^(?:https?:\/\/|\{\$)/.test(chunk));
  assert.ok(blocks.length >= 3, `expected at least 3 site blocks, got ${blocks.length}`);
  for (const block of blocks) {
    const siteLine = block.split('\n', 1)[0].trim();
    if (!block.includes('file_server')) continue;
    const downloadIdx = block.indexOf('handle /download/*');
    const catchAllIdx = block.indexOf('\n\thandle {');
    assert.ok(downloadIdx !== -1, `${siteLine}: missing handle /download/* before the static file_server`);
    assert.ok(catchAllIdx !== -1 && downloadIdx < catchAllIdx, `${siteLine}: handle /download/* must precede the generic handle { file_server }`);
    assert.match(block.slice(downloadIdx), /handle \/download\/\* \{\s*reverse_proxy plugnmeet-api:8080\s*\}/);
  }
});

test('deploy/dev gateway exposes browser NATS WS and LiveKit signaling paths', async () => {
  const caddy = await read('deploy/dev/Caddyfile');
  const plugnmeet = await read('deploy/dev/config/plugnmeet.yaml');
  assert.match(caddy, /handle_path \/ws\*[\s\S]*?reverse_proxy nats:8222/, 'Caddy must proxy /ws* to NATS WebSocket and strip the gateway prefix');
  assert.match(caddy, /@livekit path \/rtc \/rtc\/\* \/twirp \/twirp\/\*[\s\S]*?reverse_proxy livekit:7880/, 'Caddy must proxy exact LiveKit signaling roots and subpaths without stripping them');
  assert.match(plugnmeet, /nats_ws_urls:\s*\n\s*- "wss:\/\/\$\{DEV_PUBLIC_DOMAIN\}\/ws"/, 'rendered dev config must return the Caddy WSS /ws gateway to browsers');
  assert.match(plugnmeet, /livekit_info:\s*\n\s*host: "https:\/\/\$\{DEV_PUBLIC_DOMAIN\}"/, 'rendered dev config must route browser LiveKit signaling through the Caddy HTTPS domain');
  const hostBlock = caddy.match(/^http:\/\/host\.docker\.internal \{\n([\s\S]*?)\n\}/m)?.[1] ?? '';
  assert.match(
    hostBlock,
    /@livekit path \/rtc \/rtc\/\* \/twirp \/twirp\/\*[\s\S]*?handle @livekit[\s\S]*?reverse_proxy livekit:7880/,
    'Caddy must also accept API-side LiveKit joins sent to host.docker.internal:80',
  );
});

test('deploy/production/Caddyfile.example provides safe Portal, NATS WS, app, and LiveKit routing', async () => {
  assert.deepEqual(validatePortalRootRouting(await read('deploy/production/Caddyfile.example'), productionOptions), []);
});
