# Portal Root Session Routing Implementation Plan

> **For agentic workers:** Execute task-by-task in the current session. Steps use checkbox syntax for tracking.

**Goal:** Implement the approved root URL session behavior while retaining Portal hash routes, then build and test through the persistent local Docker Caddy service.

**Architecture:** Extract a small route decision helper that distinguishes an empty-hash root entry from explicit hash routes. On root entry, validate a stored token through `/api/v1/auth/me`; render the home page only after success and otherwise clear/redirect to `#/login`. Serve Portal HTML and assets from the Caddy-mounted build output for consistent asset versions.

**Tech Stack:** React, TypeScript, Vitest, Vite, Docker Compose, Caddy, Playwright.

**Spec:** `docs/frontend/meeting-web-design.md` sections 4.1 and 4.2.

## Global Constraints

- Keep the entire Portal frontend on hash routing.
- A valid session at `/` renders the same meeting home as `/#/home`, while the URL remains `/`.
- Missing or invalid session at `/` transitions to `/#/login`.
- Never infer a valid session solely from token presence.
- Keep Caddy managed by `deploy/dev/compose.yaml` and leave it running after verification.

## Review Focus

- Empty hash and missing token must route to login.
- Empty hash and valid token must remain at `/` and render home.
- Invalid token must be rejected by `/api/v1/auth/me`, cleared, and routed to login.
- Explicit routes (`#/register`, `#/login`, `#/home`, `#/admin/...`) must remain hash-based.
- A delayed auth response must not flash protected content before validation completes.

---

### Task 1: Root route and session validation

**Files:**
- Create: `upstream/plugnmeet-client/src/portal/route.ts`
- Test: `upstream/plugnmeet-client/src/portal/__tests__/route.test.ts`
- Modify: `upstream/plugnmeet-client/src/portal/PortalApp.tsx`
- Modify: `upstream/plugnmeet-client/src/portal/api.ts` only if needed to expose the existing session-me request cleanly.

**Interfaces:**
- `getPortalRoute(hash: string): { route: string; isRoot: boolean }` distinguishes root from explicit hash routes.
- Root session validation reuses `GET /api/v1/auth/me` with `auth: true`.

- [ ] Write tests for root vs explicit route resolution and assert expected route/isRoot values.
- [ ] Run focused Vitest and confirm the new helper tests fail before implementation.
- [ ] Implement route resolution and async root session gate; render no protected page while validation is pending.
- [ ] Add/adjust focused tests for missing, accepted, and rejected root sessions where test seams permit.
- [ ] Run focused tests and TypeScript typecheck.

### Task 2: Build and local Docker verification

**Files:**
- Build output: `upstream/plugnmeet-client/dist/`
- Runtime: existing `deploy/dev/compose.yaml` Caddy service.

- [ ] Run the client's full test suite and production build.
- [ ] Ensure the dev Compose Caddy service is up without stopping the Compose project.
- [ ] Verify root HTML and generated JS/CSS assets return HTTP 200.
- [ ] In browser, verify missing session ends at `/#/login`; with a valid local session, `/` stays `/` and shows the home page; with a rejected token, verify cleanup and login routing.
- [ ] Confirm Caddy remains running and report any existing unrelated warnings separately.
