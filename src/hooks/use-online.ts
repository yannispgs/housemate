"use client";

import { useSyncExternalStore } from "react";
import { isOnline, subscribeNetwork } from "@/lib/ui/network-status";

/**
 * Whether the phone is on a network, as the browser tells it. The server render
 * says yes: it was reached.
 */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeNetwork, isOnline, () => true);
}
