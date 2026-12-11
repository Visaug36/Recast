/**
 * The page's side of the service worker: register it, notice a new version,
 * keep the engines for offline, and report how much is kept.
 *
 * One small store, read with `useSyncExternalStore`, so the footer line and the
 * new-version notice share it without a provider around the whole app.
 */
import type { Group, Status } from './sw-core';

export interface PwaState {
  /** A service worker controls this page. */
  supported: boolean;
  /** A new version is installed and waiting for the person to reload. */
  updateReady: boolean;
  /** How much of each group is kept, once the worker has said. */
  status: Status | null;
  /** Chrome and Edge's install prompt, held until the button is pressed. */
  canInstall: boolean;
  /** Opened as an installed app. */
  installed: boolean;
}

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const SERVER: PwaState = {
  supported: false,
  updateReady: false,
  status: null,
  canInstall: false,
  installed: false,
};

let state: PwaState = SERVER;
const listeners = new Set<() => void>();
let registration: ServiceWorkerRegistration | null = null;
let installPrompt: InstallPrompt | null = null;
let started = false;

function set(patch: Partial<PwaState>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export const snapshot = () => state;
export const serverSnapshot = () => SERVER;

/** Sends a message to the active worker and waits for its one answer. */
function ask<T>(message: object, timeout = 120_000): Promise<T | null> {
  const active = registration?.active;
  if (!active) return Promise.resolve(null);
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), timeout);
    channel.port1.onmessage = (event) => {
      clearTimeout(timer);
      resolve(event.data as T);
    };
    active.postMessage(message, [channel.port2]);
  });
}

export async function refreshStatus(): Promise<void> {
  const answer = await ask<{ status: Status }>({ type: 'status' }, 10_000);
  if (answer?.status) set({ status: answer.status });
}

/** Keeps the given groups for offline; the status updates when done. */
export async function keep(groups: readonly Group[]): Promise<void> {
  const poll = setInterval(() => void refreshStatus(), 1500);
  try {
    const answer = await ask<{ status?: Status }>({ type: 'warm', groups });
    if (answer?.status) set({ status: answer.status });
  } finally {
    clearInterval(poll);
  }
}

/** Activates the waiting version; the page reloads once it takes over. */
export function applyUpdate(): void {
  registration?.waiting?.postMessage({ type: 'skip-waiting' });
}

export async function install(): Promise<void> {
  if (!installPrompt) return;
  const prompt = installPrompt;
  installPrompt = null;
  set({ canInstall: false });
  await prompt.prompt();
  await prompt.userChoice.catch(() => undefined);
}

/** True when the browser is asking to keep downloads small. */
function savingData(): boolean {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } })
    .connection;
  return connection?.saveData === true;
}

function watchForUpdate(reg: ServiceWorkerRegistration) {
  const waitingNow = () => {
    // The first install has no controller to replace, so nothing to announce.
    if (reg.waiting && navigator.serviceWorker.controller) set({ updateReady: true });
  };
  waitingNow();
  reg.addEventListener('updatefound', () => {
    const incoming = reg.installing;
    incoming?.addEventListener('statechange', () => {
      if (incoming.state === 'installed') waitingNow();
    });
  });
}

/**
 * Starts everything once per tab. Only in a production build: the
 * development server rebuilds on every save, and a worker answering from a
 * cache would hide the change being made.
 */
export function start(): void {
  if (started || typeof window === 'undefined') return;
  started = true;

  const standalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
  set({ installed: standalone });

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event as InstallPrompt;
    set({ canInstall: true });
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    set({ canInstall: false, installed: true });
  });

  if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;

  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Only a version the person chose to load reloads the page: the very
    // first worker also takes control, and nothing should move under them then.
    if (!state.updateReady || reloading) return;
    reloading = true;
    window.location.reload();
  });

  navigator.serviceWorker
    .register(`${base}/sw.js`, { scope: `${base}/` })
    .then(async (reg) => {
      registration = reg;
      set({ supported: true });
      watchForUpdate(reg);
      // An app left open for days still hears about a new version.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible')
          void reg.update().catch(() => undefined);
      });
      await navigator.serviceWorker.ready;
      registration = reg;
      await refreshStatus();
      if (!savingData()) await keep(['engine']);
    })
    .catch(() => {
      // A browser in private mode, or one that refuses workers: Recast still
      // works, it just needs the network the next time it is opened.
      set({ supported: false });
    });
}
