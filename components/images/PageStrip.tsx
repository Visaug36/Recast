'use client';

import { useRef, useState } from 'react';

export interface StripPage {
  id: string;
  name: string;
  src: string;
  /** CSS transform that shows the turn and flips on the thumbnail. */
  transform: string;
}

interface PageStripProps {
  pages: readonly StripPage[];
  selected: string | undefined;
  onSelect: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onDuplicate: (index: number) => void;
  onRemove: (index: number) => void;
  disabled?: boolean;
}

/**
 * The pages in order, as thumbnails.
 *
 * Reordering works three ways, because each one fails someone: drag and drop
 * for a mouse, Alt with the arrow keys for a keyboard, and the move buttons
 * for touch, where HTML drag and drop does not exist. Every move is announced.
 */
export default function PageStrip({
  pages,
  selected,
  onSelect,
  onMove,
  onDuplicate,
  onRemove,
  disabled = false,
}: PageStripProps) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function move(from: number, to: number) {
    if (to < 0 || to >= pages.length || from === to) return;
    onMove(from, to);
    setSaid(`${pages[from]?.name ?? 'Page'} is now page ${to + 1} of ${pages.length}.`);
    // The thumbnail keeps focus at its new place.
    requestAnimationFrame(() => refs.current[to]?.focus());
  }

  return (
    <div>
      <ol aria-label="Pages" className="flex gap-3 overflow-x-auto pb-2">
        {pages.map((page, index) => {
          const isSelected = page.id === selected;
          return (
            <li
              key={page.id}
              draggable={!disabled}
              onDragStart={(event) => {
                setDragging(index);
                event.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(event) => {
                if (dragging !== null) event.preventDefault();
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (dragging !== null) move(dragging, index);
                setDragging(null);
              }}
              onDragEnd={() => setDragging(null)}
              className={[
                'flex w-[104px] shrink-0 flex-col items-center gap-1',
                dragging === index ? 'opacity-50' : '',
              ].join(' ')}
            >
              <button
                ref={(node) => {
                  refs.current[index] = node;
                }}
                type="button"
                aria-pressed={isSelected}
                aria-label={`Page ${index + 1}, ${page.name}. Alt and arrow keys move it.`}
                onClick={() => onSelect(page.id)}
                onKeyDown={(event) => {
                  if (!event.altKey || disabled) return;
                  if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    move(index, index - 1);
                  } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                    event.preventDefault();
                    move(index, index + 1);
                  }
                }}
                className={[
                  'recast-motion relative flex h-[120px] w-[96px] items-center justify-center overflow-hidden rounded-control border-2 bg-fill',
                  isSelected
                    ? 'border-accent-images'
                    : 'border-transparent hover:border-control',
                ].join(' ')}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- a blob URL from this tab, which next/image cannot optimise */}
                <img
                  src={page.src}
                  alt=""
                  draggable={false}
                  className="max-h-full max-w-full object-contain"
                  style={{ transform: page.transform }}
                />
                <span className="absolute left-1 top-1 rounded-chip bg-label px-1.5 font-mono text-[11px]/[18px] text-canvas">
                  {index + 1}
                </span>
              </button>
              <div className="flex">
                <IconButton
                  label={`Move page ${index + 1} earlier`}
                  disabled={disabled || index === 0}
                  onClick={() => move(index, index - 1)}
                  path="M10 3 5 8l5 5"
                />
                <IconButton
                  label={`Duplicate page ${index + 1}`}
                  disabled={disabled}
                  onClick={() => onDuplicate(index)}
                  path="M5.5 5.5h7v7h-7zM3.5 10.5v-7h7"
                />
                <IconButton
                  label={`Remove page ${index + 1}`}
                  disabled={disabled}
                  onClick={() => onRemove(index)}
                  path="M4 4l8 8M12 4l-8 8"
                />
                <IconButton
                  label={`Move page ${index + 1} later`}
                  disabled={disabled || index === pages.length - 1}
                  onClick={() => move(index, index + 1)}
                  path="M6 3l5 5-5 5"
                />
              </div>
            </li>
          );
        })}
      </ol>
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
    </div>
  );
}

function IconButton({
  label,
  disabled,
  onClick,
  path,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  path: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="recast-motion flex h-7 w-6 items-center justify-center rounded-[5px] text-secondary hover:bg-fill hover:text-label disabled:opacity-30"
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path
          d={path}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
