import { EncryptedPDFError, PDFDocument } from 'pdf-lib';
import { fail, readArrayBuffer } from '@/lib/registry/shared';

/** What a tool says when it is handed a PDF it needs a password for. */
export function lockedMessage(name: string): string {
  return `${name} has a password. Open it with Unlock a PDF first, then try again.`;
}

/**
 * Opens a PDF for a tool, or stops with a sentence a person can act on.
 *
 * `updateMetadata: false` keeps pdf-lib from stamping itself as the producer
 * and today as the modified date: a tool that numbers pages has no business
 * rewriting who made the file.
 */
export async function openPdf(file: File): Promise<PDFDocument> {
  const bytes = new Uint8Array(await readArrayBuffer(file));
  let doc: PDFDocument;
  try {
    // Loaded without decrypting so a locked file is recognised as locked,
    // whichever kind of encryption it uses, rather than as a broken one.
    doc = await PDFDocument.load(bytes, {
      updateMetadata: false,
      ignoreEncryption: true,
    });
  } catch (cause) {
    if (cause instanceof EncryptedPDFError) fail(lockedMessage(file.name), cause);
    fail(`Recast could not read ${file.name}. It may be damaged, or not a PDF.`, cause);
  }
  if (doc.isEncrypted) fail(lockedMessage(file.name));
  return doc;
}

/** Saves compactly: object streams pack a PDF's structure tighter. */
export async function savePdf(doc: PDFDocument): Promise<Uint8Array> {
  return doc.save({ useObjectStreams: true });
}

/** `report.pdf` → `report`. */
export function stem(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

export function pdfFile(bytes: Uint8Array, filename: string) {
  return {
    blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }),
    filename,
  };
}
