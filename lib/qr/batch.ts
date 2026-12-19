/** QR Studio's batch maker: a list of lines as codes to make, and their file names. */

import { normaliseUrl } from './content';

/** The most codes one ZIP holds; more would take minutes and fill a phone's memory. */
export const MAX_BATCH = 1000;

/** Splits a CSV line on its separators, keeping quoted ones. */
function csvCells(line: string, separators: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell.trim() === '') quoted = true;
    else if (separators.includes(c)) {
      cells.push(cell);
      cell = '';
    } else cell += c;
  }
  cells.push(cell);
  return cells.map((x) => x.trim());
}

const HEADER = /^(url|link|text|content|data)$/i;

/**
 * A list's lines as codes to make: what goes in each, and what to call its file.
 *
 * A tab always starts the name column (a pasted spreadsheet). A comma does in
 * a CSV file, after a header row, or when each line is a link; in a typed list
 * of text, "Hello, world" is one code, not the text "Hello" in a file called
 * world. A semicolon only separates in a CSV file whose header uses it, so a
 * Wi-Fi line keeps its semicolons.
 */
export function batchRows(
  list: string,
  asLinks: boolean,
  fromCsv = false,
): { text: string; name: string }[] {
  const lines = list.split(/\r?\n/).filter((line) => line.trim());
  const first = lines[0] ?? '';
  const headed = HEADER.test(first.split(/[,;\t]/)[0]!.trim());
  const separators =
    '\t' +
    (fromCsv || headed || asLinks ? ',' : '') +
    ((fromCsv || headed) && /^[^,]*;/.test(first) ? ';' : '');
  const rows = lines
    .map((line) => csvCells(line, separators))
    .filter((cells) => cells[0]);
  // A header row such as "url,name" is skipped.
  if (rows[0] && HEADER.test(rows[0][0]!)) rows.shift();
  // Names are kept apart without regard to case: a ZIP opened on Windows or a
  // Mac would put "Menu.png" and "menu.png" in the same place.
  const used = new Set<string>();
  return rows.map((cells, i) => {
    const text = asLinks ? normaliseUrl(cells[0]!) : cells[0]!;
    const base =
      (cells[1] || (asLinks ? text.replace(/^[a-z]+:\/\//i, '') : text))
        .replace(/[^\p{L}\p{N}._-]+/gu, '-')
        .replace(/^[-.]+|[-.]+$/g, '')
        .slice(0, 60) || `code-${i + 1}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base}-${n}`;
    used.add(name.toLowerCase());
    return { text, name };
  });
}
