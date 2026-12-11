'use client';

import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { TOOL } from '@/components/pdf/ui';
import type { Box } from '@/lib/pdf/types';

export type BoxLook = 'crop' | 'redact' | 'sign';

interface BoxEditorProps {
  /** A picture of the page as the reader sees it. */
  src?: string;
  /** The visible page's width over its height. */
  ratio: number;
  boxes: readonly Box[];
  onChange: (boxes: Box[]) => void;
  look: BoxLook;
  /** What one box is called, for the buttons and the announcements. */
  noun: string;
  /** At most this many boxes on the page. */
  max?: number;
  /** Width over height of what goes in the box, in page pixels, to keep. */
  aspect?: number;
  /** Drawn inside each box for `sign`. */
  overlay?: string;
  disabled?: boolean;
}

const STEP = 0.01;
const MIN = 0.02;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Keeps a box on the page and at least a sliver big. */
function tidy(box: Box): Box {
  const w = clamp(box.w, MIN, 1);
  const h = clamp(box.h, MIN, 1);
  return { x: clamp(box.x, 0, 1 - w), y: clamp(box.y, 0, 1 - h), w, h };
}

const percent = (v: number) => `${Math.round(v * 100)}%`;

/**
 * Rectangles drawn on a page: the crop, the parts to black out, or where a
 * signature goes.
 *
 * A pointer draws a box by dragging on the page and moves one by dragging it.
 * A keyboard adds one with the button, moves the focused box with the arrow
 * keys, resizes it with Shift and the arrow keys, and removes it with Delete.
 * Touch works like a pointer, so a phone can draw boxes with a finger.
 */
