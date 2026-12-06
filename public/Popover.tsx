// A trigger button and its native `popover` panel, placed and closed on Esc by bindNavPopover; the browser opens and light-dismisses it.
import { onCleanup, onMount, untrack, type JSX } from 'solid-js';
import { bindNavPopover } from './navPopover.ts';
import { focusLost, focusVisible, keepFocus, type FocusCandidate } from './focusHandoff.ts';

export interface PopoverApi {
  // Hides the panel, then runs `change`: focus that was inside (or on <body>) goes back to the trigger, else to the first `fallback` taking it.
  close(opts?: { change?: () => void | Promise<void>; fallback?: FocusCandidate[] }): void | Promise<void>;
}

export function Popover(props: {
  id: string;
  class: string;
  label?: string;
  title?: string;
  triggerId?: string;
  panelClass: string;
  trigger: JSX.Element;
  children: JSX.Element | ((api: PopoverApi) => JSX.Element);
}): JSX.Element {
  let trigger!: HTMLButtonElement;
  let panel!: HTMLDivElement;
  onMount(() => onCleanup(bindNavPopover(trigger, panel)));
  const api: PopoverApi = {
    close: ({ change, fallback = [] } = {}) =>
      keepFocus(
        // Focus on <body> counts as held: a click there (Safari) doesn't focus the item clicked.
        focusLost() ? document.body : panel,
        () => {
          panel.hidePopover();
          return change?.();
        },
        () => focusVisible(trigger),
        ...fallback,
      ),
  };
  // A render-prop child gets `api`; untracked like <Show>'s, so its body runs once.
  const content = () => {
    const c = props.children;
    return typeof c === 'function' ? untrack(() => c(api)) : c;
  };
  return (
    <>
      <button
        ref={trigger}
        type="button"
        id={props.triggerId}
        class={props.class}
        popovertarget={props.id}
        aria-label={props.label}
        title={props.title}
      >
        {props.trigger}
      </button>
      <div ref={panel} id={props.id} class={`site-nav-popover-panel ${props.panelClass}`} popover>
        {content()}
      </div>
    </>
  );
}
