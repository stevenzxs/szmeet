# Home Design Alignment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Align the Portal home page with the `meet.op` home artboards and maintain one reverse-chronological implementation log at `docs/frontend/pages/home.md`.

**Architecture:** Keep the existing React Portal architecture and make focused presentation/interaction changes in `HomePage.tsx` and `PortalRail.tsx`. Add a page-scoped change log whose newest entry records target, files, design sync, progress, completion, and change time; update it as verification evidence becomes available.

**Tech Stack:** React 19, TypeScript, Tailwind CSS 4, Vitest, Playwright, OpenPencil (`meet.op`).

**Spec:** `docs/frontend/meeting-web-design.md` sections 2.1, 3, 4.2, and 4.2.1; design source `docs/ui/meet.op`, artboards `02 会议首页 · light` and `02 会议首页 · dark`.

## Global Constraints

- Preserve the existing custom hash routing and `/` root-session behavior.
- Do not add dependencies or replace the current Portal UI stack.
- Preserve page actions: join, quick meeting, schedule, meeting-number entry, scheduled/history lists, and confirmed logout.
- Keep the page record in one file, `docs/frontend/pages/home.md`; append new dated entries at the top rather than creating per-change files.
- Do not mark the page synchronized or 100% complete until code and verification agree with both light and dark artboards.

## Review Focus

- Narrow viewport: the desktop artboards do not specify mobile layout; retain usable controls and prevent horizontal overflow. Verify with a responsive browser viewport.
- Dark theme: all home surfaces and navigation need to remain legible and theme-consistent. Verify the existing toggle and persistence.
- History list: the current code has only a summary status and no “查看纪要” action; add a clear conditional view action only if an existing route/API supports it, otherwise retain an honest unavailable state and record the limitation rather than inventing navigation.
- Empty scheduled state: its hint must direct users to the actual “预定会议” quick action, not a removed sidebar item.
- Route state: preserve `/#/home` and `/#/home?tab=history` behavior while removing sidebar navigation that contradicts the artboard.

---

### Task 1: Record the home-page change before implementation

**Files:**
- Create: `docs/frontend/pages/home.md`
- Modify: `docs/frontend/meeting-web-design.md:4.2`

**Interfaces:**
- Consumes: design contract in `docs/frontend/meeting-web-design.md` section 4.2 and the two `meet.op` home artboards.
- Produces: a single home-page change log with newest entry first and explicit progress/completion fields.

- [ ] **Step 1: Add the initial entry**

Record the change timestamp, objective, design differences being addressed, planned files, `与设计稿同步：否（实施中）`, `进度：进行中`, and an initial completion percentage below 100%. State that `home.md` is the persistent log for this page.

- [ ] **Step 2: Check the record format**

Confirm the entry is at the top, contains all requested fields, and does not duplicate or replace the design spec. Add a direct relative Markdown link to `pages/home.md` inside section 4.2 of `meeting-web-design.md`, so the design section links to its page-specific implementation history.

### Task 2: Align the sidebar and home header to the artboards

**Files:**
- Modify: `upstream/plugnmeet-client/src/portal/components/PortalRail.tsx`
- Modify: `upstream/plugnmeet-client/src/portal/pages/HomePage.tsx`
- Test: `upstream/plugnmeet-client/src/portal/__tests__/homePageMarkup.test.ts`

**Interfaces:**
- Consumes: current `PortalRail` props and `togglePortalTheme()`.
- Produces: home navigation showing brand, theme control, and logout only; a single agreed home heading matching the design artboard.

- [ ] **Step 1: Add failing tests for navigation and heading**

Assert that “会议” and “历史” are not separate sidebar links, theme and logout controls remain, and the home heading follows the approved light/dark design copy (use “我的会议” consistently with the light artboard unless the dark artboard’s “会议” is intentionally retained as a documented artboard inconsistency).

- [ ] **Step 2: Run the focused test and confirm failure**

Run: `corepack pnpm --dir upstream/plugnmeet-client exec vitest run src/portal/__tests__/homePageMarkup.test.ts`

