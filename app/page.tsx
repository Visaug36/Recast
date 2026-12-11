'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import DropZone from '@/components/DropZone';
import FormatIcon from '@/components/FormatIcon';
import JobList from '@/components/JobList';
import OffOriginCount from '@/components/OffOriginCount';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import StaffMark from '@/components/StaffMark';
import { REPO_URL } from '@/lib/site';
import { downloadBlob, downloadResult, zipFiles } from '@/lib/files/download';
import { handOff, useHandOff } from '@/lib/handoff';
import { usePastedFiles } from '@/lib/paste';
import { intake } from '@/lib/jobs/intake';
import { enqueue } from '@/lib/jobs/runner';
import { useJobs } from '@/lib/jobs/store';
import { parseRecent, recentRaw } from '@/lib/recent';
import { FORMATS } from '@/lib/registry';
import { totals } from '@/lib/registry/matrix';
import { OCR_DOWNLOAD_MB } from '@/lib/ocr/types';
import { IMAGES_TO_PDF, WORKSPACES, allTools, hrefOf, summary } from '@/lib/workspaces';

const FORMAT_LINE = FORMATS.map((f) => `.${f}`).join(' ');

const noSubscription = () => () => {};

export default function Home() {
  const router = useRouter();
  const jobs = useJobs((state) => state.jobs);
  const addJob = useJobs((state) => state.addJob);
  const setTarget = useJobs((state) => state.setTarget);
  const remove = useJobs((state) => state.remove);
  const retry = useJobs((state) => state.retry);
  const [notices, setNotices] = useState<string[]>([]);
  const camera = useRef<HTMLInputElement>(null);
  const counts = totals();

  // The page is prerendered, and the server has no storage, so the server's
  // answer is "none" and the browser's is whatever this tab has stored.
  const recentText = useSyncExternalStore(noSubscription, recentRaw, () => '');
  const recent = useMemo(() => parseRecent(recentText), [recentText]);

  const onFiles = useCallback(
    async (files: File[]) => {
      const { problems, images } = await intake(files, addJob);
      setNotices(problems);
      // Photos are not documents; they go to the tool that takes photos, and
      // arrive there already on its page strip.
      if (images.length > 0) {
        handOff(images);
        router.push(IMAGES_TO_PDF.href);
      }
    },
    [addJob, router],
  );

  // Documents opened with Recast, or shared to it, arrive here to convert.
  useHandOff(onFiles);
  usePastedFiles(onFiles);

  const onDownload = useCallback(
    (id: string) => {
      const job = jobs.find((j) => j.id === id);
      if (!job?.result) return;
      const stem = job.file.name.replace(/\.[^.]+$/, '');
      void downloadResult(job.result.files, `${stem}.zip`);
    },
    [jobs],
  );

  const onDownloadAll = useCallback(() => {
    const files = jobs.flatMap((job) => job.result?.files ?? []);
    if (files.length === 0) return;
    if (files.length === 1) {
      downloadBlob(files[0]!.blob, files[0]!.filename);
      return;
    }
    void zipFiles(files).then((blob) => downloadBlob(blob, 'recast.zip'));
  }, [jobs]);

  const onStartAll = useCallback(() => {
    for (const job of jobs) if (job.state === 'queued') enqueue(job.id);
  }, [jobs]);

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />

      <main className="flex-1">
        {/* The plum field. Everything above the fold sits on it, so the first
            thing seen is the one thing that distinguishes this converter. */}
        <section className="bg-plum px-4 py-8 sm:px-10 sm:py-12">
          <div className="mx-auto grid max-w-6xl gap-8 lg:grid-cols-[1fr_540px] lg:items-start lg:gap-11">
            <div className="min-w-0">
              <p className="font-mono text-[13px]/[1.4] text-on-plum-soft">
                Recast 2 · everything runs in this tab
              </p>
              {/* 30px on a 390 phone and 44 on a 1280 desktop; 44px across
                  four lines is a wall. */}
              <h1 className="mt-3 max-w-[560px] text-[30px]/[1.12] font-extrabold tracking-[-0.025em] text-on-plum sm:text-hero">
                Convert, combine and fix files without uploading them.
              </h1>
              <p className="mt-4 max-w-[500px] text-lead text-on-plum-soft">
                Your browser reads and rewrites every file. Close the tab and nothing is
                left on any server, because nothing was ever sent.
              </p>

              <ul className="mt-6 flex flex-wrap gap-x-8 gap-y-3">
                {[
                  [String(counts.formats), 'formats'],
                  [String(counts.pairs), 'pairs'],
                  [String(allTools().length), 'tools'],
                  ['0', 'uploads'],
                ].map(([value, label]) => (
                  <li key={label} className="flex items-baseline gap-2">
                    <span className="font-mono text-[28px]/[1] font-semibold text-on-plum">
                      {value}
                    </span>
                    <span className="text-[14.5px] text-on-plum-soft">{label}</span>
                  </li>
                ))}
              </ul>

              <OffOriginCount />
            </div>

            <div className="rounded-control bg-surface p-4 sm:p-5">
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <h2 className="text-[17px] font-bold text-label">Just convert</h2>
                <span className="text-small text-secondary">
                  any file, any format it can become
                </span>
              </div>

              <DropZone onFiles={onFiles}>
                <DropArrow />
                <span className="mt-3 block text-[20px]/[1.3] font-bold text-label">
                  Drop files here
                </span>
                <span className="mt-1.5 block text-[14.5px]/[1.5] text-secondary">
                  Recast checks what each file really is, then shows only the formats it
                  can turn into.
                </span>
                <span className="mt-1.5 hidden text-[14px] text-secondary pointer-fine:block">
                  Or paste with Ctrl or Cmd and V.
                </span>
                <span className="mt-4 inline-flex h-[46px] items-center justify-center rounded-control bg-plum px-5 text-[15.5px] font-semibold text-on-plum">
                  Choose files
                </span>
                <span className="mt-3 block font-mono text-[13px]/[1.5] break-words text-secondary">
                  {FORMAT_LINE}
                </span>
              </DropZone>

              {/* A phone's camera, straight into Images to PDF. `capture`
                  asks for the rear camera; a desktop shows its file picker. */}
              <input
                ref={camera}
                type="file"
                accept="image/*"
                capture="environment"
                multiple
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? []);
                  event.target.value = '';
                  if (files.length > 0) void onFiles(files);
                }}
              />
              <button
                type="button"
                onClick={() => camera.current?.click()}
                className="recast-motion mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-control border border-control text-[15px] font-semibold text-label hover:border-plum"
              >
                <CameraMark />
                Take a photo
              </button>

              {notices.length > 0 && (
                <ul role="status" className="mt-4 space-y-1">
                  {notices.map((notice) => (
                    <li key={notice} className="text-small text-secondary">
                      {notice}
                    </li>
                  ))}
                </ul>
              )}

              {recent.length > 0 && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span className="text-small text-secondary">Recent</span>
                  {recent.map((tool) => (
                    <Link
                      key={tool.id}
                      href={tool.href}
                      className="recast-motion flex h-9 items-center rounded-chip border border-separator px-3 text-[14px] font-medium text-label hover:border-plum"
                    >
                      {tool.name}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {jobs.length > 0 && (
          <section className="mx-auto max-w-6xl px-4 pt-8 sm:px-10">
            <h2 className="text-section text-label">
              {jobs.length === 1 ? 'One document' : `${jobs.length} documents`} in this
              tab
            </h2>
            <p className="mt-1.5 max-w-prose text-body text-secondary">
              Nothing here has been uploaded. Closing the tab discards the queue, so
              download what you need first.
            </p>

            <JobList
              jobs={jobs}
              onTarget={setTarget}
              onStart={enqueue}
              onDownload={onDownload}
              onDownloadAll={onDownloadAll}
              onRemove={remove}
              onRetry={retry}
              onStartAll={onStartAll}
            />
          </section>
        )}

        <section id="workspaces" className="mx-auto max-w-6xl px-4 pt-11 sm:px-10">
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
            <div>
              <h2 className="text-title text-label">Workspaces</h2>
              <p className="mt-2 max-w-[620px] text-[16px]/[1.6] text-secondary">
                One place per kind of file, each with its own queue. Every pair is a real
                converter, and each one says what survives the trip.
              </p>
            </div>
            <Link
              href="/matrix"
              className="recast-motion flex items-center gap-2 py-3 text-[15px]/[20px] font-semibold text-plum-text"
            >
              Every pair in the matrix
              <RightArrow />
            </Link>
          </div>

          <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {WORKSPACES.map((ws) => (
              <li key={ws.id}>
                <Link
                  href={
                    ws.formats.length === 0 && ws.tools.length === 1
                      ? ws.tools[0]!.href
                      : hrefOf(ws)
                  }
                  className="recast-motion block h-full rounded-control border border-separator bg-surface p-4 hover:border-control"
                >
                  <div className="flex items-center gap-3">
                    <FormatIcon format={ws.icon} size={30} />
                    <span className="text-[17px]/[1.2] font-bold text-label">
                      {ws.name}
                    </span>
                  </div>
                  <span
                    aria-hidden="true"
                    className={`mt-3 block h-0.5 w-8 rounded-chip ${ws.accent.bg}`}
                  />
                  <p className="mt-3 text-[14px]/[1.45] text-secondary">{summary(ws)}</p>
                  {ws.formats.length > 0 && (
                    <p className={`mt-2 font-mono text-[12.5px]/[1.3] ${ws.accent.text}`}>
                      {ws.formats.map((f) => `.${f}`).join(' ')}
                    </p>
                  )}
                  {ws.id === 'images' && (
                    <p className={`mt-2 font-mono text-[12.5px]/[1.3] ${ws.accent.text}`}>
                      .jpg .png .webp .gif .avif .heic
                    </p>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section id="about" className="mx-auto max-w-6xl px-4 py-10 sm:px-10">
          <div className="flex max-w-[760px] gap-4">
            <span className="mt-0.5 shrink-0">
              <StaffMark size={30} />
            </span>
            <div>
              <h2 className="text-heading text-label">About</h2>
              <p className="mt-2 text-prose text-ink">
                Recast converts documents and photos in your browser. There is no server,
                no upload and no account. It is a static bundle, and once the page has
                loaded there is nothing on the other end to receive a file.
              </p>
              <p className="mt-2.5 text-prose text-ink">
                That is also what limits it. A conversion whose value is its visual layout
                needs a rendering engine too large to ship, so Recast refuses it rather
                than faking it, and{' '}
                <Link
                  href="/matrix"
                  className="recast-motion font-medium text-plum-text underline decoration-plum-edge underline-offset-4 hover:decoration-plum-text"
                >
                  the full matrix
                </Link>{' '}
                says which pairs those are and why.
              </p>
              <p className="mt-2.5 text-prose text-ink">
                Three things are still fetched while you work, all from this site: the
                engine for a pair the first time you convert with it, a Chinese or
                Japanese font the first time a document needs one, and the English text
                reader, about {OCR_DOWNLOAD_MB} MB, the first time you read text from a
                photo or scan. Everything else is already in the page, which is why the
                request count at the top of this page stays at zero.
              </p>
              <p className="mt-2.5 text-prose text-ink">
                After the first visit Recast keeps a copy of itself on this device, so it
                opens and works with no connection. It can be added to a phone&apos;s home
                screen or installed on a computer like an app, and on Android and in
                Chrome or Edge a file can be shared to it or opened with it. Files still
                never leave the device; the copy is only of the site.
              </p>
              <a
                href={REPO_URL}
                className="recast-motion mt-3 inline-block border-b border-plum-edge pb-1 font-mono text-[15px]/[1] font-medium text-plum-text"
              >
                github.com/Visaug36/Recast
              </a>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}

/* ---------------------------------------------------------------------------
   The interface's own marks, inline for the same reason the format tiles are:
   a page that makes no requests should not make one for a chevron.
   --------------------------------------------------------------------------- */

function CameraMark() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="shrink-0"
    >
      <g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round">
        <path d="M3 8.5a2 2 0 0 1 2-2h2.5l1.5-2.5h6l1.5 2.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        <circle cx="12" cy="13" r="3.6" />
      </g>
    </svg>
  );
}

function DropArrow() {
  return (
    <svg
      width="34"
      height="34"
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="mx-auto block text-plum"
    >
      <g fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
        <path d="M12 2.5v11" />
        <path d="M7.5 9.5 12 14l4.5-4.5" strokeLinejoin="round" />
        <path d="M3.5 15.5v4a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-4" />
      </g>
    </svg>
  );
}

function RightArrow() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M3.5 12h16M13.5 6l6 6-6 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
