import { describe, expect, it } from "vitest";
import {
  ancreCarnet,
  consommablesDesReperes,
  couloirsDuCarnet,
  enteteEntree,
  reperesDuCarnet,
} from "./carnet";

describe("enteteEntree", () => {
  it("date l'entrée, avec le compteur quand il a été noté", () => {
    const vidange = {
      genre: "remplacement",
      libelle: "Vidange",
      le: "2026-03-03",
      compteur: 45_000,
    } as const;

    expect(enteteEntree(vidange)).toBe("3 mars 2026 · 45\u202f000 km");
    expect(enteteEntree({ ...vidange, compteur: null })).toBe("3 mars 2026");
  });
});

describe("reperesDuCarnet", () => {
  it("regroupe ce qui a été fait le même jour, au même compteur", () => {
    const entree = (libelle: string, le: string, compteur: number | null) =>
      ({ genre: "remplacement", libelle, le, compteur }) as const;

    expect(ancreCarnet("2026-03-03")).toBe("carnet-2026-03-03");
    expect(
      reperesDuCarnet([
        entree("Vidange", "2026-03-03", 45_000),
        entree("Filtre à huile", "2026-03-03", 45_000),
        entree("Révision", "2026-03-03", null),
        entree("Pneus", "2025-05-01", 38_000),
      ]),
    ).toEqual([
      {
        le: "2026-03-03",
        compteur: 45_000,
        libelles: ["Vidange", "Filtre à huile"],
      },
      { le: "2025-05-01", compteur: 38_000, libelles: ["Pneus"] },
    ]);
  });

  it("garde le compteur d'une échéance, sans en faire un consommable", () => {
    expect(
      reperesDuCarnet([
        {
          genre: "echeance",
          libelle: "Contrôle technique",
          le: "2026-05-02",
          compteur: 47_000,
        },
      ]),
    ).toEqual([{ le: "2026-05-02", compteur: 47_000, libelles: [] }]);
  });
});

describe("couloirs des consommables", () => {
  const reperes = [
    {
      le: "2026-03-03",
      compteur: 45_000,
      libelles: ["Vidange", "Filtre à air"],
    },
    { le: "2025-05-01", compteur: 38_000, libelles: ["Pneus"] },
    { le: "2024-04-02", compteur: 30_000, libelles: ["Vidange"] },
  ];

  it("liste chaque consommable une fois, par ordre alphabétique", () => {
    expect(consommablesDesReperes(reperes)).toEqual([
      "Filtre à air",
      "Pneus",
      "Vidange",
    ]);
  });

  it("donne à chaque consommable son couloir", () => {
    expect(couloirsDuCarnet(reperes)).toEqual([
      {
        consommable: "Filtre à air",
        indices: [0],
        dernier: 45_000,
        intervalleMoyen: null,
      },
      {
        consommable: "Pneus",
        indices: [1],
        dernier: 38_000,
        intervalleMoyen: null,
      },
      {
        consommable: "Vidange",
        indices: [0, 2],
        dernier: 45_000,
        intervalleMoyen: 15_000,
      },
    ]);
  });
});
