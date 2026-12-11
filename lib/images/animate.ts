/// <reference lib="webworker" />

import { IMAGE_MIME } from './detect';
import type { ImageKind } from './types';

/** An animated picture, open for reading frame by frame. */
export interface Animation {
  decoder: ImageDecoder;
  frames: number;
  /** How many times it repeats after the first play. Infinity is forever. */
  repeats: number;
}

/** Kinds that can move. JPEG and HEIC photos never do here. */
const MOVING: ReadonlySet<ImageKind> = new Set(['gif', 'png', 'webp', 'avif']);

/**
 * The picture's frames, when it has more than one and this browser can read
 * them one by one (WebCodecs' `ImageDecoder`). Undefined for a still picture,
 * and for a browser without the decoder, which then keeps the first frame.
 *
 * The decoder hands back every frame whole, already laid over the ones before
 * it, so each can be drawn and written on its own.
 */
export async function openAnimation(
  file: Blob,
  kind: ImageKind,
): Promise<Animation | undefined> {
  if (!MOVING.has(kind) || typeof ImageDecoder === 'undefined') return undefined;
  const type = IMAGE_MIME[kind];
  try {
    if (!(await ImageDecoder.isTypeSupported(type))) return undefined;
  } catch {
    return undefined;
  }
  const decoder = new ImageDecoder({
    data: await file.arrayBuffer(),
    type,
    preferAnimation: true,
  });
  try {
    await decoder.tracks.ready;
    await decoder.completed;
    const track = decoder.tracks.selectedTrack;
    if (!track || !track.animated || track.frameCount < 2) {
      decoder.close();
      return undefined;
    }
    return { decoder, frames: track.frameCount, repeats: track.repetitionCount };
  } catch {
    decoder.close();
    return undefined;
  }
}

/** One frame and how long it shows, in milliseconds. */
export async function frameAt(
  animation: Animation,
  index: number,
): Promise<{ image: VideoFrame; delay: number }> {
  const { image } = await animation.decoder.decode({ frameIndex: index });
  // Browsers show a GIF frame with no delay, or a very short one, for 100 ms.
  const ms = image.duration ? image.duration / 1000 : 0;
  return { image, delay: ms >= 20 ? ms : 100 };
}

/** The loop count a file stores: plays (APNG, WebP) or repeats (GIF), 0 for forever. */
export function storedLoops(repeats: number, kind: 'gif' | 'png' | 'webp'): number {
  if (!Number.isFinite(repeats)) return 0;
  const count = Math.max(0, Math.round(repeats));
  return kind === 'gif' ? Math.min(0xffff, count) : Math.min(0xffff, count + 1);
}