export default function BoxEditor({
  src,
  ratio,
  boxes,
  onChange,
  look,
  noun,
  max = Infinity,
  aspect,
  overlay,
  disabled = false,
}: BoxEditorProps) {
  const stage = useRef<HTMLDivElement>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const [draft, setDraft] = useState<Box | null>(null);
  const [said, setSaid] = useState('');
  const gesture = useRef<
    | { kind: 'draw'; x: number; y: number }
    | { kind: 'move'; index: number; dx: number; dy: number }
    | null
  >(null);

  /** Height for a width, when the box keeps the shape of what goes in it. */
  const shaped = (box: Box): Box =>
    aspect ? { ...box, h: (box.w * ratio) / aspect } : box;

  function point(event: ReactPointerEvent): { x: number; y: number } {
    const rect = stage.current!.getBoundingClientRect();
    return {
      x: clamp((event.clientX - rect.left) / rect.width, 0, 1),
      y: clamp((event.clientY - rect.top) / rect.height, 0, 1),
    };
  }

  function describe(box: Box, index: number): string {
    return `${noun} ${index + 1}: ${percent(box.x)} from the left, ${percent(box.y)} from the top, ${percent(box.w)} wide and ${percent(box.h)} tall`;
  }

  function replace(index: number, box: Box) {
    const next = boxes.map((b, i) => (i === index ? tidy(box) : b));
    onChange(next);
  }

  function add() {
    if (boxes.length >= max) return;
    const fresh = tidy(
      shaped(
        look === 'sign'
          ? { x: 0.55, y: 0.78, w: 0.3, h: 0.1 }
          : look === 'crop'
            ? { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }
            : { x: 0.3, y: 0.4, w: 0.4, h: 0.08 },
      ),
    );
    onChange([...boxes, fresh]);
    setSaid(`Added ${describe(fresh, boxes.length)}. Arrow keys move it.`);
    requestAnimationFrame(() => refs.current[boxes.length]?.focus());
  }

  function remove(index: number) {
    onChange(boxes.filter((_, i) => i !== index));
    setSaid(`${noun} ${index + 1} is removed.`);
  }

  return (
    <div>
      <div
        ref={stage}
        data-box-stage=""
        className={[
          'relative mx-auto w-full touch-none select-none overflow-hidden bg-white shadow-sm',
          disabled ? 'pointer-events-none opacity-60' : 'cursor-crosshair',
        ].join(' ')}
        style={{
          aspectRatio: String(ratio),
          maxWidth: `min(100%, ${Math.round(70 * ratio)}vh)`,
        }}
        onPointerDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (boxes.length >= max && max !== 1) return;
          const p = point(event);
          gesture.current = { kind: 'draw', ...p };
          event.currentTarget.setPointerCapture(event.pointerId);
          setDraft({ x: p.x, y: p.y, w: 0, h: 0 });
        }}
        onPointerMove={(event) => {
          const g = gesture.current;
          if (!g) return;
          const p = point(event);
          if (g.kind === 'draw') {
            setDraft(
              shaped({
                x: Math.min(g.x, p.x),
                y: Math.min(g.y, p.y),
                w: Math.abs(p.x - g.x),
                h: Math.abs(p.y - g.y),
              }),
            );
          } else {
            const box = boxes[g.index];
            if (box) replace(g.index, { ...box, x: p.x - g.dx, y: p.y - g.dy });
          }
        }}
        onPointerUp={() => {
          const g = gesture.current;
          gesture.current = null;
          if (g?.kind === 'draw' && draft && draft.w > MIN && draft.h > MIN) {
            const box = tidy(draft);
            const next = max === 1 ? [box] : [...boxes, box];
            onChange(next);
            setSaid(`Added ${describe(box, next.length - 1)}.`);
          }
          setDraft(null);
        }}
        onPointerCancel={() => {
          gesture.current = null;
          setDraft(null);
        }}
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element -- a blob URL from this tab, which next/image cannot optimise
          <img
            src={src}
            alt=""
            draggable={false}
            className="pointer-events-none h-full w-full"
          />
        ) : (
          <p className="absolute inset-0 flex items-center justify-center text-[14px] text-secondary">
            Drawing the page…
          </p>
        )}

        {look === 'crop' && boxes[0] ? <CropShade box={boxes[0]} /> : null}

        {boxes.map((box, index) => (
          <button
            key={index}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            aria-label={`${describe(box, index)}. Arrow keys move it, Shift and arrow keys resize it, Delete removes it.`}
            className={[
              'recast-motion absolute cursor-move focus-visible:outline-offset-2',
              look === 'redact'
                ? 'bg-black'
                : look === 'crop'
                  ? 'border-2 border-accent-pdf'
                  : 'border border-dashed border-accent-pdf',
            ].join(' ')}
            style={{
              left: percent(box.x),
              top: percent(box.y),
              width: percent(box.w),
              height: percent(box.h),
            }}
            onPointerDown={(event) => {
              event.stopPropagation();
              const p = point(event);
              gesture.current = { kind: 'move', index, dx: p.x - box.x, dy: p.y - box.y };
              stage.current?.setPointerCapture(event.pointerId);
            }}
            onKeyDown={(event) => {
              const step = STEP;
              let next: Box | null = null;
              const resize = event.shiftKey;
              if (event.key === 'ArrowLeft')
                next = resize
                  ? shaped({ ...box, w: box.w - step })
                  : { ...box, x: box.x - step };
              else if (event.key === 'ArrowRight')
                next = resize
                  ? shaped({ ...box, w: box.w + step })
                  : { ...box, x: box.x + step };
              else if (event.key === 'ArrowUp')
                next = resize
                  ? aspect
                    ? shaped({ ...box, w: box.w - step })
                    : { ...box, h: box.h - step }
                  : { ...box, y: box.y - step };
              else if (event.key === 'ArrowDown')
                next = resize
                  ? aspect
                    ? shaped({ ...box, w: box.w + step })
                    : { ...box, h: box.h + step }
                  : { ...box, y: box.y + step };
              else if (event.key === 'Delete' || event.key === 'Backspace') {
                event.preventDefault();
                remove(index);
                return;
              }
              if (next) {
                event.preventDefault();
                replace(index, next);
              }
            }}
          >
            {look === 'sign' && overlay ? (
              // eslint-disable-next-line @next/next/no-img-element -- a blob URL from this tab
              <img src={overlay} alt="" className="pointer-events-none h-full w-full" />
            ) : null}
          </button>
        ))}

        {draft ? (
          <div
            aria-hidden="true"
            className={[
              'absolute',
              look === 'redact'
                ? 'bg-black/70'
                : 'border-2 border-dashed border-accent-pdf',
            ].join(' ')}
            style={{
              left: percent(draft.x),
              top: percent(draft.y),
              width: percent(draft.w),
              height: percent(draft.h),
            }}
          />
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {boxes.length < max ? (
          <button type="button" className={TOOL} disabled={disabled} onClick={add}>
            Add a {noun}
          </button>
        ) : null}
        {boxes.length > 0 ? (
          <button
            type="button"
            className={TOOL}
            disabled={disabled}
            onClick={() => {
              onChange([]);
              setSaid(`Every ${noun} on this page is removed.`);
            }}
          >
            {boxes.length === 1 ? `Remove the ${noun}` : `Remove all ${boxes.length}`}
          </button>
        ) : null}
      </div>
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
    </div>
  );
}

/** Dims what a crop will cut away. */
function CropShade({ box }: { box: Box }) {
  const shade = 'pointer-events-none absolute bg-black/45';
  return (
    <>
      <div
        className={shade}
        style={{ left: 0, top: 0, right: 0, height: percent(box.y) }}
      />
      <div
        className={shade}
        style={{ left: 0, top: percent(box.y + box.h), right: 0, bottom: 0 }}
      />
      <div
        className={shade}
        style={{
          left: 0,
          top: percent(box.y),
          width: percent(box.x),
          height: percent(box.h),
        }}
      />
      <div
        className={shade}
        style={{
          left: percent(box.x + box.w),
          top: percent(box.y),
          right: 0,
          height: percent(box.h),
        }}
      />
    </>
  );
}
