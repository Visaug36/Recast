import type { TileKind } from '@/components/FormatIcon';
import { FORMATS, FORMAT_LABEL, allRoutes, type Format } from '@/lib/registry';

export type WorkspaceId =
  | 'pdf'
  | 'word'
  | 'powerpoint'
  | 'data'
  | 'images'
  | 'text'
  | 'ebooks'
  | 'opendocument'
  | 'qr'
  | 'media';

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
 * Reading text from photos, scans and scanned PDFs. It belongs to Images and
 * is listed in PDF as well, where someone with a scanned PDF looks for it;
 * anything that counts tools counts it once.
 */
export const READ_TEXT: Tool = {
  id: 'read-text',
  name: 'Read text (OCR)',
  href: '/w/images/read-text/',
  icon: 'img',
  blurb: 'Text from photos, scans and scanned PDFs, as text, a searchable PDF or Word.',
  keywords:
    'ocr text recognition extract copy searchable scanned scan photo picture tesseract editable word docx txt',
};

/**
 * The Images workspace's batch tools. Each has a page at `/w/images/<slug>/`,
 * and its slug is the tool's name in `lib/images/tools.ts`.
 */
export const IMAGE_TOOLS: readonly Tool[] = [
  {
    id: 'img-convert',
    name: 'Convert images',
    href: '/w/images/convert/',
    icon: 'img',
    blurb: 'JPEG, PNG, WebP, GIF and AVIF into JPEG, PNG or WebP, a whole batch at once.',
    keywords:
      'convert change format jpg jpeg png webp gif avif heic .jpg .jpeg .png .webp .gif .avif .heic',
  },
  {
    id: 'img-resize',
    name: 'Resize images',
    href: '/w/images/resize/',
    icon: 'img',
    blurb: 'A percentage, a box to fit in, or an exact size in pixels.',
    keywords: 'resize scale smaller dimensions pixels width height shrink enlarge',
  },
  {
    id: 'img-compress',
    name: 'Compress images',
    href: '/w/images/compress/',
    icon: 'img',
    blurb: 'Smaller files at a quality you pick, with the sizes before and after.',
    keywords: 'compress reduce file size smaller optimise optimize quality kb mb',
  },
  {
    id: 'img-crop',
    name: 'Crop images',
    href: '/w/images/crop/',
    icon: 'img',
    blurb: 'One shape for every picture, and each crop moved where it should be.',
    keywords: 'crop trim cut square 4:3 16:9 aspect ratio',
  },
  {
    id: 'img-rotate',
    name: 'Rotate images',
    href: '/w/images/rotate/',
    icon: 'img',
    blurb: 'Turn and flip a batch of pictures the right way round.',
    keywords: 'rotate turn flip mirror sideways upside down orientation',
  },
];

/**
 * The PDF workspace's tools, in the order its page lists them. Each has a page
 * at `/w/pdf/<id>/`, and its id is the tool's name in the worker.
 */
