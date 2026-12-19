'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Breadcrumb from '@/components/Breadcrumb';
import FormatIcon from '@/components/FormatIcon';
import PasteHint from '@/components/PasteHint';
import Segmented from '@/components/images/Segmented';
import {
  BUTTON,
  Field,
  HINT,
  INPUT,
  Note,
  PANEL,
  PRIMARY,
  TOOL,
  readable,
} from '@/components/pdf/ui';
import { downloadBlob } from '@/lib/files/download';
import { useHandOff } from '@/lib/handoff';
import type { MediaInfo, MediaResult } from '@/lib/media/engine';
import {
  AUDIO_FORMATS,
  CONTAINERS,
  GIF_FPS,
  GIF_MAX_SECONDS,
  GIF_WIDTHS,
  PRESETS,
  clampRange,
  rangeProblem,
  formatTime,
  isMediaFile,
  parseTime,
  type AudioFormat,
  type Container,
  type MediaJob,
  type Preset,
} from '@/lib/media/plan';
import { usePastedFiles } from '@/lib/paste';
import { remember } from '@/lib/recent';
import { mediaTool, workspace } from '@/lib/workspaces';

const accent = workspace('media')!.accent;

type Slug = 'convert' | 'audio' | 'trim' | 'compress' | 'gif';

type State =
  | { kind: 'empty' }
  | { kind: 'reading' }
  | { kind: 'ready' }
  | { kind: 'running'; progress: number }
  | { kind: 'done'; result: MediaResult; url: string }
  | { kind: 'failed'; message: string };

const ENGINE = () => import('@/lib/media/engine');

const KBPS = [
  { value: 128, label: '128 kbps' },
  { value: 192, label: '192 kbps' },
  { value: 256, label: '256 kbps' },
  { value: 320, label: '320 kbps' },
] as const;

const PRESET_OPTIONS: readonly { value: Preset; label: string }[] = [
  { value: 'whatsapp', label: PRESETS.whatsapp.label },
  { value: 'email', label: PRESETS.email.label },
  { value: 'smaller', label: PRESETS.smaller.label },
  { value: 'size', label: 'Under a size' },
];

const NEEDS_PICTURE: readonly Slug[] = ['convert', 'compress', 'gif'];

/** "3.2 s" or "1:05.3", whichever reads better for the length. */
function length(seconds: number): string {
  return seconds < 60 ? `${seconds.toFixed(1)} s` : formatTime(seconds);
}

