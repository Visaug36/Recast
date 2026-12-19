'use client';

import { useEffect, useRef, useState } from 'react';
import Breadcrumb from '@/components/Breadcrumb';
import FormatIcon from '@/components/FormatIcon';
import { BUTTON, Field, HINT, INPUT, Note, PANEL, TOOL } from '@/components/pdf/ui';
import { downloadBlob } from '@/lib/files/download';
import { useHandOff } from '@/lib/handoff';
import { remember } from '@/lib/recent';
import { readableDuration, textStats } from '@/lib/text/count';
import {
  blocksToHtml,
  blocksToMarkdown,
  blocksToText,
  dataUrlBytes,
  domToBlocks,
  fileStem,
  type DocBlock,
} from '@/lib/text/doc';
import { TEXT_TOOLS, workspace } from '@/lib/workspaces';

const accent = workspace('text')!.accent;

/** Where the draft is kept, on this device only, between visits. */
const DRAFT_KEY = 'recast-document-draft';
/** Pictures are kept at most this wide: sharp in print, light in a file. */
const PICTURE_MAX = 1600;

type Mark = 'bold' | 'italic' | 'underline' | 'strikeThrough';

const MARKS: { command: Mark; label: string; short: string }[] = [
  { command: 'bold', label: 'Bold', short: 'B' },
  { command: 'italic', label: 'Italic', short: 'I' },
  { command: 'underline', label: 'Underline', short: 'U' },
  { command: 'strikeThrough', label: 'Strike out', short: 'S' },
];

const BLOCKS: { tag: string; label: string }[] = [
  { tag: 'p', label: 'Text' },
  { tag: 'h1', label: 'Heading 1' },
  { tag: 'h2', label: 'Heading 2' },
  { tag: 'h3', label: 'Heading 3' },
  { tag: 'blockquote', label: 'Quote' },
];

const EDITOR_CLASS = [
  'recast-motion min-h-[50vh] w-full rounded-control border border-control bg-canvas p-5 text-[16px] leading-relaxed text-label',
  '[&_p]:my-2 [&_h1]:mb-3 [&_h1]:mt-5 [&_h1]:text-[28px] [&_h1]:font-bold [&_h1]:leading-tight',
  '[&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:text-[22px] [&_h2]:font-bold [&_h3]:mb-2 [&_h3]:mt-3 [&_h3]:text-[18px] [&_h3]:font-semibold',
  '[&_ul]:my-2 [&_ul]:list-disc [&_ul]:ps-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:ps-6 [&_li]:my-1',
  '[&_blockquote]:my-3 [&_blockquote]:border-s-2 [&_blockquote]:border-plum [&_blockquote]:ps-3 [&_blockquote]:italic [&_blockquote]:text-secondary',
  '[&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-separator [&_td]:p-2 [&_th]:border [&_th]:border-separator [&_th]:bg-fill [&_th]:p-2 [&_th]:text-start',
  '[&_img]:my-2 [&_img]:inline-block [&_img]:h-auto [&_img]:max-w-full [&_img]:rounded-control',
  '[&_hr]:my-4 [&_hr]:border-separator [&_code]:rounded [&_code]:bg-fill [&_code]:px-1 [&_code]:font-mono [&_code]:text-[14px]',
  '[&_a]:text-plum [&_a]:underline',
].join(' ');

/** A new table's rows: a heading row and two empty ones. */
const EMPTY_TABLE =
  '<tbody><tr><th>Heading</th><th>Heading</th><th>Heading</th></tr><tr><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td></tr></tbody>';

function exec(command: string, value?: string) {
  // execCommand is old, and still the one editing API every browser shares.
  document.execCommand(command, false, value);
}

/** A picture, read and made at most PICTURE_MAX wide, as PNG or JPEG. */
async function pictureFrom(
  file: File,
): Promise<{ src: string; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, PICTURE_MAX / bitmap.width);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  // A photo stays a JPEG; anything that may be see-through stays a PNG.
  const photo = file.type === 'image/jpeg' || /\.jpe?g$/i.test(file.name);
  if (photo) {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, width, height);
  }
  g.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return {
    src: canvas.toDataURL(photo ? 'image/jpeg' : 'image/png', 0.9),
    width,
    height,
  };
}