export const PDF_TOOLS: readonly Tool[] = [
  {
    id: 'pdf-annotate',
    name: 'Annotate a PDF',
    href: '/w/pdf/annotate/',
    icon: 'pdf',
    blurb:
      'Highlight, underline, draw, add text, notes and pictures, saved into the PDF.',
    keywords:
      'annotate highlight underline strike strikethrough markup pen draw ink comment sticky note text box stamp study notes',
  },
  {
    id: 'pdf-print',
    name: 'Print layouts',
    href: '/w/pdf/print/',
    icon: 'pdf',
    blurb:
      'Handouts with lines for notes, pages per sheet, booklets and the folded tarheyyi sheet.',
    keywords:
      'print handout handouts slides notes lines n-up pages per sheet booklet saddle stitch fold folded sheet tarheyyi tarhiyya exam sheet double sided duplex imposition',
  },
  {
    id: 'pdf-organize',
    name: 'Organize pages',
    href: '/w/pdf/organize/',
    icon: 'pdf',
    blurb: 'Put pages in order, turn them, take some out or add blank ones.',
    keywords:
      'reorder rotate delete remove extract insert blank pages thumbnails arrange',
  },
  {
    id: 'pdf-merge',
    name: 'Merge PDFs',
    href: '/w/pdf/merge/',
    icon: 'pdf',
    blurb: 'Join several PDFs into one, in the order you choose.',
    keywords: 'combine join append concatenate',
  },
  {
    id: 'pdf-split',
    name: 'Split a PDF',
    href: '/w/pdf/split/',
    icon: 'pdf',
    blurb: 'Cut a PDF into several: by page range, every few pages, or one per page.',
    keywords: 'split separate extract ranges burst',
  },
  {
    id: 'pdf-compress',
    name: 'Compress a PDF',
    href: '/w/pdf/compress/',
    icon: 'pdf',
    blurb: 'Make a PDF smaller by saving its photos at a lower quality.',
    keywords: 'compress shrink reduce size smaller optimize',
  },
  {
    id: 'pdf-to-images',
    name: 'PDF to images',
    href: '/w/pdf/to-images/',
    icon: 'pdf',
    blurb: 'Each page as a JPEG or PNG picture, at the resolution you choose.',
    keywords: 'jpg jpeg png image picture export dpi render',
  },
  {
    id: 'pdf-stamp',
    name: 'Page numbers and watermark',
    href: '/w/pdf/stamp/',
    icon: 'pdf',
    blurb: 'Number the pages, add a header or footer, or a watermark.',
    keywords: 'page numbers header footer watermark stamp draft confidential bates',
  },
  {
    id: 'pdf-crop',
    name: 'Crop pages',
    href: '/w/pdf/crop/',
    icon: 'pdf',
    blurb: 'Trim the margins of every page, or just some.',
    keywords: 'crop trim margins',
  },
  {
    id: 'pdf-sign',
    name: 'Sign a PDF',
    href: '/w/pdf/sign/',
    icon: 'pdf',
    blurb: 'Draw, type or upload your signature and place it on the page.',
    keywords: 'signature sign initials draw',
  },
  {
    id: 'pdf-fill',
    name: 'Fill a form',
    href: '/w/pdf/fill/',
    icon: 'pdf',
    blurb: 'Type into a PDF form, then lock the answers in if you like.',
    keywords: 'form fill fields acroform flatten',
  },
  {
    id: 'pdf-redact',
    name: 'Redact a PDF',
    href: '/w/pdf/redact/',
    icon: 'pdf',
    blurb: 'Remove text and pictures for good, not just cover them.',
    keywords: 'redact remove black out censor hide privacy',
  },
  {
    id: 'pdf-metadata',
    name: 'Document details',
    href: '/w/pdf/metadata/',
    icon: 'pdf',
    blurb: 'Change a PDF’s title and author, or remove every detail for privacy.',
    keywords: 'metadata properties title author strip privacy exif xmp',
  },
  {
    id: 'pdf-protect',
    name: 'Add a password',
    href: '/w/pdf/protect/',
    icon: 'pdf',
    blurb: 'Lock a PDF so it needs a password to open.',
    keywords: 'password protect encrypt lock aes',
  },
  {
    id: 'pdf-unlock',
    name: 'Remove a password',
    href: '/w/pdf/unlock/',
    icon: 'pdf',
    blurb: 'Take the password off a PDF you can already open.',
    keywords: 'unlock decrypt remove password',
  },
  {
    id: 'pdf-compare',
    name: 'Compare PDFs',
    href: '/w/pdf/compare/',
    icon: 'pdf',
    blurb: 'See which lines of text changed between two versions.',
    keywords: 'compare diff difference versions changes',
  },
];

/** QR Studio: making codes, reading them, and many at once from a list. */
export const QR_TOOLS: readonly Tool[] = [
  {
    id: 'qr-make',
    name: 'Make a QR code',
    href: '/w/qr/make/',
    icon: 'qr',
    blurb: 'Links, Wi-Fi, contacts, events and more, styled your way, checked to scan.',
    keywords:
      'qr code generator make create link url wifi wi-fi contact vcard email sms phone location map event calendar logo colour gradient frame scan me png svg',
  },
  {
    id: 'qr-read',
    name: 'Read a QR code',
    href: '/w/qr/read/',
    icon: 'qr',
    blurb: 'Scan with the camera, or from a picture or a pasted screenshot.',
    keywords:
      'qr code reader scanner scan decode camera screenshot picture what does it say',
  },
  {
    id: 'qr-batch',
    name: 'QR codes from a list',
    href: '/w/qr/batch/',
    icon: 'qr',
    blurb: 'One code for each line or CSV row, all in the same style, as a ZIP.',
    keywords: 'qr batch bulk many list csv spreadsheet zip codes',
  },
];

/** Utilities in Text and Markdown: counting words and writing a document. */
export const TEXT_TOOLS: readonly Tool[] = [
  {
    id: 'text-count',
    name: 'Word counter',
    href: '/w/text/count/',
    icon: 'txt',
    blurb: 'Words, characters, sentences and paragraphs, with reading and speaking time.',
    keywords:
      'word count counter characters letters sentences paragraphs reading time speaking time essay limit',
  },
  {
    id: 'text-write',
    name: 'Write a document',
    href: '/w/text/write/',
    icon: 'docx',
    blurb: 'Headings, lists, tables and pictures, saved as Word, PDF or Markdown.',
    keywords:
      'write document editor word processor docx pdf markdown heading bold italic list table picture notes essay',
  },
];

