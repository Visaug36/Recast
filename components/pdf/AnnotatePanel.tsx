'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import Segmented from '@/components/images/Segmented';
import type { Panel } from '@/components/pdf/PdfToolScreen';
import { Pager } from '@/components/pdf/common';
import { usePageImages } from '@/components/pdf/usePageImages';
import {
  Check,
  Field,
  HINT,
  INPUT,
  Note,
  PANEL,
  PRIMARY,
  TOOL,
} from '@/components/pdf/ui';
import { pdfWords } from '@/lib/jobs/runner';
import type { Box, Mark, Point, Word } from '@/lib/pdf/types';
import { readingOrder, selectWords } from '@/lib/pdf/words';
import { moved } from '@/lib/pdf/marks';
import { setUnsavedMarks } from '@/lib/pdf/unsaved';

/** Pixels across for the page picture the marks are drawn on. */
const PICTURE = 1400;

export type AnnotateTool =
  | 'scroll'
  | 'select'
  | 'highlight'
  | 'underline'
  | 'strike'
  | 'pen'
  | 'text'
  | 'note'
  | 'image';

const TOOLS: { value: AnnotateTool; label: string }[] = [
  { value: 'highlight', label: 'Highlight' },
  { value: 'underline', label: 'Underline' },
  { value: 'strike', label: 'Strike out' },
  { value: 'pen', label: 'Pen' },
  { value: 'text', label: 'Text box' },
  { value: 'note', label: 'Sticky note' },
  { value: 'image', label: 'Picture' },
  { value: 'select', label: 'Select' },
  { value: 'scroll', label: 'Scroll' },
];

const COLORS = [
  { value: '#ffd400', label: 'Yellow' },
  { value: '#7ed957', label: 'Green' },
  { value: '#5ab0ff', label: 'Blue' },
  { value: '#ff7eb6', label: 'Pink' },
  { value: '#c8332b', label: 'Red' },
  { value: '#1f1f1f', label: 'Black' },
];

const WIDTHS = [
  { value: 1, label: 'Fine' },
  { value: 2.5, label: 'Medium' },
  { value: 5, label: 'Thick' },
  { value: 10, label: 'Marker' },
];

const SIZES = [
  { value: 10, label: 'Small' },
  { value: 14, label: 'Medium' },
  { value: 20, label: 'Large' },
];

/** What each tool does, under the toolbar. */
const HOW: Record<AnnotateTool, string> = {
  highlight: 'Drag across the words to highlight them. On a scanned page, drag a box.',
  underline: 'Drag across the words to underline them.',
  strike: 'Drag across the words to strike them out.',
  pen: 'Draw with a finger, a stylus or the mouse.',
  text: 'Tap where the text box goes, then type in it under the page.',
  note: 'Tap where the note goes, then write it under the page.',
  image: 'Choose a picture, then tap where it goes. Drag its corner to size it.',
  select: 'Tap a mark to choose it, then drag it, or press Delete to remove it.',
  scroll: 'Scroll the page with a finger. Choose another tool to mark it.',
};

interface Placed {
  id: number;
  mark: Mark;
  /** A picture mark's object URL, made when it was placed. */
  url?: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const DOUBLE = /^(text|image)$/;

/** The box a mark covers, for choosing it and outlining it. */
function boundsOf(mark: Mark, page: { width: number; height: number }): Box {
  switch (mark.kind) {
    case 'text':
    case 'image':
      return mark.box;
    case 'note':
      return { x: mark.at.x, y: mark.at.y, w: 20 / page.width, h: 20 / page.height };
    case 'ink': {
      const all = mark.paths.flat();
      const pad = mark.width / 2 / page.width;
      const xs = all.map((p) => p.x);
      const ys = all.map((p) => p.y);
      return {
        x: Math.min(...xs) - pad,
        y: Math.min(...ys) - pad,
        w: Math.max(...xs) - Math.min(...xs) + pad * 2,
        h: Math.max(...ys) - Math.min(...ys) + pad * 2,
      };
    }
    default: {
      const xs = mark.quads.flatMap((q) => [q.x, q.x + q.w]);
      const ys = mark.quads.flatMap((q) => [q.y, q.y + q.h]);
      return {
        x: Math.min(...xs),
        y: Math.min(...ys),
        w: Math.max(...xs) - Math.min(...xs),
        h: Math.max(...ys) - Math.min(...ys),
      };
    }
  }
}

function inside(p: Point, b: Box, slack: number) {
  return (
    p.x >= b.x - slack &&
    p.x <= b.x + b.w + slack &&
    p.y >= b.y - slack &&
    p.y <= b.y + b.h + slack
  );
}

/** What a mark is called in the list beside the page. */
function describe(mark: Mark): string {
  switch (mark.kind) {
    case 'highlight':
      return mark.text ? `Highlight: ${mark.text}` : 'Highlight';
    case 'underline':
      return mark.text ? `Underline: ${mark.text}` : 'Underline';
    case 'strike':
      return mark.text ? `Strike-out: ${mark.text}` : 'Strike-out';
    case 'ink':
      return 'Pen drawing';
    case 'text':
      return mark.text ? `Text: ${mark.text}` : 'Text box (empty)';
    case 'note':
      return mark.text ? `Note: ${mark.text}` : 'Sticky note (empty)';
    case 'image':
      return 'Picture';
  }
}

/** A picture as a PNG no bigger than 2000 pixels a side, the right way up. */
async function asPng(file: File): Promise<{ blob: Blob; aspect: number } | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png'),
    );
    return blob ? { blob, aspect: w / h } : null;
  } catch {
    return null;
  }
}

