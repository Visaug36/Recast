import { PDFDict, PDFName, type PDFDocument } from 'pdf-lib';
import type { Warning } from '@/lib/registry/types';
import { note } from '@/lib/registry/shared';
import type { MetaFields } from './types';

const iso = (date: Date | undefined) =>
  date && !Number.isNaN(date.getTime()) ? date.toISOString() : '';

export function readMetadata(doc: PDFDocument): MetaFields {
  const safe = <T>(read: () => T | undefined) => {
    try {
      return read();
    } catch {
      return undefined;
    }
  };
  return {
    title: safe(() => doc.getTitle()) ?? '',
    author: safe(() => doc.getAuthor()) ?? '',
    subject: safe(() => doc.getSubject()) ?? '',
    keywords: safe(() => doc.getKeywords()) ?? '',
    creator: safe(() => doc.getCreator()) ?? '',
    producer: safe(() => doc.getProducer()) ?? '',
    created: iso(safe(() => doc.getCreationDate())),
    modified: iso(safe(() => doc.getModificationDate())),
  };
}

const INFO_KEYS: Record<keyof MetaFields, string> = {
  title: 'Title',
  author: 'Author',
  subject: 'Subject',
  keywords: 'Keywords',
  creator: 'Creator',
  producer: 'Producer',
  created: 'CreationDate',
  modified: 'ModDate',
};

/** The document's details dictionary, made if the file has none. */
function infoDict(doc: PDFDocument): PDFDict {
  const ref = doc.context.trailerInfo.Info;
  const existing = ref ? doc.context.lookupMaybe(ref, PDFDict) : undefined;
  if (existing) return existing;
  const dict = doc.context.obj({});
  doc.context.trailerInfo.Info = doc.context.register(dict);
  return dict;
}

/** Drops the XML (XMP) copy of the details, saying whether there was one. */
function dropXmp(doc: PDFDocument): boolean {
  const had = doc.catalog.has(PDFName.of('Metadata'));
  doc.catalog.delete(PDFName.of('Metadata'));
  return had;
}

/**
 * Writes the fields as typed. An empty field is removed rather than written
 * empty, so "strip the author" really leaves no author.
 */
export function writeMetadata(doc: PDFDocument, fields: MetaFields): Warning[] {
  const info = infoDict(doc);
  for (const key of Object.keys(INFO_KEYS) as (keyof MetaFields)[]) {
    const value = fields[key].trim();
    if (value === '') {
      info.delete(PDFName.of(INFO_KEYS[key]));
      continue;
    }
    switch (key) {
      case 'title':
        doc.setTitle(value);
        break;
      case 'author':
        doc.setAuthor(value);
        break;
      case 'subject':
        doc.setSubject(value);
        break;
      case 'keywords':
        doc.setKeywords(value.split(/\s*,\s*/).filter(Boolean));
        break;
      case 'creator':
        doc.setCreator(value);
        break;
      case 'producer':
        doc.setProducer(value);
        break;
      case 'created':
      case 'modified': {
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) break;
        if (key === 'created') doc.setCreationDate(date);
        else doc.setModificationDate(date);
        break;
      }
    }
  }
  // A second copy of the same facts in XMP would now disagree with these.
  return dropXmp(doc)
    ? [
        note(
          'The file also kept these details in a second, XML form, which would no longer match. Recast removed that copy.',
        ),
      ]
    : [];
}

/**
 * Removes what a PDF says about who made it and how: the document details,
 * the XML copy of them, and the private data editing programs leave behind.
 */
export function stripMetadata(doc: PDFDocument): Warning[] {
  const info = infoDict(doc);
  for (const key of info.keys()) info.delete(key);
  doc.context.trailerInfo.Info = undefined;
  dropXmp(doc);
  doc.catalog.delete(PDFName.of('PieceInfo'));
  for (const page of doc.getPages()) {
    page.node.delete(PDFName.of('PieceInfo'));
    page.node.delete(PDFName.of('Metadata'));
  }
  // Pictures can carry their own XMP, with the camera or the editor in it.
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    const dict = object instanceof PDFDict ? object : (object as { dict?: PDFDict }).dict;
    if (
      dict instanceof PDFDict &&
      dict.get(PDFName.of('Subtype')) === PDFName.of('Image')
    ) {
      dict.delete(PDFName.of('Metadata'));
    }
  }
  return [
    note(
      'Recast removed the title, author, dates and the programs that made the file. Text and pictures on the pages are unchanged, so check them for anything personal too.',
    ),
  ];
}
