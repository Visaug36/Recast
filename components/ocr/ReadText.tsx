'use client';

import PasteHint from '@/components/PasteHint';
import { useEffect, useId, useRef, useState } from 'react';
import Breadcrumb from '@/components/Breadcrumb';
import FormatIcon from '@/components/FormatIcon';
import JobWarnings from '@/components/JobWarnings';
import Segmented from '@/components/images/Segmented';
import { BUTTON, HINT, Note, PRIMARY, plural, readable } from '@/components/pdf/ui';
import { ocrCaution } from '@/lib/files/capacity';
import { downloadBlob, downloadResult } from '@/lib/files/download';
import { IMAGE_ACCEPT, sniffImage } from '@/lib/images/detect';
import { readText } from '@/lib/jobs/runner';
import {
  LOW_CONFIDENCE,
  OCR_DOWNLOAD_MB,
  type OcrOutput,
  type OcrResult,
} from '@/lib/ocr/types';
import { remember } from '@/lib/recent';
import type { Progress } from '@/lib/registry/types';
import { READ_TEXT, workspace } from '@/lib/workspaces';
import { useHandOff } from '@/lib/handoff';
import { usePastedFiles } from '@/lib/paste';

type Status =
  | { state: 'idle' }
  | { state: 'working'; progress?: Progress }
  | { state: 'done'; result: OcrResult; output: OcrOutput }
  | { state: 'failed'; message: string };

const OUTPUTS = [
  { value: 'txt', label: 'Text' },
  { value: 'pdf', label: 'Searchable PDF' },
  { value: 'docx', label: 'Word' },
] as const satisfies readonly { value: OcrOutput; label: string }[];

const accent = workspace('images')!.accent;

/** A picture Recast can decode, or a PDF, by the bytes rather than the name. */
async function canRead(file: File): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  return sniffImage(head) !== undefined || String.fromCharCode(...head).includes('%PDF-');
}

/** What the reader is doing, in a sentence. */
export function describe(progress: Progress | undefined): string {
  if (!progress || progress.phase === 'preparing') {
    if (progress?.total) {
      const mb = (n: number) => (n / (1024 * 1024)).toFixed(1);
      return `Getting the English reader ready: ${mb(progress.done ?? 0)} of ${mb(progress.total)} MB. This happens once.`;
    }
    return 'Getting the English reader ready…';
  }
  if (progress.phase === 'writing') return 'Writing the file…';
  const page = Math.min(progress.done ?? 1, progress.total ?? 1);
  const of = progress.total && progress.total > 1 ? ` ${page} of ${progress.total}` : '';
  const percent =
    progress.percent && progress.percent > 0 ? `, ${Math.round(progress.percent)}%` : '';
  return `Reading page${of}${percent}…`;
}

