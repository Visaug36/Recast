import qrcode from 'qrcode-generator';

/**
 * A QR code as shapes: the one drawing every export, the preview and the
 * scan test come from.
 *
 * `qrcode-generator` gives the grid of dark and light modules. Everything
 * visible is then a rounded rectangle with its own radius at each corner, or
 * a ring of two of them, in module units: dots, the three corner squares and
 * their centres, the logo's clear space and the frame. SVG, PNG and PDF are
 * all drawn from that one list, and so is the rasteriser the tests decode,
 * so what is tested is exactly what is downloaded.
 */

export type DotStyle = 'square' | 'dots' | 'rounded' | 'extra-rounded' | 'classy';
export type CornerStyle = 'square' | 'extra-rounded' | 'dot';
export type CornerDotStyle = 'square' | 'rounded' | 'dot';
export type Level = 'L' | 'M' | 'Q' | 'H';

/**
 * The corner centres each corner shape is offered with. A square ring round a
 * round centre, or a round ring round a square one, threw the decoder in the
 * scan tests, so those pairs are not offered.
 */
export const CENTRES_FOR: Record<CornerStyle, CornerDotStyle[]> = {
  square: ['square', 'rounded'],
  'extra-rounded': ['rounded', 'dot'],
  dot: ['dot', 'rounded'],
};

export interface Gradient {
  type: 'linear' | 'radial';
  /** Degrees, for a linear gradient: 0 runs left to right. */
  angle: number;
  from: string;
  to: string;
}

export type Paint = string | Gradient;

export interface QrStyle {
  dots: DotStyle;
  corners: CornerStyle;
  cornerDots: CornerDotStyle;
  /** The dark modules. */
  color: Paint;
  /** The corner squares and their centres, when not the same as the dots. */
  cornerColor?: string;
  /** `transparent` leaves it see-through. */
  background: string;
  /** Light modules round the code, at least 2; 4 is the standard. */
  margin: number;
  level: Level;
  logo?: {
    /** Width over height of the picture. */
    aspect: number;
    /** The logo's width, as a share of the code without its margin. */
    size: number;
  };
  frame?: { color: string; caption: string; captionColor: string };
}

export const DEFAULT_STYLE: QrStyle = {
  dots: 'square',
  corners: 'square',
  cornerDots: 'square',
  color: '#1f1b2d',
  background: '#ffffff',
  margin: 4,
  level: 'M',
};

/** A rectangle with a radius at each corner: top left, top right, bottom right, bottom left. */
export interface RoundRect {
  x: number;
  y: number;
  w: number;
  h: number;
  r: [number, number, number, number];
}

export interface Shape {
  /** The outline; a second one, inside it, makes a ring. */
  outer: RoundRect;
  inner?: RoundRect;
  fill: 'dark' | 'corner' | 'background' | 'frame';
}

export interface Layout {
  /** Modules across the code itself. */
  modules: number;
  /** The whole drawing, in modules: margin, frame and caption included. */
  width: number;
  height: number;
  /** Where the code's first module is. */
  originX: number;
  originY: number;
  shapes: Shape[];
  /** Where the logo goes, in modules, when there is one. */
  logo?: { x: number; y: number; w: number; h: number };
  /** Where the caption's middle is, and how tall its letters are. */
  caption?: { x: number; y: number; size: number };
  version: number;
  level: Level;
}

export class TooLongError extends Error {}

/** The grid of modules for `text`, the smallest version that holds it. */
export function matrix(
  text: string,
  level: Level,
): { size: number; dark: boolean[][]; version: number } {
  const previous = qrcode.stringToBytes;
  // Byte mode in UTF-8, so Arabic, accents and emoji come out as typed.
  qrcode.stringToBytes = (s: string) => Array.from(new TextEncoder().encode(s));
  try {
    const code = qrcode(0, level);
    code.addData(text, 'Byte');
    code.make();
    const size = code.getModuleCount();
    const dark = Array.from({ length: size }, (_, r) =>
      Array.from({ length: size }, (_, c) => code.isDark(r, c)),
    );
    return { size, dark, version: (size - 17) / 4 };
  } catch (cause) {
    // The library throws plain strings.
    const message = cause instanceof Error ? cause.message : String(cause);
    if (/overflow|code length|typeNumber/i.test(message)) {
      throw new TooLongError('This is too much for one QR code. Make it shorter.');
    }
    throw cause;
  } finally {
    qrcode.stringToBytes = previous;
  }
}

