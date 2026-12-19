/*!
 * Adapted from @mediabunny/mp3-encoder 1.66.8, src/index.ts and
 * shared/mp3-misc.ts. Copyright (c) 2026-present, Vanilagy and contributors.
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Recast's change: the LAME worker is not inlined into this file as a string.
 * It is the package's own worker file, unchanged, served by Recast as a
 * separate file beside LAME's licence (public/recast-worker/lame/), and this
 * file only sends it messages. LAME is LGPL-2.0; keeping it a separate,
 * replaceable file is what that licence asks of a program that uses it.
 */

import type { AudioCodec, AudioSample, EncodedPacket } from 'mediabunny';

type Mediabunny = typeof import('mediabunny');

/** How a worker is made: a browser Worker in the page, a Node one in tests. */
export type WorkerFactory = () => WorkerLike;

/** The part of a Worker this file uses, which both kinds can give. */
export interface WorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  terminate(): unknown;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
}

type Command =
  | {
      type: 'init';
      data: { numberOfChannels: number; sampleRate: number; bitrate: number };
    }
  | { type: 'encode'; data: { audioData: ArrayBuffer; numberOfFrames: number } }
  | { type: 'flush' };

type Reply =
  | { type: 'init'; success: boolean }
  | { type: 'encode'; encodedData: ArrayBuffer }
  | { type: 'flush'; flushedData: ArrayBuffer };

type Response = { id: number } & (
  { success: true; data: Reply } | { success: false; error: unknown }
);

export const MP3_FRAME_HEADER_SIZE = 4;
/** Samples every MP3 decoder holds back before the first one it plays. */
export const MP3_DECODER_DELAY = 529;
/** Samples LAME adds at the start on top of that. */
export const LAME_ENCODER_DELAY = 576;
export const SAMPLING_RATES = [44100, 48000, 32000] as const;

// prettier-ignore
const KILOBIT_RATES = [
  // MPEG-1: reserved, layer III, layer II, layer I
  -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  -1, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, -1,
  -1, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, -1,
  -1, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, -1,
  // MPEG-2 and 2.5
  -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  -1, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, -1,
  -1, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, -1,
  -1, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256, -1,
];

export interface Mp3FrameHeader {
  /** The whole frame, header included, in bytes. */
  totalSize: number;
  bitrate: number;
  sampleRate: number;
  /** Mono is channel mode 3. */
  channel: number;
  audioSamplesInFrame: number;
}

function frameSize(
  low: number,
  layer: number,
  bitrate: number,
  sampleRate: number,
  padding: number,
): number {
  if (layer === 0) return 0;
  if (layer === 1) return Math.floor((144 * bitrate) / (sampleRate << low)) + padding;
  if (layer === 2) return Math.floor((144 * bitrate) / sampleRate) + padding;
  return (Math.floor((12 * bitrate) / sampleRate) + padding) * 4;
}

/** Reads the MPEG audio frame header in the four bytes of `word`, or null. */
export function readMp3FrameHeader(word: number): Mp3FrameHeader | null {
  const first = word >>> 24;
  const second = (word >>> 16) & 0xff;
  const third = (word >>> 8) & 0xff;
  const fourth = word & 0xff;
  if (first !== 0xff || (second & 0xe0) !== 0xe0) return null;
  let low = 0;
  let mpeg25 = 0;
  if (second & (1 << 4)) low = second & (1 << 3) ? 0 : 1;
  else {
    low = 1;
    mpeg25 = 1;
  }
  const version = (second >> 3) & 3;
  const layer = (second >> 1) & 3;
  const bitrateIndex = (third >> 4) & 15;
  const frequencyIndex = (third >> 2) & 3;
  if (version === 1 || frequencyIndex === 3) return null;
  const padding = (third >> 1) & 1;
  const kbps = KILOBIT_RATES[low * 64 + layer * 16 + bitrateIndex] ?? -1;
  if (kbps === -1) return null;
  const bitrate = kbps * 1000;
  const sampleRate = (SAMPLING_RATES[frequencyIndex] ?? 44100) >> (low + mpeg25);
  let samples: number;
  if (version === 3) samples = layer === 3 ? 384 : 1152;
  else samples = layer === 3 ? 384 : layer === 2 ? 1152 : 576;
  return {
    totalSize: frameSize(low, layer, bitrate, sampleRate, padding),
    bitrate,
    sampleRate,
    channel: (fourth >> 6) & 3,
    audioSamplesInFrame: samples,
  };
}

/** Every frame in an MP3 file, skipping an ID3 tag at the start. For checks. */
export function mp3Frames(bytes: Uint8Array): Mp3FrameHeader[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const size =
      ((bytes[6]! & 0x7f) << 21) |
      ((bytes[7]! & 0x7f) << 14) |
      ((bytes[8]! & 0x7f) << 7) |
      (bytes[9]! & 0x7f);
    pos = 10 + size;
  }
  const frames: Mp3FrameHeader[] = [];
  while (pos + 4 <= bytes.length) {
    const header = readMp3FrameHeader(view.getUint32(pos, false));
    if (!header || header.totalSize <= 0) {
      pos += 1;
      continue;
    }
    frames.push(header);
    pos += header.totalSize;
  }
  return frames;
}

let registered = false;

/**
 * Teaches Mediabunny to write MP3 with LAME in its own worker. Called once,
 * only when someone asks for an MP3, so LAME is fetched only then.
 */
