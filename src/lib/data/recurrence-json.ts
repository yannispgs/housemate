/**
 * Une récurrence telle qu'elle est stockée en base (`app.echeances.recurrence`,
 * JSON), et sa traduction vers le type du domaine. Les dates y sont écrites
 * « AAAA-MM-JJ » : lisibles, et comparables à l'œil.
 *
 * Première version (décision du foyer, 2026-10-13) : les quatre motifs
 * courants — une seule fois, intervalle, date annuelle, depuis la dernière
 * fois — et la dérivée d'une date, pour les garanties. Le moteur sait les neuf ; une récurrence d'un autre motif est
 * refusée à la lecture plutôt qu'interprétée de travers.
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
  // `source` : l'attribut de la fiche dont l'échéance est le calcul (§ 5.2,
  // décision du 27/10/2026) ; elle le suit quand il change.
  z.object({
    kind: z.literal("once"),
    on: isoDate,
    source: z.string().optional(),
  }),
  // `firstAfter` : un premier saut différent des suivants (§ 3.4c, décision
  // du 12/12/2026) — 4 ans, puis tous les 2 ans.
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
  // `firstOn` : la première fois, tant que rien n'est fait — le contrôle
  // technique, dérivé de la 1re immatriculation (décision du 12/12/2026).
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
  // 5 — dérivée d'une date : la fin de garantie, date d'achat + durée
  // (décision du foyer, 2026-10-13). Le décalage peut être négatif (§ 3.4a).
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

/** Le JSON stocké, vers le type du domaine ; `null` s'il n'est pas lisible. */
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
      // `isMonth` l'a vérifié ci-dessus.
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

/** Le type du domaine, vers le JSON à stocker. */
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
