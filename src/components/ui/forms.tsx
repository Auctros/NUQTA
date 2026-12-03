import React from 'react';

/* ============================================================
   NUQTA — form controls
   Field · Input · Select · Textarea
   Unified height, radius, borders, focus ring and disabled state.
   ============================================================ */

const CONTROL_BASE =
  'w-full rounded-[var(--r-sm)] border bg-[var(--surface-raised)] text-[var(--text-primary)] ' +
  'text-[var(--fs-sm)] px-3 h-10 transition-colors duration-[var(--dur-fast)] ' +
  'placeholder:text-[var(--text-tertiary)] ' +
  'focus:outline-none focus:border-[var(--brand-strong)] focus:ring-2 focus:ring-[var(--ring-color)] ' +
  'disabled:opacity-50 disabled:cursor-not-allowed';

export interface FieldProps {
  label?: string;
  hint?: string;
  error?: string;
  htmlFor?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}

export const Field: React.FC<FieldProps> = ({ label, hint, error, htmlFor, required, children, className = '' }) => (
  <div className={`flex flex-col gap-1.5 ${className}`}>
    {label && (
      <label
        htmlFor={htmlFor}
        className="text-[var(--fs-xs)] font-[var(--fw-semibold)] text-[var(--text-secondary)]"
      >
        {label}
        {required && <span className="text-[var(--state-danger)] ms-1">*</span>}
      </label>
    )}
    {children}
    {error ? (
      <span className="text-[var(--fs-micro)] text-[var(--state-danger)]">{error}</span>
    ) : (
      hint && <span className="text-[var(--fs-micro)] text-[var(--text-tertiary)]">{hint}</span>
    )}
  </div>
);

export type InputProps = React.InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean };

export const Input: React.FC<InputProps> = ({ invalid, className = '', ...rest }) => (
  <input
    className={[
      CONTROL_BASE,
      invalid ? 'border-[var(--state-danger)]' : 'border-[var(--border-default)]',
      className
    ].join(' ')}
    {...rest}
  />
);

export type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean };

export const Select: React.FC<SelectProps> = ({ invalid, className = '', children, ...rest }) => (
  <select
    className={[
      CONTROL_BASE,
      'pe-8',
      invalid ? 'border-[var(--state-danger)]' : 'border-[var(--border-default)]',
      className
    ].join(' ')}
    {...rest}
  >
    {children}
  </select>
);

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean };

export const Textarea: React.FC<TextareaProps> = ({ invalid, className = '', rows = 4, ...rest }) => (
  <textarea
    rows={rows}
    className={[
      CONTROL_BASE,
      'h-auto py-2 leading-[var(--lh-normal)] resize-y',
      invalid ? 'border-[var(--state-danger)]' : 'border-[var(--border-default)]',
      className
    ].join(' ')}
    {...rest}
  />
);

/* ============================================================
   FloatingField — label that lifts out of the placeholder position
   ------------------------------------------------------------
   The label starts where the placeholder would sit and rises to a compact
   caption on focus or when the field holds a value. A real <label> stays
   bound to the input, so clicking the caption still focuses it and screen
   readers keep the association; only its position changes.

   Use this where the label is short and the field is the only content of its
   row. Dense grids keep the stacked `Field`, because a lifted label needs the
   input to keep a reserved top gutter.
   ============================================================ */

export interface FloatingFieldProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  label: string;
  hint?: string;
  error?: string;
  invalid?: boolean;
  /** Renders a textarea-like multi-line box. */
  multiline?: boolean;
  rows?: number;
  onChange?: (
    event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => void;
}

export const FloatingField: React.FC<FloatingFieldProps> = ({
  label,
  hint,
  error,
  invalid,
  multiline = false,
  rows = 3,
  id,
  className = '',
  value,
  defaultValue,
  placeholder,
  disabled,
  required,
  onChange,
  ...rest
}) => {
  const reactId = React.useId();
  const inputId = id ?? reactId;
  const [filled, setFilled] = React.useState<boolean>(
    () => String(value ?? defaultValue ?? '').length > 0
  );
  // Controlled and uncontrolled callers both need the raised state to follow
  // the real value, so it is tracked from events rather than from `value` alone.
  const isControlled = value !== undefined;
  const raised = (isControlled ? String(value ?? '').length > 0 : filled) || undefined;

  const describedBy = error ? `${inputId}-err` : hint ? `${inputId}-hint` : undefined;
  // React has no common attribute base for <input> and <textarea>, so the shared
  // bag is narrowed at the one place it is spread onto a textarea. The attributes
  // that actually differ (onCopy, onCut, onPaste, select, …) are element-specific
  // but structurally compatible at runtime.
  const textareaRest = rest as unknown as React.TextareaHTMLAttributes<HTMLTextAreaElement>;
  const controlClass = [
    'peer w-full rounded-[var(--r-sm)] border bg-[var(--surface-raised)] text-[var(--text-primary)]',
    'text-[var(--fs-sm)] px-3 pb-1.5 transition-colors duration-[var(--dur-fast)]',
    'focus:outline-none focus:border-[var(--brand-strong)] focus:ring-2 focus:ring-[var(--ring-color)]',
    'disabled:opacity-50 disabled:cursor-not-allowed',
    invalid || error ? 'border-[var(--state-danger)]' : 'border-[var(--border-default)]',
    className
  ].join(' ');

  return (
    <div className="floating-field relative" data-multiline={multiline ? 'true' : 'false'}>
      {multiline ? (
        <textarea
          id={inputId}
          rows={rows}
          placeholder={placeholder}
          disabled={disabled}
          required={required}
          aria-invalid={invalid || !!error}
          aria-describedby={describedBy}
          data-filled={raised ? 'true' : 'false'}
          className={`${controlClass} pt-7 resize-y min-h-[5.5rem]`}
          value={value}
          defaultValue={defaultValue}
          onChange={(e) => {
            if (!isControlled) setFilled(e.target.value.length > 0);
            onChange?.(e);
          }}
          {...textareaRest}
        />
      ) : (
        <input
          id={inputId}
          placeholder={placeholder}
          disabled={disabled}
          required={required}
          aria-invalid={invalid || !!error}
          aria-describedby={describedBy}
          data-filled={raised ? 'true' : 'false'}
          className={`${controlClass} pt-6 h-14`}
          value={value}
          defaultValue={defaultValue}
          onChange={(e) => {
            if (!isControlled) setFilled(e.target.value.length > 0);
            onChange?.(e);
          }}
          {...rest}
        />
      )}
      <label
        htmlFor={inputId}
        className="floating-field-label pointer-events-none absolute start-3 text-[var(--fs-sm)] text-[var(--text-tertiary)]"
      >
        {label}
        {required && (
          // The control carries `required`, so the star is decoration; hiding it
          // keeps the accessible name as the label text alone.
          <span aria-hidden="true" className="text-[var(--state-danger)]"> *</span>
        )}
      </label>
      {error ? (
        <span id={`${inputId}-err`} className="mt-1 block text-[var(--fs-micro)] text-[var(--state-danger)]">
          {error}
        </span>
      ) : (
        hint && (
          <span id={`${inputId}-hint`} className="mt-1 block text-[var(--fs-micro)] text-[var(--text-tertiary)]">
            {hint}
          </span>
        )
      )}
    </div>
  );
};
