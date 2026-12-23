# Header Logo & Reactions/Raise-Hand Alignment Fix

**Intent:** Replace the plugNmeet header logo with the CloudMeet brand icon, and fix visual misalignment + tooltip occlusion for the reactions (smiley) and raise-hand controls in the meeting header.

**Why now:** Post-deploy screenshot shows (1) old plugNmeet branding, (2) smiley/raise-hand icons in header top-right look misaligned vs neighbours, and (3) their tooltips pop upward and are clipped by the header top edge.

**Goals:**
- Header logo renders `zhsz.png` in both light and dark themes.
- Reactions + raise-hand buttons align with adjacent header controls (DarkThemeSwitcher, Recording, Duration).
- Tooltips for these two controls open **downward** inside the header; unchanged in the footer.

**Non-goals:** No footer behavior change; no icon redesign; no i18n key changes; no server/API change.

**Anti-goals:** Don't regress footer tooltips; don't alter reactions popover logic; don't touch recording/dark-theme controls.

**Constraints:**
- Source brand asset: `D:\code\jitsi\cloudmeet-electron\assets\icons\zhsz.png` (256×256 RGBA).
- Logo must be theme-aware (light/dark variants supported by existing `useLogo` hook contract: `main-logo-light.png`, `main-logo-dark.png` in `src/assets/imgs/`).
- Header logo box: `h-[35px] md:h-[45px]`, max-width `100px/120px`, `object-contain` (see `headerLogo.tsx`). New logo must read at that size.
- Reactions/raise-hand are shared components (`src/components/footer/icons/reactions.tsx`) used by both footer and header. Any change must be opt-in per surface.
- Tooltip CSS lives in `src/styles/common.css` (`.tooltip`, `.tooltip::before/::after`, `.tooltip-left/right`, `.has-tooltip:hover .tooltip`). Footer relies on `bottom-[52px]` upward placement — do not change base `.tooltip`; add a header-scoped modifier.

## Approaches considered

1. **Replace default logo PNGs only** (copy `zhsz.png` over `main-logo-light.png` and `main-logo-dark.png`).
   - Pro: Zero code change, instantly themable via existing hook.
   - Con: Needs a dark-friendly variant; `zhsz.png` is a single RGBA image. If it has transparency and works on both surfaces, this is the cheapest correct fix.
2. **Point `useLogo` defaults at new files** (`main-logo-light.png` stays, add `main-logo-dark.png` derived from `zhsz.png`).
   - Same as #1 but keeps git history cleaner; both are really the same move. Approach #1 chosen: overwrite both PNGs with the new brand (same image for both themes if it renders acceptably on dark; otherwise generate a dark-tuned variant with inverted/solid backdrop).

For header alignment + tooltip:
3. **Add a `surface="header"` prop** on `ReactionsIcon` (and thread it to `raiseHandButton` and the Popover button). Header container in `header/index.tsx` already forces `[&_.footer-icon]:!h-8` etc.; we add `[&_.footer-icon]:!rounded-full` (or matching) and a wrapper class `header-reactions` so CSS can scope `top-full` tooltip overrides.
   - Pro: Explicit, no footer risk.
   - Con: Touches shared component signature.
4. **Pure CSS scoping** (target `.right .tooltip { top-full… }` in `common.css`).
   - Pro: No React change.
   - Con: Fragile — `.right` exists in other layouts; specificity wars. Approach #3 chosen: explicit prop + CSS modifier class.

## Decisions (owner-approved)

- **Logo**: Approach #1 — overwrite `main-logo-light.png` and `main-logo-dark.png` with `zhsz.png`. If visual check on dark theme shows poor contrast, generate a dark variant (white glyph on transparent) and save as `main-logo-dark.png`.
- **Alignment + tooltip**: Approach #3 — add `surface` prop to `ReactionsIcon`; when `surface="header"`, apply `header-reactions` class on wrapper and use a new CSS modifier `.tooltip-header` that positions the tooltip `top-full` (below the button) instead of `bottom-[52px]`. Header container also normalises height/rounding to match neighbours.

## Files

- Modify: `upstream/plugnmeet-client/src/assets/imgs/main-logo-light.png` (binary, overwrite from `D:\code\jitsi\cloudmeet-electron\assets\icons\zhsz.png`)
- Modify: `upstream/plugnmeet-client/src/assets/imgs/main-logo-dark.png` (binary, same source or dark-tuned variant)
- Modify: `upstream/plugnmeet-client/src/components/footer/icons/reactions.tsx` (add `surface?: 'footer'|'header'` prop, default `'footer'`; thread to `raiseHandButton` and PopoverButton wrapper)
- Modify: `upstream/plugnmeet-client/src/components/header/index.tsx` (pass `surface="header"` to `<ReactionsIcon />`; add wrapper class `header-reactions` on the containing div)
- Modify: `upstream/plugnmeet-client/src/styles/common.css` (add `.header-reactions .tooltip { top: calc(100% + 6px); bottom: auto; }` plus arrow flip; keep base `.tooltip` untouched)
- Test: `upstream/plugnmeet-client/src/components/footer/icons/__tests__/reactions.test.tsx` (new — render with `surface="header"`, assert modifier class present, assert footer default unchanged)

## Open questions for builder (minor, settled by recommendation)

- Does `zhsz.png` need a dark variant? → Render both; if dark unreadable, produce white-on-transparent version via sharp/PIL and save as `main-logo-dark.png`. Mark as your call in commit message.
- Exact header height match: header forces `!h-8` on footer-icon. Confirm reactions/raise-hand visually align with DarkThemeSwitcher (which uses its own classes). If off by <2px, adjust via `header-reactions .footer-icon { height:32px !important; width:32px !important; }` only within the new scope.

## Acceptance

- `pnpm build` succeeds; unit tests for reactions pass (existing + new surface test).
- Manual visual check: header shows new logo (light + dark), smiley/raise-hand align with neighbours, tooltips open below buttons in header; footer unchanged.
