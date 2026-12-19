'use client';

import PasteHint from '@/components/PasteHint';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Breadcrumb from '@/components/Breadcrumb';
import FormatIcon from '@/components/FormatIcon';
import JobWarnings from '@/components/JobWarnings';
import CropStage from '@/components/images/CropStage';
import Segmented from '@/components/images/Segmented';
import {
  BUTTON,
  Check,
  Field,
  HINT,
  INPUT,
  Note,
  PRIMARY,
  TOOL,
  plural,
  readable,
} from '@/components/pdf/ui';
import { Split } from '@/components/pdf/common';
import { capacity, photoCaution } from '@/lib/files/capacity';
import { downloadBlob, zipFiles } from '@/lib/files/download';
import { IMAGE_ACCEPT, IMAGE_KIND_LABEL, detectImage } from '@/lib/images/detect';
import { inTurn } from '@/lib/images/inTurn';
import { ASPECTS, fitAspect, orientedRatio, type AspectId } from '@/lib/images/geometry';
import {
  IMAGE_MAX_BYTES,
  MAX_SIDE,
  OUTPUT_LABEL,
  outputKind,
  pixelLimit,
  readSide,
  saving,
  type ImageEditRequest,
  type ImageEditResult,
  type ImageToolSlug,
  type OutputKind,
  type Resize,
  type Target,
} from '@/lib/images/tools';
import {
  FULL,
  NO_EDIT,
  type ImageKind,
  type QuarterTurn,
  type Rect,
} from '@/lib/images/types';
import { editImage } from '@/lib/jobs/runner';
import { remember } from '@/lib/recent';
import { imageTool, workspace } from '@/lib/workspaces';
import { useHandOff } from '@/lib/handoff';
import { usePastedFiles } from '@/lib/paste';

/** One picture in the batch. */
interface Item {
  id: string;
  file: File;
  kind: ImageKind;
  /** An object URL for this tab only. */
  src: string;
  /** As the browser shows it, after its EXIF turn. */
  width: number;
  height: number;
  /** Crop only: this picture's own crop, in fractions of it. */
  crop: Rect;
  state: 'ready' | 'working' | 'done' | 'failed';
  result?: ImageEditResult;
  error?: string;
}

export interface Settings {
  /** Convert: what every picture becomes. */
  convertTo: OutputKind;
  /** Compress: keep each kind, or move them all to one. */
  compressTo: Target;
  /** 10 to 100. */
  quality: number;
  resizeMode: Resize['mode'];
  percent: number;
  width: string;
  height: string;
  noEnlarge: boolean;
  /** Compress: the longest side allowed, 0 for no limit. */
  longSide: number;
  aspect: AspectId;
  turns: QuarterTurn;
  flipH: boolean;
  flipV: boolean;
}

export const DEFAULTS: Settings = {
  convertTo: 'jpg',
  compressTo: 'same',
  quality: 80,
  resizeMode: 'percent',
  percent: 50,
  width: '',
  height: '',
  noEnlarge: true,
  longSide: 0,
  aspect: 'square',
  turns: 1,
  flipH: false,
  flipV: false,
};

/** The quality a picture is saved at when the tool is not about quality. */
const KEEP_QUALITY = 0.92;

const PERCENTS = [25, 50, 75] as const;
const LONG_SIDES = [0, 3840, 2048, 1600, 1280] as const;

let itemCounter = 0;
const nextId = () => `image-${itemCounter++}`;

const accent = workspace('images')!.accent;

let webpAnswer: boolean | undefined;

/** True when this browser can write WebP. Safari writes PNG instead, without a word. */
function writesWebp(): boolean {
  if (webpAnswer === undefined) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      webpAnswer = canvas.toDataURL('image/webp').startsWith('data:image/webp');
    } catch {
      webpAnswer = false;
    }
  }
  return webpAnswer;
}

const never = () => () => {};

