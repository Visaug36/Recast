'use client';

import { useState } from 'react';
import Segmented from '@/components/images/Segmented';
import BoxEditor from '@/components/pdf/BoxEditor';
import type { Panel } from '@/components/pdf/PdfToolScreen';
import SignaturePad, { type Signature } from '@/components/pdf/SignaturePad';
import { Alone, PagesField, Pager, Split, usePages } from '@/components/pdf/common';
import { usePageImages } from '@/components/pdf/usePageImages';
import { Check, Field, HINT, INPUT, Note, PRIMARY, plural } from '@/components/pdf/ui';
import type {
  Align,
  Box,
  Corner,
  NumberStyle,
  PageBox,
  PdfInfo,
  StampSettings,
} from '@/lib/pdf/types';

/** Pixels across for the big page picture the box tools draw on. */
const PREVIEW = 1000;

const SELECT = INPUT;

function usePreview(file: File, info: PdfInfo, page: number) {
  const { urls } = usePageImages(file, PREVIEW, [page]);
  const size = info.pages[page] ?? { width: 595, height: 842 };
  return { src: urls[0], ratio: size.width / size.height };
}

/** Boxes kept per page, with the helpers every box tool needs. */
function usePageBoxes() {
  const [byPage, setByPage] = useState<Record<number, Box[]>>({});
  const all: PageBox[] = Object.entries(byPage).flatMap(([page, boxes]) =>
    boxes.map((box) => ({ ...box, page: Number(page) })),
  );
  const counts = Object.fromEntries(
    Object.entries(byPage).map(([p, b]) => [p, b.length]),
  );
  return {
    on: (page: number) => byPage[page] ?? [],
    set: (page: number, boxes: Box[]) => setByPage((m) => ({ ...m, [page]: boxes })),
    all,
    counts,
    pages: Object.values(counts).filter((n) => n > 0).length,
  };
}

/* ------------------------------------------------------------------- stamp */

const CORNERS: { value: Corner; label: string }[] = [
  { value: 'bottom-center', label: 'Bottom, centre' },
  { value: 'bottom-right', label: 'Bottom, right' },
  { value: 'bottom-left', label: 'Bottom, left' },
  { value: 'top-center', label: 'Top, centre' },
  { value: 'top-right', label: 'Top, right' },
  { value: 'top-left', label: 'Top, left' },
];

const STYLES: { value: NumberStyle; label: string }[] = [
  { value: 'n', label: '1' },
  { value: 'page-n', label: 'Page 1' },
  { value: 'n-of-total', label: '1 of 12' },
];

const ALIGNS = [
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Centre' },
  { value: 'right', label: 'Right' },
] as const;

const MARKS = [
  { value: 'none', label: 'None' },
  { value: 'text', label: 'Text' },
  { value: 'image', label: 'Picture' },
] as const;