export function registerMp3(mediabunny: Mediabunny, makeWorker: WorkerFactory): void {
  if (registered) return;
  registered = true;
  const { CustomAudioEncoder, EncodedPacket: Packet, registerEncoder } = mediabunny;

  class Mp3Encoder extends CustomAudioEncoder {
    private worker: WorkerLike | null = null;
    private failure: Error | null = null;
    private nextId = 0;
    private pending = new Map<
      number,
      { resolve: (value: Reply) => void; reject: (reason?: unknown) => void }
    >();
    private buffer = new Uint8Array(1 << 16);
    private filled = 0;
    private nextTimestamp: number | null = null;
    private meta: EncodedAudioChunkMetadata = {};
    private inFlight: Promise<void> | null = null;

    static override supports(codec: AudioCodec, config: AudioEncoderConfig): boolean {
      return (
        codec === 'mp3' &&
        (config.numberOfChannels === 1 || config.numberOfChannels === 2) &&
        SAMPLING_RATES.some(
          (rate) =>
            rate === config.sampleRate ||
            rate / 2 === config.sampleRate ||
            rate / 4 === config.sampleRate,
        )
      );
    }

    async init() {
      const worker = makeWorker();
      this.worker = worker;
      worker.onmessage = (event) => {
        const data = event.data as Response;
        const waiting = this.pending.get(data.id);
        if (!waiting) return;
        this.pending.delete(data.id);
        if (data.success) waiting.resolve(data.data);
        else waiting.reject(data.error);
      };
      worker.onerror = (event) => {
        this.failure = new Error(event.message || 'The MP3 encoder could not start.');
        for (const waiting of this.pending.values()) waiting.reject(this.failure);
        this.pending.clear();
        worker.terminate();
        this.worker = null;
      };
      await this.send({
        type: 'init',
        data: {
          numberOfChannels: this.config.numberOfChannels,
          sampleRate: this.config.sampleRate,
          bitrate: this.config.bitrate ?? 192_000,
        },
      });
      this.reset();
    }

    private reset() {
      this.filled = 0;
      this.nextTimestamp = null;
      this.meta = {
        decoderConfig: {
          codec: 'mp3',
          numberOfChannels: this.config.numberOfChannels,
          sampleRate: this.config.sampleRate,
        },
      };
    }

    async encode(sample: AudioSample) {
      if (this.nextTimestamp === null) {
        this.nextTimestamp =
          Math.round(sample.timestamp * this.config.sampleRate) -
          (LAME_ENCODER_DELAY + MP3_DECODER_DELAY);
      }
      const plane = sample.allocationSize({ format: 's16-planar', planeIndex: 0 });
      const audioData = new ArrayBuffer(sample.numberOfChannels * plane);
      const bytes = new Uint8Array(audioData);
      for (let i = 0; i < sample.numberOfChannels; i++) {
        sample.copyTo(bytes.subarray(i * plane), { format: 's16-planar', planeIndex: i });
      }
      const encode = this.send(
        { type: 'encode', data: { audioData, numberOfFrames: sample.numberOfFrames } },
        [audioData],
      ).then((reply) => {
        if (reply.type === 'encode') this.digest(new Uint8Array(reply.encodedData));
      });
      encode.catch(() => {});
      // One sample stays in flight, so LAME always has the next one waiting.
      const previous = this.inFlight;
      this.inFlight = encode;
      await previous;
    }

    async flush() {
      await this.inFlight;
      this.inFlight = null;
      const reply = await this.send({ type: 'flush' });
      if (reply.type === 'flush') this.digest(new Uint8Array(reply.flushedData));
      this.reset();
    }

    close() {
      this.worker?.terminate();
      this.worker = null;
    }

    /** LAME's output is cut anywhere; whole frames are handed on as packets. */
    private digest(bytes: Uint8Array) {
      if (this.nextTimestamp === null) return;
      const needed = this.filled + bytes.length;
      if (needed > this.buffer.length) {
        const grown = new Uint8Array(1 << Math.ceil(Math.log2(needed)));
        grown.set(this.buffer.subarray(0, this.filled));
        this.buffer = grown;
      }
      this.buffer.set(bytes, this.filled);
      this.filled = needed;

      const view = new DataView(this.buffer.buffer);
      let pos = 0;
      while (pos <= this.filled - MP3_FRAME_HEADER_SIZE) {
        const header = readMp3FrameHeader(view.getUint32(pos, false));
        if (!header || header.totalSize > this.filled - pos) break;
        const data = this.buffer.slice(pos, pos + header.totalSize);
        const packet: EncodedPacket = new Packet(
          data,
          'key',
          this.nextTimestamp / this.config.sampleRate,
          header.audioSamplesInFrame / header.sampleRate,
        );
        this.onPacket(packet, this.meta);
        this.meta = {};
        this.nextTimestamp += header.audioSamplesInFrame;
        pos += header.totalSize;
      }
      if (pos > 0) {
        this.buffer.copyWithin(0, pos, this.filled);
        this.filled -= pos;
      }
    }

    private send(command: Command, transfer?: Transferable[]): Promise<Reply> {
      return new Promise<Reply>((resolve, reject) => {
        if (this.failure) return reject(this.failure);
        if (!this.worker) return reject(new Error('The MP3 encoder is not running.'));
        const id = this.nextId++;
        this.pending.set(id, { resolve, reject });
        this.worker.postMessage({ id, command }, transfer ?? []);
      });
    }
  }

  registerEncoder(Mp3Encoder);
}