export default function ReadText() {
  const picker = useRef<HTMLInputElement>(null);
  const [files, setFilesState] = useState<File[]>([]);
  const [output, setOutput] = useState<OcrOutput>('txt');
  const [status, setStatus] = useState<Status>({ state: 'idle' });
  const [notices, setNotices] = useState<string[]>([]);
  const [dropping, setDropping] = useState(false);

  useEffect(() => {
    remember(READ_TEXT);
  }, []);

  function setFiles(next: File[]) {
    setFilesState(next);
    setStatus({ state: 'idle' });
  }

  // Files opened with Recast, or shared to it, arrive here.
  useHandOff(add);
  usePastedFiles(add);

  async function add(incoming: File[]) {
    const accepted: File[] = [];
    const refused: string[] = [];
    for (const file of incoming) {
      if (await canRead(file)) accepted.push(file);
      else
        refused.push(
          `${file.name} is not a photo or a PDF, so there is no text here to read from it.`,
        );
    }
    setNotices([...new Set(refused)]);
    if (accepted.length > 0) setFiles([...files, ...accepted]);
  }

  function run() {
    setStatus({ state: 'working' });
    void readText({ files, output }, (progress) =>
      setStatus((s) => (s.state === 'working' ? { state: 'working', progress } : s)),
    ).then((answer) =>
      setStatus(
        'error' in answer
          ? { state: 'failed', message: answer.error }
          : { state: 'done', result: answer.result, output },
      ),
    );
  }

  const busy = status.state === 'working';
  const caution = ocrCaution(files);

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
        if (!busy) void add(Array.from(event.dataTransfer.files));
      }}
    >
      <input
        ref={picker}
        type="file"
        accept={`${IMAGE_ACCEPT},application/pdf,.pdf`}
        multiple
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          void add(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
      <Breadcrumb
        trail={[{ name: 'Images', href: '/w/images/' }, { name: READ_TEXT.name }]}
      />

      <div className="mt-4 flex items-center gap-3">
        <FormatIcon format="img" size={36} />
        <div>
          <h1 className="text-title text-label">{READ_TEXT.name}</h1>
          <p className={`text-[14px] ${accent.text}`}>{READ_TEXT.blurb}</p>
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

      {files.length === 0 ? (
        <section
          aria-label="Add photos or PDFs"
          className={[
            'recast-motion mt-6 flex flex-col items-center rounded-control border-2 border-dashed px-6 py-14 text-center',
            dropping ? 'border-accent-images bg-fill' : 'border-control',
          ].join(' ')}
        >
          <p className="text-[19px] font-semibold text-label">
            Drop photos, scans or a scanned PDF
          </p>
          <p className="mt-2 max-w-[460px] text-[15px] text-secondary">
            English text is read in this tab and never uploaded. The reader is fetched
            from this site the first time, about {OCR_DOWNLOAD_MB} MB, and kept for use
            offline.
          </p>
          <PasteHint />
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              className={PRIMARY}
              onClick={() => picker.current?.click()}
            >
              Choose files
            </button>
          </div>
        </section>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <p className="text-[15px] text-label">
                {files.length === 1 ? (
                  <>
                    <span className="font-semibold">{files[0]!.name}</span>{' '}
                    <span className="text-secondary">{readable(files[0]!.size)}</span>
                  </>
                ) : (
                  <span className="text-secondary">
                    {plural(files.length, 'file')}, read in this order
                  </span>
                )}
              </p>
              <button
                type="button"
                className="recast-motion text-[14px] font-semibold text-plum-text underline-offset-4 hover:underline disabled:opacity-50"
                disabled={busy}
                onClick={() => picker.current?.click()}
              >
                Add more
              </button>
              <button
                type="button"
                className="recast-motion text-[14px] font-semibold text-plum-text underline-offset-4 hover:underline disabled:opacity-50"
                disabled={busy}
                onClick={() => {
                  setFiles([]);
                  setNotices([]);
                }}
              >
                Start over
              </button>
            </div>
            {files.length > 1 ? (
              <ol className="space-y-1 text-[14px] text-secondary">
                {files.map((file, i) => (
                  <li key={`${file.name}-${i}`}>
                    {i + 1}. {file.name}
                  </li>
                ))}
              </ol>
            ) : null}

            {status.state === 'done' ? (
              <Result result={status.result} output={status.output} />
            ) : null}
          </div>

          <div className="space-y-4 rounded-card border border-separator bg-surface p-4 shadow-card sm:p-6">
            <Segmented
              label="Make"
              value={output}
              options={OUTPUTS}
              disabled={busy}
              onChange={(value) => {
                setOutput(value);
                if (status.state !== 'working') setStatus({ state: 'idle' });
              }}
            />
            <p className={HINT}>
              {output === 'txt'
                ? 'Plain text you can edit and copy here, or download.'
                : output === 'pdf'
                  ? 'The same pages with the text laid invisibly over them, so it can be searched and selected. Pages that already have text are kept as they are.'
                  : 'A Word document with one paragraph for each block of text.'}
            </p>
            {caution ? <Note>{caution.message}</Note> : null}
            <button
              type="button"
              className={`${PRIMARY} w-full`}
              disabled={busy}
              onClick={run}
            >
              Read the text
            </button>
            <div aria-live="polite" className="space-y-2">
              {status.state === 'working' ? (
                <p className={HINT}>{describe(status.progress)}</p>
              ) : null}
              {status.state === 'failed' ? (
                <p className="text-[15px] text-label">{status.message}</p>
              ) : null}
              {status.state === 'done' ? <Summary result={status.result} /> : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** The confidence figure, said plainly, with the download. */
function Summary({ result }: { result: OcrResult }) {
  const file = result.files[0]!;
  return (
    <div className="space-y-3">
      <p className="text-[15px] font-semibold text-label">{file.filename} is ready.</p>
      <Confidence value={result.confidence} />
      <button
        type="button"
        className={`${BUTTON} w-full`}
        onClick={() => void downloadResult(result.files, file.filename)}
      >
        Download
      </button>
    </div>
  );
}

export function Confidence({ value }: { value: number | undefined }) {
  if (value === undefined) {
    return <p className="text-[15px] text-label">No text was found.</p>;
  }
  const low = value < LOW_CONFIDENCE;
  return (
    <p className="flex items-center gap-2 text-[15px] text-label">
      <span
        className={[
          'rounded-chip px-2 py-0.5 font-mono text-[13px] font-semibold',
          low ? 'bg-label text-canvas' : 'bg-fill text-label',
        ].join(' ')}
      >
        {value}%
      </span>
      {low ? 'Low confidence: check the text against the original.' : 'Confidence'}
    </p>
  );
}

/** The text that was read, to check, edit and copy, and any warnings. */
function Result({ result, output }: { result: OcrResult; output: OcrOutput }) {
  const id = useId();
  const [text, setText] = useState(result.text);
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-4">
      <JobWarnings warnings={result.warnings} />
      {result.text !== '' ? (
        <div>
          <label htmlFor={id} className="text-[13px] font-semibold text-secondary">
            {output === 'txt' ? 'The text, to check and edit' : 'The text that was read'}
          </label>
          <textarea
            id={id}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setCopied(false);
            }}
            readOnly={output !== 'txt'}
            spellCheck={output === 'txt'}
            rows={14}
            className="recast-motion mt-1.5 w-full rounded-control border border-control bg-canvas p-3 font-mono text-[14px]/[1.5] text-label"
          />
          {output !== 'txt' ? (
            <p className={HINT}>
              Edits here are not in the file. Choose Text to edit and download it.
            </p>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-3">
            <button
              type="button"
              className={BUTTON}
              onClick={() => {
                void navigator.clipboard?.writeText(text).then(() => setCopied(true));
              }}
            >
              {copied ? 'Copied' : 'Copy the text'}
            </button>
            {output === 'txt' && text !== result.text ? (
              <button
                type="button"
                className={BUTTON}
                onClick={() =>
                  downloadBlob(
                    new Blob([text], { type: 'text/plain;charset=utf-8' }),
                    result.files[0]!.filename,
                  )
                }
              >
                Download with your edits
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {result.pages.length > 1 ? (
        <details className="text-[14px] text-label">
          <summary className="cursor-pointer font-semibold">Confidence by page</summary>
          <ul className="mt-2 space-y-1">
            {result.pages.map((p) => (
              <li key={`${p.file}-${p.page}`} className="flex justify-between gap-4">
                <span className="text-secondary">
                  {result.pages.some((q) => q.file !== 0)
                    ? `File ${p.file + 1}, page ${p.page}`
                    : `Page ${p.page}`}
                </span>
                <span className="font-mono">
                  {p.kept ? 'kept' : p.words === 0 ? 'no text' : `${p.confidence}%`}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
