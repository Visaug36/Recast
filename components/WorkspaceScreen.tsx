'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import Breadcrumb from '@/components/Breadcrumb';
import DropZone from '@/components/DropZone';
import FormatIcon from '@/components/FormatIcon';
import FormatPicker from '@/components/FormatPicker';
import ToolIcon from '@/components/ToolIcon';
import JobList from '@/components/JobList';
import { downloadBlob, downloadResult, zipFiles } from '@/lib/files/download';
import { handOff } from '@/lib/handoff';
import { intake } from '@/lib/jobs/intake';
import { enqueue } from '@/lib/jobs/runner';
import { useJobs } from '@/lib/jobs/store';
import { remember } from '@/lib/recent';
import { FORMATS, FORMAT_LABEL, find, type Format } from '@/lib/registry';
import {
  IMAGES_TO_PDF,
  hrefOf,
  pairsFrom,
  pairsInto,
  workspace,
  type Workspace,
  type WorkspaceId,
} from '@/lib/workspaces';

type Tab = 'from' | 'to';

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const noSubscription = () => () => {};

/**
 * One workspace: pick what to make, drop files, and work through the queue.
 *
 * The queue is the same one the home page shows (one store, one worker, one
 * job at a time), so files dropped here and there end up in one list and
 * never run side by side.
 */
