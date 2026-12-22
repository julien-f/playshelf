# Preview in the lightbox while the TV plays

Branch: `tv-preview`

## Problem

- The game-night host (journey C8) wants to pick what comes next without the room seeing, and keep full control of what the room sees meanwhile: a DJ's headphones and decks.
- Today a lightbox opened from the panel while presenting is live: a look is a broadcast.
- P there toggles a private mode that sticks across opens, shown nowhere outside the lightbox. Private, the TV can't be driven: its remote (`PresentationChip.tsx`) sits under the modal, and has no seek.

## Behaviour

- **Preview** is the lightbox's normal state while presenting: every open from the panel, a link or a reload. Nothing in it reaches the TV but P, its **Show on TV** button and the remote.
- **Live** is today's linked lightbox (`linked()`): entered only from the remote's picture (`rejoinTv`) or a stepping key pressed on the TV with no lightbox open. It ends with the lightbox, with **Back to preview** in it, or with the presentation; it's never stored.
- **P** always means "show this on the TV", in the panel, the preview and the live lightbox. It never toggles.

## Items

1. **A seek bar on the TV's remote.** A trailer's range input in `PresentationChip.tsx`, replacing the 2 px `.present-chip-progress`; `control({ seekTo })` on release (`change`), its own value held while dragged and until the TV reports the seek (1 s at most), the time run on between the TV's 1 s reports. The lightbox already does all this (`lbTvClock`, `lbTvTime`, `drawLbTvTime`, `lbScrub*`: `lightbox.tsx:91-97`, `:307-344`, `:1664-1690`): move the clock and the hold to one module (`tvClock.ts`) both use, not a copy. Accessible name "Seek on the TV", its value text the time. No duration yet, or failed: no bar. ←/→ on the focused bar seek 5 s and don't step the media. Narrow nav (≤ 1100 px): the bar goes, as the item's label does.
   Proven by: `test/tvClock.test.js` (runs on, clamps at the end, stands still paused or buffering, holds a sought value until reported or 1 s); e2e "C8: the chip's seek bar moves the TV's trailer, the panel and lightbox staying put", "C8 edge: no seek bar before the trailer's length is known, or once it failed"; the lightbox's existing seek tests unchanged.
