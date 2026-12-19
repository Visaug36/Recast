/**
 * The Media workspace, in a real browser against the built site, with the
 * network watched.
 *
 * The test video is recorded in the page by the browser's own MediaRecorder
 * (a moving picture and a tone, as WebM), and the test sound is a WAV made
 * here, so no media file lives in the repo. Each tool runs through the real
 * page and its download is read back in Node with Mediabunny: the container,
 * the length, the tracks and their codecs must be what was asked for. MP3 is
 * checked frame by frame, a trim to the tenth of a second, a "fit for"
 * preset against its size, and the GIF block by block. A browser without
 * WebCodecs must be told so before it tries.
 */
import { chromium } from 'playwright';
import { harness, paste } from './harness.mjs';
import { gifFacts, readMedia, recordClip, wavFile } from './media-scene.mjs';

const { base, page, check, step, save, end, explain } = await harness('media', 4186);

const near = (a, b, within) => Math.abs(a - b) <= within;

let clip = null;
const tone = wavFile(3);

async function open(tool) {
  await page.goto(`${base}/w/media/${tool}/`, { waitUntil: 'networkidle' });
}

async function give(name, mimeType, buffer) {
  await page.locator('input[type=file]').setInputFiles({ name, mimeType, buffer });
  await page.getByTestId('media-facts').filter({ hasNotText: 'reading' }).waitFor();
  await page.getByRole('region', { name: 'Options' }).waitFor({ timeout: 60000 });
}

/** Waits for the result or a refusal, whichever comes; the other is let go. */
function finished(timeout) {
  const quiet = (p, value) => p.then(() => value).catch(() => 'timeout');
  return Promise.race([
    quiet(page.getByTestId('media-result').waitFor({ timeout }), 'done'),
    quiet(
      page
        .locator('[data-testid="media-status"][data-state="failed"]')
        .waitFor({ timeout }),
      'failed',
    ),
  ]);
}

/** Presses the tool's button, waits for the result, and saves the download. */
async function make(button, timeout = 180000) {
  await page.getByRole('button', { name: button, exact: true }).click();
  const outcome = await finished(timeout);
  if (outcome !== 'done') {
    await explain();
    return null;
  }
  return save(page.getByRole('button', { name: /^Download / }));
}

await step('Recording a test video in the page', async () => {
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  clip = await recordClip(page, 4);
  const facts = await readMedia(clip);
  check(
    'the browser recorded a four second WebM with a picture and sound',
    facts.video !== null && facts.audio !== null && near(facts.duration, 4, 0.6),
    `${facts.format}, ${facts.duration.toFixed(2)} s, ${facts.video?.codec}/${facts.audio?.codec}`,
  );
});

await step('Convert a video', async () => {
  await open('convert');
  await give('clip.webm', 'video/webm', clip);
  check(
    'the file is described: its length and picture size',
    /4\.\d s · 640 × 360/.test(await page.getByTestId('media-facts').innerText()),
    await page.getByTestId('media-facts').innerText(),
  );
  await page.getByRole('radio', { name: 'MP4', exact: true }).click();
  const out = await make('Convert to MP4');
  check('the download is named for the original (clip.mp4)', out?.name === 'clip.mp4');
  const facts = out ? await readMedia(out.bytes) : null;
  check(
    'it is an MP4 with H.264 picture and the sound, as long as the original',
    facts !== null &&
      /MP4/i.test(facts.format) &&
      ['avc', 'hevc'].includes(facts.video?.codec) &&
      facts.video?.width === 640 &&
      facts.audio !== null &&
      near(facts.duration, 4, 0.6),
    facts &&
      `${facts.format}, ${facts.video?.codec} ${facts.video?.width}×${facts.video?.height}, ${facts.audio?.codec}, ${facts.duration.toFixed(2)} s`,
  );

  await page.getByRole('radio', { name: 'MKV', exact: true }).click();
  const mkv = await make('Convert to MKV');
  const mkvFacts = mkv ? await readMedia(mkv.bytes) : null;
  check(
    'WebM into MKV is copied, so the codecs stay the same',
    mkvFacts !== null &&
      /Matroska/i.test(mkvFacts.format) &&
      /vp[89]/.test(mkvFacts.video?.codec ?? ''),
    mkvFacts && `${mkvFacts.format}, ${mkvFacts.video?.codec}`,
  );
});

