import type { MetadataRoute } from 'next';
import { FORMATS } from '@/lib/registry';
import { MIME } from '@/lib/registry/shared';
import { THEME_COLOR } from '@/lib/theme';
import { IMAGES_TO_PDF, READ_TEXT, SCAN_TO_PDF, PDF_TOOLS } from '@/lib/workspaces';

/**
 * The web app manifest: what makes Recast installable, and what lets a phone
 * or a desktop hand it a file.
 *
 * Built here rather than in `app/manifest.ts` so a test can read it with any
 * base path. Every URL carries the base path, because on GitHub Pages the app
 * lives at `/Recast/` and a manifest that says `/` would claim the whole
 * github.io origin as its scope, which the browser refuses.
 */

/** Where shared files are posted. Only the service worker answers it. */
export const SHARE_ACTION = '/share/';

/** Where shared and opened files land, to have a tool picked for them. */
export const OPEN_PATH = '/open/';

/** The form field the share sheet puts its files in. */
export const SHARE_FIELD = 'files';

/** Extensions Recast reads that the registry names differently. */
const EXTRA_EXTENSIONS: Partial<Record<string, string[]>> = {
  md: ['.markdown'],
  txt: ['.text'],
  html: ['.htm'],
  csv: ['.tsv'],
};

/** Photos, which go to the image tools rather than to Just convert. */
const IMAGE_TYPES: Record<string, string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'image/gif': ['.gif'],
  'image/avif': ['.avif'],
  'image/heic': ['.heic'],
  'image/heif': ['.heif'],
};

/**
 * MIME type to extensions, for "Open with". Every document format the
 * registry reads, plus the photo kinds.
 */
export function fileTypes(): Record<string, string[]> {
  const types: Record<string, string[]> = {};
  for (const format of FORMATS) {
    const mime = MIME[format];
    types[mime] = [
      ...(types[mime] ?? []),
      `.${format}`,
      ...(EXTRA_EXTENSIONS[format] ?? []),
    ];
  }
  return { ...types, ...IMAGE_TYPES };
}

/** The tools reached most often from a phone, by name rather than by search. */
const SHORTCUTS = [
  IMAGES_TO_PDF,
  SCAN_TO_PDF,
  PDF_TOOLS.find((t) => t.id === 'pdf-merge')!,
  READ_TEXT,
];

export function webManifest(basePath: string): MetadataRoute.Manifest {
  const at = (path: string) => `${basePath}${path}`;
  const types = fileTypes();
  return {
    id: at('/'),
    name: 'Recast',
    short_name: 'Recast',
    description:
      'Convert, combine and fix documents, PDFs and photos without uploading them. Works offline once opened.',
    start_url: at('/'),
    scope: at('/'),
    display: 'standalone',
    background_color: THEME_COLOR.light,
    theme_color: THEME_COLOR.light,
    categories: ['productivity', 'utilities'],
    icons: [
      { src: at('/icon-192.png'), sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: at('/icon-512.png'), sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: at('/icon-maskable-512.png'),
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    // A long press on the installed icon, or a right click on it, offers these.
    shortcuts: SHORTCUTS.map((tool) => ({
      name: tool.name,
      url: at(tool.href),
      icons: [{ src: at('/icon-192.png'), sizes: '192x192', type: 'image/png' }],
    })),
    share_target: {
      action: at(SHARE_ACTION),
      method: 'post',
      enctype: 'multipart/form-data',
      params: {
        files: [
          {
            name: SHARE_FIELD,
            accept: [...Object.keys(types), ...Object.values(types).flat()],
          },
        ],
      },
    },
    // Not in Next's type yet; Chrome and Edge read it.
    ...({
      file_handlers: [{ action: at(OPEN_PATH), accept: types }],
      launch_handler: { client_mode: 'auto' },
    } as object),
  };
}
