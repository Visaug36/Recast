// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Worker } from 'node:worker_threads';
import { join } from 'node:path';
import * as mb from 'mediabunny';
import { mp3Frames, readMp3FrameHeader, registerMp3, type WorkerLike } from './mp3';
import {
  clampRange,
  comfortableBitrate,
  compressBitrate,
  rangeProblem,
  fitInside,
  formatTime,
  gifDelays,
  gifFrames,
  isMediaFile,
  outputName,
  parseTime,
  stem,
  trimExtension,
  videoBitrateFor,
  MIN_VIDEO_BPS,
} from './plan';

const LAME = join(
  process.cwd(),
  'node_modules/@mediabunny/mp3-encoder/dist/bundles/mediabunny-mp3-encoder.worker.js',
);

/** A stereo sine wave as a WAV file: a tone on the left, a lower one on the right. */
function wav(seconds: number, rate = 44100): Uint8Array {
  const n = Math.round(seconds * rate);
  const buffer = new ArrayBuffer(44 + n * 4);
  const v = new DataView(buffer);
  const text = (at: number, s: string) =>
    [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  v.setUint32(4, 36 + n * 4, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 2, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 16, true);
  text(36, 'data');
  v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    v.setInt16(
      44 + i * 4,
      Math.round(Math.sin((i * 2 * Math.PI * 440) / rate) * 12000),
      true,
    );
    v.setInt16(
      46 + i * 4,
      Math.round(Math.sin((i * 2 * Math.PI * 220) / rate) * 12000),
      true,
    );
  }
  return new Uint8Array(buffer);
}

/** LAME's own worker file, run in a Node worker, behind the same small interface. */
function nodeWorker(): WorkerLike {
  const worker = new Worker(LAME);
  const like: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (message, transfer) =>
      worker.postMessage(message, transfer as unknown as ArrayBuffer[]),
    terminate: () => worker.terminate(),
  };
  worker.on('message', (data) => like.onmessage?.({ data }));
  worker.on('error', (error) => like.onerror?.({ message: String(error) }));
  return like;
}

async function convert(
  bytes: Uint8Array,
  format: InstanceType<typeof mb.OutputFormat>,
  options: Omit<Parameters<typeof mb.Conversion.init>[0], 'input' | 'output'> = {},
) {
  const input = new mb.Input({
    source: new mb.BufferSource(bytes),
    formats: mb.ALL_FORMATS,
  });
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format, target });
  const conversion = await mb.Conversion.init({
    input,
    output,
    showWarnings: false,
    ...options,
  });
  expect(conversion.isValid).toBe(true);
  await conversion.execute();
  return new Uint8Array(target.buffer!);
}

async function durationOf(bytes: Uint8Array) {
  const input = new mb.Input({
    source: new mb.BufferSource(bytes),
    formats: mb.ALL_FORMATS,
  });
  return input.computeDuration();
}

describe('the media plan', () => {
  it('names what comes out after what went in', () => {
    expect(stem('holiday.final.mp4')).toBe('holiday.final');
    expect(stem('.mp4')).toBe('.mp4');
    expect(outputName('talk.mov', { tool: 'audio', format: 'mp3', kbps: 192 })).toBe(
      'talk.mp3',
    );
    expect(outputName('talk.mov', { tool: 'convert', container: 'webm' })).toBe(
      'talk.webm',
    );
    expect(outputName('talk.m4v', { tool: 'trim', start: 0, end: 1 })).toBe(
      'talk-trimmed.mp4',
    );
    expect(outputName('clip.webm', { tool: 'trim', start: 0, end: 1 })).toBe(
      'clip-trimmed.webm',
    );
    expect(outputName('clip.avi', { tool: 'trim', start: 0, end: 1 })).toBe(
      'clip-trimmed.mp4',
    );
    expect(outputName('clip.webm', { tool: 'compress', preset: 'whatsapp' })).toBe(
      'clip-smaller.mp4',
    );
    expect(
      outputName('clip.webm', { tool: 'gif', start: 0, end: 2, width: 480, fps: 12 }),
    ).toBe('clip.gif');
    expect(trimExtension('song.MP3')).toBe('mp3');
  });

  it('fits a picture inside a size, even both ways, and never enlarges', () => {
    expect(fitInside(1920, 1080, 1280)).toEqual({ width: 1280, height: 720 });
    expect(fitInside(1080, 1920, 1280)).toEqual({ width: 720, height: 1280 });
    expect(fitInside(640, 360, 1280)).toEqual({ width: 640, height: 360 });
    expect(fitInside(1001, 563, 1000).width % 2).toBe(0);
    expect(fitInside(1001, 563, 1000).height % 2).toBe(0);
  });

  it('works out the video bitrate a size leaves, or says it cannot fit', () => {
    // 16 MB over 60 s with 96 kbps of sound.
    const bps = videoBitrateFor(16e6, 60, 96_000)!;
    expect(bps).toBeGreaterThan(1_900_000);
    expect(((bps + 96_000) * 60) / 8).toBeLessThan(16e6);
    expect(videoBitrateFor(1e6, 3600, 96_000)).toBeNull();
    expect(videoBitrateFor(1e6, 0, 0)).toBeNull();
    expect(comfortableBitrate(1280, 720, 30)).toBeGreaterThan(MIN_VIDEO_BPS);
  });

  it('reads and writes times the way people type them', () => {
    expect(parseTime('75')).toBe(75);
    expect(parseTime('1:15')).toBe(75);
    expect(parseTime('1:15.5')).toBe(75.5);
    expect(parseTime('0:01:15')).toBe(75);
    expect(parseTime('1,5')).toBe(1.5);
    expect(parseTime('1:75')).toBeNull();
    expect(parseTime('abc')).toBeNull();
    expect(formatTime(75.5)).toBe('1:15.5');
    expect(formatTime(3725)).toBe('1:02:05.0');
    expect(formatTime(-1)).toBe('0:00.0');
    expect(clampRange(-2, 50, 10)).toEqual({ start: 0, end: 10 });
    expect(clampRange(9.99, 9.99, 10).end).toBeGreaterThan(
      clampRange(9.99, 9.99, 10).start,
    );
  });

  it('spreads GIF delays so the whole lasts as long as the clip', () => {
    expect(gifFrames(0, 2, 12)).toBe(24);
    const delays = gifDelays(24, 12);
    expect(delays.reduce((a, b) => a + b, 0)).toBe(2000);
    expect(new Set(delays).size).toBeLessThanOrEqual(2);
  });

  it('knows a media file by type or by name', () => {
    expect(isMediaFile({ name: 'a.bin', type: 'video/mp4' })).toBe(true);
    expect(isMediaFile({ name: 'a.MKV', type: '' })).toBe(true);
    expect(isMediaFile({ name: 'a.pdf', type: 'application/pdf' })).toBe(false);
  });
});

