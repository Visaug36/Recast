'use client';

import { useEffect, useSyncExternalStore } from 'react';
import {
  serverSnapshot,
  snapshot,
  start,
  subscribe,
  type PwaState,
} from '@/lib/pwa/client';

/** The service worker's state, starting it the first time anything asks. */
export function usePwa(): PwaState {
  useEffect(() => start(), []);
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
