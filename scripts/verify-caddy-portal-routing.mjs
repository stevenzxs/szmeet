import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function stripComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function tokenize(line) {
  const tokens = [];
  let current = '';
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      current += ch;
      if (ch === '\\' && i + 1 < line.length) current += line[++i];
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '{' && line[i + 1] === '$') {
      const end = line.indexOf('}', i + 2);
      if (end !== -1) {
        current += line.slice(i, end + 1);
        i = end;
        continue;
      }
    }
    if (ch === '{' || ch === '}') {
      if (current) {
        tokens.push(current);
        current = '';
      }
      tokens.push(ch);
      continue;
    }
    if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current) tokens.push(current);
  return tokens;
}

function parseCaddyfile(source) {
  const root = { header: [], children: [] };
  const stack = [root];
  for (const rawLine of source.split(/\r?\n/)) {
    const tokens = tokenize(stripComment(rawLine));
    let i = 0;
    while (i < tokens.length) {
      if (tokens[i] === '{') {
        const parent = stack[stack.length - 1];
        const node = parent.children[parent.children.length - 1];
        if (node) stack.push(node);
        i++;
      } else if (tokens[i] === '}') {
        if (stack.length > 1) stack.pop();
        i++;
      } else {
        const start = i;
        while (i < tokens.length && tokens[i] !== '{' && tokens[i] !== '}') i++;
        stack[stack.length - 1].children.push({ header: tokens.slice(start, i), children: [] });
      }
    }
  }
  return root;
}

function unquote(token = '') {
  if ((token.startsWith('"') && token.endsWith('"')) || (token.startsWith("'") && token.endsWith("'"))) {
    return token.slice(1, -1);
  }
  return token;
}

function normalizeSite(token = '') {
  const withDefaults = unquote(token).replace(/\{\$[A-Z0-9_]+:([^}]*)\}/gi, '$1');
  return withDefaults.replace(/^https?:\/\//i, '').toLowerCase();
}

function walk(nodes, visit, ancestors = []) {
  for (const node of nodes) {
    visit(node, ancestors);
    walk(node.children, visit, [...ancestors, node]);
  }
}

function isQueryAccessTokenWildcard(node) {
  if (node.header[0] !== 'query') return false;
  const args = node.header.slice(1).map(unquote);
  return args[0] === 'access_token=*' || (args[0] === 'access_token' && args[1] === '*');
}