await step('Video to sound', async () => {
  await open('audio');
  await give('clip.webm', 'video/webm', clip);
  // MP3 is the first choice.
  const mp3 = await make('Make the MP3');
  check('the download is named clip.mp3', mp3?.name === 'clip.mp3');
  const facts = mp3 ? await readMedia(mp3.bytes) : null;
  check(
    'it is an MP3 with no picture, as long as the video',
    facts !== null &&
      /MP3/i.test(facts.format) &&
      facts.video === null &&
      facts.audio?.codec === 'mp3' &&
      near(facts.duration, 4, 0.6),
    facts && `${facts.format}, ${facts.audio?.codec}, ${facts.duration.toFixed(2)} s`,
  );

  await page.getByRole('radio', { name: 'Opus', exact: true }).click();
  const opus = await make('Make the Opus');
  const opusFacts = opus ? await readMedia(opus.bytes) : null;
  check(
    'Opus comes out as an Ogg file with Opus in it',
    opusFacts !== null &&
      /Ogg/i.test(opusFacts.format) &&
      opusFacts.audio?.codec === 'opus',
    opusFacts && `${opusFacts.format}, ${opusFacts.audio?.codec}`,
  );

  // A WAV, pasted, into MP3 with a part chosen.
  await open('audio');
  await paste(page, [{ name: 'tone.wav', type: 'audio/wav', bytes: tone }]);
  await page.getByRole('region', { name: 'Options' }).waitFor({ timeout: 60000 });
  check(
    'a pasted WAV is taken',
    (await page.getByTestId('media-facts').innerText()).includes('sound only'),
  );
  await page.getByLabel('Start', { exact: true }).fill('0:00.5');
  await page.getByLabel('Start', { exact: true }).press('Enter');
  await page.getByLabel('End', { exact: true }).fill('2.5');
  await page.getByLabel('End', { exact: true }).press('Enter');
  const part = await make('Make the MP3');
  const partFacts = part ? await readMedia(part.bytes) : null;
  check(
    'the MP3 keeps only the part chosen (2 s of 3)',
    partFacts !== null && near(partFacts.duration, 2, 0.15),
    partFacts && `${partFacts.duration.toFixed(3)} s`,
  );
});

await step('Trim video or audio', async () => {
  await open('trim');
  await give('clip.webm', 'video/webm', clip);
  await page.getByLabel('Start', { exact: true }).fill('1');
  await page.getByLabel('Start', { exact: true }).press('Enter');
  await page.getByLabel('End', { exact: true }).fill('3');
  await page.getByLabel('End', { exact: true }).press('Enter');
  check(
    'the page says how much is kept',
    (await page.getByText(/^Keeps 2\.0 s of 4\.\d s\.$/).count()) === 1,
  );
  const out = await make('Trim');
  check(
    'the download keeps its container (clip-trimmed.webm)',
    out?.name === 'clip-trimmed.webm',
  );
  const facts = out ? await readMedia(out.bytes) : null;
  check(
    'the trimmed video is two seconds, with picture and sound',
    facts !== null &&
      near(facts.duration, 2, 0.15) &&
      facts.video !== null &&
      facts.audio !== null,
    facts && `${facts.duration.toFixed(3)} s`,
  );

  await open('trim');
  await give('tone.wav', 'audio/wav', tone);
  await page.getByLabel('End', { exact: true }).fill('1.5');
  await page.getByLabel('End', { exact: true }).press('Enter');
  const wav = await make('Trim');
  const wavFacts = wav ? await readMedia(wav.bytes) : null;
  check(
    'a WAV is trimmed to the sample, and stays a WAV',
    wav?.name === 'tone-trimmed.wav' &&
      wavFacts !== null &&
      near(wavFacts.duration, 1.5, 0.01),
    wavFacts && `${wav?.name}, ${wavFacts.duration.toFixed(4)} s`,
  );

  await open('trim');
  await give('tone.wav', 'audio/wav', tone);
  await page.getByRole('button', { name: 'Trim', exact: true }).click();
  check(
    'trimming nothing is refused with a reason',
    (await page.locator('[data-state="failed"]').innerText()).includes(
      'Move the start or the end',
    ),
  );
});

