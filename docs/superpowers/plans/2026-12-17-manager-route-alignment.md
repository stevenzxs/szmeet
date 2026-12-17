# Manager Route Alignment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `/#/manager` the unified admin workspace, preserve legacy admin deep links, and keep authorization failures visible.

**Architecture:** Normalize legacy `/admin/...` hashes to a manager route plus an internal section, then render one shared admin shell around the selected existing section page. Centralize admin-session loading/error/forbidden states at the shell boundary so section content does not silently wait forever; server APIs remain authoritative.

**Tech Stack:** React 19, TypeScript, Vitest, Vite, existing hash routing and Tailwind CSS 4.

**Spec:** `docs/superpowers/specs/2026-12-17-manager-route-alignment-design.md`

## Global Constraints

- `/#/manager` defaults to user management; admin sections switch within a stable shell without full-page reload.
- Preserve `/#/admin/users`, `/#/admin/scheduled`, and `/#/admin/history` as direct and refreshable compatibility URLs.
- Server-side API authorization remains mandatory; frontend must show explicit loading, unauthorized, and failure feedback.
- Preserve existing themes, logout confirmation, section business operations, and hash routing; do not add dependencies or detail routes.
- Do not broaden this into a visual redesign; follow `docs/frontend/meeting-web-design.md` and `docs/ui/meet.op`.

## Review Focus

- Unauthenticated direct entry to manager or legacy routes must reach login and not briefly expose admin content. Test both route normalization and app-level gate behavior.
- A valid non-admin session must not render section data and must receive the existing home redirect or explicit forbidden state. Test role handling at the shared admin boundary.
- Failed `/auth/me` requests must not leave a permanent spinner or silently blank screen. Test visible error state and retry/recovery behavior if retry is implemented.
- Legacy links must preserve their intended section after direct load and refresh. Test all three legacy hashes and section mapping.
- Section changes must preserve shell and theme/logout controls without replacing the URL with legacy paths. Test selected nav state and manager hash behavior.

---

## File Map

- Modify `upstream/plugnmeet-client/src/portal/route.ts`: parse manager section and normalize legacy admin paths.
- Modify `upstream/plugnmeet-client/src/portal/__tests__/route.test.ts`: pin default, explicit section, and legacy route behavior.
- Modify `upstream/plugnmeet-client/src/portal/PortalApp.tsx`: guard manager routes and mount the unified admin workspace.
- Create `upstream/plugnmeet-client/src/portal/pages/AdminManagerPage.tsx`: own internal section state and compose the shared shell with the existing section pages.
- Modify `upstream/plugnmeet-client/src/portal/components/AdminLayout.tsx`: accept section selection callbacks; render stable navigation and shared auth feedback.
- Modify `upstream/plugnmeet-client/src/portal/pages/AdminUsersPage.tsx`, `AdminScheduledPage.tsx`, `AdminHistoryPage.tsx`: remove per-page shell/auth duplication while retaining section business behavior.
- Create or modify focused portal tests under `upstream/plugnmeet-client/src/portal/__tests__/`: verify admin gate states and unified shell section changes using the repo's existing Vitest setup.
- Modify `docs/frontend/meeting-web-design.md`: update the current route-difference note once implementation is complete and verified.
- Modify `docs/frontend/pages/manager.md`: add the manager page's sole change/verification record, following the homepage record convention.

## Task 1: Normalize manager and legacy hashes

**Files:**
- Modify: `upstream/plugnmeet-client/src/portal/route.ts`
- Test: `upstream/plugnmeet-client/src/portal/__tests__/route.test.ts`

**Interfaces:**
- Produces `getManagerSection(hash: string): 'users' | 'scheduled' | 'history'`.
- `getPortalRoute(hash)` returns a normalized `{ route: string; isRoot: boolean }`; manager and legacy admin hashes normalize to `route: '/manager'` while the manager section is derived with `getManagerSection`.

- [ ] **Step 1: Add failing route tests** for `#/manager` defaulting to `users`, a manager section query selecting each known section, invalid section defaulting to `users`, and each old `/admin/...` path normalizing to `/manager` with its matching section.
- [ ] **Step 2: Run the route tests and confirm they fail** because the parser does not yet expose manager section mapping.
- [ ] **Step 3: Implement `getManagerSection` and legacy normalization** in `route.ts`; parse query parameters with `URLSearchParams`, not substring matching.
- [ ] **Step 4: Run `corepack pnpm --dir upstream/plugnmeet-client exec vitest run src/portal/__tests__/route.test.ts`** and confirm all route cases pass.

## Task 2: Build one stable manager shell around existing sections

**Files:**
- Create: `upstream/plugnmeet-client/src/portal/pages/AdminManagerPage.tsx`
- Modify: `upstream/plugnmeet-client/src/portal/components/AdminLayout.tsx`
- Modify: `upstream/plugnmeet-client/src/portal/pages/AdminUsersPage.tsx`
- Modify: `upstream/plugnmeet-client/src/portal/pages/AdminScheduledPage.tsx`
- Modify: `upstream/plugnmeet-client/src/portal/pages/AdminHistoryPage.tsx`
- Test: `upstream/plugnmeet-client/src/portal/__tests__/route.test.ts` (Node-only source-contract assertions; browser interaction is conditional in Task 4)

