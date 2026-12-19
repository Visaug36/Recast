/**
 * Test media for the Media checks: a WAV tone made in Node, and a short WebM
 * recorded in the page itself by the browser's MediaRecorder, from a canvas
 * animation and an oscillator, so no video file has to live in the repo.
 * What a tool makes is read back in Node with Mediabunny, which parses every
 * container the tools write without needing a decoder.
 */
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny';

/** A stereo 16-bit WAV: 440 Hz on the left, 220 Hz on the right. */
export function wavFile(seconds, rate = 44100) {
  const n = Math.round(seconds * rate);
  const bytes = Buffer.alloc(44 + n * 4);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(36 + n * 4, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(2, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * 4, 28);
  bytes.writeUInt16LE(4, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    bytes.writeInt16LE(
      Math.round(Math.sin((i * 2 * Math.PI * 440) / rate) * 12000),
      44 + i * 4,
    );
    bytes.writeInt16LE(
      Math.round(Math.sin((i * 2 * Math.PI * 220) / rate) * 12000),
      46 + i * 4,
    );
  }
  return bytes;
}

/**
 * Records `seconds` of a moving picture with a tone, in the page, as WebM
 * (VP8 or VP9 with Opus). Returns the bytes.
 */
export async function recordClip(page, seconds = 4) {
  const recording = page.evaluate(async (seconds) => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const g = canvas.getContext('2d');
    const audio = new AudioContext();
    // Without a click, a page's sound may start suspended; it is asked to run,
    // and the recording goes ahead either way.
    void audio.resume().catch(() => {});
    const tone = audio.createOscillator();
    tone.frequency.value = 440;
    const out = audio.createMediaStreamDestination();
    tone.connect(out);
    tone.start();
    const stream = canvas.captureStream(30);
    stream.addTrack(out.stream.getAudioTracks()[0]);
    const type = [
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9,opus',
      'video/webm',
    ].find((t) => MediaRecorder.isTypeSupported(t));
    const recorder = new MediaRecorder(stream, {
      mimeType: type,
      videoBitsPerSecond: 2e6,
    });
    const parts = [];
    recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);
    const began = performance.now();
    const draw = () => {
      const t = (performance.now() - began) / 1000;
      g.fillStyle = `hsl(${(t * 90) % 360} 70% 45%)`;
      g.fillRect(0, 0, 640, 360);
      g.fillStyle = '#ffffff';
      g.fillRect(40 + ((t * 120) % 520), 140, 80, 80);
      g.font = 'bold 48px sans-serif';
      g.fillText(`${t.toFixed(1)} s`, 40, 80);
    };
    draw();
    recorder.start(250);
    // Timers rather than animation frames: a page in the background gets no
    // frames, and the recording must end whatever the page is doing.
    await new Promise((resolve) => {
      const timer = setInterval(() => {
        draw();
        if (performance.now() - began >= seconds * 1000) {
          clearInterval(timer);
          resolve();
        }
      }, 1000 / 30);
    });
    const done = new Promise((resolve) => {
      recorder.onstop = resolve;
      setTimeout(resolve, 5000);
    });
    if (recorder.state !== 'inactive') recorder.stop();
    await done;
    tone.stop();
    void audio.close().catch(() => {});
    const blob = new Blob(parts, { type: 'video/webm' });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
      text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(text);
  }, seconds);
  const b64 = await Promise.race([
    recording,
    new Promise((_, reject) =>
      setTimeout(
        () => reject(new Error('the recording did not finish in a minute')),
        60000,
      ),
    ),
  ]);
  return Buffer.from(b64, 'base64');
}

/** What a file is, read in Node: its container, length and tracks. */
export async function readMedia(bytes) {
  const input = new Input({
    source: new BufferSource(new Uint8Array(bytes)),
    formats: ALL_FORMATS,
  });
  const format = await input.getFormat();
  const video = await input.getPrimaryVideoTrack();
  const audio = await input.getPrimaryAudioTrack();
  return {
    format: format.name,
    duration: await input.computeDuration(),
    video: video
      ? {
          codec: await video.getCodec(),
          width: await video.getDisplayWidth(),
          height: await video.getDisplayHeight(),
        }
      : null,
    audio: audio
      ? { codec: await audio.getCodec(), channels: await audio.getNumberOfChannels() }
      : null,
  };
}

/** How many frames a GIF has, and its size, read from its blocks. */
export function gifFacts(bytes) {
  const b = new Uint8Array(bytes);
  const head = String.fromCharCode(...b.subarray(0, 6));
  const width = b[6] | (b[7] << 8);
  const height = b[8] | (b[9] << 8);
  let pos = 13;
  if (b[10] & 0x80) pos += 3 * (1 << ((b[10] & 7) + 1));
  let frames = 0;
  let ms = 0;
  while (pos < b.length) {
    const kind = b[pos];
    if (kind === 0x3b) break;
    if (kind === 0x21) {
      if (b[pos + 1] === 0xf9) ms += (b[pos + 4] | (b[pos + 5] << 8)) * 10;
      pos += 2;
      while (pos < b.length && b[pos] !== 0) pos += b[pos] + 1;
      pos += 1;
    } else if (kind === 0x2c) {
      frames++;
      const packed = b[pos + 9];
      pos += 10;
      if (packed & 0x80) pos += 3 * (1 << ((packed & 7) + 1));
      pos += 1; // LZW minimum code size
      while (pos < b.length && b[pos] !== 0) pos += b[pos] + 1;
      pos += 1;
    } else break;
  }
  return { head, width, height, frames, ms };
}
