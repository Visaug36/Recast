/**
 * The document editor's model: what was typed, as blocks of formatted runs.
 *
 * The editor is the browser's own editable area. What it holds is read into
 * this model, so nothing the browser invents (a stray span, a pasted style)
 * reaches the saved file, and the same model is written out as Word, PDF and
 * Markdown. Pictures travel as data URLs: they never leave the tab.
 */

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  /** Only http, https and mailto links are kept. */
  link?: string;
}

export interface ListItem {
  runs: Run[];
  /** 0 for the outer list, 1 for a list inside one of its items, and so on. */
  depth: number;
}

export type DocBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; runs: Run[] }
  | { kind: 'paragraph'; runs: Run[] }
  | { kind: 'quote'; runs: Run[] }
  | { kind: 'list'; ordered: boolean; items: ListItem[] }
  /** The first row is the header. */
  | { kind: 'table'; rows: Run[][][] }
  | { kind: 'image'; src: string; width: number; height: number; alt: string }
  | { kind: 'rule' };

export interface RichDoc {
  title: string;
  blocks: DocBlock[];
}

/** How deep a list may nest; Word and Markdown both read four levels well. */
export const MAX_DEPTH = 3;

type Marks = Omit<Run, 'text'>;

const SAFE_LINK = /^(https?:|mailto:)/i;

/** The plain text of some runs. */
export function plain(runs: readonly Run[]): string {
  return runs.map((r) => r.text).join('');
}

function same(a: Marks, b: Marks): boolean {
  return (
    !!a.bold === !!b.bold &&
    !!a.italic === !!b.italic &&
    !!a.underline === !!b.underline &&
    !!a.strike === !!b.strike &&
    !!a.code === !!b.code &&
    (a.link ?? '') === (b.link ?? '')
  );
}

/** Joins neighbours with the same marks and trims the ends; drops empty runs. */
export function tidy(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const last = out[out.length - 1];
    if (last && same(last, run)) last.text += run.text;
    else out.push({ ...run });
  }
  // Whitespace at the edges of a paragraph is the browser's, not the writer's.
  if (out[0]) out[0].text = out[0].text.replace(/^[ \t\u00a0]+/, '');
  const end = out[out.length - 1];
  if (end) end.text = end.text.replace(/[ \t\u00a0]+$/, '').replace(/\n+$/, '');
  return out.filter((r) => r.text.length > 0);
}

const BLOCK_TAGS = new Set([
  'P',
  'DIV',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'UL',
  'OL',
  'LI',
  'BLOCKQUOTE',
  'TABLE',
  'TBODY',
  'THEAD',
  'TFOOT',
  'TR',
  'HR',
  'PRE',
  'SECTION',
  'ARTICLE',
  'HEADER',
  'FOOTER',
  'FIGURE',
]);

function isBlock(node: Node): boolean {
  return node.nodeType === 1 && BLOCK_TAGS.has((node as Element).tagName);
}

function marksOf(el: Element, marks: Marks): Marks {
  const tag = el.tagName;
  const next: Marks = { ...marks };
  if (tag === 'B' || tag === 'STRONG') next.bold = true;
  if (tag === 'I' || tag === 'EM') next.italic = true;
  if (tag === 'U' || tag === 'INS') next.underline = true;
  if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') next.strike = true;
  if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP') next.code = true;
  if (tag === 'A') {
    const href = el.getAttribute('href') ?? '';
    if (SAFE_LINK.test(href)) next.link = href;
  }
  // Pasted text often says so in a style rather than a tag.
  const style = (el as HTMLElement).style;
  if (style) {
    // A style can also take a mark away: Google Docs wraps every copy in
    // <b style="font-weight:normal">, which is not bold at all.
    const weight = style.fontWeight;
    if (weight === 'bold' || weight === 'bolder' || Number(weight) >= 600)
      next.bold = true;
    else if (
      weight === 'normal' ||
      weight === 'lighter' ||
      (weight && Number(weight) < 600)
    )
      next.bold = false;
    if (style.fontStyle === 'italic' || style.fontStyle === 'oblique') next.italic = true;
    else if (style.fontStyle === 'normal') next.italic = false;
    const line = style.textDecorationLine || style.textDecoration || '';
    if (line.includes('underline')) next.underline = true;
    if (line.includes('line-through')) next.strike = true;
    if (line === 'none') {
      next.underline = false;
      next.strike = false;
    }
  }
  return next;
}

