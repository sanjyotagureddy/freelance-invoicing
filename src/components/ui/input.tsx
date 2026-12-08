import * as React from 'react';
import { cn } from '../../lib/utils';
import { Combobox, type ComboboxOption } from './combobox';
import { DatePicker } from './date-picker';
import { MonthPicker } from './month-picker';

export const Label = React.forwardRef<
  HTMLLabelElement,
  React.LabelHTMLAttributes<HTMLLabelElement>
>(({ className, ...props }, ref) => (
  <label
    ref={ref}
    className={cn('block text-xs font-medium text-[var(--text-secondary)] mb-1.5', className)}
    {...props}
  />
));
Label.displayName = 'Label';

const controlBase =
  'h-[var(--density-control-height)] w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors duration-150 motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)] focus:border-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-50';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = 'text', value, defaultValue, onChange, id, ...props }, ref) => {
  if (type === 'date') {
    const stringValue = String(value ?? defaultValue ?? '');
    return (
      <DatePicker
        id={id}
        value={stringValue}
        onChange={(next) => {
          if (onChange) {
            onChange({
              target: { value: next, id, name: props.name },
              currentTarget: { value: next, id, name: props.name },
            } as React.ChangeEvent<HTMLInputElement>);
          }
        }}
        disabled={props.disabled}
        required={props.required}
        name={props.name}
        className={className}
        aria-label={props['aria-label']}
        aria-invalid={props['aria-invalid']}
        editable
      />
    );
  }
  if (type === 'month') {
    return (
      <MonthPicker
        id={id}
        value={String(value ?? defaultValue ?? '')}
        onChange={(next) => {
          if (onChange) {
            onChange({
              target: { value: next, id, name: props.name },
              currentTarget: { value: next, id, name: props.name },
            } as React.ChangeEvent<HTMLInputElement>);
          }
        }}
        disabled={props.disabled}
        className={className}
        aria-label={props['aria-label']}
      />
    );
  }
  return (
    <input
      ref={ref}
      id={id}
      type={type}
      value={value}
      defaultValue={defaultValue}
      onChange={onChange}
      className={cn(controlBase, className)}
      {...props}
    />
  );
});
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea ref={ref} className={cn(controlBase, 'h-auto min-h-[80px]', className)} {...props} />
));
Textarea.displayName = 'Textarea';

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, value, defaultValue, onChange, id, ...props }, ref) => {
  const [internalValue, setInternalValue] = React.useState(String(defaultValue ?? ''));
  const options: ComboboxOption[] = [];
  const readOptions = (nodes: React.ReactNode) => {
    React.Children.forEach(nodes, (child) => {
      if (!React.isValidElement(child)) return;
      if (child.type === 'optgroup') {
        readOptions((child.props as React.OptgroupHTMLAttributes<HTMLOptGroupElement>).children);
        return;
      }
      if (child.type === 'option') {
        const optionProps = child.props as React.OptionHTMLAttributes<HTMLOptionElement>;
        const label = React.Children.toArray(optionProps.children).join('');
        options.push({
          value: String(optionProps.value ?? label),
          label: optionProps.label || label,
        });
      }
    });
  };
  readOptions(children);
  const currentValue = value !== undefined ? String(value) : internalValue;

  return (
    <>
      <select
        ref={ref}
        id={id}
        value={currentValue}
        onChange={(event) => {
          const next = event.target.value;
          if (value === undefined) setInternalValue(next);
          onChange?.(event);
        }}
        name={props.name}
        required={props.required}
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
      >
        {children}
      </select>
      <Combobox
        id={id ? `${id}-control` : undefined}
        value={currentValue}
        options={options}
        disabled={props.disabled}
        className={className
          ?.replace(/\bh-(?:\d+|\[[^\]]+\])\b/g, '')
          .replace(/\bpy-(?:\d+(?:\.\d+)?|\[[^\]]+\])\b/g, '')}
        aria-label={
          props['aria-label'] ||
          options.find((option) => option.value === currentValue)?.label ||
          'Select option'
        }
        searchable={options.length > 7}
        onChange={(next) => {
          if (value === undefined) setInternalValue(next);
          onChange?.({
            target: { value: next, id, name: props.name },
            currentTarget: { value: next, id, name: props.name },
          } as React.ChangeEvent<HTMLSelectElement>);
        }}
      />
    </>
  );
});
Select.displayName = 'Select';

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  id?: string;
  disabled?: boolean;
  'aria-label'?: string;
}

export function Switch({
  checked,
  onCheckedChange,
  id,
  disabled,
  'aria-label': ariaLabel,
}: SwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-150 motion-reduce:transition-none',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]',
        'disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-[var(--accent-primary)]' : 'bg-[var(--border-strong)]'
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-150 motion-reduce:transition-none',
          checked ? 'translate-x-4' : 'translate-x-0'
        )}
      />
    </button>
  );
}
