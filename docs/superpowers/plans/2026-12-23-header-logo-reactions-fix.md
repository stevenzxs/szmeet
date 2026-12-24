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

- Reactions popover opens **upward** (`bottom-full mb-3`) in the footer AND **downward** (`top-full mt-3`) in the header. (Revised after visual QA: the original "popover stays upward in header too" assumption only holds for the footer — from the top header, an upward panel lands entirely above `y=0`, outside the viewport and unclickable.) Only the **tooltip** direction is toggled by surface via `.tooltip-header` (header tooltip below button; footer tooltip keeps `bottom-[52px]` upward).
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
2. Smiley and raise-hand icons align vertically with neighbours; same height (32px) and visual center (inner face and button both `32×32` at `y=15.5..47.5`, center Y `31.5`, SVG center Y `31.5`).
3. Hovering either icon shows tooltip **below** the button with a ~6px gap from the visible inner face (bubble top `y=53.5` vs inner face bottom `47.5`), fully inside the header strip; dark theme readable. Clicking the header smiley opens the emoji panel **downward** inside the viewport (`top-full` + `mt-3`, top ≈ `y=59.5`) with every emoji button clickable (panel `z-50` above tooltip `z-[9]`).
4. Footer non-regression (revised scope after QA 2026-12-23): on desktop `1440×900` — and in fact at **every** breakpoint and menu in the current product — `footer` does **not** render reactions or raise-hand. `src/components/footer/index.tsx` renders only `getVisibleToolbarItems()` over `PRODUCT_TOOLBAR_ORDER` (`mic`, `webcam`, `screenshare`, `invite`, `participants`, `chat`, `layout`, `whiteboard`, `polls`, `minutes`, `leave`) plus `MenusIcon` ("More options"); neither list nor menu contains `ReactionsIcon`. Codebase-wide, the **only** `<ReactionsIcon>` mount is `src/components/header/index.tsx` passing `surface="header"`, inside a `hidden sm:flex` container (DOM-mounted at all widths, CSS-visible at viewport width ≥ `640px`/`sm`; standalone raise-hand button shown at ≥ `768px`/`md` and as a row inside the popover panel below `768px`). **No entry mounts `ReactionsIcon` with default (`footer`) surface.** Therefore item 4 is verified as:
   - Default `surface` (`'footer'` or omitted / `undefined`) produces `PopoverButton`, `PopoverPanel` (`bottom-full mb-3` upward) and tooltip (`tooltip`, base `bottom-[52px]` upward) classes **identical to pre-change code** — pinned by `reactionSurface.test.ts` unit tests.
   - If a footer-surface entry point is added later, additionally verify in a browser at that entry that both tooltip and popover still open **upward**.

- [ ] **Step 3: If dark logo unreadable, replace `main-logo-dark.png` with white-on-transparent variant**

Builder call: use PIL/sharp to composite a white silhouette of `zhsz.png`, save over `main-logo-dark.png`, commit as `fix(header): dark-variant logo for dark theme`.

---

## Self-review notes

- Spec coverage: logo swap (Task 1), surface prop + tests (Task 2), header wiring + CSS (Task 3), deploy/verify (Task 4). All covered.
- Footer unaffected: base `.tooltip` and default prop value guarantee this; Task 2 test pins it.
- Type/prop naming consistent: `surface`, `header-reactions`, `tooltip-header` used identically in Tasks 2 and 3.
- Review Focus items mapped: RTL (`::before` uses `inset-inline-*` in new rules — kept logical), dark theme (`body.dark` overrides added), popover direction (footer `bottom-full` upward, header `top-full` downward per revised Review Focus), raise-hand-only path (`raiseHandButton` also gets classes), Tailwind purge (`header-reactions` in JS; button/panel class literals in `reactionSurface.ts` under `src`, verified present in built `dist` CSS).

---

## QA 跟进修复记录（item 18 跟进，2026-12-23）

基于 `7c34292` 的视觉验收报告（`artifacts/test-reports/header-visual-qa-1798011334903/REPORT.md`）进行跟进修复：

