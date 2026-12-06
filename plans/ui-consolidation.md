# UI consolidation (branch `ui-consolidation`)

Make the UI more consistent, accessible, good-looking and maintainable without changing what it does. Phase B's visible harmonisation is the payoff; phase A makes it safe. Audit: [plans/ui-consolidation-audit.md](ui-consolidation-audit.md) (deleted with this plan before the merge).

## Baseline (a28e9231, 2026-12-06)

- CSS: 6,208 lines, 5,424 of them in `components.css`; `8px` 143 times; 55 colour literals outside `tokens.css`; 29 `style={{…}}` in `.tsx`.
- 29 `*btn*` classes, 51 chip/tag/badge/pill classes; focus rings: see the audit.
- Already there, extended rather than redone: `docs/dev/ui-guidelines.md`, `test/palette.test.js`, `test/typeScale.test.js`, `check:css` (`scripts/css-overrides.js`), e2e in `reducedMotion: 'reduce'`, forced-colors overrides.

## Decisions

- In-house design system: tokens completed (spacing scale, radius set, elevation, semantic colours), shared Solid components only for a pattern that really repeats. Context skins (`lb-btn`, `lb-vc-btn` on glass…) become variants.
- CSS partials `public/styles/components/<name>.css`, each in `@layer components`, imported from `style.css` in their original order; no CSS import from a `.tsx` (it would leave the layer, `check:css` and `typeScale.test.js`).
- The presentation window shares the tokens, keeps its own scale (`clamp()`, glass, `--dur-4`) and may override tokens in `presentation.css`.
- Rejected: Tailwind or another CSS framework (a 5,400-line rewrite duplicating the tokens); styled component kits (a theme to fight, weight); CSS anchor positioning (rejected before: the nav's flex-wrap pushed a popover off screen on Galaxy S10 / Firefox Android); stylelint (the existing test covers it). Kobalte/Ark UI or `@axe-core/playwright` only for a named accessibility gap the existing tests miss, asked first (new dependency).

## Proof of "pixel-identical" (phase A)

- `pixel/pixel.spec.ts` with `pixel/playwright.config.ts`: e2e's settings (prod build, mocked `/api`, pinned fonts), clock frozen in the page and in the Node mock; outside `e2e/` so check:journeys, pre-push and CI skip it. Run by hand: `npx playwright test -c pixel/playwright.config.ts`.
- `maxDiffPixels: 0`, default threshold; references taken at a28e9231 before any change, in the main checkout's ignored `.claude/worktrees/pixel-refs/` (`PIXEL_REFS` for a lane's worktree). Three runs on the unchanged base: 76/76 identical.
- Matrix (both e2e projects, 1440×900 and 390×844): every route (Home first visit / signed / private friend, Owned, Wishlist, Compare form and result, Publisher, Game Pass, a bundle, a user list, a missing list, the rank screen, /bundles, /search with and without the panel, About, 404, /game with and without an appid); the panel over a list, a DLC, its ⋯ menu; the lightbox on a screenshot and a trailer; the ⚙ and account popovers; the `?` dialog; states no-itad, upstream-down, stale, store-down, slow-meta, slow-media; a visible focus ring; forced colours; present.html and its main window.
- Every difference is approved or fixed. Deleted before the merge.

## Phase A: pixel-identical

