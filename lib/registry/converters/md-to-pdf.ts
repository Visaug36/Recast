import type { ConversionResult, ProgressFn } from '../types';
import { outputFile, readText } from '../shared';
import { parseMarkdown } from './_md';
import { blocksToPdfContent } from './_blocks-to-pdf';
import { pdfDocument, renderPdf, requireContent } from './_pdf';

export async function convert(
  input: File,
  onProgress?: ProgressFn,
): Promise<ConversionResult> {
  const source = await readText(input);
  const blocks = await parseMarkdown(source);
  const { content, warnings } = blocksToPdfContent(blocks);

  const render = await renderPdf(
    pdfDocument(requireContent(content, 'text')),
    onProgress,
  );
  const notes = [...warnings, ...render.warnings];

  return {
    files: [outputFile(input.name, 'pdf', render.bytes)],
    warnings: notes.length ? notes : undefined,
  };
}
