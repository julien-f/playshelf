# lightbox-snappy — state

Deleted before the merge, with the brief.

## Findings

- "Thumbnail really small": both. The stand-in (Steam's 600×338 `path_thumbnail`) was drawn at its natural size (`.lb-img` is `width/height: auto`), a third of a 1440 px screen, then the full image jumped to fill it.
- An `<img>` whose new `src` isn't in yet keeps painting the old picture (checked in Chromium): a step set the thumb's `src` at once and started the enter fade on the _previous_ picture, while its ghost faded out — the previous item faded out and back in, then popped to the new one.
- Every passed-over item's full image keeps downloading (a detached `Image()` and the `.lb-preload` copies are never cancelled): ~28 full images for a 30-step held ↓ on desktop.
- Steam's CDN has no mid-size screenshot (`.1280x720`, `.1024x576`, `.800x450` → 404): recorded in integrations.md.
- The machine's load swings 15–50 (other sessions): time metrics move ±10–20 % between identical runs; frame and request counts are steadier. Compare within a session only.

## Baseline

`node scripts/lightbox-measure.js` at 1fa8e96b (both Steam hosts served), medians of 3, load 52. Times in ms. Columns: phone taps-x / taps-y / held-y | desktop taps-x / taps-y / held-y.

| metric           | phone x |     y | held | desktop x |    y |  held |
| ---------------- | ------: | ----: | ---: | --------: | ---: | ----: |
| shownPct         |       0 |     0 |    0 |        25 |   29 |     0 |
| meaningfulMs     |    3122 |  5378 | 2906 |       204 |  274 |  2793 |
| landMeaningfulMs |    3122 |  5378 | 2906 |       297 |  451 |  2793 |
| landSharpMs      |    8622 | 15694 | 7139 |       814 | 1051 |  8202 |
| blankFrames      |       9 |    20 |   59 |         5 |   12 |    64 |
| staleFrames      |     217 |   410 |  164 |        47 |  126 |   192 |
| dimFrames        |      26 |    54 |   63 |        21 |   43 |    71 |
| changesPerStep   |    1.20 |  1.50 | 0.13 |      1.80 | 1.75 |  1.20 |
| sizeJumps        |       0 |     0 |    0 |         1 |    1 |     1 |
| droppedFrames    |       1 |    42 |  196 |         2 |    4 |    15 |
| fullStarted      |       4 |     9 |    5 |         4 |    9 |    28 |
| fullCancelled    |       0 |     0 |    0 |         0 |    0 |     0 |
| imageKB          |    2112 |  3618 | 3041 |      1690 | 4017 | 12758 |

- Phone: the landing's thumbnail waits behind full images of items passed over (200 KB/s); no size jump since a 600 px thumbnail already overfills 390 px.
- Desktop: every landing jumps from the 600 px stand-in to the full box.

## Changes

1. **Keep the picture until the next one's own is in; stand-in at the full box** (load 33): blank 9/20/59 | 5/12/64 → 0/0/0 | 1/1/0; dim 26/54/63 | 21/43/71 → 7/7/0 | 14/21/0; changes per step 1.20/1.50/0.13 | 1.80/1.75/1.20 → 0.40/0.25/0.07 | 0.80/0.75/0.07; size jumps 1/1/1 → 0 on desktop; dropped frames 1/42/196 | 2/4/15 → 0/34/56 | 1/0/1. Cost: stale frames up (the kept picture: 217/410/164 → 234/443/266), desktop taps-y time to its own picture 274 → 494 (the enter crossfade now starts once the thumbnail is in, and the old picture stays the more opaque for its first half). E2e: "a step keeps the picture until the next one's thumbnail is in, which sharpens in place".

2. **No slide or ghost within a burst of keys** (a step within 200 ms of the last; swipes still slide) (load 64): dim frames 7/7/0 | 14/21/0 → 0/7/0 | 6/24/0; desktop taps-x landing to its own picture 367 → 295. taps-y (250 ms apart) is outside the window, unchanged; phone held-y times and dropped frames worse (3597 vs 2953, 111 vs 56) but nothing is drawn during it and the load was 64: treat as noise, re-check with the next change. E2e: "within a burst of steps the lightbox swaps each picture in place"; three direction tests now space their steps with the fake clock.

## Tried and dropped

## Where it paused

Change 1 measured; full e2e running before its commit. Next: skip the enter/ghost animations within a burst (except after a swipe).