export const StampPanel: Panel = ({ files, info, busy, run, outcome }) => {
  const [numbers, setNumbers] = useState(true);
  const [position, setPosition] = useState<Corner>('bottom-center');
  const [style, setStyle] = useState<NumberStyle>('n');
  const [start, setStart] = useState(1);
  const [header, setHeader] = useState({ on: false, text: '', align: 'center' as Align });
  const [footer, setFooter] = useState({ on: false, text: '', align: 'center' as Align });
  const [mark, setMark] = useState<'none' | 'text' | 'image'>('none');
  const [markText, setMarkText] = useState('Draft');
  const [opacity, setOpacity] = useState(25);
  const [size, setSize] = useState(60);
  const [diagonal, setDiagonal] = useState(true);
  const [picture, setPicture] = useState<Blob | null>(null);
  const [scale, setScale] = useState(50);
  const [pages, setPages] = useState('');
  const chosen = usePages(pages, info.pages.length);

  const settings: StampSettings = {
    pages,
    numbers: numbers ? { position, style, start } : undefined,
    header:
      header.on && header.text.trim()
        ? { text: header.text, align: header.align }
        : undefined,
    footer:
      footer.on && footer.text.trim()
        ? { text: footer.text, align: footer.align }
        : undefined,
    watermark:
      mark === 'text' && markText.trim()
        ? { kind: 'text', text: markText, opacity: opacity / 100, size, diagonal }
        : mark === 'image' && picture
          ? { kind: 'image', image: picture, opacity: opacity / 100, scale: scale / 100 }
          : undefined,
  };
  const anything = Boolean(
    settings.numbers || settings.header || settings.footer || settings.watermark,
  );

  return (
    <Alone>
      <Check
        label="Page numbers"
        checked={numbers}
        disabled={busy}
        onChange={setNumbers}
      />
      {numbers ? (
        <div className="grid gap-3 pl-7 sm:grid-cols-3">
          <Field label="Where">
            {(props) => (
              <select
                {...props}
                className={SELECT}
                value={position}
                disabled={busy}
                onChange={(e) => setPosition(e.target.value as Corner)}
              >
                {CORNERS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Looks like">
            {(props) => (
              <select
                {...props}
                className={SELECT}
                value={style}
                disabled={busy}
                onChange={(e) => setStyle(e.target.value as NumberStyle)}
              >
                {STYLES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="First number">
            {(props) => (
              <input
                {...props}
                type="number"
                min={0}
                className={INPUT}
                value={start}
                disabled={busy}
                onChange={(e) => setStart(Number(e.target.value))}
              />
            )}
          </Field>
        </div>
      ) : null}

      {(['header', 'footer'] as const).map((which) => {
        const value = which === 'header' ? header : footer;
        const set = which === 'header' ? setHeader : setFooter;
        return (
          <div key={which} className="space-y-3">
            <Check
              label={which === 'header' ? 'Header' : 'Footer'}
              checked={value.on}
              disabled={busy}
              onChange={(on) => set((v) => ({ ...v, on }))}
            />
            {value.on ? (
              <div className="space-y-3 pl-7">
                <Field
                  label={`${which === 'header' ? 'Header' : 'Footer'} text`}
                  hint="{page} and {total} become the page number and the page count."
                >
                  {(props) => (
                    <input
                      {...props}
                      className={INPUT}
                      value={value.text}
                      disabled={busy}
                      onChange={(e) => set((v) => ({ ...v, text: e.target.value }))}
                    />
                  )}
                </Field>
                <Segmented
                  label="Line up"
                  value={value.align}
                  options={ALIGNS}
                  disabled={busy}
                  onChange={(align) => set((v) => ({ ...v, align }))}
                />
              </div>
            ) : null}
          </div>
        );
      })}

      <Segmented
        label="Watermark"
        value={mark}
        options={MARKS}
        disabled={busy}
        onChange={setMark}
      />
      {mark === 'text' ? (
        <div className="space-y-3">
          <Field label="Watermark text">
            {(props) => (
              <input
                {...props}
                className={INPUT}
                value={markText}
                disabled={busy}
                onChange={(e) => setMarkText(e.target.value)}
              />
            )}
          </Field>
          <Field label={`Size: ${size} points`}>
            {(props) => (
              <input
                {...props}
                type="range"
                min={16}
                max={160}
                value={size}
                disabled={busy}
                className="w-full accent-[var(--plum)]"
                onChange={(e) => setSize(Number(e.target.value))}
              />
            )}
          </Field>
          <Check
            label="Across the page, corner to corner"
            checked={diagonal}
            disabled={busy}
            onChange={setDiagonal}
          />
        </div>
      ) : null}
      {mark === 'image' ? (
        <div className="space-y-3">
          <Field label="Picture" hint="PNG or JPEG.">
            {(props) => (
              <input
                {...props}
                type="file"
                accept="image/png,image/jpeg"
                disabled={busy}
                className="block w-full text-[15px] text-label file:mr-3 file:h-10 file:rounded-control file:border file:border-control file:bg-surface file:px-3 file:font-semibold file:text-label"
                onChange={(e) => setPicture(e.target.files?.[0] ?? null)}
              />
            )}
          </Field>
          <Field label={`Width: ${scale}% of the page`}>
            {(props) => (
              <input
                {...props}
                type="range"
                min={10}
                max={100}
                value={scale}
                disabled={busy}
                className="w-full accent-[var(--plum)]"
                onChange={(e) => setScale(Number(e.target.value))}
              />
            )}
          </Field>
        </div>
      ) : null}
      {mark !== 'none' ? (
        <Field label={`Opacity: ${opacity}%`}>
          {(props) => (
            <input
              {...props}
              type="range"
              min={5}
              max={100}
              value={opacity}
              disabled={busy}
              className="w-full accent-[var(--plum)]"
              onChange={(e) => setOpacity(Number(e.target.value))}
            />
          )}
        </Field>
      ) : null}

      <PagesField
        value={pages}
        onChange={setPages}
        problem={chosen.problem}
        pageCount={info.pages.length}
        disabled={busy}
        label="On pages"
      />
      <p className={HINT}>
        Text is drawn in a built-in font that covers Western European letters. Other
        scripts are not supported yet.
      </p>
      <button
        type="button"
        className={`${PRIMARY} w-full`}
        disabled={busy || !anything || !chosen.pages}
        onClick={() => run({ tool: 'stamp', file: files[0]!, settings })}
      >
        {!anything ? 'Choose something to add' : busy ? 'Stamping…' : 'Add to the PDF'}
      </button>
      {outcome}
    </Alone>
  );
};

/* -------------------------------------------------------------------- crop */

export const CropPanel: Panel = ({ files, info, busy, run, outcome }) => {
  const [page, setPage] = useState(0);
  const [box, setBox] = useState<Box[]>([]);
  const [pages, setPages] = useState('');
  const chosen = usePages(pages, info.pages.length);
  const preview = usePreview(files[0]!, info, page);
  return (
    <Split
      label="Crop area"
      main={
        <>
          <Pager page={page} count={info.pages.length} onPage={setPage} />
          <BoxEditor
            src={preview.src}
            ratio={preview.ratio}
            boxes={box}
            onChange={setBox}
            look="crop"
            noun="crop area"
            max={1}
            disabled={busy}
          />
        </>
      }
      aside={
        <>
          <p className={HINT}>
            Drag on the page to keep that part, or add a crop area and move it with the
            arrow keys. The same area is used on every page you choose.
          </p>
          <PagesField
            value={pages}
            onChange={setPages}
            problem={chosen.problem}
            pageCount={info.pages.length}
            disabled={busy}
            label="Crop pages"
          />
          <Note>
            Cropping hides the rest of the page in every reader, but it is still in the
            file. To remove something for good, use Redact.
          </Note>
          <button
            type="button"
            className={`${PRIMARY} w-full`}
            disabled={busy || box.length === 0 || !chosen.pages}
            onClick={() => run({ tool: 'crop', file: files[0]!, box: box[0]!, pages })}
          >
            {box.length === 0
              ? 'Draw the area to keep'
              : busy
                ? 'Cropping…'
                : `Crop ${plural(chosen.pages?.size ?? 0, 'page')}`}
          </button>
          {outcome}
        </>
      }
    />
  );
};

/* -------------------------------------------------------------------- sign */

export const SignPanel: Panel = ({ files, info, busy, run, outcome }) => {
  const [signature, setSignature] = useState<Signature | null>(null);
  const [page, setPage] = useState(info.pages.length - 1);
  const boxes = usePageBoxes();
  const preview = usePreview(files[0]!, info, page);
  return (
    <Split
      label="Place the signature"
      main={
        <>
          <Pager
            page={page}
            count={info.pages.length}
            onPage={setPage}
            marks={boxes.counts}
          />
          <BoxEditor
            src={preview.src}
            ratio={preview.ratio}
            boxes={boxes.on(page)}
            onChange={(next) => boxes.set(page, next)}
            look="sign"
            noun="signature"
            aspect={signature?.aspect}
            overlay={signature?.url}
            disabled={busy || !signature}
          />
        </>
      }
      aside={
        <>
          <SignaturePad onChange={setSignature} disabled={busy} />
          <p className={HINT}>
            {signature
              ? 'Now drag on the page where it goes, or add one and move it with the arrow keys. Shift and the arrows resize it.'
              : 'Make your signature first, then place it on the page.'}
          </p>
          <button
            type="button"
            className={`${PRIMARY} w-full`}
            disabled={busy || !signature || boxes.all.length === 0}
            onClick={() =>
              signature &&
              run({
                tool: 'sign',
                file: files[0]!,
                signature: signature.blob,
                placements: boxes.all,
              })
            }
          >
            {busy
              ? 'Signing…'
              : boxes.all.length > 1
                ? `Sign in ${boxes.all.length} places`
                : 'Sign the PDF'}
          </button>
          {outcome}
        </>
      }
    />
  );
};

/* ------------------------------------------------------------------ redact */

export const RedactPanel: Panel = ({ files, info, busy, run, outcome }) => {
  const [page, setPage] = useState(0);
  const boxes = usePageBoxes();
  const preview = usePreview(files[0]!, info, page);
  return (
    <Split
      label="Areas to black out"
      main={
        <>
          <Pager
            page={page}
            count={info.pages.length}
            onPage={setPage}
            marks={boxes.counts}
          />
          <BoxEditor
            src={preview.src}
            ratio={preview.ratio}
            boxes={boxes.on(page)}
            onChange={(next) => boxes.set(page, next)}
            look="redact"
            noun="black box"
            disabled={busy}
          />
        </>
      }
      aside={
        <>
          <p className={HINT}>
            Drag over anything to remove: text, pictures, signatures. Add a box and use
            the arrow keys if you prefer the keyboard.
          </p>
          <Note>
            This is real redaction. Each marked page is redrawn as a picture with the
            boxes burned in, so the hidden words are gone from the file, not just covered.
            Those pages lose their selectable text and links.
          </Note>
          <button
            type="button"
            className={`${PRIMARY} w-full`}
            disabled={busy || boxes.all.length === 0}
            onClick={() => run({ tool: 'redact', file: files[0]!, boxes: boxes.all })}
          >
            {boxes.all.length === 0
              ? 'Mark what to remove'
              : busy
                ? 'Redacting…'
                : `Redact ${plural(boxes.all.length, 'area')} on ${plural(boxes.pages, 'page')}`}
          </button>
          {outcome}
        </>
      }
    />
  );
};
