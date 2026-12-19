/**
 * Counting words the way a reader would: in any language, by the browser's
 * own idea of a word where it has one (Intl.Segmenter knows that Chinese and
 * Japanese do not put spaces between words), and by letters and numbers
 * where it does not.
 */

export interface TextStats {
  words: number;
  /** Characters as people see them: an emoji or an accented letter is one. */
  characters: number;
  charactersNoSpaces: number;
  sentences: number;
  paragraphs: number;
  /** Seconds to read silently, at about 238 words a minute. */
  readingSeconds: number;
  /** Seconds to say out loud, at about 150 words a minute. */
  speakingSeconds: number;
}

/** Average silent reading speed for adults (Brysbaert, 2019). */
export const READING_WPM = 238;
/** A comfortable pace for a talk or a presentation. */
export const SPEAKING_WPM = 150;

type SegmenterLike = {
  segment(text: string): Iterable<{ segment: string; isWordLike?: boolean }>;
};

function segmenter(granularity: 'word' | 'sentence' | 'grapheme'): SegmenterLike | null {
  const Seg = (
    Intl as unknown as { Segmenter?: new (l?: string, o?: object) => SegmenterLike }
  ).Segmenter;
  return Seg ? new Seg(undefined, { granularity }) : null;
}

const WORD = /[\p{L}\p{M}\p{N}]+(?:['’\-.][\p{L}\p{M}\p{N}]+)*/gu;

export function countWords(text: string, useSegmenter = true): number {
  const seg = useSegmenter ? segmenter('word') : null;
  if (seg) {
    let n = 0;
    for (const part of seg.segment(text)) if (part.isWordLike) n++;
    return n;
  }
  return text.match(WORD)?.length ?? 0;
}

export function countCharacters(text: string, useSegmenter = true): number {
  const seg = useSegmenter ? segmenter('grapheme') : null;
  if (seg) {
    return Array.from(seg.segment(text)).length;
  }
  return [...text].length;
}

export function countSentences(text: string, useSegmenter = true): number {
  const seg = useSegmenter ? segmenter('sentence') : null;
  const parts = seg
    ? Array.from(seg.segment(text), (p) => p.segment)
    : text.split(/(?<=[.!?؟。！？…])\s+|\n{2,}/);
  return parts.filter((p) => /[\p{L}\p{N}]/u.test(p)).length;
}

export function countParagraphs(text: string): number {
  return text.split(/\n/).filter((line) => /[\p{L}\p{N}]/u.test(line)).length;
}

export function textStats(text: string, useSegmenter = true): TextStats {
  const words = countWords(text, useSegmenter);
  const characters = countCharacters(text, useSegmenter);
  const spaces = countCharacters(text.replace(/[^\s]/g, ''), false);
  return {
    words,
    characters,
    charactersNoSpaces: characters - spaces,
    sentences: countSentences(text, useSegmenter),
    paragraphs: countParagraphs(text),
    readingSeconds: Math.round((words / READING_WPM) * 60),
    speakingSeconds: Math.round((words / SPEAKING_WPM) * 60),
  };
}

/** "45 s", "4 min 10 s", "12 min", "1 h 5 min": as long as it needs to be. */
export function readableDuration(seconds: number): string {
  if (seconds < 1) return '0 s';
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes < 10) return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
  const roundMin = Math.round(seconds / 60);
  if (roundMin < 60) return `${roundMin} min`;
  const h = Math.floor(roundMin / 60);
  const m = roundMin % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
