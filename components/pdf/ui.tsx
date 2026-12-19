'use client';

import { useId, type ReactNode } from 'react';

/** The same controls as the images tools, so the two workspaces feel like one app. */
export const BUTTON =
  'recast-motion inline-flex h-11 items-center justify-center rounded-control border border-control bg-surface px-4 text-[15px] font-semibold text-label not-disabled:hover:border-plum not-disabled:hover:bg-plum-wash disabled:cursor-not-allowed disabled:opacity-50';
export const PRIMARY =
  'recast-motion inline-flex h-11 items-center justify-center rounded-control bg-plum px-5 text-[15px] font-semibold text-on-plum not-disabled:hover:bg-plum-deep disabled:cursor-not-allowed disabled:opacity-50';
export const TOOL =
  'recast-motion inline-flex min-h-9 items-center justify-center rounded-control border border-control bg-surface px-3 text-[14px] font-medium text-label not-disabled:hover:border-plum not-disabled:hover:bg-plum-wash disabled:cursor-not-allowed disabled:opacity-50';
export const INPUT =
  'recast-motion h-11 w-full rounded-control border border-control bg-canvas px-3.5 text-[15px] text-label placeholder:text-tertiary focus:border-plum disabled:opacity-50';
export const PANEL =
  'space-y-4 rounded-card border border-separator bg-surface p-4 shadow-card sm:p-6';
export const HINT = 'text-[14px] text-secondary';

/** A labelled text field, with an optional line of help under it. */
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: (props: { id: string; 'aria-describedby'?: string }) => ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div>
      <label htmlFor={id} className="text-[13px] font-semibold text-secondary">
        {label}
      </label>
      <div className="mt-1.5">
        {children({ id, 'aria-describedby': hint ? hintId : undefined })}
      </div>
      {hint ? (
        <p id={hintId} className="mt-1 text-[13px] text-secondary">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** A checkbox with its words beside it, big enough to hit with a thumb. */
export function Check({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[15px] text-label">
      <input
        type="checkbox"
        className="h-5 w-5 accent-[var(--plum)]"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

/** A line the reader should not miss, drawn the way the other tools draw one. */
export function Note({ children }: { children: ReactNode }) {
  return (
    <p role="note" className="border-l-2 border-plum pl-3 text-[14px] text-label">
      {children}
    </p>
  );
}

/** "1.2 MB", for sizes people compare by eye. */
export function readable(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}
