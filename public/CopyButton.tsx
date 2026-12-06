// A small copy button for JSX call sites, over clipboard.ts's copyText. The confirmation is
// a signal rather than clipboard.ts's own DOM-writing flash: inside a Solid component the label
// is Solid's to own, and a direct textContent write would be silently undone by any re-render.
import { createSignal, onCleanup, Show, type JSX } from 'solid-js';
import Check from 'lucide-solid/icons/check';
import Copy from 'lucide-solid/icons/copy';
import { copyText, COPIED_MS } from './clipboard.ts';

export function CopyButton(props: { text: string; title: string }): JSX.Element {
  const [copied, setCopied] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));

  function copy(): void {
    copyText(props.text).then((ok) => {
      if (!ok) return;
      setCopied(true);
      clearTimeout(timer);
      timer = setTimeout(() => setCopied(false), COPIED_MS);
    });
  }

  return (
    <button
      type="button"
      class="btn--sm btn--sm-copy"
      classList={{ 'is-copied': copied() }}
      title={copied() ? 'Copied!' : props.title}
      aria-label={props.title}
      onClick={copy}
    >
      <Show when={copied()} fallback={<Copy />}>
        <Check />
      </Show>
    </button>
  );
}
