'use client';

import { useRef } from 'react';
import { CORNER_NAMES, moveCorner } from '@/lib/scan/quad';
import type { Point, Quad } from '@/lib/scan/types';

interface CornerStageProps {
  src: string;
  width: number;
  height: number;
  quad: Quad;
  onChange: (quad: Quad) => void;
  /** What the photo is, for the corner buttons' names. */
  name: string;
  disabled?: boolean;
}

/** How far an arrow key moves a corner, as a share of the photo. Shift moves ten times as far. */
const STEP = 0.005;

/**
 * The photo with the page's four corners on it.
 *
 * Each corner is a real button, so it can be reached with Tab and moved with
 * the arrow keys, and dragged with a finger or a mouse. Outside the page is
 * dimmed so what will be kept is obvious at a glance. A move that would fold
 * the page over itself is refused rather than drawn.
 */
export default function CornerStage({
  src,
  width,
  height,
  quad,
  onChange,
  name,
  disabled = false,
}: CornerStageProps) {
  const frame = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);

  const at = (event: React.PointerEvent): Point | undefined => {
    const box = frame.current?.getBoundingClientRect();
    if (!box || box.width === 0 || box.height === 0) return undefined;
    return {
      x: (event.clientX - box.left) / box.width,
      y: (event.clientY - box.top) / box.height,
    };
  };

  // In viewBox units: the photo's own pixels, so lines keep their weight at any size.
  const points = quad.map((p) => `${p.x * width},${p.y * height}`).join(' ');
  const stroke = Math.max(width, height) / 400;

  return (
    <div
      ref={frame}
      className="relative mx-auto w-full touch-none select-none overflow-hidden rounded-control border border-separator bg-fill"
      style={{
        aspectRatio: `${width} / ${height}`,
        maxHeight: '70dvh',
        maxWidth: `calc(70dvh * ${width / height})`,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, never optimised */}
      <img
        src={src}
        alt=""
        className="absolute inset-0 h-full w-full"
        draggable={false}
      />
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        <path
          d={`M0 0H${width}V${height}H0Z M${points.replaceAll(' ', ' L')}Z`}
          fillRule="evenodd"
          fill="rgb(18 16 22 / 0.55)"
        />
        <polygon
          points={points}
          fill="none"
          className="stroke-plum"
          strokeWidth={stroke * 1.5}
          strokeLinejoin="round"
        />
      </svg>

      {quad.map((corner, index) => (
        <button
          key={CORNER_NAMES[index]}
          type="button"
          disabled={disabled}
          aria-label={`${CORNER_NAMES[index]} corner of the page in ${name}. Arrow keys move it; Shift moves further.`}
          className="recast-motion absolute size-11 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full active:cursor-grabbing disabled:cursor-not-allowed"
          style={{ left: `${corner.x * 100}%`, top: `${corner.y * 100}%` }}
          onPointerDown={(event) => {
            if (disabled) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            dragging.current = index;
          }}
          onPointerMove={(event) => {
            if (dragging.current !== index) return;
            const point = at(event);
            if (point) onChange(moveCorner(quad, index, point));
          }}
          onPointerUp={() => {
            dragging.current = null;
          }}
          onPointerCancel={() => {
            dragging.current = null;
          }}
          onKeyDown={(event) => {
            const step = event.shiftKey ? STEP * 10 : STEP;
            const delta: Record<string, Point> = {
              ArrowLeft: { x: -step, y: 0 },
              ArrowRight: { x: step, y: 0 },
              ArrowUp: { x: 0, y: -step },
              ArrowDown: { x: 0, y: step },
            };
            const move = delta[event.key];
            if (!move) return;
            event.preventDefault();
            onChange(
              moveCorner(quad, index, { x: corner.x + move.x, y: corner.y + move.y }),
            );
          }}
        >
          <span className="absolute left-1/2 top-1/2 block size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-plum bg-canvas shadow-sm" />
        </button>
      ))}
    </div>
  );
}
