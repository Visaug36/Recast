/**
 * The Media workspace's engine: Mediabunny, which reads and writes the
 * containers in TypeScript and hands the codecs to the browser's own
 * WebCodecs. Loaded only when a Media tool opens. Nothing leaves the tab:
 * the file is read from memory and the result is written to memory.
 */

import { GifWriter } from '@/lib/images/gif';
import {
  AUDIO_CODECS,
  AUDIO_CODEC_OF,
  VIDEO_CODECS,
  COMPRESS_AUDIO_BPS,
  PRESETS,
  comfortableBitrate,
  fitInside,
  gifDelays,
  gifFrames,
  outputName,
  trimContainer,
  trimExtension,
  videoBitrateFor,
  type AudioFormat,
  type Container,
  type MediaJob,
  type VideoCodecName,
} from './plan';
import { registerMp3, type WorkerLike } from './mp3';

type MB = typeof import('mediabunny');

/** A failure the page can show as it is: written for people, not for logs. */
export class MediaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MediaError';
  }
}

/** What the tools show about a file before anything runs. */
export interface MediaInfo {
  duration: number;
  container: string;
  video: { width: number; height: number; codec: string | null; fps: number } | null;
  audio: { codec: string | null; channels: number; sampleRate: number } | null;
}

export interface MediaResult {
  blob: Blob;
  name: string;
  /** A line about what was done differently from what was asked, if anything. */
  note?: string;
}

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

/** What MP4 and MOV players everywhere expect; WebM and MKV take what they hold. */
const PLAYS_IN: Partial<Record<Container, { video: string[]; audio: string[] }>> = {
  mp4: { video: ['avc', 'hevc'], audio: ['aac', 'mp3'] },
  mov: { video: ['avc', 'hevc'], audio: ['aac', 'mp3'] },
};
const LAME_URL = `${BASE}/recast-worker/lame/mp3-encoder.worker.js`;

let loaded: Promise<MB> | null = null;
function mediabunny(): Promise<MB> {
  loaded ??= import('mediabunny');
  return loaded;
}

/** True where the browser has WebCodecs at all; most tools need it. */
export function hasWebCodecs(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof AudioEncoder !== 'undefined';
}

function browserWorker(): WorkerLike {
  return new Worker(LAME_URL) as unknown as WorkerLike;
}

async function open(mb: MB, file: Blob) {
  const input = new mb.Input({
    source: new mb.BlobSource(file),
    formats: mb.ALL_FORMATS,
  });
  if (!(await input.canRead().catch(() => false))) {
    input.dispose();
    throw new MediaError(
      'This file could not be read as video or audio. It may be damaged, or in a format Recast cannot open.',
    );
  }
  return input;
}

/** Reads the length, picture size and codecs, without decoding anything. */
export async function probe(file: Blob): Promise<MediaInfo> {
  const mb = await mediabunny();
  const input = await open(mb, file);
  try {
    const [format, video, audio] = await Promise.all([
      input.getFormat(),
      input.getPrimaryVideoTrack(),
      input.getPrimaryAudioTrack(),
    ]);
    const duration = await input.computeDuration();
    let fps = 0;
    if (video) {
      const stats = await video.computePacketStats(60).catch(() => null);
      fps =
        stats && Number.isFinite(stats.averagePacketRate) ? stats.averagePacketRate : 0;
    }
    return {
      duration,
      container: format.name,
      video: video
        ? {
            width: await video.getDisplayWidth(),
            height: await video.getDisplayHeight(),
            codec: await video.getCodec(),
            fps,
          }
        : null,
      audio: audio
        ? {
            codec: await audio.getCodec(),
            channels: await audio.getNumberOfChannels(),
            sampleRate: await audio.getSampleRate(),
          }
        : null,
    };
  } finally {
    input.dispose();
  }
}

function outputFormat(mb: MB, kind: Container | AudioFormat | 'ogg') {
  switch (kind) {
    case 'mp4':
    case 'm4a':
      return new mb.Mp4OutputFormat({ fastStart: 'in-memory' });
    case 'mov':
      return new mb.MovOutputFormat({ fastStart: 'in-memory' });
    case 'webm':
      return new mb.WebMOutputFormat();
    case 'mkv':
      return new mb.MkvOutputFormat();
    case 'mp3':
      return new mb.Mp3OutputFormat();
    case 'wav':
      return new mb.WavOutputFormat();
    case 'opus':
    case 'ogg':
      return new mb.OggOutputFormat();
  }
}

const MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4a: 'audio/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  opus: 'audio/ogg',
  ogg: 'audio/ogg',
  gif: 'image/gif',
};

const CODEC_NAME: Record<string, string> = {
  avc: 'H.264',
  hevc: 'H.265',
  vp9: 'VP9',
  vp8: 'VP8',
  av1: 'AV1',
  aac: 'AAC',
  opus: 'Opus',
  mp3: 'MP3',
  vorbis: 'Vorbis',
  'pcm-s16': 'WAV',
};

/** Why a conversion cannot run, in words, from Mediabunny's reasons. */
function refusal(
  conversion: { discardedTracks: { track: { type: string }; reason: string }[] },
  what: string,
): MediaError {
  const reasons = conversion.discardedTracks
    .filter((d) => d.reason !== 'discarded_by_user')
    .map((d) => `${d.track.type}:${d.reason}`);
  if (reasons.some((r) => r.endsWith('undecodable_source_codec')))
    return new MediaError(
      `This browser cannot play the ${reasons.some((r) => r.startsWith('video:undecodable')) ? 'picture' : 'sound'} in this file, so it cannot make ${what}. Try Chrome or Edge on a computer.`,
    );
  if (reasons.some((r) => r.endsWith('no_encodable_target_codec')))
    return new MediaError(
      `This browser cannot write ${what}. Try Chrome or Edge on a computer, or choose another format.`,
    );
  if (reasons.some((r) => r.endsWith('unknown_source_codec')))
    return new MediaError(
      'The video or sound in this file uses a codec Recast does not know.',
    );
  return new MediaError(`This file has nothing Recast can put into ${what}.`);
}

interface RunOptions {
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

async function convert(
  mb: MB,
  file: Blob,
  kind: Container | AudioFormat | 'ogg',
  options: Omit<Parameters<MB['Conversion']['init']>[0], 'input' | 'output'>,
  what: string,
  run: RunOptions,
): Promise<Blob> {
  const input = await open(mb, file);
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format: outputFormat(mb, kind), target });
  try {
    const conversion = await mb.Conversion.init({
      input,
      output,
      showWarnings: false,
      ...options,
    });
    if (!conversion.isValid) throw refusal(conversion, what);
    if (run.onProgress) conversion.onProgress = (p) => run.onProgress?.(p);
    const abort = () => void conversion.cancel();
    run.signal?.addEventListener('abort', abort);
    try {
      await conversion.execute();
    } catch (error) {
      if (run.signal?.aborted) throw new MediaError('Stopped.');
      if (error instanceof MediaError) throw error;
      throw new MediaError(
        `Making ${what} stopped partway. The file may be damaged, or this browser may not handle its codec.`,
      );
    } finally {
      run.signal?.removeEventListener('abort', abort);
    }
    if (!target.buffer || target.buffer.byteLength === 0)
      throw new MediaError(`Nothing came out when making ${what}.`);
    return new Blob([target.buffer], { type: MIME[kind] ?? 'application/octet-stream' });
  } finally {
    input.dispose();
  }
}

/** The first video codec this browser can write at this size, from the list. */
async function videoCodec(
  mb: MB,
  list: readonly VideoCodecName[],
  width: number,
  height: number,
): Promise<VideoCodecName | null> {
  const found = await mb.getFirstEncodableVideoCodec([...list], { width, height });
  return (found as VideoCodecName | null) ?? null;
}