/** The Media workspace: video and sound, on the browser's own codecs. */
export const MEDIA_TOOLS: readonly Tool[] = [
  {
    id: 'media-convert',
    name: 'Convert a video',
    href: '/w/media/convert/',
    icon: 'media',
    blurb:
      'MP4, WebM, MOV and MKV, one into another, copied without loss where it can be.',
    keywords:
      'video convert mp4 webm mov mkv m4v .mp4 .webm .mov .mkv quicktime matroska container change format',
  },
  {
    id: 'media-audio',
    name: 'Video to sound',
    href: '/w/media/audio/',
    icon: 'media',
    blurb: 'The sound from a video or an audio file, as MP3, M4A, Opus or WAV.',
    keywords:
      'audio sound music mp3 m4a aac opus wav ogg flac extract audio from video convert audio .mp3 .m4a .wav song podcast',
  },
  {
    id: 'media-trim',
    name: 'Trim video or audio',
    href: '/w/media/trim/',
    icon: 'media',
    blurb: 'Keep only the part you want, with a preview to find the start and the end.',
    keywords: 'trim cut clip shorten start end video audio part section',
  },
  {
    id: 'media-compress',
    name: 'Make a video smaller',
    href: '/w/media/compress/',
    icon: 'media',
    blurb: 'Fit for WhatsApp, fit for email, or under a size you choose.',
    keywords:
      'compress reduce shrink smaller size video whatsapp email mb megabytes send share',
  },
  {
    id: 'media-gif',
    name: 'Video to GIF',
    href: '/w/media/gif/',
    icon: 'media',
    blurb: 'A few seconds of a video as an animated GIF that plays anywhere.',
    keywords: 'gif animated animation video to gif clip meme loop',
  },
];

/** A Media tool's slug: `trim` for `/w/media/trim/`. */
export function mediaToolSlug(tool: Tool): string {
  return tool.id.replace(/^media-/, '');
}

/** The Media tool at `/w/media/<slug>/`. */
export function mediaTool(slug: string): Tool | undefined {
  return MEDIA_TOOLS.find((tool) => mediaToolSlug(tool) === slug);
}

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
    tools: [...PDF_TOOLS, READ_TEXT],
    accent: { text: 'text-accent-pdf', border: 'border-accent-pdf', bg: 'bg-accent-pdf' },
  },
  {
    id: 'images',
    name: 'Images',
    formats: [],
    icon: 'img',
    tools: [IMAGES_TO_PDF, SCAN_TO_PDF, ...IMAGE_TOOLS, READ_TEXT],
    accent: {
      text: 'text-accent-images',
      border: 'border-accent-images',
      bg: 'bg-accent-images',
    },
  },
  {
    id: 'qr',
    name: 'QR Studio',
    formats: [],
    icon: 'qr',
    tools: QR_TOOLS,
    accent: { text: 'text-accent-qr', border: 'border-accent-qr', bg: 'bg-accent-qr' },
  },
  {
    id: 'media',
    name: 'Media',
    formats: [],
    icon: 'media',
    tools: MEDIA_TOOLS,
    accent: {
      text: 'text-accent-media',
      border: 'border-accent-media',
      bg: 'bg-accent-media',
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
    tools: TEXT_TOOLS,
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

/**
 * Every tool once, in workspace order. A tool listed in two workspaces, such
 * as Read text, is one tool, so this is what a count should use.
 */
export function allTools(): Tool[] {
  const seen = new Map<string, Tool>();
  for (const ws of WORKSPACES)
    for (const tool of ws.tools) seen.set(tool.id, seen.get(tool.id) ?? tool);
  return [...seen.values()];
}

/** The tools listed in more than one workspace. */
export function sharedTools(): Tool[] {
  return allTools().filter(
    (tool) => WORKSPACES.filter((ws) => ws.tools.includes(tool)).length > 1,
  );
}

export function workspace(id: string): Workspace | undefined {
  return WORKSPACES.find((w) => w.id === id);
}

/** A PDF tool's slug: `merge` for `/w/pdf/merge/`. */
export function pdfToolSlug(tool: Tool): string {
  return tool.id.replace(/^pdf-/, '');
}

/** The PDF tool at `/w/pdf/<slug>/`. */
export function pdfTool(slug: string): Tool | undefined {
  return PDF_TOOLS.find((tool) => pdfToolSlug(tool) === slug);
}

/** An image tool's slug: `resize` for `/w/images/resize/`. */
export function imageToolSlug(tool: Tool): string {
  return tool.id.replace(/^img-/, '');
}

/** The image tool at `/w/images/<slug>/`. */
export function imageTool(slug: string): Tool | undefined {
  return IMAGE_TOOLS.find((tool) => imageToolSlug(tool) === slug);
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
    if (names.length > 3)
      return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;
    return names.length > 1
      ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
      : (names[0] ?? '');
  }
  const targets = FORMATS.filter(
    (f) => !ws.formats.includes(f) && pairsFrom(ws).some((p) => p.to === f),
  );
  const named = targets.slice(0, 3).map((f) => FORMAT_LABEL[f]);
  const rest = targets.length - named.length;
  const to =
    rest > 0
      ? `To ${named.join(', ')} and ${rest} more`
      : `To ${named.slice(0, -1).join(', ')}${named.length > 1 ? ' and ' : ''}${named.at(-1) ?? ''}`;
  if (ws.tools.length === 0) return to;
  return `${to}, plus ${ws.tools.length === 1 ? 'one tool' : `${ws.tools.length} tools`}`;
}

/** The href for a workspace, with the trailing slash the static export serves. */
export function hrefOf(ws: Workspace): string {
  return `/w/${ws.id}/`;
}
