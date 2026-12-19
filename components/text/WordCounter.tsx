'use client';

import { useDeferredValue, useEffect, useRef, useState } from 'react';
import Breadcrumb from '@/components/Breadcrumb';
import FormatIcon from '@/components/FormatIcon';
import { BUTTON, HINT, PANEL, TOOL } from '@/components/pdf/ui';
import { useHandOff } from '@/lib/handoff';
import { usePastedFiles } from '@/lib/paste';
import { remember } from '@/lib/recent';
import { htmlToText, readableDuration, textStats } from '@/lib/text/count';
import { TEXT_TOOLS, workspace } from '@/lib/workspaces';

const accent = workspace('text')!.accent;

/** Text files the counter opens as they are; anything else is turned away. */
function isTextFile(file: File): boolean {
  return (
    file.type.startsWith('text/') ||
    /\.(txt|md|markdown|csv|html?|srt|vtt)$/i.test(file.name)
  );
}

/** The words of an HTML file, without its tags, scripts or styles. */
function htmlText(source: string): string {
  return htmlToText(new DOMParser().parseFromString(source, 'text/html'));
}

export default function WordCounter() {
  const tool = TEXT_TOOLS.find((t) => t.id === 'text-count')!;
  useEffect(() => remember(tool), [tool]);
  const [text, setText] = useState('');
  const [said, setSaid] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // Counting a long text on every keystroke would make typing lag; the counts
  // follow a moment behind instead.
  const counted = useDeferredValue(text);
  const stats = textStats(counted);

  async function open(files: File[]) {
    const file = files.find(isTextFile);
    if (!file) {
      setSaid(
        'Only text files can be opened here: TXT, Markdown or HTML. For a Word file or a PDF, copy its text and paste it in.',
      );
      return;
    }
    let raw: string;
    try {
      raw = await file.text();
    } catch {
      setSaid(`${file.name} could not be read. Try saving it again, then open it.`);
      return;
    }
    setText(/\.html?$/i.test(file.name) ? htmlText(raw) : raw);
    setSaid(`Counting ${file.name}.`);
  }

  usePastedFiles((files: File[]) => void open(files));
  useHandOff((files: File[]) => void open(files));

  const rows: [string, string][] = [
    ['Words', stats.words.toLocaleString()],
    ['Characters', stats.characters.toLocaleString()],
    ['Characters without spaces', stats.charactersNoSpaces.toLocaleString()],
    ['Sentences', stats.sentences.toLocaleString()],
    ['Paragraphs', stats.paragraphs.toLocaleString()],
    ['Reading time', readableDuration(stats.readingSeconds)],
    ['Speaking time', readableDuration(stats.speakingSeconds)],
  ];

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-10">
      <Breadcrumb
        trail={[{ name: 'Text and Markdown', href: '/w/text/' }, { name: tool.name }]}
      />
      <div className="mt-4 flex items-center gap-3">
        <FormatIcon format="txt" size={36} />
        <div>
          <h1 className="text-title text-label">{tool.name}</h1>
          <p className={`text-[14px] ${accent.text}`}>{tool.blurb}</p>
        </div>
      </div>
      <input
        ref={picker}
        type="file"
        accept=".txt,.md,.markdown,.html,.htm,.csv,.srt,.vtt,text/*"
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void open(files);
        }}
      />

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_260px]">
        <div className="space-y-3">
          <label
            htmlFor="count-text"
            className="text-[13px] font-semibold text-secondary"
          >
            Your text
          </label>
          <textarea
            ref={box}
            id="count-text"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setSaid('');
            }}
            placeholder="Type or paste here. Nothing you type leaves this tab."
            className="recast-motion min-h-[45vh] w-full resize-y rounded-control border border-control bg-canvas p-4 text-[16px] leading-relaxed text-label placeholder:text-tertiary"
            spellCheck
            dir="auto"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={BUTTON}
              onClick={() => picker.current?.click()}
            >
              Open a text file
            </button>
            {text ? (
              <button
                type="button"
                className={TOOL}
                onClick={() => {
                  setText('');
                  // The Clear button goes away; the text box takes the focus.
                  box.current?.focus();
                }}
              >
                Clear
              </button>
            ) : null}
          </div>
          <p role="status" aria-live="polite" className={`${HINT} min-h-5`}>
            {said}
          </p>
        </div>

        <section
          aria-label="Counts"
          aria-busy={counted !== text}
          data-counting={counted !== text ? 'yes' : 'no'}
          className={`${PANEL} h-fit lg:sticky lg:top-6`}
        >
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-1">
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt className="text-[13px] font-semibold text-secondary">{label}</dt>
                <dd
                  className="text-[22px] font-bold tabular-nums text-label"
                  data-testid={`count-${label.toLowerCase().replace(/\s+/g, '-')}`}
                >
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <p className={HINT}>
            Reading at about 238 words a minute, speaking at about 150.
          </p>
        </section>
      </div>
    </div>
  );
}