function validateSite(root, spec, errors) {
  const siteNode = root.children.find(
    (node) => node.children.length > 0 && node.header.some((t) => normalizeSite(t) === normalizeSite(spec.site)),
  );
  if (!siteNode) {
    errors.push(`Missing Caddy site block for ${spec.site}`);
    return;
  }

  if (spec.requirePortal !== false) {
    const rewrite = siteNode.children.find(
      (node) => node.header[0] === 'rewrite' && unquote(node.header.at(-1)) === '/portal.html',
    );
    if (!rewrite) {
      errors.push(`${spec.site}: missing rewrite to /portal.html for Portal hash routes`);
    } else {
      const matcherName = unquote(rewrite.header[1]);
      const matcher = matcherName.startsWith('@')
        ? siteNode.children.find((node) => unquote(node.header[0]) === matcherName && node.children.length > 0)
        : undefined;
      if (!matcher) {
        errors.push(`${spec.site}: rewrite to /portal.html must use a named matcher block excluding access_token`);
      } else {
        const hasExactRoot = matcher.children.some(
          (node) => node.header[0] === 'path' && node.header.length === 2 && unquote(node.header[1]) === '/',
        );
        if (!hasExactRoot) {
          errors.push(`${spec.site}: Portal rewrite matcher must match exact path / only`);
        }
        const hasNotToken = matcher.children.some(
          (node) => node.header[0] === 'not' && node.children.some(isQueryAccessTokenWildcard),
        );
        if (!hasNotToken) {
          errors.push(
            `${spec.site}: Portal rewrite matcher must exclude access_token via not { query access_token=* } so /?access_token=... joins are not rewritten to portal.html`,
          );
        }
      }
    }
  }

  if (spec.wsProxy) {
    let hasWsRoute = false;
    let hasStrippedWsProxy = false;
    walk(siteNode.children, (node, ancestors) => {
      if (node.header[0] !== 'reverse_proxy') return;
      const targets = node.header.slice(1).map(unquote);
      if (!targets.includes(spec.wsProxy)) return;
      const inHandlePath = ancestors.some(
        (a) => a.header[0] === 'handle_path' && a.header.slice(1).map(unquote).includes('/ws*'),
      );
      const wsHandle = ancestors.find(
        (a) => a.header[0] === 'handle' && a.header.slice(1).map(unquote).includes('/ws*'),
      );
      const shorthand = targets[0] === '/ws*';
      if (!inHandlePath && !wsHandle && !shorthand) return;
      hasWsRoute = true;
      const hasStripPrefix = wsHandle?.children.some(
        (child) => child.header[0] === 'uri' && child.header[1] === 'strip_prefix' && unquote(child.header[2]) === '/ws',
      );
      if (inHandlePath || hasStripPrefix) hasStrippedWsProxy = true;
    });
    if (!hasWsRoute) {
      errors.push(`${spec.site}: missing /ws* reverse_proxy to ${spec.wsProxy}`);
    } else if (!hasStrippedWsProxy) {
      errors.push(
        `${spec.site}: /ws* reverse_proxy to ${spec.wsProxy} must strip the /ws prefix via handle_path /ws* or uri strip_prefix /ws (NATS WebSocket serves at /)`,
      );
    }
  }

  if (spec.proxy) {
    let hasProxy = false;
    walk(siteNode.children, (node, ancestors) => {
      if (node.header[0] !== 'reverse_proxy') return;
      const targets = node.header.slice(1).map(unquote);
      if (!targets.includes(spec.proxy)) return;
      const inPathHandle = ancestors.some(
        (a) => a.header[0] === 'handle_path' || (a.header[0] === 'handle' && a.header.length > 1),
      );
      const isPathShorthand = targets.length > 1 && targets[0].startsWith('/');
      if (!inPathHandle && !isPathShorthand) hasProxy = true;
    });
    if (!hasProxy) {
      errors.push(`${spec.site}: missing reverse_proxy to ${spec.proxy}`);
    }
  }

  if (spec.staticRoot) {
    let hasRoot = false;
    let hasFileServer = false;
    walk(siteNode.children, (node) => {
      if (node.header[0] === 'root' && node.header[1] === '*' && unquote(node.header[2]) === spec.staticRoot) {
        hasRoot = true;
      }
      if (node.header[0] === 'file_server') hasFileServer = true;
    });
    if (!hasRoot || !hasFileServer) {
      errors.push(`${spec.site}: missing static file_server rooted at ${spec.staticRoot}`);
    }
  }
}

function validateNoSecrets(root, errors) {
  walk(root.children, (node) => {
    const text = node.header.map(unquote).join(' ');
    if (/sk-live-|AKIA[0-9A-Z]{16}|real-looking-secret/.test(text)) {
      errors.push(`Caddyfile contains a hardcoded secret-like value in directive: ${node.header[0]}`);
    }
    if (/^(secret|password|api_key)$/i.test(node.header[0] ?? '')) {
      const value = unquote(node.header[1] ?? '');
      if (value && !value.startsWith('{$')) {
        errors.push(`Caddyfile contains a hardcoded secret value in directive: ${node.header[0]}`);
      }
    }
  });
}

export function validatePortalRootRouting(caddyfile, { site, proxy, staticRoot, wsProxy, extraSites = [] } = {}) {
  const errors = [];
  const root = parseCaddyfile(caddyfile);
  validateSite(root, { site, proxy, staticRoot, wsProxy, requirePortal: true }, errors);
  for (const extra of extraSites) {
    validateSite(root, { requirePortal: false, ...extra }, errors);
  }
  validateNoSecrets(root, errors);
  return errors;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const read = (p) => readFile(path.join(rootDir, p), 'utf8');
  const targets = [
    [
      'deploy/dev/Caddyfile',
      {
        site: 'lan-meet.whclaw.top',
        staticRoot: '/srv/client',
        wsProxy: 'nats:8222',
        extraSites: [{ site: 'localhost', staticRoot: '/srv/client', wsProxy: 'nats:8222' }],
      },
    ],
    [
      'deploy/production/Caddyfile.example',
      {
        site: 'szmeet.example.com',
        proxy: 'plugnmeet-api:8080',
        wsProxy: 'nats:8222',
        extraSites: [{ site: 'livekit.example.com', proxy: 'livekit:7880' }],
      },
    ],
  ];
  let failed = false;
  for (const [file, options] of targets) {
    let errors;
    try {
      errors = validatePortalRootRouting(await read(file), options);
    } catch (err) {
      errors = [err.message];
    }
    for (const e of errors) console.error(`ERROR: ${file}: ${e}`);
    if (errors.length > 0) failed = true;
  }
  if (failed) process.exit(1);
  console.log('Caddy Portal root routing configs valid');
}
