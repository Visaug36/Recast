import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import { ContentError, encode, isPlainNumber, parse, savedName } from './content';
import { checkStyle, contrast, hex, rasterize, toSvg } from './render';
import {
  type CornerDotStyle,
  CENTRES_FOR,
  type CornerStyle,
  DEFAULT_STYLE,
  type DotStyle,
  type Level,
  type QrStyle,
  TooLongError,
  layout,
  matrix,
} from './shapes';

const DOTS: DotStyle[] = ['square', 'dots', 'rounded', 'extra-rounded', 'classy'];
const CORNERS: CornerStyle[] = ['square', 'extra-rounded', 'dot'];
const PAIRS = CORNERS.flatMap((corners) =>
  CENTRES_FOR[corners].map((cornerDots) => [corners, cornerDots] as const),
);
void (null as unknown as CornerDotStyle);

/** Draws the code as the download would show it and reads it with jsQR. */
function scans(text: string, style: QrStyle, scale = 4): string | null {
  const drawn = rasterize(layout(text, style), style, scale);
  const found = jsQR(drawn.data, drawn.width, drawn.height, {
    inversionAttempts: 'dontInvert',
  });
  return found?.data ?? null;
}

describe('what goes in a code', () => {
  it('writes each kind in the form phones read', () => {
    expect(encode({ kind: 'link', url: 'recast.example/notes' })).toBe(
      'https://recast.example/notes',
    );
    expect(
      encode({
        kind: 'wifi',
        ssid: 'Home;5G',
        password: 'p:a"ss\\',
        security: 'WPA',
        hidden: true,
      }),
    ).toBe('WIFI:T:WPA;S:Home\\;5G;P:p\\:a\\"ss\\\\;H:true;;');
    expect(
      encode({
        kind: 'wifi',
        ssid: 'Cafe',
        password: '',
        security: 'nopass',
        hidden: false,
      }),
    ).toBe('WIFI:T:nopass;S:Cafe;;');
    expect(
      encode({ kind: 'email', to: 'a@b.co', subject: 'Hi there', body: 'x&y' }),
    ).toBe('mailto:a@b.co?subject=Hi%20there&body=x%26y');
    expect(encode({ kind: 'sms', number: '+961 70 123 456', message: 'On my way' })).toBe(
      'SMSTO:+96170123456:On my way',
    );
    expect(encode({ kind: 'phone', number: '00961 1 234567' })).toBe('tel:+9611234567');
    expect(encode({ kind: 'location', lat: '33.89', lng: '35,50', as: 'geo' })).toBe(
      'geo:33.89,35.5',
    );
    expect(encode({ kind: 'location', lat: '33.89', lng: '35.5', as: 'maps' })).toBe(
      'https://maps.google.com/?q=33.89,35.5',
    );
  });

  it('writes a contact and an event that read back as fields', () => {
    const card = encode({
      kind: 'contact',
      first: 'Naram',
      last: 'Awar',
      phone: '+961 70 000 000',
      email: 'n@example.com',
      org: 'AUST; CCE',
      title: '',
      url: 'example.com',
      address: 'Kornayel, Lebanon',
      note: 'Line one\nLine two',
    });
    expect(card).toContain('ORG:AUST\\; CCE');
    const read = parse(card);
    expect(read).toMatchObject({ kind: 'contact', name: 'Naram Awar' });
    expect(read.kind === 'contact' && Object.fromEntries(read.fields)).toMatchObject({
      Organisation: 'AUST; CCE',
      Phone: '+96170000000',
      Website: 'https://example.com',
      Note: 'Line one\nLine two',
    });
    const event = encode({
      kind: 'event',
      title: 'CCE 414 exam',
      start: '2026-12-15T09:30',
      end: '2026-12-15T11:00',
      allDay: false,
      location: 'Room 204',
      description: '',
    });
    expect(event).toContain('DTSTART:20261215T093000');
    expect(parse(event)).toEqual({
      kind: 'event',
      title: 'CCE 414 exam',
      fields: [
        ['Starts', '2026-12-15 09:30'],
        ['Ends', '2026-12-15 11:00'],
        ['Where', 'Room 204'],
      ],
    });
    const allDay = encode({
      kind: 'event',
      title: 'Holiday',
      start: '2026-12-31',
      end: '',
      allDay: true,
      location: '',
      description: '',
    });
    expect(allDay).toContain('DTSTART;VALUE=DATE:20261231');
    expect(allDay).toContain('DTEND;VALUE=DATE:20270101');
  });

  it('says what is missing, in a sentence', () => {
    expect(() => encode({ kind: 'link', url: ' ' })).toThrow(ContentError);
    expect(() => encode({ kind: 'location', lat: '91', lng: '0', as: 'geo' })).toThrow(
      '-90 to 90',
    );
    expect(() =>
      encode({ kind: 'wifi', ssid: 'x', password: '', security: 'WPA', hidden: false }),
    ).toThrow('the password');
  });

  it('reads scanned codes back into fields', () => {
    expect(parse('WIFI:S:Home\\;5G;T:WPA;P:p\\:ss;;')).toEqual({
      kind: 'wifi',
      ssid: 'Home;5G',
      password: 'p:ss',
      security: 'WPA',
      hidden: false,
    });
    expect(parse('https://example.com/a?b=1')).toMatchObject({
      kind: 'link',
      host: 'example.com',
      scheme: 'https',
    });
    expect(parse('javascript:alert(1)')).toMatchObject({ kind: 'text' });
    expect(parse('sms:+123?body=Hi%20you')).toEqual({
      kind: 'sms',
      number: '+123',
      message: 'Hi you',
    });
    expect(parse('geo:33.9,35.5')).toEqual({ kind: 'location', lat: 33.9, lng: 35.5 });
    expect(parse('just words')).toEqual({ kind: 'text', text: 'just words' });
  });
});

