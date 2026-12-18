# Theme Toggle Plain Style Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the theme toggle visually match the adjacent unbordered logout control.

**Architecture:** Preserve the existing shared `ThemeToggle` and its behavior; remove only bordered button surface styles. Extend the current portal contract test, then rebuild and verify through local Caddy.

**Tech Stack:** React, TypeScript, Vitest, Vite, Docker Caddy test endpoint.

**Spec:** `docs/superpowers/specs/2026-12-18-theme-toggle-plain-style-design.md`

## Global Constraints

- Theme toggle remains unbordered like logout.
- Preserve mode-specific icon/label, 18px icons, inline alignment, theme behavior, and hover feedback.
- Do not change logout styling or other page layout.

## Review Focus

- Toggle remains visually unbordered while retaining usable hover feedback — test class contract and inspect browser computed styles.
- Theme label/icon behavior is unchanged — retain existing icon contract test and verify after rebuild.

---

### Task 1: Unborder the shared theme toggle

**Files:**
- Modify: `upstream/plugnmeet-client/src/portal/__tests__/adminLayout.test.ts`
- Modify: `upstream/plugnmeet-client/src/portal/ui.tsx`

**Interfaces:**
- Consumes: existing shared `ThemeToggle`.
- Produces: same theme behavior and icon/label layout with no border, white background, or shadow classes.

- [x] **Step 1: Add a failing style assertion**

Assert the `ThemeToggle` class contains `inline-flex h-10 items-center gap-2` and hover background but no border, white background, or shadow classes.

- [x] **Step 2: Run focused test and confirm failure**

Run: `corepack pnpm --dir upstream/plugnmeet-client exec vitest run src/portal/__tests__/adminLayout.test.ts`

Expected: FAIL because `ui.tsx` currently has bordered, white-background, shadow classes.

- [x] **Step 3: Remove only surface classes**

In `ui.tsx`, remove border, background, and shadow utility classes from `ThemeToggle`; preserve `inline-flex h-10 items-center gap-2`, padding, text color, transition, hover background, and dark-mode hover/text styling.

- [x] **Step 4: Run focused and full frontend tests**

Run: focused Vitest test and `corepack pnpm --dir upstream/plugnmeet-client test`.

Expected: PASS.

- [ ] **Step 5: Build and verify through Caddy**

Run: `corepack pnpm --dir upstream/plugnmeet-client run build`; verify `http://meet.localhost:8088/#/manager` has matching unbordered theme/logout controls and theme icons still work.

Expected: build and browser verification pass.

> 进度说明（2026-12-18）：`corepack pnpm --dir upstream/plugnmeet-client run build` 生产构建已通过（保留既有 `config.js` 与 LightningCSS `video:media-controls` 警告）；本轮未执行本地 Caddy 浏览器 DOM/视觉复核，因此本步骤保留未勾选。
