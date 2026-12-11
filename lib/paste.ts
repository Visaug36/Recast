import { useEffect, useRef } from 'react';

/**
 * Files pasted with Ctrl or Cmd with V: a screenshot, a copied picture, or a
 * file copied in the file manager where the browser passes it on.
 *
 * A paste into a text box is left alone, so typing a signature or editing the
 * read text still pastes text as usual.
 */
export function pastedFiles(event: ClipboardEvent): File[] {
  if (isEditable(event.target)) return [];
  const data = event.clipboardData;
  if (!data) return [];
  const files = Array.from(data.files ?? []);
  if (files.length > 0) return files.map(named);
  // Some browsers list a pasted picture only among the items.
  return Array.from(data.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null)
    .map(named);
}

function isEditable(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== 'function') return false;
  const element = target as HTMLElement;
  if (element.isContentEditable) return true;
  return (
    element.closest(
      'input, textarea, select, [contenteditable=""], [contenteditable="true"]',
    ) !== null
  );
}

let count = 0;

/**
 * A screenshot comes in called "image.png", or with no name at all. Two of
 * them in one batch would be two files of the same name, so each gets its own.
 */
function named(file: File): File {
  if (file.name && file.name !== 'image.png') return file;
  count += 1;
  const extension = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
  return new File([file], `Pasted ${count}.${extension}`, {
    type: file.type,
    lastModified: file.lastModified,
  });
}

/** Adds pasted files to a tool, for as long as its page is open. */
export function usePastedFiles(add: (files: File[]) => unknown): void {
  const latest = useRef(add);
  useEffect(() => {
    latest.current = add;
  });
  useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      const files = pastedFiles(event);
      if (files.length === 0) return;
      event.preventDefault();
      void latest.current(files);
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);
}
