// One "copy this text, then say so" helper, shared by every copy button in the app — the panel's
// 🔗, the tables' "🔗 Share layout", and the account-identifier buttons on Home and the nav chip.
// When the Clipboard API is unavailable (it needs a secure context, and can be permission-denied), a
// `window.prompt` offers the text to copy by hand rather than leaving a button that looks broken.
import { announce } from './announce.ts';

export const COPIED_MS = 1500;

// Resolves true if the text reached the clipboard (`message` is then announced), false if the user was given the
// prompt fallback instead — callers that show a "Copied!" state should only show it on true.
export function copyText(text: string, message = 'Copied to clipboard'): Promise<boolean> {
  const clipboard = navigator.clipboard;
  if (!clipboard?.writeText) return Promise.resolve(promptFallback(text));
  return clipboard.writeText(text).then(
    () => {
      announce(message); // the buttons' ✓ is visual only
      return true;
    },
    () => promptFallback(text),
  );
}

function promptFallback(text: string): boolean {
  try {
    window.prompt('Copy this:', text);
  } catch {
    /* no window (tests) */
  }
  return false;
}

export interface CopyFeedback {
  copied?: string | Node; // label shown while confirming (default 'Copied!'), with `is-copied` on the button
}

// The imperative half, for the two call sites that already hold a plain DOM button rather than
// rendering one (panel.tsx's header buttons, tableViewPrefs.ts's table actions). JSX call sites
// use CopyButton.tsx instead, which drives the same state through a signal rather than by
// writing to the DOM behind Solid's back.
export function copyWithFeedback(btn: HTMLElement, text: string, opts: CopyFeedback = {}): void {
  // A label in words may say more than "copied" (what Share layout left out).
  copyText(text, typeof opts.copied === 'string' ? opts.copied : undefined).then((ok) => {
    if (ok) flash(btn, opts);
  });
}

// Per button, the label to restore and the pending restore: a re-flash keeps the original label.
const flashing = new WeakMap<
  HTMLElement,
  { nodes: ChildNode[]; title: string; timer: ReturnType<typeof setTimeout> }
>();

function flash(btn: HTMLElement, { copied = 'Copied!' }: CopyFeedback): void {
  const pending = flashing.get(btn);
  if (pending) clearTimeout(pending.timer);
  // Nodes, not text: a label may carry markup (an icon and a label hidden on a phone).
  const nodes = pending?.nodes ?? [...btn.childNodes];
  const title = pending?.title ?? btn.title;
  btn.replaceChildren(copied);
  btn.title = 'Copied!';
  btn.classList.add('is-copied');
  const timer = setTimeout(() => {
    flashing.delete(btn);
    btn.replaceChildren(...nodes);
    btn.title = title;
    btn.classList.remove('is-copied');
  }, COPIED_MS);
  flashing.set(btn, { nodes, title, timer });
}
