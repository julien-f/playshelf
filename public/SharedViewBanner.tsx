import { Show, type JSX } from 'solid-js';
import { keepLayoutFocus } from './TableViewControls.tsx';

// Shown while a table follows the layout of a 🔗 Share layout link: it applies to this visit only,
// and view persistence stays paused until the viewer keeps it or goes back to their own, if they have one.
export function SharedViewBanner(props: {
  edited: boolean;
  hasOwn: boolean;
  onKeep: () => void;
  onDiscard: () => void;
}): JSX.Element {
  let banner!: HTMLDivElement;
  return (
    <div ref={banner} class="pref-unsaved-banner" role="status">
      {props.edited
        ? "You've changed this shared layout — it's lost on reload unless you keep it."
        : 'This table uses a layout from a shared link — for this visit only.'}
      <button type="button" class="btn" onClick={() => keepLayoutFocus(banner, props.onKeep)}>
        Keep as my layout
      </button>
      <Show when={props.hasOwn}>
        <button type="button" class="btn" onClick={() => keepLayoutFocus(banner, props.onDiscard)}>
          Use my own
        </button>
      </Show>
    </div>
  );
}
