# UI consolidation

Branch: `ui-consolidation`. Audit: [ui-consolidation-audit.md](ui-consolidation-audit.md). Both deleted before the merge.

## Problem

Make the UI more consistent, accessible, good-looking and maintainable without changing what it does. Phase B's visible harmonisation is the payoff; phase A makes it safe and lasting.

Baseline (a28e9231, 2026-12-06): 6,208 lines of CSS, 5,424 in `components.css`; `8px` 143 times; 55 colour literals outside `tokens.css`; 29 `style={{…}}`; 29 `*btn*` and 51 chip/tag/badge classes; 5 focus-ring styles. Already there, extended rather than redone: `docs/dev/ui-guidelines.md`, `test/palette.test.js`, `test/typeScale.test.js`, `check:css` (`scripts/css-overrides.js`), e2e under `reducedMotion: 'reduce'`, forced-colours overrides.

## Decisions

- In-house design system: tokens completed (spacing scale, radius set, elevation, semantic colours); shared Solid components only for a pattern that really repeats. Context skins (`lb-btn`, `lb-vc-btn` on glass…) become variants.
- CSS partials `public/styles/components/<name>.css`, each in `@layer components`, imported from `style.css` in their original order; no CSS import from a `.tsx` (it would leave the layer, `check:css` and `typeScale.test.js`).
- The presentation window shares the tokens, keeps its own scale (`clamp()`, glass, `--dur-4`) and may override tokens in `presentation.css`.
- Phase A is pixel-identical, except U179, U224, U268 (focus behaviour). Phase B is one approved visual change, from one mockup page.
- U-items in: U223, U177, U265, U39 (thumbnails and the avatar initial only) in B; U179, U224, U268 in A. Out (layout redesigns or wording): U189, U202, U213, U222, U250, U260, U263, U272.

### Proof of "pixel-identical"

- `pixel/pixel.spec.ts` + `pixel/playwright.config.ts`: e2e's settings (prod build, mocked `/api`, pinned fonts), the clock frozen in the page and in the Node mock; outside `e2e/` so check:journeys, pre-push and CI skip it. `npx playwright test -c pixel/playwright.config.ts`.
- `maxDiffPixels: 0`, default threshold; references taken at a28e9231 (an exported tree of that commit for cases added later), in the main checkout's ignored `.claude/worktrees/pixel-refs/` (`PIXEL_REFS` from a lane's worktree). Three runs on the unchanged base: identical.
- Matrix, both e2e projects (1440×900, 390×844), 41 cases: every route (Home first visit / signed in / a friend without avatar, Owned, Wishlist, Compare form and result, Publisher, Game Pass, a classic bundle, a pick & mix bundle with an owned pick and with a saving, a user list, a missing list, the rank screen, /bundles, /search with and without the panel, About, 404, /game with and without an appid); the panel over a list, on a DLC, its ⋯ menu; the lightbox on a screenshot and a trailer; the ⚙ and account popovers; the `?` dialog; states no-itad, upstream-down, stale, store-down, slow-meta, slow-media, a private profile; a visible focus ring; forced colours; present.html and its main window.
- Every difference is approved or fixed. The spec is deleted before the merge.

## Items