/** Loads a picture the way the page will show it, or says why it can't. */
async function load(
  file: File,
  crop: (w: number, h: number) => Rect,
): Promise<Item | string> {
  if (file.size === 0) return `${file.name} is empty.`;
  if (file.size > IMAGE_MAX_BYTES) {
    return `${file.name} is ${Math.round(file.size / 1024 / 1024)} MB. Recast works in memory and stops at ${IMAGE_MAX_BYTES / 1024 / 1024 / 1024} GB for a picture.`;
  }
  const kind = await detectImage(file);
  if (!kind) {
    return `${file.name} is not a picture these tools can open. They take JPEG, PNG, WebP, GIF and AVIF, and HEIC in Safari.`;
  }
  const src = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    return {
      id: nextId(),
      file,
      kind,
      src,
      width,
      height,
      crop: crop(width, height),
      state: 'ready',
    };
  } catch {
    URL.revokeObjectURL(src);
    return kind === 'heic'
      ? `Recast could not open ${file.name}. This browser does not read HEIC photos; Safari does, or the photo can be saved as JPEG first.`
      : kind === 'avif'
        ? `Recast could not open ${file.name}. Either this browser does not read AVIF pictures, or the file is damaged. Current Chrome, Edge, Firefox and Safari read AVIF.`
        : `Recast could not open ${file.name}. The ${IMAGE_KIND_LABEL[kind]} file is damaged past the point where any of it can be read.`;
  }
}

/**
 * The picture as this page's image decoder shows it, which for a damaged file
 * is often the part before the damage. Undefined when it shows nothing.
 */
async function readWhatShows(src: string): Promise<ImageBitmap | undefined> {
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    // Chrome will not make a bitmap straight from a picture it could only
    // partly decode, but it draws what it has, so the bitmap is made from that.
    const canvas = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
    const context = canvas.getContext('2d');
    if (!context) return undefined;
    context.drawImage(img, 0, 0);
    return await createImageBitmap(canvas);
  } catch {
    return undefined;
  }
}

/** The centred crop of a shape on a picture of this size. */
function cropFor(aspect: AspectId, width: number, height: number): Rect {
  const preset = ASPECTS.find((a) => a.id === aspect);
  if (!preset?.ratio) return FULL;
  return fitAspect(orientedRatio(preset.ratio, width, height), width, height);
}

function ratioFor(aspect: AspectId, width: number, height: number): number | null {
  const preset = ASPECTS.find((a) => a.id === aspect);
  return preset?.ratio ? orientedRatio(preset.ratio, width, height) : null;
}

/** The resize the settings ask for, or a sentence on what is wrong with them. */
export function resizeOf(s: Settings): Resize | string {
  if (s.resizeMode === 'percent') return { mode: 'percent', percent: s.percent };
  const width = s.width.trim() ? readSide(s.width) : undefined;
  const height = s.height.trim() ? readSide(s.height) : undefined;
  if ((s.width.trim() && !width) || (s.height.trim() && !height)) {
    return `Sizes are pixels, from 1 to ${MAX_SIDE}.`;
  }
  if (s.resizeMode === 'fit') {
    if (!width && !height) return 'Type a width, a height, or both.';
    return { mode: 'fit', width, height };
  }
  if (!width || !height) return 'An exact size needs both a width and a height.';
  return { mode: 'exact', width, height };
}

