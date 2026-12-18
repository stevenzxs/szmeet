# Manager Footer Icons Design

**Status:** Proposed  
**Date:** 2026-12-17

## Intent

Make the theme and logout controls match the approved management UI reference and behave consistently across portal pages.

## Scope

- Update the shared `ThemeToggle` to show a sun icon with “浅色” in light mode and a moon icon with “深色” in dark mode.
- Add a logout icon before “退出登录” in the manager sidebar, keeping icon and text horizontally aligned.
- Rebuild the frontend and verify the manager page through the local Caddy endpoint.

## Non-goals

- Do not change manager navigation, authentication, theme behavior, or unrelated page layout.
- Do not modify Docker/Caddy configuration or database state.

## Approaches

- **A. Manager-only theme control:** Replace or override the shared control only in the manager. Rejected because login and registration would retain inconsistent theme icons.
- **B. Shared theme control plus manager logout icon (selected):** Update the shared `ThemeToggle` for consistency and add the logout icon in `AdminLayout`; this matches the request while limiting changes to the affected controls.

## Implementation and verification

- Add regression assertions before changing production components.
- Use the existing Tabler icon package and preserve 18px icon sizing and decorative `aria-hidden` treatment.
- Run focused and project tests, build the client, and verify the rendered manager page via `http://meet.localhost:8088/#/manager`.
