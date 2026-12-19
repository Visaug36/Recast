'use client';

import { useEffect, useRef, useState } from 'react';
import Breadcrumb from '@/components/Breadcrumb';
import FormatIcon from '@/components/FormatIcon';
import Segmented from '@/components/images/Segmented';
import {
  BUTTON,
  Check,
  Field,
  HINT,
  INPUT,
  Note,
  PANEL,
  PRIMARY,
  TOOL,
  plural,
} from '@/components/pdf/ui';
import { downloadBlob, zipFiles } from '@/lib/files/download';
import { usePastedFiles } from '@/lib/paste';
import { useHandOff } from '@/lib/handoff';
import { remember } from '@/lib/recent';
import {
  ContentError,
  encode,
  type QrContent,
  type QrKind,
} from '@/lib/qr/content';
import {
  canvasToPng,
  decodeCanvas,
  logoFrom,
  pngToPdf,
  svgToCanvas,
} from '@/lib/qr/browser';
import { checkStyle, toSvg } from '@/lib/qr/render';
import {
  CENTRES_FOR,
  type CornerDotStyle,
  type CornerStyle,
  DEFAULT_STYLE,
  type DotStyle,
  type Level,
  type QrStyle,
  type Layout,
  TooLongError,
  layout,
} from '@/lib/qr/shapes';
import { QR_TOOLS, workspace } from '@/lib/workspaces';
import { MAX_BATCH, batchRows } from '@/lib/qr/batch';

const accent = workspace('qr')!.accent;

const KINDS: { value: QrKind; label: string }[] = [
  { value: 'link', label: 'Link' },
  { value: 'text', label: 'Text' },
  { value: 'wifi', label: 'Wi-Fi' },
  { value: 'contact', label: 'Contact' },
  { value: 'email', label: 'Email' },
  { value: 'sms', label: 'SMS' },
  { value: 'phone', label: 'Phone' },
  { value: 'location', label: 'Location' },
  { value: 'event', label: 'Event' },
];

const DOTS: { value: DotStyle; label: string }[] = [
  { value: 'square', label: 'Square' },
  { value: 'dots', label: 'Dots' },
  { value: 'rounded', label: 'Rounded' },
  { value: 'extra-rounded', label: 'Extra rounded' },
  { value: 'classy', label: 'Classy' },
];

const CORNERS: { value: CornerStyle; label: string }[] = [
  { value: 'square', label: 'Square' },
  { value: 'extra-rounded', label: 'Rounded' },
  { value: 'dot', label: 'Circle' },
];

const CENTRE_LABEL: Record<CornerDotStyle, string> = {
  square: 'Square',
  rounded: 'Rounded',
  dot: 'Dot',
};

const LEVELS: { value: Level; label: string }[] = [
  { value: 'L', label: 'Low' },
  { value: 'M', label: 'Medium' },
  { value: 'Q', label: 'High' },
  { value: 'H', label: 'Highest' },
];

const LOGO_SIZES = [
  { value: 0.18, label: 'Small' },
  { value: 0.24, label: 'Medium' },
  { value: 0.3, label: 'Large' },
];

const PNG_SIZES = [
  { value: 512, label: '512 px' },
  { value: 1024, label: '1024 px' },
  { value: 2048, label: '2048 px' },
];

const ANGLES = [
  { value: 0, label: 'Across' },
  { value: 45, label: 'Diagonal' },
  { value: 90, label: 'Down' },
];

type Fields = Record<string, string>;

type Built =
  | { problem: string; text?: undefined; shaped?: undefined; svg?: undefined }
  | { problem?: undefined; text: string; shaped: Layout; svg: string };

const EMPTY: Record<QrKind, Fields> = {
  link: { url: '' },
  text: { text: '' },
  wifi: { ssid: '', password: '', security: 'WPA', hidden: '' },
  contact: {
    first: '',
    last: '',
    phone: '',
    email: '',
    org: '',
    title: '',
    url: '',
    address: '',
    note: '',
  },
  email: { to: '', subject: '', body: '' },
  sms: { number: '', message: '' },
  phone: { number: '' },
  location: { lat: '', lng: '', as: 'geo' },
  event: { title: '', start: '', end: '', allDay: '', location: '', description: '' },
};

