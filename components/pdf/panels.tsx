'use client';

import { AnnotatePanel } from '@/components/pdf/AnnotatePanel';
import { PrintPanel } from '@/components/pdf/PrintPanel';
import { useState } from 'react';
import Segmented from '@/components/images/Segmented';
import PageGrid, { type GridPage } from '@/components/pdf/PageGrid';
import type { Panel } from '@/components/pdf/PdfToolScreen';
import { Alone, PagesField, Split, usePages } from '@/components/pdf/common';
import {
  CropPanel,
  RedactPanel,
  SignPanel,
  StampPanel,
} from '@/components/pdf/panels-draw';
import { usePageImages } from '@/components/pdf/usePageImages';
import {
  Check,
  Field,
  HINT,
  INPUT,
  Note,
  PRIMARY,
  TOOL,
  plural,
  readable,
} from '@/components/pdf/ui';
import { parseRanges } from '@/lib/pdf/ranges';
import type {
  CompressLevel,
  MetaFields,
  PagePlan,
  Rotation,
  SplitMode,
} from '@/lib/pdf/types';

const turn = (rotation: Rotation, by: number): Rotation =>
  ((((rotation + by) % 360) + 360) % 360) as Rotation;

/* ---------------------------------------------------------------- organize */

interface OrgPage extends GridPage {
  width: number;
  height: number;
}

let blankCounter = 0;

