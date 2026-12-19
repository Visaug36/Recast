/**
 * The document editor's writers: the model as a Word file and as a PDF, with
 * bold, italic, lists, tables and pictures kept. Run in the conversion worker,
 * where `docx` and pdfmake already live for the converters.
 */

import { fail } from '@/lib/registry/shared';
import type { Warning } from '@/lib/registry/types';
import { pdfDocument, renderPdf } from '@/lib/registry/converters/_pdf';
import { dataUrlBytes, isRtl, plain, type DocBlock, type Run } from './doc';

/** Word's page is about 6.3 inches of text wide: pictures are fitted to it. */
const DOCX_MAX_WIDTH = 600;
/** A4 with Recast's margins leaves 483 points across. */
const PDF_MAX_WIDTH = 483;

function fitted(width: number, height: number, max: number) {
  const scale = Math.min(1, max / width);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

export async function docToDocx(
  blocks: readonly DocBlock[],
  title: string,
): Promise<ArrayBuffer> {
  const {
    Document,
    Packer,
    Paragraph,
    HeadingLevel,
    TextRun,
    ExternalHyperlink,
    ImageRun,
    Table,
    TableRow,
    TableCell,
    WidthType,
    AlignmentType,
  } = await import('docx');

  const HEADINGS = [
    HeadingLevel.HEADING_1,
    HeadingLevel.HEADING_2,
    HeadingLevel.HEADING_3,
  ];

  type Child = InstanceType<typeof TextRun> | InstanceType<typeof ExternalHyperlink>;
  const textRuns = (runs: readonly Run[], extra: { bold?: boolean } = {}): Child[] =>
    runs.flatMap((r): Child[] => {
      const lines = r.text.split('\n');
      const make = () =>
        lines.map(
          (line, i) =>
            new TextRun({
              text: line,
              break: i > 0 ? 1 : undefined,
              bold: r.bold || extra.bold,
              italics: r.italic,
              underline: r.underline || r.link ? {} : undefined,
              strike: r.strike,
              font: r.code ? 'Consolas' : undefined,
              color: r.link ? '1F4FB8' : undefined,
              rightToLeft: isRtl(line) || undefined,
            }),
        );
      return r.link
        ? [new ExternalHyperlink({ link: r.link, children: make() })]
        : make();
    });

  const para = (runs: readonly Run[], options: Record<string, unknown> = {}) =>
    new Paragraph({
      children: textRuns(runs),
      bidirectional: isRtl(plain(runs)) || undefined,
      ...options,
    });

  const children: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = [];
  let lists = 0;

  for (const block of blocks) {
    switch (block.kind) {
      case 'heading':
        children.push(para(block.runs, { heading: HEADINGS[block.level - 1] }));
        break;
      case 'paragraph':
        children.push(para(block.runs));
        break;
      case 'quote':
        children.push(
          new Paragraph({
            children: textRuns(block.runs.map((r) => ({ ...r, italic: true }))),
            indent: { left: 480 },
            bidirectional: isRtl(plain(block.runs)) || undefined,
          }),
        );
        break;
      case 'list': {
        // Each numbered list counts from 1: its own instance of the numbering.
        const instance = ++lists;
        for (const item of block.items) {
          children.push(
            para(
              item.runs,
              block.ordered
                ? {
                    numbering: {
                      reference: 'recast-ordered',
                      level: item.depth,
                      instance,
                    },
                  }
                : { bullet: { level: item.depth } },
            ),
          );
        }
        break;
      }
      case 'table': {
        const width = Math.max(...block.rows.map((r) => r.length));
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: block.rows.map(
              (row, i) =>
                new TableRow({
                  tableHeader: i === 0,
                  children: Array.from(
                    { length: width },
                    (_, c) =>
                      new TableCell({
                        children: [
                          new Paragraph({
                            children: textRuns(row[c] ?? [], { bold: i === 0 }),
                            bidirectional: isRtl(plain(row[c] ?? [])) || undefined,
                          }),
                        ],
                      }),
                  ),
                }),
            ),
          }),
        );
        // Word joins two tables that touch.
        children.push(new Paragraph({ text: '' }));
        break;
      }
      case 'image': {
        const { bytes, type } = dataUrlBytes(block.src);
        const size = fitted(block.width, block.height, DOCX_MAX_WIDTH);
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new ImageRun({
                type,
                data: bytes,
                transformation: size,
                altText: block.alt
                  ? { name: block.alt, description: block.alt, title: block.alt }
                  : undefined,
              }),
            ],
          }),
        );
        break;
      }
      case 'rule':
        children.push(
          new Paragraph({
            text: '',
            border: { bottom: { style: 'single', size: 6, color: 'CCCCCC' } },
          }),
        );
        break;
    }
  }

  if (children.length === 0) fail('The document is empty. Type something first.');

  const doc = new Document({
    title,
    numbering: {
      config: [
        {
          reference: 'recast-ordered',
          levels: Array.from({ length: 4 }, (_, level) => ({
            level,
            format: 'decimal' as const,
            text: `%${level + 1}.`,
            alignment: 'left' as const,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
          })),
        },
      ],
    },
    sections: [{ children }],
  });
  return Packer.toArrayBuffer(doc);
}

