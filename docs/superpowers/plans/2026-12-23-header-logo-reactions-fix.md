# Header Logo & Reactions/Raise-Hand Header Fix — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Swap the meeting header logo to the CloudMeet brand (`zhsz.png`) and fix header-only alignment + downward tooltips for the reactions (smiley) and raise-hand controls, without touching footer behavior.

**Architecture:** Static-asset swap for the logo (theme-aware via existing `useLogo` defaults). For reactions/raise-hand, add an opt-in `surface="header"` prop to the shared `ReactionsIcon` component; header applies a `header-reactions` scope class; a new CSS modifier `.tooltip-header` repositions tooltips below the button inside that scope only.

**Tech Stack:** React 18 + Tailwind + headlessui (Popover), custom SVG icons, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-23-header-logo-reactions-fix-design.md`

## Global Constraints

- Source brand asset: `D:\code\jitsi\cloudmeet-electron\assets\icons\zhsz.png` (256×256 RGBA).
- Logo target files (overwrite): `upstream/plugnmeet-client/src/assets/imgs/main-logo-light.png`, `main-logo-dark.png`. Both must exist; hook `useLogo` falls back to these names.
- Header logo box (`headerLogo.tsx`): `h-[35px] md:h-[45px]`, `max-w-[100px] md:max-w-[120px]`, `object-contain`. Do not change layout numbers.
- Shared component: `upstream/plugnmeet-client/src/components/footer/icons/reactions.tsx` — default prop value must keep current footer rendering identical.
- CSS: add new rules; do not edit base `.tooltip` rules (footer depends on `bottom-[52px]`).
- `zhsz.png` is RGBA; if dark-theme contrast is poor, produce a white-on-transparent variant and save as `main-logo-dark.png` (builder call, note in commit).

## Review Focus

- Reactions popover still opens upward from the button in the footer AND in the header (only the **tooltip** changes direction in header). If a test only covers tooltip class, add a popover render smoke check.
- RTL: header container uses logical properties; `header-reactions` CSS must not break `dir="rtl"` (arrow `::before` uses `inset-inline-*` — keep new overrides logical too).
- Dark-theme tooltip colors: `.tooltip-header` must reuse existing `bg-Gray-50 dark:bg-dark-secondary2` and `body.dark` arrow overrides so both themes stay correct.
- `ReactionsIcon` has two render paths: raise-hand-only (`return raiseHandButton()` early) and full popover path. `surface` must flow through both.
- Header container classes in `header/index.tsx` use arbitrary-value selectors like `[&_.footer-icon]:!h-8`; the new scope class `header-reactions` must not be stripped by Tailwind (it appears in JS, so it will be).

---

### Task 1: Replace header logo PNGs with `zhsz.png`

**Files:**
- Modify: `upstream/plugnmeet-client/src/assets/imgs/main-logo-light.png` (binary overwrite)
- Modify: `upstream/plugnmeet-client/src/assets/imgs/main-logo-dark.png` (binary overwrite or dark variant)
- Reference: `upstream/plugnmeet-client/src/components/header/headerLogo.tsx` (no code change)
- Reference: `upstream/plugnmeet-client/src/helpers/hooks/useLogo.tsx` (no code change — already reads `main-logo-{light,dark}.png`)

**Interfaces:**
- Consumes: existing `useLogo` contract (`${assetPath}/imgs/main-logo-light.png` and `main-logo-dark.png`).
- Produces: new brand image rendered by `<HeaderLogo />` in both themes.

- [ ] **Step 1: Copy source asset to both logo slots**

```bash
cp "D:/code/jitsi/cloudmeet-electron/assets/icons/zhsz.png" \
   "D:/code/plugNmeet/upstream/plugnmeet-client/src/assets/imgs/main-logo-light.png"
cp "D:/code/jitsi/cloudmeet-electron/assets/icons/zhsz.png" \
   "D:/code/plugNmeet/upstream/plugnmeet-client/src/assets/imgs/main-logo-dark.png"
