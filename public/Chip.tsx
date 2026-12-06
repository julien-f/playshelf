// A chip (styles/components/chip.css): a filter toggles, an action acts, a label or a status only says.
// The kind picks the element and the role class; `class` adds the sub-variant.
import { splitProps, type JSX } from 'solid-js';
import { Dynamic } from 'solid-js/web';

const ROLE = { filter: 'chip--filter', action: 'chip--action', label: 'chip--label', status: 'chip--status' };

type ChipProps = JSX.HTMLAttributes<HTMLElement> & {
  kind: keyof typeof ROLE;
  class: string;
  // A filter's state, read out as aria-pressed.
  pressed?: boolean;
};

export default function Chip(props: ChipProps): JSX.Element {
  const [own, rest] = splitProps(props, ['kind', 'class', 'pressed']);
  const isButton = () => own.kind === 'filter' || own.kind === 'action';
  return (
    <Dynamic
      component={isButton() ? 'button' : 'span'}
      type={isButton() ? 'button' : undefined}
      aria-pressed={own.kind === 'filter' ? !!own.pressed : undefined}
      class={`${ROLE[own.kind]} ${own.class}`}
      {...rest}
    />
  );
}
