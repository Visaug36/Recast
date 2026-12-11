import type { DiffChunk, CompareResult } from './types';

export interface Line {
  text: string;
  page: number;
}

/** Beyond this many differences, the two files are treated as unrelated. */
const MAX_EDITS = 4000;

/**
 * A line diff (Myers' algorithm): the shortest list of lines to remove from A
 * and add from B. Fast when the files mostly agree, which is when a compare is
 * useful; when they barely do, it stops and calls everything changed.
 */
export function diffLines(a: readonly Line[], b: readonly Line[]): CompareResult {
  const n = a.length;
  const m = b.length;
  const max = Math.min(n + m, MAX_EDITS);
  const offset = max + 1;
  let v = new Int32Array(2 * max + 3);
  const trace: Int32Array<ArrayBuffer>[] = [];
  let found = -1;

  // Skip the common start and end: most compares are of two near copies.
  let head = 0;
  while (head < n && head < m && a[head]!.text === b[head]!.text) head += 1;
  let tail = 0;
  while (
    tail < n - head &&
    tail < m - head &&
    a[n - 1 - tail]!.text === b[m - 1 - tail]!.text
  ) {
    tail += 1;
  }
  const A = a.slice(head, n - tail);
  const B = b.slice(head, m - tail);
  const N = A.length;
  const M = B.length;

  for (let d = 0; d <= Math.min(N + M, max); d += 1) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!)
          ? v[offset + k + 1]!
          : v[offset + k - 1]! + 1;
      let y = x - k;
      while (x < N && y < M && A[x]!.text === B[y]!.text) {
        x += 1;
        y += 1;
      }
      v[offset + k] = x;
      if (x >= N && y >= M) {
        found = d;
        break;
      }
    }
    if (found >= 0) break;
  }

  // Walk back through the trace to list the edits in order.
  type Op = { kind: DiffChunk['kind']; line: Line };
  const ops: Op[] = [];
  if (found < 0) {
    for (const line of A) ops.push({ kind: 'removed', line });
    for (const line of B) ops.push({ kind: 'added', line });
  } else {
    let x = N;
    let y = M;
    for (let d = found; d > 0; d -= 1) {
      v = trace[d]!;
      const k = x - y;
      const prevK =
        k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!) ? k + 1 : k - 1;
      const prevX = v[offset + prevK]!;
      const prevY = prevX - prevK;
      while (x > prevX && y > prevY) {
        ops.push({ kind: 'same', line: A[x - 1]! });
        x -= 1;
        y -= 1;
      }
      if (x === prevX) ops.push({ kind: 'added', line: B[y - 1]! });
      else ops.push({ kind: 'removed', line: A[x - 1]! });
      x = prevX;
      y = prevY;
    }
    while (x > 0 && y > 0) {
      ops.push({ kind: 'same', line: A[x - 1]! });
      x -= 1;
      y -= 1;
    }
    ops.reverse();
  }

  const all: Op[] = [
    ...a.slice(0, head).map((line) => ({ kind: 'same' as const, line })),
    ...ops,
    ...a.slice(n - tail).map((line) => ({ kind: 'same' as const, line })),
  ];

  const chunks: DiffChunk[] = [];
  for (const op of all) {
    const last = chunks.at(-1);
    if (last && last.kind === op.kind) last.lines.push(op.line);
    else chunks.push({ kind: op.kind, lines: [op.line] });
  }
  return {
    chunks,
    removed: all.filter((op) => op.kind === 'removed').length,
    added: all.filter((op) => op.kind === 'added').length,
    linesA: n,
    linesB: m,
  };
}
