'use client';

import {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
  type ComponentType,
} from 'react';

type Palette = ComponentType<{ onClose: () => void }>;

const noSubscription = () => () => {};

/**
 * "Find a tool", and Ctrl K or Cmd K from anywhere.
 *
 * The palette itself is a separate chunk, fetched from this site the first time
 * it is opened. Until then the page carries only this button.
 */
export default function PaletteButton() {
  const [Palette, setPalette] = useState<Palette | null>(null);
  const [open, setOpen] = useState(false);
  const mac = useSyncExternalStore(
    noSubscription,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );

  const show = useCallback(() => {
    setOpen(true);
    if (!Palette) {
      void import('@/components/CommandPalette').then((m) => setPalette(() => m.default));
    }
  }, [Palette]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        show();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [show]);

  return (
    <>
      <button
        type="button"
        onClick={show}
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        className="recast-motion flex h-11 items-center gap-2.5 rounded-control border border-control bg-surface px-3 text-[14.5px] text-secondary hover:border-plum"
      >
        <SearchMark />
        <span className="hidden sm:inline">Find a tool</span>
        <span className="sr-only sm:hidden">Find a tool</span>
        <kbd className="hidden rounded-chip border border-separator px-1.5 font-mono text-[12px] text-tertiary sm:inline">
          {mac ? '⌘ K' : 'Ctrl K'}
        </kbd>
      </button>
      {open && Palette && <Palette onClose={() => setOpen(false)} />}
    </>
  );
}

function SearchMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m15.5 15.5 5 5" />
      </g>
    </svg>
  );
}