/** Runs one Media tool on one file. */
export async function runMedia(
  file: File,
  job: MediaJob,
  run: RunOptions = {},
): Promise<MediaResult> {
  const mb = await mediabunny();
  const name = outputName(file.name, job);

  if (job.tool === 'convert') {
    const trim =
      job.start !== undefined || job.end !== undefined
        ? { start: job.start, end: job.end }
        : undefined;
    const plays = PLAYS_IN[job.container];
    const blob = await convert(
      mb,
      file,
      job.container,
      {
        trim,
        copy: trim ? { boundaryTolerance: 0.1 } : {},
        // A codec the container can hold but most players cannot (VP8 in an
        // MP4) is re-encoded into one they all can; any other is copied.
        video: async (track) => {
          const codec = await track.getCodec();
          if (!plays || (codec && plays.video.includes(codec))) return {};
          const next = await videoCodec(
            mb,
            VIDEO_CODECS[job.container],
            await track.getDisplayWidth(),
            await track.getDisplayHeight(),
          );
          return next && next !== codec ? { codec: next } : {};
        },
        audio: async (track) => {
          const codec = await track.getCodec();
          if (!plays || (codec && plays.audio.includes(codec))) return {};
          const next = await mb.getFirstEncodableAudioCodec(
            [...AUDIO_CODECS[job.container]],
            {
              numberOfChannels: Math.min(2, await track.getNumberOfChannels()),
              sampleRate: await track.getSampleRate(),
            },
          );
          return next && next !== codec ? { codec: next } : {};
        },
      },
      `a ${job.container.toUpperCase()} file`,
      run,
    );
    return { blob, name };
  }

  if (job.tool === 'audio') {
    if (job.format === 'mp3') registerMp3(mb, browserWorker);
    const codec = AUDIO_CODEC_OF[job.format];
    const trim =
      job.start !== undefined || job.end !== undefined
        ? { start: job.start, end: job.end }
        : undefined;
    const blob = await convert(
      mb,
      file,
      job.format,
      {
        trim,
        video: { discard: true },
        audio: {
          codec,
          ...(codec === 'pcm-s16'
            ? {}
            : { quality: new mb.Quality({ bitrate: job.kbps * 1000 }) }),
          // LAME takes one or two channels; so do most players.
          numberOfChannels: undefined,
        },
        tracks: 'primary',
      },
      `${CODEC_NAME[codec]} sound`,
      run,
    );
    return { blob, name };
  }

  if (job.tool === 'trim') {
    const ext = trimExtension(file.name);
    const info = await probe(file);
    // Sound alone is re-encoded, which is quick and cuts to the sample. A
    // video is copied when the cut falls within a tenth of a second of a key
    // frame and re-encoded otherwise, so it starts where it was asked to.
    if (!info.video && ext === 'mp3') registerMp3(mb, browserWorker);
    const blob = await convert(
      mb,
      file,
      trimContainer(ext),
      {
        trim: { start: job.start, end: job.end },
        copy: info.video ? { boundaryTolerance: 0.1 } : false,
      },
      'the trimmed file',
      run,
    );
    return { blob, name };
  }

  if (job.tool === 'compress') return compress(mb, file, job, name, run);
  return gif(mb, file, job, name, run);
}

