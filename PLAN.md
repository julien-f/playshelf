# Preview in the lightbox while the TV plays

Branch: `tv-preview`

## Problem

- The game-night host (journey C8) wants to pick what comes next without the room seeing, and keep full control of what the room sees meanwhile: a DJ's headphones and decks.
- Today a lightbox opened from the panel while presenting is live: a look is a broadcast.
- P there toggles a private mode that sticks across opens, shown nowhere outside the lightbox. Private, the TV can't be driven: its remote (`PresentationChip.tsx`) sits under the modal, and has no seek.

## Behaviour

- **Preview** is the lightbox's normal state while presenting: every open from the panel, a link or a reload. Nothing in it reaches the TV but P, its **Present** button and the remote.
- **Live** is today's linked lightbox (`linked()`): entered only from the remote's picture (`rejoinTv`) or a stepping key pressed on the TV with no lightbox open. It ends with the lightbox, with **Back to preview** in it, or with the presentation; it's never stored.
- **P** always means **Present** ("show this on the TV"), in the panel, the preview and the live lightbox: one name everywhere, the glossary's (U3). It never toggles, and never moves the playhead of what's already up (U2).
- **The remote is docked** along the lightbox's bottom while presenting, about 56 px, never hiding; the media and the lightbox's own controls sit above it. Live, the same strip holds "Live on TV", **Back to preview** and ×, so the media doesn't jump.

## Items

1. **A seek bar on the TV's remote.** A trailer's range input in `PresentationChip.tsx`, replacing the 2 px `.present-chip-progress`; `control({ seekTo })` on release (`change`), the time run on between the TV's 1 s reports. The clock (`lbTvClock`, `lbTvTime`: `lightbox.tsx:91`, `:307-311`) moves to `tvClock.ts`, shared; the hold of a dragged or just sought value is per instance, two remotes being mounted at once (F). Accessible name "Seek on the TV", its value text the time. No duration yet, or failed: no bar. Its keys, all stopping there (F8): ←/→ 5 s, Home/End the ends, Page keys 10 %; ↑/↓ do nothing. Shift+←/→ on the chip itself seek the TV 5 s. Nav at 1100 px or less: no bar, the lightbox's remote seeks (U8, said in `features.md`).
   Proven by: `test/tvClock.test.js` (runs on, clamps at the end, stands still paused or buffering); e2e "C8: the chip's seek bar moves the TV's trailer, the panel staying put", "C8 edge: no seek bar before the trailer's length is known, once it failed, or in a narrow nav", "C8 edge: every key of the seek bar stays on it"; the lightbox's existing seek tests unchanged.
2. **The remote inside the lightbox.** `PresentationChip` also renders in the lightbox while presenting and not live (at this step: private), docked. A pointer press on it, its bar included, leaves the focus in the lightbox, so the next arrow steps the preview; only focus from the keyboard sends it Space, K, M and ←/→, from its buttons too, and they stop there (U1; `PresentationChip.tsx:37-41`, `lightbox.tsx:1242`). The Tab trap includes it (`lightbox.tsx:961`). What it says goes through `noteLb`, the shell's status line being inert (`announce.ts:10`). Swipes (`lightbox.tsx:1438`) and the wheel (`:1264`) on it step nothing. The pill `.lb-tv` loses its ×, the remote has one. `panel-and-lightbox.md`'s "the media fills the viewport" gains this exception.
   Proven by: e2e "C8: the lightbox's remote pauses, seeks and steps the TV without moving the lightbox", "C8 edge: after a click on the remote's pause or its bar, an arrow steps the preview only", "C8 edge: with keyboard focus on the remote, Space, M and arrows reach the TV only", "C8 edge: Tab goes round the lightbox through the remote", "C8 edge: nothing presented, no remote"; `node scripts/ux-measure.js` at 1440×900, 1440×780 and 1024×768: no overlap, the media's size with and without.