/** What the worker is asked to do to one picture, or a sentence on what is missing. */
export function requestFor(
  slug: ImageToolSlug,
  s: Settings,
  item: Pick<Item, 'file' | 'kind' | 'crop'>,
): ImageEditRequest | string {
  const base = { file: item.file, kind: item.kind };
  switch (slug) {
    case 'convert':
      return { ...base, target: s.convertTo, quality: s.quality / 100 };
    case 'resize': {
      const resize = resizeOf(s);
      if (typeof resize === 'string') return resize;
      return {
        ...base,
        target: 'same',
        quality: KEEP_QUALITY,
        resize,
        noEnlarge: s.noEnlarge,
      };
    }
    case 'compress':
      return {
        ...base,
        target: s.compressTo,
        quality: s.quality / 100,
        resize: s.longSide
          ? { mode: 'fit', width: s.longSide, height: s.longSide }
          : undefined,
        keepSmaller: true,
      };
    case 'crop':
      return {
        ...base,
        target: 'same',
        quality: KEEP_QUALITY,
        edit: { ...NO_EDIT, crop: item.crop },
      };
    case 'rotate':
      return {
        ...base,
        target: 'same',
        quality: KEEP_QUALITY,
        edit: { ...NO_EDIT, turns: s.turns, flipH: s.flipH, flipV: s.flipV },
      };
  }
}

const VERB: Record<ImageToolSlug, string> = {
  convert: 'Convert',
  resize: 'Resize',
  compress: 'Compress',
  crop: 'Crop',
  rotate: 'Rotate',
};

const DOING: Record<ImageToolSlug, string> = {
  convert: 'Converting',
  resize: 'Resizing',
  compress: 'Compressing',
  crop: 'Cropping',
  rotate: 'Rotating',
};

/** The thumbnail shows a turn and flips before they are made. */
function preview(slug: ImageToolSlug, s: Settings): string | undefined {
  if (slug !== 'rotate') return undefined;
  return `rotate(${s.turns * 90}deg) scale(${s.flipH ? -1 : 1}, ${s.flipV ? -1 : 1})`;
}

/**
 * One of the Images workspace's batch tools: many pictures in, each through the
 * same settings, one at a time in the worker, each with its own outcome.
 */