/** Markdown to HTML with marked, which Recast already uses for its converters. */
async function markdownHtml(source: string): Promise<string> {
  const { marked } = await import('marked');
  return marked.parse(source, { async: false, gfm: true }) as string;
}

/**
 * HTML parsed where nothing in it can run or load: a picture from the web in a
 * paste is never fetched, because this document is never shown.
 */
function inert(html: string): Element {
  return new DOMParser().parseFromString(html, 'text/html').body;
}

function readDraft(): { title: string; html: string } | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const draft = JSON.parse(raw) as { title?: unknown; html?: unknown };
    return typeof draft.html === 'string'
      ? {
          title: typeof draft.title === 'string' ? draft.title : 'Document',
          html: draft.html,
        }
      : null;
  } catch {
    return null;
  }
}

export default function DocumentEditor() {
  const tool = TEXT_TOOLS.find((t) => t.id === 'text-write')!;
  useEffect(() => remember(tool), [tool]);

  const editor = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLInputElement>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [title, setTitle] = useState('Document');
  // The draft is saved from a timer, which would see the title of the render
  // that set it, not the one just chosen; the ref always holds the latest.
  const titleNow = useRef('Document');
  const rename = (next: string) => {
    titleNow.current = next;
    setTitle(next);
  };
  // A drag that starts inside the editor is the writer moving their own words,
  // which the browser does well; only drops from elsewhere are cleaned.
  const draggingInside = useRef(false);
  const [active, setActive] = useState<Record<Mark, boolean>>({
    bold: false,
    italic: false,
    underline: false,
    strikeThrough: false,
  });
  const [inTable, setInTable] = useState(false);
  const [text, setText] = useState('');
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState<'docx' | 'pdf' | 'md' | null>(null);
  const [clearing, setClearing] = useState(false);
  const [kept, setKept] = useState(true);

  const blocks = (): DocBlock[] => (editor.current ? domToBlocks(editor.current) : []);

  function refresh() {
    setText(blocksToText(blocks()));
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      try {
        localStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({ title: titleNow.current, html: blocksToHtml(blocks()) }),
        );
        setKept(true);
      } catch {
        setKept(false);
      }
    }, 600);
  }

  // The draft comes back when the page opens again, cleaned like a paste.
  useEffect(() => {
    const el = editor.current;
    if (!el) return;
    try {
      document.execCommand('defaultParagraphSeparator', false, 'p');
      document.execCommand('styleWithCSS', false, 'false');
    } catch {
      /* older browsers keep their own defaults */
    }
    const draft = readDraft();
    if (draft) {
      el.innerHTML = blocksToHtml(domToBlocks(inert(draft.html))) || '<p><br></p>';
      // Counted after the first paint, like any other edit.
      queueMicrotask(() => {
        rename(draft.title);
        setText(blocksToText(domToBlocks(el)));
      });
    } else {
      el.innerHTML = '<p><br></p>';
    }
  }, []);

  /** Which marks apply where the caret is, for the buttons' pressed state. */
  function readMarks() {
    const el = editor.current;
    const node = document.getSelection()?.anchorNode ?? null;
    if (!el || !node || !el.contains(node)) return;
    setActive({
      bold: document.queryCommandState('bold'),
      italic: document.queryCommandState('italic'),
      underline: document.queryCommandState('underline'),
      strikeThrough: document.queryCommandState('strikeThrough'),
    });
    const element = node.nodeType === 1 ? (node as Element) : node.parentElement;
    setInTable(Boolean(element?.closest('td, th')));
  }
  const marksReader = useRef(readMarks);
  useEffect(() => {
    marksReader.current = readMarks;
  });
  useEffect(() => {
    const onSelection = () => marksReader.current();
    document.addEventListener('selectionchange', onSelection);
    return () => document.removeEventListener('selectionchange', onSelection);
  }, []);

  /** Focuses the document, keeping the caret where it was, or at the end. */
  function focusEditor() {
    const el = editor.current;
    if (!el) return;
    const sel = document.getSelection();
    const saved =
      sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)
        ? sel.getRangeAt(0).cloneRange()
        : null;
    if (document.activeElement !== el) el.focus();
    const range = saved ?? document.createRange();
    if (!saved) {
      range.selectNodeContents(el);
      range.collapse(false);
    }
    sel?.removeAllRanges();
    sel?.addRange(range);
  }

  function run(command: string, value?: string) {
    focusEditor();
    exec(command, value);
    // A mark turned on with nothing selected changes no selection, so the
    // buttons are told here rather than by the selection.
    readMarks();
    refresh();
  }

  /**
   * Places a table or a picture as a block of its own, after the block the
   * caret is in (or instead of it, when that is an empty line), with an empty
   * line after it to keep typing in. The browser's own insert puts a table
   * inside whatever paragraph or list the caret is in, and breaks it there.
   */
  function insertBlock(block: HTMLElement, caretInto?: Element) {
    const el = editor.current;
    if (!el) return;
    const node = document.getSelection()?.anchorNode ?? null;
    let top: Node | null = node && el.contains(node) && node !== el ? node : el.lastChild;
    while (top && top.parentNode && top.parentNode !== el) top = top.parentNode;
    const empty =
      top instanceof HTMLElement &&
      top.tagName === 'P' &&
      !top.textContent?.trim() &&
      !top.querySelector('img, table');
    if (top && empty) (top as ChildNode).replaceWith(block);
    else if (top) (top as ChildNode).after(block);
    else el.append(block);
    let next = block.nextElementSibling;
    if (!next || next.tagName !== 'P' || next.textContent?.trim()) {
      next = document.createElement('p');
      next.innerHTML = '<br>';
      block.after(next);
    }
    const range = document.createRange();
    range.selectNodeContents(caretInto ?? next);
    range.collapse(!caretInto);
    const sel = document.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    readMarks();
  }

  function addTable() {
    focusEditor();
    const table = document.createElement('table');
    table.innerHTML = EMPTY_TABLE;
    insertBlock(table, table.querySelector('th') ?? undefined);
    refresh();
  }

  async function addPictures(files: File[]) {
    const pictures = files.filter((f) => f.type.startsWith('image/'));
    if (pictures.length === 0) {
      setSaid('That is not a picture. Choose a PNG, JPEG, WebP or GIF.');
      return;
    }
    focusEditor();
    for (const file of pictures) {
      try {
        const picture = await pictureFrom(file);
        const line = document.createElement('p');
        const img = document.createElement('img');
        img.src = picture.src;
        img.alt = file.name.replace(/\.[^.]+$/, '');
        img.dataset.width = String(picture.width);
        img.dataset.height = String(picture.height);
        line.append(img);
        insertBlock(line);
      } catch {
        setSaid(`${file.name} could not be opened as a picture.`);
      }
    }
    refresh();
  }

  async function openFile(files: File[]) {
    const file = files.find((f) => /\.(md|markdown|txt|html?)$/i.test(f.name));
    if (!file) {
      if (files.some((f) => f.type.startsWith('image/'))) return addPictures(files);
      setSaid('Open a Markdown, text or HTML file, or add a picture.');
      return;
    }
    let source: string;
    try {
      source = await file.text();
    } catch {
      setSaid(`${file.name} could not be read. Try saving it again, then open it.`);
      return;
    }
    const html = /\.html?$/i.test(file.name)
      ? source
      : /\.txt$/i.test(file.name)
        ? source
            .split(/\n{2,}/)
            .map(
              (p) =>
                `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`,
            )
            .join('')
        : await markdownHtml(source);
    const el = editor.current;
    if (!el) return;
    el.innerHTML = blocksToHtml(domToBlocks(inert(html))) || '<p><br></p>';
    rename(file.name.replace(/\.[^.]+$/, ''));
    setSaid(`Opened ${file.name}.`);
    refresh();
  }

  useHandOff((files: File[]) => void openFile(files));

  function onPaste(event: React.ClipboardEvent<HTMLDivElement>) {
    event.preventDefault();
    insertTransfer(event.clipboardData);
  }

  /**
   * Text dragged in from another page arrives as its HTML, remote pictures and
   * all, and the browser would insert it as it is and fetch them. It goes
   * through the same cleaning as a paste, at the point where it was dropped.
   */
  function onDrop(event: React.DragEvent<HTMLDivElement>) {
    if (draggingInside.current) return;
    const data = event.dataTransfer;
    const hasFiles = Array.from(data.files).length > 0;
    if (!hasFiles && !data.getData('text/html') && !data.getData('text/plain')) return;
    event.preventDefault();
    if (!hasFiles) caretAt(event.clientX, event.clientY);
    insertTransfer(data);
  }

  function caretAt(x: number, y: number) {
    const doc = document as Document & {
      caretPositionFromPoint?: (
        x: number,
        y: number,
      ) => { offsetNode: Node; offset: number } | null;
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    let range: Range | null = null;
    const position = doc.caretPositionFromPoint?.(x, y);
    if (position) {
      range = document.createRange();
      range.setStart(position.offsetNode, position.offset);
    } else range = doc.caretRangeFromPoint?.(x, y) ?? null;
    if (!range || !editor.current?.contains(range.startContainer)) return;
    range.collapse(true);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  function insertTransfer(data: DataTransfer) {
    const files = Array.from(data.files ?? []).filter((f) => f.type.startsWith('image/'));
    if (files.length > 0) {
      void addPictures(files);
      return;
    }
    const html = data.getData('text/html');
    if (html) {
      // What was copied is rebuilt from the model, so only what Recast keeps
      // arrives: a line joins the line being typed, anything more is placed
      // block by block, as the browser would otherwise break a table.
      const pasted = domToBlocks(inert(html));
      if (pasted.length === 1 && pasted[0]!.kind === 'paragraph') {
        exec('insertHTML', blocksToHtml(pasted).replace(/^<p>|<\/p>$/g, ''));
        refresh();
        return;
      }
      if (pasted.length > 0) {
        focusEditor();
        const holder = document.createElement('template');
        holder.innerHTML = blocksToHtml(pasted);
        for (const block of Array.from(holder.content.children))
          insertBlock(block as HTMLElement);
        refresh();
        return;
      }
    }
    exec('insertText', data.getData('text/plain'));
    refresh();
  }

  function tableCell(): HTMLTableCellElement | null {
    const node = document.getSelection()?.anchorNode ?? null;
    const element =
      node?.nodeType === 1 ? (node as Element) : (node?.parentElement ?? null);
    const cell = element?.closest('td, th') as HTMLTableCellElement | null;
    return cell && editor.current?.contains(cell) ? cell : null;
  }

  function changeTable(
    change: 'add-row' | 'add-column' | 'remove-row' | 'remove-column',
  ) {
    const cell = tableCell();
    if (!cell) return;
    const row = cell.parentElement as HTMLTableRowElement;
    const table = cell.closest('table')!;
    const index = cell.cellIndex;
    if (change === 'add-row') {
      const fresh = document.createElement('tr');
      for (let i = 0; i < row.cells.length; i++)
        fresh.appendChild(document.createElement('td')).innerHTML = '<br>';
      row.after(fresh);
    } else if (change === 'add-column') {
      for (const r of Array.from(table.rows)) {
        const head = r.rowIndex === 0;
        const fresh = document.createElement(head ? 'th' : 'td');
        fresh.innerHTML = head ? 'Heading' : '<br>';
        r.cells[index]?.after(fresh);
      }
    } else if (change === 'remove-row') {
      if (table.rows.length <= 1) table.remove();
      else row.remove();
    } else {
      if (row.cells.length <= 1) table.remove();
      else for (const r of Array.from(table.rows)) r.cells[index]?.remove();
    }
    refresh();
  }

  async function save(kind: 'docx' | 'pdf' | 'md') {
    const model = blocks();
    if (model.length === 0) {
      setSaid('The document is empty. Type something first.');
      return;
    }
    const stem = fileStem(title);
    setBusy(kind);
    setSaid('');
    try {
      if (kind === 'md') {
        const { markdown, images } = blocksToMarkdown(model);
        if (images.length === 0) {
          downloadBlob(new Blob([markdown], { type: 'text/markdown' }), `${stem}.md`);
        } else {
          const { default: JSZip } = await import('jszip');
          const zip = new JSZip();
          zip.file(`${stem}.md`, markdown);
          for (const image of images) zip.file(image.name, dataUrlBytes(image.src).bytes);
          downloadBlob(await zip.generateAsync({ type: 'blob' }), `${stem}.zip`);
          setSaid(
            'The pictures are in the ZIP beside the Markdown file, in a folder called images.',
          );
        }
        return;
      }
      const { writeDocument } = await import('@/lib/jobs/runner');
      const out = await writeDocument(model, stem, kind);
      if ('error' in out) {
        setSaid(out.error);
        return;
      }
      const file = out.result.files[0]!;
      downloadBlob(file.blob, file.filename);
      const warning = out.result.warnings?.[0]?.message;
      setSaid(warning ?? `${file.filename} is saved.`);
    } catch {
      setSaid(
        'The document could not be saved. Try again, or save it in another format.',
      );
    } finally {
      setBusy(null);
    }
  }

  const stats = textStats(text);

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-10">
      <Breadcrumb
        trail={[{ name: 'Text and Markdown', href: '/w/text/' }, { name: tool.name }]}
      />
      <div className="mt-4 flex items-center gap-3">
        <FormatIcon format="docx" size={36} />
        <div>
          <h1 className="text-title text-label">{tool.name}</h1>
          <p className={`text-[14px] ${accent.text}`}>{tool.blurb}</p>
        </div>
      </div>

      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-hidden="true"
        tabIndex={-1}
        data-testid="picture-picker"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void addPictures(files);
        }}
      />
      <input
        ref={opener}
        type="file"
        accept=".md,.markdown,.txt,.html,.htm"
        hidden
        aria-hidden="true"
        tabIndex={-1}
        data-testid="document-opener"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void openFile(files);
        }}
      />

      <div className="mt-6 grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field label="File name">
          {(props) => (
            <input
              {...props}
              className={INPUT}
              value={title}
              onChange={(event) => {
                rename(event.target.value);
                refresh();
              }}
              onBlur={refresh}
            />
          )}
        </Field>
        <button type="button" className={BUTTON} onClick={() => opener.current?.click()}>
          Open a file
        </button>
      </div>

      <div
        role="toolbar"
        aria-label="Formatting"
        className="sticky top-0 z-10 mt-4 flex flex-wrap gap-1.5 rounded-control border border-separator bg-surface p-2"
        onMouseDown={(event) => {
          // Keeps the selection in the document while a button is pressed.
          if ((event.target as Element).closest('button')) event.preventDefault();
        }}
      >
        {MARKS.map((m) => (
          <button
            key={m.command}
            type="button"
            className={`${TOOL} min-w-9 ${active[m.command] ? 'border-plum bg-fill' : ''}`}
            aria-pressed={active[m.command]}
            aria-label={m.label}
            title={m.label}
            onClick={() => run(m.command)}
          >
            <span
              aria-hidden="true"
              className={
                m.command === 'bold'
                  ? 'font-bold'
                  : m.command === 'italic'
                    ? 'italic'
                    : m.command === 'underline'
                      ? 'underline'
                      : 'line-through'
              }
            >
              {m.short}
            </span>
          </button>
        ))}
        <span aria-hidden="true" className="mx-1 w-px self-stretch bg-separator" />
        {BLOCKS.map((b) => (
          <button
            key={b.tag}
            type="button"
            className={TOOL}
            onClick={() => run('formatBlock', `<${b.tag}>`)}
          >
            {b.label}
          </button>
        ))}
        <span aria-hidden="true" className="mx-1 w-px self-stretch bg-separator" />
        <button type="button" className={TOOL} onClick={() => run('insertUnorderedList')}>
          Bulleted list
        </button>
        <button type="button" className={TOOL} onClick={() => run('insertOrderedList')}>
          Numbered list
        </button>
        <button type="button" className={TOOL} onClick={addTable}>
          Table
        </button>
        <button type="button" className={TOOL} onClick={() => picker.current?.click()}>
          Picture
        </button>
        <span aria-hidden="true" className="mx-1 w-px self-stretch bg-separator" />
        <button type="button" className={TOOL} onClick={() => run('undo')}>
          Undo
        </button>
        <button type="button" className={TOOL} onClick={() => run('redo')}>
          Redo
        </button>
        {inTable ? (
          <div className="flex w-full flex-wrap gap-1.5 border-t border-separator pt-1.5">
            <button type="button" className={TOOL} onClick={() => changeTable('add-row')}>
              Add a row
            </button>
            <button
              type="button"
              className={TOOL}
              onClick={() => changeTable('add-column')}
            >
              Add a column
            </button>
            <button
              type="button"
              className={TOOL}
              onClick={() => changeTable('remove-row')}
            >
              Remove the row
            </button>
            <button
              type="button"
              className={TOOL}
              onClick={() => changeTable('remove-column')}
            >
              Remove the column
            </button>
          </div>
        ) : null}
      </div>

      <div
        ref={editor}
        role="textbox"
        aria-multiline="true"
        aria-label="Document"
        contentEditable
        suppressContentEditableWarning
        spellCheck
        dir="auto"
        className={`${EDITOR_CLASS} mt-2`}
        onInput={refresh}
        onPaste={onPaste}
        onDragStart={() => {
          draggingInside.current = true;
        }}
        onDragEnd={() => {
          draggingInside.current = false;
        }}
        onDrop={onDrop}
      />

      <p className={`${HINT} mt-2`} data-testid="editor-counts">
        {stats.words.toLocaleString()} {stats.words === 1 ? 'word' : 'words'} ·{' '}
        {stats.characters.toLocaleString()} characters · about{' '}
        {readableDuration(stats.readingSeconds)} to read
        {kept ? ' · kept on this device' : ''}
      </p>
      {!kept ? (
        <div className="mt-2">
          <Note>
            This draft is too big to keep in the browser, pictures and all. Save it as a
            file before you close the tab.
          </Note>
        </div>
      ) : null}

      <section aria-label="Save" className={`${PANEL} mt-6`}>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={BUTTON}
            disabled={busy !== null}
            onClick={() => void save('docx')}
          >
            {busy === 'docx' ? 'Saving…' : 'Save as Word'}
          </button>
          <button
            type="button"
            className={BUTTON}
            disabled={busy !== null}
            onClick={() => void save('pdf')}
          >
            {busy === 'pdf' ? 'Saving…' : 'Save as PDF'}
          </button>
          <button
            type="button"
            className={BUTTON}
            disabled={busy !== null}
            onClick={() => void save('md')}
          >
            {busy === 'md' ? 'Saving…' : 'Save as Markdown'}
          </button>
        </div>
        <p role="status" aria-live="polite" className={`${HINT} min-h-5`}>
          {said}
        </p>
        <div className="border-t border-separator pt-3">
          {clearing ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[15px] text-label">Clear the whole document?</p>
              <button
                type="button"
                className={TOOL}
                onClick={() => {
                  if (editor.current) editor.current.innerHTML = '<p><br></p>';
                  rename('Document');
                  setClearing(false);
                  refresh();
                  // The button that had focus is gone; the editor takes it.
                  focusEditor();
                }}
              >
                Clear it
              </button>
              <button type="button" className={TOOL} onClick={() => setClearing(false)}>
                Keep it
              </button>
            </div>
          ) : (
            <button type="button" className={TOOL} onClick={() => setClearing(true)}>
              Start a new document
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