/** The fields of a kind, as a typed content for `encode`. */
function contentOf(kind: QrKind, f: Fields): QrContent {
  switch (kind) {
    case 'link':
      return { kind, url: f.url ?? '' };
    case 'text':
      return { kind, text: f.text ?? '' };
    case 'wifi':
      return {
        kind,
        ssid: f.ssid ?? '',
        password: f.password ?? '',
        security: (f.security as 'WPA' | 'WEP' | 'nopass') ?? 'WPA',
        hidden: f.hidden === 'yes',
      };
    case 'contact':
      return {
        kind,
        first: f.first ?? '',
        last: f.last ?? '',
        phone: f.phone ?? '',
        email: f.email ?? '',
        org: f.org ?? '',
        title: f.title ?? '',
        url: f.url ?? '',
        address: f.address ?? '',
        note: f.note ?? '',
      };
    case 'email':
      return { kind, to: f.to ?? '', subject: f.subject ?? '', body: f.body ?? '' };
    case 'sms':
      return { kind, number: f.number ?? '', message: f.message ?? '' };
    case 'phone':
      return { kind, number: f.number ?? '' };
    case 'location':
      return {
        kind,
        lat: f.lat ?? '',
        lng: f.lng ?? '',
        as: f.as === 'maps' ? 'maps' : 'geo',
      };
    case 'event':
      return {
        kind,
        title: f.title ?? '',
        start: f.start ?? '',
        end: f.end ?? '',
        allDay: f.allDay === 'yes',
        location: f.location ?? '',
        description: f.description ?? '',
      };
  }
}