describe('the code itself', () => {
  it('holds UTF-8, so Arabic and emoji come back as typed', () => {
    for (const text of ['مرحبا بالعالم', 'Café ☕ 🎓', 'https://recast.example']) {
      expect(scans(text, DEFAULT_STYLE)).toBe(text);
    }
  });

  it('refuses what is too long for one code', () => {
    expect(() => matrix('x'.repeat(4000), 'H')).toThrow(TooLongError);
  });

  it('raises error correction to the highest when there is a logo', () => {
    expect(
      layout('hello', { ...DEFAULT_STYLE, logo: { aspect: 1, size: 0.25 } }).level,
    ).toBe('H');
  });

  it('writes an SVG that stands alone', () => {
    const style: QrStyle = {
      ...DEFAULT_STYLE,
      color: { type: 'linear', angle: 45, from: '#1a237e', to: '#4a148c' },
      frame: { color: '#1a237e', caption: 'Scan <me>', captionColor: '#ffffff' },
    };
    const svg = toSvg(layout('hello', style), style, 512, 'data:image/png;base64,AAAA');
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="512"/);
    expect(svg).toContain('<linearGradient id="dark"');
    expect(svg).toContain('Scan &#60;me&#62;');
    expect(svg).not.toContain('<image');
  });
});

describe('every style offered scans', () => {
  const URL = 'https://visaug36.github.io/Recast/';

  it(`every dot shape and corner pair offered, with and without a logo and a frame, at two sizes (${DOTS.length * PAIRS.length * 8} codes)`, () => {
    const failed: string[] = [];
    for (const dots of DOTS)
      for (const [corners, cornerDots] of PAIRS)
        for (const logo of [false, true])
          for (const frame of [false, true])
            for (const scale of [4, 10]) {
              const style: QrStyle = {
                ...DEFAULT_STYLE,
                dots,
                corners,
                cornerDots,
                logo: logo ? { aspect: 1, size: 0.3 } : undefined,
                frame: frame
                  ? { color: '#1f1b2d', caption: 'Scan me', captionColor: '#ffffff' }
                  : undefined,
              };
              if (scans(URL, style, scale) !== URL)
                failed.push(
                  `${dots}/${corners}/${cornerDots}${logo ? '/logo' : ''}${frame ? '/frame' : ''} at ${scale}`,
                );
            }
    expect(failed).toEqual([]);
  }, 120_000);

  it('every dot shape at every error correction level, with a long text', () => {
    const text = 'Recast keeps every file in your browser. '.repeat(4);
    const failed: string[] = [];
    for (const dots of DOTS)
      for (const level of ['L', 'M', 'Q', 'H'] as Level[]) {
        const style = { ...DEFAULT_STYLE, dots, level };
        for (const scale of [3, 10])
          if (scans(text, style, scale) !== text)
            failed.push(`${dots}/${level} at ${scale}`);
      }
    expect(failed).toEqual([]);
  }, 120_000);

  it('gradients, corner colours and the lowest contrast allowed', () => {
    const styles: QrStyle[] = [
      {
        ...DEFAULT_STYLE,
        dots: 'dots',
        color: { type: 'linear', angle: 0, from: '#0d47a1', to: '#6a1b9a' },
      },
      {
        ...DEFAULT_STYLE,
        dots: 'rounded',
        color: { type: 'radial', angle: 0, from: '#000000', to: '#2e7d32' },
      },
      { ...DEFAULT_STYLE, dots: 'classy', color: '#1f1b2d', cornerColor: '#c8332b' },
      { ...DEFAULT_STYLE, color: '#767676', background: '#ffffff' },
      {
        ...DEFAULT_STYLE,
        dots: 'extra-rounded',
        color: '#3d4a5c',
        background: '#f6e7b4',
      },
      { ...DEFAULT_STYLE, background: 'transparent' },
    ];
    for (const style of styles) {
      expect(checkStyle(style).problems).toEqual([]);
      expect(scans(URL, style)).toBe(URL);
    }
  });

  it('refuses what would not scan before it is drawn', () => {
    expect(
      checkStyle({ ...DEFAULT_STYLE, color: '#ffffff', background: '#000000' })
        .problems[0],
    ).toMatch('darker than its background');
    expect(
      checkStyle({ ...DEFAULT_STYLE, color: '#9e9e9e', background: '#ffffff' })
        .problems[0],
    ).toMatch('not enough contrast');
    expect(
      checkStyle({
        ...DEFAULT_STYLE,
        color: { type: 'linear', angle: 0, from: '#000000', to: '#dddddd' },
      }).problems,
    ).toHaveLength(1);
    expect(contrast(hex('#767676')!, hex('#ffffff')!)).toBeGreaterThan(4.5);
  });
});