1. Split `components.css` into partials (done, 27abe326), a pure move. Proven by: the partials' rules concatenated match the old file line for line; pixel spec green.
2. Colour tokens, values unchanged (done, c246d686): `--on-media`, `--media-ground`, `--veil-*`, `--scrim-*`, `--text-strong`, `--accent-hover`, `--on-tier`; `typeScale.test.js` fails on a colour literal outside `tokens.css` and `presentation.css`'s token overrides, and in a `public/**/*.ts(x)` string (exempt: `transparent`, `currentColor`, a mask's alpha, a colour computed from data; the shop chip's hashed hue until item 9). Proven by: the test seen failing on the 55 literals first; `palette.test.js`'s new pairs (text on glass over white, the TV's glass, the lightbox ring on its halo, a hovered link); pixel spec green.
3. Spacing and radius tokens, values unchanged (done, 7f2dd468): `--space-1..11` (2–40px), `--radius-0/4/pill/round`; 481 spacing and 34 radius literals on the scale replaced, off-scale ones left for item 9. Proven by: pixel spec green.
4. Static `style={{}}` to CSS (done, e456f3a1): the fixed-token picks become `.tone-good/-bad/-owned`; data-driven ones stay (widths, URLs, CSS variables, score colours; the lightbox's imperatively toggled `display`). Proven by: pixel spec's pick & mix cases green.
5. Lane O, overlays: `<Popover>` and `<Dialog>` (`public/Popover.tsx`, `public/Dialog.tsx`, props per the audit's overlays §). Popover owns `bindNavPopover`, `aria-haspopup`/`aria-controls`, `close({ fallback })` through `keepFocus`; migrate the 6 nav popovers (AccountChip, prefsPopover/AppShell's ⚙, ViewTabs ×2, HomeRoute's tree ⋯, ListRoute's rank menu). Dialog owns `showModal`, `cancel`, the Tab wrap, focus return with a `handOffFocus` fallback and an optional overlay-history entry; migrate ShortcutsModal (Back then closes it: a new `Overlay` name). The lightbox keeps its code but returns focus through `handOffFocus`. The panel's own menus are out of scope. Proven by: `e2e/overlays.spec.ts`, parametrised over every Popover and Dialog: focus enters, Esc closes and returns focus to the trigger, the closed element is `toBeHidden()`, on phone the panel's box is inside the 390px viewport; Back with the shortcuts dialog open closes only it; existing Esc/Back/keepFocus/outside-click tests green unchanged; pixel spec green.
6. Lane F, focus: U179 (the skip link says "Skip to content" where the route has no table), U224 (one rule on open: the panel's first stop, everywhere, Search's row ring aside), U268 (Enter on a rank pick hands focus to the same side's pick of the next pair, `keepFocus`); e2e for the panel full-screen on a phone and every visible control ≥ 24×24px at 390px on each main route (links in running text exempt; violations reported for item 9, not restyled). Files: `AppShell.tsx` (skip link), `panel.tsx` (`focusPanel`), `SearchRoute.tsx`, `RankRoute.tsx`, `e2e/focus.spec.ts`. Proven by: each U-item's test in `e2e/focus.spec.ts` seen failing before its fix; the two gap tests; pixel spec green outside the focus cases.
7. Lane C, controls (after 5 and 6): partials `components/button.css`, `icon-button.css`, `chip.css`, `focus.css` gather the rules the audit's target-set § lists, each context skin rewritten as a role-named variant of identical computed values (B then collapses variants by editing values, not markup); `<IconButton>` (required `label`) and `<Chip kind="filter|action|label|status">` (the kind picks the element and `aria-pressed`) where the markup repeats; `.name-status-badge` + `.game-search-badge` → one class; `is-copied` replaces both `--copied` classes; rules that render nothing removed (`.panel-present-btn--on`, the `--copied` border on a borderless element); `<SourceFailed>` for the message-plus-Retry duplicated in `panelCards.tsx` and `panel.tsx`. Proven by: pixel spec green; `npm test`; `npm run test:e2e` once; a grep of the audit's class list shows no dead variant.
8. Phase B mockup: one page "visual language" — spacing scale, radii, chip shape and its 3 roles, button hierarchy, elevation, one focus ring (plus on-media), and U223, U177, U265, U39 (thumbnails, avatar initial); also the audit's visible findings (a pressed Players tag shows nothing; three filter chips look three ways; `.status-badge-neutral` a label in the status pill; `.panel-close`'s ring over the hero). Submitted while A runs. Proven by: the user's approval of the page.
9. Phase B alignment, after A merges, as approved by item 8: values of the variants and tokens, the off-scale literals snapped; then `typeScale.test.js` also fails on padding/margin/gap/inset and radii off the scale (0 and 1–3px strokes exempt; exception format: a trailing `/* off-scale: <why> */`); the pixel references retaken on the result. Any other visible change also goes through a mockup. Proven by: the new rule seen failing before the snap; the pixel spec's diff images, compared with the mockup, approved as one difference; the e2e suite green; `palette.test.js` pairs (3:1 for rings and control borders, text on media and glass).
10. Docs: frontend.md's module map (partials, Popover, Dialog, IconButton, Chip, SourceFailed), ui-guidelines.md (one line on what tells a chip from a button: action vs label by border, hover, cursor; the focus rings; the spacing/radius rule), `docs/images/` re-shot (`screenshots` skill) where B changes the screen; CHANGELOG at the merge. Proven by: doc-lint and doc-refs in `npm run check`; the re-shot images listed in the merge's body.

## Done when

- Items 1–10 done; the pixel spec, then this plan and its audit, deleted before the merge.
- The existing e2e pass without changing any role or accessible name (the ~900 `getByRole` are the ARIA proof); a class selector may move to `getByRole` if the test checks no less.
- Forced-colours overrides and their e2e stay green. Every new or changed animation goes through `animate`/`--dur-*`, has a `no-preference` test and reaches its end state under `reduce`.

## Dropped

- Tailwind or another CSS framework: a 5,400-line rewrite duplicating the tokens.
- Styled component kits: a theme to fight, and weight.
- CSS anchor positioning: rejected before (frontend.md): the nav's flex-wrap pushed a popover off screen on Galaxy S10 / Firefox Android.
- stylelint: the existing test covers it.
- Kobalte/Ark UI, `@axe-core/playwright`: only for a named accessibility gap the existing tests miss, asked first (new dependency).
- Mapping the lightbox's 14–24px pill radii to `--radius-pill` in item 3: the matrix doesn't show the video controls or the TV pill, so identity there was unproven; left to item 9.

## Open questions

- Lane C runs after O and F rather than in parallel: it renames classes in every screen's file, which would conflict with both. Accepted unless a reviewer sees a clean split.
