# `meet.localhost` Portal Smoke Test Design

**Status:** Proposed
**Date:** 2026-12-17

## Intent

Quickly verify the existing Portal page locally at `http://meet.localhost/` using Docker and Caddy, without depending on the public domain or changing production behavior.

## Scope

- Use a local Caddy container as a reverse proxy for the existing local application/container.
- Rewrite only `/` to the existing `/portal.html` entry point; preserve other paths and query strings.
- Keep this test setup isolated from production deployment configuration.
- Verify the response and that the browser renders the Portal (including the expected unauthenticated login state).

## Non-goals

- Do not change `PortalApp.tsx`, hash routing, session behavior, or application code.
- Do not claim this validates independent `/home` path routing or production DNS/TLS.
- Do not modify or deploy anything on `un-118`.

## Approaches considered

### A. Local Caddy rewrite (recommended)

Map `meet.localhost/` to `/portal.html` in a local-only Caddy configuration and proxy to the existing local app. This validates the chosen host and root entry mapping with minimal risk.

### B. Change the application root/routing

Change the application to serve Portal at `/`. This would validate the future product route more directly, but broadens the task into an application behavior change and risks affecting the meeting client entry point.

### C. Open `portal.html` directly

Serve `/portal.html` without Caddy. This is the simplest smoke test, but does not verify the requested host/proxy root mapping.

**Decision:** Use A, as confirmed by the user. B and C are out of scope for this increment.

## Constraints and risks

- `meet.localhost` should resolve to loopback in the local browser; if the environment does not resolve it automatically, use a local hosts entry only after confirming the need.
- The upstream app must already be built and reachable by the proxy; the exact local container/network arrangement will follow repository conventions.
- The Caddy config and compose file must be explicitly local/test-only and must not be referenced by production deployment workflows.

## Success criteria

1. `http://meet.localhost/` returns the Portal HTML through the local Caddy container.
2. Browser smoke verification confirms the Portal login UI appears when no session is present.
3. Existing `/portal.html#/...` paths remain reachable through the proxy.
4. No production configuration, remote server, or product routing code is changed.
