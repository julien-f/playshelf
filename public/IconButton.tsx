// A button drawn as an icon alone (styles/components/icon-button.css): `label` is its accessible name.
import { splitProps, type JSX } from 'solid-js';

const ROLE = {
  ghost: 'icon-btn--ghost',
  outline: 'icon-btn--outline',
  scrim: 'icon-btn--scrim',
  glass: 'icon-btn--glass',
  filled: 'icon-btn--filled',
};

type IconButtonProps = Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & {
  kind: keyof typeof ROLE;
  // The sub-variant.
  class: string;
  label: string;
};

export default function IconButton(props: IconButtonProps): JSX.Element {
  const [own, rest] = splitProps(props, ['kind', 'class', 'label']);
  return <button type="button" class={`${ROLE[own.kind]} ${own.class}`} aria-label={own.label} {...rest} />;
}
