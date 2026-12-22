import React from 'react';
import { Select, type SelectOption } from './Select';

/*
 * The app's dropdown (Select) written the way a native <select> is: <option>
 * children and an onChange that reads e.target.value. For the motion and node
 * editors, whose rows were written with the browser's own list.
 */

const textOf = (node: React.ReactNode): string =>
  React.Children.toArray(node)
    .map((n) => (typeof n === 'string' || typeof n === 'number' ? String(n) : React.isValidElement<{ children?: React.ReactNode }>(n) ? textOf(n.props.children) : ''))
    .join('')
    .trim();

type OptionProps = { value?: string | number; disabled?: boolean; children?: React.ReactNode };

/** Every <option> among `children`, through arrays and fragments. */
const readOptions = (children: React.ReactNode): SelectOption[] =>
  React.Children.toArray(children).flatMap((child): SelectOption[] => {
    if (!React.isValidElement<OptionProps>(child)) return [];
    if (child.type !== 'option') return readOptions(child.props.children);
    const label = textOf(child.props.children);
    return [{ value: child.props.value === undefined ? label : String(child.props.value), label, disabled: child.props.disabled }];
  });

export const PlainSelect: React.FC<{
  value: string | number | undefined;
  onChange: (e: { target: { value: string } }) => void;
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
  disabled?: boolean;
  /** The list's width when its names are longer than the button. */
  menuWidth?: number;
  'aria-label'?: string;
}> = ({ value, onChange, children, className = '', style, title, disabled, menuWidth = 180, 'aria-label': ariaLabel }) => {
  const options = readOptions(children);
  // An empty first option is the button's own words ("+ Effect…") when nothing else can be empty; it is not a choice then.
  const now = String(value ?? '');
  const first = options[0]?.value === '' && options[0].label.startsWith('+') ? options[0] : null;
  // "+ Effect…" keeps its plus; "+Export", with no space, is a plain name for the button.
  const prompt = first && { ...first, label: /^\+\S/.test(first.label) ? first.label.slice(1) : first.label };
  return (
    <span className={`plain-select inline-flex min-w-0 ${className}`} style={style} onDoubleClick={(e) => e.stopPropagation()}>
      <Select
        size="sm"
        value={now}
        onChange={(next) => onChange({ target: { value: next } })}
        options={prompt ? options.slice(1) : options}
        placeholder={prompt?.label}
        ariaLabel={ariaLabel ?? title ?? prompt?.label}
        title={title}
        disabled={disabled}
        menuWidth={menuWidth}
        className="w-full"
      />
    </span>
  );
};