1. **Split** `components.css` into partials (done, 27abe326): pure move, the concatenated rules match the old file line for line; pixel spec green.
2. **Tokens, values unchanged** (done): colours (c246d686: `--on-media`, `--media-ground`, `--veil-*`, `--scrim-*`, `--text-strong`, `--accent-hover`, `--on-tier`; the colour rule in `typeScale.test.js`; new pairs in `palette.test.js`), spacing and radii (7f2dd468: `--space-1..11` = 2–40px, `--radius-0/4/pill/round`; 481 + 34 literals on the scale replaced, off-scale ones left for B), static inline colours to `.tone-*` (e456f3a1). Elevation: one real shadow in the app (a card's hover lift), left to B's mockup. The shop chip's hashed hue is allowed in the test until U177. Proof: pixel spec 82/82 after each commit, `npm test`.
3. **Components and accessibility**, parallel lanes, one file set each, merged `--no-ff` into this branch (not `main`): see Lanes below. Proof per lane: pixel spec, the lane's e2e, and the new tests listed.

## Phase B: one approved visual change

- One mockup page "visual language": spacing scale, radii, chip shape and its 3 roles, button hierarchy, elevation, the single focus ring, plus U223, U177, U265, U39 (thumbnails and the avatar initial only). Prepared after the audit and submitted while A runs; approved once.
- Alignment starts once A is merged and counts as one approved difference; then the pixel references are retaken on the result. Any other visible change also goes through a mockup.
- At B's end, `typeScale.test.js` also fails on padding/margin/gap/inset and radii off the scale (0 and 1–3px strokes exempt; the exception format is a trailing `/* off-scale: <why> */`).
- `docs/images/` re-shot (`screenshots` skill) where B changes the screen.

## U-items

- In: U223, U177, U265, U39 (thumbnails and avatar initial only) in B; U179, U224, U268 (focus behaviour: the one accepted exception to "doesn't change what it does") in A's accessibility lane.
- Out (layout redesigns or wording): U189, U202, U213, U222, U250, U260, U263, U272.

## Done when

- The colour rule above holds; the spacing/radius rule holds at B's end.
- The audit table is applied: no dead variant left. ui-guidelines.md says in one line what tells a chip from a button (action vs label: border, hover, cursor).
- Overlays, one rule per type: a modal dialog traps focus and returns it to its trigger; a popover or menu doesn't trap, closes on Esc or an outside click, and returns focus to its trigger; the panel is unchanged. One e2e per `<Popover>`/`<Dialog>`: focus enters, Esc closes and returns focus, the closed element is `toBeHidden()`. Still green: Esc closes the innermost layer first; Back closes one overlay at a time; keepFocus when the trigger is gone; popovers inside the screen at 390px; the panel full-screen on a phone.
- The existing e2e pass without changing any role or accessible name (the ~900 `getByRole` are the ARIA proof). A class selector may move to `getByRole` if the test checks no less.
- Every new semantic token has its pairs in `palette.test.js`, text over media and glass included (hero, lightbox, TV), and 3:1 for focus rings and control borders (WCAG 1.4.11). Forced-colours overrides and their e2e stay green.
- Every control ≥ 24×24px at 390px, checked in e2e on the phone project.
- Every new or changed animation goes through `animate`/`--dur-*`, has a `no-preference` test and reaches its end state under `reduce`.
- frontend.md (module map) and ui-guidelines.md up to date.

## Lanes (phase A3)

Pixel-identical like the rest of A, except U179, U224 and U268. New e2e go in a new spec file per lane (`e2e/overlays.spec.ts`, `e2e/focus.spec.ts`), named with their journey ids, so lanes don't meet at the end of `scenarios.spec.ts`. Lanes O and F run in parallel, each in its own worktree branched from this branch and merged back `--no-ff`; lane C runs after both, since it touches every screen's file. A lane's mockup need (a visible change) is reported, not built: it goes to phase B's page.

- **O, overlays**: `<Popover>` and `<Dialog>` (new `public/Popover.tsx`, `public/Dialog.tsx`), props as the audit's §1 proposes. Popover owns `bindNavPopover`, `aria-haspopup`/`aria-controls`, `close({ fallback })` through `keepFocus`; migrate the 6 nav popovers (AccountChip, prefsPopover/AppShell's ⚙, ViewTabs ×2, HomeRoute's tree ⋯, ListRoute's rank menu). Dialog owns `showModal`, `cancel`, the Tab wrap, focus return with a `handOffFocus` fallback and an optional overlay-history entry; migrate ShortcutsModal (Back then closes it: a new `Overlay` name). The lightbox keeps its own code but returns focus through `handOffFocus`. The panel's own menus are out of scope. Proof: in `e2e/overlays.spec.ts`, one test per Popover instance (parametrised) and per Dialog: focus enters, Esc closes and returns focus to the trigger, the closed element is `toBeHidden()`, and on phone the panel's box is inside 390px; Back with the shortcuts dialog open closes only it; the existing Esc/Back/keepFocus/outside-click tests stay green unchanged.
- **F, focus**: U179 (the skip link says "Skip to content" where the route has no table), U224 (one rule on open: the panel's first stop, everywhere, Search's row ring aside), U268 (Enter on a rank pick hands focus to the same side's pick of the next pair via `keepFocus`). Plus e2e for two gaps: the panel is full-screen on a phone; every visible control on each main route is ≥ 24×24px at 390px (links inside running text exempt) — violations found are reported for B, not restyled here. Files: `AppShell.tsx` (skip link only), `panel.tsx` (`focusPanel`), `SearchRoute.tsx`, `RankRoute.tsx`, `e2e/focus.spec.ts`. Proof: each U-item's test seen failing before its fix.
- **C, controls** (after O and F): partials `components/button.css`, `icon-button.css`, `chip.css`, `focus.css` gather the rules the audit's §4 lists under Button, IconButton, Chip, StatusMark, each context skin rewritten as a role-named variant of identical computed values (so B collapses variants by editing values, not markup); `<IconButton>` (required `label`) and `<Chip kind="filter|action|label|status">` (the kind picks the element and `aria-pressed`) only where the markup repeats; `.name-status-badge` + `.game-search-badge` → one class; `is-copied` replaces the two `--copied` classes; dead rules that render nothing removed (`.panel-present-btn--on`, the `--copied` border on a borderless element); `<SourceFailed>` for the message-plus-Retry duplicated in `panelCards.tsx` and `panel.tsx`. The audit table's verdicts are applied: no dead variant left. Proof: pixel spec, `npm test`, `npm run test:e2e` once.
- Found by the audit, for B's mockup (visible): `.list-plays-mostly-tag.active` never matches, so a pressed Players tag shows nothing; three filter chips look three ways; `.status-badge-neutral` is a label in the status pill; 5 focus-ring styles (target: default, on-media, maybe accent); `.panel-close` over the hero has the plain ring, not the on-media one; U223 is partly stale (the panel's developer is now a link, the developer pills always filter).

## Dropped
