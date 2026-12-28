"use client";

import { useEffect, useState } from "react";

/**
 * « Today », as the person reads it. A fixed date (demo) is known from the
 * server's rendering; otherwise it is read once, in the browser, never to show
 * the server's UTC day (conventions § 12).
 */
export function useToday(fixed: string | null): Date | null {
  const [today, setToday] = useState<Date | null>(() =>
    fixed === null ? null : new Date(`${fixed}T12:00:00`),
  );

  useEffect(() => {
    if (fixed === null) {
      setToday(new Date());
    }
  }, [fixed]);

  return today;
}

const SHORT = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
});

/** « 13 sept. »: the date a ticked plant records. */
export function shortDate(day: Date | null): string {
  return day === null ? "" : SHORT.format(day);
}
