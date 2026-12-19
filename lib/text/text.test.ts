import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import {
  blocksToHtml,
  blocksToMarkdown,
  blocksToText,
  dataUrlBytes,
  domToBlocks,
  fileStem,
  isRtl,
  type DocBlock,
} from './doc';
import { htmlToText, readableDuration, textStats } from './count';
import { docToDocx, docToPdf } from './write';

/** A 2 × 1 PNG, red then blue, as a data URL. */
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAEElEQVR4nGP4z8DAwMDAAAAMAQH/ybsU7gAAAABJRU5ErkJggg==';

function html(markup: string): Element {
  const root = document.createElement('div');
  root.innerHTML = markup;
  return root;
}

const SAMPLE = `
<h1>Trip <b>plan</b></h1>
<p>Bring <b>water</b>, <i>snacks</i> and <u>maps</u>. <s>No tent.</s><br>Leave at <code>7:00</code>.</p>
<ul><li>Boots</li><li>Jacket<ul><li>Rain cover</li></ul></li></ul>
<ol><li>Drive</li><li>Walk</li></ol>
<blockquote>Take only pictures.</blockquote>
<table><tr><th>Day</th><th>Where</th></tr><tr><td>Mon</td><td><b>Lake</b></td></tr></table>
<p>Before <img src="${PNG}" alt="Map" data-width="2" data-height="1"> after</p>
<p><a href="https://example.com/x">Site</a> and <a href="javascript:alert(1)">bad</a></p>
<hr>
<div><span style="font-weight:700">Pasted bold</span></div>
`;

describe('the document model', () => {
  const blocks = domToBlocks(html(SAMPLE));

  it('reads headings, marks, lists, quotes, tables, pictures and rules', () => {
    expect(blocks.map((b) => b.kind)).toEqual([
      'heading',
      'paragraph',
      'list',
      'list',
      'quote',
      'table',
      'paragraph',
      'image',
      'paragraph',
      'paragraph',
      'rule',
      'paragraph',
    ]);
    const intro = blocks[1] as Extract<DocBlock, { kind: 'paragraph' }>;
    expect(intro.runs).toEqual([
      { text: 'Bring ' },
      { text: 'water', bold: true },
      { text: ', ' },
      { text: 'snacks', italic: true },
      { text: ' and ' },
      { text: 'maps', underline: true },
      { text: '. ' },
      { text: 'No tent.', strike: true },
      { text: '\nLeave at ' },
      { text: '7:00', code: true },
      { text: '.' },
    ]);
    const bullets = blocks[2] as Extract<DocBlock, { kind: 'list' }>;
    expect(bullets.ordered).toBe(false);
    expect(bullets.items.map((i) => [i.runs[0]!.text, i.depth])).toEqual([
      ['Boots', 0],
      ['Jacket', 0],
      ['Rain cover', 1],
    ]);
    expect((blocks[3] as Extract<DocBlock, { kind: 'list' }>).ordered).toBe(true);
    const table = blocks[5] as Extract<DocBlock, { kind: 'table' }>;
    expect(table.rows[1]![1]).toEqual([{ text: 'Lake', bold: true }]);
    expect(blocks[7]).toMatchObject({ kind: 'image', width: 2, height: 1, alt: 'Map' });
  });

  it('keeps safe links only', () => {
    const links = blocks[9] as Extract<DocBlock, { kind: 'paragraph' }>;
    expect(links.runs[0]).toEqual({ text: 'Site', link: 'https://example.com/x' });
    expect(links.runs.some((r) => r.link?.startsWith('javascript'))).toBe(false);
  });

  it('reads bold written as a style, as pasted text often is', () => {
    expect(blocks[11]).toEqual({
      kind: 'paragraph',
      runs: [{ text: 'Pasted bold', bold: true }],
    });
  });

  it('drops scripts, styles and pictures from elsewhere', () => {
    const out = domToBlocks(
      html(
        '<p>Hi<script>x()</script><img src="https://tracker.example/p.gif" width="1" height="1"></p>',
      ),
    );
    expect(out).toEqual([{ kind: 'paragraph', runs: [{ text: 'Hi' }] }]);
  });

  it('reads a table whose parts a browser edit left on their own', () => {
    // The HTML parser would tidy this up, so it is built as an edit leaves it.
    const root = html('<p>Before</p>');
    const body = document.createElement('tbody');
    body.innerHTML = '<tr><th>Day</th></tr><tr><td>Mon</td></tr>';
    root.append(body, document.createElement('table'));
    expect(domToBlocks(root)).toEqual([
      { kind: 'paragraph', runs: [{ text: 'Before' }] },
      { kind: 'table', rows: [[[{ text: 'Day' }]], [[{ text: 'Mon' }]]] },
    ]);
  });

  it('writes clean HTML that reads back as the same model', () => {
    expect(domToBlocks(html(blocksToHtml(blocks)))).toEqual(blocks);
  });

  it('writes Markdown, with the pictures as files beside it', () => {
    const { markdown, images } = blocksToMarkdown(blocks);
    expect(markdown).toContain('# Trip **plan**');
    expect(markdown).toContain(
      'Bring **water**, *snacks* and <u>maps</u>. ~~No tent.~~  \nLeave at `7:00`.',
    );
    expect(markdown).toContain('- Boots\n- Jacket\n  - Rain cover');
    expect(markdown).toContain('1. Drive\n2. Walk');
    expect(markdown).toContain('> Take only pictures.');
    expect(markdown).toContain('| Day | Where |\n| --- | --- |\n| Mon | **Lake** |');
    expect(markdown).toContain('![Map](images/picture-1.png)');
    expect(markdown).toContain('[Site](https://example.com/x)');
    expect(markdown).toContain('\n---\n');
    expect(images).toEqual([{ name: 'images/picture-1.png', src: PNG }]);
  });

  it('escapes what Markdown would read as formatting', () => {
    const { markdown } = blocksToMarkdown([
      { kind: 'paragraph', runs: [{ text: '2 * 3 = 6 and a_b [x]' }] },
    ]);
    expect(markdown).toBe('2 \\* 3 = 6 and a\\_b \\[x\\]\n');
  });

  it('gives the text for counting, and helpers', () => {
    expect(blocksToText(blocks)).toContain('Boots\nJacket\nRain cover');
    expect(dataUrlBytes(PNG).type).toBe('png');
    expect(dataUrlBytes(PNG).bytes.slice(1, 4)).toEqual(new Uint8Array([80, 78, 71]));
    expect(isRtl('مرحبا بالعالم')).toBe(true);
    expect(isRtl('Hello مرحبا world')).toBe(false);
    expect(fileStem('  Notes: week 1/2 ')).toBe('Notes week 1 2');
    expect(fileStem('')).toBe('Document');
  });
});

