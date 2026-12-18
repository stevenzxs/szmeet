# Manager Menu Icons Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add matching xicons Tabler icons to the three manager navigation items on desktop and narrow screens.

**Architecture:** Add the React Tabler package from xicons and import only the three selected icons into `AdminLayout`. Extend the existing manager layout contract test to pin icon-to-label mapping while preserving current navigation behavior.

**Tech Stack:** React, TypeScript, pnpm, Vitest, xicons `@ricons/tabler`.

**Spec:** `docs/superpowers/specs/2026-12-17-manager-menu-icons-design.md`

## Global Constraints

- Keep existing menu labels, route semantics, selection behavior, and responsive layout unchanged.
- Use `@ricons/tabler`: `Users`, `CalendarEvent`, and `History`; icons are 18px and decorative.
- Import only icons needed by this navigation.

## Review Focus

- Tree-shaking/import size: import only the three required icon exports.
- Accessibility: icons must not duplicate the accessible name already supplied by visible labels.
- Responsive navigation: the icon and label must remain visible and aligned at narrow widths.
- Theme/selection state: icon color follows surrounding text, including active and dark states.
- Existing section selection: adding icon elements must not change button roles, click behavior, or `aria-current`.

---

### Task 1: Add xicons Tabler icons to manager navigation

**Files:**
- Modify: `upstream/plugnmeet-client/package.json`
- Modify: `upstream/plugnmeet-client/pnpm-lock.yaml`
- Modify: `upstream/plugnmeet-client/src/portal/components/AdminLayout.tsx`
- Test: `upstream/plugnmeet-client/src/portal/__tests__/adminLayout.test.ts`
- Modify: `docs/frontend/meeting-web-design.md` (manager menu specification and record link as appropriate)
- Modify: `docs/frontend/pages/manager.md` (append implementation record at top)

**Interfaces:**
- Consumes: Existing `AdminLayout` navigation item keys, labels, and `active` state.
- Produces: Each manager navigation button renders its matching icon and unchanged label.

- [x] **Step 1: Write the failing test**

Extend the admin layout contract test to assert `Users` with `用户管理`, `CalendarEvent` with `会议预定`, and `History` with `会议历史`; retain current shell, responsive, theme, logout, and section-change assertions.

- [x] **Step 2: Run test to verify it fails**

Run: `corepack pnpm exec vitest run src/portal/__tests__/adminLayout.test.ts`
Expected: FAIL because the icon imports/mappings are not yet present.

- [x] **Step 3: Add dependency and implement icon rendering**

Run: `corepack pnpm add @ricons/tabler` from `upstream/plugnmeet-client`.
Import only `Users`, `CalendarEvent`, and `History`; associate them with the existing menu items. Render each at 18px with `aria-hidden="true"`, using inherited text color and a small gap before the label.

- [x] **Step 4: Run focused test and static checks**

Run: `corepack pnpm exec vitest run src/portal/__tests__/adminLayout.test.ts` from `upstream/plugnmeet-client`.
Expected: PASS.

Run: `corepack pnpm lint:typecheck && corepack pnpm lint:oxlint` from `upstream/plugnmeet-client`.
Expected: both commands exit successfully.

- [x] **Step 5: Update manager documentation**

Document the xicons Tabler package, icon mapping, and unchanged responsive menu behavior in `docs/frontend/meeting-web-design.md`; prepend a dated implementation/verification record in `docs/frontend/pages/manager.md`.

- [x] **Step 6: Verify production build and diff**

Run: `corepack pnpm build` from `upstream/plugnmeet-client` and `git diff --check` from the repository root.
Expected: build succeeds and diff check reports no whitespace errors.

- [x] **Step 7: Commit**（2026-12-18 按主人要求与退出/主题图标及 ThemeToggle 去边框改动合并为单个原子提交，未单独执行下方提交命令。）

```bash
git add upstream/plugnmeet-client/package.json upstream/plugnmeet-client/pnpm-lock.yaml upstream/plugnmeet-client/src/portal/components/AdminLayout.tsx upstream/plugnmeet-client/src/portal/__tests__/adminLayout.test.ts docs/frontend/meeting-web-design.md docs/frontend/pages/manager.md
git commit -m "feat(portal): add icons to manager navigation"
```
