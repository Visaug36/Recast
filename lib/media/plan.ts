/**
 * The Media workspace's decisions, kept apart from Mediabunny so they can be
 * tested without a browser: which file names come out, how big a picture a
 * preset allows, what bitrate a target size leaves for the picture, and which
 * codecs each container tries, in order.
 */

export type Container = 'mp4' | 'webm' | 'mov' | 'mkv';
export type AudioFormat = 'mp3' | 'm4a' | 'opus' | 'wav';
export type Preset = 'whatsapp' | 'email' | 'smaller' | 'size';

export type VideoCodecName = 'avc' | 'hevc' | 'vp9' | 'vp8' | 'av1';
export type AudioCodecName = 'aac' | 'opus' | 'mp3' | 'vorbis' | 'pcm-s16';

/** What one run of a Media tool should make. Times are in seconds. */
export type MediaJob =
  | { tool: 'convert'; container: Container; start?: number; end?: number }
  | { tool: 'audio'; format: AudioFormat; kbps: number; start?: number; end?: number }
  | { tool: 'trim'; start: number; end: number }
  | { tool: 'compress'; preset: Preset; megabytes?: number }
  | { tool: 'gif'; start: number; end: number; width: number; fps: number };

export const CONTAINERS: readonly { value: Container; label: string }[] = [
  { value: 'mp4', label: 'MP4' },
  { value: 'webm', label: 'WebM' },
  { value: 'mov', label: 'MOV' },
  { value: 'mkv', label: 'MKV' },
];

export const AUDIO_FORMATS: readonly { value: AudioFormat; label: string }[] = [
  { value: 'mp3', label: 'MP3' },
  { value: 'm4a', label: 'M4A' },
  { value: 'opus', label: 'Opus' },
  { value: 'wav', label: 'WAV' },
];

/** Video codecs each container is tried with, most widely played first. */
export const VIDEO_CODECS: Record<Container, readonly VideoCodecName[]> = {
  mp4: ['avc', 'hevc', 'vp9', 'av1'],
  mov: ['avc', 'hevc'],
  webm: ['vp9', 'vp8', 'av1'],
  mkv: ['avc', 'vp9', 'hevc', 'av1', 'vp8'],
};

/** Audio codecs each container is tried with. */
export const AUDIO_CODECS: Record<Container, readonly AudioCodecName[]> = {
  mp4: ['aac', 'opus', 'mp3'],
  mov: ['aac', 'mp3'],
  webm: ['opus', 'vorbis'],
  mkv: ['aac', 'opus', 'mp3', 'vorbis'],
};

/** The codec an audio format always uses: each one names exactly one. */
export const AUDIO_CODEC_OF: Record<AudioFormat, AudioCodecName> = {
  mp3: 'mp3',
  m4a: 'aac',
  opus: 'opus',
  wav: 'pcm-s16',
};

export const EXTENSION: Record<Container | AudioFormat | 'gif', string> = {
  mp4: 'mp4',
  webm: 'webm',
  mov: 'mov',
  mkv: 'mkv',
  mp3: 'mp3',
  m4a: 'm4a',
  opus: 'opus',
  wav: 'wav',
  gif: 'gif',
};

/** What each preset allows. `bytes` is the most the file may weigh. */
export const PRESETS: Record<
  Exclude<Preset, 'size'>,
  { label: string; longest: number; bytes?: number; needs?: 'avc' }
> = {
  // WhatsApp sends videos up to 16 MB as video, rather than as a document,
  // and plays H.264 everywhere; 720p keeps a minute or two inside that.
  whatsapp: { label: 'Fit for WhatsApp', longest: 1280, bytes: 15.5e6, needs: 'avc' },
  // Gmail and Outlook stop attachments at 20 to 25 MB.
  email: { label: 'Fit for email', longest: 1280, bytes: 19e6 },
  smaller: { label: 'Just smaller', longest: 1280 },
};

/** The lowest video bitrate worth making: below this a picture is mush. */
export const MIN_VIDEO_BPS = 120_000;

/** The audio bitrate the compress presets keep. */
export const COMPRESS_AUDIO_BPS = 96_000;

/** The file name without its extension: "holiday" for "holiday.final.mp4" is "holiday.final". */
export function stem(name: string): string {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  return base.trim() || 'media';
}

/** The name of what a job makes from `name`. */
export function outputName(name: string, job: MediaJob): string {
  const s = stem(name);
  switch (job.tool) {
    case 'convert':
      return `${s}.${EXTENSION[job.container]}`;
    case 'audio':
      return `${s}.${EXTENSION[job.format]}`;
    case 'trim':
      return `${s}-trimmed.${trimExtension(name)}`;
    case 'compress':
      return `${s}-smaller.mp4`;
    case 'gif':
      return `${s}.gif`;
  }
}

/** A trim keeps the container it was given, where Recast can write it. */
export function trimExtension(name: string): string {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  if (ext === 'm4v') return 'mp4';
  if (ext === 'oga') return 'ogg';
  // Sound in a container Recast cannot write goes into M4A, not into an MP4
  // that players would open as a video with no picture.
  if (['aac', 'flac', 'm4b', 'caf', 'aif', 'aiff', 'wma'].includes(ext)) return 'm4a';
  return ['mp4', 'webm', 'mov', 'mkv', 'mp3', 'm4a', 'wav', 'ogg', 'opus'].includes(ext)
    ? ext
    : 'mp4';
}