function pdfRuns(runs: readonly Run[], extra: Record<string, unknown> = {}) {
  return runs.map((r) => ({
    text: r.text,
    bold: r.bold || undefined,
    italics: r.italic || undefined,
    decoration:
      r.underline || r.link ? 'underline' : r.strike ? 'lineThrough' : undefined,
    color: r.link ? '#1f4fb8' : r.code ? '#444444' : undefined,
    link: r.link,
    background: r.code ? '#f1f1f1' : undefined,
    ...extra,
  }));
}

export async function docToPdf(
  blocks: readonly DocBlock[],
  title: string,
): Promise<{ bytes: Uint8Array; warnings: Warning[] }> {
  const content: Record<string, unknown>[] = [];
  let gifs = 0;
  for (const block of blocks) {
    switch (block.kind) {
      case 'heading':
        content.push({ text: pdfRuns(block.runs), style: `h${block.level}` });
        break;
      case 'paragraph':
        content.push({ text: pdfRuns(block.runs), margin: [0, 0, 0, 8] });
        break;
      case 'quote':
        content.push({ text: pdfRuns(block.runs), style: 'quote' });
        break;
      case 'list': {
        const counters: number[] = [];
        for (const item of block.items) {
          counters.length = item.depth + 1;
          counters[item.depth] = (counters[item.depth] ?? 0) + 1;
          const marker = block.ordered ? `${counters[item.depth]}.` : '•';
          content.push({
            text: [{ text: `${marker}\u00a0\u00a0` }, ...pdfRuns(item.runs)],
            margin: [14 + item.depth * 16, 0, 0, 3],
          });
        }
        content.push({ text: '', margin: [0, 0, 0, 5] });
        break;
      }
      case 'table': {
        const width = Math.max(...block.rows.map((r) => r.length));
        content.push({
          table: {
            headerRows: 1,
            widths: Array.from({ length: width }, () => '*'),
            body: block.rows.map((row, i) =>
              Array.from({ length: width }, (_, c) => ({
                text: pdfRuns(row[c] ?? [], i === 0 ? { bold: true } : {}),
                style: i === 0 ? 'th' : 'td',
              })),
            ),
          },
          layout: 'lightHorizontalLines',
          margin: [0, 4, 0, 10],
        });
        break;
      }
      case 'image': {
        // pdfmake draws PNG and JPEG; a GIF is drawn from its first frame by the editor.
        // A GIF can still arrive from an opened or pasted HTML file; it is
        // named rather than left out in silence.
        if (block.src.startsWith('data:image/gif')) {
          gifs++;
          break;
        }
        const size = fitted(block.width, block.height, PDF_MAX_WIDTH);
        content.push({
          image: block.src,
          ...size,
          alignment: 'center',
          margin: [0, 4, 0, 10],
        });
        break;
      }
      case 'rule':
        content.push({
          canvas: [
            {
              type: 'line',
              x1: 0,
              y1: 4,
              x2: 483,
              y2: 4,
              lineWidth: 0.5,
              lineColor: '#cccccc',
            },
          ],
          margin: [0, 6, 0, 10],
        });
        break;
    }
  }
  if (content.length === 0) fail('The document is empty. Type something first.');
  const out = await renderPdf(pdfDocument(content, { info: { title } }));
  if (gifs === 0) return out;
  return {
    ...out,
    warnings: [
      ...out.warnings,
      {
        severity: 'lost',
        message:
          gifs === 1
            ? 'One GIF picture was left out: PDF output takes PNG and JPEG pictures.'
            : `${gifs} GIF pictures were left out: PDF output takes PNG and JPEG pictures.`,
      },
    ],
  };
}
