import { describe, expect, it } from "vitest";
import {
  parseRecurrence,
  serializeRecurrence,
} from "@/lib/data/recurrence-json";
import { fromISO } from "@/lib/domain/plain-date";
import type { ScheduledRecurrence } from "@/lib/domain/recurrence";

const quatre: readonly ScheduledRecurrence[] = [
  { kind: "once", on: fromISO("2026-10-20") },
  {
    kind: "interval",
    anchor: fromISO("2026-09-01"),
    every: { count: 2, unit: "week" },
  },
  // The technical inspection: 4 years, then every 2 years (§ 3.4c).
  {
    kind: "interval",
    anchor: fromISO("2022-03-14"),
    every: { count: 2, unit: "year" },
    firstAfter: { count: 4, unit: "year" },
  },
  { kind: "annual", month: 3, day: 12 },
  { kind: "sinceCompletion", after: { count: 3, unit: "month" } },
  // The technical inspection derived from the 1st registration (12/12/2026).
  {
    kind: "sinceCompletion",
    after: { count: 2, unit: "year" },
    firstOn: fromISO("2025-02-01"),
  },
  {
    kind: "derived",
    sourceDate: fromISO("2026-10-13"),
    offset: { count: 2, unit: "year" },
  },
  // A plant's watering, May to October (13/12/2026).
  {
    kind: "seasonal",
    every: { count: 3, unit: "week" },
    season: [
      false,
      false,
      false,
      false,
      true,
      true,
      true,
      true,
      true,
      true,
      false,
      false,
    ],
    startDay: 1,
  },
];

describe("récurrence stockée", () => {
  it.each(quatre)("fait l'aller-retour sans perte : $kind", recurrence => {
    expect(
      parseRecurrence(
        JSON.parse(JSON.stringify(serializeRecurrence(recurrence))),
      ),
    ).toEqual(recurrence);
  });

  it("écrit les dates au format AAAA-MM-JJ", () => {
    expect(serializeRecurrence(quatre[0] as ScheduledRecurrence)).toEqual({
      kind: "once",
      on: "2026-10-20",
    });
  });

  it.each([
    ["un motif hors des quatre", { kind: "seasonal", every: {}, season: [] }],
    ["une date mal formée", { kind: "once", on: "20/10/2026" }],
    [
      "un intervalle nul",
      {
        kind: "interval",
        anchor: "2026-09-01",
        every: { count: 0, unit: "day" },
      },
    ],
    ["un mois impossible", { kind: "annual", month: 13, day: 1 }],
    [
      "un décalage nul",
      {
        kind: "derived",
        sourceDate: "2026-10-13",
        offset: { count: 0, unit: "year" },
      },
    ],
    ["rien", null],
  ])("refuse à la lecture %s", (_, value) => {
    expect(parseRecurrence(value)).toBeNull();
  });

  it("lit une échéance qui suit l'attribut de sa fiche", () => {
    expect(
      parseRecurrence({
        kind: "once",
        on: "2031-05-01",
        source: "Date d'expiration",
      }),
    ).toEqual({ kind: "once", on: fromISO("2031-05-01") });
  });

  it("refuse d'écrire un motif pas encore pris en charge", () => {
    expect(() => serializeRecurrence({ kind: "dormant" } as never)).toThrow(
      /pas encore pris en charge/,
    );
  });
});
