'use client';

import PasteHint from '@/components/PasteHint';
import Link from 'next/link';
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import Breadcrumb from '@/components/Breadcrumb';
import FormatIcon from '@/components/FormatIcon';
import JobWarnings from '@/components/JobWarnings';
import CompareView from '@/components/pdf/CompareView';
import { PANELS } from '@/components/pdf/panels';
import { BUTTON, HINT, Note, PRIMARY, plural, readable } from '@/components/pdf/ui';
import { pdfCaution } from '@/lib/files/capacity';
import { downloadResult } from '@/lib/files/download';
import { inspectPdf, runPdfTool } from '@/lib/jobs/runner';
import type { PdfInfo, PdfToolRequest, PdfToolResult } from '@/lib/pdf/types';
import { remember } from '@/lib/recent';
import type { Progress } from '@/lib/registry/types';
import { pdfTool, workspace } from '@/lib/workspaces';
import { useHandOff } from '@/lib/handoff';
import { mayDiscardMarks } from '@/lib/pdf/unsaved';
import { usePastedFiles } from '@/lib/paste';

/** What a tool's own panel gets from the screen around it. */
export interface PanelProps {
  files: File[];
  /** The first file's pages, fields and details. */
  info: PdfInfo;
  busy: boolean;
  run: (request: PdfToolRequest) => void;
  /** Progress, the result and its download: the panel puts it under its button. */
  outcome: ReactNode;
  /** Replaces the files, for the tools that take several. */
  setFiles: (files: File[]) => void;
  /** Opens the file picker again, to add files. */
  addMore: () => void;
  /** True once the latest run has finished and its file is ready. */
  done: boolean;
}

export type Panel = ComponentType<PanelProps>;

/** How many PDFs a tool takes. */
const INTAKE: Record<string, 'one' | 'many' | 'two'> = { merge: 'many', compare: 'two' };

type Status =
  | { state: 'idle' }
  | { state: 'working'; progress?: Progress }
  | { state: 'done'; result: PdfToolResult }
  | { state: 'failed'; message: string };

type Reading =
  | { state: 'empty' }
  | { state: 'reading' }
  | { state: 'ready'; info: PdfInfo }
  | { state: 'failed'; message: string };

const accent = workspace('pdf')!.accent;

/** A real PDF starts with `%PDF` near the top, whatever the file is called. */
async function looksLikePdf(file: File): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const text = String.fromCharCode(...head);
  return text.includes('%PDF-');
}

/** The ZIP name for a result with several files. */
function zipName(files: File[], slug: string): string {
  const stem = files[0]?.name.replace(/\.pdf$/i, '') || 'recast';
  return `${stem}-${slug}.zip`;
}

