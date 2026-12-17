# Manager Responsive Views Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Align the unified manager desktop shell with `meet.op`, support user-selectable table/card layouts for users and history, and eliminate whole-page horizontal overflow at 390px.

**Architecture:** Keep business data/API logic in existing section pages. Add a small shared view-preference hook that stores each section's explicit choice in localStorage and uses the responsive breakpoint only as its initial default. Render table and card presentations from the same existing row data; adapt the shared shell and scheduled cards responsively.

**Tech Stack:** React 19, TypeScript, Tailwind CSS 4, Vitest, existing Playwright/browser QA setup.

**Spec:** `docs/superpowers/specs/2026-12-17-manager-responsive-views-design.md`

## Global Constraints

- Desktop shell: 220px sidebar, 36px main padding, 28px page title.
- Users and history both support table and card views with accessible manual controls.
- First visit defaults to table on desktop and cards on narrow screens; persist manual choices separately per section in browser local storage.
- Narrow table mode scrolls horizontally within the table container only; whole page must not overflow horizontally.
- Scheduled meetings remain card-based; filters and actions wrap on narrow screens.
- Preserve APIs, permissions, existing operations, theme toggle, logout confirmation, and uncommitted work.
- Do not add dependencies or synchronize preferences across devices.
- Execution ruling: user selected implementation in the current checkout despite it being `main` with unrelated uncommitted manager work; no worktree will be created, and all pre-existing edits must be preserved.

## Review Focus

- Stored preference from another viewport overrides responsive default while unset preference follows viewport: test hook behavior for both.
- Invalid or unavailable localStorage value must not break rendering: test fallback to responsive default.
- Card and table views must expose identical available row operations, including conditional recording download: test representative items.
- Long email, meeting title, link, or room ID must remain contained; table overflow stays locally scrollable: verify 390px browser layout.
- All three sections must remain usable at 390px with no document-level horizontal overflow: browser-check users, scheduled, history.

---

## File Map

- Create `upstream/plugnmeet-client/src/portal/viewPreference.ts`: pure preference read/write and viewport-default helpers.
- Create `upstream/plugnmeet-client/src/portal/hooks/useAdminViewPreference.ts`: React hook applying the responsive default and persisted section-specific user choice.
- Create `upstream/plugnmeet-client/src/portal/components/AdminViewToggle.tsx`: accessible table/card toggle shared by users and history.
- Modify `upstream/plugnmeet-client/src/portal/components/AdminLayout.tsx`: align desktop geometry, provide narrow-screen navigation and responsive shell layout.
- Modify `upstream/plugnmeet-client/src/portal/pages/AdminUsersPage.tsx`: add view toggle, responsive table wrapper, card presentation, and design identity/stability notes.
- Modify `upstream/plugnmeet-client/src/portal/pages/AdminHistoryPage.tsx`: add view toggle, responsive table wrapper, and card presentation.
- Modify `upstream/plugnmeet-client/src/portal/pages/AdminScheduledPage.tsx`: constrain long content and wrap filter/card actions at narrow widths.
- Add focused tests under `upstream/plugnmeet-client/src/portal/__tests__/` for preference utilities/hook and view rendering contracts.
- Update `docs/frontend/meeting-web-design.md` and `docs/frontend/pages/manager.md` after verification.

## Task 1: Add persisted responsive view preference

**Files:**
- Create: `upstream/plugnmeet-client/src/portal/viewPreference.ts`
- Create: `upstream/plugnmeet-client/src/portal/hooks/useAdminViewPreference.ts`
- Test: `upstream/plugnmeet-client/src/portal/__tests__/viewPreference.test.ts`

**Interfaces:**
- `type AdminView = 'table' | 'cards'`.
- `getDefaultAdminView(matchesNarrow: boolean): AdminView` returns `cards` when narrow, otherwise `table`.
- `readAdminViewPreference(section: 'users' | 'history', storage: Storage): AdminView | null` reads a versioned, section-specific key; invalid values return `null`.
- `writeAdminViewPreference(section, view, storage): void` stores the explicit choice.
- `useAdminViewPreference(section): { view: AdminView; setView(view: AdminView): void }` resolves initial preference from localStorage, otherwise `matchMedia('(max-width: 767px)')`; resize may update only while no explicit preference is stored.

- [ ] **Step 1: Write failing tests** for desktop and narrow defaults, separate users/history keys, valid persistence, invalid stored value, and storage exceptions.
- [ ] **Step 2: Run the focused test and confirm failures** using `corepack pnpm --dir upstream/plugnmeet-client exec vitest run src/portal/__tests__/viewPreference.test.ts`.
- [ ] **Step 3: Implement pure preference helpers** with key prefix `pnm.admin-view.v1.` and safe exception handling.
- [ ] **Step 4: Implement the hook** so explicit user choice persists and viewport changes affect only unset preferences.
- [ ] **Step 5: Run the focused tests** and confirm all preference cases pass.

## Task 2: Align the manager shell and mobile navigation

**Files:**
- Modify: `upstream/plugnmeet-client/src/portal/components/AdminLayout.tsx`
- Test: `upstream/plugnmeet-client/src/portal/__tests__/adminLayout.test.tsx`

