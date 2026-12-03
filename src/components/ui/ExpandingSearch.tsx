import React, { useCallback, useEffect, useRef, useState } from 'react';
import { NuqtaIcon } from '../NuqtaIcon';

/**
 * A search control that lives as an icon until it is needed.
 *
 * Collapsed it occupies one button, so a toolbar keeps its other actions. Open,
 * it takes the room it needs and focuses itself immediately: an expanding search
 * that does not take the caret has only changed shape.
 *
 * Two behaviours are load-bearing and easy to get wrong:
 *
 * 1. **Focus goes back to the trigger when the field closes.** Escape and the
 *    clear button both collapse; a keyboard user who lands on `body` loses their
 *    place in the page entirely.
 * 2. **Collapsing clears the query.** A hidden filter that still applies is a
 *    trap — the list looks wrong with no visible cause.
 *
 * An outside click closes the field without stealing focus back: the user is
 * deliberately moving somewhere else, and yanking focus would fight them.
 */
export interface ExpandingSearchProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  /** Accessible name for the trigger, also used as the input's label. */
  label: string;
  /** Shown inside the open field, e.g. "12 of 30". */
  resultCount?: string;
  className?: string;
}

export const ExpandingSearch: React.FC<ExpandingSearchProps> = ({
  value,
  onChange,
  placeholder = 'Search…',
  label,
  resultCount,
  className = ''
}) => {
  const [open, setOpen] = useState(value.length > 0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  // Set when the *control* closed the field, so focus returns to the trigger
  // rather than to whatever the pointer happened to land on.
  const restoreFocusRef = useRef(false);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
      return;
    }
    if (restoreFocusRef.current) {
      restoreFocusRef.current = false;
      triggerRef.current?.focus();
    }
  }, [open]);

  const collapse = useCallback(
    (returnFocus: boolean) => {
      restoreFocusRef.current = returnFocus;
      setOpen(false);
      if (value) onChange('');
    },
    [onChange, value]
  );

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) collapse(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, collapse]);

  return (
    <div
      ref={rootRef}
      className={`expanding-search ${open ? 'is-open' : ''} ${className}`}
      data-open={open ? 'true' : 'false'}
    >
      {!open && (
        <button
          ref={triggerRef}
          type="button"
          className="expanding-search-trigger"
          aria-label={label}
          aria-expanded={false}
          onClick={() => setOpen(true)}
        >
          <NuqtaIcon name="search" className="w-4 h-4" />
        </button>
      )}
      {open && (
        <div className="expanding-search-field">
          <NuqtaIcon name="search" className="w-4 h-4 shrink-0 text-[var(--text-tertiary)]" />
          <input
            ref={inputRef}
            type="search"
            value={value}
            aria-label={label}
            placeholder={placeholder}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                collapse(true);
              }
            }}
          />
          {resultCount && <span className="expanding-search-count">{resultCount}</span>}
          <button
            type="button"
            className="expanding-search-clear"
            aria-label={`Clear ${label}`}
            onClick={() => collapse(true)}
          >
            <NuqtaIcon name="close" className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