describe('the media engine on real files', () => {
  it('trims a WAV to the sample, re-encoded as the Trim tool does for sound', async () => {
    const out = await convert(wav(3), new mb.WavOutputFormat(), {
      trim: { start: 1, end: 2.5 },
      copy: false,
    });
    expect(await durationOf(out)).toBeCloseTo(1.5, 3);
  });

  it('writes an MP3 with LAME in its own worker, and it reads back', async () => {
    registerMp3(mb, nodeWorker);
    const out = await convert(wav(2), new mb.Mp3OutputFormat(), {
      audio: { codec: 'mp3', quality: new mb.Quality({ bitrate: 128_000 }) },
    });
    const frames = mp3Frames(out);
    // 2 s at 44.1 kHz is about 77 frames of 1152 samples, plus LAME's padding.
    expect(frames.length).toBeGreaterThan(75);
    expect(frames.length).toBeLessThan(84);
    expect(frames.every((f) => f.sampleRate === 44100)).toBe(true);
    expect(frames[1]!.bitrate).toBe(128_000);
    expect(frames[1]!.channel).not.toBe(3); // stereo, not mono
    const back = new mb.Input({
      source: new mb.BufferSource(out),
      formats: mb.ALL_FORMATS,
    });
    expect((await back.getFormat()).name).toMatch(/MP3/i);
    expect(await back.computeDuration()).toBeGreaterThan(1.9);
  }, 60_000);

  it('reads MP3 frame headers and refuses what is not one', () => {
    // MPEG-1 layer III, 128 kbps, 44.1 kHz, no padding, joint stereo.
    const header = readMp3FrameHeader(0xfffb9064)!;
    expect(header.bitrate).toBe(128_000);
    expect(header.sampleRate).toBe(44100);
    expect(header.totalSize).toBe(417);
    expect(header.audioSamplesInFrame).toBe(1152);
    expect(readMp3FrameHeader(0x12345678)).toBeNull();
  });
});

describe('the v3 review fixes', () => {
  it('says when the end is at or before the start', () => {
    expect(rangeProblem(10, 5, 60)).toMatch(/before the start/);
    expect(rangeProblem(10, 10, 60)).toMatch(/before the start/);
    expect(rangeProblem(2, 5, 60)).toBeNull();
  });

  it('never asks "just smaller" for more than the file already uses', () => {
    const source = 1_500_000;
    expect(compressBitrate(1280, 720, 30, source)).toBeLessThan(source);
    expect(compressBitrate(1280, 720, 30, source)).toBeGreaterThanOrEqual(MIN_VIDEO_BPS);
  });

  it('trims sound-only files into M4A, not an MP4', () => {
    for (const ext of ['flac', 'aac']) expect(trimExtension(`song.${ext}`)).toBe('m4a');
    expect(trimExtension('a.oga')).toBe('ogg');
  });

  it('stops before it starts when Stop was already pressed', async () => {
    const stop = new AbortController();
    stop.abort();
    const { runMedia } = await import('./engine');
    await expect(
      runMedia(
        new File([new Uint8Array(64)], 'x.wav'),
        { tool: 'audio', format: 'wav', kbps: 128 },
        { signal: stop.signal },
      ),
    ).rejects.toThrow('Stopped.');
  });
});
