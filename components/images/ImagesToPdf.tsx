'use client';

import PasteHint from '@/components/PasteHint';
import { useEffect, useRef, useState } from 'react';
import Breadcrumb from '@/components/Breadcrumb';
import FormatIcon from '@/components/FormatIcon';
import JobWarnings from '@/components/JobWarnings';
import CropStage from '@/components/images/CropStage';
import PageStrip, { type StripPage } from '@/components/images/PageStrip';
import Segmented from '@/components/images/Segmented';
import { downloadResult } from '@/lib/files/download';
import { photoCaution } from '@/lib/files/capacity';
import { IMAGE_ACCEPT, IMAGE_KIND_LABEL, detectImage } from '@/lib/images/detect';
import { inTurn } from '@/lib/images/inTurn';
import {
  ASPECTS,
  STRAIGHTEN_LIMIT,
  cropPixels,
  editedFrame,
  fitAspect,
  orientedRatio,
  type AspectId,
} from '@/lib/images/geometry';
import { takeHandOff } from '@/lib/handoff';
import { usePastedFiles } from '@/lib/paste';
import { duplicatePage, movePage, removePage } from '@/lib/images/pages';
import {
  DEFAULT_SETTINGS,
  FULL,
  MARGINS,
  NO_EDIT,
  type ImageKind,
  type PageEdit,
  type PdfSettings,
  type QuarterTurn,
} from '@/lib/images/types';
import { makePdf } from '@/lib/jobs/runner';
import { remember } from '@/lib/recent';
import type { ConversionResult, Progress } from '@/lib/registry/types';
import { IMAGES_TO_PDF, workspace } from '@/lib/workspaces';

/** One photo on its way to being a page. */
interface Page {
  id: string;
  file: File;
  kind: ImageKind;
  /** An object URL for this tab only. Shared by a page and its duplicates. */
  src: string;
  /** As the browser shows it, which means after its EXIF orientation. */
  width: number;
  height: number;
  edit: PageEdit;
  aspect: AspectId;
}

type Status =
  | { state: 'editing' }
  | { state: 'working'; progress?: Progress }
  | { state: 'done'; result: ConversionResult }
  | { state: 'failed'; message: string };

let pageCounter = 0;
const nextId = () => `page-${pageCounter++}`;

/** Loads a photo the way the page will show it, or says why it can't. */
async function load(file: File): Promise<Page | string> {
  const kind = await detectImage(file);
  if (!kind) {
    return `${file.name} is not a photo Recast can make a page from. It takes JPEG, PNG, WebP, GIF and AVIF, and HEIC in Safari.`;
  }
  const src = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    return {
      id: nextId(),
      file,
      kind,
      src,
      width: img.naturalWidth,
      height: img.naturalHeight,
      edit: NO_EDIT,
      aspect: 'free',
    };
  } catch {
    URL.revokeObjectURL(src);
    return kind === 'heic'
      ? `Recast could not open ${file.name}. This browser does not decode HEIC photos; Safari does, or the photo can be exported as JPEG first.`
      : `Recast could not open ${file.name}. The ${IMAGE_KIND_LABEL[kind]} file may be damaged.`;
  }
}

/** The crop that fits an aspect preset in this page's current frame. */
function cropFor(aspect: AspectId, width: number, height: number, edit: PageEdit) {
  const preset = ASPECTS.find((a) => a.id === aspect);
  if (!preset?.ratio) return FULL;
  const frame = editedFrame(width, height, edit);
  return fitAspect(
    orientedRatio(preset.ratio, frame.width, frame.height),
    frame.width,
    frame.height,
  );
}

function ratioFor(page: Page): number | null {
  const preset = ASPECTS.find((a) => a.id === page.aspect);
  if (!preset?.ratio) return null;
  const frame = editedFrame(page.width, page.height, page.edit);
  return orientedRatio(preset.ratio, frame.width, frame.height);
}

/** The thumbnail shows the turn and flips, not the crop or the straighten. */
function thumbTransform(edit: PageEdit): string {
  return `rotate(${edit.turns * 90}deg) scale(${edit.flipH ? -1 : 1}, ${edit.flipV ? -1 : 1})`;
}

const SIZE_OPTIONS = [
  { value: 'a4', label: 'A4' },
  { value: 'letter', label: 'Letter' },
  { value: 'fit', label: 'Fit photo' },
] as const;
const ORIENTATION_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'portrait', label: 'Portrait' },
  { value: 'landscape', label: 'Landscape' },
] as const;
const MARGIN_LABEL: Record<(typeof MARGINS)[number], string> = {
  0: 'None',
  5: 'Small',
  10: 'Medium',
  20: 'Large',
};
const MARGIN_OPTIONS = MARGINS.map((m) => ({ value: m, label: MARGIN_LABEL[m] }));
const FIT_OPTIONS = [
  { value: 'contain', label: 'Whole photo' },
  { value: 'cover', label: 'Fill the page' },
] as const;
const OUTPUT_OPTIONS = [
  { value: 'combined', label: 'One PDF' },
  { value: 'separate', label: 'One per image' },
] as const;