- **对齐偏差与 tooltip 0 间距根因**：`header/index.tsx` 的 `[&_.footer-icon]:!h-8 [&_.footer-icon]:!w-8 ...` 只作用于带 `.footer-icon` 的元素。外层 `<Popover>` wrapper 有 `footer-icon`，被压成 `32×32`（`y=15.5..47.5`，中心 `31.5`）；但内层 `PopoverButton` 没有 `footer-icon`，保留 `md:h-11`（44px）与 `border-[3px]`，实测 `44×44`，内部 `.footer-icon-bg` 虽被强制 `32×32` 却落在 `y=21.5..53.5`（中心 `37.5`，低 6px）。而 `.header-reactions .tooltip-header` 的 `top: calc(100% + 6px)` 相对 wrapper 底边 `47.5` 定位在 `y=53.5`，与笑脸内框底边 `53.5` 贴死。
- **对齐修复**：新增 `reactionsButtonClass(surface)` 并接入 `PopoverButton`。`surface === 'header'` 时在原有基础类后追加 `!h-8 !w-8 !min-w-8 !rounded-[10px] !border-0 !p-0`（Tailwind v4 `!important` 覆盖 `md:`/`3xl:` 非 important 的响应式宽高与边框，与举手按钮的 header 表现一致）。使 `PopoverButton` 渲染为 `32×32`（`y=15.5..47.5`，中心 `31.5`），无边框/零内边距，`.footer-icon-bg` 回到 `y=15.5..47.5`，SVG（18px 高）中心回到 `31.5`（`y=22.5..40.5`），tooltip 顶边 `53.5` 与内框底边 `47.5` 恢复 `6px` 间距。footer（含 `undefined`）输出与改造前逐字符一致。
- **Popover 方向修正根因与方案**：`PopoverPanel` 原先固定 `bottom-full ... mb-3` 向上弹出，在顶栏弹出后首个表情 `👍` 底边为 `-6.4`（视口外不可点），且受 `main.plugNmeet-app.overflow-hidden` 顶边裁剪。新增 `reactionsPanelClass(surface)` 接入 `PopoverPanel`：header 使用 `absolute top-full start-1/2 ltr:-translate-x-1/2 rtl:translate-x-1/2 mt-3 z-50 ...`（去掉 `bottom-full`/`mb-3`，改 `top-full`/`mt-3` 向下弹出，保留 LTR/RTL 居中与 `z-50`；`z-50` 高于 hover tooltip 的 `z-[9]` 且与顶栏 `HeaderMenus` 的 `z-50` 一致，面板不被 tooltip 遮挡）。footer/`undefined` 保留原 `bottom-full ... mb-3` 类串不变。
- **默认值收敛**：`reactionSurface.ts` 的 `reactionsScopeClass`、`reactionsTooltipClass` 及新增 helper 均签名为 `(surface: ReactionsSurface = 'footer')`（接受 `undefined` 并内部兜 `'footer'`），`reactions.tsx` 组件 props 移除重复的 `surface = 'footer'` 默认值，消除默认值漂移。
- **挂载点核实**：全仓库仅 `src/components/header/index.tsx:77` 挂载 `<ReactionsIcon surface="header" />`（父容器 `hidden sm:flex`，`<640px` 隐藏，`640–767px` 举手在弹层内，`≥768px` 举手独立显示）；`footer` 与 More options 按 `PRODUCT_TOOLBAR_ORDER` 本就不含这两项，无任何入口使用默认 `footer` surface。
- **测试与构建**：TDD 红→绿（先写测试确认 `reactionsButtonClass`/`reactionsPanelClass` 不存在导致 5 项失败，再实现转绿）。`reactionSurface.test.ts` 从 3 项扩至 7 项；全量 `pnpm test` **552/552 通过**（40 个文件，基线 548 个）；`pnpm lint:typecheck`（`tsc --noEmit`）通过；`pnpm build` 成功，`dist` CSS 确认含 `!important` 覆盖规则与 `top-full`/`mt-3`/`z-50`，JS 产物含新 helper 输出。
