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
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return 'gif';

  // An ISO media file: four bytes of box size, then `ftyp` and a brand. HEIC
  // and HEIF photos carry one of these brands, AVIF pictures another; an MP4
  // carries neither.
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (HEVC_BRANDS.includes(brand)) return 'heic';
    if (AV1_BRANDS.includes(brand)) return 'avif';
    if (brand === 'mif1' || brand === 'msf1') {
      // The generic HEIF brands are also an AVIF's first brand now and then.
      // The compatible brands that follow say which codec is inside.
      const size = Math.min(
        head.length,
        ((at(0) << 24) | (at(1) << 16) | (at(2) << 8) | at(3)) >>> 0,
      );
      const others: string[] = [];
      for (let i = 16; i + 4 <= size; i += 4) others.push(ascii(i, i + 4));
      if (
        others.some((b) => AV1_BRANDS.includes(b)) &&
        !others.some((b) => HEVC_BRANDS.includes(b))
      ) {
        return 'avif';
      }
      return 'heic';
    }
  }
  return undefined;
}

const HEVC_BRANDS = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx'];
const AV1_BRANDS = ['avif', 'avis'];

/** Bytes enough for the signature and an ISO file's list of brands. */
export const SNIFF_BYTES = 64;

export async function detectImage(file: File): Promise<ImageKind | undefined> {
  const head = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer());
  return sniffImage(head);
}

/** For the file picker. The bytes still decide. */
export const IMAGE_ACCEPT =
  'image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.gif,.avif,.heic,.heif';

export const IMAGE_KIND_LABEL: Record<ImageKind, string> = {
  jpg: 'JPEG',
  png: 'PNG',
  webp: 'WebP',
  gif: 'GIF',
  avif: 'AVIF',
  heic: 'HEIC',
};

/** The type a browser's decoder is told the bytes are. */
export const IMAGE_MIME: Record<ImageKind, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  heic: 'image/heic',
};