const accent = workspace('images')!.accent;

const BUTTON =
  'recast-motion inline-flex h-11 items-center justify-center rounded-control border border-control bg-surface px-4 text-[15px] font-semibold text-label not-disabled:hover:border-plum not-disabled:hover:bg-plum-wash disabled:cursor-not-allowed disabled:opacity-50';
const PRIMARY =
  'recast-motion inline-flex h-11 items-center justify-center rounded-control bg-plum px-5 text-[15px] font-semibold text-on-plum not-disabled:hover:bg-plum-deep disabled:cursor-not-allowed disabled:opacity-50';
const TOOL =
  'recast-motion inline-flex min-h-9 items-center justify-center rounded-control border border-control bg-surface px-3 text-[14px] font-medium text-label not-disabled:hover:border-plum not-disabled:hover:bg-plum-wash disabled:opacity-50';

/**
 * Images to PDF: photos in, edited one by one, out as one PDF or one each.
 *
 * Everything on this screen happens in the tab. The photos are shown from
 * object URLs, the edits are numbers, and the PDF is drawn in the worker from
 * the original files with those numbers applied.
 */
export default function ImagesToPdf() {
  const [pages, setPages] = useState<Page[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [settings, setSettings] = useState<PdfSettings>(DEFAULT_SETTINGS);
  const [notices, setNotices] = useState<string[]>([]);
  const [status, setStatus] = useState<Status>({ state: 'editing' });
  const [dropping, setDropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const live = useRef(pages);

  useEffect(() => {
    live.current = pages;
  }, [pages]);

  // Object URLs live as long as the screen does.
  useEffect(
    () => () => {
      for (const src of new Set(live.current.map((p) => p.src))) URL.revokeObjectURL(src);
    },
    [],
  );

  function accept(loaded: readonly (Page | string)[]) {
    const added = loaded.filter((p): p is Page => typeof p !== 'string');
    setNotices(loaded.filter((p): p is string => typeof p === 'string'));
    if (added.length === 0) return;
    setPages((prev) => [...prev, ...added]);
    setSelectedId((current) => current ?? added[0]!.id);
    setStatus({ state: 'editing' });
  }

  async function add(files: readonly File[]) {
    if (files.length === 0) return;
    accept(await inTurn(files, load));
  }

  usePastedFiles(add);

  // Photos dropped on the home page arrive here.
  useEffect(() => {
    const handed = takeHandOff();
    if (handed.length > 0) void inTurn(handed, load).then(accept);
    // Runs once: the tray is emptied by the first look.
  }, []);

  const busy = status.state === 'working';
  const selectedIndex = pages.findIndex((p) => p.id === selectedId);
  const selected = selectedIndex >= 0 ? pages[selectedIndex] : pages[0];

  function update(id: string, change: (page: Page) => Page) {
    setPages((prev) => prev.map((p) => (p.id === id ? change(p) : p)));
    setStatus({ state: 'editing' });
  }

  function editSelected(change: Partial<PageEdit>, resetCrop = false) {
    if (!selected) return;
    update(selected.id, (page) => {
      const edit = { ...page.edit, ...change };
      return {
        ...page,
        edit: resetCrop
          ? { ...edit, crop: cropFor(page.aspect, page.width, page.height, edit) }
          : edit,
      };
    });
  }

  function turn(by: 1 | 3) {
    if (!selected) return;
    editSelected({ turns: ((selected.edit.turns + by) % 4) as QuarterTurn }, true);
  }

  function chooseAspect(aspect: AspectId) {
    if (!selected) return;
    update(selected.id, (page) => ({
      ...page,
      aspect,
      edit: { ...page.edit, crop: cropFor(aspect, page.width, page.height, page.edit) },
    }));
  }

  function removeAt(index: number) {
    const gone = pages[index];
    if (!gone) return;
    const next = removePage(pages, index);
    if (!next.some((p) => p.src === gone.src)) URL.revokeObjectURL(gone.src);
    setPages(next);
    if (gone.id === selected?.id)
      setSelectedId(next[Math.min(index, next.length - 1)]?.id);
    setStatus({ state: 'editing' });
  }

  async function make() {
    if (pages.length === 0) return;
    remember(IMAGES_TO_PDF);
    setStatus({ state: 'working' });
    const outcome = await makePdf(
      pages.map(({ file, kind, edit }) => ({ file, kind, edit })),
      settings,
      (progress) => setStatus({ state: 'working', progress }),
    );
    setStatus(
      'result' in outcome
        ? { state: 'done', result: outcome.result }
        : { state: 'failed', message: outcome.error },
    );
  }

  const caution = photoCaution(
    pages.map((p) => ({ width: p.width, height: p.height, bytes: p.file.size })),
  );

  const strip: StripPage[] = pages.map((p) => ({
    id: p.id,
    name: p.file.name,
    src: p.src,
    transform: thumbTransform(p.edit),
  }));

  const inputs = (
    <>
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
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          void add(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
    </>
  );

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
        void add(Array.from(event.dataTransfer.files));
      }}
    >
      {inputs}
      <Breadcrumb
        trail={[{ name: 'Images', href: '/w/images/' }, { name: IMAGES_TO_PDF.name }]}
      />

      <div className="mt-4 flex items-center gap-3">
        <FormatIcon format="img" size={36} />
        <div>
          <h1 className="text-title text-label">Images to PDF</h1>
          <p className={`font-mono text-[13px] ${accent.text}`}>
            .jpg .png .webp .gif .avif .heic → .pdf
          </p>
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

      {pages.length === 0 || !selected ? (
        <section
          aria-label="Add photos"
          className={[
            'recast-motion mt-6 flex flex-col items-center rounded-control border-2 border-dashed px-6 py-14 text-center',
            dropping ? 'border-accent-images bg-fill' : 'border-control',
          ].join(' ')}
        >
          <p className="text-[19px] font-semibold text-label">Drop photos here</p>
          <p className="mt-2 max-w-[440px] text-[15px] text-secondary">
            Each photo becomes a page you can crop, turn and straighten. JPEG, PNG, WebP,
            GIF and AVIF everywhere; HEIC in Safari.
          </p>
          <PasteHint />
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              className={PRIMARY}
              onClick={() => picker.current?.click()}
            >
              Choose photos
            </button>
            <button
              type="button"
              className={BUTTON}
              onClick={() => camera.current?.click()}
            >
              Take a photo
            </button>
          </div>
        </section>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px] lg:items-start">
          <section aria-label="Edit the page" className="min-w-0">
            <CropStage
              src={selected.src}
              width={selected.width}
              height={selected.height}
              edit={selected.edit}
              ratio={ratioFor(selected)}
              onCrop={(crop) => editSelected({ crop })}
              label={`Crop of ${selected.file.name}. Arrow keys move it; Shift moves further.`}
            />

            <div
              role="group"
              aria-label="Crop shape"
              className="mt-4 flex flex-wrap gap-1.5"
            >
              {ASPECTS.map((aspect) => (
                <button
                  key={aspect.id}
                  type="button"
                  aria-pressed={selected.aspect === aspect.id}
                  disabled={busy}
                  onClick={() => chooseAspect(aspect.id)}
                  className={[
                    TOOL,
                    selected.aspect === aspect.id
                      ? 'border-plum bg-plum text-on-plum hover:border-plum'
                      : '',
                  ].join(' ')}
                >
                  {aspect.label}
                </button>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                className={TOOL}
                disabled={busy}
                onClick={() => turn(3)}
              >
                Rotate left
              </button>
              <button
                type="button"
                className={TOOL}
                disabled={busy}
                onClick={() => turn(1)}
              >
                Rotate right
              </button>
              <button
                type="button"
                className={TOOL}
                aria-pressed={selected.edit.flipH}
                disabled={busy}
                onClick={() => editSelected({ flipH: !selected.edit.flipH })}
              >
                Flip across
              </button>
              <button
                type="button"
                className={TOOL}
                aria-pressed={selected.edit.flipV}
                disabled={busy}
                onClick={() => editSelected({ flipV: !selected.edit.flipV })}
              >
                Flip up and down
              </button>
              <button
                type="button"
                className={TOOL}
                disabled={busy}
                onClick={() =>
                  update(selected.id, (page) => ({
                    ...page,
                    aspect: 'free',
                    edit: NO_EDIT,
                  }))
                }
              >
                Reset
              </button>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <label
                htmlFor="straighten"
                className="text-[14px] font-semibold text-secondary"
              >
                Straighten
              </label>
              <input
                id="straighten"
                type="range"
                min={-STRAIGHTEN_LIMIT}
                max={STRAIGHTEN_LIMIT}
                step={0.5}
                value={selected.edit.straighten}
                disabled={busy}
                onChange={(event) =>
                  editSelected({ straighten: Number(event.target.value) })
                }
                className="w-56 accent-[var(--plum)]"
              />
              <output htmlFor="straighten" className="font-mono text-[13px] text-label">
                {selected.edit.straighten.toFixed(1)}°
              </output>
              <span className="font-mono text-[13px] text-secondary">
                {(() => {
                  const frame = editedFrame(
                    selected.width,
                    selected.height,
                    selected.edit,
                  );
                  const px = cropPixels(selected.edit.crop, frame.width, frame.height);
                  return `${px.w} × ${px.h} px`;
                })()}
              </span>
            </div>

            <div className="mt-6">
              <PageStrip
                pages={strip}
                selected={selected.id}
                onSelect={setSelectedId}
                onMove={(from, to) => {
                  setPages((prev) => movePage(prev, from, to));
                  setStatus({ state: 'editing' });
                }}
                onDuplicate={(index) => {
                  setPages((prev) =>
                    duplicatePage(prev, index, (p) => ({ ...p, id: nextId() })),
                  );
                  setStatus({ state: 'editing' });
                }}
                onRemove={removeAt}
                disabled={busy}
              />
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={TOOL}
                  disabled={busy}
                  onClick={() => picker.current?.click()}
                >
                  Add photos
                </button>
                <button
                  type="button"
                  className={TOOL}
                  disabled={busy}
                  onClick={() => camera.current?.click()}
                >
                  Take a photo
                </button>
              </div>
            </div>
          </section>

          <aside
            aria-label="PDF settings"
            className="space-y-4 rounded-card border border-separator bg-surface p-4 shadow-card sm:p-6"
          >
            <Segmented
              label="Page size"
              value={settings.size}
              options={SIZE_OPTIONS}
              disabled={busy}
              onChange={(size) => setSettings((s) => ({ ...s, size }))}
            />
            {settings.size !== 'fit' ? (
              <Segmented
                label="Orientation"
                value={settings.orientation}
                options={ORIENTATION_OPTIONS}
                disabled={busy}
                onChange={(orientation) => setSettings((s) => ({ ...s, orientation }))}
              />
            ) : null}
            <Segmented
              label="Margins"
              value={settings.margin as (typeof MARGINS)[number]}
              options={MARGIN_OPTIONS}
              disabled={busy}
              onChange={(margin) => setSettings((s) => ({ ...s, margin }))}
            />
            {settings.size !== 'fit' ? (
              <Segmented
                label="Photo on the page"
                value={settings.fit}
                options={FIT_OPTIONS}
                disabled={busy}
                onChange={(fit) => setSettings((s) => ({ ...s, fit }))}
              />
            ) : null}
            <Segmented
              label="Output"
              value={settings.output}
              options={OUTPUT_OPTIONS}
              disabled={busy}
              onChange={(output) => setSettings((s) => ({ ...s, output }))}
            />

            <p className="text-[14px] text-secondary">
              {pages.length === 1 ? '1 page' : `${pages.length} pages`}
              {settings.output === 'separate' && pages.length > 1
                ? `, as ${pages.length} PDFs in a ZIP`
                : ', in one PDF'}
              .
            </p>

            {caution ? (
              <p
                role="note"
                className="border-l-2 border-plum pl-3 text-[14px] text-label"
              >
                {caution.message}
              </p>
            ) : null}

            <button
              type="button"
              className={`${PRIMARY} w-full`}
              disabled={busy}
              onClick={make}
            >
              {busy ? 'Making the PDF…' : 'Make PDF'}
            </button>

            <div aria-live="polite">
              {status.state === 'working' && status.progress?.total ? (
                <p className="text-[14px] text-secondary">
                  Page {Math.min((status.progress.done ?? 0) + 1, status.progress.total)}{' '}
                  of {status.progress.total}
                </p>
              ) : null}
              {status.state === 'failed' ? (
                <p className="text-[15px] text-label">{status.message}</p>
              ) : null}
              {status.state === 'done' ? (
                <div className="space-y-3">
                  <p className="text-[15px] font-semibold text-label">
                    {status.result.files.length === 1
                      ? `${status.result.files[0]!.filename} is ready.`
                      : `${status.result.files.length} PDFs are ready.`}
                  </p>
                  <button
                    type="button"
                    className={`${BUTTON} w-full`}
                    onClick={() =>
                      void downloadResult(status.result.files, 'recast-pages.zip')
                    }
                  >
                    {status.result.files.length === 1
                      ? 'Download PDF'
                      : 'Download all as ZIP'}
                  </button>
                  <JobWarnings warnings={status.result.warnings ?? []} />
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
