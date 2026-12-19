import { type Layout, type Paint, type QrStyle, insideShape, shapePath } from './shapes';

/**
 * Colours, the scan rules, and drawing a laid-out code as SVG or as pixels.
 *
 * Both drawings come from the same shapes. The SVG is what is downloaded and
 * what the PNG and PDF are made from; the pixels are drawn here without a
 * canvas, so the tests can decode every style combination in Node.
 */

export type Rgb = [number, number, number];

export function hex(value: string): Rgb | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!m) return null;
  const h = m[1]!.length === 3 ? m[1]!.replace(/./g, (c) => c + c) : m[1]!;
  const v = parseInt(h, 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Relative luminance, as WCAG counts it. */
export function luminance([r, g, b]: Rgb): number {
  const c = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Every colour a paint can show, for the worst-case contrast. */
export function colours(paint: Paint): string[] {
  return typeof paint === 'string' ? [paint] : [paint.from, paint.to];
}

/** Below this, scanners start to miss codes, so the maker does not offer it. */
export const MIN_CONTRAST = 3;

export interface StyleCheck {
  /** Reasons the code would not scan: downloads stay off until they are fixed. */
  problems: string[];
  /** Things to know, that do not stop a scan. */
  notes: string[];
}

/**
 * The rules that keep a styled code scannable. Dark modules must be darker
 * than the background (most phone cameras do not read light-on-dark codes)
 * and stand out from it by at least 3 to 1 at their lightest.
 */
export function checkStyle(style: QrStyle): StyleCheck {
  const problems: string[] = [];
  const notes: string[] = [];
  const background = style.background === 'transparent' ? '#ffffff' : style.background;
  const bg = hex(background);
  const darks = [
    ...colours(style.color),
    ...(style.cornerColor ? [style.cornerColor] : []),
  ];
  if (!bg) problems.push('Choose a background colour.');
  for (const colour of darks) {
    const fg = hex(colour);
    if (!fg || !bg) {
      problems.push('Choose a colour for the code.');
      break;
    }
    if (luminance(fg) >= luminance(bg)) {
      problems.push(
        'The code must be darker than its background. Light codes on a dark background do not scan on most phones.',
      );
      break;
    }
    if (contrast(fg, bg) < MIN_CONTRAST) {
      problems.push(
        `There is not enough contrast between ${colour} and the background for a camera to read it. Make the code darker or the background lighter.`,
      );
      break;
    }
  }
  if (style.background === 'transparent') {
    notes.push(
      'The background is see-through: put the code on something light, or it will not scan.',
    );
  }
  if (style.frame) {
    const frame = hex(style.frame.color);
    const caption = hex(style.frame.captionColor);
    if (frame && caption && style.frame.caption.trim() && contrast(frame, caption) < 3) {
      notes.push('The caption is hard to read on the frame. Pick colours further apart.');
    }
  }
  if (style.logo) {
    notes.push(
      'With a logo, the code uses the highest error correction, so it can still be read with the middle covered.',
    );
  }
  return { problems, notes };
}

/** A gradient's colour at a point, in the drawing's own units. */
function gradientAt(
  paint: Exclude<Paint, string>,
  x: number,
  y: number,
  w: number,
  h: number,
): Rgb {
  const a = hex(paint.from)!;
  const b = hex(paint.to)!;
  let t: number;
  if (paint.type === 'radial') {
    const cx = w / 2;
    const cy = h / 2;
    t = Math.min(1, Math.hypot(x - cx, y - cy) / (Math.hypot(w, h) / 2));
  } else {
    const rad = (paint.angle * Math.PI) / 180;
    const dx = Math.cos(rad);
    const dy = Math.sin(rad);
    // Projected on the gradient's line, through the middle, end to end.
    const half = (Math.abs(dx) * w + Math.abs(dy) * h) / 2;
    t = ((x - w / 2) * dx + (y - h / 2) * dy) / (2 * half) + 0.5;
  }
  t = Math.min(1, Math.max(0, t));
  return [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * t)) as Rgb;
}

/* ------------------------------------------------------------------- SVG */

function escapeXml(text: string): string {
  return text.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * The code as an SVG document, `size` pixels across. `logo` is a data URL,
 * embedded so the file stands alone.
 */
export function toSvg(
  layout: Layout,
  style: QrStyle,
  size: number,
  logo?: string,
): string {
  const { width, height } = layout;
  const px = size / width;
  const pxH = height * px;
  const defs: string[] = [];
  const paintRef = (paint: Paint, id: string) => {
    if (typeof paint === 'string') return paint;
    if (paint.type === 'radial') {
      defs.push(
        `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${width / 2}" cy="${height / 2}" r="${Math.hypot(width, height) / 2}"><stop offset="0" stop-color="${paint.from}"/><stop offset="1" stop-color="${paint.to}"/></radialGradient>`,
      );
    } else {
      const rad = (paint.angle * Math.PI) / 180;
      const dx = Math.cos(rad);
      const dy = Math.sin(rad);
      const half = (Math.abs(dx) * width + Math.abs(dy) * height) / 2;
      defs.push(
        `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${width / 2 - dx * half}" y1="${height / 2 - dy * half}" x2="${width / 2 + dx * half}" y2="${height / 2 + dy * half}"><stop offset="0" stop-color="${paint.from}"/><stop offset="1" stop-color="${paint.to}"/></linearGradient>`,
      );
    }
    return `url(#${id})`;
  };
  const fills = {
    dark: paintRef(style.color, 'dark'),
    corner: style.cornerColor ?? paintRef(style.color, 'dark'),
    background: style.background,
    frame: style.frame?.color ?? '#000000',
  };
  const groups: Record<string, string[]> = {
    background: [],
    frame: [],
    dark: [],
    corner: [],
  };
  for (const shape of layout.shapes) groups[shape.fill]!.push(shapePath(shape));
  const paths = (['background', 'frame', 'dark', 'corner'] as const)
    .filter((k) => groups[k]!.length > 0)
    .map(
      (k) => `<path fill="${fills[k]}" fill-rule="evenodd" d="${groups[k]!.join('')}"/>`,
    )
    .join('');
  const image =
    logo && layout.logo
      ? `<image href="${logo}" x="${layout.logo.x}" y="${layout.logo.y}" width="${layout.logo.w}" height="${layout.logo.h}" preserveAspectRatio="xMidYMid meet"/>`
      : '';
  const caption =
    layout.caption && style.frame
      ? `<text x="${layout.caption.x}" y="${layout.caption.y}" fill="${style.frame.captionColor}" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="${layout.caption.size}" text-anchor="middle" dominant-baseline="central">${escapeXml(style.frame.caption.trim())}</text>`
      : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(size)}" height="${Math.round(pxH)}" viewBox="0 0 ${width} ${height}" shape-rendering="geometricPrecision">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${paths}${image}${caption}</svg>`;
}

/* ---------------------------------------------------------------- pixels */

/**
 * The code as RGBA pixels, `scale` pixels to a module, four samples a pixel.
 * The logo is drawn as a solid block of `logoColour`, which is harder on a
 * scanner than any real picture with light parts.
 */
export function rasterize(
  layout: Layout,
  style: QrStyle,
  scale: number,
  logoColour = '#7f7f7f',
): { data: Uint8ClampedArray; width: number; height: number } {
  const width = Math.ceil(layout.width * scale);
  const height = Math.ceil(layout.height * scale);
  const data = new Uint8ClampedArray(width * height * 4);
  const solid = (paint: string) => hex(paint) ?? [0, 0, 0];
  const page: Rgb = [255, 255, 255];
  const logo = layout.logo;
  const logoRgb = hex(logoColour) ?? [127, 127, 127];
  // Four samples a pixel smooth the edges at small sizes; past eight pixels a
  // module the centre alone is as good.
  const samples = scale >= 8 ? [0.5] : [0.25, 0.75];
  const count = samples.length * samples.length;
  // Shapes later in the list are drawn over earlier ones. Each is filed under
  // the modules it covers, so a sample only tests the few shapes near it.
  const rank = ['background', 'frame', 'dark', 'corner'];
  const order = [...layout.shapes].sort(
    (a, b) => rank.indexOf(a.fill) - rank.indexOf(b.fill),
  );
  const cols = Math.ceil(layout.width);
  const cells: number[][] = Array.from(
    { length: cols * Math.ceil(layout.height) },
    () => [],
  );
  order.forEach((shape, i) => {
    const b = shape.outer;
    for (let cy = Math.floor(b.y); cy < Math.ceil(b.y + b.h); cy++)
      for (let cx = Math.floor(b.x); cx < Math.ceil(b.x + b.w); cx++)
        cells[cy * cols + cx]?.push(i);
  });
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (const sy of samples) {
        for (const sx of samples) {
          const x = (px + sx) / scale;
          const y = (py + sy) / scale;
          let colour: Rgb = page;
          for (const i of cells[Math.floor(y) * cols + Math.floor(x)] ?? []) {
            const shape = order[i]!;
            if (!insideShape(shape, x, y)) continue;
            if (shape.fill === 'background') colour = solid(style.background);
            else if (shape.fill === 'frame')
              colour = solid(style.frame?.color ?? '#000000');
            else if (shape.fill === 'corner' && style.cornerColor)
              colour = solid(style.cornerColor);
            else
              colour =
                typeof style.color === 'string'
                  ? solid(style.color)
                  : gradientAt(style.color, x, y, layout.width, layout.height);
          }
          if (
            logo &&
            x >= logo.x &&
            x <= logo.x + logo.w &&
            y >= logo.y &&
            y <= logo.y + logo.h
          ) {
            colour = logoRgb;
          }
          sr += colour[0];
          sg += colour[1];
          sb += colour[2];
        }
      }
      const o = (py * width + px) * 4;
      data[o] = sr / count;
      data[o + 1] = sg / count;
      data[o + 2] = sb / count;
      data[o + 3] = 255;
    }
  }
  return { data, width, height };
}
