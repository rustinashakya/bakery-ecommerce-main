import { cloneElement, isValidElement, useId } from 'react';

/** Label + control + hint/error, wiring id / aria-invalid / aria-describedby. */
export default function Field({ label, error, hint, children, className = '', required, labelAside }) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const control = isValidElement(children)
    ? cloneElement(children, {
        id: children.props.id || id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': describedBy,
      })
    : children;
  return (
    <div className={className}>
      {label && (
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor={children?.props?.id || id} className="label">
            {label}
            {required && <span className="text-terracotta-deep"> *</span>}
          </label>
          {labelAside}
        </div>
      )}
      {control}
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-xs font-medium text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