export default function QrMaker({ batch = false }: { batch?: boolean }) {
  const tool = QR_TOOLS.find((t) => t.id === (batch ? 'qr-batch' : 'qr-make'))!;
  useEffect(() => remember(tool), [tool]);

  const [kind, setKind] = useState<QrKind>('link');
  const [fields, setFields] = useState<Record<QrKind, Fields>>(EMPTY);
  const [list, setList] = useState('');
  const [listIsCsv, setListIsCsv] = useState(false);
  const stopBatch = useRef(false);
  const [asLinks, setAsLinks] = useState(true);
  const [dots, setDots] = useState<DotStyle>('square');
  const [corners, setCorners] = useState<CornerStyle>('square');
  const [cornerDots, setCornerDots] = useState<CornerDotStyle>('square');
  const [color, setColor] = useState('#1f1b2d');
  const [gradient, setGradient] = useState(false);
  const [color2, setColor2] = useState('#6b2d6e');
  const [radial, setRadial] = useState(false);
  const [angle, setAngle] = useState(45);
  const [cornerOwn, setCornerOwn] = useState(false);
  const [cornerColor, setCornerColor] = useState('#c8332b');
  const [background, setBackground] = useState('#ffffff');
  const [clear, setClear] = useState(false);
  const [level, setLevel] = useState<Level>('M');
  const [logo, setLogo] = useState<{ url: string; aspect: number; name: string } | null>(
    null,
  );
  const [logoSize, setLogoSize] = useState(0.24);
  const [framed, setFramed] = useState(false);
  const [caption, setCaption] = useState('Scan me');
  const [frameColor, setFrameColor] = useState('#1f1b2d');
  const [captionColor, setCaptionColor] = useState('#ffffff');
  const [pngSize, setPngSize] = useState(1024);
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const logoPicker = useRef<HTMLInputElement>(null);
  const listPicker = useRef<HTMLInputElement>(null);

  const f = fields[kind];
  const set = (key: string, value: string) =>
    setFields((all) => ({ ...all, [kind]: { ...all[kind], [key]: value } }));

  const style: QrStyle = {
    ...DEFAULT_STYLE,
    dots,
    corners,
    cornerDots,
    color: gradient
      ? { type: radial ? 'radial' : 'linear', angle, from: color, to: color2 }
      : color,
    cornerColor: cornerOwn ? cornerColor : undefined,
    background: clear ? 'transparent' : background,
    level,
    logo: logo ? { aspect: logo.aspect, size: logoSize } : undefined,
    frame: framed ? { color: frameColor, caption, captionColor } : undefined,
  };

  const rows = batch ? batchRows(list, asLinks, listIsCsv) : [];

  // What the preview shows: the code itself, or the first of the list.
  const built = build();
  function build(): Built {
    let text: string;
    try {
      text = batch ? (rows[0]?.text ?? '') : encode(contentOf(kind, f!));
      if (!text)
        throw new ContentError(
          batch ? 'Add a line to the list first.' : 'Add something to the code first.',
        );
    } catch (cause) {
      return {
        problem:
          cause instanceof ContentError ? cause.message : 'This cannot go in a QR code.',
      };
    }
    try {
      const shaped = layout(text, style);
      return { text, shaped, svg: toSvg(shaped, style, 640, logo?.url) };
    } catch (cause) {
      return {
        problem:
          cause instanceof TooLongError ? cause.message : 'This cannot go in a QR code.',
      };
    }
  }

  const check = checkStyle(style);

  // Every drawing is read back before it can be downloaded: the promise is
  // that nothing offered fails to scan.
  const [verified, setVerified] = useState<{ svg: string; ok: boolean } | null>(null);
  const svg = built.svg;
  const shapedNow = built.shaped;
  const textNow = built.text;
  useEffect(() => {
    if (!svg || !shapedNow) return;
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const shaped = shapedNow;
        // About five pixels a module, which is how a phone sees a printed code.
        const width = shaped.width * 5;
        const canvas = await svgToCanvas(
          svg,
          width,
          (width * shaped.height) / shaped.width,
        );
        const read = await decodeCanvas(canvas, 4000);
        if (live) setVerified({ svg, ok: read === textNow });
      } catch {
        if (live) setVerified({ svg, ok: false });
      }
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [svg, shapedNow, textNow]);

  const state: 'empty' | 'blocked' | 'checking' | 'scans' | 'fails' = !svg
    ? 'empty'
    : check.problems.length > 0
      ? 'blocked'
      : verified?.svg !== svg
        ? 'checking'
        : verified.ok
          ? 'scans'
          : 'fails';
  const ready = state === 'scans';

  async function addLogo(file: File) {
    const made = await logoFrom(file);
    if (!made) {
      setSaid(`${file.name} could not be opened as a picture.`);
      return;
    }
    setLogo({ ...made, name: file.name });
    setSaid(
      'Logo added. Error correction is now at its highest, so the code still scans.',
    );
  }

  async function addList(file: File) {
    try {
      setList(await file.text());
      setListIsCsv(/\.csv$/i.test(file.name) || file.type === 'text/csv');
    } catch {
      setSaid(`${file.name} could not be read. Try saving it again, then choose it.`);
    }
  }

  usePastedFiles((files: File[]) => {
    const picture = files.find((x) => x.type.startsWith('image/'));
    const text = files.find(
      (x) => /\.(csv|txt)$/i.test(x.name) || x.type.startsWith('text/'),
    );
    if (batch && text) void addList(text);
    else if (picture) void addLogo(picture);
  });
  useHandOff((files: File[]) => {
    const text = files.find((x) => /\.(csv|txt)$/i.test(x.name));
    if (batch && text) void addList(text);
  });

  const stem = batch ? 'qr-codes' : `qr-${kind}`;

  /** Draws one code at the chosen size, with the same style. */
  async function drawn(text: string, size: number) {
    const shaped = layout(text, style);
    const svgText = toSvg(shaped, style, size, logo?.url);
    const canvas = await svgToCanvas(
      svgText,
      size,
      (size * shaped.height) / shaped.width,
    );
    return { svgText, canvas, shaped };
  }

  async function save(kindOut: 'png' | 'svg' | 'pdf') {
    if (!built.text || !built.shaped) return;
    setBusy(true);
    try {
      if (kindOut === 'svg') {
        downloadBlob(
          new Blob([toSvg(built.shaped, style, 1024, logo?.url)], {
            type: 'image/svg+xml',
          }),
          `${stem}.svg`,
        );
      } else {
        const size = kindOut === 'pdf' ? 2048 : pngSize;
        const { canvas, shaped } = await drawn(built.text, size);
        const png = await canvasToPng(canvas);
        if (kindOut === 'png') downloadBlob(png, `${stem}.png`);
        else {
          // About 6 cm across, the size codes are usually printed at.
          const width = 170;
          downloadBlob(
            await pngToPdf(png, width, (width * shaped.height) / shaped.width),
            `${stem}.pdf`,
          );
        }
      }
      setSaid(`Saved as ${kindOut.toUpperCase()}.`);
    } catch {
      setSaid('Recast could not save the code. Try again, or another format.');
    } finally {
      setBusy(false);
    }
  }

  async function saveAll() {
    if (rows.length === 0) return;
    if (rows.length > MAX_BATCH) {
      setSaid(
        `That is ${rows.length.toLocaleString()} codes. One ZIP holds up to ${MAX_BATCH.toLocaleString()}; split the list and save it in parts.`,
      );
      return;
    }
    setBusy(true);
    stopBatch.current = false;
    const files = [];
    const failed: string[] = [];
    let stopped = false;
    try {
      for (const [i, row] of rows.entries()) {
        if (stopBatch.current) {
          stopped = true;
          break;
        }
        setSaid(`Making code ${i + 1} of ${rows.length}…`);
        // One row that fails is named and left out; it never ends the batch.
        try {
          let made;
          try {
            made = await drawn(row.text, pngSize);
          } catch (cause) {
            failed.push(
              cause instanceof TooLongError
                ? `${row.name} is too long for a code`
                : `${row.name} could not be drawn`,
            );
            continue;
          }
          // Each one is read back too, not only the first.
          const read = await decodeCanvas(made.canvas, 4000);
          if (read !== row.text) {
            failed.push(`${row.name} did not scan when checked`);
            continue;
          }
          files.push({
            blob: await canvasToPng(made.canvas),
            filename: `${row.name}.png`,
          });
          files.push({
            blob: new Blob([toSvg(made.shaped, style, 1024, logo?.url)], {
              type: 'image/svg+xml',
            }),
            filename: `${row.name}.svg`,
          });
        } catch {
          failed.push(`${row.name} could not be made`);
        }
      }
      if (files.length > 0) downloadBlob(await zipFiles(files), `${stem}.zip`);
      const made = files.length / 2;
      setSaid(
        made === 0
          ? `No codes were saved.${failed.length ? ` ${failed.join('; ')}.` : ''}`
          : `${plural(made, 'code')} saved as PNG and SVG in one ZIP.${stopped ? ' Stopped before the end of the list.' : ''}${failed.length ? ` Left out: ${failed.join('; ')}.` : ''}`,
      );
    } catch {
      setSaid('Recast could not put the codes in a ZIP. Try again, or a shorter list.');
    } finally {
      setBusy(false);
    }
  }

  const field = (
    key: string,
    label: string,
    props: {
      type?: string;
      hint?: string;
      placeholder?: string;
      inputMode?: 'url' | 'email' | 'tel' | 'decimal';
    } = {},
  ) => (
    <Field label={label} hint={props.hint}>
      {(a) => (
        <input
          {...a}
          className={INPUT}
          type={props.type ?? 'text'}
          inputMode={props.inputMode}
          placeholder={props.placeholder}
          value={f?.[key] ?? ''}
          onChange={(event) => set(key, event.target.value)}
        />
      )}
    </Field>
  );
  const area = (key: string, label: string, rows = 3) => (
    <Field label={label}>
      {(a) => (
        <textarea
          {...a}
          rows={rows}
          className={`${INPUT} h-auto py-2`}
          value={f?.[key] ?? ''}
          onChange={(event) => set(key, event.target.value)}
        />
      )}
    </Field>
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-10">
      <Breadcrumb trail={[{ name: 'QR Studio', href: '/w/qr/' }, { name: tool.name }]} />
      <div className="mt-4 flex items-center gap-3">
        <FormatIcon format="qr" size={36} />
        <div>
          <h1 className="text-title text-label">{tool.name}</h1>
          <p className={`text-[14px] ${accent.text}`}>{tool.blurb}</p>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px] lg:items-start">
        <div className="min-w-0 space-y-6">
          <section aria-label="What the code holds" className={PANEL}>
            {batch ? (
              <>
                <Field
                  label="One code for each line"
                  hint="A link or text on each line. A CSV works too: the first column is what goes in the code, the second, if there is one, names its file."
                >
                  {(a) => (
                    <textarea
                      {...a}
                      rows={6}
                      className={`${INPUT} h-auto py-2 font-mono text-[14px]`}
                      placeholder={
                        'https://example.com/menu,menu\nhttps://example.com/wifi,wifi'
                      }
                      value={list}
                      onChange={(event) => {
                        setList(event.target.value);
                        if (!event.target.value.trim()) setListIsCsv(false);
                      }}
                    />
                  )}
                </Field>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    className={TOOL}
                    onClick={() => listPicker.current?.click()}
                  >
                    Choose a CSV or text file
                  </button>
                  <input
                    ref={listPicker}
                    type="file"
                    accept=".csv,.txt,text/csv,text/plain"
                    hidden
                    aria-hidden="true"
                    tabIndex={-1}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      if (file) void addList(file);
                    }}
                  />
                  <Check
                    label="Each line is a link"
                    checked={asLinks}
                    onChange={setAsLinks}
                  />
                </div>
                <p className={HINT}>
                  {rows.length === 0
                    ? 'No codes yet.'
                    : `${plural(rows.length, 'code')} to make.`}
                </p>
              </>
            ) : (
              <>
                <Segmented
                  label="Kind of code"
                  value={kind}
                  options={KINDS}
                  onChange={setKind}
                />
                {kind === 'link'
                  ? field('url', 'Link', {
                      inputMode: 'url',
                      placeholder: 'https://example.com',
                      hint: 'Without https://, it is added for you.',
                    })
                  : null}
                {kind === 'text' ? area('text', 'Text', 4) : null}
                {kind === 'wifi' ? (
                  <>
                    {field('ssid', 'Network name')}
                    <Segmented
                      label="Security"
                      value={(f?.security as string) || 'WPA'}
                      options={[
                        { value: 'WPA', label: 'WPA, WPA2 or WPA3' },
                        { value: 'WEP', label: 'WEP' },
                        { value: 'nopass', label: 'None' },
                      ]}
                      onChange={(v) => set('security', v)}
                    />
                    {f?.security !== 'nopass' ? field('password', 'Password') : null}
                    <Check
                      label="The network is hidden"
                      checked={f?.hidden === 'yes'}
                      onChange={(v) => set('hidden', v ? 'yes' : '')}
                    />
                  </>
                ) : null}
                {kind === 'contact' ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {field('first', 'First name')}
                    {field('last', 'Last name')}
                    {field('phone', 'Phone', { type: 'tel', inputMode: 'tel' })}
                    {field('email', 'Email', { type: 'email', inputMode: 'email' })}
                    {field('org', 'Organisation')}
                    {field('title', 'Job title')}
                    {field('url', 'Website', { inputMode: 'url' })}
                    {field('address', 'Address')}
                    <div className="sm:col-span-2">{area('note', 'Note', 2)}</div>
                  </div>
                ) : null}
                {kind === 'email' ? (
                  <>
                    {field('to', 'To', { type: 'email', inputMode: 'email' })}
                    {field('subject', 'Subject')}
                    {area('body', 'Message')}
                  </>
                ) : null}
                {kind === 'sms' ? (
                  <>
                    {field('number', 'Phone number', { type: 'tel', inputMode: 'tel' })}
                    {area('message', 'Message')}
                  </>
                ) : null}
                {kind === 'phone'
                  ? field('number', 'Phone number', { type: 'tel', inputMode: 'tel' })
                  : null}
                {kind === 'location' ? (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {field('lat', 'Latitude', {
                        inputMode: 'decimal',
                        placeholder: '33.8938',
                      })}
                      {field('lng', 'Longitude', {
                        inputMode: 'decimal',
                        placeholder: '35.5018',
                      })}
                    </div>
                    <Segmented
                      label="Opens in"
                      value={f?.as === 'maps' ? 'maps' : 'geo'}
                      options={[
                        { value: 'geo', label: 'The phone’s map app' },
                        { value: 'maps', label: 'Google Maps, on any phone' },
                      ]}
                      onChange={(v) => set('as', v)}
                    />
                  </>
                ) : null}
                {kind === 'event' ? (
                  <>
                    {field('title', 'Title')}
                    <Check
                      label="All day"
                      checked={f?.allDay === 'yes'}
                      onChange={(v) => set('allDay', v ? 'yes' : '')}
                    />
                    <div className="grid gap-3 sm:grid-cols-2">
                      {field('start', 'Starts', {
                        type: f?.allDay === 'yes' ? 'date' : 'datetime-local',
                      })}
                      {field('end', 'Ends', {
                        type: f?.allDay === 'yes' ? 'date' : 'datetime-local',
                      })}
                    </div>
                    {field('location', 'Where')}
                    {area('description', 'Details', 2)}
                  </>
                ) : null}
              </>
            )}
          </section>

          <section aria-label="Style" className={PANEL}>
            <Segmented label="Dots" value={dots} options={DOTS} onChange={setDots} />
            <Segmented
              label="Corners"
              value={corners}
              options={CORNERS}
              onChange={(v) => {
                setCorners(v);
                if (!CENTRES_FOR[v].includes(cornerDots))
                  setCornerDots(CENTRES_FOR[v][0]!);
              }}
            />
            <Segmented
              label="Corner centres"
              value={cornerDots}
              options={CENTRES_FOR[corners].map((value) => ({
                value,
                label: CENTRE_LABEL[value],
              }))}
              onChange={setCornerDots}
            />
            <p className={HINT}>Only centres that scan with these corners are offered.</p>
            <div className="flex flex-wrap items-end gap-4">
              <ColourField
                label={gradient ? 'Colour, from' : 'Code colour'}
                value={color}
                onChange={setColor}
              />
              {gradient ? (
                <ColourField label="Colour, to" value={color2} onChange={setColor2} />
              ) : null}
              <ColourField
                label="Background"
                value={background}
                onChange={setBackground}
                disabled={clear}
              />
            </div>
            <Check label="A gradient" checked={gradient} onChange={setGradient} />
            {gradient ? (
              <div className="flex flex-wrap gap-4">
                <Segmented
                  label="Shape"
                  value={radial ? 'radial' : 'linear'}
                  options={[
                    { value: 'linear', label: 'Straight' },
                    { value: 'radial', label: 'Round' },
                  ]}
                  onChange={(v) => setRadial(v === 'radial')}
                />
                {!radial ? (
                  <Segmented
                    label="Direction"
                    value={angle}
                    options={ANGLES}
                    onChange={setAngle}
                  />
                ) : null}
              </div>
            ) : null}
            <Check
              label="Corners in another colour"
              checked={cornerOwn}
              onChange={setCornerOwn}
            />
            {cornerOwn ? (
              <ColourField
                label="Corner colour"
                value={cornerColor}
                onChange={setCornerColor}
              />
            ) : null}
            <Check label="See-through background" checked={clear} onChange={setClear} />

            <div className="space-y-2">
              <p className="text-[13px] font-semibold text-secondary">
                Logo in the middle
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={TOOL}
                  onClick={() => logoPicker.current?.click()}
                >
                  {logo ? 'Choose another logo' : 'Choose a logo'}
                </button>
                {logo ? (
                  <button type="button" className={TOOL} onClick={() => setLogo(null)}>
                    Remove the logo
                  </button>
                ) : null}
                <input
                  ref={logoPicker}
                  type="file"
                  accept="image/*"
                  hidden
                  aria-hidden="true"
                  tabIndex={-1}
                  data-testid="logo-picker"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void addLogo(file);
                  }}
                />
              </div>
              {logo ? (
                <Segmented
                  label="Logo size"
                  value={logoSize}
                  options={LOGO_SIZES}
                  onChange={setLogoSize}
                />
              ) : null}
            </div>

            <Check label="A frame with a caption" checked={framed} onChange={setFramed} />
            {framed ? (
              <div className="flex flex-wrap items-end gap-4">
                <Field label="Caption">
                  {(a) => (
                    <input
                      {...a}
                      className={INPUT}
                      maxLength={24}
                      value={caption}
                      onChange={(event) => setCaption(event.target.value)}
                    />
                  )}
                </Field>
                <ColourField label="Frame" value={frameColor} onChange={setFrameColor} />
                <ColourField
                  label="Caption colour"
                  value={captionColor}
                  onChange={setCaptionColor}
                />
              </div>
            ) : null}

            <Segmented
              label="Error correction"
              value={logo ? 'H' : level}
              options={LEVELS}
              onChange={setLevel}
              disabled={!!logo}
            />
            <p className={HINT}>
              Higher survives scratches and smudges, at the cost of a denser code.
              {logo ? ' A logo always uses the highest.' : ''}
            </p>
          </section>
        </div>

        <aside aria-label="Your code" className={`${PANEL} lg:sticky lg:top-4`}>
          <div
            className="grid aspect-square place-items-center overflow-hidden rounded-control border border-separator"
            style={{
              background: clear
                ? 'repeating-conic-gradient(#e8e6ea 0% 25%, #ffffff 0% 50%) 50% / 16px 16px'
                : undefined,
            }}
          >
            {svg ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                data-testid="qr-preview"
                alt={
                  'text' in built ? `QR code for ${built.text.slice(0, 80)}` : 'QR code'
                }
                className="h-full w-full object-contain"
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
              />
            ) : (
              <p className={`${HINT} p-6 text-center`}>{built.problem ?? ''}</p>
            )}
          </div>
          <div
            role="status"
            aria-live="polite"
            data-scan={state}
            className="min-h-6 text-[14px] text-label"
          >
            {state === 'scans'
              ? batch
                ? 'Checked: the first code scans. Each one is checked again as it is made.'
                : 'Checked: this code scans.'
              : null}
            {state === 'checking' ? 'Checking that it scans…' : null}
            {state === 'fails'
              ? 'This style did not scan when Recast read it back, so it cannot be saved. Try fewer changes at once, a smaller logo, or more contrast.'
              : null}
          </div>
          {check.problems.map((p) => (
            <Note key={p}>{p}</Note>
          ))}
          {check.notes.map((p) => (
            <p key={p} className={HINT}>
              {p}
            </p>
          ))}
          {built.shaped ? (
            <p className={HINT}>
              Version {built.shaped.version}, {built.shaped.modules} ×{' '}
              {built.shaped.modules} modules.
            </p>
          ) : null}
          <Segmented
            label="Picture size"
            value={pngSize}
            options={PNG_SIZES}
            onChange={setPngSize}
          />
          {batch ? (
            <button
              type="button"
              className={`${PRIMARY} w-full`}
              disabled={!ready || busy || rows.length === 0}
              onClick={() => void saveAll()}
            >
              {busy
                ? 'Making the codes…'
                : `Save ${plural(rows.length, 'code')} as a ZIP`}
            </button>
          ) : null}
          {batch && busy ? (
            <button
              type="button"
              className={`${BUTTON} w-full`}
              onClick={() => {
                stopBatch.current = true;
              }}
            >
              Stop
            </button>
          ) : null}
          {!batch ? (
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                className={PRIMARY}
                disabled={!ready || busy}
                onClick={() => void save('png')}
              >
                PNG
              </button>
              <button
                type="button"
                className={BUTTON}
                disabled={!ready || busy}
                onClick={() => void save('svg')}
              >
                SVG
              </button>
              <button
                type="button"
                className={BUTTON}
                disabled={!ready || busy}
                onClick={() => void save('pdf')}
              >
                PDF
              </button>
            </div>
          ) : null}
          <p role="status" className={HINT}>
            {said}
          </p>
          <p className={HINT}>Made in this tab. Nothing you type leaves your device.</p>
        </aside>
      </div>
    </div>
  );
}

function ColourField({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-secondary">
      {label}
      <span className="flex items-center gap-2">
        <input
          type="color"
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className="h-11 w-14 cursor-pointer rounded-control border border-control bg-canvas disabled:opacity-50"
        />
        <span className="font-mono text-[13px] font-normal text-label">{value}</span>
      </span>
    </label>
  );
}