export default function WorkspaceScreen({ id }: { id: WorkspaceId }) {
  const ws = workspace(id)!;
  const router = useRouter();
  const jobs = useJobs((s) => s.jobs);
  const addJob = useJobs((s) => s.addJob);
  const setTarget = useJobs((s) => s.setTarget);
  const remove = useJobs((s) => s.remove);
  const retry = useJobs((s) => s.retry);
  const [notices, setNotices] = useState<string[]>([]);

  // What this workspace's formats can become, and what can become them.
  const outward = useMemo(
    () => FORMATS.filter((f) => pairsFrom(ws).some((p) => p.to === f)),
    [ws],
  );
  const inward = useMemo(() => [...ws.formats], [ws]);
  const sources = useMemo(
    () => FORMATS.filter((f) => pairsInto(ws).some((p) => p.from === f)),
    [ws],
  );

  // `?to=pdf` from the palette or a recent chip. The page is prerendered once
  // per workspace and the query only exists in the browser, so the server
  // reads it as empty.
  const search = useSyncExternalStore(
    noSubscription,
    () => window.location.search,
    () => '',
  );
  const asked = FORMATS.find((f) => f === new URLSearchParams(search).get('to'));
  const [picked, setPicked] = useState<{ tab: Tab; target?: Format } | null>(null);
  const tab: Tab =
    picked?.tab ??
    (asked && inward.includes(asked) && !outward.includes(asked) ? 'to' : 'from');
  const target = picked ? picked.target : asked;
  const setTab = (next: Tab) => setPicked({ tab: next, target });

  const options = tab === 'from' ? outward : inward;
  const chosen = target && options.includes(target) ? target : options[0];

  function choose(to: Format) {
    setPicked({ tab, target: to });
    // Every waiting file that can become the new target follows it.
    for (const job of useJobs.getState().jobs) {
      if (job.state === 'queued' && find(job.from, to)) setTarget(job.id, to);
    }
  }

  const onFiles = useCallback(
    async (files: File[]) => {
      const { problems, images } = await intake(files, addJob, chosen);
      setNotices(problems);
      if (images.length > 0) {
        handOff(images);
        router.push(IMAGES_TO_PDF.href);
      }
    },
    [addJob, chosen, router],
  );

  const start = useCallback(
    (jobId: string) => {
      const job = useJobs.getState().jobs.find((j) => j.id === jobId);
      if (job) {
        remember({
          id: `${job.from}-${job.to}`,
          name: `${capital(FORMAT_LABEL[job.from])} to ${FORMAT_LABEL[job.to]}`,
          href: `${hrefOf(ws)}?to=${job.to}`,
        });
      }
      enqueue(jobId);
    },
    [ws],
  );

  const onStartAll = useCallback(() => {
    for (const job of useJobs.getState().jobs) if (job.state === 'queued') start(job.id);
  }, [start]);

  const onDownload = useCallback((jobId: string) => {
    const job = useJobs.getState().jobs.find((j) => j.id === jobId);
    if (!job?.result) return;
    void downloadResult(job.result.files, `${job.file.name.replace(/\.[^.]+$/, '')}.zip`);
  }, []);

  const onDownloadAll = useCallback(() => {
    const files = useJobs.getState().jobs.flatMap((j) => j.result?.files ?? []);
    if (files.length === 1) downloadBlob(files[0]!.blob, files[0]!.filename);
    else if (files.length > 1)
      void zipFiles(files).then((blob) => downloadBlob(blob, `recast-${ws.id}.zip`));
  }, [ws]);

  const caveats =
    chosen && tab === 'from' && ws.formats[0]
      ? (find(ws.formats[0], chosen)?.caveats ?? [])
      : [];
  const done = jobs.filter((j) => j.state === 'done').length;

  if (ws.formats.length === 0) return <ToolsOnly id={id} />;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-10">
      <Breadcrumb trail={[{ name: ws.name }]} />

      <div className="mt-5 flex items-center gap-4">
        <FormatIcon format={ws.icon} size={44} />
        <div>
          <h1 className="text-title text-label">{ws.name}</h1>
          <p className={`mt-0.5 font-mono text-[13px] ${ws.accent.text}`}>
            {ws.formats.map((f) => `.${f}`).join(' ')}
          </p>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr] lg:items-start">
        <section
          aria-label="What to make"
          className="rounded-card border border-separator bg-surface p-4 shadow-card sm:p-6"
        >
          <div
            role="tablist"
            aria-label="Direction"
            className="flex gap-1 rounded-control bg-fill p-1"
          >
            {(['from', 'to'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                id={`tab-${t}`}
                aria-selected={tab === t}
                aria-controls="direction-panel"
                tabIndex={tab === t ? 0 : -1}
                onClick={() => setTab(t)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                    const next = t === 'from' ? 'to' : 'from';
                    setTab(next);
                    document.getElementById(`tab-${next}`)?.focus();
                  }
                }}
                className={[
                  'recast-motion flex-1 rounded-[10px] border-b-2 px-3 py-2 text-[15px] font-semibold',
                  tab === t
                    ? `${ws.accent.border} bg-surface text-label shadow-card`
                    : 'border-transparent text-secondary hover:text-label',
                ].join(' ')}
              >
                {t === 'from' ? `From ${ws.name}` : `To ${ws.name}`}
              </button>
            ))}
          </div>

          <div
            id="direction-panel"
            role="tabpanel"
            aria-labelledby={`tab-${tab}`}
            className="mt-4"
          >
            {chosen && options.length > 0 ? (
              <>
                <p className="mb-2 text-small text-secondary">
                  {tab === 'from' ? 'Convert to' : 'Make'}
                </p>
                <FormatPicker
                  value={chosen}
                  options={options}
                  onChange={choose}
                  label={tab === 'from' ? 'Convert to' : `Make ${ws.name} files as`}
                />
                {tab === 'to' && sources.length > 0 && (
                  <p className="mt-3 text-small text-secondary">
                    From {sources.map((f) => `.${f}`).join(' ')}
                  </p>
                )}
                {caveats.length > 0 && (
                  <ul className="mt-3 space-y-1">
                    {caveats.map((c) => (
                      <li key={c} className="text-small text-secondary">
                        {c}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className="text-small text-secondary">
                Nothing converts into {ws.name} yet.
              </p>
            )}
          </div>
        </section>

        <section aria-label="Queue">
          <DropZone onFiles={onFiles}>
            <span className="block text-[17px]/[1.3] font-bold text-label">
              Drop files here, or choose them
            </span>
            <span className="mt-1 block text-small text-secondary">
              Anywhere on this page works. Each file starts on the format chosen at left
              when it can become it.
            </span>
          </DropZone>

          {notices.length > 0 && (
            <ul role="status" className="mt-3 space-y-1">
              {notices.map((n) => (
                <li key={n} className="text-small text-secondary">
                  {n}
                </li>
              ))}
            </ul>
          )}

          <JobList
            jobs={jobs}
            onTarget={setTarget}
            onStart={start}
            onDownload={onDownload}
            onDownloadAll={onDownloadAll}
            onRemove={remove}
            onRetry={retry}
            onStartAll={onStartAll}
          />

          {jobs.length > 0 && (
            <p className="mt-4 text-small text-secondary">
              {done} of {jobs.length} done, one at a time. Files stay in this tab, and
              Recast converts one at a time so big files do not run out of memory.
            </p>
          )}
        </section>
      </div>

      {ws.tools.length > 0 ? (
        <section aria-labelledby="workspace-tools" className="mt-14">
          <h2 id="workspace-tools" className="text-heading text-label">
            {ws.tools.length === 1
              ? `One ${ws.name} tool`
              : `${ws.tools.length} ${ws.name} tools`}
          </h2>
          <p className="mt-1 text-[15px] text-secondary">
            For working on a {ws.name} rather than turning it into something else.
          </p>
          <ToolGrid tools={ws.tools} />
        </section>
      ) : null}
    </div>
  );
}

/** A workspace with tools and no registry formats, which today is Images. */
function ToolsOnly({ id }: { id: WorkspaceId }) {
  const ws = workspace(id)!;
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-10">
      <Breadcrumb trail={[{ name: ws.name }]} />
      <div className="mt-5 flex items-center gap-4">
        <FormatIcon format={ws.icon} size={44} />
        <h1 className="text-title text-label">{ws.name}</h1>
      </div>
      <ToolGrid tools={ws.tools} />
    </div>
  );
}

/** The tools a workspace has besides converting, as cards. */
function ToolGrid({ tools }: { tools: Workspace['tools'] }) {
  return (
    <ul className="mt-6 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
      {tools.map((tool) => (
        <li key={tool.id}>
          <Link
            href={tool.href}
            className="recast-lift group flex h-full items-start gap-4 rounded-card border border-separator bg-surface p-5 shadow-card hover:border-plum-edge"
          >
            <ToolIcon id={tool.id} fallback={tool.icon} size={44} />
            <span className="min-w-0 flex-1">
              <span className="block text-[17px]/[1.3] font-bold text-label">
                {tool.name}
              </span>
              <span className="mt-1 block text-[14px]/[1.5] text-secondary">
                {tool.blurb}
              </span>
            </span>
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="recast-motion mt-1 shrink-0 text-tertiary group-hover:translate-x-0.5 group-hover:text-plum-text"
            >
              <path
                d="M3.5 12h16M13.5 6l6 6-6 6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </Link>
        </li>
      ))}
    </ul>
  );
}
