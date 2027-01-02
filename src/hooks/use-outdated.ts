"use client";

import { useSyncExternalStore } from "react";
import { isOutdated, subscribeAppVersion } from "@/lib/ui/app-version";

/**
 * Whether a newer version of the application is being served than the one on
 * screen. The server render says no: it is the newest there is.
 */
export function useOutdated(): boolean {
  return useSyncExternalStore(subscribeAppVersion, isOutdated, () => false);
}