2. **The remote inside the lightbox.** `PresentationChip` also renders in the lightbox while presenting and not live (at this step: private), on glass, with the chrome (it hides and shows with it). Its keys: Space, K, M and ←/→ on it stop there (today Space and M would also reach the lightbox's document handler: `PresentationChip.tsx:37-41`, `lightbox.tsx:1242`), on its buttons too for ←/→; the Tab trap includes its focusable root and the bar (`lightbox.tsx:961`); what it says goes through the lightbox's status line (`noteLb`), the shell's being inert (`announce.ts:10`). A swipe or wheel on it steps nothing. A trailer's local controls and the remote's are told apart by name ("… the TV") and by the remote's picture. The pill `.lb-tv` keeps only what the remote lacks (item 4); its × goes, the remote has one.
   Proven by: e2e "C8: the lightbox's remote pauses, seeks and steps the TV without moving the lightbox", "C8 edge: Space, M and arrows on the lightbox's remote reach the TV only", "C8 edge: Tab goes round the lightbox through the remote"; `node scripts/ux-measure.js` at 1440×900 and 1024×768: no overlap with the caption, counter or trailer controls.
3. **Live is a per-open flag.** `openLightbox(game, i, { live })`: only `rejoinTv` passes it. `linked()` reads it instead of `privateMode`; cleared on close, on stop and when the window is lost. `privateMode`, `setPrivateMode`, `PRIVATE_KEY` and `recentlyLost.privately` go (`presentation.ts:16-34`, `:100`, `:108`, `:147`). Steps, ↑/↓ and R inside a live lightbox stay live.
   Proven by: e2e "C8: a media opened from the panel while presenting is a preview: opening and stepping send the TV nothing", "C8: the chip's picture opens the live lightbox, which the TV follows; closed, the next open is a preview", "C8 edge: a main window reloaded on a live lightbox comes back as a preview", "C8 edge: the TV closed under a live lightbox leaves a plain one".
4. **P and Show on TV send and stay.** In a preview, or with nothing presented yet: `present` with the trailer's playhead as `startAt` if it was played here, and the lightbox stays a preview, its own trailer paused. The TV always plays what it's sent, even from a preview paused at the right moment: the `paused` handover goes (`presentationProtocol.ts`, `PresentationView.tsx`, `presentation.ts:46`). On what's already up, as today: the caption, a replay if ended, a retry if failed; a seek if played here. In a live lightbox P is only that repeat. The pill becomes **Show on TV** (P) in a preview, a plain "On TV" mark when the item is the one up, and **Back to preview** when live; leaving live holds a trailer paused where the TV is, as unlinking does today (`lbHeld`). Offered before presenting too, on a computer only (`any-pointer: fine`): P alone did it. The status line says "Hades, Screenshot 2 of 3 sent to the TV".
   Proven by: e2e "C8: P in a preview shows its item on the TV and stays a preview", "C8 edge: P on a trailer paused at a moment plays it on the TV from there, silent here", "C8 edge: Show on TV with nothing presented opens the TV and stays a preview", "C8 edge: Back to preview leaves the TV as it is".
5. **A preview is silent until unmuted.** While presenting, a preview's trailer plays muted, whatever the saved choice; unmuting it lasts until the lightbox closes and isn't saved (`setLbMuted`, `lightbox.tsx:841`, `:866`). It no longer waits for a press, being silent; one just unlinked or just sent does. Not presenting, nothing changes.
   Proven by: e2e "C8 edge: a preview's trailer plays muted while presenting, its unmute lasting until it closes", "C8 edge: the saved mute choice is untouched by a preview's".
6. **A key pressed on the TV during a preview.** ←/→ step the TV's media (`stepOnAir`) and leave the preview; the others show the TV's caption. Its repeats are dropped, as the chip's are: the relay adds `repeat` (`PresentationView.tsx:317`).
   Proven by: e2e "C8 edge: arrows pressed on the TV during a preview step the TV, not the preview".
7. **Live is unmistakable.** A live lightbox has an accent frame and a "Live on TV" label that stay while the chrome is hidden; the hero's picture is "Open in lightbox" always, `.panel-hero-open--present` and `toTv` going (`panel.tsx:1392`, `:1421`). The two lightboxes' first hint says what they do.
   Proven by: e2e "C8 edge: a live lightbox says so with its controls hidden"; forced-colours look; screenshots at both widths.
8. **Docs and tests of the old modes.** `features.md`'s Presenting section, `presentation.md`, `panel-and-lightbox.md`, `journeys.md` C8 (steps 6-7 and edges), `glossary.md` (Live, Preview; "private" to avoid), `ShortcutsModal.tsx`. The C8 tests that linked by opening from the panel or pressing P go through the chip (one `goLive` helper); those of the private toggle go.
   Proven by: `npm run check` (doc-lint, journeys); `npm run test:e2e -- -g C8`; `grep -rn privateMode public e2e docs` empty.

Items 1 and 2 ship usable on their own; 3 to 7 change what P and an open mean, so they merge together.

## Dropped

- **Today's modes with private as the default**: P would keep its two meanings; after sending, the host is live without choosing it, and the next step goes to the room.
- **No live lightbox, the remote only**: loses large stepping for the room, and needs its own game list on the TV's side.
- **The panel steering the TV**: the room would see everything browsed (already rejected with the chip's ‹ ›).
- **A game step on the remote**: "next" has no clear list once the host browses elsewhere; the live lightbox does it.

## Out of scope

- A separate audio output for the preview (headphones): browser support to check first.
- Presenting from a phone (U217).

## Open questions

- Where the remote sits in the lightbox: settled on the mockup.