await step('Make a video smaller', async () => {
  await open('compress');
  await give('clip.webm', 'video/webm', clip);
  await page.getByRole('radio', { name: 'Fit for email', exact: true }).click();
  const email = await make('Make it smaller');
  check('the download is named clip-smaller.mp4', email?.name === 'clip-smaller.mp4');
  const emailFacts = email ? await readMedia(email.bytes) : null;
  check(
    'fit for email is an MP4 under 19 MB with its picture',
    emailFacts !== null &&
      /MP4/i.test(emailFacts.format) &&
      email.bytes.length < 19e6 &&
      emailFacts.video !== null &&
      near(emailFacts.duration, 4, 0.6),
    emailFacts &&
      `${(email.bytes.length / 1e6).toFixed(2)} MB, ${emailFacts.video?.codec}`,
  );

  await page.getByRole('radio', { name: 'Under a size', exact: true }).click();
  await page.getByLabel('Most it may weigh, in MB').fill('1');
  const small = await make('Make it smaller');
  check(
    'under a size keeps to it (1 MB)',
    small !== null && small.bytes.length <= 1e6,
    small && `${(small.bytes.length / 1e6).toFixed(3)} MB`,
  );

  // WhatsApp needs H.264. Chromium as Playwright ships it may have no H.264
  // encoder; then the page must say so rather than send something else.
  await page.getByRole('radio', { name: 'Fit for WhatsApp', exact: true }).click();
  await page.getByRole('button', { name: 'Make it smaller', exact: true }).click();
  const outcome = await finished(180000);
  if (outcome === 'done') {
    const wa = await save(page.getByRole('button', { name: /^Download / }));
    const waFacts = await readMedia(wa.bytes);
    check(
      'fit for WhatsApp is H.264 in an MP4 under 16 MB',
      waFacts.video?.codec === 'avc' && wa.bytes.length < 16e6,
      `${waFacts.video?.codec}, ${(wa.bytes.length / 1e6).toFixed(2)} MB`,
    );
  } else {
    check(
      'without an H.264 encoder, fit for WhatsApp says so',
      (await page.locator('[data-state="failed"]').innerText()).includes('H.264'),
    );
  }
});

await step('Video to GIF', async () => {
  await open('gif');
  await give('clip.webm', 'video/webm', clip);
  await page.getByLabel('End', { exact: true }).fill('2');
  await page.getByLabel('End', { exact: true }).press('Enter');
  await page.getByRole('radio', { name: '320 px', exact: true }).click();
  await page.getByRole('radio', { name: '8', exact: true }).click();
  const out = await make('Make the GIF');
  check('the download is named clip.gif', out?.name === 'clip.gif');
  const gif = out ? gifFacts(out.bytes) : null;
  check(
    'it is a 320 × 180 GIF of 16 frames lasting 2 s',
    gif !== null &&
      gif.head === 'GIF89a' &&
      gif.width === 320 &&
      gif.height === 180 &&
      gif.frames === 16 &&
      gif.ms === 2000,
    gif && JSON.stringify(gif),
  );
  check(
    'the GIF is shown on the page',
    (await page.getByRole('img', { name: 'The GIF made from clip.webm' }).count()) === 1,
  );
});

await step('Something that is not media', async () => {
  await open('convert');
  await page.locator('input[type=file]').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not a video'),
  });
  check(
    'a text file is turned away with a reason',
    (await page.locator('[data-state="failed"]').innerText()).startsWith(
      'That is not a video',
    ),
  );
});

await step('A browser without WebCodecs', async () => {
  const bare = await chromium.launch();
  const tab = await bare.newPage();
  await tab.addInitScript(() => {
    delete window.VideoEncoder;
    delete window.AudioEncoder;
  });
  await tab.goto(`${base}/w/media/compress/`, { waitUntil: 'networkidle' });
  check(
    'the page says this browser cannot convert video, before anything is chosen',
    await tab
      .getByText(/This browser cannot convert video or sound/)
      .waitFor({ timeout: 15000 })
      .then(
        () => true,
        () => false,
      ),
  );
  await bare.close();
});

await end();
