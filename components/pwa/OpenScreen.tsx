'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import ToolIcon from '@/components/ToolIcon';
import { HINT, plural, readable } from '@/components/pdf/ui';
import { acceptAttribute } from '@/lib/files/detect';
import { handOff } from '@/lib/handoff';
import { usePastedFiles } from '@/lib/paste';
import { IMAGE_ACCEPT } from '@/lib/images/detect';
import {
  choicesFor,
  kindOf,
  onLaunch,
  takeShared,
  type Choice,
  type Kind,
} from '@/lib/pwa/receive';

interface Received {
  file: File;
  kind: Kind;
}

type Arrival = { state: 'waiting' } | { state: 'here'; files: Received[] };

const KIND_LABEL: Record<Kind, string> = {
  image: 'photo',
  pdf: 'PDF',
  document: 'document',
  empty: 'empty',
  unknown: 'not a kind Recast opens',
};

/**
 * Where files land when they come from outside the page: shared to Recast from
 * another app, or opened with it from the file manager. It lists them and
 * offers the tools that can take them; the chosen tool opens with them
 * already loaded.
 */
export default function OpenScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const shared = params.get('shared');
  const [arrival, setArrival] = useState<Arrival>({ state: 'waiting' });
  const input = useRef<HTMLInputElement>(null);

  async function receive(files: File[]) {
    const kinds = await Promise.all(files.map(kindOf));
    setArrival({
      state: 'here',
      files: files.map((file, i) => ({ file, kind: kinds[i]! })),
    });
  }
  usePastedFiles(receive);

  useEffect(() => {
    let live = true;
    if (shared !== null) {
      void takeShared().then((files) => {
        if (live) void receive(files);
      });
    } else {
      onLaunch((files) => {
        if (live) void receive(files);
      });
      // Opened by hand, with nothing to open: say so instead of waiting forever.
      const timer = setTimeout(
        () =>
          live &&
          setArrival((a) => (a.state === 'waiting' ? { state: 'here', files: [] } : a)),
        600,
      );
      return () => {
        live = false;
        clearTimeout(timer);
      };
    }
    return () => {
      live = false;
    };
  }, [shared]);

  function choose(choice: Choice) {
    if (arrival.state !== 'here') return;
    handOff(
      arrival.files.filter((r) => choice.takes.includes(r.kind)).map((r) => r.file),
    );
    router.push(choice.tool.href);
  }

  const files = arrival.state === 'here' ? arrival.files : [];
  const choices = choicesFor(files.map((f) => f.kind));
  const unknown = files.filter((f) => f.kind === 'unknown' || f.kind === 'empty');
  const known = files.length - unknown.length;
  const takenBy = (choice: Choice) =>
    files.filter((f) => choice.takes.includes(f.kind)).length;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-10">
      <h1 className="text-[26px]/[1.2] font-extrabold tracking-[-0.02em] text-label">
        {arrival.state === 'waiting'
          ? 'Opening your files'
          : files.length === 0
            ? 'Nothing arrived to open'
            : `${plural(files.length, 'file')} ready`}
      </h1>
      <p className="mt-2 max-w-[620px] text-prose text-ink">
        {files.length === 0 && arrival.state === 'here'
          ? 'Files shared to Recast, or opened with it, show up here. You can also choose some now.'
          : 'They stay in this browser. Pick what to do with them.'}
      </p>

      {files.length > 0 && (
        <ul aria-label="Received files" className="mt-5 space-y-1.5">
          {files.map(({ file, kind }, i) => (
            <li
              key={`${file.name}-${i}`}
              className="flex items-baseline gap-2 text-[15px]"
            >
              <span className="min-w-0 truncate font-medium text-label">{file.name}</span>
              <span className={HINT}>
                {KIND_LABEL[kind]}, {readable(file.size)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {unknown.length > 0 && (
        <p role="status" className="mt-3 text-[14.5px] text-secondary">
          {unknown.length < files.length
            ? `${plural(unknown.length, 'file')} cannot be opened and will be left out.`
            : unknown.every((f) => f.kind === 'empty')
              ? `${unknown.length === 1 ? 'This file is' : 'These files are'} empty, so there is nothing to open.`
              : 'Recast cannot open these files. It reads documents, PDFs and photos.'}
        </p>
      )}

      {choices.length > 0 && (
        <ul
          aria-label="What to do with them"
          className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          {choices.map((choice) => (
            <li key={choice.tool.id}>
              <button
                type="button"
                onClick={() => choose(choice)}
                className="recast-lift flex h-full w-full items-start gap-4 rounded-card border border-separator bg-surface p-5 text-left shadow-card hover:border-plum-edge"
              >
                <ToolIcon id={choice.tool.id} fallback={choice.tool.icon} size={44} />
                <span>
                  <span className="block text-[17px] font-bold text-label">
                    {choice.tool.name}
                  </span>
                  <span className="mt-1 block text-[14px]/[1.45] text-secondary">
                    {choice.tool.blurb}
                  </span>
                  {takenBy(choice) < known && (
                    <span className="mt-1.5 block text-[14px] font-semibold text-plum-text">
                      Takes {takenBy(choice)} of the {known} files
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {arrival.state === 'here' && (
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <input
            ref={input}
            type="file"
            multiple
            accept={`${acceptAttribute()},${IMAGE_ACCEPT}`}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const list = Array.from(event.target.files ?? []);
              event.target.value = '';
              if (list.length > 0) void receive(list);
            }}
          />
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="recast-motion inline-flex h-11 items-center rounded-control border border-control px-4 text-[15px] font-semibold text-label hover:border-plum"
          >
            {files.length === 0 ? 'Choose files' : 'Choose other files'}
          </button>
          <Link
            href="/"
            className="text-[15px] font-medium text-plum-text underline underline-offset-4"
          >
            Go to the home page
          </Link>
        </div>
      )}
    </div>
  );
}
