'use client';

import type { ReactNode } from 'react';
import { Field, INPUT, PANEL, TOOL } from '@/components/pdf/ui';
import { pageSet } from '@/lib/pdf/ranges';

/** A wide work area with the settings beside it, stacked on a phone. */
export function Split({
  label,
  main,
  aside,
}: {
  label: string;
  main: ReactNode;
  aside: ReactNode;
}) {
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px] lg:items-start">
      <section aria-label={label} className="min-w-0">
        {main}
      </section>
      <aside aria-label="Settings" className={PANEL}>
        {aside}
      </aside>
    </div>
  );
}

/** Settings alone, for the tools with nothing to show on the pages. */
export function Alone({ children }: { children: ReactNode }) {
  return (
    <section aria-label="Settings" className={`${PANEL} max-w-xl`}>
      {children}
    </section>
  );
}

/**
 * The pages a setting applies to, as typed, and whether the typing makes
 * sense. Empty means every page.
 */
export function usePages(
  text: string,
  pageCount: number,
): { pages?: Set<number>; problem?: string } {
  try {
    return { pages: pageSet(text, pageCount) };
  } catch (cause) {
    return {
      problem: cause instanceof Error ? cause.message : 'Those pages do not make sense.',
    };
  }
}

export function PagesField({
  value,
  onChange,
  problem,
  pageCount,
  disabled,
  label = 'Pages',
}: {
  value: string;
  onChange: (value: string) => void;
  problem?: string;
  pageCount: number;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <Field
      label={label}
      hint={problem ?? `Leave empty for all ${pageCount}, or type pages like 1-3, 5, 8-.`}
    >
      {(props) => (
        <input
          {...props}
          className={INPUT}
          value={value}
          inputMode="numeric"
          placeholder={`All ${pageCount}`}
          aria-invalid={problem ? true : undefined}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

/** "Page 3 of 12", with buttons either side, for the tools that draw on pages. */
export function Pager({
  page,
  count,
  onPage,
  marks,
}: {
  page: number;
  count: number;
  onPage: (page: number) => void;
  /** How many boxes each page has, to show where the work is. */
  marks?: Record<number, number>;
}) {
  const marked = marks
    ? Object.entries(marks)
        .filter(([, n]) => n > 0)
        .map(([p]) => Number(p))
        .sort((a, b) => a - b)
    : [];
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <button
        type="button"
        className={TOOL}
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
        aria-label="Previous page"
      >
        ‹
      </button>
      <label className="flex items-center gap-2 text-[15px] text-label">
        Page
        <select
          className="h-9 rounded-control border border-control bg-canvas px-2 text-[15px] text-label"
          value={page}
          onChange={(event) => onPage(Number(event.target.value))}
        >
          {Array.from({ length: count }, (_, i) => (
            <option key={i} value={i}>
              {i + 1}
              {marks?.[i] ? ` (${marks[i]})` : ''}
            </option>
          ))}
        </select>
        of {count}
      </label>
      <button
        type="button"
        className={TOOL}
        disabled={page >= count - 1}
        onClick={() => onPage(page + 1)}
        aria-label="Next page"
      >
        ›
      </button>
      {marked.length > 0 ? (
        <p className="text-[14px] text-secondary">
          Marked: page{marked.length === 1 ? '' : 's'}{' '}
          {marked.map((p) => p + 1).join(', ')}
        </p>
      ) : null}
    </div>
  );
}
