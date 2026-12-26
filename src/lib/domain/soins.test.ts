import { describe, expect, it } from "vitest";
import { plainDate } from "./plain-date";
import {
  prochainSoin,
  rythmeSoin,
  soinDeSource,
  soinsProposes,
  sourceSoin,
} from "./soins";

describe("soinsProposes", () => {
  it("offers each species its own care", () => {
    expect(soinsProposes("Lapin").map(s => s.cle)).toEqual([
      "vaccin",
      "griffes",
      "vermifuge",
    ]);
    expect(soinsProposes("Chat").map(s => s.cle)).toEqual([
      "vaccin",
      "vermifuge",
      "antiparasitaire",
    ]);
  });

  it("offers nothing without a known species", () => {
    expect(soinsProposes("Autre")).toEqual([]);
    expect(soinsProposes("Dragon")).toEqual([]);
    expect(soinsProposes(null)).toEqual([]);
  });
});

describe("soinDeSource", () => {
  it("finds the care again from the source", () => {
    expect(soinDeSource(sourceSoin("vaccin"))).toBe("vaccin");
  });

  it("is null for any other source", () => {
    expect(soinDeSource("Date d'achat")).toBeNull();
    expect(soinDeSource(null)).toBeNull();
  });
});

describe("rythmeSoin", () => {
  it("says the interval in words", () => {
    expect(rythmeSoin({ count: 1, unit: "year" })).toBe("chaque année");
    expect(rythmeSoin({ count: 6, unit: "week" })).toBe(
      "toutes les 6 semaines",
    );
  });
});

describe("prochainSoin", () => {
  const every = { count: 6, unit: "week" } as const;

  it("counts from the real date", () => {
    expect(prochainSoin(every, plainDate(2026, 12, 14), null)).toEqual(
      plainDate(2027, 1, 25),
    );
  });

  it("does not move back for an older care", () => {
    const dernier = plainDate(2026, 12, 14);

    expect(prochainSoin(every, plainDate(2026, 11, 1), dernier)).toEqual(
      plainDate(2027, 1, 25),
    );
  });
});
