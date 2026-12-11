import { useEffect } from 'react';

/**
 * Files on their way from one page to another, waiting to be picked up.
 *
 * Photos dropped on the home page go to Images to PDF this way, and files
 * opened with Recast or shared to it go from the open page to whichever tool
 * the person picks.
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

/**
 * Gives a tool's page whatever was handed to it, once, when the page opens.
 * The first look empties the tray, so React's second run in development finds
 * nothing and nothing is added twice.
 */
export function useHandOff(add: (files: File[]) => unknown): void {
  useEffect(() => {
    const handed = takeHandOff();
    if (handed.length > 0) void add(handed);
    // Once, on arrival: `add` is a new function every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
