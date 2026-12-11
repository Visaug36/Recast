'use client';

import { useRef } from 'react';
import {
  HANDLES,
  editedFrame,
  moveRect,
  resizeRect,
  type Handle,
} from '@/lib/images/geometry';
import type { PageEdit, Rect } from '@/lib/images/types';

interface CropStageProps {
  src: string;
  /** The photo's size as the browser shows it, EXIF turn already applied. */
  width: number;
  height: number;
  edit: PageEdit;
  /** Width over height in pixels, or `null` for a free crop. */
  ratio: number | null;
  onCrop: (crop: Rect) => void;
  label: string;
}

const HANDLE_NAME: Record<Handle, string> = {
  n: 'top edge',
  s: 'bottom edge',
  e: 'right edge',
  w: 'left edge',
  ne: 'top right corner',
  nw: 'top left corner',
  se: 'bottom right corner',
  sw: 'bottom left corner',
};

const HANDLE_POSITION: Record<Handle, string> = {
  nw: 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize',
  n: 'left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize',
  ne: 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize',
  e: 'right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize',
  se: 'right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize',
  s: 'left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-ns-resize',
  sw: 'left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize',
  w: 'left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize',
};

/** Arrow-key steps, as a fraction of the frame. Shift takes a bigger one. */
const STEP = 0.01;
const BIG_STEP = 0.1;

/**
 * The photo as it will be placed, with the crop drawn over it.
 *
 * The preview is the same transform the worker draws with (`editedFrame`),
 * applied as a CSS matrix, so what is shown here is what the page gets. The
 * crop is held in fractions of that frame and moved by pointer or keyboard:
 * the box itself moves, and each of the eight handles resizes from the
 * opposite side.
 */
export default function CropStage({
  src,
  width,
  height,
  edit,
  ratio,
  onCrop,
  label,
}: CropStageProps) {
  const frame = editedFrame(width, height, edit);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    x: number;
    y: number;
    start: Rect;
    handle: Handle | 'move';
  } | null>(null);
  const { crop } = edit;

  function begin(event: React.PointerEvent, handle: Handle | 'move') {
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, start: crop, handle };
  }

  function move(event: React.PointerEvent) {
    const d = drag.current;
    const rect = box.current?.getBoundingClientRect();
    if (!d || !rect) return;
    const dx = (event.clientX - d.x) / rect.width;
    const dy = (event.clientY - d.y) / rect.height;
    onCrop(
      d.handle === 'move'
        ? moveRect(d.start, dx, dy)
        : resizeRect(d.start, d.handle, dx, dy, ratio, frame.width, frame.height),
    );
  }

  function end() {
    drag.current = null;
  }

  function arrows(event: React.KeyboardEvent): [number, number] | null {
    const step = event.shiftKey ? BIG_STEP : STEP;
    switch (event.key) {
      case 'ArrowLeft':
        return [-step, 0];
      case 'ArrowRight':
        return [step, 0];
      case 'ArrowUp':
        return [0, -step];
      case 'ArrowDown':
        return [0, step];
      default:
        return null;
    }
  }

  const [a, b, c, d, e, f] = frame.matrix;

  return (
    <div
      ref={box}
      className="relative mx-auto max-h-[60vh] w-full touch-none overflow-hidden rounded-control bg-fill select-none"
      style={{
        aspectRatio: `${frame.width} / ${frame.height}`,
        maxWidth: `calc(60vh * ${frame.width / frame.height})`,
      }}
    >
      {/* The frame, drawn at its own pixel size and scaled to fit the box, so
          the matrix can be used exactly as the worker uses it. */}
      <svg
        viewBox={`0 0 ${frame.width} ${frame.height}`}
        className="absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        <image
          href={src}
          width={width}
          height={height}
          transform={`matrix(${a} ${b} ${c} ${d} ${e} ${f})`}
          preserveAspectRatio="none"
        />
      </svg>

      <div
        role="group"
        aria-label={label}
        tabIndex={0}
        onPointerDown={(event) => begin(event, 'move')}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onKeyDown={(event) => {
          const delta = arrows(event);
          if (!delta) return;
          event.preventDefault();
          onCrop(moveRect(crop, delta[0], delta[1]));
        }}
        className="absolute cursor-move outline-offset-2"
        style={{
          left: `${crop.x * 100}%`,
          top: `${crop.y * 100}%`,
          width: `${crop.w * 100}%`,
          height: `${crop.h * 100}%`,
          // Dims everything outside the crop without four extra boxes.
          boxShadow: '0 0 0 9999px rgb(18 16 22 / 0.55)',
          border: '1.5px solid #ffffff',
        }}
      >
        {/* Rule of thirds, which is what people line a crop up against. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-white/40"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-white/40"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/40"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-white/40"
        />

        {HANDLES.map((handle) => (
          <button
            key={handle}
            type="button"
            aria-label={`Resize the crop from the ${HANDLE_NAME[handle]}`}
            onPointerDown={(event) => begin(event, handle)}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            onKeyDown={(event) => {
              const delta = arrows(event);
              if (!delta) return;
              event.preventDefault();
              event.stopPropagation();
              onCrop(
                resizeRect(
                  crop,
                  handle,
                  delta[0],
                  delta[1],
                  ratio,
                  frame.width,
                  frame.height,
                ),
              );
            }}
            className={`absolute flex h-11 w-11 items-center justify-center ${HANDLE_POSITION[handle]}`}
          >
            <span
              aria-hidden="true"
              className="block h-3.5 w-3.5 rounded-[3px] border border-label bg-white shadow-sm"
            />
          </button>
        ))}
      </div>
    </div>
  );
}
