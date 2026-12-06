// A modal <dialog> following `open`: Esc asks `onClose`, Tab stays inside, and focus goes back to its opener on close.
import { createEffect, on, onCleanup, type JSX } from 'solid-js';
import { focusVisible, handOffFocus } from './focusHandoff.ts';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getFocusable(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.checkVisibility());
}

export function Dialog(props: {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  class: string;
  children: JSX.Element;
}): JSX.Element {
  let dialog!: HTMLDialogElement;
  let opener: HTMLElement | null = null;
  // A modal <dialog> lets Tab leave for the browser's UI, so it wraps here. On the document:
  // a click on the dialog's text drops focus to <body>, past a listener on the dialog.
  const keepTab = (e: KeyboardEvent) => {
    if (e.key !== 'Tab') return;
    const focusable = getFocusable(dialog);
    const edge = e.shiftKey ? focusable[0] : focusable.at(-1);
    if (dialog.contains(document.activeElement) && document.activeElement !== edge) return;
    e.preventDefault();
    (e.shiftKey ? focusable.at(-1) : focusable[0])?.focus();
  };
  onCleanup(() => document.removeEventListener('keydown', keepTab));
  createEffect(
    on(
      () => props.open,
      (open) => {
        if (open) {
          opener = document.activeElement as HTMLElement | null;
          dialog.showModal();
          document.addEventListener('keydown', keepTab);
          getFocusable(dialog)[0]?.focus();
        } else {
          document.removeEventListener('keydown', keepTab);
          dialog.close();
          handOffFocus(() => focusVisible(opener)); // the opener may be gone: `?` from a lightbox closed since
        }
      },
      { defer: true },
    ),
  );
  return (
    <dialog
      class={props.class}
      aria-labelledby={props.labelledBy}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
    >
      {props.children}
    </dialog>
  );
}