3. **Live is a per-open flag.** `openLightbox(game, i, { live })`: only `rejoinTv` passes it. `linked()` reads it instead of `privateMode`; cleared on close and by the end of presenting itself, not only through `linked()`, or a P after losing the TV would go live again (F9). `privateMode`, `setPrivateMode`, `PRIVATE_KEY` and `recentlyLost.privately` go (`presentation.ts:16-34`, `:100`, `:108`, `:147`). Steps, ↑/↓ and R inside a live lightbox stay live. The remote's picture pressed in a preview is a new path (F4): the preview stays until the TV's game is ready (5 s at most, else the status line says it couldn't open), then the lightbox goes live on what's on air then: `done` re-reads `presented()` (`AppShell.tsx:181`), or a TV step during the wait would be undone.
   Proven by: e2e "C8: a media opened from the panel while presenting is a preview: opening and stepping send the TV nothing", "C8: the chip's picture opens the live lightbox, which the TV follows; closed, the next open is a preview", "C8 edge: from a preview of another game, the remote's picture goes live on the TV's, in the list or not, and Back leaves cleanly", "C8 edge: a TV step while the live lightbox is loading is kept", "C8 edge: a main window reloaded on a live lightbox comes back as a preview", "C8 edge: the TV closed or slowly reloaded under a live lightbox leaves a preview, P included".
4. **P and Present send and stay.** From a preview, or with nothing presented yet. The lightbox stays a preview, its own trailer held paused and muted at its point, through a media refresh too (F2; `lightbox.tsx:2176`, `:2225`).
   - Where the TV starts: `startAt` only if the host chose the moment (sought, played, paused or unmuted that trailer), else 0: a muted autoplay isn't a choice (F1). It then always plays: the `paused` handover goes (`presentationProtocol.ts`, `PresentationView.tsx`, `presentation.ts:46`).
   - On what's already up: the caption, a replay if ended, a retry if failed; no seek, and a paused TV stays paused (U2, F6). In a live lightbox P is only that.
   - A second P before the window's `hello` keeps the first's `startAt` (`presentation.ts:198`); a held P is ignored (F3).
   - A blocked pop-up: `present` returns whether it presented; if not, nothing is paused and the status line says to allow pop-ups (F7).
   - The pill is **Present** (P); on the item that's up it stays the same button, named "On TV: present again" as the panel's, so focus isn't lost (U4). Live: **Back to preview**, holding a trailer paused where the TV is, as unlinking does (`lbHeld`). Before anything is presented it's an icon-only button hiding with the controls, on a computer only (`any-pointer: fine`) (U6). The status line says "Hades, Screenshot 2 of 3 sent to the TV".
     Proven by: e2e "C8: P in a preview shows its item on the TV and stays a preview", "C8 edge: P on a trailer paused at a chosen moment plays it on the TV from there", "C8 edge: P on an autoplayed preview starts the TV at 0; on the item already up, it doesn't seek", "C8 edge: a trailer sent stays paused and silent here through a refresh, muted once played", "C8 edge: two P before the TV answers keep the playhead", "C8 edge: a blocked pop-up is said in the lightbox, its trailer playing on", "C8 edge: Back to preview leaves the TV as it is", "C8 edge: Present keeps the focus".
5. **A preview is silent until unmuted.** While presenting, a preview's trailer plays muted, whatever the saved choice, the Unmute pill saying "Muted while presenting" (U7); unmuting it lasts until the lightbox closes and isn't saved (`setLbMuted`, `lightbox.tsx:841`, `:866`). It no longer waits for a press, being silent; one just unlinked or just sent does. Presenting that ends under an open preview leaves it muted, its pill now plain. `presented()` is read untracked there, or each step of the TV would restart the preview (F5).
   Proven by: e2e "C8 edge: a preview's trailer plays muted while presenting, its unmute lasting until it closes and leaving the saved choice", "C8 edge: stepping the TV leaves the preview's trailer running", "C8 edge: presenting stopped under a preview starts no sound". By hand: a muted preview doesn't take the OS media keys from the TV (Chromium, Firefox).
6. **A key pressed on the TV during a preview.** ←/→ step the TV's media (`stepOnAir`) and leave the preview; the others show the TV's caption. Repeats are dropped, as the chip's are: the relay adds `repeat` (`PresentationView.tsx:317`).
   Proven by: e2e "C8 edge: arrows pressed on the TV during a preview step the TV, not the preview".
7. **Live is unmistakable.** A live lightbox has an accent frame, and its strip says "Live on TV", both staying while the controls hide. The first preview while presenting shows its own hint once (its own key: hosts used to live opening have seen the old one), and the status line says "Preview" or "Live on TV" on opening and switching (U5). The hero's picture is "Open in lightbox" always, `.panel-hero-open--present` and `toTv` going (`panel.tsx:1392`, `:1421`).
   Proven by: e2e "C8 edge: a live lightbox says so with its controls hidden", "C8 edge: the first preview while presenting says the room doesn't see it, once"; forced-colours look; screenshots at both widths.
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

- Where the remote sits in the lightbox: docked at the bottom (recommended: always says what the room sees, no overlap) or a floating pill hiding with the controls (in `.lb-toolbar`, the media keeping its full height). Mockup shown to the user; items assume docked.