export default function PdfToolScreen({ slug }: { slug: string }) {
  const tool = pdfTool(slug)!;
  const Body = PANELS[slug]!;
  const intake = INTAKE[slug] ?? 'one';
  const picker = useRef<HTMLInputElement>(null);
  const [files, setFilesState] = useState<File[]>([]);
  const [status, setStatus] = useState<Status>({ state: 'idle' });
  const [notices, setNotices] = useState<string[]>([]);
  const [dropping, setDropping] = useState(false);

  useEffect(() => {
    remember(tool);
  }, [tool]);

  // Every change of files reads the first one again, and clears a result that
  // no longer matches them.
  function setFiles(next: File[]) {
    setFilesState(next);
    setStatus({ state: 'idle' });
  }

  const first = files[0];
  const [read, setRead] = useState<{ file: File; answer: Reading } | null>(null);
  useEffect(() => {
    if (!first) return;
    let live = true;
    void inspectPdf(first).then((answer) => {
      if (!live) return;
      setRead({
        file: first,
        answer:
          'error' in answer
            ? { state: 'failed', message: answer.error }
            : { state: 'ready', info: answer.info },
      });
    });
    return () => {
      live = false;
    };
  }, [first]);
  const reading: Reading = !first
    ? { state: 'empty' }
    : read?.file === first
      ? read.answer
      : { state: 'reading' };

  // Files opened with Recast, or shared to it, arrive here.
  useHandOff(add);
  usePastedFiles(add);

  async function add(incoming: File[]) {
    // A picture brought to the annotator while a PDF is open is a picture to
    // place on it, not a PDF to open instead.
    if (slug === 'annotate' && files.length > 0) {
      const image = incoming.find((file) => file.type.startsWith('image/'));
      if (image) {
        window.dispatchEvent(new CustomEvent('recast:annotate-image', { detail: image }));
        incoming = incoming.filter((file) => file !== image);
        if (incoming.length === 0) return;
      }
    }
    const accepted: File[] = [];
    const refused: string[] = [];
    for (const file of incoming) {
      if (await looksLikePdf(file)) accepted.push(file);
      else refused.push(`${file.name} is not a PDF, so this tool cannot open it.`);
    }
    // Opening another PDF in the annotator would drop its unsaved marks.
    if (
      slug === 'annotate' &&
      files.length > 0 &&
      accepted.length > 0 &&
      !mayDiscardMarks((m) => window.confirm(m))
    )
      return;
    const limit = intake === 'one' ? 1 : intake === 'two' ? 2 : Infinity;
    const next = intake === 'one' ? accepted.slice(0, 1) : [...files, ...accepted];
    if (next.length > limit) {
      refused.push(
        intake === 'two'
          ? 'Compare takes two PDFs, so only the first two are kept.'
          : 'This tool takes one PDF at a time, so only the first is kept.',
      );
    }
    if (intake === 'one' && accepted.length > 1) {
      refused.push('This tool takes one PDF at a time, so only the first is kept.');
    }
    setNotices([...new Set(refused)]);
    if (accepted.length > 0) setFiles(next.slice(0, limit));
  }

  function run(request: PdfToolRequest) {
    setStatus({ state: 'working' });
    void runPdfTool(request, (progress) =>
      setStatus((s) => (s.state === 'working' ? { state: 'working', progress } : s)),
    ).then((answer) =>
      setStatus(
        'error' in answer
          ? { state: 'failed', message: answer.error }
          : { state: 'done', result: answer.result },
      ),
    );
  }

  const busy = status.state === 'working';
  const caution = pdfCaution(files, slug);
  const needed = intake === 'two' ? 2 : 1;

  const outcome = (
    <div className="space-y-3">
      {caution ? <Note>{caution.message}</Note> : null}
      <div aria-live="polite" className="space-y-3">
        {status.state === 'working' ? (
          <p className={HINT}>
            {status.progress?.total
              ? `Working on ${status.progress.unit ?? 'page'} ${Math.min(
                  status.progress.done ?? 1,
                  status.progress.total,
                )} of ${status.progress.total}…`
              : 'Working…'}
          </p>
        ) : null}
        {status.state === 'failed' ? (
          <p className="text-[15px] text-label">{status.message}</p>
        ) : null}
        {status.state === 'done' ? (
          <Result result={status.result} files={files} slug={slug} />
        ) : null}
      </div>
    </div>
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
      <input
        ref={picker}
        type="file"
        accept="application/pdf,.pdf"
        multiple={intake !== 'one'}
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          void add(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
      <Breadcrumb trail={[{ name: 'PDF', href: '/w/pdf/' }, { name: tool.name }]} />

      <div className="mt-4 flex items-center gap-3">
        <FormatIcon format="pdf" size={36} />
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

      {files.length < needed && !(intake === 'many' && files.length > 0) ? (
        <section
          aria-label="Add PDFs"
          className={[
            'recast-motion mt-6 flex flex-col items-center rounded-control border-2 border-dashed px-6 py-14 text-center',
            dropping ? 'border-accent-pdf bg-fill' : 'border-control',
          ].join(' ')}
        >
          <p className="text-[19px] font-semibold text-label">
            {intake === 'two'
              ? files.length === 0
                ? 'Drop the two PDFs to compare'
                : `Now the second PDF, to compare with ${files[0]!.name}`
              : intake === 'many'
                ? 'Drop the PDFs to merge'
                : 'Drop a PDF here'}
          </p>
          <p className="mt-2 max-w-[440px] text-[15px] text-secondary">
            It is read in this tab and never uploaded. Nothing leaves your device.
          </p>
          <PasteHint />
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              className={PRIMARY}
              onClick={() => picker.current?.click()}
            >
              {intake === 'one' ? 'Choose a PDF' : 'Choose PDFs'}
            </button>
            {files.length > 0 ? (
              <button type="button" className={BUTTON} onClick={() => setFiles([])}>
                Start over
              </button>
            ) : null}
          </div>
        </section>
      ) : (
        <div className="mt-6">
          <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="min-w-0 truncate text-[15px] text-label">
              {files.length === 1 ? (
                <>
                  <span className="font-semibold">{files[0]!.name}</span>{' '}
                  <span className="text-secondary">
                    {readable(files[0]!.size)}
                    {reading.state === 'ready' && reading.info.pages.length > 0
                      ? `, ${plural(reading.info.pages.length, 'page')}`
                      : ''}
                  </span>
                </>
              ) : (
                <span className="text-secondary">{plural(files.length, 'PDF')}</span>
              )}
            </p>
            <button
              type="button"
              className="recast-motion text-[14px] font-semibold text-plum-text underline-offset-4 hover:underline disabled:opacity-50"
              disabled={busy}
              onClick={() => {
                if (slug === 'annotate' && !mayDiscardMarks((m) => window.confirm(m)))
                  return;
                setFiles([]);
                setNotices([]);
              }}
            >
              {intake === 'one' ? 'Choose another PDF' : 'Start over'}
            </button>
          </div>
          <Reader
            reading={reading}
            slug={slug}
            render={(info) => (
              <Body
                files={files}
                info={info}
                busy={busy}
                run={run}
                outcome={outcome}
                setFiles={setFiles}
                addMore={() => picker.current?.click()}
                done={status.state === 'done'}
              />
            )}
          />
        </div>
      )}
    </div>
  );
}

/** Waits for the first PDF to be read, and stops at a password it cannot pass. */
function Reader({
  reading,
  slug,
  render,
}: {
  reading: Reading;
  slug: string;
  render: (info: PdfInfo) => ReactNode;
}) {
  if (reading.state === 'reading' || reading.state === 'empty') {
    return (
      <p role="status" className={HINT}>
        Reading the PDF…
      </p>
    );
  }
  if (reading.state === 'failed') {
    return <p className="text-[15px] text-label">{reading.message}</p>;
  }
  const { info } = reading;
  if (info.encrypted && slug !== 'unlock') {
    return (
      <Note>
        This PDF has a password, so its pages cannot be read until it is removed. If you
        know the password,{' '}
        <Link href="/w/pdf/unlock/" className="font-semibold text-plum-text underline">
          unlock it first
        </Link>
        , then bring the unlocked copy back here.
      </Note>
    );
  }
  if (!info.encrypted && slug === 'unlock') {
    return <Note>This PDF has no password, so there is nothing to unlock.</Note>;
  }
  return render(info);
}

function Result({
  result,
  files,
  slug,
}: {
  result: PdfToolResult;
  files: File[];
  slug: string;
}) {
  const count = result.files.length;
  return (
    <div className="space-y-3">
      {result.compare ? <CompareView result={result.compare} files={files} /> : null}
      {count > 0 ? (
        <>
          <p className="text-[15px] font-semibold text-label">
            {count === 1
              ? `${result.files[0]!.filename} is ready.`
              : `${count} files are ready.`}
          </p>
          {result.sizes ? (
            <p className="text-[15px] text-label">
              {readable(result.sizes.before)} before, {readable(result.sizes.after)} after
              {result.sizes.after < result.sizes.before
                ? `: ${Math.round((1 - result.sizes.after / result.sizes.before) * 100)}% smaller.`
                : '.'}
            </p>
          ) : null}
          <button
            type="button"
            className={`${BUTTON} w-full`}
            onClick={() => void downloadResult(result.files, zipName(files, slug))}
          >
            {count === 1 ? 'Download' : 'Download all as ZIP'}
          </button>
        </>
      ) : null}
      <JobWarnings warnings={result.warnings} />
    </div>
  );
}
