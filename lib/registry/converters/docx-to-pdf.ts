import type { ConversionResult, ProgressFn } from '../types';
import { outputFile } from '../shared';
import { htmlToBlocks, readDocx } from './_docx';
import { blocksToPdfContent } from './_blocks-to-pdf';
import { pdfDocument, renderPdf, requireContent } from './_pdf';

export async function convert(
  input: File,
  onProgress?: ProgressFn,
): Promise<ConversionResult> {
  const { html, warnings } = await readDocx(input);
  const { blocks, warnings: dropped } = htmlToBlocks(html);
  const { content, warnings: clipping } = blocksToPdfContent(blocks);

  const render = await renderPdf(
    pdfDocument(requireContent(content, 'text')),
    onProgress,
  );
  const notes = [...warnings, ...dropped, ...clipping, ...render.warnings];

  return {
    files: [outputFile(input.name, 'pdf', render.bytes)],
    warnings: notes.length ? notes : undefined,
  };
}
