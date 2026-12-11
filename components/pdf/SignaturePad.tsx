'use client';

import { useEffect, useRef, useState } from 'react';
import Segmented from '@/components/images/Segmented';
import { Field, INPUT, TOOL } from '@/components/pdf/ui';

export interface Signature {
  blob: Blob;
  url: string;
  /** Width over height. */
  aspect: number;
}

type Mode = 'draw' | 'type' | 'upload';

const MODES = [
  { value: 'draw', label: 'Draw' },
  { value: 'type', label: 'Type' },
  { value: 'upload', label: 'Upload' },
] as const;

const W = 600;
const H = 200;

/** Cuts a canvas down to what was drawn on it, with a little room around. */
function trimmed(source: HTMLCanvasElement): HTMLCanvasElement | null {
  const ctx = source.getContext('2d')!;
  const { data, width, height } = ctx.getImageData(0, 0, source.width, source.height);
  let top = height;
  let left = width;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3]! > 10) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right < 0) return null;
  const pad = 8;
  left = Math.max(0, left - pad);
  top = Math.max(0, top - pad);
  right = Math.min(width - 1, right + pad);
  bottom = Math.min(height - 1, bottom + pad);
  const out = document.createElement('canvas');
  out.width = right - left + 1;
  out.height = bottom - top + 1;
  out
    .getContext('2d')!
    .drawImage(source, left, top, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

function toSignature(canvas: HTMLCanvasElement): Promise<Signature | null> {
  const cut = trimmed(canvas);
  if (!cut) return Promise.resolve(null);
  return new Promise((resolve) =>
    cut.toBlob((blob) => {
      if (!blob) return resolve(null);
      resolve({ blob, url: URL.createObjectURL(blob), aspect: cut.width / cut.height });
    }, 'image/png'),
  );
}

/**
 * Makes the picture of a signature: drawn with a finger or a mouse, typed in a
 * handwriting font this device already has, or a picture of one.
 *
 * Typing is there so a keyboard alone can sign. Nothing is fetched: the fonts
 * are whatever the system calls cursive.
 */
export default function SignaturePad({
  onChange,
  disabled = false,
}: {
  onChange: (signature: Signature | null) => void;
  disabled?: boolean;
}) {
  const [mode, setMode] = useState<Mode>('draw');
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState('');
  const pad = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const current = useRef<Signature | null>(null);

  function publish(signature: Signature | null) {
    if (current.current) URL.revokeObjectURL(current.current.url);
    current.current = signature;
    onChange(signature);
  }

  useEffect(
    () => () => {
      if (current.current) URL.revokeObjectURL(current.current.url);
    },
    [],
  );

  function clear() {
    const canvas = pad.current;
    canvas?.getContext('2d')?.clearRect(0, 0, W, H);
    publish(null);
  }

  // Typed names are drawn on a hidden canvas each time the text changes.
  useEffect(() => {
    if (mode !== 'type') return;
    if (!typed.trim()) {
      publish(null);
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 240;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#1b1530';
    ctx.textBaseline = 'middle';
    let size = 120;
    ctx.font = `italic ${size}px "Segoe Script", "Snell Roundhand", "Brush Script MT", cursive`;
    while (ctx.measureText(typed).width > 1160 && size > 30) {
      size -= 6;
      ctx.font = `italic ${size}px "Segoe Script", "Snell Roundhand", "Brush Script MT", cursive`;
    }
    ctx.fillText(typed, 20, 120);
    void toSignature(canvas).then(publish);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- publish is stable in effect
  }, [typed, mode]);

  function at(event: React.PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * W,
      y: ((event.clientY - rect.top) / rect.height) * H,
    };
  }

  return (
    <div className="space-y-3">
      <Segmented
        label="Signature"
        value={mode}
        options={MODES}
        disabled={disabled}
        onChange={(next) => {
          setMode(next);
          setProblem('');
          publish(null);
          if (next !== 'type') setTyped('');
        }}
      />

      {mode === 'draw' ? (
        <div>
          <canvas
            ref={pad}
            width={W}
            height={H}
            aria-label="Signature pad. Draw with a finger, a pen or a mouse. To sign with the keyboard, choose Type."
            className="block w-full touch-none rounded-control border border-control bg-white"
            onPointerDown={(event) => {
              if (disabled) return;
              drawing.current = true;
              last.current = at(event);
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!drawing.current || !last.current) return;
              const ctx = event.currentTarget.getContext('2d')!;
              const p = at(event);
              ctx.strokeStyle = '#1b1530';
              ctx.lineWidth = 3.2;
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              ctx.beginPath();
              ctx.moveTo(last.current.x, last.current.y);
              ctx.lineTo(p.x, p.y);
              ctx.stroke();
              last.current = p;
            }}
            onPointerUp={() => {
              drawing.current = false;
              last.current = null;
              if (pad.current) void toSignature(pad.current).then(publish);
            }}
          />
          <button
            type="button"
            className={`${TOOL} mt-2`}
            disabled={disabled}
            onClick={clear}
          >
            Clear
          </button>
        </div>
      ) : null}

      {mode === 'type' ? (
        <Field
          label="Your name, as you sign it"
          hint="Drawn in a handwriting font from this device."
        >
          {(props) => (
            <input
              {...props}
              className={INPUT}
              value={typed}
              disabled={disabled}
              autoComplete="name"
              onChange={(event) => setTyped(event.target.value)}
            />
          )}
        </Field>
      ) : null}

      {mode === 'upload' ? (
        <Field
          label="A picture of your signature"
          hint="PNG or JPEG. A PNG with a clear background looks best."
        >
          {(props) => (
            <input
              {...props}
              type="file"
              accept="image/png,image/jpeg"
              disabled={disabled}
              className="block w-full text-[15px] text-label file:mr-3 file:h-10 file:rounded-control file:border file:border-control file:bg-surface file:px-3 file:font-semibold file:text-label"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                setProblem('');
                if (!file) return publish(null);
                try {
                  const bitmap = await createImageBitmap(file);
                  const aspect = bitmap.width / bitmap.height;
                  bitmap.close();
                  publish({ blob: file, url: URL.createObjectURL(file), aspect });
                } catch {
                  setProblem('That picture could not be opened. Try a PNG or a JPEG.');
                  publish(null);
                }
              }}
            />
          )}
        </Field>
      ) : null}
      {problem ? <p className="text-[15px] text-label">{problem}</p> : null}
    </div>
  );
}
