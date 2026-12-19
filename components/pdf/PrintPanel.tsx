'use client';

import { useState } from 'react';
import Segmented from '@/components/images/Segmented';
import type { Panel } from '@/components/pdf/PdfToolScreen';
import { Alone } from '@/components/pdf/common';
import { Check, HINT, Note, PRIMARY, plural } from '@/components/pdf/ui';
import { bookletOrder } from '@/lib/pdf/order';
import type { Flip, PrintLayout, PrintPaper } from '@/lib/pdf/types';

type Kind = PrintLayout['kind'];

const KINDS: { value: Kind; label: string }[] = [
  { value: 'handouts', label: 'Handouts' },
  { value: 'n-up', label: 'Pages per sheet' },
  { value: 'booklet', label: 'Booklet' },
  { value: 'folded', label: 'Folded sheet' },
];

const WHAT: Record<Kind, string> = {
  handouts:
    'Slides or pages shrunk onto each page, with lines beside them for notes if you like.',
  'n-up': 'Several pages side by side on each sheet, to save paper.',
  booklet:
    'Sheets printed on both sides that you fold in half and staple in the middle, and the pages come out in order.',
  folded:
    'One double sheet, like a folded exam sheet (tarheyyi): four sides, front, inside left, inside right and back, in the right order once folded.',
};

const PER_PAGE = ([2, 3, 4, 6, 9] as const).map((value) => ({
  value,
  label: String(value),
}));
const PER_SHEET = ([2, 4, 6, 8, 9, 16] as const).map((value) => ({
  value,
  label: String(value),
}));

const SINGLE_PAPERS: { value: PrintPaper; label: string }[] = [
  { value: 'a4', label: 'A4' },
  { value: 'letter', label: 'Letter' },
  { value: 'a3', label: 'A3' },
];

/** For a sheet folded in half: the sheet, and what each half comes to. */
const DOUBLE_PAPERS: { value: PrintPaper; label: string }[] = [
  { value: 'a3', label: 'A3 (folds to A4)' },
  { value: 'a4', label: 'A4 (folds to A5)' },
  { value: 'tabloid', label: 'Tabloid (folds to Letter)' },
  { value: 'letter', label: 'Letter (folds in half)' },
];

const FLIPS: { value: Flip; label: string }[] = [
  { value: 'short', label: 'Short edge' },
  { value: 'long', label: 'Long edge' },
];

const ORIENTATIONS = [
  { value: 'auto', label: 'Best fit' },
  { value: 'portrait', label: 'Portrait' },
  { value: 'landscape', label: 'Landscape' },
] as const;

const ORDERS = [
  { value: 'rows', label: 'Across, then down' },
  { value: 'columns', label: 'Down, then across' },
] as const;

/** A sheet drawn as two halves, with the page numbers that land on each. */
function Sheet({ title, left, right }: { title: string; left: string; right: string }) {
  return (
    <figure className="min-w-0 flex-1">
      <figcaption className="text-[13px] font-semibold text-secondary">
        {title}
      </figcaption>
      <div className="mt-1 grid grid-cols-2 overflow-hidden rounded-control border border-control text-center text-[14px] text-label">
        <span className="border-r border-dashed border-control px-2 py-3">{left}</span>
        <span className="px-2 py-3">{right}</span>
      </div>
    </figure>
  );
}

const pagesWord = (list: number[]) =>
  list.length === 0
    ? 'blank'
    : list.length === 1
      ? `page ${list[0]! + 1}`
      : `pages ${list[0]! + 1}–${list.at(-1)! + 1}`;

