import type { TileKind } from '@/components/FormatIcon';
import { FORMATS, FORMAT_LABEL, allRoutes, type Format } from '@/lib/registry';

export type WorkspaceId =
  'pdf' | 'word' | 'powerpoint' | 'data' | 'images' | 'text' | 'ebooks' | 'opendocument';

/** A tool that is not a registry conversion, such as Images to PDF. */
export interface Tool {
  id: string;
  name: string;
  href: string;
  icon: TileKind;
  /** One line on what it is for, shown on the workspace page. */
  blurb: string;
  /** Extra words the palette should find it by. */
  keywords: string;
}

export interface Workspace {
  id: WorkspaceId;
  name: string;
  /** The formats this workspace owns. Every format belongs to exactly one. */
  formats: readonly Format[];
  /** The tile that stands for the workspace on the home ledger. */
  icon: TileKind;
  /** Tools of its own, beyond the conversions the registry declares. */
  tools: readonly Tool[];
  /**
   * The accent, as whole class names so Tailwind finds them in the source.
   * Built from a template string, a class would be missing from the CSS.
   */
  accent: { text: string; border: string; bg: string };
}

export const IMAGES_TO_PDF: Tool = {
  id: 'images-to-pdf',
  name: 'Images to PDF',
  href: '/w/images/to-pdf/',
  icon: 'img',
  blurb: 'Photos into pages: crop, turn, straighten and put them in order.',
  keywords: 'jpg jpeg png webp heic .jpg .jpeg .png .webp .heic photo camera',
};

export const SCAN_TO_PDF: Tool = {
  id: 'scan-to-pdf',
  name: 'Scan to PDF',
  href: '/w/images/scan/',
  icon: 'img',
  blurb: 'Photos of notes and sheets, flattened and cleaned into a PDF.',
  keywords:
    'scan scanner document paper notes handwritten exam sheet camera photo flatten',
};

/**
 * The workspaces, in the order the home ledger shows them.
 *
 * This is a map from the registry, not a second registry: the formats are the
 * registry's own, and which pairs a workspace offers is read from `allRoutes`
 * at render time. Adding a converter shows up here without touching this file.
 */
export const WORKSPACES: readonly Workspace[] = [
  {
    id: 'pdf',
    name: 'PDF',
    formats: ['pdf'],
    icon: 'pdf',
    tools: [],
    accent: { text: 'text-accent-pdf', border: 'border-accent-pdf', bg: 'bg-accent-pdf' },
  },
  {
    id: 'images',
    name: 'Images',
    formats: [],
    icon: 'img',
    tools: [IMAGES_TO_PDF, SCAN_TO_PDF],
    accent: {
      text: 'text-accent-images',
      border: 'border-accent-images',
      bg: 'bg-accent-images',
    },
  },
  {
    id: 'word',
    name: 'Word',
    formats: ['docx', 'rtf'],
    icon: 'docx',
    tools: [],
    accent: {
      text: 'text-accent-word',
      border: 'border-accent-word',
      bg: 'bg-accent-word',
    },
  },
  {
    id: 'powerpoint',
    name: 'PowerPoint',
    formats: ['pptx'],
    icon: 'pptx',
    tools: [],
    accent: {
      text: 'text-accent-powerpoint',
      border: 'border-accent-powerpoint',
      bg: 'bg-accent-powerpoint',
    },
  },
  {
    id: 'data',
    name: 'Excel and data',
    formats: ['xlsx', 'csv', 'json'],
    icon: 'xlsx',
    tools: [],
    accent: {
      text: 'text-accent-data',
      border: 'border-accent-data',
      bg: 'bg-accent-data',
    },
  },
  {
    id: 'text',
    name: 'Text and Markdown',
    formats: ['md', 'txt', 'html'],
    icon: 'md',
    tools: [],
    accent: {
      text: 'text-accent-text',
      border: 'border-accent-text',
      bg: 'bg-accent-text',
    },
  },
  {
    id: 'ebooks',
    name: 'eBooks',
    formats: ['epub'],
    icon: 'epub',
    tools: [],
    accent: {
      text: 'text-accent-ebooks',
      border: 'border-accent-ebooks',
      bg: 'bg-accent-ebooks',
    },
  },
  {
    id: 'opendocument',
    name: 'OpenDocument',
    formats: ['odt', 'ods', 'odp'],
    icon: 'odt',
    tools: [],
    accent: {
      text: 'text-accent-opendocument',
      border: 'border-accent-opendocument',
      bg: 'bg-accent-opendocument',
    },
  },
];

export function workspace(id: string): Workspace | undefined {
  return WORKSPACES.find((w) => w.id === id);
}

/** The workspace that owns a format. */
export function workspaceOf(format: Format): Workspace {
  const found = WORKSPACES.find((w) => w.formats.includes(format));
  if (!found) throw new Error(`no workspace owns .${format}`);
  return found;
}

export interface Pair {
  from: Format;
  to: Format;
}

/** Pairs that start in this workspace, in the registry's display order. */
export function pairsFrom(ws: Workspace): Pair[] {
  return allRoutes()
    .filter((r) => ws.formats.includes(r.from))
    .map(({ from, to }) => ({ from, to }));
}

/** Pairs that end in this workspace and start somewhere else. */
export function pairsInto(ws: Workspace): Pair[] {
  return allRoutes()
    .filter((r) => ws.formats.includes(r.to) && !ws.formats.includes(r.from))
    .map(({ from, to }) => ({ from, to }));
}

/** How a workspace's pairs read on the home ledger: "To PDF, Markdown and 3 more". */
export function summary(ws: Workspace): string {
  if (ws.formats.length === 0) {
    const names = ws.tools.map((t) => t.name);
    return names.length > 1
      ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
      : (names[0] ?? '');
  }
  const targets = FORMATS.filter(
    (f) => !ws.formats.includes(f) && pairsFrom(ws).some((p) => p.to === f),
  );
  const named = targets.slice(0, 3).map((f) => FORMAT_LABEL[f]);
  const rest = targets.length - named.length;
  return rest > 0
    ? `To ${named.join(', ')} and ${rest} more`
    : `To ${named.slice(0, -1).join(', ')}${named.length > 1 ? ' and ' : ''}${named.at(-1) ?? ''}`;
}

/** The href for a workspace, with the trailing slash the static export serves. */
export function hrefOf(ws: Workspace): string {
  return `/w/${ws.id}/`;
}
