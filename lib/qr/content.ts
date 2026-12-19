/**
 * What goes in a QR code, and what a scanned one says.
 *
 * Each kind of code has a text form that phone cameras and scanner apps
 * already understand: a URL, `WIFI:` for networks, a vCard for a contact,
 * `mailto:`, `SMSTO:`, `tel:`, `geo:` and an iCalendar event. `encode` writes
 * that text from the fields a person fills in, escaping what each form needs
 * escaped, and `parse` reads it back, so the reader can show a scanned code
 * as fields rather than as a string to puzzle over.
 */

export type QrKind =
  'link' | 'text' | 'wifi' | 'contact' | 'email' | 'sms' | 'phone' | 'location' | 'event';

export interface WifiFields {
  ssid: string;
  password: string;
  security: 'WPA' | 'WEP' | 'nopass';
  hidden: boolean;
}

export interface ContactFields {
  first: string;
  last: string;
  phone: string;
  email: string;
  org: string;
  title: string;
  url: string;
  address: string;
  note: string;
}

export interface EmailFields {
  to: string;
  subject: string;
  body: string;
}

export interface SmsFields {
  number: string;
  message: string;
}

export interface LocationFields {
  lat: string;
  lng: string;
  /** `geo:` opens a map app on Android; a maps link opens anywhere. */
  as: 'geo' | 'maps';
}

export interface EventFields {
  title: string;
  /** `YYYY-MM-DDTHH:MM`, as a datetime-local field gives it, or a date alone. */
  start: string;
  end: string;
  allDay: boolean;
  location: string;
  description: string;
}

export type QrContent =
  | { kind: 'link'; url: string }
  | { kind: 'text'; text: string }
  | ({ kind: 'wifi' } & WifiFields)
  | ({ kind: 'contact' } & ContactFields)
  | ({ kind: 'email' } & EmailFields)
  | ({ kind: 'sms' } & SmsFields)
  | { kind: 'phone'; number: string }
  | ({ kind: 'location' } & LocationFields)
  | ({ kind: 'event' } & EventFields);

