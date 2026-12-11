'use client';

import { applyUpdate } from '@/lib/pwa/client';
import { usePwa } from './usePwa';

/**
 * Says a new version is ready, and loads it only when asked.
 *
 * Reloading by itself would throw away whatever is half-done in the tab, a
 * stack of scanned pages or a list of conversions, so the old version keeps
 * running until the person presses Reload.
 */
export default function UpdateNotice() {
  const { updateReady } = usePwa();
  if (!updateReady) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-3 z-30 mx-auto flex max-w-md items-center gap-3 rounded-control border border-separator bg-surface px-4 py-3 shadow-lg sm:bottom-5"
    >
      <p className="flex-1 text-[14.5px]/[20px] text-label">
        A new version of Recast is ready.
      </p>
      <button
        type="button"
        onClick={applyUpdate}
        className="recast-motion h-11 shrink-0 rounded-control bg-plum px-4 text-[14.5px] font-semibold text-on-plum hover:bg-plum-deep"
      >
        Reload
      </button>
    </div>
  );
}