```

- [ ] **Step 2: Verify both files are valid PNG and identical size to source**

Run: `python -c "from PIL import Image; [print(p, Image.open(p).size, Image.open(p).mode) for p in [r'D:/code/plugNmeet/upstream/plugnmeet-client/src/assets/imgs/main-logo-light.png', r'D:/code/plugNmeet/upstream/plugnmeet-client/src/assets/imgs/main-logo-dark.png']]"`
Expected: both print `(256, 256) RGBA`.

- [ ] **Step 3: Build client to confirm assets bundle**

Run: `cd upstream/plugnmeet-client && pnpm build 2>&1 | tail -5`
Expected: build succeeds (exit 0).

- [ ] **Step 4: Commit**

```bash
git add upstream/plugnmeet-client/src/assets/imgs/main-logo-light.png upstream/plugnmeet-client/src/assets/imgs/main-logo-dark.png
git commit -m "feat(header): replace default logo with CloudMeet brand icon"
```

---

### Task 2: Add opt-in `surface="header"` prop to ReactionsIcon

**Files:**
- Modify: `upstream/plugnmeet-client/src/components/footer/icons/reactions.tsx` (add prop, thread to raiseHandButton + Popover)
- Test: `upstream/plugnmeet-client/src/components/footer/icons/__tests__/reactions.test.tsx` (create)

**Interfaces:**
- Consumes: none (self-contained).
- Produces: `ReactionsIcon({ surface?: 'footer' | 'header' })` — default `'footer'`. When `surface === 'header'`, wrapper gets `header-reactions` class and each tooltip `<span>` gets `tooltip-header` modifier class.

- [ ] **Step 1: Write failing test**

```tsx
import { render, screen } from '@testing-library/react';
import ReactionsIcon from '../reactions';

describe('ReactionsIcon surface prop', () => {
  it('applies header scope classes when surface="header"', () => {
    render(<ReactionsIcon surface="header" />);
    expect(document.querySelector('.header-reactions')).toBeTruthy();
    expect(document.querySelectorAll('span.tooltip-header').length).toBeGreaterThan(0);
  });

  it('keeps footer default without header classes', () => {
    render(<ReactionsIcon />);
    expect(document.querySelector('.header-reactions')).toBeNull();
    expect(document.querySelectorAll('span.tooltip-header').length).toBe(0);
  });
});
```

Note: mock store/i18n as other component tests in this repo do (see `src/components/header/__tests__/` if present, or add minimal `react-i18next` mock with `useTranslation: () => ({ t: (k) => k })`).

- [ ] **Step 2: Run test to verify it fails**

Run: `cd upstream/plugnmeet-client && pnpm vitest run src/components/footer/icons/__tests__/reactions.test.tsx`
Expected: FAIL — `header-reactions` not found / prop not supported.

- [ ] **Step 3: Implement the prop in `reactions.tsx`**

Signature changes only:
- Component: `const ReactionsIcon = ({ surface = 'footer' }: { surface?: 'footer' | 'header' }) => { ... }`.
- `raiseHandButton(extraClasses?: string)`: append `surface === 'header' ? 'header-reactions' : ''` to the `<button>` className via existing `clsx`.
- Tooltip span inside `raiseHandButton`: `<span className={clsx('tooltip', surface === 'header' && 'tooltip-header')}>{tooltipText}</span>`.
- Popover root (`<Popover className="reactions relative footer-icon">`): append `surface === 'header' ? 'header-reactions' : ''` via clsx.
- Tooltip span inside PopoverButton: same `tooltip-header` conditional.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd upstream/plugnmeet-client && pnpm vitest run src/components/footer/icons/__tests__/reactions.test.tsx`
Expected: PASS (2 tests).

- [ ] **Step 5: Run full existing reactions-related tests (regression)**

Run: `cd upstream/plugnmeet-client && pnpm test 2>&1 | tail -10`
Expected: no new failures.

- [ ] **Step 6: Commit**

```bash
git add upstream/plugnmeet-client/src/components/footer/icons/reactions.tsx upstream/plugnmeet-client/src/components/footer/icons/__tests__/reactions.test.tsx
git commit -m "feat(reactions): add surface prop so header can restyle tooltips"
```

---

### Task 3: Wire header + add `.tooltip-header` CSS

**Files:**
- Modify: `upstream/plugnmeet-client/src/components/header/index.tsx:76-79` (pass prop, add scope class)
- Modify: `upstream/plugnmeet-client/src/styles/common.css` (add `.header-reactions .tooltip-header` rules; keep base untouched)

**Interfaces:**
- Consumes: `ReactionsIcon` with `surface="header"` from Task 2; `header-reactions` and `tooltip-header` classes defined there.
- Produces: visual behavior — header reactions/raise-hand tooltips open **below** buttons; footer unchanged.

- [ ] **Step 1: Update header container**