const rr = (
  x: number,
  y: number,
  w: number,
  h: number,
  r: number | [number, number, number, number],
): RoundRect => ({
  x,
  y,
  w,
  h,
  r: typeof r === 'number' ? [r, r, r, r] : r,
});

/** Centres of the alignment patterns, by version, from the QR standard. */
const ALIGNMENT: number[][] = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
  [6, 26, 50, 74],
  [6, 30, 54, 78],
  [6, 30, 56, 82],
  [6, 30, 58, 86],
  [6, 34, 62, 90],
  [6, 28, 50, 72, 94],
  [6, 26, 50, 74, 98],
  [6, 30, 54, 78, 102],
  [6, 28, 54, 80, 106],
  [6, 32, 58, 84, 110],
  [6, 30, 58, 86, 114],
  [6, 34, 62, 90, 118],
  [6, 26, 50, 74, 98, 122],
  [6, 30, 54, 78, 102, 126],
  [6, 26, 52, 78, 104, 130],
  [6, 30, 56, 82, 108, 134],
  [6, 34, 60, 86, 112, 138],
  [6, 30, 58, 86, 114, 142],
  [6, 34, 62, 90, 118, 146],
  [6, 30, 54, 78, 102, 126, 150],
  [6, 24, 50, 76, 102, 128, 154],
  [6, 28, 54, 80, 106, 132, 158],
  [6, 32, 58, 84, 110, 136, 162],
  [6, 26, 54, 82, 110, 138, 166],
  [6, 30, 58, 86, 114, 142, 170],
];

/** The centres of a version's alignment patterns, leaving out those under a finder. */
export function alignmentCentres(version: number, size: number): [number, number][] {
  const list = ALIGNMENT[version] ?? [];
  const out: [number, number][] = [];
  for (const r of list)
    for (const c of list) {
      if ((r < 9 && c < 9) || (r < 9 && c > size - 10) || (r > size - 10 && c < 9))
        continue;
      out.push([r, c]);
    }
  return out;
}

/** Whether a module is in one of the three finder patterns. */
function inFinder(r: number, c: number, size: number) {
  return (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);
}

/** The dot drawn for one dark module, shaped by its neighbours. */
function dot(
  style: DotStyle,
  x: number,
  y: number,
  n: { t: boolean; r: boolean; b: boolean; l: boolean },
): RoundRect {
  switch (style) {
    case 'dots':
      return rr(x + 0.05, y + 0.05, 0.9, 0.9, 0.45);
    case 'rounded':
    case 'extra-rounded': {
      const k = style === 'rounded' ? 0.25 : 0.5;
      return rr(x, y, 1, 1, [
        !n.t && !n.l ? k : 0,
        !n.t && !n.r ? k : 0,
        !n.b && !n.r ? k : 0,
        !n.b && !n.l ? k : 0,
      ]);
    }
    case 'classy':
      return rr(x, y, 1, 1, [!n.t && !n.l ? 0.5 : 0, 0, !n.b && !n.r ? 0.5 : 0, 0]);
    default:
      return rr(x, y, 1, 1, 0);
  }
}

