import { createSignal, Show, type JSX } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import BookOpen from 'lucide-solid/icons/book-open';
import Compass from 'lucide-solid/icons/compass';
import Handshake from 'lucide-solid/icons/handshake';
import Swords from 'lucide-solid/icons/swords';
import Users from 'lucide-solid/icons/users';
import type { Archetype } from './playerProfile.ts';
import { fadeInOnLoad, initialOf, thumbPlaceholder } from './utils.ts';
import type { Game } from './types.ts';

const ARCHETYPE_ICONS = { 'book-open': BookOpen, compass: Compass, handshake: Handshake, swords: Swords, users: Users };

export function ProfileBadge(props: { archetype: Archetype; small?: boolean }): JSX.Element {
  return (
    <span class="profile-badge" classList={{ 'profile-badge--small': props.small }} aria-hidden="true">
      <Dynamic component={ARCHETYPE_ICONS[props.archetype.icon]} />
    </span>
  );
}

// Without a Steam avatar, the player's initial on a colour of its own, by position in the comparison.
const AVATAR_COLOURS = ['--kind-tag', '--kind-category', '--kind-genre', '--kind-devpub'];
export function PlayerAvatar(props: { url?: string; label: string; index: number }): JSX.Element {
  return (
    <Show
      when={props.url}
      fallback={
        <span
          class="player-avatar"
          style={{ background: `var(${AVATAR_COLOURS[props.index % AVATAR_COLOURS.length]})` }}
          aria-hidden="true"
        >
          {initialOf(props.label)}
        </span>
      }
    >
      {(url) => <img class="player-avatar" src={url()} alt="" width="36" height="36" ref={fadeInOnLoad} />}
    </Show>
  );
}

// A game's store art: a chip's thumbnail, or `large` for a comparison's games; its initial without one.
export function GameArt(props: { art: string | null; name: string; large?: boolean }): JSX.Element {
  const [broken, setBroken] = createSignal<string | null>(null);
  return (
    <Show when={props.art !== broken() && props.art} fallback={thumbPlaceholder('game-art', props.name)}>
      {(art) => (
        <img
          src={art()}
          alt=""
          width={props.large ? 150 : 46}
          height={props.large ? 56 : 17}
          loading="lazy"
          ref={fadeInOnLoad}
          onError={() => setBroken(art())}
        />
      )}
    </Show>
  );
}

// The table's larger capsule, else the smaller one.
export const rowArt = (row: Readonly<Game> | undefined): string | null => row?.thumb ?? row?.capsule ?? null;