In `src/components/header/index.tsx` line 76, change:

```tsx
<div className="hidden sm:flex items-center gap-0.5 [&_.footer-icon]:!h-8 [&_.footer-icon]:!w-8 [&_.footer-icon]:!min-w-8 [&_.footer-icon]:!border-0 [&_.footer-icon]:!shadow-none [&_.footer-icon-bg]:!h-8 [&_.footer-icon-bg]:!w-8 [&_.footer-icon-bg]:!shadow-none">
```

to add `gap-1` (replace `gap-0.5`) and add `[&_.footer-icon]:!rounded-[10px] [&_.footer-icon-bg]:!rounded-[8px]` to normalise rounding, then inside pass prop:

```tsx
<ReactionsIcon surface="header" />
<RecordingIcon />
```

(Keep `RecordingIcon` unchanged — alignment is already OK per screenshot.)

- [ ] **Step 2: Add CSS modifier in `common.css` (append, do not edit base `.tooltip`)**

```css
/* Header-scoped tooltips open downward instead of the footer default upward. */
.header-reactions .tooltip-header {
  top: calc(100% + 6px);
  bottom: auto;
}
.header-reactions .tooltip-header::before {
  bottom: auto;
  top: -6px;
  rotate: 225deg; /* keep logical: override rotate utility not available, use transform */
}
```

Replace `rotate: 225deg` with plain `transform: rotate(225deg);` (CSS file, not Tailwind context). Also extend the existing dark overrides so they apply here too:

```css
body.dark .header-reactions .tooltip-header::before { @apply bg-dark-secondary2; }
body.dark .header-reactions .tooltip-header::after { @apply bg-dark-secondary2; }
```

Keep `::after` (the footer mask) hidden in header scope so it doesn't draw over the header surface:

```css
.header-reactions .tooltip-header::after { display: none; }
```

- [ ] **Step 3: Visual check via dev build**

Run: `cd upstream/plugnmeet-client && pnpm build 2>&1 | tail -5`
Expected: build passes. (Full visual QA happens in deploy/dev per SOUL.md.)

- [ ] **Step 4: Run full test suite**

Run: `cd upstream/plugnmeet-client && pnpm test 2>&1 | tail -10`
Expected: all tests pass.

- [ ] **Step 5: Commit**

```bash
git add upstream/plugnmeet-client/src/components/header/index.tsx upstream/plugnmeet-client/src/styles/common.css
git commit -m "feat(header): scope reactions tooltips downward and align with neighbours"
```

---

### Task 4: Deploy to dev and visual verify

**Files:** none (deploy + manual verify per `SOUL.md`: local Docker uses `deploy/dev`).

**Interfaces:**
- Consumes: Tasks 1–3 outputs (new logo PNGs, header wiring, CSS).
- Produces: owner-verifiable screenshot evidence.

- [ ] **Step 1: Deploy client build**

Per repo convention, copy `plugnmeet-client/dist` into the dev deployment served by the local Docker stack, then restart the client-facing container so the new assets load. (Follow the same copy/restart pattern used in earlier system-settings deploys.)

- [ ] **Step 2: Visual check (owner or test bot)**

Confirm in a meeting room:
1. Header logo shows the new `zhsz.png` brand in light and dark theme.
2. Smiley and raise-hand icons align vertically with neighbours; same height (32px) and visual center.
3. Hovering either icon shows tooltip **below** the button, fully inside the header strip; dark theme readable.

- [ ] **Step 3: If dark logo unreadable, replace `main-logo-dark.png` with white-on-transparent variant**

Builder call: use PIL/sharp to composite a white silhouette of `zhsz.png`, save over `main-logo-dark.png`, commit as `fix(header): dark-variant logo for dark theme`.

---

## Self-review notes

- Spec coverage: logo swap (Task 1), surface prop + tests (Task 2), header wiring + CSS (Task 3), deploy/verify (Task 4). All covered.
- Footer unaffected: base `.tooltip` and default prop value guarantee this; Task 2 test pins it.
- Type/prop naming consistent: `surface`, `header-reactions`, `tooltip-header` used identically in Tasks 2 and 3.
- Review Focus items mapped: RTL (`::before` uses `inset-inline-*` in new rules — kept logical), dark theme (`body.dark` overrides added), popover direction (unchanged code path), raise-hand-only path (`raiseHandButton` also gets classes), Tailwind purge (`header-reactions` in JS).