**Interfaces:**
- Keep the existing `AdminLayoutProps` API and section callback.
- Shell at desktop uses 220px sidebar and 36px main padding; title uses 28px sizing.
- At narrow widths navigation becomes a compact top area, not a fixed-width left rail; all controls stay reachable without document-level horizontal scrolling.

- [ ] **Step 1: Add failing render tests** for active section, navigation callback, responsive class contract, and retained theme/logout controls.
- [ ] **Step 2: Run the focused test and confirm expected failures** with Vitest.
- [ ] **Step 3: Update shell geometry and responsive navigation** without changing section/auth behavior.
- [ ] **Step 4: Run layout tests and existing admin route tests**; confirm logout confirmation and theme controls remain present.

## Task 3: Implement users table/card presentations

**Files:**
- Create: `upstream/plugnmeet-client/src/portal/components/AdminViewToggle.tsx`
- Modify: `upstream/plugnmeet-client/src/portal/pages/AdminUsersPage.tsx`
- Test: `upstream/plugnmeet-client/src/portal/__tests__/adminUsersView.test.tsx`

**Interfaces:**
- `AdminViewToggle` accepts `{ value: AdminView; onChange: (view: AdminView) => void; label: string }` and exposes two keyboard-accessible pressed-state buttons.
- Both views consume the existing `users` array and preserve status filtering, pagination, create, disable/enable, and reset-password actions.

- [ ] **Step 1: Add failing tests** for toggle labels/pressed state, row parity between layouts, all existing row actions, and admin identity/stability note.
- [ ] **Step 2: Run the focused test and confirm failure**.
- [ ] **Step 3: Add the shared toggle and connect the users preference hook**; render one of two presentations from the same user records.
- [ ] **Step 4: Wrap the table in a local overflow container** with a readable minimum width; implement narrow card layout with long email wrapping.
- [ ] **Step 5: Run users view tests and portal suite**; confirm data actions are unchanged.

## Task 4: Implement history table/card presentations

**Files:**
- Modify: `upstream/plugnmeet-client/src/portal/pages/AdminHistoryPage.tsx`
- Test: `upstream/plugnmeet-client/src/portal/__tests__/adminHistoryView.test.tsx`

**Interfaces:**
- Use `AdminViewToggle` and `useAdminViewPreference('history')` from earlier tasks.
- Both presentations consume `filtered` history items and preserve summary notice and conditional recording download behavior.

- [ ] **Step 1: Add failing tests** for preference toggle, matching records in both views, summary behavior, and download availability only when `canDownloadRecording(item)` is true.
- [ ] **Step 2: Run the focused test and confirm failure**.
- [ ] **Step 3: Render cards or the existing table** from `filtered`, wrapping the table in a local horizontal-scroll container.
- [ ] **Step 4: Run history view tests and portal suite**; confirm existing recording eligibility logic remains authoritative.

## Task 5: Make scheduled meetings fit narrow screens

**Files:**
- Modify: `upstream/plugnmeet-client/src/portal/pages/AdminScheduledPage.tsx`
- Test: `upstream/plugnmeet-client/src/portal/__tests__/adminScheduledResponsive.test.tsx`

**Interfaces:**
- No API/state changes; preserve schedule, copy, enter, and delete actions.
- Long links and titles wrap or truncate within the card; action controls wrap without widening the document.

- [ ] **Step 1: Add failing responsive contract tests** for action presence and long-link wrapping/container classes.
- [ ] **Step 2: Run the focused test and confirm failure**.
- [ ] **Step 3: Add min-width constraints, safe wrapping, and responsive action wrapping** to card content.
- [ ] **Step 4: Run scheduled page tests and portal suite**.

## Task 6: Browser verification and documentation sync

**Files:**
- Modify: `docs/frontend/meeting-web-design.md`
- Modify: `docs/frontend/pages/manager.md`
- Verify: all changed portal components at desktop and 390px.

- [ ] **Step 1: Run frontend tests, typecheck, lint, formatter check, and build** using the repository's established commands.
- [ ] **Step 2: Verify in an authenticated browser** at desktop and 390px: all section navigation, first-visit defaults, manual toggle persistence after reload, both views/actions, theme/logout, and no document horizontal overflow.
- [ ] **Step 3: Update manager design records** with actual observed outcomes only; distinguish automated tests from browser checks.
- [ ] **Step 4: Run `git diff --check` and inspect the final diff**, preserving unrelated/pre-existing user changes.

## Self-Review

- **Spec coverage:** Desktop shell and identity note (Task 2/3), selectable views and independent persistence (Tasks 1/3/4), narrow local table scrolling (Tasks 3/4), scheduled wrapping (Task 5), constraints and documentation (Task 6).
- **Interfaces:** Shared `AdminView` and preference helpers are defined in Task 1; toggle props are defined in Task 3; Tasks 4 consumes these exact interfaces.
- **Review focus tests:** Preference migration/invalid values and errors (Task 1), parity of available operations in both views (Tasks 3/4), long content and document overflow (Tasks 3–5 and browser verification).
- **Scope:** No API, role, route, dependency, or business workflow changes.
- **Task 1 implementation note:** Local storage access is wrapped because reading `window.localStorage` itself may throw in restricted browser contexts; hook initialization falls back safely.