/** A picture Recast holds itself, and nothing else: base64 is all that follows. */
export const IMAGE_SRC = /^data:image\/(png|jpeg|gif);base64,[A-Za-z0-9+/=]+$/;

/** An image element as a block, if its picture is one Recast holds itself. */
function imageBlock(el: Element): DocBlock | null {
  const src = el.getAttribute('src') ?? '';
  // The whole address is checked, not its start: the src is written back into
  // HTML, and anything after a valid prefix would be markup of someone else's.
  if (!IMAGE_SRC.test(src)) return null;
  const width = Number(el.getAttribute('data-width') || el.getAttribute('width')) || 0;
  const height = Number(el.getAttribute('data-height') || el.getAttribute('height')) || 0;
  if (!width || !height) return null;
  return { kind: 'image', src, width, height, alt: el.getAttribute('alt') ?? '' };
}

/**
 * Reads the inline content of an element: text and marks, and any picture
 * met inside it, which ends the paragraph and stands as its own block.
 */
function inline(
  node: Node,
  marks: Marks,
  runs: Run[],
  flush: () => void,
  push: (block: DocBlock) => void,
): void {
  if (node.nodeType === 3) {
    const text = (node.textContent ?? '').replace(/[\r\n\t ]+/g, ' ');
    if (text) runs.push({ text, ...marks });
    return;
  }
  if (node.nodeType !== 1) return;
  const el = node as Element;
  if (el.tagName === 'BR') {
    runs.push({ text: '\n', ...marks });
    return;
  }
  if (el.tagName === 'IMG') {
    const image = imageBlock(el);
    if (image) {
      flush();
      push(image);
    }
    return;
  }
  if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
  // Two paragraphs inside one quote, cell or list item stay two lines, not
  // one run of words with the space between them gone.
  if (isBlock(el) && runs.length > 0 && !runs[runs.length - 1]!.text.endsWith('\n'))
    runs.push({ text: '\n', ...marks });
  const inner = marksOf(el, marks);
  for (const child of Array.from(el.childNodes)) inline(child, inner, runs, flush, push);
}

/**
 * Runs from an element's content, nested blocks left out. A picture inside a
 * heading, quote, list item or cell cannot stay there in the model, so it is
 * lifted out into `lifted` and placed after the block, never dropped.
 */
function runsOf(
  el: Element,
  lifted: DocBlock[],
  skip?: (child: Element) => boolean,
): Run[] {
  const runs: Run[] = [];
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === 1 && skip?.(child as Element)) continue;
    inline(
      child,
      {},
      runs,
      () => {},
      (block) => lifted.push(block),
    );
  }
  return tidy(runs);
}

function listItems(
  list: Element,
  depth: number,
  items: ListItem[],
  lifted: DocBlock[],
): void {
  for (const li of Array.from(list.children)) {
    if (li.tagName === 'UL' || li.tagName === 'OL') {
      listItems(li, Math.min(depth + 1, MAX_DEPTH), items, lifted);
      continue;
    }
    if (li.tagName !== 'LI') continue;
    const nested = (c: Element) => c.tagName === 'UL' || c.tagName === 'OL';
    const runs = runsOf(li, lifted, nested);
    if (runs.length > 0) items.push({ runs, depth });
    for (const child of Array.from(li.children))
      if (nested(child)) listItems(child, Math.min(depth + 1, MAX_DEPTH), items, lifted);
  }
}

