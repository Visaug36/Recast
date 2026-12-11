'use client';

import { useRef, useState } from 'react';
import type { Rotation } from '@/lib/pdf/types';

export interface GridPage {
  id: string;
  /** The page of the PDF, counted from 0, or `undefined` for a blank page. */
  page?: number;
  rotate: Rotation;
  src?: string;
  /** Width over height, as the page shows before `rotate`. */
  ratio: number;
}

interface PageGridProps {
  pages: readonly GridPage[];
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onTurn: (index: number, by: 90 | -90) => void;
  onRemove: (index: number) => void;
  disabled?: boolean;
}

/** The card's page, as large as fits in 100 by 128 pixels. */
function fit(ratio: number): { width: number; height: number } {
  const width = Math.min(100, 128 * ratio);
  return { width, height: width / ratio };
}

export function label(page: GridPage): string {
  return page.page === undefined ? 'blank page' : `page ${page.page + 1} of the original`;
}

/**
 * Every page as a card that can be picked, turned, moved or taken out.
 *
 * Moving works three ways, as on the images tools: drag for a mouse, Alt with
 * the arrow keys for a keyboard, and the arrow buttons for touch. Every move
 * and turn is announced.
 */
export default function PageGrid({
  pages,
  selected,
  onToggle,
  onMove,
  onTurn,
  onRemove,
  disabled = false,
}: PageGridProps) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function move(from: number, to: number) {
    if (to < 0 || to >= pages.length || from === to) return;
    onMove(from, to);
    const page = pages[from];
    setSaid(
      `${page ? label(page) : 'The page'} is now page ${to + 1} of ${pages.length}.`,
    );
    requestAnimationFrame(() => refs.current[to]?.focus());
  }

  function turn(index: number, by: 90 | -90) {
    onTurn(index, by);
    const page = pages[index];
    if (page) {
      const next = (((page.rotate + by) % 360) + 360) % 360;
      setSaid(
        `Page ${index + 1} is turned ${next === 0 ? 'upright' : `${next} degrees`}.`,
      );
    }
  }

  return (
    <div>
      <ol
        aria-label="Pages"
        className="grid grid-cols-[repeat(auto-fill,minmax(118px,1fr))] gap-3"
      >
        {pages.map((page, index) => {
          const isSelected = selected.has(page.id);
          const sideways = page.rotate === 90 || page.rotate === 270;
          const box = fit(sideways ? 1 / page.ratio : page.ratio);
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
                'flex flex-col items-center gap-1',
                dragging === index ? 'opacity-50' : '',
              ].join(' ')}
            >
              <button
                ref={(node) => {
                  refs.current[index] = node;
                }}
                type="button"
                aria-pressed={isSelected}
                aria-label={`Page ${index + 1}, ${label(page)}${
                  page.rotate ? `, turned ${page.rotate} degrees` : ''
                }. Alt and arrow keys move it.`}
                onClick={() => onToggle(page.id)}
                disabled={disabled}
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
                  'recast-motion relative flex h-[148px] w-full items-center justify-center overflow-hidden rounded-control border-2 bg-fill p-2',
                  isSelected
                    ? 'border-accent-pdf'
                    : 'border-transparent hover:border-control',
                ].join(' ')}
              >
                <span
                  className="relative block bg-white shadow-sm"
                  style={{ width: box.width, height: box.height }}
                >
                  {page.src ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a blob URL from this tab, which next/image cannot optimise
                    <img
                      src={page.src}
                      alt=""
                      draggable={false}
                      className="absolute left-1/2 top-1/2 max-w-none"
                      style={{
                        width: sideways ? box.height : box.width,
                        height: sideways ? box.width : box.height,
                        transform: `translate(-50%, -50%) rotate(${page.rotate}deg)`,
                      }}
                    />
                  ) : null}
                </span>
                <span className="absolute left-1.5 top-1.5 rounded-chip bg-label px-1.5 font-mono text-[11px]/[18px] text-canvas">
                  {index + 1}
                </span>
                {isSelected ? (
                  <span
                    aria-hidden="true"
                    className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-accent-pdf text-[12px] text-white"
                  >
                    ✓
                  </span>
                ) : null}
              </button>
              <div className="flex flex-wrap justify-center">
                <IconButton
                  label={`Move page ${index + 1} earlier`}
                  disabled={disabled || index === 0}
                  onClick={() => move(index, index - 1)}
                  path="M10 3 5 8l5 5"
                />
                <IconButton
                  label={`Turn page ${index + 1} left`}
                  disabled={disabled}
                  onClick={() => turn(index, -90)}
                  path="M4 6.5A5 5 0 1 1 3.5 10M4 2.5v4h4"
                />
                <IconButton
                  label={`Turn page ${index + 1} right`}
                  disabled={disabled}
                  onClick={() => turn(index, 90)}
                  path="M12 6.5A5 5 0 1 0 12.5 10M12 2.5v4H8"
                />
                <IconButton
                  label={`Remove page ${index + 1}`}
                  disabled={disabled}
                  onClick={() => {
                    onRemove(index);
                    setSaid(`Page ${index + 1} is removed.`);
                  }}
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
  label: name,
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
      aria-label={name}
      title={name}
      disabled={disabled}
      onClick={onClick}
      className="recast-motion flex h-8 w-7 items-center justify-center rounded-[5px] text-secondary hover:bg-fill hover:text-label disabled:opacity-30"
    >
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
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