export default function MediaToolScreen({ slug }: { slug: Slug }) {
  const tool = mediaTool(slug)!;
  useEffect(() => remember(tool), [tool]);

  const [state, setState] = useState<State>({ kind: 'empty' });
  const [file, setFile] = useState<File | null>(null);
  const [info, setInfo] = useState<MediaInfo | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const [supported, setSupported] = useState<boolean | null>(null);

  // Choices, one set per tool; unused ones cost nothing.
  const [container, setContainer] = useState<Container>('mp4');
  const [format, setFormat] = useState<AudioFormat>('mp3');
  const [kbps, setKbps] = useState<number>(192);
  const [preset, setPreset] = useState<Preset>('whatsapp');
  const [megabytes, setMegabytes] = useState('10');
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [gifWidth, setGifWidth] = useState<number>(480);
  const [fps, setFps] = useState<number>(12);

  const picker = useRef<HTMLInputElement>(null);
  const player = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const stopper = useRef<AbortController | null>(null);
  const stopButton = useRef<HTMLButtonElement>(null);
  // Each file chosen is one generation. A slow read of an earlier file that
  // finishes after a later one was chosen is ignored, not shown as its details.
  const generation = useRef(0);

  // Leaving the page stops the work: it would otherwise go on decoding in the
  // background, holding memory, with nobody to give the result to.
  useEffect(() => () => stopper.current?.abort(), []);

  useEffect(() => {
    void ENGINE().then((engine) =>
      // Each tool asks only for the part of WebCodecs it cannot do without.
      setSupported(engine.canRun(slug)),
    );
  }, [slug]);

  // Object URLs point at memory in this tab; each is given back when replaced.
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  const doneUrl = state.kind === 'done' ? state.url : null;
  useEffect(
    () => () => {
      if (doneUrl) URL.revokeObjectURL(doneUrl);
    },
    [doneUrl],
  );

  async function take(files: File[]) {
    const chosen = files.find(isMediaFile);
    if (!chosen) {
      setState({
        kind: 'failed',
        message:
          slug === 'audio' || slug === 'trim'
            ? 'That is not a video or audio file. Choose an MP4, MOV, WebM, MKV, MP3, M4A, WAV or Ogg file.'
            : 'That is not a video. Choose an MP4, MOV, WebM or MKV file.',
      });
      return;
    }
    stopper.current?.abort();
    const mine = ++generation.current;
    const current = () => mine === generation.current;
    setFile(chosen);
    setInfo(null);
    setPreview(URL.createObjectURL(chosen));
    setState({ kind: 'reading' });
    try {
      const engine = await ENGINE();
      const found = await engine.probe(chosen);
      if (!current()) return;
      if (NEEDS_PICTURE.includes(slug) && !found.video) {
        setState({
          kind: 'failed',
          message: `${chosen.name} has sound but no picture. Video to sound and Trim take audio files.`,
        });
        return;
      }
      if (!found.video && !found.audio) {
        setState({
          kind: 'failed',
          message: `${chosen.name} has no picture or sound Recast can read.`,
        });
        return;
      }
      setInfo(found);
      const dur = found.duration;
      if (slug === 'gif') {
        setStart(0);
        setEnd(Math.min(dur, 5));
      } else {
        setStart(0);
        setEnd(dur);
      }
      if (slug === 'convert') {
        const ext = chosen.name.split('.').pop()?.toLowerCase();
        setContainer(ext === 'mp4' || ext === 'm4v' ? 'webm' : 'mp4');
      }
      setState({ kind: 'ready' });
    } catch (error) {
      if (!current()) return;
      setState({
        kind: 'failed',
        message:
          error instanceof Error && error.name === 'MediaError'
            ? error.message
            : `${chosen.name} could not be read as video or audio.`,
      });
    }
  }

  usePastedFiles((files: File[]) => void take(files));
  useHandOff((files: File[]) => void take(files));

  function job(): MediaJob | string {
    const duration = info?.duration ?? 0;
    if (slug !== 'convert' && slug !== 'compress') {
      const problem = rangeProblem(start, end, duration);
      if (problem) return problem;
    }
    const range = clampRange(start, end, duration);
    const trimmed = range.start > 0.05 || range.end < duration - 0.05;
    switch (slug) {
      case 'convert':
        return { tool: 'convert', container };
      case 'audio':
        return trimmed
          ? { tool: 'audio', format, kbps, start: range.start, end: range.end }
          : { tool: 'audio', format, kbps };
      case 'trim':
        if (!trimmed) return 'Move the start or the end first: this keeps all of it.';
        return { tool: 'trim', start: range.start, end: range.end };
      case 'compress': {
        if (preset !== 'size') return { tool: 'compress', preset };
        const mb = Number(megabytes.replace(',', '.'));
        if (!(mb >= 1) || mb > 4000) return 'Type a size between 1 and 4000 MB.';
        return { tool: 'compress', preset, megabytes: mb };
      }
      case 'gif':
        if (range.end - range.start > GIF_MAX_SECONDS + 0.05)
          return `A GIF can be at most ${GIF_MAX_SECONDS} seconds. Move the end closer to the start.`;
        return {
          tool: 'gif',
          start: range.start,
          end: range.end,
          width: gifWidth,
          fps,
        };
    }
  }

  async function run() {
    if (!file || !info) return;
    const made = job();
    if (typeof made === 'string') {
      setState({ kind: 'failed', message: made });
      return;
    }
    const stop = new AbortController();
    stopper.current = stop;
    const mine = generation.current;
    setState({ kind: 'running', progress: 0 });
    // The run button is disabled while it works, which would drop keyboard
    // focus to the page; Stop takes it instead.
    requestAnimationFrame(() => stopButton.current?.focus());
    try {
      const engine = await ENGINE();
      const result = await engine.runMedia(file, made, {
        signal: stop.signal,
        onProgress: (p) =>
          setState((s) =>
            s.kind === 'running' ? { kind: 'running', progress: Math.min(1, p) } : s,
          ),
      });
      if (stop.signal.aborted) return;
      setState({ kind: 'done', result, url: URL.createObjectURL(result.blob) });
    } catch (error) {
      if (stop.signal.aborted) {
        // A later file's own message is left as it is.
        if (mine === generation.current) setState({ kind: 'ready' });
        return;
      }
      console.error('[recast] media tool failed', error);
      setState({
        kind: 'failed',
        message:
          error instanceof Error && error.name === 'MediaError'
            ? error.message
            : 'Something went wrong while making the file. Try again, or try another browser.',
      });
    }
  }

  /** Plays the chosen part in the preview and pauses at its end. */
  function playPart(from: number, to: number) {
    const el = player.current;
    if (!el) return;
    el.currentTime = from;
    const stopAt = () => {
      if (el.currentTime >= to) {
        el.pause();
        el.removeEventListener('timeupdate', stopAt);
      }
    };
    el.addEventListener('timeupdate', stopAt);
    void el.play().catch(() => el.removeEventListener('timeupdate', stopAt));
  }

  const busy = state.kind === 'running' || state.kind === 'reading';
  const hasPicture = Boolean(info?.video);
  const duration = info?.duration ?? 0;

  return (
    <div
      className="mx-auto max-w-4xl px-4 py-8 sm:px-10"
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDropping(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDropping(false);
        void take(Array.from(event.dataTransfer.files));
      }}
    >
      <Breadcrumb trail={[{ name: 'Media', href: '/w/media/' }, { name: tool.name }]} />
      <div className="mt-4 flex items-center gap-3">
        <FormatIcon format="media" size={36} />
        <div>
          <h1 className="text-title text-label">{tool.name}</h1>
          <p className={`text-[14px] ${accent.text}`}>{tool.blurb}</p>
        </div>
      </div>

      <input
        ref={picker}
        type="file"
        accept={
          slug === 'audio' || slug === 'trim'
            ? 'video/*,audio/*,.mkv,.mov,.m4v,.webm,.mp3,.m4a,.wav,.ogg,.opus,.flac'
            : 'video/*,.mkv,.mov,.m4v,.webm'
        }
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void take(files);
        }}
      />

      {supported === false ? (
        <div className="mt-6">
          <Note>
            This browser cannot convert video or sound: it has no WebCodecs. Use a recent
            Chrome, Edge, Firefox or Safari, on a computer or a phone.
          </Note>
        </div>
      ) : null}

      {!file ? (
        <section
          aria-label="Choose a file"
          className={[
            'recast-motion mt-6 flex flex-col items-center rounded-control border-2 border-dashed px-6 py-10 text-center',
            dropping ? 'border-accent-media bg-fill' : 'border-control',
          ].join(' ')}
        >
          <p className="text-[19px] font-semibold text-label">
            {slug === 'audio' || slug === 'trim'
              ? 'Drop a video or audio file'
              : 'Drop a video'}
          </p>
          <p className="mt-2 max-w-[440px] text-[15px] text-secondary">
            It is read and converted in this tab. Nothing is uploaded.
          </p>
          <PasteHint />
          <button
            type="button"
            className={`${PRIMARY} mt-6`}
            onClick={() => picker.current?.click()}
          >
            Choose a file
          </button>
        </section>
      ) : (
        <section aria-label="The file" className={`${PANEL} mt-6`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="min-w-0 break-words text-[15px] font-semibold text-label">
              {file.name}
            </p>
            <button
              type="button"
              className={TOOL}
              disabled={state.kind === 'running'}
              onClick={() => picker.current?.click()}
            >
              Choose another file
            </button>
          </div>
          <p className={HINT} data-testid="media-facts">
            {readable(file.size)}
            {info ? ` · ${length(info.duration)}` : ''}
            {info?.video ? ` · ${info.video.width} × ${info.video.height}` : ''}
            {info && !info.video ? ' · sound only' : ''}
            {state.kind === 'reading' ? ' · reading…' : ''}
          </p>
          {preview ? (
            hasPicture || !info ? (
              <video
                ref={player}
                src={preview}
                controls
                playsInline
                preload="metadata"
                className="max-h-[50vh] w-full rounded-control bg-black focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-plum"
                aria-label={`Preview of ${file.name}`}
              />
            ) : (
              <audio
                ref={player}
                src={preview}
                controls
                preload="metadata"
                className="w-full focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-plum"
                aria-label={`Preview of ${file.name}`}
              />
            )
          ) : null}
        </section>
      )}

      {info && (state.kind !== 'failed' || file) ? (
        <section aria-label="Options" className={`${PANEL} mt-4`}>
          {slug === 'convert' ? (
            <Segmented
              label="Convert to"
              value={container}
              options={CONTAINERS}
              onChange={setContainer}
              disabled={busy}
            />
          ) : null}

          {slug === 'audio' ? (
            <>
              <Segmented
                label="Format"
                value={format}
                options={AUDIO_FORMATS}
                onChange={setFormat}
                disabled={busy}
              />
              {format !== 'wav' ? (
                <Segmented
                  label="Quality"
                  value={kbps}
                  options={KBPS}
                  onChange={setKbps}
                  disabled={busy}
                />
              ) : (
                <p className={HINT}>
                  WAV keeps every sample, so it is about ten times bigger.
                </p>
              )}
            </>
          ) : null}

          {slug === 'compress' ? (
            <>
              <Segmented
                label="Make it"
                value={preset}
                options={PRESET_OPTIONS}
                onChange={setPreset}
                disabled={busy}
              />
              {preset === 'size' ? (
                <Field label="Most it may weigh, in MB">
                  {(props) => (
                    <input
                      {...props}
                      className={`${INPUT} max-w-40`}
                      inputMode="decimal"
                      value={megabytes}
                      disabled={busy}
                      onChange={(event) => setMegabytes(event.target.value)}
                    />
                  )}
                </Field>
              ) : (
                <p className={HINT}>
                  {preset === 'whatsapp'
                    ? 'Under 16 MB, 720p, H.264: sent as a video, plays on every phone.'
                    : preset === 'email'
                      ? 'Under 19 MB, 720p: small enough for Gmail and Outlook.'
                      : 'At most 720p and a sensible bitrate: about half the size of most phone videos.'}
                </p>
              )}
            </>
          ) : null}

          {slug === 'trim' || slug === 'gif' || slug === 'audio' ? (
            <Range
              start={start}
              end={end}
              duration={duration}
              disabled={busy}
              optional={slug === 'audio'}
              now={() => player.current?.currentTime ?? 0}
              playPart={() => playPart(start, end)}
              onStart={setStart}
              onEnd={setEnd}
            />
          ) : null}

          {slug === 'gif' ? (
            <div className="flex flex-wrap gap-6">
              <Segmented
                label="Width"
                value={gifWidth}
                options={GIF_WIDTHS.map((w) => ({ value: w, label: `${w} px` }))}
                onChange={setGifWidth}
                disabled={busy}
              />
              <Segmented
                label="Frames a second"
                value={fps}
                options={GIF_FPS.map((f) => ({ value: f, label: String(f) }))}
                onChange={setFps}
                disabled={busy}
              />
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={PRIMARY}
              disabled={busy || supported === false}
              onClick={() => void run()}
            >
              {slug === 'convert'
                ? `Convert to ${CONTAINERS.find((c) => c.value === container)!.label}`
                : slug === 'audio'
                  ? `Make the ${AUDIO_FORMATS.find((f) => f.value === format)!.label}`
                  : slug === 'trim'
                    ? 'Trim'
                    : slug === 'compress'
                      ? 'Make it smaller'
                      : 'Make the GIF'}
            </button>
            {state.kind === 'running' ? (
              <button
                ref={stopButton}
                type="button"
                className={BUTTON}
                onClick={() => stopper.current?.abort()}
              >
                Stop
              </button>
            ) : null}
          </div>

          {state.kind === 'running' ? (
            <div
              className="relative h-1.5 overflow-hidden rounded-chip bg-plum-track"
              role="progressbar"
              aria-label={`Working on ${file?.name ?? 'the file'}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(state.progress * 100)}
            >
              <div
                className="recast-motion absolute inset-y-0 left-0 rounded-chip bg-plum"
                style={{ width: `${Math.max(4, Math.round(state.progress * 100))}%` }}
              />
              <div className="recast-sheen absolute inset-y-0 left-0 w-[14%] bg-on-plum opacity-50" />
            </div>
          ) : null}
        </section>
      ) : null}

      <p
        role="status"
        aria-live="polite"
        data-testid="media-status"
        data-state={state.kind}
        className={`${HINT} mt-4 min-h-5`}
      >
        {/* The progress bar carries the number; the status says only that the
            work began, so a screen reader is not read every percent. */}
        {state.kind === 'running'
          ? 'Working…'
          : state.kind === 'failed'
            ? state.message
            : state.kind === 'done'
              ? `${state.result.name} is ready.`
              : ''}
      </p>

      {state.kind === 'done' && file ? (
        <section
          aria-label="The result"
          className={`${PANEL} mt-2`}
          data-testid="media-result"
        >
          <p className="text-[15px] text-label">
            {readable(file.size)} before, {readable(state.result.blob.size)} after
            {state.result.blob.size < file.size
              ? `: ${Math.round((1 - state.result.blob.size / file.size) * 100)}% smaller.`
              : '.'}
          </p>
          {state.result.note ? <Note>{state.result.note}</Note> : null}
          {state.result.name.endsWith('.gif') ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={state.url}
              alt={`The GIF made from ${file.name}`}
              className="max-h-[50vh] max-w-full rounded-control"
            />
          ) : /\.(mp3|m4a|opus|wav)$/.test(state.result.name) ? (
            <audio
              src={state.url}
              controls
              className="w-full focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-plum"
              aria-label="Play the result"
            />
          ) : (
            <video
              src={state.url}
              controls
              playsInline
              className="max-h-[50vh] w-full rounded-control bg-black focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-plum"
              aria-label="Play the result"
            />
          )}
          <button
            type="button"
            className={`${BUTTON} w-full`}
            onClick={() => downloadBlob(state.result.blob, state.result.name)}
          >
            Download {state.result.name}
          </button>
        </section>
      ) : null}
    </div>
  );
}

/** A start and an end, typed or taken from where the preview is playing. */
function Range({
  start,
  end,
  duration,
  disabled,
  optional,
  now,
  playPart,
  onStart,
  onEnd,
}: {
  start: number;
  end: number;
  duration: number;
  disabled: boolean;
  optional?: boolean;
  now: () => number;
  playPart: () => void;
  onStart: (seconds: number) => void;
  onEnd: (seconds: number) => void;
}) {
  const [startText, setStartText] = useState(formatTime(start));
  const [endText, setEndText] = useState(formatTime(end));
  const [said, setSaid] = useState('');
  const rangeNote = useId();
  const saidNote = useId();
  const wrong = end <= start;
  const [shownStart, setShownStart] = useState(start);
  const [shownEnd, setShownEnd] = useState(end);
  // When the numbers change from outside (a new file, a button), the fields follow.
  if (shownStart !== start) {
    setShownStart(start);
    setStartText(formatTime(start));
  }
  if (shownEnd !== end) {
    setShownEnd(end);
    setEndText(formatTime(end));
  }

  function commit(which: 'start' | 'end', text: string) {
    const seconds = parseTime(text);
    if (seconds === null || seconds > duration + 0.05) {
      setSaid(`Type a time between 0:00.0 and ${formatTime(duration)}, like 1:05.`);
      return;
    }
    setSaid('');
    if (which === 'start') onStart(Math.min(seconds, duration));
    else onEnd(Math.min(seconds, duration));
  }

  const kept = Math.max(0, Math.min(end, duration) - Math.max(0, start));
  return (
    <fieldset className="space-y-3" disabled={disabled}>
      <legend className="text-[13px] font-semibold text-secondary">
        {optional ? 'Part to keep (optional)' : 'Part to keep'}
      </legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Field label="Start">
            {(props) => (
              <input
                {...props}
                className={INPUT}
                inputMode="decimal"
                aria-invalid={wrong || undefined}
                aria-describedby={`${rangeNote} ${saidNote}`}
                value={startText}
                onChange={(event) => setStartText(event.target.value)}
                onBlur={(event) => commit('start', event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') commit('start', event.currentTarget.value);
                }}
              />
            )}
          </Field>
          <button type="button" className={TOOL} onClick={() => onStart(now())}>
            Start at the preview’s time
          </button>
        </div>
        <div className="space-y-2">
          <Field label="End">
            {(props) => (
              <input
                {...props}
                className={INPUT}
                inputMode="decimal"
                aria-invalid={wrong || undefined}
                aria-describedby={`${rangeNote} ${saidNote}`}
                value={endText}
                onChange={(event) => setEndText(event.target.value)}
                onBlur={(event) => commit('end', event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') commit('end', event.currentTarget.value);
                }}
              />
            )}
          </Field>
          <button type="button" className={TOOL} onClick={() => onEnd(now())}>
            End at the preview’s time
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={TOOL} onClick={playPart}>
          Play this part
        </button>
        <p className={HINT} role="status" aria-live="polite" id={rangeNote}>
          {end <= start
            ? 'The end is before the start.'
            : `Keeps ${length(kept)} of ${length(duration)}.`}
        </p>
      </div>
      <p className={HINT} role="alert" id={saidNote}>
        {said}
      </p>
    </fieldset>
  );
}