/** Lays the code out: the shapes, the logo's place and the caption's. */
export function layout(text: string, style: QrStyle): Layout {
  const level: Level = style.logo ? 'H' : style.level;
  const { size, dark, version } = matrix(text, level);
  const margin = Math.max(2, Math.round(style.margin));
  const framed = !!style.frame;
  const border = framed ? 1.2 : 0;
  const captionBand = framed && style.frame!.caption.trim() ? 5 : framed ? 1.2 : 0;
  const width = size + 2 * margin + 2 * border;
  const height = size + 2 * margin + border + (framed ? captionBand : 0);
  const ox = border + margin;
  const oy = border + margin;
  const shapes: Shape[] = [];

  if (framed) {
    // The frame: a rounded band in its colour, with the light square for the
    // code and its margin cut out of it.
    shapes.push({
      outer: rr(0, 0, width, height, 2),
      inner: rr(border, border, size + 2 * margin, size + 2 * margin, 1.2),
      fill: 'frame',
    });
  }
  if (style.background !== 'transparent') {
    shapes.unshift({
      outer: framed
        ? rr(border, border, size + 2 * margin, size + 2 * margin, 1.2)
        : rr(0, 0, width, height, 0),
      fill: 'background',
    });
  }

  // The logo's clear space: whole modules, centred, with half a module round it.
  let logo: Layout['logo'];
  let clear: { r0: number; r1: number; c0: number; c1: number } | undefined;
  if (style.logo) {
    const share = Math.min(0.3, Math.max(0.1, style.logo.size));
    // The logo fits inside a square of that share, whichever way it is long:
    // a tall logo sized by its width alone would cover the corner patterns.
    const aspect = Math.max(0.2, Math.min(5, style.logo.aspect));
    const lw = size * share * Math.min(1, aspect);
    const lh = size * share * Math.min(1, 1 / aspect);
    const lx = (size - lw) / 2;
    const ly = (size - lh) / 2;
    logo = { x: ox + lx, y: oy + ly, w: lw, h: lh };
    clear = {
      c0: Math.floor(lx - 0.5),
      c1: Math.ceil(lx + lw + 0.5),
      r0: Math.floor(ly - 0.5),
      r1: Math.ceil(ly + lh + 0.5),
    };
  }
  // Alignment patterns are drawn whole, like small corners: a scanner looks
  // for their ring, and a ring of separate dots is not one.
  const aligned = alignmentCentres(version, size);
  const inAlignment = (r: number, c: number) =>
    aligned.some(([ar, ac]) => Math.abs(r - ar) <= 2 && Math.abs(c - ac) <= 2);
  const cleared = (r: number, c: number) =>
    !!clear && r >= clear.r0 && r < clear.r1 && c >= clear.c0 && c < clear.c1;
  const on = (r: number, c: number) =>
    r >= 0 &&
    c >= 0 &&
    r < size &&
    c < size &&
    dark[r]![c]! &&
    !inFinder(r, c, size) &&
    !inAlignment(r, c) &&
    !cleared(r, c);

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!on(r, c)) continue;
      shapes.push({
        outer: dot(style.dots, ox + c, oy + r, {
          t: on(r - 1, c),
          r: on(r, c + 1),
          b: on(r + 1, c),
          l: on(r, c - 1),
        }),
        fill: 'dark',
      });
    }
  }

  // The three finder patterns: a 7-module ring and a 3-module centre.
  const outerR =
    style.corners === 'dot' ? 3.5 : style.corners === 'extra-rounded' ? 2.5 : 0;
  const innerR =
    style.corners === 'dot' ? 2.5 : style.corners === 'extra-rounded' ? 1.5 : 0;
  const centreR =
    style.cornerDots === 'dot' ? 1.5 : style.cornerDots === 'rounded' ? 0.75 : 0;
  for (const [r, c] of [
    [0, 0],
    [0, size - 7],
    [size - 7, 0],
  ] as const) {
    const x = ox + c;
    const y = oy + r;
    shapes.push({
      outer: rr(x, y, 7, 7, outerR),
      inner: rr(x + 1, y + 1, 5, 5, innerR),
      fill: 'corner',
    });
    shapes.push({ outer: rr(x + 2, y + 2, 3, 3, centreR), fill: 'corner' });
  }

  for (const [r, c] of aligned) {
    if (cleared(r, c)) continue;
    const x = ox + c - 2;
    const y = oy + r - 2;
    const k = style.corners === 'dot' ? 1 : style.corners === 'extra-rounded' ? 0.6 : 0;
    shapes.push({
      outer: rr(x, y, 5, 5, 2.5 * k),
      inner: rr(x + 1, y + 1, 3, 3, 1.5 * k),
      fill: 'dark',
    });
    shapes.push({
      outer: rr(x + 2, y + 2, 1, 1, style.cornerDots === 'square' ? 0 : 0.5),
      fill: 'dark',
    });
  }

  const caption =
    framed && style.frame!.caption.trim()
      ? { x: width / 2, y: height - captionBand / 2, size: 2.4 }
      : undefined;

  return {
    modules: size,
    width,
    height,
    originX: ox,
    originY: oy,
    shapes,
    logo,
    caption,
    version,
    level,
  };
}

/* -------------------------------------------------------------- paths */

