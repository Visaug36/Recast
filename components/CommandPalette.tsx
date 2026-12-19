'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import ToolIcon from '@/components/ToolIcon';
import { paletteItems, search } from '@/lib/tools';

interface CommandPaletteProps {
  onClose: () => void;
}

/**
 * Find a tool by typing. Loaded only when first opened, so the home page
 * carries none of it.
 *
 * A dialog with a combobox and a listbox, the pattern screen readers know:
 * focus stays in the input, the arrow keys move `aria-activedescendant`, Enter
 * opens, Escape closes and focus goes back to what opened it.
 */
export default function CommandPalette({ onClose }: CommandPaletteProps) {
  const router = useRouter();
  const items = useMemo(() => paletteItems(), []);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const found = useMemo(() => search(items, query).slice(0, 40), [items, query]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    input.current?.focus();
    return () => opener?.focus?.();
  }, []);

  function open(index: number) {
    const item = found[index];
    if (!item) return;
    onClose();
    router.push(item.href);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => Math.min(found.length - 1, i + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      open(active);
    } else if (event.key === 'Tab') {
      // The input is the only stop; keep focus in the dialog.
      event.preventDefault();
    }
  }

  useEffect(() => {
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, listId]);

  return (
    <div
      className="fixed inset-0 z-30 flex items-start justify-center bg-label/40 px-4 pt-[12vh]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Find a tool"
        className="w-full max-w-[560px] overflow-hidden rounded-card border border-separator bg-surface shadow-[0_24px_60px_-20px_rgb(0_0_0/0.45)]"
      >
        <input
          ref={input}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={found[active] ? `${listId}-${active}` : undefined}
          aria-autocomplete="list"
          aria-label="Find a tool"
          placeholder="Find a tool, such as word to pdf"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className="h-14 w-full border-b border-separator bg-surface px-5 text-[16px] text-label outline-none placeholder:text-tertiary"
        />
        <ul
          id={listId}
          role="listbox"
          aria-label="Tools"
          className="max-h-[50vh] overflow-y-auto py-2"
        >
          {found.length === 0 && (
            <li className="px-5 py-3 text-small text-secondary">
              Nothing matches. Try a format, such as docx or csv.
            </li>
          )}
          {found.map((item, index) => (
            <li
              key={item.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseMove={() => setActive(index)}
              onClick={() => open(index)}
              className={[
                'mx-2 flex cursor-pointer items-center gap-3 rounded-control px-3 py-2',
                index === active ? 'bg-plum-wash' : '',
              ].join(' ')}
            >
              <ToolIcon id={item.id} fallback={item.icon} size={28} />
              <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-label">
                {item.name}
              </span>
              <span className="shrink-0 text-small text-secondary">{item.hint}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