Expected: FAIL on the current sidebar links and/or heading.

- [ ] **Step 3: Implement the smallest UI changes**

Remove the separate home/history/admin sidebar items from the home rail, preserve branding/theme/logout and logout confirmation, and align the heading. Keep the in-content scheduled/history tabs and their hash query behavior.

- [ ] **Step 4: Run the focused test**

Run the same Vitest command. Expected: PASS.

### Task 3: Close copy and history-action gaps without inventing unsupported behavior

**Files:**
- Modify: `upstream/plugnmeet-client/src/portal/pages/HomePage.tsx`
- Test: `upstream/plugnmeet-client/src/portal/__tests__/homePageMarkup.test.ts`

**Interfaces:**
- Consumes: current scheduled/history API response types and existing routes.
- Produces: accurate empty-state guidance and history-card actions that are supported by existing application behavior.

- [ ] **Step 1: Add failing tests for empty-state guidance and history actions**

Assert that empty scheduled state tells users to use the “预定会议” quick action. For history entries with summaries, assert “查看纪要” is actionable only if repository inspection confirms a real supported destination/API; otherwise assert no misleading actionable control is rendered and log the limitation.

- [ ] **Step 2: Run the focused test and confirm failure**

Run the focused Vitest command. Expected: FAIL on the outdated hint and any missing supported action.

- [ ] **Step 3: Implement the copy/action changes**

Correct the hint. Add only a history action backed by an existing destination; do not create a new route or stub navigation as part of this page-alignment task.

- [ ] **Step 4: Run the focused test**

Run the focused Vitest command. Expected: PASS.

### Task 4: Verify both themes, responsive behavior, and update the page record

**Files:**
- Modify: `docs/frontend/pages/home.md`
- Modify: `docs/frontend/meeting-web-design.md:4.2`
- Verify: `upstream/plugnmeet-client/src/portal/pages/HomePage.tsx`
- Verify: `upstream/plugnmeet-client/src/portal/components/PortalRail.tsx`
- Verify: browser page `http://meet.localhost/#/home`

**Interfaces:**
- Consumes: implementation from Tasks 2–3 and running local Caddy/Portal build.
- Produces: evidence-backed sync status and completion percentage in the newest `home.md` entry.

- [ ] **Step 1: Run page tests, full client tests, typecheck, and production build**

Run:
- `corepack pnpm --dir upstream/plugnmeet-client exec vitest run src/portal/__tests__/homePageMarkup.test.ts`
- `corepack pnpm --dir upstream/plugnmeet-client test`
- `corepack pnpm --dir upstream/plugnmeet-client run lint:typecheck`
- `corepack pnpm --dir upstream/plugnmeet-client run build`

Expected: all commands succeed.

- [ ] **Step 2: Verify the local browser**

At desktop dimensions compare the home layout, rail, quick actions, cards, and theme toggle against both `meet.op` home artboards. Check light/dark, scheduled/history, empty state, and a narrow viewport for overflow/usability. Keep the local Caddy service running.

- [ ] **Step 3: Update the newest home log entry**

Record exact changed files, verification commands/results, any design deviations/unsupported history destination, timestamp, progress, completion percentage, and whether the implemented scope is synchronized with the artboards. Mark 100% only for all implementable and verified requirements; otherwise retain the remaining percentage and describe the blocker. Confirm that section 4.2 of `meeting-web-design.md` still links to the single canonical `pages/home.md` record.

- [ ] **Step 4: Run final diff checks**

Run `git diff --check` on changed files and inspect the final diff to ensure no unrelated files were modified.

---

## Self-Review

- Spec coverage: sidebar, main heading, four quick actions, scheduled/history tabs and cards, empty state, light/dark themes, logout confirmation, responsive usability, and page-scoped reverse-chronological change logging are covered.
- Existing route behavior is explicitly preserved; the plan does not migrate routes or introduce a new history-detail route.
- Review-focus conditions are assigned to tests or browser verification. If no meeting-summary destination exists, that limitation must be recorded rather than fabricated.
