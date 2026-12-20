'use client';

import { useId, useRef } from 'react';

export interface SegmentOption<T extends string | number> {
  value: T;
  label: string;
}

interface SegmentedProps<T extends string | number> {
  label: string;
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
}

/**
 * One choice from a short list, drawn as joined buttons.
 *
 * A radio group underneath: one tab stop, arrow keys move the choice, and the
 * selected option is announced as checked.
 */
export default function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: SegmentedProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const labelId = useId();

  function step(index: number, delta: number) {
    const next = (index + delta + options.length) % options.length;
    const option = options[next];
    if (!option) return;
    onChange(option.value);
    refs.current[next]?.focus();
  }

  return (
    <div>
      <p id={labelId} className="text-[13px] font-semibold text-secondary">
        {label}
      </p>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        className="mt-1.5 inline-flex flex-wrap gap-0.5 rounded-control bg-fill p-1"
      >
        {options.map((option, index) => {
          const selected = option.value === value;
          return (
            <button
              key={String(option.value)}
              ref={(node) => {
                refs.current[index] = node;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              disabled={disabled}
              onClick={() => onChange(option.value)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                  event.preventDefault();
                  step(index, 1);
                } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  step(index, -1);
                }
              }}
              className={[
                'recast-motion min-h-9 rounded-[10px] px-3 text-[14px] font-medium',
                'disabled:cursor-not-allowed disabled:opacity-50',
                selected
                  ? 'bg-surface text-label shadow-card ring-1 ring-control'
                  : 'text-secondary hover:text-label',
              ].join(' ')}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
