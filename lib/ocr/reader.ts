import type { OcrPage, OcrParagraph, PixelBox } from './types';

/**
 * Tesseract, driven directly.
 *
 * tesseract.js wraps this same WebAssembly build in a worker of its own and,
 * left to its defaults, fetches the build and the English model from a CDN.
 * Recast already reads files inside a worker, so it loads the build there and
 * talks to it through these few calls: the model is written into the build's
 * own file system, a picture is handed over as PNG or JPEG bytes, and the
 * words come back as JSON with their boxes and confidence.
 */

/** The part of the Emscripten module this file uses. */
export interface TessModule {
  FS: {
    writeFile(path: string, data: Uint8Array | string): void;
    unlink(path: string): void;
  };
  TessBaseAPI: new () => TessApi;
}

interface TessApi {
  Init(datapath: null, language: string, oem: number): number;
  SetVariable(name: string, value: string): boolean;
  SetImageFile(exifOrientation: number, angle: number): number;
  Recognize(monitor: null): number;
  GetUTF8Text(): string;
  GetJSONText(): string;
  MeanTextConf(): number;
  Clear(): void;
  End(): void;
}

/** Builds the module; `progress` hears Tesseract's own percentage per page. */
export type CoreFactory = (options: {
  TesseractProgress?: (percent: number) => void;
  print?: (line: string) => void;
  printErr?: (line: string) => void;
}) => Promise<TessModule>;

/** The LSTM engine; the legacy one is not in the build Recast serves. */
const OEM_LSTM = 1;
/** Fully automatic page layout, the same default tesseract.js uses. */
const PSM_AUTO = '3';

export interface Reader {
  /** Reads one picture: PNG or JPEG bytes, already upright. */
  read(picture: Uint8Array, width: number, height: number): OcrPage;
  close(): void;
}

/**
 * Starts Tesseract with the English model. `onPercent` hears how far it is
 * through the page it is reading, so a slow page still reports progress.
 */
export async function openReader(
  factory: CoreFactory,
  model: Uint8Array,
  onPercent?: (percent: number) => void,
): Promise<Reader> {
  const core = await factory({
    TesseractProgress: (percent) => onPercent?.(percent),
    // Tesseract talks to itself on the console ("Estimating resolution as
    // 401"); failures come back as return codes, checked below.
    print: () => {},
    printErr: () => {},
  });
  core.FS.writeFile('eng.traineddata', model);
  const api = new core.TessBaseAPI();
  if (api.Init(null, 'eng', OEM_LSTM) !== 0) {
    throw new Error('Tesseract could not load the English model.');
  }
  api.SetVariable('tessedit_pageseg_mode', PSM_AUTO);

  return {
    read(picture, width, height) {
      core.FS.writeFile('/input', picture);
      try {
        if (api.SetImageFile(1, 0) === 1) {
          throw new Error('Tesseract could not read the picture.');
        }
        api.Recognize(null);
        const text = api.GetUTF8Text();
        const paragraphs = paragraphsOf(api.GetJSONText());
        const words = paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words));
        return {
          width,
          height,
          text: tidy(text),
          paragraphs,
          confidence: words.length === 0 ? 0 : api.MeanTextConf(),
        };
      } finally {
        api.Clear();
        core.FS.unlink('/input');
      }
    },
    close() {
      api.End();
    },
  };
}

interface JsonWord {
  text?: string;
  confidence?: number;
  bbox?: PixelBox;
}

interface JsonLine {
  words?: JsonWord[];
  bbox?: PixelBox;
  baseline?: PixelBox;
}

interface JsonBlock {
  paragraphs?: { lines?: JsonLine[] }[];
}

/** Tesseract's JSON, cut down to words with their boxes. */
export function paragraphsOf(json: string): OcrParagraph[] {
  let blocks: JsonBlock[] = [];
  try {
    blocks = (JSON.parse(json) as { blocks?: JsonBlock[] }).blocks ?? [];
  } catch {
    return [];
  }
  const out: OcrParagraph[] = [];
  for (const block of blocks) {
    for (const paragraph of block.paragraphs ?? []) {
      const lines = (paragraph.lines ?? [])
        .map((line) => ({
          words: (line.words ?? [])
            .filter((w) => w.bbox && (w.text ?? '').trim() !== '')
            .map((w) => ({
              text: w.text!.trim(),
              box: w.bbox!,
              confidence: Math.max(0, Math.min(100, w.confidence ?? 0)),
            })),
          ...(line.bbox ? { box: line.bbox } : {}),
          ...(line.baseline ? { baseline: line.baseline } : {}),
        }))
        .filter((line) => line.words.length > 0);
      if (lines.length > 0) out.push({ lines });
    }
  }
  return out;
}

/** Trailing spaces off every line, and no run of more than one blank line. */
function tidy(text: string): string {
  return text
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
