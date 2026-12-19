'use client';

import { useEffect, useRef, useState } from 'react';
import Breadcrumb from '@/components/Breadcrumb';
import FormatIcon from '@/components/FormatIcon';
import PasteHint from '@/components/PasteHint';
import { BUTTON, HINT, Note, PANEL, PRIMARY, TOOL } from '@/components/pdf/ui';
import { downloadBlob } from '@/lib/files/download';
import { useHandOff } from '@/lib/handoff';
import { usePastedFiles } from '@/lib/paste';
import { decodeCanvas, decodeFile } from '@/lib/qr/browser';
import {
  isPlainNumber,
  isWebLink,
  parse,
  savedName,
  type Scanned,
} from '@/lib/qr/content';
import { remember } from '@/lib/recent';
import { QR_TOOLS, workspace } from '@/lib/workspaces';

const accent = workspace('qr')!.accent;

const KIND_NAME: Record<Scanned['kind'], string> = {
  link: 'A link',
  text: 'Text',
  wifi: 'A Wi-Fi network',
  contact: 'A contact',
  email: 'An email',
  sms: 'A text message',
  phone: 'A phone number',
  location: 'A place',
  event: 'An event',
};

type Found = { raw: string; scanned: Scanned; from: string };

export default function QrReader() {
  const tool = QR_TOOLS.find((t) => t.id === 'qr-read')!;
  useEffect(() => remember(tool), [tool]);
  const [found, setFound] = useState<Found | null>(null);
  const [said, setSaid] = useState('');
  const [camera, setCamera] = useState<'off' | 'starting' | 'on'>('off');
  const [dropping, setDropping] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  // Each press of the camera button is one attempt. A camera that opens after
  // the page was left, or after a picture was chosen instead, belongs to an
  // attempt nobody is waiting for, and is shut at once rather than left on.
  const attempt = useRef(0);
  const mounted = useRef(true);

  function stop() {
    attempt.current++;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setCamera('off');
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
    };
  }, []);

  function show(raw: string, from: string) {
    setFound({ raw, scanned: parse(raw), from });
    setSaid('');
  }

  async function read(files: File[]) {
    const picture = files.find(
      (f) =>
        f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(f.name),
    );
    if (!picture) {
      setSaid(
        'That is not a picture. Choose a photo or a screenshot with a QR code in it.',
      );
      return;
    }
    stop();
    setSaid(`Reading ${picture.name}…`);
    try {
      const raw = await decodeFile(picture);
      if (raw === null) {
        setFound(null);
        setSaid(
          `No QR code was found in ${picture.name}. Try a sharper picture, with the whole code in it.`,
        );
      } else show(raw, picture.name);
    } catch (error) {
      setSaid(
        error instanceof Error && error.message === 'too-big'
          ? `${picture.name} is larger than 100 MB. Take a screenshot of the code and choose that instead.`
          : `${picture.name} could not be opened as a picture.`,
      );
    }
  }

  usePastedFiles((files: File[]) => void read(files));
  useHandOff((files: File[]) => void read(files));

  async function start() {
    setFound(null);
    setSaid('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setSaid(
        'This browser cannot use the camera here. Choose a picture of the code instead.',
      );
      return;
    }
    setCamera('starting');
    const mine = ++attempt.current;
    try {
      const opened = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
        audio: false,
      });
      if (!mounted.current || mine !== attempt.current) {
        opened.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = opened;
    } catch {
      if (!mounted.current || mine !== attempt.current) return;
      setCamera('off');
      setSaid(
        'The camera could not be opened. Allow it in the browser, or choose a picture of the code instead.',
      );
      return;
    }
    setCamera('on');
  }

  // While the camera runs, a frame is read about five times a second.
  useEffect(() => {
    if (camera !== 'on' || !video.current || !stream.current) return;
    const el = video.current;
    el.srcObject = stream.current;
    void el.play().catch(() => {});
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (!live) return;
      if (el.readyState >= 2) {
        const raw = await decodeCanvas(el, 800).catch(() => null);
        if (raw !== null && live) {
          show(raw, 'the camera');
          stream.current?.getTracks().forEach((t) => t.stop());
          stream.current = null;
          setCamera('off');
          return;
        }
      }
      timer = setTimeout(tick, 200);
    };
    timer = setTimeout(tick, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [camera]);

  return (
    <div
      className="mx-auto max-w-4xl px-4 py-8 sm:px-10"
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
        void read(Array.from(event.dataTransfer.files));
      }}
    >
      <Breadcrumb trail={[{ name: 'QR Studio', href: '/w/qr/' }, { name: tool.name }]} />
      <div className="mt-4 flex items-center gap-3">
        <FormatIcon format="qr" size={36} />
        <div>
          <h1 className="text-title text-label">{tool.name}</h1>
          <p className={`text-[14px] ${accent.text}`}>{tool.blurb}</p>
        </div>
      </div>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void read(files);
        }}
      />

      <section
        aria-label="Scan a code"
        className={[
          'recast-motion mt-6 flex flex-col items-center rounded-control border-2 border-dashed px-6 py-10 text-center',
          dropping ? 'border-accent-qr bg-fill' : 'border-control',
        ].join(' ')}
      >
        {camera !== 'off' ? (
          <div className="relative w-full max-w-md overflow-hidden rounded-control bg-black">
            <video
              ref={video}
              playsInline
              muted
              className="block w-full"
              aria-label="What the camera sees"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-[18%] rounded-control border-2 border-white/80"
            />
          </div>
        ) : (
          <p className="text-[19px] font-semibold text-label">Scan a QR code</p>
        )}
        <p className="mt-2 max-w-[440px] text-[15px] text-secondary">
          {camera === 'on'
            ? 'Hold the code inside the square.'
            : 'With the camera, or from a photo or screenshot. It is read in this tab, and nothing opens until you choose.'}
        </p>
        {camera === 'off' ? <PasteHint /> : null}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {camera === 'off' ? (
            <button type="button" className={PRIMARY} onClick={() => void start()}>
              Use the camera
            </button>
          ) : (
            <button type="button" className={PRIMARY} onClick={stop}>
              Stop the camera
            </button>
          )}
          <button
            type="button"
            className={BUTTON}
            onClick={() => picker.current?.click()}
          >
            Choose a picture
          </button>
        </div>
        <p role="status" aria-live="polite" className={`${HINT} mt-4 min-h-5`}>
          {camera === 'starting' ? 'Opening the camera…' : said}
        </p>
      </section>

      {found ? <Result found={found} /> : null}
    </div>
  );
}

