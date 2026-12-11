'use client';

import { useState } from 'react';
import { TOOL, plural } from '@/components/pdf/ui';
import type { CompareResult, DiffChunk } from '@/lib/pdf/types';

/** Lines shown around each change; the rest of an unchanged run folds away. */
const CONTEXT = 2;
const FIRST_SHOWN = 400;

/**
 * The text of two PDFs, side by side in one column: what only the first has is
 * marked removed, what only the second has is marked added. The marks are
 * words and signs as well as colour, so they survive a screen reader and a
 * printout.
 */
export default function CompareView({
  result,
  files,
}: {
  result: CompareResult;
  files: readonly File[];
}) {
  const [all, setAll] = useState(false);
  const a = files[0]?.name ?? 'the first PDF';
  const b = files[1]?.name ?? 'the second PDF';

  if (result.removed === 0 && result.added === 0) {
    return (
      <p className="text-[15px] font-semibold text-label">
        The text is the same in both PDFs: {plural(result.linesA, 'line')} each.
      </p>
    );
  }

  const rows = fold(result.chunks);
  const shown = all ? rows : rows.slice(0, FIRST_SHOWN);

  return (
    <div className="space-y-3">
      <p className="text-[15px] font-semibold text-label">
        {plural(result.removed, 'line')} only in {a}, {plural(result.added, 'line')} only
        in {b}.
      </p>
      <ol
        aria-label="Differences"
        className="max-h-[60vh] overflow-auto rounded-control border border-separator bg-canvas font-mono text-[13px]/[20px]"
      >
        {shown.map((row, index) =>
          row.kind === 'gap' ? (
            <li key={index} className="px-3 py-1 text-tertiary">
              {plural(row.count, 'unchanged line')}
            </li>
          ) : (
            <li
              key={index}
              className={[
                'flex gap-2 px-3',
                row.kind === 'removed'
                  ? 'bg-accent-pdf/10 text-accent-pdf'
                  : row.kind === 'added'
                    ? 'bg-accent-data/10 text-accent-data'
                    : 'text-secondary',
              ].join(' ')}
            >
              <span aria-hidden="true" className="w-3 shrink-0">
                {row.kind === 'removed' ? '−' : row.kind === 'added' ? '+' : ' '}
              </span>
              <span className="sr-only">
                {row.kind === 'removed'
                  ? `Only in ${a}, page ${row.page + 1}: `
                  : row.kind === 'added'
                    ? `Only in ${b}, page ${row.page + 1}: `
                    : ''}
              </span>
              <span className="min-w-0 whitespace-pre-wrap break-words">
                {row.text || ' '}
              </span>
              <span aria-hidden="true" className="ml-auto shrink-0 pl-2 text-tertiary">
                p{row.page + 1}
              </span>
            </li>
          ),
        )}
      </ol>
      {rows.length > shown.length ? (
        <button type="button" className={TOOL} onClick={() => setAll(true)}>
          Show all {rows.length} rows
        </button>
      ) : null}
    </div>
  );
}

type Row =
  | { kind: 'same' | 'removed' | 'added'; text: string; page: number }
  | { kind: 'gap'; count: number };

/** Keeps a few unchanged lines either side of each change, and folds the rest. */
function fold(chunks: readonly DiffChunk[]): Row[] {
  const rows: Row[] = [];
  chunks.forEach((chunk, i) => {
    if (chunk.kind !== 'same') {
      for (const line of chunk.lines) rows.push({ kind: chunk.kind, ...line });
      return;
    }
    const lines = chunk.lines;
    const head = i === 0 ? 0 : CONTEXT;
    const tail = i === chunks.length - 1 ? 0 : CONTEXT;
    if (lines.length <= head + tail + 1) {
      for (const line of lines) rows.push({ kind: 'same', ...line });
      return;
    }
    for (const line of lines.slice(0, head)) rows.push({ kind: 'same', ...line });
    rows.push({ kind: 'gap', count: lines.length - head - tail });
    for (const line of lines.slice(lines.length - tail))
      rows.push({ kind: 'same', ...line });
  });
  return rows;
}
