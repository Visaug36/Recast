import { FORMAT_LABEL } from '@/lib/registry';
import type { TileKind } from '@/components/FormatIcon';
import { WORKSPACES, hrefOf, pairsFrom } from '@/lib/workspaces';

/** One thing the palette can open. */
export interface PaletteItem {
  id: string;
  name: string;
  /** A second line, such as which workspace a conversion lives in. */
  hint: string;
  href: string;
  icon: TileKind;
  /** Extra words that should find it, such as file extensions. */
  keywords: string;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Everything the palette lists, built from the workspaces and the registry.
 *
 * Only what exists: each workspace, each tool, and each declared pair. A pair
 * opens its workspace with that target already chosen.
 */
export function paletteItems(): PaletteItem[] {
  const items: PaletteItem[] = [];
  for (const ws of WORKSPACES) {
    items.push({
      id: `ws-${ws.id}`,
      name: `${ws.name} workspace`,
      hint: 'Workspace',
      href: hrefOf(ws),
      icon: ws.icon,
      keywords: ws.formats.join(' '),
    });
    for (const tool of ws.tools) {
      // A tool in two workspaces is listed once, under the first.
      if (items.some((item) => item.id === tool.id)) continue;
      items.push({
        id: tool.id,
        name: tool.name,
        hint: ws.name,
        href: tool.href,
        icon: tool.icon,
        keywords: tool.keywords,
      });
    }
    for (const { from, to } of pairsFrom(ws)) {
      items.push({
        id: `${from}-${to}`,
        name: `${capital(FORMAT_LABEL[from])} to ${FORMAT_LABEL[to]}`,
        hint: ws.name,
        href: `${hrefOf(ws)}?to=${to}`,
        icon: from,
        keywords: `${from} ${to} .${from} .${to}`,
      });
    }
  }
  return items;
}

/**
 * Filters by every word typed, in any order, against the name and keywords.
 * "pdf word" finds "Word to PDF"; an empty query keeps everything.
 */
export function search(items: readonly PaletteItem[], query: string): PaletteItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...items];
  return items.filter((item) => {
    const hay = `${item.name} ${item.keywords} ${item.hint}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