export default function ImageToolScreen({ slug }: { slug: ImageToolSlug }) {
  const tool = imageTool(slug)!;
  const picker = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [notices, setNotices] = useState<string[]>([]);
  const [dropping, setDropping] = useState(false);
  const [running, setRunning] = useState(false);
  const [adjusting, setAdjusting] = useState<string>();
  // The page is written at build time, where WebP is offered; the browser decides after.
  const webp = useSyncExternalStore(never, writesWebp, () => true);
  const itemsRef = useRef(items);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    remember(tool);
  }, [tool]);

  // Object URLs belong to this page; they go when it does.
  useEffect(
    () => () => {
      for (const item of itemsRef.current) URL.revokeObjectURL(item.src);
    },
    [],
  );

  /** A finished result no longer matches changed settings, so it goes back to ready. */
  function stale(item: Item): Item {
    return item.state === 'working'
      ? item
      : { ...item, state: 'ready', result: undefined, error: undefined };
  }

  function change(patch: Partial<Settings>) {
    setSettings((s) => ({ ...s, ...patch }));
    setItems((list) => list.map(stale));
  }

  function chooseAspect(aspect: AspectId) {
    setSettings((s) => ({ ...s, aspect }));
    setItems((list) =>
      list.map((item) => ({
        ...stale(item),
        crop: cropFor(aspect, item.width, item.height),
      })),
    );
  }

  // Files opened with Recast, or shared to it, arrive here.
  useHandOff(add);
  usePastedFiles(add);

  async function add(incoming: File[]) {
    const loaded = await inTurn(incoming, (file) =>
      load(file, (w, h) => cropFor(settings.aspect, w, h)),
    );
    setNotices(loaded.filter((x): x is string => typeof x === 'string'));
    const fresh = loaded.filter((x): x is Item => typeof x !== 'string');
    if (fresh.length > 0) setItems((list) => [...list, ...fresh]);
  }

  function patch(id: string, update: Partial<Item>) {
    setItems((list) =>
      list.map((item) => (item.id === id ? { ...item, ...update } : item)),
    );
  }

  async function runOne(item: Item) {
    const asked = requestFor(slug, settings, item);
    if (typeof asked === 'string') return;
    const request: ImageEditRequest = {
      ...asked,
      maxPixels: pixelLimit(item.width * item.height, capacity().budget),
    };
    patch(item.id, { state: 'working', error: undefined, result: undefined });
    let answer = await editImage(request);
    if ('error' in answer && answer.unreadable) {
      // The worker's decoder gives up on a file that ends early or has a bad
      // patch; the page's own decoder showed it, so what it read is sent instead.
      const pixels = await readWhatShows(item.src);
      if (pixels) {
        try {
          answer = await editImage({ ...request, pixels });
        } finally {
          pixels.close();
        }
      }
    }
    if ('error' in answer) patch(item.id, { state: 'failed', error: answer.error });
    else patch(item.id, { state: 'done', result: answer.result });
  }

  async function runAll() {
    setRunning(true);
    setAdjusting(undefined);
    // Read from the ref each time round, so a row removed mid-batch is skipped.
    for (const { id } of items) {
      const item = itemsRef.current.find((i) => i.id === id);
      if (item && item.state !== 'done') await runOne(item);
    }
    setRunning(false);
  }

  function remove(id: string) {
    const item = items.find((i) => i.id === id);
    if (item) URL.revokeObjectURL(item.src);
    if (adjusting === id) setAdjusting(undefined);
    setItems((list) => list.filter((i) => i.id !== id));
  }

  function startOver() {
    for (const item of items) URL.revokeObjectURL(item.src);
    setItems([]);
    setNotices([]);
    setAdjusting(undefined);
  }

  const problem = items[0] ? requestFor(slug, settings, items[0]) : undefined;
  const invalid = typeof problem === 'string' ? problem : undefined;
  const done = items.filter((i) => i.state === 'done' && i.result);
  const failed = items.filter((i) => i.state === 'failed');
  const waiting = items.filter((i) => i.state !== 'done');
  const working = items.findIndex((i) => i.state === 'working');
  const before = done.reduce((sum, i) => sum + i.result!.before, 0);
  const after = done.reduce((sum, i) => sum + i.result!.after, 0);
  const smaller = saving(before, after);
  const caution = photoCaution(
    items.map((i) => ({ width: i.width, height: i.height, bytes: i.file.size })),
    undefined,
    'running fewer pictures at a time',
    `${DOING[slug]} these pictures`,
  );
  const target =
    slug === 'convert'
      ? settings.convertTo
      : slug === 'compress'
        ? settings.compressTo
        : 'same';
  const adjusted = items.find((i) => i.id === adjusting);

  return (
    <div
      className="mx-auto max-w-6xl px-4 py-8 sm:px-10"
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDropping(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDropping(false);
        if (!running) void add(Array.from(event.dataTransfer.files));
      }}
    >
      <input
        ref={picker}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          void add(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
      <Breadcrumb trail={[{ name: 'Images', href: '/w/images/' }, { name: tool.name }]} />

      <div className="mt-4 flex items-center gap-3">
        <FormatIcon format="img" size={36} />
        <div>
          <h1 className="text-title text-label">{tool.name}</h1>
          <p className={`text-[14px] ${accent.text}`}>{tool.blurb}</p>
        </div>
      </div>

      {notices.length > 0 ? (
        <ul role="status" className="mt-4 space-y-1">
          {notices.map((notice) => (
            <li key={notice} className="text-[15px] text-label">
              {notice}
            </li>
          ))}
        </ul>
      ) : null}

      {items.length === 0 ? (
        <section
          aria-label="Add pictures"
          className={[
            'recast-motion mt-6 flex flex-col items-center rounded-control border-2 border-dashed px-6 py-14 text-center',
            dropping ? 'border-accent-images bg-fill' : 'border-control',
          ].join(' ')}
        >
          <p className="text-[19px] font-semibold text-label">Drop pictures here</p>
          <p className="mt-2 max-w-[460px] text-[15px] text-secondary">
            As many as you like, all done the same way. JPEG, PNG, WebP, GIF and AVIF
            everywhere; HEIC in Safari. They are read in this tab and never uploaded.
          </p>
          <PasteHint />
          <div className="mt-6">
            <button
              type="button"
              className={PRIMARY}
              onClick={() => picker.current?.click()}
            >
              Choose pictures
            </button>
          </div>
        </section>
      ) : (
        <div className="mt-6">
          <Split
            label="Pictures"
            main={
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <p className="text-[15px] text-secondary">
                    {plural(items.length, 'picture')},{' '}
                    {readable(items.reduce((sum, i) => sum + i.file.size, 0))}
                  </p>
                  <button
                    type="button"
                    className="recast-motion text-[14px] font-semibold text-plum-text underline-offset-4 hover:underline disabled:opacity-50"
                    disabled={running}
                    onClick={() => picker.current?.click()}
                  >
                    Add more
                  </button>
                  <button
                    type="button"
                    className="recast-motion text-[14px] font-semibold text-plum-text underline-offset-4 hover:underline disabled:opacity-50"
                    disabled={running}
                    onClick={startOver}
                  >
                    Start over
                  </button>
                </div>

                {slug === 'crop' && adjusted ? (
                  <div className="rounded-card border border-separator bg-surface p-4 shadow-card">
                    <p className="mb-3 text-[15px] font-semibold text-label">
                      Crop of {adjusted.file.name}
                    </p>
                    <CropStage
                      src={adjusted.src}
                      width={adjusted.width}
                      height={adjusted.height}
                      edit={{ ...NO_EDIT, crop: adjusted.crop }}
                      ratio={ratioFor(settings.aspect, adjusted.width, adjusted.height)}
                      onCrop={(crop) => patch(adjusted.id, { ...stale(adjusted), crop })}
                      label={`Crop of ${adjusted.file.name}. Arrow keys move it; Shift moves further.`}
                    />
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={TOOL}
                        onClick={() => setAdjusting(undefined)}
                      >
                        Done
                      </button>
                      <button
                        type="button"
                        className={TOOL}
                        onClick={() =>
                          patch(adjusted.id, {
                            ...stale(adjusted),
                            crop: cropFor(
                              settings.aspect,
                              adjusted.width,
                              adjusted.height,
                            ),
                          })
                        }
                      >
                        Centre it again
                      </button>
                    </div>
                  </div>
                ) : null}

                <ul aria-label="Pictures in this batch" className="space-y-2">
                  {items.map((item) => (
                    <Row
                      key={item.id}
                      item={item}
                      slug={slug}
                      transform={preview(slug, settings)}
                      becomes={outputKind(item.kind, target)}
                      busy={running}
                      adjusting={adjusting === item.id}
                      onAdjust={() =>
                        setAdjusting(adjusting === item.id ? undefined : item.id)
                      }
                      onRetry={() => void runOne(item)}
                      onRemove={() => remove(item.id)}
                    />
                  ))}
                </ul>
              </div>
            }
            aside={
              <div className="space-y-5">
                <Panel
                  slug={slug}
                  settings={settings}
                  change={change}
                  chooseAspect={chooseAspect}
                  webp={webp}
                  busy={running}
                />
                {invalid ? <Note>{invalid}</Note> : null}
                {caution ? <Note>{caution.message}</Note> : null}
                <button
                  type="button"
                  className={`${PRIMARY} w-full`}
                  disabled={running || !!invalid || waiting.length === 0}
                  onClick={() => void runAll()}
                >
                  {waiting.length === 0
                    ? 'All done'
                    : `${VERB[slug]} ${plural(waiting.length, 'picture')}`}
                </button>
                <div aria-live="polite" className="space-y-3">
                  {running && working >= 0 ? (
                    <p className={HINT}>
                      Working on picture {working + 1} of {items.length}…
                    </p>
                  ) : null}
                  {!running && done.length > 0 ? (
                    <div className="space-y-3">
                      <p className="text-[15px] font-semibold text-label">
                        {done.length === 1
                          ? `${done[0]!.result!.filename} is ready.`
                          : `${done.length} pictures are ready.`}
                        {failed.length > 0
                          ? ` ${plural(failed.length, 'picture')} did not work.`
                          : ''}
                      </p>
                      <p className="text-[15px] text-label">
                        {readable(before)} before, {readable(after)} after
                        {smaller !== undefined ? `: ${smaller}% smaller.` : '.'}
                      </p>
                      <button
                        type="button"
                        className={`${BUTTON} w-full`}
                        onClick={() => {
                          const files = done.map((i) => ({
                            blob: i.result!.blob,
                            filename: i.result!.filename,
                          }));
                          if (files.length === 1)
                            downloadBlob(files[0]!.blob, files[0]!.filename);
                          else
                            void zipFiles(files).then((blob) =>
                              downloadBlob(blob, `recast-${slug}.zip`),
                            );
                        }}
                      >
                        {done.length === 1 ? 'Download' : 'Download all as ZIP'}
                      </button>
                    </div>
                  ) : null}
                  {!running && done.length === 0 && failed.length > 0 ? (
                    <p className="text-[15px] text-label">
                      {failed.length === 1
                        ? 'The picture did not work. The reason is beside it.'
                        : 'None of the pictures worked. The reasons are beside them.'}
                    </p>
                  ) : null}
                </div>
              </div>
            }
          />
        </div>
      )}
    </div>
  );
}

