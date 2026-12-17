# `meet.localhost` Portal Smoke Test Implementation Plan

> **For agentic workers:** Use the native execution workflow and complete each task in order. Steps use checkbox syntax for tracking.

**Goal:** Verify the existing Portal UI at `http://meet.localhost/` through a local Caddy Docker container.

**Architecture:** Build the existing `plugnmeet-client` static assets, serve them from a local-only Docker web container, and place Caddy in front of it. Caddy internally rewrites only `/` to `/portal.html`; other paths, including Portal hash routes, pass through unchanged.

**Tech Stack:** Docker Compose, Caddy, existing Vite/React client, Node test scripts, Playwright smoke test.

**Spec:** `docs/superpowers/specs/2026-12-17-meet-localhost-portal-smoke-design.md`

## Global Constraints

- Do not change `PortalApp.tsx`, hash routing, session behavior, or application code.
- Do not modify production configuration or deploy anything to `un-118`.
- Keep all new proxy/container configuration local/test-only.
- Preserve `/portal.html#/...` URLs while mapping `/` to `/portal.html`.

## Review Focus

- Root rewrite: `/` must serve Portal HTML, not meeting-client `index.html`.
- Deep links: `/portal.html#/login` and similar paths must remain available.
- Proxy target outage: startup/request failure must be apparent rather than silently returning an unrelated page.
- Host resolution: document that `meet.localhost` must resolve to loopback; do not silently alter system hosts.
- Scope isolation: production compose/workflows must not reference local Caddy configuration.

---

### Task 1: Local Caddy routing configuration and guard test

**Files:**
- Create: `deploy/local/meet-localhost/Caddyfile`
- Create: `deploy/local/meet-localhost/compose.yaml`
- Create: `scripts/verify-meet-localhost.test.mjs`

**Interfaces:**
- Produces a standalone Compose project `meet-localhost` with Caddy bound to loopback HTTP port 80 and a local static-file origin containing the client `dist` output.
- Caddy matches host `meet.localhost`, internally rewrites `/` to `/portal.html`, then proxies all requests to the static origin.

- [ ] **Step 1: Write failing config assertions**

Add a Node test that reads these expected files and asserts the compose config binds `127.0.0.1:80:80`, mounts only the local Caddy config and client dist, uses a separate network, and Caddy config rewrites `/` while proxying to the static origin.

- [ ] **Step 2: Run the test and confirm expected failure**

Run: `node --test scripts/verify-meet-localhost.test.mjs`
Expected: FAIL because the local config files do not yet exist.

- [ ] **Step 3: Add local Caddy and Compose configuration**

Use Caddy's `:80` listener with a `meet.localhost` host matcher, exact root rewrite, and `reverse_proxy` to an `nginx:alpine` static origin serving `/srv/client`. Compose must not join or alter production networks.

- [ ] **Step 4: Run config tests**

Run: `node --test scripts/verify-meet-localhost.test.mjs`
Expected: PASS, including assertions that production compose/workflow files do not reference `deploy/local/meet-localhost`.

### Task 2: Build and run the local Portal smoke test

**Files:**
- Modify: `package.json` (add a named test script only if needed by the repository's existing test conventions)
- Use: `scripts/smoke-portal.mjs`
- Use: `deploy/local/meet-localhost/compose.yaml`

**Interfaces:**
- Consumes the static assets from `upstream/plugnmeet-client/dist`.
- Exposes the local service only at `http://meet.localhost/` via loopback port 80.

- [ ] **Step 1: Build client assets**

Run: `corepack pnpm --dir upstream/plugnmeet-client run build`
Expected: `dist/index.html` and `dist/portal.html` exist.

- [ ] **Step 2: Validate Caddy configuration and start local containers**

Run: `docker compose -f deploy/local/meet-localhost/compose.yaml config` then `docker compose -f deploy/local/meet-localhost/compose.yaml up -d`
Expected: configuration validates and both local containers become healthy/running.

- [ ] **Step 3: Verify HTTP routing**

Run: `curl -fsS -H 'Host: meet.localhost' http://127.0.0.1/` and request `/portal.html`.
Expected: root response is Portal HTML (`会聚会议`, references `portal.tsx` compiled assets); `/portal.html` also returns Portal HTML.

- [ ] **Step 4: Verify browser rendering**

Run the existing `scripts/smoke-portal.mjs` with base URL `http://meet.localhost` (adapt its base URL input only if required).
Expected: unauthenticated Portal login UI is visible and the smoke flow passes.

- [ ] **Step 5: Stop only this local Compose project**

Run: `docker compose -f deploy/local/meet-localhost/compose.yaml down`
Expected: the local Caddy and static origin containers are stopped; no unrelated containers or volumes are removed.