function tableRows(table: Element, lifted: DocBlock[]): Run[][][] {
  const rows: Run[][][] = [];
  const trs = table.tagName === 'TR' ? [table] : Array.from(table.querySelectorAll('tr'));
  for (const tr of trs) {
    const owner = tr.closest('table, tbody, thead, tfoot');
    if (
      table.tagName === 'TABLE'
        ? tr.closest('table') !== table
        : owner !== table && tr !== table
    )
      continue;
    const cells = Array.from(tr.children).filter(
      (c) => c.tagName === 'TD' || c.tagName === 'TH',
    );
    rows.push(cells.map((cell) => runsOf(cell, lifted)));
  }
  const width = Math.max(0, ...rows.map((r) => r.length));
  return rows
    .filter((r) => r.length > 0)
    .map((r) => [...r, ...Array(width - r.length).fill([])]);
}

/** Reads an editable area, or pasted HTML, into the model. */
export function domToBlocks(root: Element): DocBlock[] {
  const blocks: DocBlock[] = [];
  let loose: Run[] = [];
  const push = (block: DocBlock) => blocks.push(block);
  const flushLoose = () => {
    const runs = tidy(loose);
    if (runs.length > 0) blocks.push({ kind: 'paragraph', runs });
    loose = [];
  };

  const visit = (node: Node) => {
    if (!isBlock(node)) {
      inline(node, {}, loose, flushLoose, push);
      return;
    }
    flushLoose();
    const el = node as Element;
    const tag = el.tagName;
    const lifted: DocBlock[] = [];
    if (/^H[1-6]$/.test(tag)) {
      const runs = runsOf(el, lifted);
      const level = Math.min(3, Number(tag[1])) as 1 | 2 | 3;
      if (runs.length > 0) blocks.push({ kind: 'heading', level, runs });
    } else if (tag === 'UL' || tag === 'OL') {
      const items: ListItem[] = [];
      listItems(el, 0, items, lifted);
      if (items.length > 0) blocks.push({ kind: 'list', ordered: tag === 'OL', items });
    } else if (tag === 'BLOCKQUOTE') {
      const runs = runsOf(el, lifted);
      if (runs.length > 0) blocks.push({ kind: 'quote', runs });
    } else if (
      tag === 'TABLE' ||
      tag === 'TBODY' ||
      tag === 'THEAD' ||
      tag === 'TFOOT' ||
      tag === 'TR'
    ) {
      // A table's parts found on their own, as a browser's edit can leave them,
      // are still read as a table.
      const rows = tableRows(el, lifted);
      if (rows.length > 0) blocks.push({ kind: 'table', rows });
    } else if (tag === 'HR') {
      blocks.push({ kind: 'rule' });
    } else if (tag === 'PRE') {
      const text = (el.textContent ?? '').replace(/\n+$/, '');
      if (text) blocks.push({ kind: 'paragraph', runs: [{ text, code: true }] });
    } else if (Array.from(el.childNodes).some(isBlock)) {
      for (const child of Array.from(el.childNodes)) visit(child);
      flushLoose();
    } else {
      // A paragraph: its runs, with any picture inside it standing on its own.
      let runs: Run[] = [];
      const flush = () => {
        const tidied = tidy(runs);
        if (tidied.length > 0) blocks.push({ kind: 'paragraph', runs: tidied });
        runs = [];
      };
      for (const child of Array.from(el.childNodes)) inline(child, {}, runs, flush, push);
      flush();
    }
    blocks.push(...lifted);
  };

  for (const child of Array.from(root.childNodes)) visit(child);
  flushLoose();
  return blocks;
}

const escapeHtml = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function runsHtml(runs: readonly Run[]): string {
  return runs
    .map((r) => {
      let html = escapeHtml(r.text).replace(/\n/g, '<br>');
      if (r.code) html = `<code>${html}</code>`;
      if (r.bold) html = `<b>${html}</b>`;
      if (r.italic) html = `<i>${html}</i>`;
      if (r.underline) html = `<u>${html}</u>`;
      if (r.strike) html = `<s>${html}</s>`;
      if (r.link) html = `<a href="${escapeHtml(r.link)}">${html}</a>`;
      return html;
    })
    .join('');
}