function Row({
  item,
  slug,
  transform,
  becomes,
  busy,
  adjusting,
  onAdjust,
  onRetry,
  onRemove,
}: {
  item: Item;
  slug: ImageToolSlug;
  transform?: string;
  becomes: OutputKind;
  busy: boolean;
  adjusting: boolean;
  onAdjust: () => void;
  onRetry: () => void;
  onRemove: () => void;
}) {
  const { result } = item;
  const shrink = result ? saving(result.before, result.after) : undefined;
  const cropBox =
    slug === 'crop'
      ? {
          left: `${item.crop.x * 100}%`,
          top: `${item.crop.y * 100}%`,
          width: `${item.crop.w * 100}%`,
          height: `${item.crop.h * 100}%`,
        }
      : undefined;

  return (
    <li
      className={[
        'recast-row-enter rounded-control border px-3 py-3 sm:px-4',
        item.state === 'working'
          ? 'border-plum-edge border-l-[3px] border-l-plum bg-plum-wash'
          : 'border-separator bg-surface',
      ].join(' ')}
    >
      <div className="flex items-start gap-3">
        <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[6px] bg-fill">
          {/* The box shrinks to the picture, so the crop's fractions land on it. */}
          <span className="relative inline-block leading-[0]">
            {/* A plain img: the object URL is this tab's own memory. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.src}
              alt=""
              decoding="async"
              className="recast-motion max-h-16 max-w-16 object-contain"
              style={{ transform }}
            />
            {cropBox ? (
              <span
                aria-hidden="true"
                className="absolute border-2 border-plum"
                style={cropBox}
              />
            ) : null}
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <p className="font-mono text-[14px]/[1.3] font-medium wrap-anywhere text-label">
            {item.file.name}
          </p>
          <p className="mt-0.5 text-[13px] text-secondary">
            {IMAGE_KIND_LABEL[item.kind]}, {item.width} × {item.height},{' '}
            {readable(item.file.size)}
            {item.state === 'ready' && becomes !== item.kind
              ? ` → ${OUTPUT_LABEL[becomes]}`
              : ''}
          </p>
          {item.state === 'working' ? (
            <p className="mt-1 text-[14px] font-semibold text-plum-text recast-pulse">
              Working
            </p>
          ) : null}
          {item.state === 'done' && result ? (
            <p className="mt-1 text-[14px] text-label">
              <span className="font-mono">{result.filename}</span>, {result.width} ×{' '}
              {result.height}, {readable(result.after)}
              {shrink !== undefined ? `, ${shrink}% smaller` : ''}
            </p>
          ) : null}
          {item.state === 'failed' ? (
            <p className="mt-1 text-[14px] text-label">{item.error}</p>
          ) : null}
          {result && result.warnings.length > 0 ? (
            <div className="mt-2">
              <JobWarnings warnings={result.warnings} />
            </div>
          ) : null}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap justify-end gap-2">
        {slug === 'crop' && item.state !== 'working' ? (
          <button
            type="button"
            className={TOOL}
            aria-pressed={adjusting}
            disabled={busy}
            onClick={onAdjust}
            aria-label={`Adjust the crop of ${item.file.name}`}
          >
            Adjust crop
          </button>
        ) : null}
        {item.state === 'done' && result ? (
          <button
            type="button"
            className={TOOL}
            onClick={() => downloadBlob(result.blob, result.filename)}
            aria-label={`Download ${result.filename}`}
          >
            Download
          </button>
        ) : null}
        {item.state === 'failed' ? (
          <button
            type="button"
            className={TOOL}
            disabled={busy}
            onClick={onRetry}
            aria-label={`Try ${item.file.name} again`}
          >
            Retry
          </button>
        ) : null}
        {item.state !== 'working' ? (
          <button
            type="button"
            className={TOOL}
            disabled={busy}
            onClick={onRemove}
            aria-label={`Remove ${item.file.name}`}
          >
            Remove
          </button>
        ) : null}
      </div>
    </li>
  );
}

const OUTPUT_OPTIONS = (webp: boolean) =>
  (['jpg', 'png', 'webp'] as const)
    .filter((k) => webp || k !== 'webp')
    .map((k) => ({ value: k, label: OUTPUT_LABEL[k] }));

function Quality({
  value,
  onChange,
  disabled,
}: {
  value: number;
  onChange: (value: number) => void;
  disabled: boolean;
}) {
  return (
    <Field
      label={`Quality: ${value}`}
      hint="Lower is smaller and softer. 80 is hard to tell from the original."
    >
      {(props) => (
        <input
          {...props}
          type="range"
          min={10}
          max={100}
          step={5}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(Number(event.target.value))}
          className="w-full accent-[var(--plum)]"
        />
      )}
    </Field>
  );
}

function Panel({
  slug,
  settings: s,
  change,
  chooseAspect,
  webp,
  busy,
}: {
  slug: ImageToolSlug;
  settings: Settings;
  change: (patch: Partial<Settings>) => void;
  chooseAspect: (aspect: AspectId) => void;
  webp: boolean;
  busy: boolean;
}) {
  const noWebp = webp ? null : (
    <p className={HINT}>
      This browser cannot write WebP, so it is not offered here. Chrome, Edge and Firefox
      can.
    </p>
  );

  if (slug === 'convert') {
    return (
      <div className="space-y-4">
        <Segmented
          label="Make them"
          value={s.convertTo === 'webp' && !webp ? 'jpg' : s.convertTo}
          options={OUTPUT_OPTIONS(webp)}
          onChange={(convertTo) => change({ convertTo })}
          disabled={busy}
        />
        {noWebp}
        {s.convertTo === 'png' ? (
          <p className={HINT}>PNG keeps every pixel, so there is no quality to choose.</p>
        ) : (
          <Quality
            value={s.quality}
            onChange={(quality) => change({ quality })}
            disabled={busy}
          />
        )}
      </div>
    );
  }

  if (slug === 'resize') {
    return (
      <div className="space-y-4">
        <Segmented
          label="Resize by"
          value={s.resizeMode}
          options={[
            { value: 'percent', label: 'Percentage' },
            { value: 'fit', label: 'Fit in a box' },
            { value: 'exact', label: 'Exact size' },
          ]}
          onChange={(resizeMode) => change({ resizeMode })}
          disabled={busy}
        />
        {s.resizeMode === 'percent' ? (
          <Segmented
            label="New size"
            value={s.percent}
            options={PERCENTS.map((p) => ({ value: p, label: `${p}%` }))}
            onChange={(percent) => change({ percent })}
            disabled={busy}
          />
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Width in pixels">
              {(props) => (
                <input
                  {...props}
                  className={INPUT}
                  inputMode="numeric"
                  value={s.width}
                  disabled={busy}
                  placeholder={s.resizeMode === 'fit' ? 'Any' : ''}
                  onChange={(event) => change({ width: event.target.value })}
                />
              )}
            </Field>
            <Field label="Height in pixels">
              {(props) => (
                <input
                  {...props}
                  className={INPUT}
                  inputMode="numeric"
                  value={s.height}
                  disabled={busy}
                  placeholder={s.resizeMode === 'fit' ? 'Any' : ''}
                  onChange={(event) => change({ height: event.target.value })}
                />
              )}
            </Field>
          </div>
        )}
        <p className={HINT}>
          {s.resizeMode === 'percent'
            ? 'Every picture keeps its shape.'
            : s.resizeMode === 'fit'
              ? 'Each picture keeps its shape and fits inside this box.'
              : 'Every picture comes out at exactly this size, stretched if its shape is different.'}
        </p>
        <Check
          label="Never make an image bigger"
          checked={s.noEnlarge}
          onChange={(noEnlarge) => change({ noEnlarge })}
          disabled={busy}
        />
      </div>
    );
  }

  if (slug === 'compress') {
    return (
      <div className="space-y-4">
        <Quality
          value={s.quality}
          onChange={(quality) => change({ quality })}
          disabled={busy}
        />
        <Segmented
          label="Save as"
          value={s.compressTo === 'webp' && !webp ? 'same' : s.compressTo}
          options={[
            { value: 'same', label: 'Same kind' },
            { value: 'jpg', label: 'JPEG' },
            ...(webp ? [{ value: 'webp' as const, label: 'WebP' }] : []),
          ]}
          onChange={(compressTo) => change({ compressTo })}
          disabled={busy}
        />
        {noWebp}
        <p className={HINT}>
          A PNG kept as a PNG only gets smaller by shrinking it, because PNG keeps every
          pixel. A picture that would come out bigger is kept as it was.
        </p>
        <Segmented
          label="Longest side"
          value={s.longSide}
          options={LONG_SIDES.map((p) => ({
            value: p,
            label: p === 0 ? 'As it is' : `${p}px`,
          }))}
          onChange={(longSide) => change({ longSide })}
          disabled={busy}
        />
      </div>
    );
  }

  if (slug === 'crop') {
    return (
      <div className="space-y-4">
        <Segmented
          label="Shape"
          value={s.aspect}
          options={ASPECTS.map((a) => ({ value: a.id, label: a.label }))}
          onChange={chooseAspect}
          disabled={busy}
        />
        <p className={HINT}>
          Each crop starts in the middle and turns to match its picture. Adjust crop moves
          one picture’s crop{s.aspect === 'free' ? ' and sets its shape' : ''}.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Segmented
        label="Turn"
        value={s.turns}
        options={[
          { value: 0, label: 'None' },
          { value: 3, label: 'Left' },
          { value: 1, label: 'Right' },
          { value: 2, label: 'Upside down' },
        ]}
        onChange={(turns) => change({ turns })}
        disabled={busy}
      />
      <div>
        <Check
          label="Flip across"
          checked={s.flipH}
          onChange={(flipH) => change({ flipH })}
          disabled={busy}
        />
        <Check
          label="Flip up and down"
          checked={s.flipV}
          onChange={(flipV) => change({ flipV })}
          disabled={busy}
        />
      </div>
      <p className={HINT}>
        Photos are read the right way up first, from what the camera recorded.
      </p>
    </div>
  );
}
