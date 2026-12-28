import { describe, expect, it } from "vitest";
import { addDays, fromISO, toISO } from "./plain-date";
import {
  courbePoids,
  ecartEnKilos,
  enKilos,
  graduationsTemps,
  type Pesee,
  peseesComparees,
} from "./poids";

const p = (le: string, grammes: number): Pesee => ({
  le: fromISO(le),
  grammes,
});

const AUJOURDHUI = fromISO("2026-12-26");
const DIMS = { largeur: 340, hauteur: 190, gauche: 48, bas: 20, haut: 10 };

// Deliberately out of order: nothing assumes sorted weighings.
const LAPIN = [
  p("2026-06-01", 2300),
  p("2025-06-01", 1950),
  p("2026-12-01", 2350),
];

describe("poids en kilos", () => {
  it("s'écrit à la française, au gramme près", () => {
    expect(enKilos(2350)).toBe("2,35\u00a0kg");
    expect(enKilos(35_000)).toBe("35\u00a0kg");
    expect(enKilos(31)).toBe("0,031\u00a0kg");
  });

  it("signe un écart, et dit quand rien n'a changé", () => {
    expect(ecartEnKilos(150)).toBe("+0,15\u00a0kg");
    expect(ecartEnKilos(-1200)).toBe("−1,2\u00a0kg");
    expect(ecartEnKilos(0)).toBe("stable");
  });
});

describe("peseesComparees", () => {
  it("rend la plus récente d'abord, avec l'écart depuis la précédente", () => {
    expect(peseesComparees(LAPIN).map(l => [toISO(l.le), l.ecart])).toEqual([
      ["2026-12-01", 50],
      ["2026-06-01", 350],
      ["2025-06-01", null],
    ]);
    expect(peseesComparees([])).toEqual([]);
  });
});

describe("graduationsTemps", () => {
  const libelles = (debut: string, fin = "2026-12-26") =>
    graduationsTemps(fromISO(debut), fromISO(fin)).map(g => g.libelle);

  it("compte en jours ou en semaines sur moins de deux mois", () => {
    expect(libelles("2026-12-26")).toEqual(["26 déc."]);
    expect(libelles("2026-12-23")).toEqual(["24 déc.", "25 déc.", "26 déc."]);
    expect(libelles("2026-11-26")).toEqual([
      "28 nov.",
      "5 déc.",
      "12 déc.",
      "19 déc.",
      "26 déc.",
    ]);
  });

  it("compte en mois sous deux ans, l'année à la place de janvier", () => {
    expect(libelles("2026-09-15")).toEqual(["oct.", "nov.", "déc."]);
    expect(libelles("2025-12-26")).toEqual(["2026", "avr.", "juil.", "oct."]);
    expect(libelles("2024-12-26")).toEqual(["2025", "juil.", "2026", "juil."]);
  });

  it("compte en années au-delà, par pas ronds", () => {
    expect(libelles("2021-12-26")).toEqual([
      "2022",
      "2023",
      "2024",
      "2025",
      "2026",
    ]);
    expect(libelles("2017-03-01")).toEqual([
      "2018",
      "2020",
      "2022",
      "2024",
      "2026",
    ]);
  });

  it("en montre toujours entre une et cinq", () => {
    for (let jours = 0; jours < 12_000; jours += 7) {
      const { length } = graduationsTemps(
        addDays(AUJOURDHUI, -jours),
        AUJOURDHUI,
      );

      expect(length).toBeGreaterThanOrEqual(1);
      expect(length).toBeLessThanOrEqual(5);
    }
  });
});

describe("courbePoids", () => {
  const paliers = (...grammes: number[]) =>
    courbePoids(
      grammes.map((g, index) => ({
        le: addDays(AUJOURDHUI, index - grammes.length),
        grammes: g,
      })),
      "tout",
      AUJOURDHUI,
      DIMS,
    ).graduationsY.map(g => g.grammes);

  it("met à l'échelle les pesées de la période", () => {
    const c = courbePoids(LAPIN, 1, AUJOURDHUI, DIMS);

    // June 2025 falls before the one-year period.
    expect(c.points.map(x => x.grammes)).toEqual([2300, 2350]);
    expect(c.graduationsX).toHaveLength(4);
    expect(courbePoids(LAPIN, "tout", AUJOURDHUI, DIMS).points[0]).toEqual({
      ...p("2025-06-01", 1950),
      x: DIMS.gauche,
      y: expect.any(Number),
    });

    for (const point of [...c.points, ...c.graduationsX]) {
      expect(point.x).toBeGreaterThanOrEqual(DIMS.gauche);
      expect(point.x).toBeLessThanOrEqual(DIMS.largeur);
    }

    for (const point of [...c.points, ...c.graduationsY]) {
      expect(point.y).toBeGreaterThanOrEqual(DIMS.haut);
      expect(point.y).toBeLessThanOrEqual(DIMS.hauteur - DIMS.bas);
    }
  });

  it("gradue rond, pour un lapin comme pour un grand chien", () => {
    expect(paliers(1950, 2300, 2350)).toEqual([
      1900, 2000, 2100, 2200, 2300, 2400,
    ]);
    expect(paliers(31_000, 35_000)).toEqual([
      31_000, 32_000, 33_000, 34_000, 35_000,
    ]);
  });

  it("n'exagère pas une petite variation, et centre un poids stable", () => {
    // Ten grams on a rabbit: within one step, with a margin on both sides.
    expect(paliers(2350, 2360)).toEqual([2200, 2300, 2400, 2500]);
    expect(paliers(35_000)).toEqual([34_000, 35_000, 36_000]);
    // A tiny animal: never below zero, never a fraction of a gram.
    expect(paliers(1)).toEqual([0, 1, 2]);
  });

  it("est vide sans pesée sur la période", () => {
    const vide = { points: [], graduationsX: [], graduationsY: [] };

    expect(courbePoids([], "tout", AUJOURDHUI, DIMS)).toEqual(vide);
    expect(courbePoids([p("2020-01-01", 2000)], 2, AUJOURDHUI, DIMS)).toEqual(
      vide,
    );
  });
});
