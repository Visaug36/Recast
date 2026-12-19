'use client';

import { useEffect, useRef, useState } from 'react';
import Breadcrumb from '@/components/Breadcrumb';
import FormatIcon from '@/components/FormatIcon';
import JobWarnings from '@/components/JobWarnings';
import PageStrip, { type StripPage } from '@/components/images/PageStrip';
import Segmented from '@/components/images/Segmented';
import CornerStage from '@/components/scan/CornerStage';
import { downloadResult } from '@/lib/files/download';
import { capacity, photoCaution } from '@/lib/files/capacity';
import { IMAGE_ACCEPT, detectImage } from '@/lib/images/detect';
import { duplicatePage, movePage, removePage } from '@/lib/images/pages';
import { MARGINS } from '@/lib/images/types';
import { detectScan, makeScanPdf, previewScan } from '@/lib/jobs/runner';
import { remember } from '@/lib/recent';
import type { ConversionResult, Progress } from '@/lib/registry/types';
import { WHOLE } from '@/lib/scan/quad';
import {
  DEFAULT_SCAN_SETTINGS,
  INSET_QUAD,
  type Quad,
  type ScanFilter,
  type ScanSettings,
} from '@/lib/scan/types';
import { SCAN_TO_PDF, workspace } from '@/lib/workspaces';
import { useHandOff } from '@/lib/handoff';
import { usePastedFiles } from '@/lib/paste';

/** One photographed page in the session. */
interface ScanPage {
  id: string;
  file: File;
  /** The small upright copy the corners are placed on, from the worker. */
  working: Blob;
  /** An object URL of `working`. Shared by a page and its duplicates. */
  src: string;
  /** The full photo's upright size. */
  width: number;
  height: number;
  quad: Quad;
  /** What detection found, so Reset can go back to it. */
  detected: Quad | undefined;
  filter: ScanFilter;
  /** An object URL of the latest flattened preview. This page's own. */
  preview?: string;
}

type Status =
  | { state: 'editing' }
  | { state: 'working'; progress?: Progress }
  | { state: 'done'; result: ConversionResult }
  | { state: 'failed'; message: string };

let pageCounter = 0;
const nextId = () => `scan-page-${pageCounter++}`;

/** How long the corners have to sit still before the preview is redrawn. */
export const PREVIEW_DELAY_MS = 180;

const FILTER_OPTIONS = [
  { value: 'original', label: 'Original' },
  { value: 'grayscale', label: 'Grayscale' },
  { value: 'document', label: 'Document' },
  { value: 'enhance', label: 'Enhance' },
] as const;

const FILTER_HINT: Record<ScanFilter, string> = {
  original: 'The photo’s own colors, flattened.',
  grayscale: 'Brightness only, nothing else changed.',
  document: 'Black ink on white paper, shadows removed. Best for notes and exam sheets.',
  enhance:
    'Shadows lifted and contrast raised, colors kept. Best for highlighter and diagrams.',
};

const SIZE_OPTIONS = [
  { value: 'a4', label: 'A4' },
  { value: 'letter', label: 'Letter' },
] as const;
const MARGIN_LABEL: Record<(typeof MARGINS)[number], string> = {
  0: 'None',
  5: 'Small',
  10: 'Medium',
  20: 'Large',
};
const MARGIN_OPTIONS = MARGINS.map((m) => ({ value: m, label: MARGIN_LABEL[m] }));

const BUTTON =
  'recast-motion inline-flex h-11 items-center justify-center rounded-control border border-control bg-surface px-4 text-[15px] font-semibold text-label not-disabled:hover:border-plum not-disabled:hover:bg-plum-wash disabled:cursor-not-allowed disabled:opacity-50';
const PRIMARY =
  'recast-motion inline-flex h-11 items-center justify-center rounded-control bg-plum px-5 text-[15px] font-semibold text-on-plum not-disabled:hover:bg-plum-deep disabled:cursor-not-allowed disabled:opacity-50';
const TOOL =
  'recast-motion inline-flex min-h-9 items-center justify-center rounded-control border border-control bg-surface px-3 text-[14px] font-medium text-label not-disabled:hover:border-plum not-disabled:hover:bg-plum-wash disabled:opacity-50';

const accent = workspace('images')!.accent;

/**
 * Scan to PDF: photos of pages in, flat clean pages out, as one PDF.
 *
 * The worker finds each page's edges and sends back a small upright copy; the
 * corners are placed on that copy and the preview is drawn from it. Only when
 * the PDF is made does the worker open the full photos again, one at a time,
 * and flatten them at full size. Nothing leaves the tab at any step.
 */