/** A labelled value, with room for long text. */
function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[140px_1fr]">
      <dt className="text-[13px] font-semibold text-secondary">{label}</dt>
      <dd
        className={`min-w-0 break-words text-[15px] text-label ${mono ? 'font-mono text-[14px]' : ''}`}
      >
        {value || '—'}
      </dd>
    </div>
  );
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={TOOL}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(
          () => setDone(true),
          () => setDone(false),
        );
      }}
    >
      {done ? 'Copied' : label}
    </button>
  );
}

/** A link that opens only when pressed, never by itself, and never with Recast's page behind it. */
function OpenLink({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className={BUTTON}>
      {children}
    </a>
  );
}

function Result({ found }: { found: Found }) {
  const { scanned, raw } = found;
  const [shown, setShown] = useState(false);
  return (
    <section aria-label="What the code says" className={`${PANEL} mt-6`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[19px] font-bold text-label" data-testid="qr-kind">
          {KIND_NAME[scanned.kind]}
        </h2>
        <p className={HINT}>Read from {found.from}</p>
      </div>

      {scanned.kind === 'link' ? (
        <>
          <dl className="space-y-3">
            <Row label="Goes to" value={scanned.host || scanned.url} />
            <Row label="Full address" value={scanned.url} mono />
          </dl>
          {!isWebLink(scanned) ? (
            <Note>
              This is not a web page address, so Recast does not offer to open it. Copy it
              if you know what it is.
            </Note>
          ) : scanned.scheme === 'http' ? (
            <Note>
              This link is not secure (http, not https). Anyone on the network can see
              what is sent.
            </Note>
          ) : null}
          {scanned.disguised ? (
            <Note>
              This link hides where it goes: everything before the @ is a disguise, and it
              really opens {scanned.host}. Be careful with it.
            </Note>
          ) : null}
          {/xn--/i.test(scanned.host) ? (
            <Note>
              The address uses letters from another alphabet. Check it is the site you
              expect before you open it.
            </Note>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {isWebLink(scanned) ? (
              <OpenLink href={scanned.url}>Open the link</OpenLink>
            ) : null}
            <CopyButton text={scanned.url} label="Copy the link" />
          </div>
        </>
      ) : null}

      {scanned.kind === 'wifi' ? (
        <>
          <dl className="space-y-3">
            <Row label="Network" value={scanned.ssid} />
            <Row
              label="Security"
              value={
                scanned.security === 'nopass' ? 'None (open network)' : scanned.security
              }
            />
            {scanned.password ? (
              <Row
                label="Password"
                value={
                  shown
                    ? scanned.password
                    : '•'.repeat(Math.min(12, scanned.password.length))
                }
                mono
              />
            ) : null}
            {scanned.hidden ? (
              <Row label="Hidden" value="Yes: type the name in your Wi-Fi settings" />
            ) : null}
          </dl>
          <div className="flex flex-wrap gap-2">
            {scanned.password ? (
              <>
                <button
                  type="button"
                  className={TOOL}
                  onClick={() => setShown((s) => !s)}
                >
                  {shown ? 'Hide the password' : 'Show the password'}
                </button>
                <CopyButton text={scanned.password} label="Copy the password" />
              </>
            ) : null}
            <CopyButton text={scanned.ssid} label="Copy the network name" />
          </div>
          <p className={HINT}>
            To join, open your Wi-Fi settings, choose the network and paste the password.
          </p>
        </>
      ) : null}

      {scanned.kind === 'contact' ? (
        <>
          <dl className="space-y-3">
            <Row label="Name" value={scanned.name} />
            {scanned.fields.map(([label, value], i) => (
              <Row key={i} label={label} value={value} />
            ))}
          </dl>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={BUTTON}
              onClick={() =>
                downloadBlob(
                  new Blob([raw], { type: 'text/vcard' }),
                  `${savedName(scanned.name, 'contact')}.vcf`,
                )
              }
            >
              Save the contact (.vcf)
            </button>
          </div>
        </>
      ) : null}

      {scanned.kind === 'event' ? (
        <>
          <dl className="space-y-3">
            <Row label="Title" value={scanned.title} />
            {scanned.fields.map(([label, value], i) => (
              <Row key={i} label={label} value={value} />
            ))}
          </dl>
          <button
            type="button"
            className={BUTTON}
            onClick={() => {
              const ics = /BEGIN:VCALENDAR/i.test(raw)
                ? raw
                : `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${raw}\r\nEND:VCALENDAR`;
              downloadBlob(
                new Blob([ics], { type: 'text/calendar' }),
                `${savedName(scanned.title, 'event')}.ics`,
              );
            }}
          >
            Add to a calendar (.ics)
          </button>
        </>
      ) : null}

      {scanned.kind === 'email' ? (
        <>
          <dl className="space-y-3">
            <Row label="To" value={scanned.to} />
            <Row label="Subject" value={scanned.subject} />
            <Row label="Message" value={scanned.body} />
          </dl>
          <div className="flex flex-wrap gap-2">
            {/^[^\s@?&#]+@[^\s@?&#]+$/.test(scanned.to) ? (
              <OpenLink
                href={`mailto:${scanned.to}${
                  scanned.subject || scanned.body
                    ? `?${[
                        scanned.subject
                          ? `subject=${encodeURIComponent(scanned.subject)}`
                          : '',
                        scanned.body ? `body=${encodeURIComponent(scanned.body)}` : '',
                      ]
                        .filter(Boolean)
                        .join('&')}`
                    : ''
                }`}
              >
                Write the email
              </OpenLink>
            ) : null}
            <CopyButton text={scanned.to} label="Copy the address" />
          </div>
        </>
      ) : null}

      {scanned.kind === 'sms' ? (
        <>
          <dl className="space-y-3">
            <Row label="To" value={scanned.number} />
            <Row label="Message" value={scanned.message} />
          </dl>
          <div className="flex flex-wrap gap-2">
            {isPlainNumber(scanned.number) ? (
              <OpenLink
                href={`sms:${scanned.number.replace(/[^\d+]/g, '')}${scanned.message ? `?body=${encodeURIComponent(scanned.message)}` : ''}`}
              >
                Write the message
              </OpenLink>
            ) : null}
            <CopyButton text={scanned.number} label="Copy the number" />
          </div>
        </>
      ) : null}

      {scanned.kind === 'phone' ? (
        <>
          <dl className="space-y-3">
            <Row label="Number" value={scanned.number} />
          </dl>
          {!isPlainNumber(scanned.number) ? (
            <Note>
              This is a service code, not a plain phone number. Some phones run a code
              like this as soon as it is dialled, so Recast does not offer to call it.
            </Note>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {isPlainNumber(scanned.number) ? (
              <OpenLink href={`tel:${scanned.number.replace(/[^\d+]/g, '')}`}>
                Call
              </OpenLink>
            ) : null}
            <CopyButton text={scanned.number} label="Copy the number" />
          </div>
        </>
      ) : null}

      {scanned.kind === 'location' ? (
        <>
          <dl className="space-y-3">
            <Row label="Latitude" value={String(scanned.lat)} />
            <Row label="Longitude" value={String(scanned.lng)} />
          </dl>
          <div className="flex flex-wrap gap-2">
            <OpenLink href={`https://maps.google.com/?q=${scanned.lat},${scanned.lng}`}>
              Open in a map
            </OpenLink>
            <CopyButton text={`${scanned.lat}, ${scanned.lng}`} label="Copy the place" />
          </div>
        </>
      ) : null}

      {scanned.kind === 'text' ? (
        <>
          <p
            data-testid="qr-text"
            className="whitespace-pre-wrap break-words rounded-control border border-separator bg-canvas p-3 font-mono text-[14px] text-label"
          >
            {scanned.text}
          </p>
          <CopyButton text={scanned.text} label="Copy the text" />
        </>
      ) : null}

      <details className="text-[14px] text-secondary">
        <summary className="cursor-pointer">Exactly what the code holds</summary>
        <pre
          data-testid="qr-raw"
          className="mt-2 whitespace-pre-wrap break-words font-mono text-[13px] text-label"
        >
          {raw}
        </pre>
      </details>
    </section>
  );
}
