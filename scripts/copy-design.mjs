/**
 * Publishes the design boards in docs/design beside the site, at /design/, so
 * an options board can be opened from GitHub Pages as well as from the repo.
 * They are self-contained HTML; the service worker leaves them out.
 */
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'docs', 'design');
const to = join(root, 'out', 'design');
mkdirSync(to, { recursive: true });
for (const name of readdirSync(from).filter((n) => n.endsWith('.html'))) {
  copyFileSync(join(from, name), join(to, name));
  console.log(`design/${name}`);
}
