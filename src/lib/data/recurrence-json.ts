/**
 * A recurrence as stored in the database (`app.echeances.recurrence`,
 * JSON), and its translation to the domain type. Dates are written there
 * « YYYY-MM-DD »: readable, and comparable by eye.
 *
 * First version (household decision, 2026-10-13): the four common
 * patterns — once, interval, yearly date, since the last time — and the
 * derivation from a date, for warranties. The engine knows all nine; a recurrence of another pattern is
 * refused on reading rather than misread. Seasonal (watering) came later.
 */
import { z } from "zod";
import { isMonth, type Month } from "@/lib/domain/month";
import { fromSerialised, toSerialised } from "@/lib/domain/month-mask";
import { fromISO, toISO } from "@/lib/domain/plain-date";
import type { Duration, ScheduledRecurrence } from "@/lib/domain/recurrence";

const isoDate = z.iso.date();

const duration = z.object({
  count: z.number().int().positive(),
  unit: z.enum(["day", "week", "month", "year"]),
});

export const recurrenceJson = z.discriminatedUnion("kind", [
  // `source`: the fiche attribute the échéance is the computation of (§ 5.2,
  // decision of 27/10/2026); it follows it when it changes.
  z.object({
    kind: z.literal("once"),
    on: isoDate,
    source: z.string().optional(),
  }),
  // `firstAfter`: a first jump different from the following ones (§ 3.4c,
  // decision of 12/12/2026) — 4 years, then every 2 years.
  z.object({
    kind: z.literal("interval"),
    anchor: isoDate,
    every: duration,
    firstAfter: duration.optional(),
    // A plant's watering all year round: an interval, but derived.
    source: z.string().optional(),
  }),
  z.object({
    kind: z.literal("annual"),
    month: z.number().int().refine(isMonth),
    day: z.number().int().min(1).max(31),
  }),
  // `firstOn`: the first time, while nothing is done — the technical
  // inspection, derived from the 1st registration (decision of 12/12/2026).
  z.object({
    kind: z.literal("sinceCompletion"),
    after: duration,
    firstOn: isoDate.optional(),
    source: z.string().optional(),
  }),
  // 3 — an interval within a season: a plant's watering (decision of
  // 13/12/2026). `season`: twelve 0s or 1s, January first.
  z.object({
    kind: z.literal("seasonal"),
    every: duration,
    season: z.array(z.number().int().min(0).max(1)).length(12),
    startDay: z.number().int().min(1).max(31),
    source: z.string().optional(),
  }),
  // 5 — derived from a date: the end of a warranty, purchase date + duration
  // (household decision, 2026-10-13). The offset may be negative (§ 3.4a).
  z.object({
    kind: z.literal("derived"),
    sourceDate: isoDate,
    source: z.string().optional(),
    offset: z.object({
      count: z
        .number()
        .int()
        .refine(n => n !== 0),
      unit: z.enum(["day", "week", "month", "year"]),
    }),
  }),
]);

export type RecurrenceJson = z.infer<typeof recurrenceJson>;

/** The stored JSON, to the domain type; `null` if it is not readable. */
export function parseRecurrence(value: unknown): ScheduledRecurrence | null {
  const parsed = recurrenceJson.safeParse(value);

  if (!parsed.success) {
    return null;
  }

  const r = parsed.data;

  switch (r.kind) {
    case "once":
      return { kind: "once", on: fromISO(r.on) };
    case "interval":
      return {
        kind: "interval",
        anchor: fromISO(r.anchor),
        every: r.every as Duration,
        ...(r.firstAfter && { firstAfter: r.firstAfter as Duration }),
      };
    case "annual":
      // `isMonth` checked it above.
      return { kind: "annual", month: r.month as Month, day: r.day };
    case "sinceCompletion":
      return {
        kind: "sinceCompletion",
        after: r.after as Duration,
        ...(r.firstOn && { firstOn: fromISO(r.firstOn) }),
      };
    case "seasonal":
      return {
        kind: "seasonal",
        every: r.every as Duration,
        season: fromSerialised(r.season),
        startDay: r.startDay,
      };
    case "derived":
      return {
        kind: "derived",
        sourceDate: fromISO(r.sourceDate),
        offset: r.offset as Duration,
      };
  }
}

/** The domain type, to the JSON to store. */
export function serializeRecurrence(
  recurrence: ScheduledRecurrence,
): RecurrenceJson {
  switch (recurrence.kind) {
    case "once":
      return { kind: "once", on: toISO(recurrence.on) };
    case "interval":
      return {
        kind: "interval",
        anchor: toISO(recurrence.anchor),
        every: recurrence.every,
        ...(recurrence.firstAfter && { firstAfter: recurrence.firstAfter }),
      };
    case "annual":
      return {
        kind: "annual",
        month: recurrence.month,
        day: recurrence.day,
      };
    case "sinceCompletion":
      return {
        kind: "sinceCompletion",
        after: recurrence.after,
        ...(recurrence.firstOn && { firstOn: toISO(recurrence.firstOn) }),
      };
    case "derived":
      return {
        kind: "derived",
        sourceDate: toISO(recurrence.sourceDate),
        offset: recurrence.offset,
      };
    case "seasonal":
      return {
        kind: "seasonal",
        every: recurrence.every,
        season: toSerialised(recurrence.season),
        startDay: recurrence.startDay,
      };
    default:
      throw new Error(
        `Motif « ${recurrence.kind} » : pas encore pris en charge à la saisie.`,
      );
  }
}
