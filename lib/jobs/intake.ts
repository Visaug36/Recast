import { detectFormat, settleArchive } from '@/lib/files/detect';
import { detectImage } from '@/lib/images/detect';
import { FORMATS, targetsFor, type Format } from '@/lib/registry';
import { MAX_BYTES } from '@/lib/registry/shared';
import { detectArchive } from './runner';
import type { NewJob } from './store';

/**
 * What Recast can read, listed from the registry.
 *
 * Never a hand-written list: the sentence once named eight formats while the
 * registry declared fourteen, and somebody whose `.odt` failed detection was
 * told Recast could not read ODT, which it can.
 */
export function readableFormats(): string {
  const names = FORMATS.map((f) => `.${f}`);
  return `It reads ${names.slice(0, -1).join(', ')} and ${names.at(-1)}, and photos for Images to PDF.`;
}

export interface Intake {
  /** One sentence per file that could not be queued, ready to show. */
  problems: string[];
  /** Photos, which go to Images to PDF rather than into the queue. */
  images: File[];
}

/**
 * Sorts dropped or chosen files into the queue.
 *
 * Shared by the home page and every workspace, so a file is judged the same
 * way wherever it lands. `prefer` is the target a workspace has chosen; a file
 * that can become it starts there, and any other file starts at its first
 * target as it would on the home page.
 */
export async function intake(
  files: readonly File[],
  addJob: (job: NewJob) => string,
  prefer?: Format,
): Promise<Intake> {
  const problems: string[] = [];
  const images: File[] = [];

  for (const file of files) {
    if (file.size === 0) {
      problems.push(`${file.name} is empty.`);
      continue;
    }
    if (file.size > MAX_BYTES) {
      problems.push(
        `${file.name} is ${Math.round(file.size / 1024 / 1024)} MB. Recast works in memory and stops at 100 MB.`,
      );
      continue;
    }

    // A photo is not a document, and no registry pair starts from one. It is
    // read by its bytes, as everything else is, and sent to the tool that
    // takes photos.
    if (await detectImage(file)) {
      images.push(file);
      continue;
    }

    // Reads the leading bytes rather than believing the extension. A ZIP
    // could be any of DOCX/XLSX/PPTX, and only the archive's content-type
    // map can say which, so that question goes to the worker, where the zip
    // library already lives.
    let detection = await detectFormat(file);
    let expandedSize: number | undefined;
    if (detection.needsArchiveCheck) {
      const archive = await detectArchive(file);
      expandedSize = archive.expanded;
      detection = settleArchive(detection.claimed, archive.format);
    }

    if (!detection.format) {
      problems.push(
        detection.reason ?? `Recast cannot read ${file.name}. ${readableFormats()}`,
      );
      continue;
    }

    const targets = targetsFor(detection.format);
    const to = prefer && targets.includes(prefer) ? prefer : targets[0];
    if (!to) {
      problems.push(`Recast can read ${file.name} but has nothing to turn it into yet.`);
      continue;
    }

    addJob({
      file,
      from: detection.format,
      to,
      detectedAs: detection.mismatch ? detection.claimed : undefined,
      expandedSize,
    });
  }

  return { problems, images };
}
