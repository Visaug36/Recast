/**
 * The last few tools someone opened, kept in this browser only.
 *
 * localStorage can throw (Safari private windows, storage turned off, a full
 * quota) and can hold anything another version wrote. Every read and write is
 * inside try/catch, and anything that does not parse as a list of known shapes
 * reads as nothing, so a broken store costs the chips and never the page.
 */

export interface RecentTool {
  /** Stable id, such as `images-to-pdf` or `docx-pdf`. */
  id: string;
  name: string;
  href: string;
}

const KEY = 'recast:recent';
export const RECENT_LIMIT = 3;

function storage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

function isTool(value: unknown): value is RecentTool {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    typeof v.href === 'string' &&
    // Only ever a path inside this site, so a tampered store cannot turn a
    // chip into a link elsewhere.
    v.href.startsWith('/') &&
    !v.href.startsWith('//')
  );
}

/** The stored text as it is, or '' when there is none or storage refuses. */
export function recentRaw(): string {
  try {
    return storage()?.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

export function parseRecent(raw: string): RecentTool[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isTool).slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

export function readRecent(): RecentTool[] {
  return parseRecent(recentRaw());
}

/** Puts a tool first, dropping any earlier visit to it. */
export function remember(tool: RecentTool): void {
  try {
    const next = [tool, ...readRecent().filter((t) => t.id !== tool.id)].slice(
      0,
      RECENT_LIMIT,
    );
    storage()?.setItem(KEY, JSON.stringify(next));
  } catch {
    // Nothing to do: recent tools are a convenience, not state.
  }
}
