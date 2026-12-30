"use client";

/** The day a form works on. */
import { useState, useSyncExternalStore } from "react";
import { aujourdhuiAParis } from "@/lib/data/today";
import { toISO } from "@/lib/domain/plain-date";

/**
 * Today in Paris, YYYY-MM-DD, read when the form opens: the page may have been
 * rendered the day before, on an installed app left open overnight.
 * ⚠️ Only in a component that appears on a tap: rendered on the server, it
 * could differ from the browser's around midnight.
 */
export function useJourOuverture(): string {
  const [jour] = useState(() => toISO(aujourdhuiAParis()));

  return jour;
}

/** Coming back to the app: from another one, or from a locked screen. */
function auRetour(relire: () => void) {
  document.addEventListener("visibilitychange", relire);
  window.addEventListener("focus", relire);

  return () => {
    document.removeEventListener("visibilitychange", relire);
    window.removeEventListener("focus", relire);
  };
}

/**
 * Today in Paris, YYYY-MM-DD, in a form rendered with its page: the server's
 * day first, then the browser's, read again each time one comes back to it.
 */
export function useJourCourant(rendu: string): string {
  return useSyncExternalStore(
    auRetour,
    () => toISO(aujourdhuiAParis()),
    () => rendu,
  );
}
