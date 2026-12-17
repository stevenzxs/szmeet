# `meet.op` Artboards 0–12 Alignment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Audit every `meet.op` artboard numbered 0–12 in light and dark variants, then fix only evidenced UI gaps while preserving product behavior.

**Architecture:** First create a traceable design-to-code inventory from OpenPencil node trees and the current React implementation. Then deliver focused Portal/admin and meeting-room batches, verifying each batch in both themes and at desktop/narrow widths; do not introduce new flows to imitate static mock data.

**Tech Stack:** React 19, TypeScript, Tailwind CSS v4, Redux Toolkit, Vitest, Vite, OpenPencil MCP, Playwright/browser smoke scripts.

**Spec:** `docs/superpowers/specs/2026-12-17-login-page-alignment-design.md`

## Global Constraints

- Cover the user-requested 0–12 range; independently inspect light and dark for boards 01–12, and record that complete active-page enumeration confirms board 00 does not exist.
- Preserve real product features, authentication/session and routing, permissions/feature gating, dynamic data, loading/error/empty states, accessibility, and narrow-screen usability.
- Do not replace sample names, counts, meeting links, transcripts, or button states with hard-coded runtime data.
- Use `meet.op` theme variables (`t-bg`, `t-surface`, `t-elevated`, `t-text`, `t-muted`, `t-border`, `t-primary`, etc.) as the visual reference and verify both themes.
- Do not change server APIs/business contracts, deploy, modify server/release images, or edit the `.op` design file.
- Preserve existing user work; inspect git status and relevant diffs before implementation and do not stage or commit unless requested.

## Review Focus

1. **Missing/ambiguous board 00:** full OpenPencil top-level enumeration and name check confirmed no 00 board; inventory explicitly records its absence.
2. **Theme parity:** every applicable board has separate light/dark evidence; check surfaces, text, border, primary, error and selected states.
3. **Static mock data vs live state:** sample users, meeting data and minutes remain illustrative; runtime content remains API/store-driven.
4. **Responsive overflow:** Portal pages/modal and meeting-room toolbar/panels remain usable at narrow widths without clipping.
5. **Behavior and permissions:** preserve authentication, registration, schedule/join/history, media controls, panel semantics and role/feature filtering.

---

### Task 1: Complete board inventory and baseline evidence

**Files:**
- Read: `docs/ui/meet.op` via OpenPencil MCP only
- Read: `docs/superpowers/specs/2026-12-17-login-page-alignment-design.md`
- Inspect: `upstream/plugnmeet-client/src/portal/**`, relevant `src/components/**`, `src/helpers/**`, styles and existing smoke scripts
- Create: `docs/superpowers/plans/evidence/meet-op-0-12-gap-inventory.md`

**Interfaces:**
- Consumes: OpenPencil document page `0`, design tokens and the spec's board-to-code map.
- Produces: one row per numbered board and theme variant with board/node ID, code files, current-state evidence, dimensions/layout/theme comparison, behavior constraints, disposition (`met`, `fix`, `not applicable`, `blocked`), and planned verification. No product code changes.

- [ ] **Step 1: Confirm board IDs, names and theme variants**

Use OpenPencil MCP search and full-tree reads. Confirm whether board `00` exists; enumerate every 01–12 light/dark pair. Record exact IDs and visible node text/geometry in the inventory.

- [ ] **Step 2: Map each board to runtime code and capture current behavior**

Inspect the mapped files in the spec. For board 11, trace initial-admin/bootstrap registration in both client and server-facing contracts. If no such product flow exists, record it as not implemented/not applicable; do not create one.

- [ ] **Step 3: Record baseline checks and user changes**

Run `git status --short`, inspect relevant diffs, and run client typecheck/tests/build plus applicable smoke scripts where the local environment permits. Distinguish pre-existing failures and unavailable services from regressions.

- [ ] **Step 4: Review the inventory before editing product code**

Every proposed code fix must cite a board/theme and measurable or clearly described discrepancy. Remove already-matching items from implementation scope. Verify no unrelated user changes are included.

**Verification:** inventory contains a disposition for board 00 and 24 board-theme variants for 01–12, or records exact missing variants as blocked; no production files changed.

---

### Task 2: Align Portal and admin pages (boards 01, 02, 04–07, 11–12)

**Files:**
- Modify only inventory-confirmed gaps in `upstream/plugnmeet-client/src/portal/pages/LoginPage.tsx`, `HomePage.tsx`, `AdminUsersPage.tsx`, `AdminScheduledPage.tsx`, `AdminHistoryPage.tsx`
- Modify only inventory-confirmed gaps in `upstream/plugnmeet-client/src/portal/components/PortalRail.tsx`, `AdminLayout.tsx`, `ScheduleMeetingDialog.tsx`, `CreateUserDialog.tsx`, `JoinMeetingDialog.tsx`, `src/portal/ui.tsx`, `src/portal/theme.ts`
- Test: existing relevant `src/portal/**/__tests__`, `scripts/smoke-portal.mjs`, and any focused test added for a verified gap
- Evidence: update `docs/superpowers/plans/evidence/meet-op-0-12-gap-inventory.md`

**Interfaces:**
- Consumes: Task 1's approved gap rows; existing Portal APIs, route/auth contracts and shared theme components.
- Produces: corrected Portal visuals only for proven discrepancies; all existing route, form, role, API, loading/error/empty and action behavior remains unchanged.

- [ ] **Step 1: Add a focused regression assertion for each approved interactive/layout gap**

Pin behavior and visual structure separately where possible: both theme classes/tokens, modal bounds/scrolling, required links/actions, and existing form semantics. Do not write tests for visual properties already matching the boards.