/** The model as the clean HTML the editor shows: also how pasted HTML is cleaned. */
export function blocksToHtml(blocks: readonly DocBlock[]): string {
  const out: string[] = [];
  for (const block of blocks) {
    switch (block.kind) {
      case 'heading':
        out.push(`<h${block.level}>${runsHtml(block.runs)}</h${block.level}>`);
        break;
      case 'paragraph':
        out.push(`<p>${runsHtml(block.runs)}</p>`);
        break;
      case 'quote':
        out.push(`<blockquote>${runsHtml(block.runs)}</blockquote>`);
        break;
      case 'list': {
        const tag = block.ordered ? 'ol' : 'ul';
        let html = '';
        let depth = -1;
        for (const item of block.items) {
          while (depth < item.depth) {
            html += `<${tag}>`;
            depth++;
          }
          while (depth > item.depth) {
            html += `</${tag}>`;
            depth--;
          }
          html += `<li>${runsHtml(item.runs)}</li>`;
        }
        while (depth >= 0) {
          html += `</${tag}>`;
          depth--;
        }
        out.push(html);
        break;
      }
      case 'table':
        out.push(
          `<table><tbody>${block.rows
            .map(
              (row, i) =>
                `<tr>${row.map((cell) => (i === 0 ? `<th>${runsHtml(cell)}</th>` : `<td>${runsHtml(cell)}</td>`)).join('')}</tr>`,
            )
            .join('')}</tbody></table>`,
        );
        break;
      case 'image':
        out.push(
          `<p><img src="${escapeHtml(block.src)}" alt="${escapeHtml(block.alt)}" data-width="${block.width}" data-height="${block.height}"></p>`,
        );
        break;
      case 'rule':
        out.push('<hr>');
        break;
    }
  }
  return out.join('');
}

