/**
 * Whether the annotator holds marks that have not been saved, for the screen
 * around it: replacing the PDF unmounts the annotator and its marks with it.
 */
let pending = false;

export function setUnsavedMarks(value: boolean): void {
  pending = value;
}

export function hasUnsavedMarks(): boolean {
  return pending;
}

/** Asks before marks are thrown away; true when it is fine to go on. */
export function mayDiscardMarks(confirm: (message: string) => boolean): boolean {
  if (!pending) return true;
  const ok = confirm(
    'The marks you added to this PDF are not saved yet. Open another PDF and lose them?',
  );
  if (ok) pending = false;
  return ok;
}
