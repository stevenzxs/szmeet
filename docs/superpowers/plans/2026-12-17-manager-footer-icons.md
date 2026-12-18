# Manager Footer Icons Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Align shared theme controls and manager logout control with the approved icon treatment.

**Architecture:** Keep the existing shared React controls and use the already-installed `@ricons/tabler` icon package. Extend the current contract tests before changing `ui.tsx` and `AdminLayout.tsx`, then rebuild and check the running local Caddy endpoint.

**Tech Stack:** React, TypeScript, Tabler icons, Vitest, Vite, Docker Caddy test endpoint.

**Spec:** `docs/superpowers/specs/2026-12-17-manager-footer-icons-design.md`

## Global Constraints

- Light theme shows a sun icon and “浅色”; dark theme shows a moon icon and “深色”.
- Manager logout shows an icon before “退出登录”, horizontally aligned.
- Do not alter manager navigation, theme behavior, database state, or Caddy configuration.

## Review Focus

- Theme-mode icon/label pair remains correct in either mode — pin with source contract assertions and browser DOM verification.
- Logout icon remains decorative and precedes the label — pin with `AdminLayout` contract assertion and browser DOM verification.
- Shared theme control remains usable on login/register — run portal tests after component change.

---

### Task 1: Theme and logout icon controls

**Files:**
- Modify: `upstream/plugnmeet-client/src/portal/__tests__/adminLayout.test.ts`
- Modify: `upstream/plugnmeet-client/src/portal/ui.tsx`
- Modify: `upstream/plugnmeet-client/src/portal/components/AdminLayout.tsx`

**Interfaces:**
- Consumes: existing `ThemeToggle` and `AdminLayout`, plus installed `@ricons/tabler` icons.
- Produces: shared `ThemeToggle` with mode-specific sun/moon icon plus label; manager logout button with decorative leading icon.

- [x] **Step 1: Add failing contract assertions**

Assert in the existing Vitest contract suite that `ThemeToggle` uses sun/moon icons and pairs the current mode with the corresponding label, and that `AdminLayout` imports/renders a decorative logout icon before its label.

- [x] **Step 2: Run focused tests and confirm expected failure**

Run: `corepack pnpm --dir upstream/plugnmeet-client exec vitest run src/portal/__tests__/adminLayout.test.ts`

Expected: FAIL because the shared toggle and logout button currently use text/glyphs without the requested Tabler icons.

- [x] **Step 3: Implement the minimal UI changes**

In `ui.tsx`, render `Sun` for light mode and `Moon` for dark mode, each 18×18 with `aria-hidden="true"`, preserving labels and toggle behavior. In `AdminLayout.tsx`, render the existing Tabler `Logout` icon at 18×18 before “退出登录”, with `aria-hidden="true"`, and use inline-flex alignment.

- [x] **Step 4: Run focused and project tests**

Run: `corepack pnpm --dir upstream/plugnmeet-client exec vitest run src/portal/__tests__/adminLayout.test.ts` and `corepack pnpm --dir upstream/plugnmeet-client test`.

Expected: PASS.

- [ ] **Step 5: Build and verify through local Caddy**

Run: `corepack pnpm --dir upstream/plugnmeet-client run build`; open `http://meet.localhost:8088/#/manager` and verify theme icon/label and logout icon/label visually and in the DOM.

Expected: build succeeds and browser shows the requested controls from the rebuilt assets.

> 进度说明（2026-12-18）：`corepack pnpm --dir upstream/plugnmeet-client run build` 生产构建已通过（保留既有 `config.js` 与 LightningCSS `video:media-controls` 警告）；本轮未执行本地 Caddy 浏览器 DOM/视觉复核，因此本步骤保留未勾选。