const K = 0.5523;
const f = (n: number) => Number(n.toFixed(3)).toString();

/** An SVG path for a rounded rectangle, clockwise, with cubic corners. */
export function roundRectPath(b: RoundRect, scale = 1, reverse = false): string {
  const x = b.x * scale;
  const y = b.y * scale;
  const w = b.w * scale;
  const h = b.h * scale;
  const max = Math.min(w, h) / 2;
  const [tl, tr, br, bl] = b.r.map((r) => Math.min(max, r * scale)) as [
    number,
    number,
    number,
    number,
  ];
  if (!reverse) {
    return [
      `M${f(x + tl)} ${f(y)}`,
      `H${f(x + w - tr)}`,
      tr
        ? `C${f(x + w - tr + tr * K)} ${f(y)} ${f(x + w)} ${f(y + tr - tr * K)} ${f(x + w)} ${f(y + tr)}`
        : '',
      `V${f(y + h - br)}`,
      br
        ? `C${f(x + w)} ${f(y + h - br + br * K)} ${f(x + w - br + br * K)} ${f(y + h)} ${f(x + w - br)} ${f(y + h)}`
        : '',
      `H${f(x + bl)}`,
      bl
        ? `C${f(x + bl - bl * K)} ${f(y + h)} ${f(x)} ${f(y + h - bl + bl * K)} ${f(x)} ${f(y + h - bl)}`
        : '',
      `V${f(y + tl)}`,
      tl
        ? `C${f(x)} ${f(y + tl - tl * K)} ${f(x + tl - tl * K)} ${f(y)} ${f(x + tl)} ${f(y)}`
        : '',
      'Z',
    ].join('');
  }
  // Anticlockwise, so a ring's hole is cut out whatever the fill rule.
  return [
    `M${f(x + tl)} ${f(y)}`,
    tl
      ? `C${f(x + tl - tl * K)} ${f(y)} ${f(x)} ${f(y + tl - tl * K)} ${f(x)} ${f(y + tl)}`
      : '',
    `V${f(y + h - bl)}`,
    bl
      ? `C${f(x)} ${f(y + h - bl + bl * K)} ${f(x + bl - bl * K)} ${f(y + h)} ${f(x + bl)} ${f(y + h)}`
      : '',
    `H${f(x + w - br)}`,
    br
      ? `C${f(x + w - br + br * K)} ${f(y + h)} ${f(x + w)} ${f(y + h - br + br * K)} ${f(x + w)} ${f(y + h - br)}`
      : '',
    `V${f(y + tr)}`,
    tr
      ? `C${f(x + w)} ${f(y + tr - tr * K)} ${f(x + w - tr + tr * K)} ${f(y)} ${f(x + w - tr)} ${f(y)}`
      : '',
    'Z',
  ].join('');
}

export function shapePath(shape: Shape, scale = 1): string {
  return (
    roundRectPath(shape.outer, scale) +
    (shape.inner ? roundRectPath(shape.inner, scale, true) : '')
  );
}

/* ----------------------------------------------------------- hit tests */

/** Whether a point is inside a rounded rectangle. */
function insideRound(b: RoundRect, px: number, py: number): boolean {
  if (px < b.x || py < b.y || px > b.x + b.w || py > b.y + b.h) return false;
  const max = Math.min(b.w, b.h) / 2;
  const [tl, tr, br, bl] = b.r.map((r) => Math.min(max, r));
  const corner = (cx: number, cy: number, r: number) =>
    (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
  if (tl && px < b.x + tl && py < b.y + tl) return corner(b.x + tl!, b.y + tl!, tl!);
  if (tr && px > b.x + b.w - tr && py < b.y + tr)
    return corner(b.x + b.w - tr!, b.y + tr!, tr!);
  if (br && px > b.x + b.w - br && py > b.y + b.h - br)
    return corner(b.x + b.w - br!, b.y + b.h - br!, br!);
  if (bl && px < b.x + bl && py > b.y + b.h - bl)
    return corner(b.x + bl!, b.y + b.h - bl!, bl!);
  return true;
}

export function insideShape(shape: Shape, px: number, py: number): boolean {
  return (
    insideRound(shape.outer, px, py) && !(shape.inner && insideRound(shape.inner, px, py))
  );
}
