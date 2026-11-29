# lightbox-snappy — state

Deleted before the merge, with the brief.

## Findings

- "Thumbnail really small": both. The stand-in (Steam's 600×338 `path_thumbnail`) was drawn at its natural size (`.lb-img` is `width/height: auto`), a third of a 1440 px screen, then the full image jumped to fill it.
- An `<img>` whose new `src` isn't in yet keeps painting the old picture (checked in Chromium): a step set the thumb's `src` at once and started the enter fade on the _previous_ picture, while its ghost faded out — the previous item faded out and back in, then popped to the new one.
- Every passed-over item's full image keeps downloading (a detached `Image()` and the `.lb-preload` copies are never cancelled): 48 full images for a 30-step held ↓ (desktop, first try).
- Steam's CDN has no mid-size screenshot (`.1280x720`, `.1024x576`, `.800x450` → 404): recorded in integrations.md.

## Baseline

`node scripts/lightbox-measure.js` at 06515e8f (+ Steam-median image sizes), medians of 3, load 16.6. Times in ms.

| metric           | phone taps-x | taps-y | held-y | desktop taps-x | taps-y | held-y |
| ---------------- | -----------: | -----: | -----: | -------------: | -----: | -----: |
| shownPct         |            0 |      0 |      0 |             25 |     43 |      0 |
| meaningfulMs     |         3231 |   5289 |   2245 |            184 |    256 |   2554 |
| landMeaningfulMs |         3231 |   5289 |   2245 |            295 |    375 |   2554 |
| landSharpMs      |         8765 |  15656 |   6011 |            829 |    875 |   7721 |
| blankFrames      |            8 |     19 |     99 |              4 |      6 |     72 |
| staleFrames      |          226 |    412 |    130 |             43 |    122 |    173 |
| dimFrames        |           25 |     47 |    103 |             22 |     45 |     86 |
| changesPerStep   |         1.20 |   1.50 |   0.20 |           1.60 |   1.75 |   0.93 |
| sizeJumps        |            0 |      0 |      0 |              1 |      1 |      1 |
| droppedFrames    |            0 |     11 |     33 |              3 |      5 |      3 |
| fullStarted      |            4 |      9 |      4 |              4 |      9 |     27 |
| fullCancelled    |            0 |      0 |      0 |              0 |      0 |      0 |
| imageKB          |         2113 |   3380 |   1687 |           1690 |   3730 |  11434 |

- Phone: the landing's thumbnail waits behind full images of items passed over (200 KB/s); no size jump since a 600 px thumbnail already overfills 390 px.
- Desktop: every landing jumps from the 600 px stand-in to the full box.

## Changes

## Tried and dropped

## Where it paused

Measuring the baseline; first change (keep the picture until the next one's own is in, stand-in at the full box) written, not yet measured.
