'use client';

import { useState } from 'react';
import type { GroupStatus } from '@/lib/pwa/sw-core';
import { install, keep } from '@/lib/pwa/client';
import { usePwa } from './usePwa';

const done = (g: GroupStatus) => g.have === g.total;
const mb = (bytes: number) => Math.max(1, Math.round(bytes / 1e6));

/** iPhone and iPad Safari install from the share sheet, never from a prompt. */
function iosSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const apple =
    /iPhone|iPad|iPod/.test(ua) ||
    (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
  return apple && !/CriOS|FxiOS|EdgiOS/.test(ua);
}

/**
 * One line in the footer: whether Recast works offline yet, and the two
 * actions that go with it, installing it and keeping the optional parts.
 *
 * It says what is true right now, counted from the cache, rather than
 * promising offline use the moment the page opens: the first visit still has
 * to download everything once.
 */
export default function OfflineStatus() {
  const pwa = usePwa();
  const [keeping, setKeeping] = useState(false);
  const status = pwa.status;

  let line: string | null = null;
  let extras: { groups: ('ocr' | 'cjk')[]; bytes: number } | null = null;
  if (pwa.supported && status) {
    const core = status.shell.haveBytes + status.engine.haveBytes;
    const coreTotal = status.shell.totalBytes + status.engine.totalBytes;
    if (!done(status.shell) || !done(status.engine)) {
      const percent = Math.min(99, Math.floor((core / Math.max(1, coreTotal)) * 100));
      line = `Getting ready to work offline: ${percent}%`;
    } else if (!done(status.ocr) || !done(status.cjk)) {
      line =
        'Works offline. Text reading and Chinese, Japanese and Korean fonts are kept the first time you use them.';
      const groups = (['ocr', 'cjk'] as const).filter((g) => !done(status[g]));
      extras = {
        groups: [...groups],
        bytes: groups.reduce((n, g) => n + status[g].totalBytes - status[g].haveBytes, 0),
      };
    } else {
      line = 'Works offline, every tool included.';
    }
  }

  const showInstall = pwa.canInstall && !pwa.installed;
  const showIosHint = !pwa.installed && !pwa.canInstall && pwa.supported && iosSafari();
  if (!line && !showInstall) return null;

  const button =
    'recast-motion h-11 rounded-control border border-control px-3.5 text-[14.5px] font-semibold text-label hover:border-plum disabled:opacity-60';

  return (
    <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 pb-4 sm:px-10">
      {line && (
        <p data-testid="offline-status" className="text-[14.5px]/[20px] text-secondary">
          {line}
          {showIosHint &&
            ' To add it to your home screen, tap Share, then Add to Home Screen.'}
        </p>
      )}
      {extras && (
        <button
          type="button"
          className={button}
          disabled={keeping}
          onClick={() => {
            setKeeping(true);
            void keep(extras.groups).finally(() => setKeeping(false));
          }}
        >
          {keeping ? 'Keeping them…' : `Keep them now, ${mb(extras.bytes)} MB`}
        </button>
      )}
      {showInstall && (
        <button type="button" className={button} onClick={() => void install()}>
          Install Recast
        </button>
      )}
    </div>
  );
}