export const PrintPanel: Panel = ({ files, info, busy, run, outcome }) => {
  const count = info.pages.length;
  const [kind, setKind] = useState<Kind>('handouts');
  const [perPage, setPerPage] = useState<2 | 3 | 4 | 6 | 9>(3);
  const [lines, setLines] = useState(true);
  const [perSheet, setPerSheet] = useState<2 | 4 | 6 | 8 | 9 | 16>(4);
  const [orientation, setOrientation] = useState<'auto' | 'portrait' | 'landscape'>(
    'auto',
  );
  const [order, setOrder] = useState<'rows' | 'columns'>('rows');
  const [borders, setBorders] = useState(true);
  const [single, setSingle] = useState<PrintPaper>('a4');
  const [double, setDouble] = useState<PrintPaper>('a3');
  const [flip, setFlip] = useState<Flip>('short');

  const layout: PrintLayout =
    kind === 'handouts'
      ? { kind, perPage, lines, paper: single }
      : kind === 'n-up'
        ? { kind, perSheet, paper: single, orientation, order, borders }
        : { kind, paper: double, flip };

  const sheetsOut =
    kind === 'handouts'
      ? Math.ceil(count / perPage)
      : kind === 'n-up'
        ? Math.ceil(count / perSheet)
        : kind === 'booklet'
          ? Math.max(1, Math.ceil(count / 4))
          : 1;

  const perSide = Math.ceil(count / 4);
  const side = (n: number) =>
    Array.from({ length: perSide }, (_, i) => n * perSide + i).filter((p) => p < count);

  return (
    <Alone>
      <Segmented
        label="Layout"
        value={kind}
        options={KINDS}
        disabled={busy}
        onChange={setKind}
      />
      <p className={HINT}>{WHAT[kind]}</p>

      {kind === 'handouts' ? (
        <>
          <Segmented
            label="Pages on each page"
            value={perPage}
            options={PER_PAGE}
            disabled={busy}
            onChange={setPerPage}
          />
          <Check
            label="Lines beside each page for notes"
            checked={lines}
            onChange={setLines}
            disabled={busy}
          />
        </>
      ) : null}

      {kind === 'n-up' ? (
        <>
          <Segmented
            label="Pages on each sheet"
            value={perSheet}
            options={PER_SHEET}
            disabled={busy}
            onChange={setPerSheet}
          />
          <Segmented
            label="Sheet"
            value={orientation}
            options={ORIENTATIONS}
            disabled={busy}
            onChange={setOrientation}
          />
          <Segmented
            label="Order"
            value={order}
            options={ORDERS}
            disabled={busy}
            onChange={setOrder}
          />
          <Check
            label="A thin border round each page"
            checked={borders}
            onChange={setBorders}
            disabled={busy}
          />
        </>
      ) : null}

      {kind === 'handouts' || kind === 'n-up' ? (
        <Segmented
          label="Paper"
          value={single}
          options={SINGLE_PAPERS}
          disabled={busy}
          onChange={setSingle}
        />
      ) : (
        <>
          <Segmented
            label="Sheet you print on"
            value={double}
            options={DOUBLE_PAPERS}
            disabled={busy}
            onChange={setDouble}
          />
          <Segmented
            label="Your printer flips the sheet on the"
            value={flip}
            options={FLIPS}
            disabled={busy}
            onChange={setFlip}
          />
          <p className={HINT}>
            Print on both sides. Most printers flip landscape sheets on the short edge; if
            the back comes out upside down, choose the other edge and print again.
          </p>
        </>
      )}

      {kind === 'booklet' ? (
        <div className="space-y-2">
          {bookletOrder(count)
            .slice(0, 4)
            .map((halves, i) => (
              <Sheet
                key={i}
                title={`Sheet ${Math.floor(i / 2) + 1}, ${i % 2 === 0 ? 'front' : 'back'}`}
                left={halves[0] === null ? 'blank' : `page ${halves[0]! + 1}`}
                right={halves[1] === null ? 'blank' : `page ${halves[1]! + 1}`}
              />
            ))}
          {count > 8 ? (
            <p className={HINT}>
              …and so on, {plural(Math.ceil(count / 4), 'sheet')} in all.
            </p>
          ) : null}
          <p className={HINT}>
            Stack the sheets in order, fold them in half together, and staple on the fold.
          </p>
        </div>
      ) : null}

      {kind === 'folded' ? (
        <div className="space-y-2">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Sheet
              title="Outside"
              left={`Back: ${pagesWord(side(3))}`}
              right={`Front: ${pagesWord(side(0))}`}
            />
            <Sheet
              title="Inside"
              left={`Inside left: ${pagesWord(side(1))}`}
              right={`Inside right: ${pagesWord(side(2))}`}
            />
          </div>
          <p className={HINT}>
            Fold the printed sheet in half along the dashed line, front outward.
          </p>
          {count > 4 ? (
            <Note>
              {plural(count, 'page')} on four sides means {perSide} to a side, drawn
              smaller.
            </Note>
          ) : null}
        </div>
      ) : null}

      {kind === 'booklet' && count < 2 ? (
        <Note>A booklet needs at least two pages. This PDF has one.</Note>
      ) : null}
      <button
        type="button"
        className={`${PRIMARY} w-full`}
        disabled={busy || (kind === 'booklet' && count < 2)}
        onClick={() => run({ tool: 'print', file: files[0]!, layout })}
      >
        {busy
          ? 'Laying out…'
          : `Make ${plural(sheetsOut, kind === 'handouts' ? 'page' : 'sheet')} to print`}
      </button>
      {outcome}
    </Alone>
  );
};