async function compress(
  mb: MB,
  file: File,
  job: Extract<MediaJob, { tool: 'compress' }>,
  name: string,
  run: RunOptions,
): Promise<MediaResult> {
  const info = await probe(file);
  if (!info.video)
    throw new MediaError('This file has no picture. Use Video to sound for audio.');
  const preset = job.preset === 'size' ? null : PRESETS[job.preset];
  const longest = preset?.longest ?? 1280;
  const size = fitInside(info.video.width, info.video.height, longest);
  const bytes = job.preset === 'size' ? (job.megabytes ?? 10) * 1e6 : preset?.bytes;
  const seconds = info.duration;

  const codecs: VideoCodecName[] =
    preset?.needs === 'avc' ? ['avc'] : ['avc', 'hevc', 'vp9', 'av1'];
  const codec = await videoCodec(mb, codecs, size.width, size.height);
  if (!codec)
    throw new MediaError(
      preset?.needs === 'avc'
        ? 'WhatsApp needs H.264 video, and this browser cannot write it. Try Chrome, Edge or Safari.'
        : 'This browser cannot write video. Try Chrome or Edge on a computer.',
    );

  let bitrate = comfortableBitrate(size.width, size.height, info.video.fps);
  if (bytes) {
    const fits = videoBitrateFor(bytes, seconds, info.audio ? COMPRESS_AUDIO_BPS : 0);
    if (fits === null)
      throw new MediaError(
        `This video is too long to fit in ${(bytes / 1e6).toFixed(0)} MB and still be watchable. Trim it first, or choose a bigger size.`,
      );
    bitrate = Math.min(bitrate, fits);
  }
  const audioCodec = (await mb.getFirstEncodableAudioCodec(['aac', 'opus'], {
    numberOfChannels: Math.min(2, info.audio?.channels ?? 2),
    sampleRate: 48000,
  })) as 'aac' | 'opus' | null;

  const attempt = async (videoBps: number) =>
    convert(
      mb,
      file,
      'mp4',
      {
        video: {
          codec,
          width: size.width,
          height: size.height,
          fit: 'contain',
          quality: new mb.Quality({ bitrate: videoBps, bitrateMode: 'constant' }),
          frameRate: info.video && info.video.fps > 30.5 ? 30 : undefined,
          forceTranscode: true,
        },
        audio: info.audio
          ? audioCodec
            ? {
                codec: audioCodec,
                quality: new mb.Quality({ bitrate: COMPRESS_AUDIO_BPS }),
                numberOfChannels: Math.min(2, info.audio.channels),
                forceTranscode: true,
              }
            : { discard: true }
          : undefined,
      },
      'a smaller video',
      run,
    );

  let blob = await attempt(bitrate);
  // Encoders overshoot now and then. One more try, scaled down, keeps the promise.
  if (bytes && blob.size > bytes) {
    blob = await attempt(
      Math.max(60_000, Math.floor(bitrate * (bytes / blob.size) * 0.9)),
    );
    if (blob.size > bytes)
      throw new MediaError(
        `This browser could not get the video under ${(bytes / 1e6).toFixed(0)} MB. Trim it first, or choose a bigger size.`,
      );
  }
  const notes: string[] = [];
  if (info.audio && !audioCodec)
    notes.push('This browser cannot write AAC or Opus sound, so the video has none.');
  if (preset?.needs === 'avc' && audioCodec === 'opus')
    notes.push('The sound is Opus, which older phones may not play.');
  return { blob, name, note: notes.join(' ') || undefined };
}

async function gif(
  mb: MB,
  file: File,
  job: Extract<MediaJob, { tool: 'gif' }>,
  name: string,
  run: RunOptions,
): Promise<MediaResult> {
  const input = await open(mb, file);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new MediaError('This file has no picture to make a GIF from.');
    if (!(await track.canDecode()))
      throw new MediaError(
        'This browser cannot play the picture in this file, so it cannot make a GIF. Try Chrome or Edge on a computer.',
      );
    const w = await track.getDisplayWidth();
    const h = await track.getDisplayHeight();
    // The width asked for, never wider than the video; the height keeps its shape.
    const width = Math.max(2, Math.round(Math.min(job.width, w) / 2) * 2);
    const height = Math.max(2, Math.round((width * h) / w / 2) * 2);
    const count = gifFrames(job.start, job.end, job.fps);
    const times = Array.from({ length: count }, (_, i) => job.start + i / job.fps);
    const delays = gifDelays(count, job.fps);
    const sink = new mb.CanvasSink(track, { width, height, fit: 'fill', poolSize: 2 });
    const writer = new GifWriter({ width, height, loops: 0 });
    let i = 0;
    let last: Uint8ClampedArray | null = null;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      if (run.signal?.aborted) throw new MediaError('Stopped.');
      let rgba: Uint8ClampedArray | null = last;
      if (frame) {
        const ctx = frame.canvas.getContext('2d') as
          CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
        if (ctx) rgba = ctx.getImageData(0, 0, width, height).data;
      }
      if (rgba) {
        writer.add({ rgba, delay: delays[i] ?? 100 });
        last = rgba;
      }
      i += 1;
      run.onProgress?.(i / count);
      // Lets the page draw its progress between frames.
      if (i % 4 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    if (!last)
      throw new MediaError('No pictures could be read from this part of the video.');
    return { blob: writer.finish(), name };
  } finally {
    input.dispose();
  }
}

/** For checks: the MIME type of what a job makes. */
export function mimeOf(name: string): string {
  return MIME[name.slice(name.lastIndexOf('.') + 1)] ?? 'application/octet-stream';
}
