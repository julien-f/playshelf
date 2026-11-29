# Lightbox: a step never waits for the next picture

Branch: `lightbox-instant-step`

## Problem

- A lightbox step (key, button, swipe) keeps the current picture until the next one's thumbnail is decoded, up to `LB_KEEP_MAX_MS` (150 ms, `public/lightbox.tsx:109`), and only then slides (`loadLbImage`, `public/lightbox.tsx:585`; `keep`, `:2053`). On anything but a warm cache every step feels late: the input is acknowledged only once the network answers.
- Criteria: (1) the slide starts on the input, always; (2) never another item's picture in the entering slot; (3) on a normal connection, the picture is there from the slide's first frame; (4) no extra downloads during a held key, little extra otherwise (Steam CDN images, [integrations.md](../docs/dev/integrations.md)).
- Chosen: slide at once onto a frame already the picture's size; the picture appears in it once decoded; the neighbours' thumbnails are decoded ahead so the frame is rarely seen.

## Items

1. A step (`dir !== 0`) no longer waits: the outgoing picture is pushed out and the new item enters in the same render, whatever its load state. If its full image or thumbnail is already decoded (`lbLoadedSrcs`), it is in the entering slot from the start; otherwise the slot is an empty frame. A render without a step (`dir === 0`: media landing, latch) keeps today's keep-until-in behaviour, so a re-render doesn't flash. Swipes and in-place burst swaps follow the same rule.
   Proven by: e2e — rewrite "F1 edge: a step keeps the picture until the next one's thumbnail is in, which sharpens in place" (`e2e/scenarios.spec.ts:6691`): with the thumbnail and full image held and the clock paused, a step adds `.lb-ghost` and gives `.lb-img` its `lb-anim-right` class at once, with no `src` from shot 1; releasing the thumbnail then the full image still sharpens in place (same width).
2. The empty frame has the picture's box: when the URL names its size (`.WxH.`, as the thumbnail's box already uses at `public/lightbox.tsx:653`), `.lb-img` gets that box (`min(100dvw, aspect × 100dvh, Wpx)`, `aspect-ratio`) and a faint surface colour with the existing loading spinner over it, so something visibly slides in; a URL without a size keeps today's empty slot. The picture then shows in place without a jump.
   Proven by: e2e — in item 1's test, while held, `.lb-img`'s width equals the width it has once the thumbnail shows (to the pixel), and the lightbox is `lb--loading`; a screenshot with no size in its URL (banner) still enters with opacity 0.
3. The neighbours' thumbnails are decoded ahead: on entering an item that isn't at a held key's pace (`rapid`), `preloadLbNeighbours` decodes the previous and next items' thumbnails at once (detached `Image()` + `decode()`, kept referenced until stale, added to `lbLoadedSrcs`); their full images keep waiting for the shown item's full image, as today (`public/lightbox.tsx:2180`).
   Proven by: e2e — with the full images held, open on shot 1, let its neighbours' thumbnails land, pause the clock, step: `.lb-img`'s `src` is shot 2's thumbnail in the same frame as the slide starting (no empty frame recorded by `recordLbSrcs`). The existing "a held lightbox key fetches no thumbnail for the items it passes" (`:6784`) stays green.
4. A swipe onto a picture still loading leaves the frame, not the picture swiped away.
   Proven by: e2e — "F1 edge: on a phone, a swipe onto a picture still loading doesn't snap the one left back" (`:9059`) asserts shot 1's picture is gone from `.lb-img` (no `src` from shot 1) instead of `opacity: 0`.
5. Docs and changelog: rewrite the "Never another item's frame…" bullet (`docs/dev/panel-and-lightbox.md:64`) to the new rule and its why (a wait read as a late input), delete `LB_KEEP_MAX_MS` if item 1 leaves it only for `dir === 0` renders that don't need a cap, a `Changed` entry ("Lightbox steps start at once, without waiting for the next picture to load").
   Proven by: `npm run check` (doc-lint, changelog structure) and the full e2e suite on desktop and phone.

## Dropped

- Shorter wait (150 → ~50 ms): still waits, still slides onto black on a slow connection.
- Instant slide without neighbour thumbnails: on a phone the empty frame would show on most steps.
- Keep today's wait: the reported problem.

## Open questions

- Should the picture fade in over the frame (~100 ms) or appear at once? Leaning: appear at once, as the sharpening already does; a fade adds a timer for little.
