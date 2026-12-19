import FormatIcon from '@/components/FormatIcon';
import type { TileKind } from '@/components/FormatIcon';

/**
 * One drawn icon per tool, in the v4 duotone style: a 1.6px outline over a
 * faint fill of the same colour. Drawn for Recast on a 24-unit grid, inline so
 * the page makes no request for them. A tool with no drawing here falls back to
 * its format tile, so a new tool never shows a blank.
 *
 * `soft` is the shape that gets the faint fill; `line` is what is stroked.
 */
type Glyph = { soft?: string; line: string };

const PAGE = 'M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z';
const FOLD = 'M14 3v5h5';
const CORNERS =
  'M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2';
const FRAME = 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z';
const CROP = 'M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14';
const SQUEEZE = 'M4 14h6v6M20 10h-6V4M14 10l6-6M4 20l6-6';
const LOCK_BODY = 'M5 13a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z';

const GLYPHS: Record<string, Glyph> = {
  'images-to-pdf': {
    soft: 'M3 6a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    line: 'M3 6a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 13l3.5-3.5L10 13l2-2 4 4M19.5 11v9M17 17.5l2.5 2.5 2.5-2.5',
  },
  'scan-to-pdf': { soft: 'M7 7h10v10H7z', line: `${CORNERS}M4 12h16` },
  'read-text': {
    soft: 'M7 7h10v10H7z',
    line: `${CORNERS}M8.5 9.5h7M8.5 12h7M8.5 14.5h4`,
  },
  'img-convert': { line: 'M4 9h14l-3.5-3.5M20 15H6l3.5 3.5' },
  'img-resize': {
    soft: 'M7 7h10v10H7z',
    line: 'M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5',
  },
  'img-compress': { soft: 'M8 8h8v8H8z', line: SQUEEZE },
  'img-crop': { soft: 'M6 6h12v12H6z', line: CROP },
  'img-rotate': {
    soft: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z',
    line: 'M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5M3.5 3.5v5h5',
  },
  'pdf-annotate': {
    soft: 'M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z',
    line: 'M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4',
  },
  'pdf-print': {
    soft: 'M5 9h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z',
    line: 'M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v7H7z',
  },
  'pdf-organize': {
    soft: 'M4 4h6v7H4z',
    line: 'M4 5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM14 5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1zM4 15a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM14 15a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z',
  },
  'pdf-merge': {
    soft: 'M9 15h6v6H9z',
    line: 'M4 3h5v6H4zM15 3h5v6h-5zM6.5 9v1a3 3 0 0 0 3 3h5a3 3 0 0 0 3-3V9M12 13v2M9 15h6v6H9z',
  },
  'pdf-split': {
    soft: 'M9 3h6v6H9z',
    line: 'M9 3h6v6H9zM12 9v2M6.5 15v-1a3 3 0 0 1 3-3h5a3 3 0 0 1 3 3v1M4 15h5v6H4zM15 15h5v6h-5z',
  },
  'pdf-compress': { soft: PAGE, line: `${PAGE}${FOLD}M9 11l3 2 3-2M9 18l3-2 3 2` },
  'pdf-to-images': { soft: PAGE, line: `${PAGE}${FOLD}M8 18l2.5-3 2 2 1.5-2 2.5 3` },
  'pdf-stamp': {
    soft: 'M5 9h14v6H5z',
    line: 'M9.5 4L7.5 20M16.5 4l-2 16M4.5 9h15M4.5 15h15',
  },
  'pdf-crop': { soft: 'M6 6h12v12H6z', line: CROP },
  'pdf-sign': {
    soft: 'M3 18h18v3H3z',
    line: 'M3 16c2.5-5 4.5-8 6.5-8s-.5 8 1.5 8 3-3.5 4.5-3.5 2 2.5 5.5 2.5M3 20.5h18',
  },
  'pdf-fill': {
    soft: 'M5 3h14a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z',
    line: 'M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 8h8M8 12h8M8 16.5l1.5 1.5 3-3',
  },
  'pdf-redact': { soft: 'M8 10h8v3H8z', line: `${PAGE}${FOLD}M8 10h8v3H8zM8 17h5` },
  'pdf-metadata': {
    soft: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z',
    line: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 11v5.5M12 7.75v.01',
  },
  'pdf-protect': { soft: LOCK_BODY, line: `${LOCK_BODY}M8 11V8a4 4 0 0 1 8 0v3M12 15v2` },
  'pdf-unlock': {
    soft: LOCK_BODY,
    line: `${LOCK_BODY}M8 11V8a4 4 0 0 1 7.6-1.7M12 15v2`,
  },
  'pdf-compare': {
    soft: 'M4 4h6v16H4z',
    line: 'M5 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM12 2v2M12 8v2M12 14v2M12 20v2',
  },
  'qr-make': {
    soft: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z',
    line: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5zM14 20h1M20 14v1',
  },
  'qr-read': { soft: 'M9 9h6v6H9z', line: `${CORNERS}M9 9h6v6H9z` },
  'qr-batch': {
    soft: 'M4 4h6v6H4zM4 14h6v6H4z',
    line: 'M4 4h6v6H4zM4 14h6v6H4zM14 5.5h6M14 8.5h4M14 15.5h6M14 18.5h4',
  },
  'text-count': {
    line: 'M6.5 5v14M10.5 5v14M14.5 5v14M18.5 5v14M4 16.5L21 7.5',
  },
  'text-write': { soft: PAGE, line: `${PAGE}${FOLD}M9 12.5h6M9 16h6M9 9h2` },
  'media-convert': {
    soft: FRAME,
    line: `${FRAME}M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4`,
  },
  'media-audio': {
    soft: 'M6 15a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM17 13a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
    line: 'M9 18V5.5L20 3.5V16M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM9 9l11-2',
  },
  'media-trim': {
    soft: 'M6 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM6 14a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
    line: 'M9 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM8.4 8.8L20 19M8.4 15.2L20 5',
  },
  'media-compress': { soft: 'M8 8h8v8H8z', line: SQUEEZE },
  'media-gif': { soft: FRAME, line: `${FRAME}M10 9.5v5l4.2-2.5z` },
};

/** Whether a tool has its own drawing. */
export function hasToolIcon(id: string): boolean {
  return id in GLYPHS;
}

/**
 * A tool's icon on its soft square. `size` is the square; the glyph is drawn
 * at a little over half of it.
 */
export default function ToolIcon({
  id,
  fallback,
  size = 40,
}: {
  id: string;
  fallback: TileKind;
  size?: number;
}) {
  const glyph = GLYPHS[id];
  if (!glyph) return <FormatIcon format={fallback} size={Math.round(size * 0.8)} />;
  const inner = Math.round(size * 0.55);
  return (
    <span
      aria-hidden="true"
      className="grid shrink-0 place-items-center rounded-chip bg-plum-wash text-plum-text"
      style={{ width: size, height: size }}
    >
      <svg
        width={inner}
        height={inner}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        {glyph.soft && (
          <path d={glyph.soft} fill="currentColor" stroke="none" opacity="0.18" />
        )}
        <path d={glyph.line} />
      </svg>
    </span>
  );
}
