# P3 Design–Code Gap Inventory

Audited against `docs/frontend/meeting-web-design.md` §§4.2–4.6, the existing P3 implementation plan, and original `docs/ui/meet.pen` boards. `.pen` was inspected only through Pencil MCP.

## Confirmed compliant

| Requirement | Current evidence | Disposition |
|---|---|---|
| Meeting toolbar order and permission filtering | `src/helpers/toolbarConfig.ts` and `src/helpers/__tests__/toolbarConfig.test.ts`; smoke expects all 11 ordered keys | Already met |
| Toolbar pinned at room bottom | `Footer` is rendered by room shell; `#main-footer` uses fixed footer height; main room area is flex | Already met on desktop; narrow reachability needs an explicit browser assertion |
| Minutes panel content scrolls independently | `MinutesPanel` uses `min-h-0 flex-1 overflow-y-auto` | Already met |
| Minutes assistant/status area at panel bottom | Footer is a non-scroll sibling following flex-1 scroll content in full-height panel | Already met structurally; assert bounds in smoke |
| Minutes close clears right panel | Close action had used `setActiveSidePanel('MINUTES')` (toggle behavior) | Fixed with a right-only close action; chat remains independent |
| Theme support | Tailwind light/dark variants present in toolbar, panel, and shell; smoke captures both themes | Already met; visual smoke remains required |
| Portal date/day and tabs | `HomePage.tsx` initially placed date and weekday in one left block; tabs on the same header row | Fixed: tabs now appear right-aligned on the next row |
| Portal logout confirmation | `PortalRail` previously logged out immediately, contrary to §4.2 | Fixed: confirmation dialog wraps explicit logout |
| Portal card action placement | `HomePage.tsx` action group follows flex content but can wrap; ensure stable right alignment against design | Fix if browser audit reproduces mismatch |
| Admin shell | Existing `AdminLayout` exposed “返回会议首页”, put theme/logout in the header, and logged out immediately, contrary to §§4.5–4.6 | Fixed: removed home link, moved theme/logout to rail bottom, added confirmation |
| Admin history summary action | “查看纪要” only set a notice and did not navigate to meeting detail; design specifies detail/summary view but detail view is not implemented in P3 | Blocked/out-of-scope: requires the separate meeting detail workflow/API, do not invent navigation target |
| Admin manager view switching | `PortalApp` hash changes select lazy route components and replace the whole view | Already within existing P3 route design; no local selected view state. Route shell may remount, but broad refactor deferred unless smoke reproduces unacceptable flicker |
| Registration and detailed room/meeting flows | P3 code has implemented components; portions of the document still call registration/full details “to do” and are not new P3 scope | Audit; do not expand beyond confirmed P3 behavior |

## Planned change/testing sequence

1. Task 2 complete: Minutes close dispatches right-only close; state tests and desktop/mobile toolbar + panel geometry smoke assertions pass.
2. Task 3 complete: home header is corrected to two rows, logout confirmation is covered, and home/scheduling flows pass browser smoke.
3. Task 4 complete for confirmed scope: admin rail/footer and logout confirmation are covered; scheduled/history/recording/role checks pass. “View minutes” detail flow remains out of scope because no detail endpoint/page exists.
4. Task 5 complete: all browser smoke scripts pass against the local development stack; screenshots are captured under `docs/operations/evidence/`.

## Baseline

- `corepack pnpm run test`: 25 files, 482 tests passed.
- `corepack pnpm run lint:typecheck`: passed.
- `corepack pnpm run build`: passed with existing warnings (AdminUsersPage unlabeled control; static config script bundling notices; `video:media-controls` CSS pseudo-class warning).
- Working tree began with user changes to `docs/frontend/meeting-web-design.md`, `docs/ui/meet.pen`, and untracked production-client-config spec/plan; these are not to be overwritten.

## Implementation verification

- Full client Vitest: 26 files, 484 tests passed.
- TypeScript typecheck: passed.
- Oxlint: passed with existing AdminUsersPage associated-label warning.
- Build: passed with the baseline warnings above.
- Format check: fails on 16 pre-existing files not touched by this alignment; modified files were formatted directly, without broad reformatting unrelated sources.
- `node scripts/smoke-meetings-ui.mjs`: PASS, including narrow toolbar reachability, Minutes panel close and footer geometry, theme checks, admin schedule/history, and recording download.
- `node scripts/smoke-portal.mjs`: PASS, including admin logout confirmation, user creation, generated-password login and disabled-account rejection.
- `node scripts/smoke-auth-meeting.mjs`: PASS, register → login → quick meeting → join token.
- Expected negative-case logs: HTTP 400 when verifying a cancelled meeting cannot be joined, and HTTP 401 when verifying a disabled account cannot log in.
- Browser screenshots are stored under `docs/operations/evidence/` (`p3-*.png` and `p2-admin-users-*.png`).
- Two debug screenshots from earlier failing smoke attempts were removed after diagnosis; final passing evidence was retained.