/** The container a trim writes into, by extension. */
export function trimContainer(ext: string): Container | AudioFormat | 'ogg' {
  if (ext === 'mp4' || ext === 'webm' || ext === 'mov' || ext === 'mkv') return ext;
  if (ext === 'mp3' || ext === 'm4a' || ext === 'wav' || ext === 'opus') return ext;
  return 'ogg';
}

/**
 * A size that fits inside `longest` on its long side, keeps the shape, and is
 * even both ways (most encoders refuse odd sizes). A smaller picture is kept.
 */
export function fitInside(
  width: number,
  height: number,
  longest: number,
): { width: number; height: number } {
  const scale = Math.min(1, longest / Math.max(width, height));
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/**
 * The video bitrate that keeps a file of `seconds` under `bytes`, after the
 * audio and about 4% for the container. Null when even the floor would not fit.
 */
export function videoBitrateFor(
  bytes: number,
  seconds: number,
  audioBps: number,
): number | null {
  if (!(seconds > 0) || !(bytes > 0)) return null;
  const total = (bytes * 8 * 0.96) / seconds;
  const video = Math.floor(total - audioBps);
  return video >= MIN_VIDEO_BPS ? video : null;
}

/**
 * The bitrate a picture of this size usually needs to look fine, for "Just
 * smaller": about 0.08 bits a pixel a frame, which halves most phone videos.
 */
export function comfortableBitrate(width: number, height: number, fps: number): number {
  const rate = Math.min(60, Math.max(15, fps || 30));
  return Math.round(Math.max(MIN_VIDEO_BPS * 2, width * height * rate * 0.08));
}

/** The longest a GIF may run: past this they are too heavy to share. */
export const GIF_MAX_SECONDS = 20;

export const GIF_WIDTHS = [320, 480, 640] as const;
export const GIF_FPS = [8, 12, 15] as const;

/** How many frames a GIF of this length takes. */
export function gifFrames(start: number, end: number, fps: number): number {
  return Math.max(1, Math.ceil((end - start) * fps - 1e-9));
}

/** GIF delays are in hundredths of a second; this spreads the rounding over frames. */
export function gifDelays(count: number, fps: number): number[] {
  const delays: number[] = [];
  let shown = 0;
  for (let i = 1; i <= count; i++) {
    const due = Math.round((i * 100) / fps);
    delays.push((due - shown) * 10);
    shown = due;
  }
  return delays;
}

/** "1:05.3" for 65.3 seconds; hours appear only when needed. */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const tenths = Math.round(seconds * 10);
  const h = Math.floor(tenths / 36000);
  const m = Math.floor((tenths % 36000) / 600);
  const s = Math.floor((tenths % 600) / 10);
  const t = tenths % 10;
  const ss = `${String(s).padStart(2, '0')}.${t}`;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/**
 * Reads what someone types as a time: "75", "1:15", "1:15.5", "0:01:15".
 * Null for anything else.
 */
export function parseTime(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(t)) return null;
  const parts = t.split(':');
  let total = 0;
  for (const [i, part] of parts.entries()) {
    const n = Number(part);
    if (i > 0 && n >= 60) return null;
    total = total * 60 + n;
  }
  return total;
}

/** Clamps a trim to the media and keeps at least a tenth of a second. */
export function clampRange(
  start: number,
  end: number,
  duration: number,
): { start: number; end: number } {
  const s = Math.min(Math.max(0, start), Math.max(0, duration - 0.1));
  const e = Math.max(Math.min(end, duration), s + 0.1);
  return { start: s, end: Math.min(e, duration) };
}

/**
 * What is wrong with a chosen part, in a sentence, or null when it can be
 * made. An end at or before the start is said, never quietly turned into a
 * tenth of a second.
 */
export function rangeProblem(
  start: number,
  end: number,
  duration: number,
): string | null {
  if (!Number.isFinite(start) || !Number.isFinite(end))
    return 'Type the times as 1:30 or 90.';
  if (end <= start + 0.05) return 'The end is before the start. Move one of them.';
  if (start >= duration - 0.05) return 'The start is at or past the end of the file.';
  return null;
}

/**
 * The bitrate "just smaller" asks for: comfortable for the size, and always
 * well under the file's own, or the "smaller" file comes out bigger.
 */
export function compressBitrate(
  width: number,
  height: number,
  fps: number,
  sourceBps: number,
): number {
  const comfortable = comfortableBitrate(width, height, fps);
  if (!(sourceBps > 0)) return comfortable;
  return Math.max(MIN_VIDEO_BPS, Math.min(comfortable, Math.floor(sourceBps * 0.7)));
}

/** True for a file the Media tools should try: by type, or by extension when there is none. */
export function isMediaFile(file: { name: string; type: string }): boolean {
  if (file.type.startsWith('video/') || file.type.startsWith('audio/')) return true;
  return /\.(mp4|m4v|mov|webm|mkv|mp3|m4a|aac|wav|ogg|oga|opus|flac|3gp)$/i.test(
    file.name,
  );
}
