# P3 Design and Code Alignment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Align the existing P3 product UI implementation with the confirmed design requirements and original light/dark Pencil boards, fixing only evidenced gaps.

**Architecture:** Audit the current Portal, manager, and meeting-room implementation against the design document and source plan, then make focused changes within the existing React/TypeScript components. Preserve upstream LiveKit/NATS state machines and server contracts unless an audited mismatch proves a contract change is required.

**Tech Stack:** React 19, TypeScript, Tailwind CSS v4, Redux Toolkit, Vitest, Vite, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-p3-design-code-alignment-design.md`; requirements source: `docs/frontend/meeting-web-design.md`; visual source: `docs/ui/meet.pen`.

## Global Constraints

- The meeting-room toolbar order is `mic`, `webcam`, `screenshare`, `invite`, `participants`, `chat`, `layout`, `whiteboard`, `polls`, `minutes`, `leave`.
- The meeting toolbar remains fixed at the bottom; the stage fills the remaining vertical space.
- Chat docks left; right-side panels remain mutually exclusive; closing Minutes clears the right-side panel.
- The Minutes assistant/status area remains at the bottom of the right panel; its content scrolls independently.
- Light and dark themes must both work and retain the shared theme preference.
- Preserve upstream LiveKit/NATS media controls and state transitions.
- Do not alter server contracts without evidence and explicit design approval.
- Do not overwrite unrelated user changes; current uncommitted changes include the design doc and `.pen` file plus unrelated untracked config design/plan files.

## Review Focus

1. **Narrow viewport toolbar overflow**: all enabled actions must remain reachable without clipping; test at 1440px and a narrow mobile width.
2. **Minutes footer under long content**: status/assistant area remains visible while content scrolls; test configured and unconfigured states.
3. **Panel close semantics**: closing Minutes clears the right dock but does not close independently open left chat; test Redux/UI behavior.
4. **Theme switching while a panel is open**: panel, footer, and active control remain legible in both themes; test both themes in smoke.
5. **Role/feature filtering**: actions unavailable to a role/room do not appear and remaining toolbar order is preserved; test toolbar config and smoke assertions.

---

### Task 1: Baseline audit and reproducible gap inventory — COMPLETE

**Files:**
- Read: `docs/frontend/meeting-web-design.md`
- Read: `docs/superpowers/plans/2026-12-14-p3-meetings-and-room-ui.md`
- Read: `docs/ui/meet.pen` via Pencil MCP only
- Inspect: `upstream/plugnmeet-client/src/portal/**`, `src/components/footer/**`, `src/components/main-area/**`, `src/components/insights-ai/**`, `scripts/smoke-meetings-ui.mjs`
- Create: `docs/superpowers/plans/evidence/p3-design-code-gap-inventory.md`

**Interfaces:**
- Consumes: confirmed P3 design spec and original light/dark board IDs.
- Produces: a checklist of requirement → current implementation → evidence/test → disposition (already met, fix, blocked/out-of-scope). No code changes in this task.

- [x] **Step 1: Record baseline git status and current tests/build state**

Run: `git status --short`; `corepack pnpm --dir upstream/plugnmeet-client run test`; `corepack pnpm --dir upstream/plugnmeet-client run lint:typecheck`; `corepack pnpm --dir upstream/plugnmeet-client run build`.
Expected: baseline recorded; failures are distinguished from regressions.

- [x] **Step 2: Inspect every P3 route and UI area against sections 4.2–4.6 and Pencil boards**

Record all gaps and already-satisfied requirements in the inventory, including relevant paths/selectors. Never read `.pen` through filesystem tools.

- [x] **Step 3: Identify exact fixes and tests before implementation**

Each fix must reference a design-document requirement and board/flow evidence; remove requirements already met from implementation scope.

- [x] **Step 4: Review inventory for P3 boundary and user changes**

Expected: no unrelated production config or unapproved feature scope; no automatic edits to untracked config design/plan files.

---

### Task 2: Align meeting room toolbar and Minutes panel layout/close behavior — COMPLETE

**Files:**
- Modify: `upstream/plugnmeet-client/src/components/footer/index.tsx` and focused footer styles/components only if Task 1 proves a layout gap
- Modify: `upstream/plugnmeet-client/src/components/insights-ai/minutesPanel.tsx`
- Modify: `upstream/plugnmeet-client/src/components/main-area/sidePanel.tsx` or `src/components/main-area/index.tsx` only if height/scroll behavior is the diagnosed cause
- Modify/Test: `upstream/plugnmeet-client/src/store/slices/bottomIconsActivitySlice.ts` and its tests only if close semantics need explicit coverage
- Test: focused component/store tests and `scripts/smoke-meetings-ui.mjs`

**Interfaces:**
- Consumes: toolbar config order and existing `setActiveSidePanel` Redux contract.
- Produces: bottom-pinned 11-action toolbar with responsive reachability; a full-height Minutes panel whose content scrolls independently and whose assistant footer remains visible; close action dispatches the null right-panel state.

- [x] **Step 1: Add failing tests for Minutes close and independent left chat state**

Assert that close sets `activeSidePanel` to `null`, preserves `activeLeftPanel === 'CHAT'`, and the Minutes close button uses that behavior.

- [x] **Step 2: Add layout/smoke assertions**

At desktop and narrow viewport, assert toolbar is in the viewport bottom, enabled buttons are reachable, panel content region can scroll, and assistant footer remains within the panel bounds.

- [x] **Step 3: Implement the minimal flex/overflow and close-state changes**

Keep panel shell height inherited from the side-panel container; use `min-h-0 flex-1 overflow-y-auto` for content and a non-shrinking footer. Keep actions/order and media state logic unchanged.

- [x] **Step 4: Run focused tests and UI verification** — focused tests and meeting-room browser smoke pass against local dev stack.

Run Vitest focused tests and the relevant smoke flow; capture light/dark evidence and check no horizontal page overflow.

---

### Task 3: Align Portal home and scheduling flows — COMPLETE

**Files:**
- Modify only gaps listed by Task 1 under `upstream/plugnmeet-client/src/portal/pages/HomePage.tsx`, `src/portal/components/ScheduleMeetingDialog.tsx`, `src/portal/components/PortalRail.tsx`, `src/portal/api.ts`
- Test: relevant `src/portal/__tests__/**` and `scripts/smoke-portal.mjs`

**Interfaces:**
- Consumes: existing `/api/v1/meetings/*` contracts and confirmed home design.
- Produces: date + weekday grouped on the left, schedule/history tabs on the next row at right, meeting-card actions right-aligned, and schedule/join/cancel/history behavior matching sections 4.2–4.3.

- [ ] **Step 1: Add regression tests for each audited Portal gap** — header is a layout-only fix; no component test harness currently exists.
- [x] **Step 2: Implement only the recorded gaps; preserve API contracts** — two-row header and logout confirmation done; card action alignment not browser-verified.
- [x] **Step 3: Run Portal tests, typecheck, and `node scripts/smoke-portal.mjs` where environment permits** — unit/type checks and Portal smoke pass; card actions rendered and exercised.

---

### Task 4: Align manager navigation, scheduling, history, and role behavior — COMPLETE

**Files:**
- Modify only gaps listed by Task 1 under `upstream/plugnmeet-client/src/portal/components/AdminLayout.tsx`, `src/portal/pages/AdminUsersPage.tsx`, `AdminScheduledPage.tsx`, `AdminHistoryPage.tsx`, `src/portal/PortalApp.tsx`
- Test: relevant Portal tests and `scripts/smoke-meetings-ui.mjs`

**Interfaces:**
- Consumes: existing admin APIs, shared theme/logout behavior, role guard.
- Produces: manager menu stable across view switching, bottom-left theme/logout actions, correct scheduled/history fields and recording-download visibility, and non-admin redirect per sections 4.5–4.6.

- [ ] **Step 1: Add regression tests for every audited manager gap** — no Portal component test harness; existing role/recording utility tests cover those rules.
- [x] **Step 2: Implement the minimum UI/state fix without changing server APIs** — sidebar actions and logout confirmation done; other audited admin behaviors were already implemented or blocked by missing detail flow.
- [x] **Step 3: Run relevant tests and manager smoke assertions** — meeting-room/admin smoke covers scheduled list, deletion confirmation, history, recording visibility/download, and role redirect.

---

### Task 5: End-to-end P3 verification and evidence — COMPLETE

**Files:**
- Modify: `scripts/smoke-meetings-ui.mjs` only to add missing assertions identified in Tasks 2–4
- Evidence: `docs/operations/evidence/p3-*.png` only when smoke run succeeds

**Interfaces:**
- Consumes: corrected Portal, manager, and meeting room behavior.
- Produces: repeatable assertions for design-critical route flows, desktop/mobile bottom toolbar, dual-theme Minutes panel, tab/card alignment, and role/recording rules.

- [x] **Step 1: Add/adjust smoke assertions before running them** — toolbar narrow/desktop reachability, bottom position, minutes footer bounds, and close button assertions added.
- [x] **Step 2: Run focused Vitest tests, typecheck, build, and repository test suite** — 484 client tests pass; typecheck/build pass; format check has 16 unrelated baseline failures.
- [x] **Step 3: Run `node scripts/smoke-meetings-ui.mjs`, `node scripts/smoke-portal.mjs`, and `node scripts/smoke-auth-meeting.mjs` when local services are available** — all three pass against the local dev stack; screenshots are in `docs/operations/evidence/`.
- [x] **Step 4: Review git diff and report passed, failed, skipped, and environment-blocked checks separately** — see `docs/superpowers/plans/evidence/p3-design-code-gap-inventory.md`.

---

## Self-Review

- **Spec coverage**: Sections 4.2–4.6 map to Tasks 1, 3, and 4; meeting room controls, panels, and themes map to Task 2; integrated workflows map to Task 5. Items already compliant are documented in the gap inventory and not needlessly changed.
- **Step scan**: Audit has no production edits; implementation tasks define tests before fixes; final task verifies the integrated result.
- **Type consistency**: Redux close action uses existing `setActiveSidePanel(null)` contract; no new cross-task API is introduced.
- **Review focus**: narrow width, long content, panel state, theme, and permission filtering are assigned explicit tests.
- **Proportion**: The work is broad by user choice, but implementation remains evidence-driven and bounded by the P3 spec.

## Progress Snapshot (2026-12-17)

- **Overall:** implementation and browser acceptance complete for the confirmed P3 scope.
- **Done:** Tasks 1–5; 484 tests, typecheck, oxlint, build, all three browser smoke scripts, mobile toolbar reachability and light/dark Minutes panel checks passed.
- **Remaining:** no outstanding P3 acceptance checks identified; optional human visual review of generated screenshots.
- **Out of current P3 repair scope:** meeting history “查看纪要” detail destination/API is not implemented, so no guessed navigation was added.
- **Verification caveat:** full `lint:format` reports 16 unrelated pre-existing files; the eight changed client source/test files pass targeted formatting check. Portal smoke logs one expected 401 for a rejected disabled-user login; meeting smoke logs one expected 400 for joining a cancelled meeting.
