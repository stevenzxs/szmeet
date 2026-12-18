# Theme Toggle Plain Style Design

**Status:** Proposed  
**Date:** 2026-12-18

## Intent

Make the manager sidebar theme toggle visually consistent with the adjacent unbordered logout control shown in the user's reference.

## Scope

- Change only the shared `ThemeToggle` button styling from bordered/white/shadowed to an unbordered text-button treatment matching logout.
- Preserve the existing mode-dependent moon/sun icon and label, 18px icon size, left-to-right alignment, and theme toggle behavior.
- Keep the current hover background feedback and existing hit target height.

## Non-goals

- Do not add borders or button surfaces to logout.
- Do not change navigation, icon semantics, theme logic, or other page layout.

## Approaches

- **A. Make both controls bordered buttons:** rejected because the user explicitly wants the theme toggle to match the unbordered logout control.
- **B. Make the theme toggle an unbordered text button (selected):** remove border, white background, and shadow from the shared theme toggle while retaining icon/label alignment and hover feedback. This is the smallest change and preserves the control's accessibility and behavior.

## Verification

- Add a regression assertion that `ThemeToggle` no longer uses border/background/shadow classes and retains inline-flex alignment.
- Run focused and full frontend tests, rebuild, and verify the manager page via local Caddy.