describe('the word counter', () => {
  it('counts words, characters, sentences and paragraphs', () => {
    const text = 'Hello there. How are you?\n\nI’m fine — thanks!\nBye';
    for (const seg of [true, false]) {
      const stats = textStats(text, seg);
      expect(stats.words).toBe(9);
      expect(stats.sentences).toBe(4);
      expect(stats.paragraphs).toBe(3);
      expect(stats.characters).toBe([...text].length);
      expect(stats.charactersNoSpaces).toBe(text.replace(/\s/g, '').length);
    }
  });

  it('counts Arabic words and an emoji as one character', () => {
    expect(textStats('مرحبا بالعالم الجميل').words).toBe(3);
    expect(textStats('👍🏽').characters).toBe(1);
  });

  it('times reading at 238 and speaking at 150 words a minute', () => {
    const stats = textStats(Array(476).fill('word').join(' '));
    expect(stats.readingSeconds).toBe(120);
    expect(stats.speakingSeconds).toBe(190);
    expect(readableDuration(45)).toBe('45 s');
    expect(readableDuration(190)).toBe('3 min 10 s');
    expect(readableDuration(725)).toBe('12 min');
    expect(readableDuration(3900)).toBe('1 h 5 min');
    expect(readableDuration(0)).toBe('0 s');
  });
});

describe('the document writers', () => {
  const blocks = domToBlocks(html(SAMPLE));

  it('writes Word with marks, lists, a table and the picture', async () => {
    const zip = await JSZip.loadAsync(await docToDocx(blocks, 'Trip'));
    const xml = await zip.file('word/document.xml')!.async('string');
    expect(xml).toContain('<w:t xml:space="preserve">water</w:t>');
    expect(xml).toMatch(/<w:b\/>[\s\S]*?water/);
    expect(xml).toMatch(/<w:i\/>[\s\S]*?snacks/);
    expect(xml).toMatch(/<w:strike\/>[\s\S]*?No tent/);
    expect(xml).toContain('<w:tbl>');
    expect(xml).toContain('Rain cover');
    expect(xml).toMatch(/<w:numPr>/);
    expect(Object.keys(zip.files).some((f) => f.startsWith('word/media/'))).toBe(true);
    const rels = await zip.file('word/_rels/document.xml.rels')!.async('string');
    expect(rels).toContain('https://example.com/x');
  });

  it('marks right-to-left paragraphs for Word', async () => {
    const zip = await JSZip.loadAsync(
      await docToDocx(
        [{ kind: 'paragraph', runs: [{ text: 'مرحبا بالعالم' }] }],
        'Arabic',
      ),
    );
    const xml = await zip.file('word/document.xml')!.async('string');
    expect(xml).toContain('<w:bidi/>');
    expect(xml).toContain('<w:rtl/>');
  });

  it('writes a PDF with the text and the picture', async () => {
    const { bytes, warnings } = await docToPdf(blocks, 'Trip');
    expect(warnings).toEqual([]);
    const { readPdf } = await import('@/lib/registry/converters/_pdfread');
    const { lines } = await readPdf(new File([bytes as BlobPart], 'trip.pdf'));
    const text = lines.map((l) => l.text).join('\n');
    expect(text).toContain('Trip plan');
    expect(text).toContain('Rain cover');
    expect(text).toMatch(/Lake/);
    expect(new TextDecoder('latin1').decode(bytes)).toContain('/Subtype /Image');
  });

  it('refuses an empty document', async () => {
    await expect(docToDocx([], 'Empty')).rejects.toThrow('The document is empty');
    await expect(docToPdf([], 'Empty')).rejects.toThrow('The document is empty');
  });
});

