"use client";

/** The day a form opens on. */
import { useState } from "react";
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
