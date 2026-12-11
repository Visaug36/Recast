import type { ImageKind } from './types';

/**
 * Which image a file is, from its first bytes rather than its name.
 *
 * A photo shared out of a phone is often called `.jpg` and is really HEIC, and
 * a PNG renamed `.jpg` is common enough. The bytes are the only honest answer.
 */
export function sniffImage(head: Uint8Array): ImageKind | undefined {
  const at = (i: number) => head[i] ?? -1;
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...head.subarray(from, to));

  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'jpg';
  if (
    at(0) === 0x89 &&
    ascii(1, 4) === 'PNG' &&
    at(4) === 0x0d &&
    at(5) === 0x0a &&
    at(6) === 0x1a &&
    at(7) === 0x0a
  ) {
    return 'png';
  }
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';

  // An ISO media file: four bytes of box size, then `ftyp` and a brand. HEIC
  // and HEIF photos carry one of these brands; an AVIF or an MP4 does not.
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (
      ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)
    ) {
      return 'heic';
    }
  }
  return undefined;
}

export async function detectImage(file: File): Promise<ImageKind | undefined> {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  return sniffImage(head);
}

/** For the file picker. The bytes still decide. */
export const IMAGE_ACCEPT =
  'image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif';

export const IMAGE_KIND_LABEL: Record<ImageKind, string> = {
  jpg: 'JPEG',
  png: 'PNG',
  webp: 'WebP',
  heic: 'HEIC',
};
