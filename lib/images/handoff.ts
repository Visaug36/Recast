/**
 * Photos dropped somewhere other than Images to PDF, waiting to be picked up.
 *
 * Module state rather than storage: a `File` cannot be serialised, and these
 * should not outlive the tab. Navigation between pages is client-side, so the
 * module survives it; a full reload loses the hand-off, which is the same as
 * every other file in the tab.
 */
let pending: File[] = [];

export function handOff(files: readonly File[]): void {
  pending = [...pending, ...files];
}

/** Returns what was handed off and empties the tray. */
export function takeHandOff(): File[] {
  const taken = pending;
  pending = [];
  return taken;
}