const OrganizePanel: Panel = ({ files, info, busy, run, outcome }) => {
  const thumbs = usePageImages(files[0], 200);
  const [pages, setPages] = useState<OrgPage[]>(() =>
    info.pages.map((size, page) => ({
      id: `p${page}`,
      page,
      rotate: 0,
      ratio: size.width / size.height,
      width: size.width,
      height: size.height,
    })),
  );
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const shown = pages.map((p) => ({
    ...p,
    src: p.page === undefined ? undefined : thumbs.urls[p.page],
  }));
  const picked = pages.filter((p) => selected.has(p.id));

  function plan(of: readonly OrgPage[]): PagePlan[] {
    return of.map((p) =>
      p.page === undefined
        ? { kind: 'blank', width: p.width, height: p.height }
        : { kind: 'page', file: 0, page: p.page, rotate: p.rotate },
    );
  }

  function turnPicked(by: 90 | -90) {
    setPages((all) =>
      all.map((p) => (selected.has(p.id) ? { ...p, rotate: turn(p.rotate, by) } : p)),
    );
  }

  function addBlank() {
    setPages((all) => {
      const lastPicked = all.reduce((at, p, i) => (selected.has(p.id) ? i : at), -1);
      const at = lastPicked >= 0 ? lastPicked + 1 : all.length;
      const like = all[Math.max(0, at - 1)] ?? {
        width: 595,
        height: 842,
        rotate: 0 as Rotation,
      };
      const sideways = like.rotate === 90 || like.rotate === 270;
      const width = sideways ? like.height : like.width;
      const height = sideways ? like.width : like.height;
      const blank: OrgPage = {
        id: `b${blankCounter++}`,
        rotate: 0,
        ratio: width / height,
        width,
        height,
      };
      return [...all.slice(0, at), blank, ...all.slice(at)];
    });
  }

  return (
    <Split
      label="Pages"
      main={
        <>
          <div
            className="mb-3 flex flex-wrap items-center gap-2"
            role="toolbar"
            aria-label="Selected pages"
          >
            <button
              type="button"
              className={TOOL}
              disabled={busy}
              onClick={() =>
                setSelected(
                  picked.length === pages.length
                    ? new Set()
                    : new Set(pages.map((p) => p.id)),
                )
              }
            >
              {picked.length === pages.length && pages.length > 0
                ? 'Select none'
                : 'Select all'}
            </button>
            <button
              type="button"
              className={TOOL}
              disabled={busy || picked.length === 0}
              onClick={() => turnPicked(-90)}
            >
              Turn left
            </button>
            <button
              type="button"
              className={TOOL}
              disabled={busy || picked.length === 0}
              onClick={() => turnPicked(90)}
            >
              Turn right
            </button>
            <button
              type="button"
              className={TOOL}
              disabled={busy || picked.length === 0}
              onClick={() => {
                setPages((all) => all.filter((p) => !selected.has(p.id)));
                setSelected(new Set());
              }}
            >
              Remove
            </button>
            <button type="button" className={TOOL} disabled={busy} onClick={addBlank}>
              {picked.length > 0 ? 'Add a blank page after' : 'Add a blank page'}
            </button>
          </div>
          {thumbs.urls.length === 0 && !thumbs.error ? (
            <p role="status" className={`${HINT} mb-3`}>
              {thumbs.progress?.total
                ? `Drawing pages: ${thumbs.progress.done} of ${thumbs.progress.total}`
                : 'Drawing pages…'}
            </p>
          ) : null}
          {thumbs.error ? <p className={`${HINT} mb-3`}>{thumbs.error}</p> : null}
          <PageGrid
            pages={shown}
            selected={selected}
            disabled={busy}
            onToggle={(id) =>
              setSelected((s) => {
                const next = new Set(s);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
            onMove={(from, to) =>
              setPages((all) => {
                const next = [...all];
                const [moved] = next.splice(from, 1);
                next.splice(to, 0, moved!);
                return next;
              })
            }
            onTurn={(index, by) =>
              setPages((all) =>
                all.map((p, i) =>
                  i === index ? { ...p, rotate: turn(p.rotate, by) } : p,
                ),
              )
            }
            onRemove={(index) => setPages((all) => all.filter((_, i) => i !== index))}
          />
        </>
      }
      aside={
        <>
          <p className={HINT}>
            {plural(pages.length, 'page')} in the new PDF
            {picked.length > 0 ? `, ${picked.length} selected` : ''}. Tap a page to select
            it.
          </p>
          <button
            type="button"
            className={`${PRIMARY} w-full`}
            disabled={busy || pages.length === 0}
            onClick={() =>
              run({ tool: 'organize', files: [files[0]!], plan: plan(pages) })
            }
          >
            {busy ? 'Saving…' : 'Save PDF'}
          </button>
          <button
            type="button"
            className={`${TOOL} w-full`}
            disabled={busy || picked.length === 0}
            onClick={() =>
              run({ tool: 'organize', files: [files[0]!], plan: plan(picked) })
            }
          >
            {picked.length === 0
              ? 'Select pages to extract them'
              : `Extract ${plural(picked.length, 'selected page')} as a new PDF`}
          </button>
          {outcome}
        </>
      }
    />
  );
};

/* ------------------------------------------------------------------- merge */

const MergePanel: Panel = ({ files, busy, run, outcome, setFiles, addMore }) => {
  const [said, setSaid] = useState('');
  function move(from: number, to: number) {
    if (to < 0 || to >= files.length) return;
    const next = [...files];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved!);
    setFiles(next);
    setSaid(`${moved!.name} is now number ${to + 1} of ${files.length}.`);
  }
  return (
    <Alone>
      <ol aria-label="PDFs in merge order" className="space-y-2">
        {files.map((file, index) => (
          <li
            key={`${file.name}-${index}`}
            className="flex items-center gap-2 rounded-control border border-separator bg-canvas px-3 py-2"
          >
            <span className="w-6 font-mono text-[13px] text-secondary">{index + 1}</span>
            <span className="min-w-0 flex-1 truncate text-[15px] text-label">
              {file.name}
            </span>
            <span className="text-[13px] text-secondary">{readable(file.size)}</span>
            <button
              type="button"
              className={TOOL}
              aria-label={`Move ${file.name} up`}
              disabled={busy || index === 0}
              onClick={() => move(index, index - 1)}
            >
              ↑
            </button>
            <button
              type="button"
              className={TOOL}
              aria-label={`Move ${file.name} down`}
              disabled={busy || index === files.length - 1}
              onClick={() => move(index, index + 1)}
            >
              ↓
            </button>
            <button
              type="button"
              className={TOOL}
              aria-label={`Take ${file.name} out`}
              disabled={busy}
              onClick={() => setFiles(files.filter((_, i) => i !== index))}
            >
              ✕
            </button>
          </li>
        ))}
      </ol>
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
      <button type="button" className={TOOL} disabled={busy} onClick={addMore}>
        Add more PDFs
      </button>
      <button
        type="button"
        className={`${PRIMARY} w-full`}
        disabled={busy || files.length < 2}
        onClick={() => run({ tool: 'merge', files })}
      >
        {files.length < 2
          ? 'Add at least two PDFs'
          : busy
            ? 'Merging…'
            : `Merge ${files.length} PDFs`}
      </button>
      {outcome}
    </Alone>
  );
};

/* ------------------------------------------------------------------- split */

const SPLIT_MODES = [
  { value: 'ranges', label: 'By ranges' },
  { value: 'every', label: 'Every N pages' },
  { value: 'each', label: 'Every page' },
] as const;

const SplitPanel: Panel = ({ files, info, busy, run, outcome }) => {
  const count = info.pages.length;
  const [kind, setKind] = useState<SplitMode['kind']>('ranges');
  const [ranges, setRanges] = useState('');
  const [n, setN] = useState(2);
  const mode: SplitMode =
    kind === 'ranges' ? { kind, ranges } : kind === 'every' ? { kind, n } : { kind };
  let files_out = 0;
  let problem: string | undefined;
  if (kind === 'each') files_out = count;
  else if (kind === 'every') files_out = n >= 1 ? Math.ceil(count / Math.floor(n)) : 0;
  else if (ranges.trim()) {
    try {
      files_out = parseRanges(ranges, count).length;
    } catch (cause) {
      problem = cause instanceof Error ? cause.message : undefined;
    }
  }
  return (
    <Alone>
      <Segmented
        label="Split"
        value={kind}
        options={SPLIT_MODES}
        disabled={busy}
        onChange={setKind}
      />
      {kind === 'ranges' ? (
        <Field
          label="Ranges"
          hint={problem ?? 'Each range becomes its own PDF, like 1-3, 4-6, 7-.'}
        >
          {(props) => (
            <input
              {...props}
              className={INPUT}
              value={ranges}
              placeholder="1-3, 4-6, 7-"
              aria-invalid={problem ? true : undefined}
              disabled={busy}
              onChange={(event) => setRanges(event.target.value)}
            />
          )}
        </Field>
      ) : null}
      {kind === 'every' ? (
        <Field label="Pages in each PDF">
          {(props) => (
            <input
              {...props}
              type="number"
              min={1}
              max={count}
              className={INPUT}
              value={n}
              disabled={busy}
              onChange={(event) => setN(Number(event.target.value))}
            />
          )}
        </Field>
      ) : null}
      <p className={HINT}>
        {files_out > 0
          ? `${plural(count, 'page')} into ${plural(files_out, 'PDF')}${files_out > 1 ? ', in a ZIP' : ''}.`
          : `${plural(count, 'page')}.`}
      </p>
      <button
        type="button"
        className={`${PRIMARY} w-full`}
        disabled={busy || files_out === 0}
        onClick={() => run({ tool: 'split', file: files[0]!, mode })}
      >
        {busy ? 'Splitting…' : 'Split PDF'}
      </button>
      {outcome}
    </Alone>
  );
};

/* ---------------------------------------------------------------- compress */

const LEVELS = [
  { value: 'light', label: 'Light' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'strong', label: 'Strong' },
] as const;

const LEVEL_WORDS: Record<CompressLevel, string> = {
  light: 'Pictures stay sharp enough to print. Saves the least.',
  balanced: 'Pictures look the same on a screen. A good default.',
  strong: 'Pictures get softer, for sending by email. Saves the most.',
};

const CompressPanel: Panel = ({ files, busy, run, outcome }) => {
  const [level, setLevel] = useState<CompressLevel>('balanced');
  return (
    <Alone>
      <Segmented
        label="How much"
        value={level}
        options={LEVELS}
        disabled={busy}
        onChange={setLevel}
      />
      <p className={HINT}>{LEVEL_WORDS[level]}</p>
      <p className={HINT}>
        Compressing shrinks the pictures inside and packs the rest tighter. Text stays
        text, so a PDF of mostly words may not get much smaller.
      </p>
      <button
        type="button"
        className={`${PRIMARY} w-full`}
        disabled={busy}
        onClick={() => run({ tool: 'compress', file: files[0]!, level })}
      >
        {busy ? 'Compressing…' : `Compress ${readable(files[0]!.size)}`}
      </button>
      {outcome}
    </Alone>
  );
};

/* --------------------------------------------------------------- to images */

const FORMATS = [
  { value: 'jpg', label: 'JPG' },
  { value: 'png', label: 'PNG' },
] as const;

const DPIS = [
  { value: 72, label: '72' },
  { value: 150, label: '150' },
  { value: 300, label: '300' },
] as const;

const ImagesPanel: Panel = ({ files, info, busy, run, outcome }) => {
  const [format, setFormat] = useState<'jpg' | 'png'>('jpg');
  const [dpi, setDpi] = useState(150);
  const [pages, setPages] = useState('');
  const chosen = usePages(pages, info.pages.length);
  const count = chosen.pages?.size ?? 0;
  return (
    <Alone>
      <Segmented
        label="Format"
        value={format}
        options={FORMATS}
        disabled={busy}
        onChange={setFormat}
      />
      <p className={HINT}>
        {format === 'jpg'
          ? 'JPG files are smaller. Good for photos and for sharing.'
          : 'PNG files keep text and lines crisp, and are larger.'}
      </p>
      <Segmented
        label="Resolution (DPI)"
        value={dpi}
        options={DPIS}
        disabled={busy}
        onChange={setDpi}
      />
      <p className={HINT}>72 for a screen, 150 for most uses, 300 for printing.</p>
      <PagesField
        value={pages}
        onChange={setPages}
        problem={chosen.problem}
        pageCount={info.pages.length}
        disabled={busy}
      />
      <button
        type="button"
        className={`${PRIMARY} w-full`}
        disabled={busy || count === 0}
        onClick={() => run({ tool: 'images', file: files[0]!, format, dpi, pages })}
      >
        {busy
          ? 'Drawing pages…'
          : `Make ${plural(count, `${format.toUpperCase()} image`)}${count > 1 ? ' in a ZIP' : ''}`}
      </button>
      {outcome}
    </Alone>
  );
};

/* -------------------------------------------------------------------- fill */

const FillPanel: Panel = ({ files, info, busy, run, outcome }) => {
  const editable = info.fields.filter(
    (f) => f.kind !== 'button' && f.kind !== 'signature',
  );
  const [values, setValues] = useState<Record<string, string | boolean>>(() =>
    Object.fromEntries(editable.map((f) => [f.name, f.value])),
  );
  const [flatten, setFlatten] = useState(false);
  const set = (name: string, value: string | boolean) =>
    setValues((v) => ({ ...v, [name]: value }));

  if (editable.length === 0) {
    return (
      <Note>
        This PDF has no form fields to fill. If it is a scan or a flat form, Sign can
        place a picture on it, and Stamp can add text.
      </Note>
    );
  }
  return (
    <Alone>
      {info.xfa ? (
        <Note>
          This form also has an XFA version, which some readers show instead. Recast fills
          the standard fields and removes the XFA version, so every reader shows your
          answers.
        </Note>
      ) : null}
      <div className="space-y-4">
        {editable.map((field) => (
          <div key={field.name}>
            {field.kind === 'checkbox' ? (
              <Check
                label={field.name}
                checked={values[field.name] === true}
                disabled={busy || field.readOnly}
                onChange={(checked) => set(field.name, checked)}
              />
            ) : (
              <Field
                label={field.name}
                hint={field.readOnly ? 'This field is locked by the form.' : undefined}
              >
                {(props) =>
                  field.options && field.kind !== 'text' ? (
                    <select
                      {...props}
                      className={INPUT}
                      value={String(values[field.name] ?? '')}
                      disabled={busy || field.readOnly}
                      onChange={(event) => set(field.name, event.target.value)}
                    >
                      <option value="">Not chosen</option>
                      {field.options.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  ) : field.multiline ? (
                    <textarea
                      {...props}
                      rows={3}
                      className={`${INPUT} h-auto py-2`}
                      value={String(values[field.name] ?? '')}
                      disabled={busy || field.readOnly}
                      onChange={(event) => set(field.name, event.target.value)}
                    />
                  ) : (
                    <input
                      {...props}
                      className={INPUT}
                      value={String(values[field.name] ?? '')}
                      disabled={busy || field.readOnly}
                      onChange={(event) => set(field.name, event.target.value)}
                    />
                  )
                }
              </Field>
            )}
          </div>
        ))}
      </div>
      <Check
        label="Flatten, so the answers can no longer be changed"
        checked={flatten}
        disabled={busy}
        onChange={setFlatten}
      />
      <button
        type="button"
        className={`${PRIMARY} w-full`}
        disabled={busy}
        onClick={() => run({ tool: 'fill', file: files[0]!, values, flatten })}
      >
        {busy ? 'Filling…' : 'Save filled PDF'}
      </button>
      {outcome}
    </Alone>
  );
};

/* ---------------------------------------------------------------- metadata */

const META_LABELS: [keyof MetaFields, string][] = [
  ['title', 'Title'],
  ['author', 'Author'],
  ['subject', 'Subject'],
  ['keywords', 'Keywords'],
  ['creator', 'Made with'],
  ['producer', 'Saved by'],
];

const MetadataPanel: Panel = ({ files, info, busy, run, outcome }) => {
  const [fields, setFields] = useState<MetaFields>(info.metadata);
  const dates = [
    info.metadata.created &&
      `Created ${new Date(info.metadata.created).toLocaleString()}`,
    info.metadata.modified &&
      `changed ${new Date(info.metadata.modified).toLocaleString()}`,
  ].filter(Boolean);
  return (
    <Alone>
      <p className={HINT}>
        Details a PDF carries about itself. Readers show them, and they can say more than
        you meant to share, like your name or the app you used.
      </p>
      {META_LABELS.map(([key, name]) => (
        <Field key={key} label={name}>
          {(props) => (
            <input
              {...props}
              className={INPUT}
              value={fields[key]}
              disabled={busy}
              onChange={(event) =>
                setFields((f) => ({ ...f, [key]: event.target.value }))
              }
            />
          )}
        </Field>
      ))}
      {dates.length > 0 ? <p className={HINT}>{dates.join(', ')}.</p> : null}
      <button
        type="button"
        className={`${PRIMARY} w-full`}
        disabled={busy}
        onClick={() => run({ tool: 'metadata', file: files[0]!, fields, strip: false })}
      >
        Save these details
      </button>
      <button
        type="button"
        className={`${TOOL} w-full`}
        disabled={busy}
        onClick={() => run({ tool: 'metadata', file: files[0]!, fields, strip: true })}
      >
        Remove every detail, for privacy
      </button>
      {outcome}
    </Alone>
  );
};

/* ----------------------------------------------------------------- protect */

const ProtectPanel: Panel = ({ files, busy, run, outcome }) => {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [allow, setAllow] = useState({ print: true, copy: true, edit: false });
  const mismatch = again.length > 0 && again !== password;
  return (
    <Alone>
      <Field
        label="Password"
        hint="Anyone opening the PDF will need it. Recast cannot recover it for you."
      >
        {(props) => (
          <input
            {...props}
            type="password"
            autoComplete="new-password"
            className={INPUT}
            value={password}
            disabled={busy}
            onChange={(event) => setPassword(event.target.value)}
          />
        )}
      </Field>
      <Field
        label="The password again"
        hint={mismatch ? 'The two passwords are not the same.' : undefined}
      >
        {(props) => (
          <input
            {...props}
            type="password"
            autoComplete="new-password"
            className={INPUT}
            value={again}
            aria-invalid={mismatch ? true : undefined}
            disabled={busy}
            onChange={(event) => setAgain(event.target.value)}
          />
        )}
      </Field>
      <fieldset className="space-y-1">
        <legend className="text-[13px] font-semibold text-secondary">
          Once it is open, allow
        </legend>
        <Check
          label="Printing"
          checked={allow.print}
          disabled={busy}
          onChange={(print) => setAllow((a) => ({ ...a, print }))}
        />
        <Check
          label="Copying text"
          checked={allow.copy}
          disabled={busy}
          onChange={(copy) => setAllow((a) => ({ ...a, copy }))}
        />
        <Check
          label="Changes"
          checked={allow.edit}
          disabled={busy}
          onChange={(edit) => setAllow((a) => ({ ...a, edit }))}
        />
      </fieldset>
      <p className={HINT}>
        These limits are requests that most readers follow. The password itself is real
        encryption (AES-256).
      </p>
      <button
        type="button"
        className={`${PRIMARY} w-full`}
        disabled={busy || password.length === 0 || again !== password}
        onClick={() => run({ tool: 'protect', file: files[0]!, password, allow })}
      >
        {busy ? 'Locking…' : 'Add password'}
      </button>
      {outcome}
    </Alone>
  );
};

/* ------------------------------------------------------------------ unlock */

const UnlockPanel: Panel = ({ files, busy, run, outcome }) => {
  const [password, setPassword] = useState('');
  return (
    <Alone>
      <p className={HINT}>
        Removes the password from a PDF you can already open, so you are not asked for it
        again. It cannot guess a password you do not know.
      </p>
      <Field label="Password">
        {(props) => (
          <input
            {...props}
            type="password"
            autoComplete="current-password"
            className={INPUT}
            value={password}
            disabled={busy}
            onChange={(event) => setPassword(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && password)
                run({ tool: 'unlock', file: files[0]!, password });
            }}
          />
        )}
      </Field>
      <button
        type="button"
        className={`${PRIMARY} w-full`}
        disabled={busy || password.length === 0}
        onClick={() => run({ tool: 'unlock', file: files[0]!, password })}
      >
        {busy ? 'Unlocking…' : 'Remove password'}
      </button>
      {outcome}
    </Alone>
  );
};

/* ----------------------------------------------------------------- compare */

const ComparePanel: Panel = ({ files, busy, run, outcome, setFiles }) => {
  const [a, b] = files as [File, File];
  return (
    <section aria-label="Compare" className="space-y-4">
      <ol className="grid gap-2 sm:grid-cols-2">
        {[a, b].map((file, index) => (
          <li
            key={index}
            className="rounded-control border border-separator bg-surface px-4 py-3"
          >
            <p className="text-[13px] font-semibold text-secondary">
              {index === 0 ? 'First' : 'Second'}
            </p>
            <p className="truncate text-[15px] text-label">{file.name}</p>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={PRIMARY}
          disabled={busy}
          onClick={() => run({ tool: 'compare', a, b })}
        >
          {busy ? 'Comparing…' : 'Compare the text'}
        </button>
        <button
          type="button"
          className={TOOL}
          disabled={busy}
          onClick={() => setFiles([b, a])}
        >
          Swap first and second
        </button>
      </div>
      <p className={HINT}>
        Compares the words, line by line. Pictures, layout and scanned pages without text
        are not compared.
      </p>
      {outcome}
    </section>
  );
};

/** Every tool's panel, by its slug. */
export const PANELS: Record<string, Panel> = {
  organize: OrganizePanel,
  merge: MergePanel,
  split: SplitPanel,
  compress: CompressPanel,
  'to-images': ImagesPanel,
  stamp: StampPanel,
  crop: CropPanel,
  sign: SignPanel,
  fill: FillPanel,
  redact: RedactPanel,
  metadata: MetadataPanel,
  protect: ProtectPanel,
  unlock: UnlockPanel,
  compare: ComparePanel,
  annotate: AnnotatePanel,
  print: PrintPanel,
};