- [ ] **Step 2: Apply minimal Portal fixes from the inventory**

Work in small page/component groups: login/register; home; admin shell/users; scheduled/history/dialog. Reuse existing theme tokens and preserve the current `LoginPage.tsx` user changes.

- [ ] **Step 3: Run focused tests, typecheck and Portal smoke**

From repository root run `corepack pnpm --dir upstream/plugnmeet-client exec vitest run <focused test paths>`, `corepack pnpm --dir upstream/plugnmeet-client run lint:typecheck`, and `node scripts/smoke-portal.mjs` when its local services are available. Expected: pass; report unavailable smoke environment separately.

- [ ] **Step 4: Verify both themes and responsive bounds in browser**

Check every changed route in light/dark at desktop and narrow width; check modal scrolling, visible actions, no horizontal overflow, and dynamic empty/error states where relevant. Record screenshots/measurements and inventory dispositions.

---

### Task 3: Align meeting-room shell and interactive panels (boards 03, 08–10)

**Files:**
- Modify only inventory-confirmed gaps in `upstream/plugnmeet-client/src/components/footer/**`, `src/components/app/**`, `src/components/header/**`, `src/components/active-speakers/**`
- Modify only inventory-confirmed gaps in `src/components/invite/**`, `src/components/chat/**`, `src/components/participants/**`, `src/components/main-area/**`, `src/components/insights-ai/**`, and relevant styles
- Test: relevant existing component/store tests and `scripts/smoke-meetings-ui.mjs`, plus focused assertions for approved gaps
- Evidence: update `docs/superpowers/plans/evidence/meet-op-0-12-gap-inventory.md`

**Interfaces:**
- Consumes: Task 1's approved gap rows; existing Redux, toolbar configuration, LiveKit/NATS and panel contracts.
- Produces: board-aligned meeting-room shell/invite/chat/participants/minutes presentation without changing media state transitions, permission filtering, dynamic data, panel close semantics or feature availability.

- [ ] **Step 1: Add focused regression assertions for approved gaps**

Cover the relevant theme/geometry and preserve control visibility, role/feature filtering, invite actions, panel open/close behavior, and live message/participant/minutes rendering.

- [ ] **Step 2: Apply minimal meeting-room visual fixes**

Separate shell/toolbar, invite dialog, chat/participants docks, and Minutes panel changes according to inventory evidence. Do not hard-code sample content from artboards.

- [ ] **Step 3: Run focused tests, typecheck and meeting-room smoke**

Run the relevant Vitest tests, client typecheck and `node scripts/smoke-meetings-ui.mjs` when the local stack is available. Expected: pass; classify environment-blocked checks explicitly.

- [ ] **Step 4: Verify light/dark and narrow viewport behavior**

Check desktop and narrow widths with panels open; confirm toolbar actions remain reachable, panel content does not obscure required controls, content scrolls within its intended region, and both themes remain legible. Record evidence.

---

### Task 4: Integrated acceptance and final evidence review

**Files:**
- Update: `docs/superpowers/plans/evidence/meet-op-0-12-gap-inventory.md`
- Modify smoke scripts only if Tasks 2–3 identify a missing repeatable acceptance assertion

**Interfaces:**
- Consumes: completed Portal and meeting-room batches.
- Produces: final board-by-board acceptance matrix, with every difference fixed, justified as already met/not applicable, or clearly blocked.

- [ ] **Step 1: Run full client verification**

Run client tests, `lint:typecheck`, production build, and applicable Portal/meeting/auth smoke scripts. Report pass/fail/blocked independently and separate known baseline failures.

- [ ] **Step 2: Review final visual evidence and all board dispositions**

Confirm 00 handling; verify every existing board/theme row has evidence and no unresolved difference is mislabeled complete. Ensure no `.op` file, server contract, or unrelated user change was modified.

- [ ] **Step 3: Check diff hygiene and summarize**

Run `git diff --check`, inspect changed paths and final diff. Do not stage or commit unless separately requested.

---

## Self-Review

- **Spec coverage:** all boards and both themes are covered by Task 1; Portal mappings and board 11's non-invention boundary by Task 2; room shell/invite/panels by Task 3; responsive, behavior, and final evidence constraints by Task 4.
- **Step scan:** audit is isolated from implementation; each implementation batch adds focused regression assertions before visual edits and ends in tests/browser checks.
- **Type consistency:** no new shared API is planned; existing React/Redux/API contracts are explicitly preserved.
- **Review focus:** board 00, theme parity, static-vs-live content, narrow viewports, and permissions each have an owning task and verification.
- **Proportion:** broad visual scope is divided into two independently reviewable product batches after one read-only evidence pass.

## Pre-flight ruling

- **Task interface scan:** Task 1 produces the inventory consumed by Tasks 2 and 3; their mapped files differ. Task 4 consumes both batches and updates the same evidence file. No shared production-file interface exists between Tasks 2 and 3.
- **Task consistency:** Task 1's 24 variants agree with confirmed page enumeration. Tasks 2 and 3 require inventory-approved changes and focused tests before implementation. Task 4 requires integrated verification. All agree with Global Constraints.
- **Ruling:** The original spec incorrectly called the existing boards “25 theme/state boards” and left 00 conditional. Full active-page enumeration confirmed 24 boards 01–12 and no 00. Corrected the spec and plan to treat absence as confirmed; this avoids inventing a board while preserving the requested 0–12 coverage. Cost if wrong: an inaccessible/non-active 00 board would require reopening inventory before implementation.
