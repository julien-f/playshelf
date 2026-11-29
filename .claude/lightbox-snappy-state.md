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

3. **Fetch full images only where a burst stops; cancel what's left; the hero under the lightbox on thumbnails** (load 45–49, vs change 2 at 64): phone landing to its own picture 3142/5454/3597 → 1654/2072/1911, to sharp 8618/15757/8359 → 3154/3422/3361; image KB 2112/3618/3040 → 1064/1358/2031. Desktop held-y landing 2724 → 375, sharp 7990 → 642, KB 12699 → 3847, full images started 28 → 16 (14 cancelled); taps-x shows its own picture on 25 → 100 % of steps. Cost: desktop taps-x sharp 417 → 583 (the landing's full waits out the 200 ms burst window). E2e: "a burst of lightbox steps fetches the full image only where it stops".

4. **Nothing loaded behind a held key: the panel's hero under the lightbox, and thumbnails at a held key's pace** (same-load before/after, load 3–7): desktop held-y landing to its own picture 1040 → 286, to sharp 1273 → 456, 3.9 → 1.5 MB; phone held-y 1631 → 1263 KB (times unchanged, its keys arrive slower than 100 ms under CPU ×4). Taps unchanged. Found with the dump's initiators: the hero's thumbnail fallback showed (an unset `src` counted as broken) and its stand-in background loaded; and a pending `Image()`'s thumbnail kept downloading after its `src` was removed, its full image didn't. E2e: "a held lightbox key fetches no thumbnail for the items it passes" (failed before); the two burst tests now tap 150 ms apart.
   - Change 3's desktop held-y 375 ms was a loaded-machine run: at load 3 the same commit measures 1040. Held-y on desktop swings with how key repeats line up with media landing; compare same-session runs only.

5. **The page behind stays still during game steps: the list moves to the game, and the ground tint is sampled, as the lightbox closes** (same-load before/after, load 34–45): image KB 1044/1253/1568 | 991/2876/1558 → 1044/1100/1024 | 991/2828/917; phone taps-y landing 2234 → 1944, held-y 1829 → 1595 (sharp 3600 → 3310, 3262 → 3028); desktop held-y sharp 576 → 448, its first picture 242 → 293 and taps-y 237 → 278 within noise. Capsule requests in a desktop held-y dump 64 → 30 (the rest: the list's first page loading). E2e: "the panel's ground isn't sampled under the lightbox's game steps, only as it closes" (failed before). Part of C229 (the tint per game); its `syncLbZoomBtn` layout read is left.

6. **C232: static icons cached for a day** (`server.js`): unit-tested header rule; the drop in favicon requests not observed (the benchmark runs vite preview). Also closed C218: the blank on a game step is gone (change 1), and preloading the next game's landing would only help revisited games, already cached.

7. **No forced layout per step: the zoom button syncs as a picture goes in** (phone, 5 runs, same session, load 31–35): held-y landing 1572 → 1152, sharp 2972 → 2485; dropped frames 0/23/86 → 0/20/77 (noise). Closes C229. No new e2e (the zoom button's own test covers it).

8. **The ghost under the item coming in, holding while it fades in** (benchmark now reads layers in paint order; load 38–45): dimmed frames 0/6/0 | 5/40/0 → 0/0/0 | 0/0/0; stale 233 → 223 and 122 → 111 on taps-y; times within noise (phone held-y swings 1150–2090 ms between identical runs). E2e: the burst test checks the ghost sits under the picture (failed before).

## Tried and dropped

- Deferring a latch re-render's full image within a burst too (the lone banner → first screenshot render has `dir` 0): desktop held-y full images 16 → 3, but landing to its own picture 375 → 926 and sharp 642 → 1156 (5 runs). The landing's thumbnail then shared the link with the list's capsules and the panel's thumbnails instead; see next.
- Preloading the thumbnails two steps away too (same-load A/B, load 1–2): game steps and held keys unchanged, held-y +86 KB (phone) and desktop taps-y +150 KB. Its one gain, phone taps-x landing 1750 → 7 ms, is the scenario's: its landing (s6) is s1's neighbour two steps back through the wrap. Dropped: bytes up for a gain only a second quick step after a settle sees.
- The idea list is otherwise done: a shorter enter slide is a matter of taste (asked at the hand-over), swipes aren't in the benchmark.

## Where it paused

Done criteria met: `/code-review` findings fixed (b11cd8e0), full e2e 1053 passed, `npm run check` clean. Final run (load 2.6), phone taps-x / taps-y / held-y: to its own picture 1745 / 2066 / 1151 ms, to sharp 3211 / 3449 / 2469 ms, 0 blank, 0 dimmed, 0 size jumps; desktop 107 / 230 / 284 and 540 / 409 / 419 ms. Waiting on the user's test and merge go-ahead; the merge (`node scripts/merge.js start lightbox-snappy`) adds the CHANGELOG entry and deletes this file and the brief.
