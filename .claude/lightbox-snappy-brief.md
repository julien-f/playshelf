# Brief: a snappy lightbox

Branch `lightbox-snappy`, worktree `.claude/worktrees/lightbox-snappy` (npm ci done; ports: `node scripts/ports.js e2e|mock`). Deleted before the merge, with the state file below.

## Goal

Stepping fast through the lightbox — ←/→ between shots, ↑/↓/R between games, swipes, a held key — feels instant and steady: no flicker, never a blank frame, and on a slow network something meaningful shows at once and sharpens without a jump.

## What the user reports (2026-11-29)

- Not reactive enough when stepping quickly between images and games.
- It flickers a lot.
- The thumbnail is really small — first establish what that means: the stand-in drawn at its natural size, too low-res when stretched, or both.
- Full images are large and slow to load.

## Already known

- [code-backlog.md](../docs/dev/code-backlog.md): C218 (a game step preloads only within the game), C229 (layout/script cost per game step, held ↓ drops frames), C232 (`/favicon.svg` re-requested on every step). Fold them in and close what you fix, in the fixing commit.
- Its baseline line (above C218) has a phone profile to reuse: 390×844, CPU ×4, 1.6 Mbps / 150 ms, 1080p JPEGs on the mock.
- Code: `public/lightbox.tsx` (`loadLbImage`, `renderLightbox`, `preloadLbNeighbours`, `fadeOutLbItem`, the `lb--loading` toggle), `public/mediaItems.ts`, `public/lightboxSwipe.ts`. Behaviour and its whys: [panel-and-lightbox.md](../docs/dev/panel-and-lightbox.md) (lightbox part).

## Method

1. **Measure before changing.** Build a repeatable script (Playwright on `node scripts/mock-server.js up`, production build, the phone profile and a desktop one) that steps N times at a fixed rate and a held key, recording per step: frames with nothing or the previous item shown, `src` swaps on the visible `<img>` (flicker), time to first meaningful paint and to sharp, dropped frames, requests started vs. cancelled. Commit it (e.g. `scripts/`), note the baseline in the state file.
2. **Loop**: pick the change with the best expected gain, implement, re-measure, keep it only if numbers improve without regressing another metric. One commit per improvement, before/after numbers in its body. Then the next.
3. Stop when two consecutive ideas bring nothing measurable, or the list is exhausted.

## Ideas to evaluate (not prescribed)

- Never blank: keep the current picture until the next one's stand-in is decoded, instead of clearing.
- Stand-in drawn at the full image's box (scaled, maybe softened) so the sharp image replaces it in place.
- While steps come faster than loads, skip full-resolution fetches for items passed over (lower `fetchpriority`, abort, or delay the full load until the key settles); load only the landing item.
- Wider or direction-aware preload ring; cross-game preload of the landing item when that game's media are already fetched (C218).
- Skip or shorten the enter/ghost animations during a held key or fast steps, so they don't restart every step.
- A mid-size Steam image, if the CDN serves one — **assumption to verify** on several games before building on it, then record it in [integrations.md](../docs/dev/integrations.md).

## Constraints

- No extra appdetails or other API requests ([integrations.md](../docs/dev/integrations.md#trust-tiers)'s trust tiers); CDN image requests stay browser-direct and bounded (no prefetching whole galleries).
- Keep the current behaviours in panel-and-lightbox.md (morph open/close, swipe peek, reduced motion, landing rules, focus) unless a change is needed and documented.
- frontend.md's reactivity rules; testing.md's reliable-test rules (no real-time waits: e2e for the "never blank" and "no flicker" guarantees with a paused clock and delayed routes).
- Update panel-and-lightbox.md, CHANGELOG (via the merge), and record surprises per CLAUDE.md.

## Progress

Keep `.claude/lightbox-snappy-state.md` on the branch: baseline, each change with its numbers, ideas tried and dropped (with why), where it paused. Commit it as you go so the work resumes after a reboot.

## Done

- Metrics improved and stated with before/after; e2e cover the never-blank and no-flicker guarantees; `npm run check` clean.
- `/code-review` over `main..lightbox-snappy`, confirmed findings fixed.
- Hand the user the worktree, its mock port and steps to try (fast ←/→, held ↓, a swipe burst, throttled network); ask to merge (with a "merge without my test" option). Never merge or push without that.
- Questions that don't block the work wait for that final stop, together.
