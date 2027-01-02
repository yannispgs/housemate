/**
 * Whether the page is older than the application being served, as a store the
 * whole app can read. The commit a page was built from is baked into its code
 * (`NEXT_PUBLIC_BUILD_ID`, see next.config.ts) and compared with what
 * `/api/version` answers. The server is asked on the return to the app, on the
 * return of the network and every few minutes while the page is on screen;
 * once it has named another commit, never again.
 */

import { isOnline, onNetworkReturn } from "./network-status";

/** How often a page left on screen asks. */
const CHECK_EVERY_MS = 5 * 60_000;

const listeners = new Set<() => void>();
let outdated = false;
let asking = false;
let stopWatching: (() => void) | null = null;

/** Whether the server is serving another commit than the page's. */
export function isOutdated(): boolean {
  return outdated;
}

/**
 * Subscribes to the page falling behind; returns the unsubscribe. The server
 * is only asked while somebody is subscribed.
 */
export function subscribeAppVersion(listener: () => void): () => void {
  listeners.add(listener);
  stopWatching ??= watch();

  return () => {
    listeners.delete(listener);

    if (listeners.size === 0) {
      unwatch();
    }
  };
}

/** Sets up every reason to ask; returns how to take them all down. */
function watch(): (() => void) | null {
  const current = process.env.NEXT_PUBLIC_BUILD_ID;

  // No known commit (a local build), or nothing left to learn.
  if (!current || outdated) {
    return null;
  }

  const ask = () => void check(current);
  const timer = setInterval(ask, CHECK_EVERY_MS);
  const stopHearingNetwork = onNetworkReturn(ask);
  document.addEventListener("visibilitychange", ask);

  return () => {
    clearInterval(timer);
    stopHearingNetwork();
    document.removeEventListener("visibilitychange", ask);
  };
}

function unwatch() {
  stopWatching?.();
  stopWatching = null;
}

async function check(current: string): Promise<void> {
  if (asking || document.visibilityState !== "visible" || !isOnline()) {
    return;
  }

  asking = true;
  const served = await servedVersion();
  asking = false;

  if (served === null || served === current) {
    return;
  }

  outdated = true;
  unwatch();

  for (const listener of listeners) {
    listener();
  }
}

/**
 * The commit the server names, or null when its answer cannot be trusted to
 * say: an error, a redirect (to the login page), an HTML page.
 */
async function servedVersion(): Promise<string | null> {
  try {
    const response = await fetch("/api/version", { cache: "no-store" });

    if (!response.ok || response.redirected) {
      return null;
    }

    const body: unknown = await response.json();
    const version = (body as { version?: unknown } | null)?.version;

    return typeof version === "string" && version !== "" ? version : null;
  } catch {
    return null;
  }
}