/** A `WIFI:` value with `\`, `;`, `,`, `:` and `"` escaped. */
function wifiEscape(value: string): string {
  return value.replace(/([\\;,:"])/g, '\\$1');
}

/** A vCard or iCalendar value: backslash, comma, semicolon and new lines escaped. */
function cardEscape(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/([,;])/g, '\\$1')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** A phone number as dialled: digits, and a plus at the start. */
export function dialable(number: string): string {
  const trimmed = number.trim();
  const plus = trimmed.startsWith('+') || trimmed.startsWith('00');
  const digits = trimmed.replace(/^00/, '').replace(/[^\d*#]/g, '');
  return (plus ? '+' : '') + digits;
}

/** A link a phone will open: `example.com` becomes `https://example.com`. */
export function normaliseUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/** `2026-12-20T10:30` → `20261220T103000`; a date alone → `20261220`. */
function icsTime(value: string, allDay: boolean): string {
  const [date = '', time = ''] = value.split('T');
  const day = date.replace(/-/g, '');
  if (allDay || !time) return day;
  const [h = '00', m = '00'] = time.split(':');
  return `${day}T${h.padStart(2, '0')}${m.padStart(2, '0')}00`;
}

/** The day after a date, for an all-day event's exclusive end. */
function nextDay(date: string): string {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export class ContentError extends Error {}

/**
 * The text the code will hold. Throws a ContentError with a sentence when
 * something the kind needs is missing.
 */
export function encode(content: QrContent): string {
  const need = (value: string, what: string) => {
    if (!value.trim()) throw new ContentError(`Add ${what} first.`);
  };
  switch (content.kind) {
    case 'link':
      need(content.url, 'the link');
      return normaliseUrl(content.url);
    case 'text':
      need(content.text, 'some text');
      return content.text;
    case 'wifi': {
      need(content.ssid, 'the network name');
      if (content.security !== 'nopass') need(content.password, 'the password');
      const parts = [
        `T:${content.security}`,
        `S:${wifiEscape(content.ssid)}`,
        ...(content.security === 'nopass' ? [] : [`P:${wifiEscape(content.password)}`]),
        ...(content.hidden ? ['H:true'] : []),
      ];
      return `WIFI:${parts.join(';')};;`;
    }
    case 'contact': {
      const name = `${content.first} ${content.last}`.trim();
      if (!name && !content.org.trim()) throw new ContentError('Add a name first.');
      const lines = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `N:${cardEscape(content.last)};${cardEscape(content.first)};;;`,
        `FN:${cardEscape(name || content.org)}`,
      ];
      if (content.org.trim()) lines.push(`ORG:${cardEscape(content.org)}`);
      if (content.title.trim()) lines.push(`TITLE:${cardEscape(content.title)}`);
      if (content.phone.trim()) lines.push(`TEL;TYPE=CELL:${dialable(content.phone)}`);
      if (content.email.trim()) lines.push(`EMAIL:${content.email.trim()}`);
      if (content.url.trim()) lines.push(`URL:${normaliseUrl(content.url)}`);
      if (content.address.trim()) lines.push(`ADR:;;${cardEscape(content.address)};;;;`);
      if (content.note.trim()) lines.push(`NOTE:${cardEscape(content.note)}`);
      lines.push('END:VCARD');
      return lines.join('\r\n');
    }
    case 'email': {
      need(content.to, 'the address');
      const query = [
        content.subject.trim() ? `subject=${encodeURIComponent(content.subject)}` : '',
        content.body.trim() ? `body=${encodeURIComponent(content.body)}` : '',
      ].filter(Boolean);
      return `mailto:${content.to.trim()}${query.length ? `?${query.join('&')}` : ''}`;
    }
    case 'sms':
      need(content.number, 'the number');
      return `SMSTO:${dialable(content.number)}:${content.message}`;
    case 'phone':
      need(content.number, 'the number');
      return `tel:${dialable(content.number)}`;
    case 'location': {
      const lat = Number(content.lat.replace(',', '.'));
      const lng = Number(content.lng.replace(',', '.'));
      if (!content.lat.trim() || !Number.isFinite(lat) || Math.abs(lat) > 90) {
        throw new ContentError('Type a latitude from -90 to 90.');
      }
      if (!content.lng.trim() || !Number.isFinite(lng) || Math.abs(lng) > 180) {
        throw new ContentError('Type a longitude from -180 to 180.');
      }
      return content.as === 'maps'
        ? `https://maps.google.com/?q=${lat},${lng}`
        : `geo:${lat},${lng}`;
    }
    case 'event': {
      need(content.title, 'a title');
      need(content.start, 'when it starts');
      const start = icsTime(content.start, content.allDay);
      const end = content.end
        ? icsTime(content.end, content.allDay)
        : content.allDay
          ? icsTime(nextDay(content.start), true)
          : '';
      const value = content.allDay ? ';VALUE=DATE' : '';
      const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'BEGIN:VEVENT',
        `SUMMARY:${cardEscape(content.title)}`,
        `DTSTART${value}:${start}`,
        ...(end ? [`DTEND${value}:${end}`] : []),
        ...(content.location.trim() ? [`LOCATION:${cardEscape(content.location)}`] : []),
        ...(content.description.trim()
          ? [`DESCRIPTION:${cardEscape(content.description)}`]
          : []),
        'END:VEVENT',
        'END:VCALENDAR',
      ];
      return lines.join('\r\n');
    }
  }
}

/* ------------------------------------------------------------------ reading */

/** What a scanned code says, as the fields the reader shows. */
export type Scanned =
  | { kind: 'link'; url: string; host: string; scheme: string }
  | { kind: 'text'; text: string }
  | { kind: 'wifi'; ssid: string; password: string; security: string; hidden: boolean }
  | { kind: 'contact'; name: string; fields: [string, string][] }
  | { kind: 'email'; to: string; subject: string; body: string }
  | { kind: 'sms'; number: string; message: string }
  | { kind: 'phone'; number: string }
  | { kind: 'location'; lat: number; lng: number }
  | { kind: 'event'; title: string; fields: [string, string][] };

/** Splits `WIFI:` fields on unescaped semicolons, and unescapes them. */
function wifiFields(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  let key = '';
  let value = '';
  let inKey = true;
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (c === '\\' && i + 1 < body.length) {
      if (inKey) key += body[++i];
      else value += body[++i];
      continue;
    }
    if (inKey && c === ':') {
      inKey = false;
      continue;
    }
    if (c === ';') {
      if (key) out[key.toUpperCase()] = value;
      key = '';
      value = '';
      inKey = true;
      continue;
    }
    if (inKey) key += c;
    else value += c;
  }
  if (key) out[key.toUpperCase()] = value;
  return out;
}

function cardUnescape(value: string): string {
  return value.replace(/\\([nN,;\\])/g, (_, c: string) =>
    c === 'n' || c === 'N' ? '\n' : c,
  );
}

/** The lines of a vCard or iCalendar, unfolded, as name and value. */
function cardLines(text: string): [string, string][] {
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  return unfolded
    .split(/\r?\n/)
    .map((line) => {
      const colon = line.indexOf(':');
      if (colon < 0) return null;
      const name = line.slice(0, colon).split(';')[0]!.toUpperCase();
      return [name, line.slice(colon + 1)] as [string, string];
    })
    .filter((x): x is [string, string] => x !== null);
}

const CARD_LABELS: Record<string, string> = {
  ORG: 'Organisation',
  TITLE: 'Job title',
  TEL: 'Phone',
  EMAIL: 'Email',
  URL: 'Website',
  ADR: 'Address',
  NOTE: 'Note',
};

function readIcsTime(value: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/.exec(value);
  if (!m) return value;
  return m[4] ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}` : `${m[1]}-${m[2]}-${m[3]}`;
}

export function parse(raw: string): Scanned {
  const text = raw.trim();
  if (/^WIFI:/i.test(text)) {
    const f = wifiFields(text.slice(5));
    return {
      kind: 'wifi',
      ssid: f.S ?? '',
      password: f.P ?? '',
      security: f.T || (f.P ? 'WPA' : 'nopass'),
      hidden: /^true$/i.test(f.H ?? ''),
    };
  }
  if (/^BEGIN:VCARD/i.test(text)) {
    const lines = cardLines(text);
    const get = (name: string) => lines.find(([n]) => n === name)?.[1] ?? '';
    const n = get('N').split(';');
    const name =
      cardUnescape(get('FN')) || cardUnescape(`${n[1] ?? ''} ${n[0] ?? ''}`.trim());
    const fields = lines
      .filter(([key]) => key in CARD_LABELS)
      .map(([key, value]) => {
        const shown =
          key === 'ADR'
            ? value.split(';').filter(Boolean).map(cardUnescape).join(', ')
            : cardUnescape(value);
        return [CARD_LABELS[key]!, shown] as [string, string];
      });
    return { kind: 'contact', name, fields };
  }
  if (/^BEGIN:(VCALENDAR|VEVENT)/i.test(text)) {
    const lines = cardLines(text);
    const get = (name: string) =>
      cardUnescape(lines.find(([n]) => n === name)?.[1] ?? '');
    const fields: [string, string][] = [
      ['Starts', readIcsTime(get('DTSTART'))],
      ['Ends', readIcsTime(get('DTEND'))],
      ['Where', get('LOCATION')],
      ['Details', get('DESCRIPTION')],
    ].filter(([, v]) => v) as [string, string][];
    return { kind: 'event', title: get('SUMMARY'), fields };
  }
  if (/^mailto:/i.test(text)) {
    const [address = '', query = ''] = text.slice(7).split('?');
    const params = new URLSearchParams(query);
    return {
      kind: 'email',
      to: decodeURIComponent(address),
      subject: params.get('subject') ?? '',
      body: params.get('body') ?? '',
    };
  }
  if (/^MATMSG:/i.test(text)) {
    const f = wifiFields(text.slice(7));
    return { kind: 'email', to: f.TO ?? '', subject: f.SUB ?? '', body: f.BODY ?? '' };
  }
  const sms = /^(?:SMSTO|sms):([^:?]*)(?:[:?](?:body=)?(.*))?$/is.exec(text);
  if (sms) {
    let message = sms[2] ?? '';
    try {
      if (/^sms:/i.test(text)) message = decodeURIComponent(message);
    } catch {
      // A stray % is shown as it is.
    }
    return { kind: 'sms', number: sms[1] ?? '', message };
  }
  if (/^tel:/i.test(text)) return { kind: 'phone', number: text.slice(4) };
  const geo = /^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i.exec(text);
  if (geo) return { kind: 'location', lat: Number(geo[1]), lng: Number(geo[2]) };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) && !/\s/.test(text)) {
    try {
      const url = new URL(text);
      return {
        kind: 'link',
        url: text,
        host: url.host,
        scheme: url.protocol.replace(/:$/, ''),
      };
    } catch {
      // Not a URL after all: shown as text.
    }
  }
  return { kind: 'text', text: raw };
}

/** Whether a link is one a browser opens as a page, rather than an app or a script. */
export function isWebLink(scanned: Scanned): boolean {
  return (
    scanned.kind === 'link' && (scanned.scheme === 'https' || scanned.scheme === 'http')
  );
}