**Interfaces:**
- `AdminManagerPage` receives `initialSection: 'users' | 'scheduled' | 'history'`.
- `AdminLayout` receives `active`, `onSectionChange(section)`, and existing title/subtitle/actions/children; sidebar controls call the callback and do not navigate to legacy hashes.
- Section pages render section content only; shared shell and administrator identity are owned by `AdminManagerPage`.

- [ ] **Step 1: Write failing shell contract tests**: section callback is internal (no legacy navigation href), unified manager page composes the shell and all three existing sections, and accepts an initial section.
- [ ] **Step 2: Run route.test.ts and confirm it fails** because the callback and unified manager page do not exist yet.
- [ ] **Step 3: Refactor section pages to content-only components** and move shared shell ownership to `AdminManagerPage`, retaining each section's existing API calls and actions.
- [ ] **Step 4: Update `AdminLayout` navigation** to use buttons/links with an internal section callback, preserve selected-state semantics, and retain theme/logout confirmation.
- [ ] **Step 5: Run route contract tests** with `corepack pnpm --dir upstream/plugnmeet-client exec vitest run src/portal/__tests__/route.test.ts`; authenticated browser interaction verifies section changes do not alter the hash or unmount the shell when available.

## Task 3: Add centralized authorization and visible failure states

**Files:**
- Modify: `upstream/plugnmeet-client/src/portal/pages/AdminManagerPage.tsx`
- Modify: `upstream/plugnmeet-client/src/portal/PortalApp.tsx`
- Test: `upstream/plugnmeet-client/src/portal/__tests__/adminAccess.test.ts` and `route.test.ts`

**Interfaces:**
- Manager page owns `checking | authorized | forbidden | error` auth state and loads `/api/v1/auth/me` once per manager mount.
- `PortalApp` renders the unified manager page only for normalized `/manager`, passing `getManagerSection(window.location.hash)` as `initialSection`.

- [ ] **Step 1: Add failing pure authorization tests** for admin success, non-admin rejection, and `/auth/me` failure returned as a visible message.
- [ ] **Step 2: Run `adminAccess.test.ts` and confirm it fails** because the shared authorization helper does not exist yet.
- [ ] **Step 3: Implement the shared auth state**; do not mount section content until role is confirmed as admin. On non-admin, preserve the current `#/home` redirect behavior. On request failure, show an accessible error state with a retry action rather than swallowing the error.
- [ ] **Step 4: Update `PortalApp` route dispatch** so manager and normalized legacy paths render `AdminManagerPage`; unauthenticated behavior continues to redirect to login.
- [ ] **Step 5: Run `corepack pnpm --dir upstream/plugnmeet-client exec vitest run src/portal/__tests__/adminAccess.test.ts src/portal/__tests__/route.test.ts`** and confirm role mapping and route/render contracts pass.

## Task 4: Verify end-to-end behavior and sync documentation

**Files:**
- Modify: `docs/frontend/meeting-web-design.md`
- Create: `docs/frontend/pages/manager.md`
- Test: relevant portal test files from Tasks 1–3

- [x] **Step 1: Update route documentation** to state that `/#/manager` is implemented and legacy admin URLs normalize to the matching internal section; retain any unrelated known differences.
- [x] **Step 2: Add the manager page change record** with scope, design links, verification status, and any visual-test limitation; do not claim visual parity without authenticated browser evidence.
- [x] **Step 3: Run all frontend tests** with `corepack pnpm --dir upstream/plugnmeet-client test` and confirm zero failures (29 files, 502 tests).
- [x] **Step 4: Run typecheck, lint, formatting, and build** using `lint:typecheck`, `lint:oxlint`, targeted Oxfmt `--check` for touched TS/TSX files, and `build`; distinguish existing warnings from new failures.
- [x] **Step 5: Attempt browser verification** of `/#/manager`; no authenticated admin session was available, so section interaction, theme/logout, and 390px visual verification remain pending.
- [x] **Step 6: Run `git diff --check`** on the changed files and inspect the final diff for unintended scope.

## Self-Review

- **Spec coverage:** Unified entry, default section, in-shell switching, old deep-link compatibility, server-authoritative admin check, visible loading/error feedback, themes/logout, tests, and authenticated browser verification are assigned above.
- **Interfaces:** Route normalization returns `/manager`; `getManagerSection` owns section resolution; one manager page owns auth and section composition; `AdminLayout` owns stable presentation/navigation.
- **Review focus:** All five failure/input classes are pinned to route or manager tests in Tasks 1–3.
- **Scope:** No dependency, API, role-model, business-flow, detail-route, or broad visual-redesign changes planned.