export default function Scanner() {
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [settings, setSettings] = useState<ScanSettings>(DEFAULT_SCAN_SETTINGS);
  const [notices, setNotices] = useState<string[]>([]);
  const [status, setStatus] = useState<Status>({ state: 'editing' });
  const [reading, setReading] = useState(0);
  const [dropping, setDropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const live = useRef(pages);
  const previewToken = useRef(0);

  useEffect(() => {
    live.current = pages;
  }, [pages]);

  // Object URLs live as long as the screen does.
  useEffect(
    () => () => {
      for (const page of live.current) {
        URL.revokeObjectURL(page.src);
        if (page.preview) URL.revokeObjectURL(page.preview);
      }
    },
    [],
  );

  const busy = status.state === 'working';
  const selectedIndex = pages.findIndex((p) => p.id === selectedId);
  const selected = selectedIndex >= 0 ? pages[selectedIndex] : pages[0];

  // Redraw the selected page's preview once its corners or look settle.
  const want = selected
    ? { id: selected.id, quad: selected.quad, filter: selected.filter }
    : undefined;
  const wantKey = want ? `${want.id}|${want.filter}|${JSON.stringify(want.quad)}` : '';
  useEffect(() => {
    if (!want) return;
    const page = live.current.find((p) => p.id === want.id);
    if (!page) return;
    const token = ++previewToken.current;
    const timer = setTimeout(() => {
      void previewScan(page.working, want.quad, want.filter).then((outcome) => {
        if (token !== previewToken.current || !('preview' in outcome)) return;
        const url = URL.createObjectURL(outcome.preview);
        setPages((prev) =>
          prev.map((p) => {
            if (p.id !== want.id) return p;
            if (p.preview) URL.revokeObjectURL(p.preview);
            return { ...p, preview: url };
          }),
        );
      });
    }, PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
    // wantKey stands for `want`, which is a new object every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantKey]);

  // Files opened with Recast, or shared to it, arrive here.
  useHandOff(add);
  usePastedFiles(add);

  async function add(files: readonly File[]) {
    if (files.length === 0) return;
    setStatus({ state: 'editing' });
    setNotices([]);
    const said: string[] = [];
    const filter = live.current.at(-1)?.filter ?? 'document';

    for (const file of files) {
      setReading((n) => n + 1);
      try {
        if (!(await detectImage(file))) {
          said.push(
            `${file.name} is not a photo Recast can scan. It takes JPEG, PNG, WebP, GIF and AVIF, and HEIC in Safari.`,
          );
          continue;
        }
        const outcome = await detectScan(file);
        if ('error' in outcome) {
          said.push(outcome.error);
          continue;
        }
        const { detection } = outcome;
        if (!detection.quad) {
          said.push(
            `Recast could not find the edges of the page in ${file.name}. Drag the four corners onto the page’s corners.`,
          );
        }
        const page: ScanPage = {
          id: nextId(),
          file,
          working: detection.working,
          src: URL.createObjectURL(detection.working),
          width: detection.width,
          height: detection.height,
          quad: detection.quad ?? INSET_QUAD,
          detected: detection.quad,
          filter,
        };
        setPages((prev) => [...prev, page]);
        setSelectedId(page.id);
      } finally {
        setReading((n) => n - 1);
      }
    }
    setNotices(said);
  }

  function update(id: string, change: (page: ScanPage) => ScanPage) {
    setPages((prev) => prev.map((p) => (p.id === id ? change(p) : p)));
    setStatus({ state: 'editing' });
  }

  function removeAt(index: number) {
    const gone = pages[index];
    if (!gone) return;
    const next = removePage(pages, index);
    if (!next.some((p) => p.src === gone.src)) URL.revokeObjectURL(gone.src);
    if (gone.preview) URL.revokeObjectURL(gone.preview);
    setPages(next);
    if (gone.id === selected?.id)
      setSelectedId(next[Math.min(index, next.length - 1)]?.id);
    setStatus({ state: 'editing' });
  }

  async function make() {
    if (pages.length === 0) return;
    remember(SCAN_TO_PDF);
    setStatus({ state: 'working' });
    const outcome = await makeScanPdf(
      pages.map(({ file, quad, filter }) => ({ file, quad, filter })),
      settings,
      (progress) => setStatus({ state: 'working', progress }),
    );
    setStatus(
      'result' in outcome
        ? { state: 'done', result: outcome.result }
        : { state: 'failed', message: outcome.error },
    );
  }

  const strip: StripPage[] = pages.map((p) => ({
    id: p.id,
    name: p.file.name,
    src: p.preview ?? p.src,
    transform: '',
  }));

  const caution = photoCaution(
    pages.map((p) => ({ width: p.width, height: p.height, bytes: p.file.size })),
    capacity(),
    'scanning fewer pages into each PDF',
  );

  const inputs = (
    <>
      <input
        ref={picker}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        hidden
        aria-label="Choose photos of pages"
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
        hidden
        aria-label="Photograph a page"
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
        trail={[{ name: 'Images', href: '/w/images/' }, { name: SCAN_TO_PDF.name }]}
      />

      <div className="mt-4 flex items-center gap-3">
        <FormatIcon format="img" size={36} />
        <div>
          <h1 className="text-title text-label">Scan to PDF</h1>
          <p className={`font-mono text-[13px] ${accent.text}`}>
            photo of a page → flat page → .pdf
          </p>
        </div>
      </div>

      <div aria-live="polite">
        {reading > 0 ? (
          <p className="mt-4 text-[15px] text-secondary">
            {reading === 1 ? 'Finding the page…' : `Finding the pages, ${reading} to go…`}
          </p>
        ) : null}
        {notices.length > 0 ? (
          <ul className="mt-4 space-y-1">
            {notices.map((notice) => (
              <li key={notice} className="text-[15px] text-label">
                {notice}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {!selected ? (
        <section
          aria-label="Add pages"
          className={[
            'recast-motion mt-6 grid gap-6 rounded-control border-2 border-dashed px-6 py-10 sm:grid-cols-[1fr_auto] sm:items-center sm:px-10',
            dropping ? 'border-accent-images bg-fill' : 'border-control',
          ].join(' ')}
        >
          <div>
            <p className="text-[19px] font-semibold text-label">Photograph a page</p>
            <p className="mt-2 max-w-[500px] text-[15px]/[1.55] text-secondary">
              Notes, an exam sheet, a form. Recast finds the paper’s edges, flattens it as
              if it had been scanned, and cleans up the shadows. Add as many pages as you
              like, then make one PDF.
            </p>
            <p className="mt-3 text-[14px] text-tertiary">
              Lay the page on something darker than the paper, so its edges stand out.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 sm:flex-col">
            <button
              type="button"
              className={PRIMARY}
              onClick={() => camera.current?.click()}
            >
              Scan a page
            </button>
            <button
              type="button"
              className={BUTTON}
              onClick={() => picker.current?.click()}
            >
              Choose photos
            </button>
          </div>
        </section>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px] lg:items-start">
          <section aria-label="Adjust the page" className="min-w-0">
            <div className="grid gap-4 md:grid-cols-2">
              <figure className="min-w-0">
                <figcaption className="mb-2 text-[14px] font-semibold text-secondary">
                  Corners
                </figcaption>
                <CornerStage
                  src={selected.src}
                  width={selected.width}
                  height={selected.height}
                  quad={selected.quad}
                  name={selected.file.name}
                  disabled={busy}
                  onChange={(quad) => update(selected.id, (p) => ({ ...p, quad }))}
                />
              </figure>
              <figure className="min-w-0">
                <figcaption className="mb-2 text-[14px] font-semibold text-secondary">
                  Result
                </figcaption>
                <div className="flex min-h-48 items-center justify-center rounded-control border border-separator bg-fill p-2">
                  {selected.preview ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a local object URL, never optimised
                    <img
                      src={selected.preview}
                      alt={`${selected.file.name}, flattened, with the ${selected.filter} look`}
                      className="max-h-[70dvh] w-auto max-w-full shadow-sm"
                    />
                  ) : (
                    <p className="text-[14px] text-secondary">Drawing the page…</p>
                  )}
                </div>
              </figure>
            </div>

            <div className="mt-4 space-y-2">
              <Segmented
                label="Look"
                value={selected.filter}
                options={FILTER_OPTIONS}
                disabled={busy}
                onChange={(filter) => update(selected.id, (p) => ({ ...p, filter }))}
              />
              <p className="text-[14px] text-secondary">{FILTER_HINT[selected.filter]}</p>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              <button
                type="button"
                className={TOOL}
                disabled={busy || pages.every((p) => p.filter === selected.filter)}
                onClick={() => {
                  setPages((prev) =>
                    prev.map((p) => ({ ...p, filter: selected.filter })),
                  );
                  setStatus({ state: 'editing' });
                }}
              >
                Use this look on every page
              </button>
              <button
                type="button"
                className={TOOL}
                disabled={busy}
                onClick={() =>
                  update(selected.id, (p) => ({ ...p, quad: p.detected ?? INSET_QUAD }))
                }
              >
                {selected.detected ? 'Back to the found edges' : 'Reset the corners'}
              </button>
              <button
                type="button"
                className={TOOL}
                disabled={busy}
                onClick={() => update(selected.id, (p) => ({ ...p, quad: WHOLE }))}
              >
                Use the whole photo
              </button>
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
                    duplicatePage(prev, index, (p) => ({
                      ...p,
                      id: nextId(),
                      preview: undefined,
                    })),
                  );
                  setStatus({ state: 'editing' });
                }}
                onRemove={removeAt}
                disabled={busy}
              />
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={PRIMARY}
                  disabled={busy || reading > 0}
                  onClick={() => camera.current?.click()}
                >
                  Scan another page
                </button>
                <button
                  type="button"
                  className={TOOL}
                  disabled={busy || reading > 0}
                  onClick={() => picker.current?.click()}
                >
                  Add photos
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
            <Segmented
              label="Margins"
              value={settings.margin as (typeof MARGINS)[number]}
              options={MARGIN_OPTIONS}
              disabled={busy}
              onChange={(margin) => setSettings((s) => ({ ...s, margin }))}
            />

            <p className="text-[14px] text-secondary">
              {pages.length === 1 ? '1 page' : `${pages.length} pages`}, in one PDF.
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
              disabled={busy || reading > 0}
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
                    {status.result.files[0]?.filename} is ready.
                  </p>
                  <button
                    type="button"
                    className={`${BUTTON} w-full`}
                    onClick={() =>
                      void downloadResult(status.result.files, 'recast-scan.zip')
                    }
                  >
                    Download PDF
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