/** History of the marks, for undo and redo. */
function useHistory() {
  const [state, setState] = useState<{
    past: Placed[][];
    now: Placed[];
    future: Placed[][];
  }>({
    past: [],
    now: [],
    future: [],
  });
  const commit = useCallback((next: Placed[] | ((now: Placed[]) => Placed[])) => {
    setState((s) => {
      const value = typeof next === 'function' ? next(s.now) : next;
      return { past: [...s.past.slice(-199), s.now], now: value, future: [] };
    });
  }, []);
  /** Changes the marks without a step of its own, for a drag in progress. */
  const live = useCallback((next: (now: Placed[]) => Placed[]) => {
    setState((s) => ({ ...s, now: next(s.now) }));
  }, []);
  const undo = useCallback(() => {
    setState((s) =>
      s.past.length === 0
        ? s
        : {
            past: s.past.slice(0, -1),
            now: s.past.at(-1)!,
            future: [s.now, ...s.future],
          },
    );
  }, []);
  /** Makes everything since `start` one step to undo: a drag, or a pause in typing. */
  const checkpoint = useCallback((start: Placed[]) => {
    setState((s) =>
      s.now === start
        ? s
        : { past: [...s.past.slice(-199), start], now: s.now, future: [] },
    );
  }, []);
  const redo = useCallback(() => {
    setState((s) =>
      s.future.length === 0
        ? s
        : { past: [...s.past, s.now], now: s.future[0]!, future: s.future.slice(1) },
    );
  }, []);
  return {
    marks: state.now,
    commit,
    live,
    checkpoint,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  };
}

type Gesture =
  | { kind: 'select-text'; from: Point; to: Point }
  | { kind: 'pen'; points: Point[] }
  | { kind: 'move'; id: number; from: Point; start: Placed[] }
  | { kind: 'resize'; id: number; start: Placed[] }
  | { kind: 'tap'; at: Point };