describe('the v3 review fixes: the document model', () => {
  it('keeps a picture whose address carries markup out, and escapes what it writes', () => {
    const hostile = `<img src='${PNG}" onerror="alert(1)' width="2" height="1">`;
    const blocks = domToBlocks(html(`<p>a</p>${hostile}`));
    expect(blocks.some((b) => b.kind === 'image')).toBe(false);
    const out = blocksToHtml([
      { kind: 'image', src: `${PNG}" onerror="x`, width: 2, height: 1, alt: '' },
    ]);
    expect(out).not.toContain('" onerror');
  });

  it('does not make a Google Docs paste bold', () => {
    const blocks = domToBlocks(
      html(
        '<b style="font-weight:normal" id="docs-internal-guid-1"><p><span style="font-weight:400">plain</span></p></b>',
      ),
    );
    const runs = blocks.flatMap((b) => ('runs' in b ? b.runs : []));
    expect(runs.map((r) => r.text).join('')).toBe('plain');
    expect(runs.some((r) => r.bold)).toBe(false);
  });

  it('keeps paragraphs apart inside a quote and a table cell', () => {
    const [quote] = domToBlocks(
      html('<blockquote><p>first</p><p>second</p></blockquote>'),
    );
    expect(quote?.kind === 'quote' && quote.runs.map((r) => r.text).join('')).toBe(
      'first\nsecond',
    );
    const [table] = domToBlocks(
      html('<table><tr><td><p>one</p><p>two</p></td></tr></table>'),
    );
    expect(
      table?.kind === 'table' && table.rows[0]![0]!.map((r) => r.text).join(''),
    ).toBe('one\ntwo');
  });

  it('lifts a picture out of a list, heading, quote and cell rather than dropping it', () => {
    const img = `<img src="${PNG}" width="2" height="1">`;
    for (const markup of [
      `<ul><li>x${img}</li></ul>`,
      `<h2>x${img}</h2>`,
      `<blockquote>x${img}</blockquote>`,
      `<table><tr><td>x${img}</td></tr></table>`,
    ]) {
      const blocks = domToBlocks(html(markup));
      expect(blocks.map((b) => b.kind)).toContain('image');
    }
  });

  it('writes Markdown that reads back as written', () => {
    const { markdown } = blocksToMarkdown([
      {
        kind: 'paragraph',
        runs: [
          { text: 'a', bold: true },
          { text: 'b', bold: true, italic: true },
        ],
      },
      { kind: 'paragraph', runs: [{ text: '- not a list' }] },
      { kind: 'paragraph', runs: [{ text: '1. not a list either' }] },
      { kind: 'table', rows: [[[{ text: 'a|b', code: true }]], [[{ text: 'x' }]]] },
      { kind: 'paragraph', runs: [{ text: 'use `tick`', code: true }] },
    ]);
    expect(markdown).not.toContain('*****');
    expect(markdown).toContain('\\- not a list');
    expect(markdown).toContain('1\\. not a list either');
    expect(markdown).toContain('`a\\|b`');
    expect(markdown).toContain('`` use `tick` ``');
  });

  it('names a GIF the PDF leaves out', async () => {
    const gif =
      'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    const { warnings } = await docToPdf(
      [
        { kind: 'paragraph', runs: [{ text: 'hello' }] },
        { kind: 'image', src: gif, width: 1, height: 1, alt: '' },
      ],
      'gif',
    );
    expect(warnings.some((w) => /GIF/.test(w.message))).toBe(true);
  });
});

describe('the v3 review fixes: the word counter', () => {
  it('counts a Windows line end as one character', () => {
    const unix = textStats('one two\nthree');
    const windows = textStats('one two\r\nthree');
    expect(windows.characters).toBe(unix.characters);
    expect(windows.charactersNoSpaces).toBe(unix.charactersNoSpaces);
  });

  it('keeps the words of an HTML file apart', () => {
    const doc = new DOMParser().parseFromString(
      '<p>One</p><p>Two</p><script>var x</script><ul><li>three</li><li>four</li></ul>',
      'text/html',
    );
    const text = htmlToText(doc);
    const stats = textStats(text);
    expect(stats.words).toBe(4);
    expect(stats.paragraphs).toBe(4);
    expect(text).not.toContain('var');
  });
});