describe('the v3 review fixes', () => {
  it('reads a malformed mailto without throwing', () => {
    expect(parse('mailto:a%E0@b.com').kind).toBe('email');
  });

  it('says when a link hides where it goes, and shows the address as the browser reads it', () => {
    const scanned = parse('https://bank.example@evil.example/\u202egpj.exe');
    expect(scanned.kind).toBe('link');
    if (scanned.kind !== 'link') return;
    expect(scanned.host).toBe('evil.example');
    expect(scanned.disguised).toBe(true);
    expect(scanned.url).not.toContain('\u202e');
  });

  it('never offers to dial a service code', () => {
    expect(isPlainNumber('+961 1 234 567')).toBe(true);
    expect(isPlainNumber('*#06#')).toBe(false);
    expect(isPlainNumber('123?body=x')).toBe(false);
  });

  it('turns away a place off the globe', () => {
    expect(parse('geo:91,10').kind).toBe('text');
    expect(parse('geo:45,10').kind).toBe('location');
  });

  it('makes safe file names from what a code holds', () => {
    expect(savedName('../../etc/passwd', 'contact')).not.toMatch(/[/\\]/);
    expect(savedName('   ', 'contact')).toBe('contact');
  });

  it('ends an all-day event the day after its last day, and refuses an end before the start', () => {
    const base = {
      kind: 'event' as const,
      title: 'Trip',
      location: '',
      description: '',
    };
    const ics = encode({ ...base, start: '2026-12-20', end: '2026-12-22', allDay: true });
    expect(ics).toContain('DTEND;VALUE=DATE:20261223');
    const dateOnly = encode({ ...base, start: '2026-12-20', end: '', allDay: false });
    expect(dateOnly).toContain('DTSTART;VALUE=DATE:20261220');
    expect(() =>
      encode({
        ...base,
        start: '2026-12-20T10:00',
        end: '2026-12-19T10:00',
        allDay: false,
      }),
    ).toThrow(/before the start/);
  });

  it('keeps the # of a phone code', () => {
    expect(encode({ kind: 'phone', number: '*123#' })).toBe('tel:*123%23');
  });

  it('fits a tall logo inside its square', () => {
    const shaped = layout('hello', {
      ...DEFAULT_STYLE,
      logo: { aspect: 0.2, size: 0.3 },
    });
    expect(shaped.logo!.h).toBeLessThanOrEqual(shaped.modules * 0.3 + 1e-9);
    expect(shaped.logo!.y).toBeGreaterThan(0);
  });
});