export const AnnotatePanel: Panel = ({ files, info, busy, run, outcome, done }) => {
  const file = files[0]!;
  const count = info.pages.length;
  const [page, setPage] = useState(0);
  const [tool, setTool] = useState<AnnotateTool>('highlight');
  const [color, setColor] = useState('#ffd400');
  const [width, setWidth] = useState(2.5);
  const [size, setSize] = useState(14);
  const [flatten, setFlatten] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  const [stamp, setStamp] = useState<{ blob: Blob; aspect: number; url: string } | null>(
    null,
  );
  const history = useHistory();
  const { marks, commit, live } = history;
  const nextId = useRef(1);
  const stage = useRef<SVGSVGElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const imagePicker = useRef<HTMLInputElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const activePointer = useRef<number | null>(null);
  const typingFrom = useRef<Placed[] | null>(null);
  const [preview, setPreview] = useState<Gesture | null>(null);

  const size_ = info.pages[page] ?? { width: 595, height: 842, rotation: 0 };
  const W = size_.width;
  const H = size_.height;
  const { urls, error: drawError } = usePageImages(file, PICTURE, [page]);
  const src = urls[0];

  // The words of each page, read once when the page is first shown.
  const [words, setWords] = useState<Record<number, Word[]>>({});
  useEffect(() => {
    if (words[page]) return;
    let live = true;
    void pdfWords(file, [page]).then((answer) => {
      if (!live) return;
      setWords((w) => ({
        ...w,
        [page]: 'words' in answer ? readingOrder(answer.words[0] ?? []) : [],
      }));
    });
    return () => {
      live = false;
    };
  }, [file, page, words]);
  const pageWords = words[page];

  // Pictures of image marks, kept as URLs while the tool is open.
  const made = useRef<string[]>([]);
  const stampUrl = useRef<string | null>(null);
  useEffect(() => {
    const list = made.current;
    return () => {
      for (const url of list) URL.revokeObjectURL(url);
      // The picture waiting to be placed is given back too.
      if (stampUrl.current) URL.revokeObjectURL(stampUrl.current);
    };
  }, []);
  useEffect(() => {
    stampUrl.current = stamp?.url ?? null;
  }, [stamp]);

  // The marks as they were when last saved. A tab with marks added since asks
  // before it is closed, and the screen asks before another PDF replaces them.
  const [savedMarks, setSavedMarks] = useState<Placed[] | null>(null);
  const [sentMarks, setSentMarks] = useState<Placed[] | null>(null);
  const [wasDone, setWasDone] = useState(done);
  if (done !== wasDone) {
    setWasDone(done);
    if (done) setSavedMarks(sentMarks);
  }
  const unsaved = marks.length > 0 && marks !== savedMarks;
  // Counted once per change of marks, not on every pen move: a long PDF would
  // otherwise be walked page by page for each point drawn.
  const marksPerPage = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const placed of marks)
      counts[placed.mark.page] = (counts[placed.mark.page] ?? 0) + 1;
    return counts;
  }, [marks]);
  useEffect(() => {
    setUnsavedMarks(unsaved);
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);
  useEffect(() => () => setUnsavedMarks(false), []);

  const add = useCallback(
    (mark: Mark, select = false) => {
      const id = nextId.current++;
      let url: string | undefined;
      if (mark.kind === 'image') {
        url = URL.createObjectURL(mark.image);
        made.current.push(url);
      }
      commit((now) => [...now, { id, mark, url }]);
      if (select) setSelected(id);
      return id;
    },
    [commit],
  );

  // A picture pasted while a PDF is open becomes the picture to place.
  useEffect(() => {
    async function onImage(event: Event) {
      const image = (event as CustomEvent<File>).detail;
      const png = await asPng(image);
      if (!png) {
        setSaid(`${image.name} could not be opened as a picture.`);
        return;
      }
      setStamp((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return { ...png, url: URL.createObjectURL(png.blob) };
      });
      setTool('image');
      setSaid('Picture ready. Tap the page where it goes.');
    }
    window.addEventListener('recast:annotate-image', onImage);
    return () => window.removeEventListener('recast:annotate-image', onImage);
  }, []);

  const onPage = marks.filter((p) => p.mark.page === page);
  const chosen = marks.find((p) => p.id === selected) ?? null;

  function pointOf(event: { clientX: number; clientY: number }): Point {
    const rect = stage.current!.getBoundingClientRect();
    return {
      x: clamp((event.clientX - rect.left) / rect.width, 0, 1),
      y: clamp((event.clientY - rect.top) / rect.height, 0, 1),
    };
  }

  function hit(p: Point): Placed | undefined {
    const slack = 8 / W;
    return [...onPage]
      .reverse()
      .find((placed) => inside(p, boundsOf(placed.mark, size_), slack));
  }

  /** A text-markup mark from a drag, snapped to words where the page has them. */
  function markupFrom(from: Point, to: Point): Mark | null {
    if (tool !== 'highlight' && tool !== 'underline' && tool !== 'strike') return null;
    const kind = tool;
    if (pageWords && pageWords.length > 0) {
      const { boxes, text } = selectWords(pageWords, from, to, W / H);
      if (boxes.length === 0) return null;
      return { kind, page, color, quads: boxes, text };
    }
    // A page with no text, such as a scan: the box dragged is the mark.
    const box = {
      x: Math.min(from.x, to.x),
      y: Math.min(from.y, to.y),
      w: Math.abs(to.x - from.x),
      h: Math.abs(to.y - from.y),
    };
    if (box.w < 0.01 || box.h < 0.004) return null;
    return { kind, page, color, quads: [box] };
  }

  /** Puts a move or resize back where it began, as if it never happened. */
  function cancelGesture() {
    const g = gesture.current;
    gesture.current = null;
    activePointer.current = null;
    setPreview(null);
    if (g && (g.kind === 'move' || g.kind === 'resize')) live(() => g.start);
  }

  function onPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (tool === 'scroll' || busy) return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    // One finger draws. A second one (a pinch, or a palm beside a stylus)
    // ends the gesture rather than joining it, so no zigzag stroke is added.
    if (gesture.current && activePointer.current !== event.pointerId) {
      cancelGesture();
      return;
    }
    activePointer.current = event.pointerId;
    const p = pointOf(event);
    // Capture keeps a stroke going past the page's edge. A pointer the browser
    // no longer tracks cannot be captured, and the stroke still works without.
    try {
      stage.current?.setPointerCapture(event.pointerId);
    } catch {
      /* drawn without capture */
    }
    const target = (event.target as Element).getAttribute('data-handle');
    if (target && chosen) {
      gesture.current = { kind: 'resize', id: chosen.id, start: marks };
      return;
    }
    if (tool === 'select') {
      const found = hit(p);
      setSelected(found?.id ?? null);
      if (found) gesture.current = { kind: 'move', id: found.id, from: p, start: marks };
      return;
    }
    if (tool === 'pen') {
      gesture.current = { kind: 'pen', points: [p] };
    } else if (tool === 'text' || tool === 'note' || tool === 'image') {
      gesture.current = { kind: 'tap', at: p };
    } else {
      gesture.current = { kind: 'select-text', from: p, to: p };
    }
    setPreview(gesture.current);
  }

  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    const g = gesture.current;
    if (!g || event.pointerId !== activePointer.current) return;
    const p = pointOf(event);
    if (g.kind === 'pen') {
      const last = g.points.at(-1)!;
      if (Math.hypot((p.x - last.x) * W, (p.y - last.y) * H) >= 1.2) {
        g.points = [...g.points, p];
        setPreview({ ...g });
      }
    } else if (g.kind === 'select-text') {
      g.to = p;
      setPreview({ ...g });
    } else if (g.kind === 'move') {
      const dx = p.x - g.from.x;
      const dy = p.y - g.from.y;
      live(() =>
        g.start.map((placed) =>
          placed.id === g.id ? { ...placed, mark: moved(placed.mark, dx, dy) } : placed,
        ),
      );
    } else if (g.kind === 'resize') {
      live(() =>
        g.start.map((placed) => {
          if (placed.id !== g.id) return placed;
          const mark = placed.mark;
          if (mark.kind !== 'text' && mark.kind !== 'image') return placed;
          if (mark.kind === 'image') {
            // The width is capped where the height would leave the page, so a
            // picture keeps its shape at the bottom edge instead of stretching.
            const ratio = mark.box.h / mark.box.w;
            const w = clamp(
              p.x - mark.box.x,
              Math.max(0.03, 0.02 / ratio),
              Math.min(1 - mark.box.x, (1 - mark.box.y) / ratio),
            );
            return {
              ...placed,
              mark: { ...mark, box: { ...mark.box, w, h: ratio * w } },
            };
          }
          const w = clamp(p.x - mark.box.x, 0.03, 1 - mark.box.x);
          const h = clamp(p.y - mark.box.y, 0.02, 1 - mark.box.y);
          return { ...placed, mark: { ...mark, box: { ...mark.box, w, h } } };
        }),
      );
    }
  }

  function onPointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.pointerId !== activePointer.current) return;
    activePointer.current = null;
    const g = gesture.current;
    gesture.current = null;
    setPreview(null);
    if (!g) return;
    const p = pointOf(event);
    if (g.kind === 'pen') {
      add({ kind: 'ink', page, color, width, paths: [g.points] });
      setSaid('Drawing added.');
    } else if (g.kind === 'select-text') {
      const mark = markupFrom(g.from, p);
      if (mark) {
        add(mark);
        setSaid(`${describe(mark)} added.`);
      }
    } else if (g.kind === 'tap') {
      place(g.at);
    } else if (g.kind === 'move' || g.kind === 'resize') {
      // The drag becomes one step to undo, from where it started.
      history.checkpoint(g.start);
    }
  }

  function place(at: Point) {
    if (tool === 'text') {
      const h = Math.min(0.5, (size * 1.2 * 2 + 6) / H);
      const box = { x: clamp(at.x, 0, 0.6), y: clamp(at.y, 0, 1 - h), w: 0.4, h };
      add(
        {
          kind: 'text',
          page,
          color: color === '#ffd400' ? '#1f1f1f' : color,
          size,
          box,
          text: '',
        },
        true,
      );
      setSaid('Text box added. Type in the box under the page.');
      setTimeout(() => editor.current?.focus(), 0);
    } else if (tool === 'note') {
      add(
        {
          kind: 'note',
          page,
          color,
          at: { x: clamp(at.x, 0, 0.96), y: clamp(at.y, 0, 0.96) },
          text: '',
        },
        true,
      );
      setSaid('Sticky note added. Write it in the box under the page.');
      setTimeout(() => editor.current?.focus(), 0);
    } else if (tool === 'image') {
      if (!stamp) {
        imagePicker.current?.click();
        return;
      }
      // A tall picture is made narrower rather than squashed to fit the page.
      let w = 0.25;
      let h = (w * W) / stamp.aspect / H;
      if (h > 0.9) {
        h = 0.9;
        w = (h * H * stamp.aspect) / W;
      }
      h = Math.max(0.02, h);
      add(
        {
          kind: 'image',
          page,
          box: {
            x: clamp(at.x - w / 2, 0, 1 - w),
            y: clamp(at.y - h / 2, 0, 1 - h),
            w,
            h,
          },
          image: stamp.blob,
        },
        true,
      );
      setTool('select');
      setSaid('Picture placed. Drag it to move it, or drag its corner to size it.');
    }
  }

  function remove(id: number) {
    commit((now) => now.filter((p) => p.id !== id));
    if (selected === id) setSelected(null);
    setSaid('Mark removed.');
  }

  function edit(id: number, text: string) {
    // Typing is one step to undo per pause, not per letter.
    live((now) =>
      now.map((p) =>
        p.id === id && (p.mark.kind === 'text' || p.mark.kind === 'note')
          ? { ...p, mark: { ...p.mark, text } }
          : p,
      ),
    );
  }

  function onKey(event: ReactKeyboardEvent<HTMLElement>) {
    const typing = (event.target as HTMLElement).closest('textarea, input, select');
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === 'z' && !typing) {
      event.preventDefault();
      if (event.shiftKey) history.redo();
      else history.undo();
      return;
    }
    if (mod && event.key.toLowerCase() === 'y' && !typing) {
      event.preventDefault();
      history.redo();
      return;
    }
    if (typing) return;
    // Arrow keys inside a toolbar choose a tool, a colour or a size; they never
    // also move the chosen mark.
    if (
      event.defaultPrevented ||
      (event.target as HTMLElement).closest('[role="radiogroup"], [role="radio"]')
    )
      return;
    if ((event.key === 'Delete' || event.key === 'Backspace') && chosen) {
      event.preventDefault();
      remove(chosen.id);
    } else if (event.key === 'Escape') {
      setSelected(null);
    } else if (chosen && event.key.startsWith('Arrow')) {
      event.preventDefault();
      const step = event.shiftKey ? 0.05 : 0.01;
      const dx =
        event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
      commit((now) =>
        now.map((p) => (p.id === chosen.id ? { ...p, mark: moved(p.mark, dx, dy) } : p)),
      );
    } else if (event.key === 'Enter' && event.target === stage.current) {
      // The keyboard's way to place: in the middle of the page.
      event.preventDefault();
      if (tool === 'text' || tool === 'note' || tool === 'image')
        place({ x: 0.3, y: 0.45 });
    }
  }

  function save() {
    const list = marks.map((p) => p.mark);
    const empty = list.find(
      (m) => (m.kind === 'text' || m.kind === 'note') && !m.text.trim(),
    );
    if (empty) {
      setSaid('');
      setPage(empty.page);
      setSelected(marks.find((p) => p.mark === empty)?.id ?? null);
      setSaid(
        `A ${empty.kind === 'note' ? 'sticky note' : 'text box'} on page ${empty.page + 1} is empty. Write in it or remove it.`,
      );
      return;
    }
    setSentMarks(marks);
    run({ tool: 'annotate', file, marks: list, flatten });
  }

  const draft =
    preview?.kind === 'select-text' ? markupFrom(preview.from, preview.to) : null;
  const canPlace = tool === 'text' || tool === 'note' || tool === 'image';

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px] lg:items-start" onKeyDown={onKey}>
      <section aria-label="Page to mark" className="min-w-0">
        <div className="sticky top-0 z-10 -mx-1 space-y-2 bg-canvas px-1 pb-3 pt-1">
          <Segmented
            label="Tool"
            value={tool}
            options={TOOLS}
            onChange={(t) => {
              // The picture is chosen with its own button or a tap on the page;
              // arrowing through the tools must not open a file chooser.
              setTool(t);
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={TOOL}
              disabled={!history.canUndo || busy}
              onClick={history.undo}
            >
              Undo
            </button>
            <button
              type="button"
              className={TOOL}
              disabled={!history.canRedo || busy}
              onClick={history.redo}
            >
              Redo
            </button>
            <p className={HINT}>{HOW[tool]}</p>
          </div>
        </div>
        <input
          ref={imagePicker}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/avif,.png,.jpg,.jpeg,.webp,.gif,.avif"
          hidden
          aria-hidden="true"
          tabIndex={-1}
          data-testid="stamp-picker"
          onChange={async (event) => {
            const picked = event.target.files?.[0];
            event.target.value = '';
            if (!picked) return;
            const png = await asPng(picked);
            if (!png) {
              setSaid(`${picked.name} could not be opened as a picture.`);
              return;
            }
            setStamp((old) => {
              if (old) URL.revokeObjectURL(old.url);
              return { ...png, url: URL.createObjectURL(png.blob) };
            });
            setTool('image');
            setSaid('Picture ready. Tap the page where it goes.');
          }}
        />
        <Pager
          page={page}
          count={count}
          onPage={(p) => {
            setPage(p);
            setSelected(null);
          }}
          marks={marksPerPage}
        />
        <div
          className="relative overflow-hidden rounded-control border border-separator bg-white"
          style={{ aspectRatio: `${W} / ${H}` }}
        >
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={src}
              alt={`Page ${page + 1}`}
              className="absolute inset-0 h-full w-full select-none"
              draggable={false}
            />
          ) : (
            <p className={`${HINT} absolute inset-0 grid place-items-center`}>
              {drawError
                ? `Page ${page + 1} could not be drawn. Your marks are safe; try another page.`
                : `Drawing page ${page + 1}…`}
            </p>
          )}
          <svg
            ref={stage}
            viewBox={`0 0 ${W} ${H}`}
            className="absolute inset-0 h-full w-full focus-visible:outline-2 focus-visible:outline-offset-[-2px]"
            style={{
              touchAction: tool === 'scroll' ? 'pan-x pan-y pinch-zoom' : 'none',
              cursor:
                tool === 'scroll' ? 'auto' : tool === 'select' ? 'default' : 'crosshair',
            }}
            role="application"
            tabIndex={0}
            aria-label={`Page ${page + 1} of ${count}, ${onPage.length === 1 ? 'one mark' : `${onPage.length} marks`}.${canPlace ? ' Press Enter to place in the middle.' : ''}`}
            data-testid="annotate-stage"
            data-words={pageWords ? 'ready' : 'reading'}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={(event) => {
              if (event.pointerId === activePointer.current) cancelGesture();
            }}
          >
            {onPage.map((placed) => (
              <MarkShape
                key={placed.id}
                placed={placed}
                W={W}
                H={H}
                url={placed.url ?? ''}
              />
            ))}
            {draft ? (
              <MarkShape placed={{ id: -1, mark: draft }} W={W} H={H} url="" />
            ) : null}
            {preview?.kind === 'pen' ? (
              <polyline
                points={preview.points.map((p) => `${p.x * W},${p.y * H}`).join(' ')}
                fill="none"
                stroke={color}
                strokeWidth={width}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}
            {chosen && chosen.mark.page === page ? (
              <Selection placed={chosen} W={W} H={H} size={size_} />
            ) : null}
          </svg>
        </div>
        <p role="status" aria-live="polite" className={`${HINT} mt-2 min-h-5`}>
          {said}
        </p>
      </section>

      <aside aria-label="Settings" className={PANEL}>
        {tool !== 'image' && tool !== 'scroll' && tool !== 'select' ? (
          <div>
            <p className="text-[13px] font-semibold text-secondary">Colour</p>
            <div
              role="radiogroup"
              aria-label="Colour"
              className="mt-1.5 flex flex-wrap items-center gap-2"
            >
              {COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  role="radio"
                  aria-checked={color === c.value}
                  aria-label={c.label}
                  title={c.label}
                  onClick={() => setColor(c.value)}
                  className={`recast-motion h-9 w-9 rounded-full border-2 ${color === c.value ? 'border-plum' : 'border-control'}`}
                  style={{ background: c.value }}
                />
              ))}
              <label className="flex items-center gap-2 text-[14px] text-label">
                <input
                  type="color"
                  value={color}
                  aria-label="Another colour"
                  className="h-9 w-11 cursor-pointer rounded-control border border-control bg-canvas"
                  onChange={(event) => setColor(event.target.value)}
                />
                Other
              </label>
            </div>
          </div>
        ) : null}
        {tool === 'pen' ? (
          <Segmented
            label="Thickness"
            value={width}
            options={WIDTHS}
            onChange={setWidth}
          />
        ) : null}
        {tool === 'text' || chosen?.mark.kind === 'text' ? (
          <Segmented
            label="Text size"
            value={chosen?.mark.kind === 'text' ? chosen.mark.size : size}
            options={SIZES}
            onChange={(v) => {
              setSize(v);
              if (chosen?.mark.kind === 'text') {
                commit((now) =>
                  now.map((p) =>
                    p.id === chosen.id && p.mark.kind === 'text'
                      ? { ...p, mark: { ...p.mark, size: v } }
                      : p,
                  ),
                );
              }
            }}
          />
        ) : null}
        {tool === 'image' && stamp ? (
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={stamp.url}
              alt="The picture to place"
              className="h-12 w-12 rounded-control border border-separator object-contain"
            />
            <button
              type="button"
              className={TOOL}
              onClick={() => imagePicker.current?.click()}
            >
              Choose another picture
            </button>
          </div>
        ) : null}

        {chosen && (chosen.mark.kind === 'text' || chosen.mark.kind === 'note') ? (
          <Field
            label={chosen.mark.kind === 'note' ? 'Sticky note' : 'Text box'}
            hint={
              chosen.mark.kind === 'note'
                ? 'Any language. Readers show it when the note is opened.'
                : 'Western European letters, numbers and punctuation.'
            }
          >
            {(props) => (
              <textarea
                {...props}
                ref={editor}
                rows={4}
                className={`${INPUT} h-auto py-2`}
                value={
                  chosen.mark.kind === 'text' || chosen.mark.kind === 'note'
                    ? chosen.mark.text
                    : ''
                }
                onChange={(event) => edit(chosen.id, event.target.value)}
                onFocus={() => {
                  typingFrom.current = marks;
                }}
                onBlur={() => {
                  if (typingFrom.current) history.checkpoint(typingFrom.current);
                  typingFrom.current = null;
                }}
              />
            )}
          </Field>
        ) : null}

        <div>
          <p className="text-[13px] font-semibold text-secondary">
            Marks on page {page + 1}
          </p>
          {onPage.length === 0 ? (
            <p className={`${HINT} mt-1`}>None yet.</p>
          ) : (
            <ul className="mt-1.5 space-y-1.5">
              {onPage.map((placed) => (
                <li key={placed.id} className="flex items-center gap-2">
                  <button
                    type="button"
                    className={`recast-motion min-h-9 min-w-0 flex-1 truncate rounded-control px-2 text-left text-[14px] ${selected === placed.id ? 'bg-fill font-semibold text-label' : 'text-label hover:bg-fill'}`}
                    aria-pressed={selected === placed.id}
                    onClick={() => setSelected(placed.id === selected ? null : placed.id)}
                  >
                    {describe(placed.mark)}
                  </button>
                  <button
                    type="button"
                    className={TOOL}
                    aria-label={`Remove ${describe(placed.mark)}`}
                    onClick={() => remove(placed.id)}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          {chosen && DOUBLE.test(chosen.mark.kind) ? (
            <p className={`${HINT} mt-2`}>
              Arrow keys move the chosen mark; Shift moves it further.
            </p>
          ) : null}
        </div>

        <Check
          label="Lock the marks into the pages"
          checked={flatten}
          onChange={setFlatten}
          disabled={busy}
        />
        {flatten ? (
          <Note>
            Locked marks cannot be moved or removed later in any reader. Sticky notes stay
            notes.
          </Note>
        ) : (
          <p className={HINT}>
            Saved as real annotations: other PDF readers can show, edit and remove them.
          </p>
        )}
        <button
          type="button"
          className={`${PRIMARY} w-full`}
          disabled={busy || marks.length === 0}
          onClick={save}
        >
          {marks.length === 0
            ? 'Save the marked PDF'
            : `Save with ${marks.length === 1 ? 'one mark' : `${marks.length} marks`}`}
        </button>
        {outcome}
      </aside>
    </div>
  );
};

/** One mark, drawn in page points over the page's picture. */
function MarkShape({
  placed,
  W,
  H,
  url,
}: {
  placed: Placed;
  W: number;
  H: number;
  url: string;
}) {
  const { mark } = placed;
  switch (mark.kind) {
    case 'highlight':
      return (
        <g style={{ mixBlendMode: 'multiply' }} data-mark="highlight">
          {mark.quads.map((q, i) => (
            <rect
              key={i}
              x={q.x * W}
              y={q.y * H}
              width={q.w * W}
              height={q.h * H}
              fill={mark.color}
              opacity={0.45}
            />
          ))}
        </g>
      );
    case 'underline':
    case 'strike':
      return (
        <g data-mark={mark.kind}>
          {mark.quads.map((q, i) => {
            const y = (q.y + q.h * (mark.kind === 'underline' ? 0.93 : 0.55)) * H;
            return (
              <line
                key={i}
                x1={q.x * W}
                x2={(q.x + q.w) * W}
                y1={y}
                y2={y}
                stroke={mark.color}
                strokeWidth={Math.max(0.5, (q.h * H) / 14)}
              />
            );
          })}
        </g>
      );
    case 'ink':
      return (
        <g data-mark="ink">
          {mark.paths.map((path, i) =>
            path.length === 1 ? (
              <circle
                key={i}
                cx={path[0]!.x * W}
                cy={path[0]!.y * H}
                r={mark.width / 2}
                fill={mark.color}
              />
            ) : (
              <polyline
                key={i}
                points={path.map((p) => `${p.x * W},${p.y * H}`).join(' ')}
                fill="none"
                stroke={mark.color}
                strokeWidth={mark.width}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ),
          )}
        </g>
      );
    case 'text':
      return (
        <foreignObject
          x={mark.box.x * W}
          y={mark.box.y * H}
          width={mark.box.w * W}
          height={mark.box.h * H}
          data-mark="text"
        >
          <div
            style={{
              fontFamily: 'Helvetica, Arial, sans-serif',
              fontSize: `${mark.size}px`,
              lineHeight: 1.2,
              color: mark.color,
              padding: '2px',
              whiteSpace: 'pre-wrap',
              overflowWrap: 'break-word',
              height: '100%',
              overflow: 'hidden',
              outline: mark.text ? 'none' : '1px dashed currentColor',
            }}
          >
            {mark.text}
          </div>
        </foreignObject>
      );
    case 'note': {
      const x = mark.at.x * W;
      const y = mark.at.y * H;
      return (
        <g data-mark="note" transform={`translate(${x} ${y})`}>
          <path
            d="M0.5 0.5 H19.5 V14 L14 19.5 H0.5 Z"
            fill={mark.color}
            stroke="#404040"
            strokeWidth={0.75}
          />
          <path d="M4 6 H16 M4 10 H16 M4 14 H11" stroke="#404040" strokeWidth={1} />
        </g>
      );
    }
    case 'image':
      return (
        <image
          data-mark="image"
          href={url}
          x={mark.box.x * W}
          y={mark.box.y * H}
          width={mark.box.w * W}
          height={mark.box.h * H}
          preserveAspectRatio="none"
        />
      );
  }
}

/** The outline of the chosen mark, with a corner to size boxes by. */
function Selection({
  placed,
  W,
  H,
  size,
}: {
  placed: Placed;
  W: number;
  H: number;
  size: { width: number; height: number };
}) {
  const b = boundsOf(placed.mark, size);
  const handle = placed.mark.kind === 'text' || placed.mark.kind === 'image';
  const r = Math.max(W, H) / 60;
  return (
    <g pointerEvents={handle ? 'auto' : 'none'}>
      <rect
        x={b.x * W - 2}
        y={b.y * H - 2}
        width={b.w * W + 4}
        height={b.h * H + 4}
        fill="none"
        stroke="var(--plum)"
        strokeWidth={Math.max(W, H) / 400}
        strokeDasharray={`${r / 1.5} ${r / 2.5}`}
        pointerEvents="none"
      />
      {handle ? (
        <circle
          data-handle="resize"
          cx={(b.x + b.w) * W}
          cy={(b.y + b.h) * H}
          r={r}
          fill="var(--plum)"
          stroke="#ffffff"
          strokeWidth={r / 4}
          style={{ cursor: 'nwse-resize' }}
        />
      ) : null}
    </g>
  );
}