/** Characters Markdown would read as formatting, escaped where they are text. */
function escapeMd(text: string): string {
  return text.replace(/([\\`*_[\]#|<>~])/g, '\\$1');
}

/** A code span that holds any backticks: the fence is one longer than the longest run inside. */
function codeSpan(text: string, inTable: boolean): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((m) => m.length));
  const fence = '`'.repeat(longest + 1);
  const body = inTable ? text.replace(/\|/g, '\\|') : text;
  const pad = body.startsWith('`') || body.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${body}${pad}${fence}`;
}

/**
 * A line that starts like a list item or a setext underline would become one;
 * its marker is escaped so a paragraph stays a paragraph.
 */
export function escapeLineStarts(md: string): string {
  return md.replace(
    /(^|\n)([ \t]*)([-+]|\d{1,9}[.)])(?=[ \t]|$)/g,
    (_, nl, sp, marker: string) =>
      `${nl}${sp}${/^\d/.test(marker) ? marker.replace(/([.)])$/, '\\$1') : `\\${marker}`}`,
  );
}

function runsMd(runs: readonly Run[], inTable = false): string {
  let previous = '';
  return runs
    .map((r) => {
      let text = r.code ? codeSpan(r.text, inTable) : escapeMd(r.text);
      // A line break inside a paragraph; a table cell cannot hold one.
      text = text.replace(/\n/g, inTable ? ' ' : '  \n');
      // Marks wrap the words, never the spaces around them, or Markdown ignores them.
      const wrap = (mark: string) => {
        const lead = text.match(/^\s*/)![0];
        const tail = text.match(/\s*$/)![0];
        const core = text.slice(lead.length, text.length - tail.length);
        text = core ? `${lead}${mark}${core}${mark}${tail}` : text;
      };
      if (r.bold) wrap('**');
      if (r.italic) wrap('*');
      if (r.strike) wrap('~~');
      if (r.underline && !r.link) {
        // Markdown has no underline; HTML's <u> is the one every reader keeps.
        const t = text.trim();
        if (t) text = text.replace(t, `<u>${t}</u>`);
      }
      if (r.link) text = `[${text}](${r.link.replace(/\)/g, '%29')})`;
      // Two neighbouring runs with different marks would run their markers
      // together (**a*****b***), which no reader parses as meant. An invisible
      // zero-width space between them keeps both sets of markers apart.
      if (/[*~]$/.test(previous) && /^[*~]/.test(text)) text = `\u200b${text}`;
      previous = text;
      return text;
    })
    .join('');
}

export interface MarkdownOut {
  markdown: string;
  /** The pictures, named as the Markdown points at them, as data URLs. */
  images: { name: string; src: string }[];
}

/** The model as Markdown; pictures become files in an `images/` folder. */
export function blocksToMarkdown(blocks: readonly DocBlock[]): MarkdownOut {
  const parts: string[] = [];
  const images: { name: string; src: string }[] = [];
  for (const block of blocks) {
    switch (block.kind) {
      case 'heading':
        parts.push(`${'#'.repeat(block.level)} ${runsMd(block.runs)}`);
        break;
      case 'paragraph':
        parts.push(
          block.runs.length === 1 && block.runs[0]!.code
            ? runsMd(block.runs)
            : escapeLineStarts(runsMd(block.runs)),
        );
        break;
      case 'quote':
        parts.push(
          escapeLineStarts(runsMd(block.runs))
            .split('\n')
            .map((l) => `> ${l}`)
            .join('\n'),
        );
        break;
      case 'list': {
        const counters: number[] = [];
        parts.push(
          block.items
            .map((item) => {
              counters.length = item.depth + 1;
              counters[item.depth] = (counters[item.depth] ?? 0) + 1;
              const marker = block.ordered ? `${counters[item.depth]}.` : '-';
              const indent = ' '.repeat(item.depth * (block.ordered ? 3 : 2));
              return `${indent}${marker} ${runsMd(item.runs).replace(/  \n/g, '  \n' + indent + '  ')}`;
            })
            .join('\n'),
        );
        break;
      }
      case 'table': {
        const width = Math.max(...block.rows.map((r) => r.length));
        const line = (row: Run[][]) =>
          `| ${Array.from({ length: width }, (_, i) => runsMd(row[i] ?? [], true) || ' ').join(' | ')} |`;
        const [head, ...body] = block.rows;
        parts.push(
          [
            line(head ?? []),
            `|${Array.from({ length: width }, () => ' --- ').join('|')}|`,
            ...body.map(line),
          ].join('\n'),
        );
        break;
      }
      case 'image': {
        const ext = block.src.startsWith('data:image/jpeg')
          ? 'jpg'
          : block.src.startsWith('data:image/gif')
            ? 'gif'
            : 'png';
        const name = `images/picture-${images.length + 1}.${ext}`;
        images.push({ name, src: block.src });
        parts.push(`![${escapeMd(block.alt)}](${name})`);
        break;
      }
      case 'rule':
        parts.push('---');
        break;
    }
  }
  return { markdown: parts.join('\n\n') + (parts.length ? '\n' : ''), images };
}

/** The plain text of the whole document, for counting. */
export function blocksToText(blocks: readonly DocBlock[]): string {
  return blocks
    .map((b) => {
      switch (b.kind) {
        case 'list':
          return b.items.map((i) => plain(i.runs)).join('\n');
        case 'table':
          return b.rows.map((r) => r.map(plain).join('\t')).join('\n');
        case 'image':
        case 'rule':
          return '';
        default:
          return plain(b.runs);
      }
    })
    .filter(Boolean)
    .join('\n\n');
}

/** Bytes from a data URL, for the writers. */
export function dataUrlBytes(src: string): {
  bytes: Uint8Array;
  type: 'png' | 'jpg' | 'gif';
} {
  const comma = src.indexOf(',');
  const head = src.slice(0, comma);
  const type = head.includes('jpeg') ? 'jpg' : head.includes('gif') ? 'gif' : 'png';
  const raw = atob(src.slice(comma + 1));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return { bytes, type };
}

/** True when a run of text is mostly right to left, such as Arabic or Hebrew. */
export function isRtl(text: string): boolean {
  const rtl = (text.match(/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/g) ?? []).length;
  const ltr = (text.match(/[A-Za-z\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff]/g) ?? [])
    .length;
  return rtl > ltr;
}

/** A safe file name from the title the person typed. */
export function fileStem(title: string): string {
  const s = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return s || 'Document';
}
