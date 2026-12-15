import { describe, expect, it } from "vitest";
import {
  arrosageDe,
  attributsPlante,
  avecArrosage,
  avecAttribut,
  avecPlantation,
  correspond,
  criteresPlantes,
  labelsPlante,
  plantation,
  situationPlante,
} from "@/lib/data/plantes";
import type { Attribut } from "@/lib/data/saisie";
import type { PeriodeArrosage } from "@/lib/domain/arrosage";

const texte = (libelle: string, valeur: string): Attribut => ({
  libelle,
  type: "texte",
  valeur,
});

describe("situationPlante", () => {
  it("lit en pot / en terre et l'emplacement", () => {
    expect(
      situationPlante([
        texte("Espèce", "Citrus limon"),
        texte("Pot ou terre", "En pot"),
        texte("Emplacement", "Véranda"),
      ]),
    ).toEqual({ pot: "En pot", emplacement: "Véranda" });
  });

  it("ignore une valeur inconnue, un autre type, ou rien", () => {
    expect(
      situationPlante([
        texte("Pot ou terre", "En bac"),
        { libelle: "Emplacement", type: "date", valeur: "2026-01-01" },
      ]),
    ).toEqual({ pot: null, emplacement: null });
    expect(situationPlante([])).toEqual({ pot: null, emplacement: null });
  });
});

describe("labelsPlante", () => {
  it("ne montre que ce qui est connu", () => {
    expect(labelsPlante({ pot: "En terre", emplacement: "Extérieur" })).toEqual(
      ["En terre", "Extérieur"],
    );
    expect(labelsPlante({ pot: null, emplacement: "Salon" })).toEqual([
      "Salon",
    ]);
    expect(labelsPlante({ pot: null, emplacement: null })).toEqual([]);
  });
});

describe("avecAttribut", () => {
  const ATTRIBUTS = [texte("Espèce", "Citrus"), texte("Emplacement", "Salon")];

  it("remplace à la même place", () => {
    expect(avecAttribut(ATTRIBUTS, "Emplacement", "Véranda")).toEqual([
      texte("Espèce", "Citrus"),
      texte("Emplacement", "Véranda"),
    ]);
  });

  it("ajoute à la fin, ou retire", () => {
    expect(avecAttribut(ATTRIBUTS, "Pot ou terre", "En pot")).toEqual([
      ...ATTRIBUTS,
      texte("Pot ou terre", "En pot"),
    ]);
    expect(avecAttribut(ATTRIBUTS, "Emplacement", null)).toEqual([
      texte("Espèce", "Citrus"),
    ]);
    expect(avecAttribut(ATTRIBUTS, "Pot ou terre", null)).toEqual(ATTRIBUTS);
  });

  const VIERGE = {
    pot: null,
    emplacement: null,
    seuilDegats: null,
    seuilMort: null,
    seuilDegatsChaleur: null,
    seuilMortChaleur: null,
  };

  it("donne les attributs d'une plante nouvelle", () => {
    expect(
      attributsPlante({
        pot: "En pot",
        emplacement: "Véranda",
        seuilDegats: 0,
        seuilMort: -5,
        seuilDegatsChaleur: 38,
        seuilMortChaleur: 45,
      }),
    ).toEqual([
      texte("Pot ou terre", "En pot"),
      texte("Emplacement", "Véranda"),
      { libelle: "Seuil de dégâts", type: "temperature", valeur: 0 },
      { libelle: "Seuil de mort", type: "temperature", valeur: -5 },
      { libelle: "Seuil de dégâts (chaleur)", type: "temperature", valeur: 38 },
      { libelle: "Seuil de mort (chaleur)", type: "temperature", valeur: 45 },
    ]);
    expect(attributsPlante(VIERGE)).toEqual([]);
  });

  it("modifie la plantation sans toucher au reste", () => {
    const avant = [
      texte("Espèce", "Citrus"),
      { libelle: "Seuil de dégâts", type: "temperature", valeur: 0 },
    ] as const;

    expect(avecPlantation(avant, { ...VIERGE, seuilMort: -5 })).toEqual([
      texte("Espèce", "Citrus"),
      { libelle: "Seuil de mort", type: "temperature", valeur: -5 },
    ]);
  });

  it("relit la plantation ; un seuil qui n'est pas une température est ignoré", () => {
    expect(
      plantation([
        texte("Emplacement", "Extérieur"),
        { libelle: "Seuil de dégâts", type: "temperature", valeur: -5 },
        texte("Seuil de mort", "-10"),
        { libelle: "Seuil de mort (chaleur)", type: "temperature", valeur: 44 },
      ]),
    ).toEqual({
      pot: null,
      emplacement: "Extérieur",
      seuilDegats: -5,
      seuilMort: null,
      seuilDegatsChaleur: null,
      seuilMortChaleur: 44,
    });
  });
});

describe("criteresPlantes et correspond", () => {
  const SITUATIONS = [
    { pot: "En terre", emplacement: "Extérieur" },
    { pot: "En pot", emplacement: "Véranda" },
    { pot: "En pot", emplacement: "Extérieur" },
    { pot: null, emplacement: null },
  ] as const;

  it("propose en pot / en terre puis les emplacements employés", () => {
    expect(criteresPlantes(SITUATIONS)).toEqual([
      { sorte: "pot", valeur: "En pot" },
      { sorte: "pot", valeur: "En terre" },
      { sorte: "emplacement", valeur: "Extérieur" },
      { sorte: "emplacement", valeur: "Véranda" },
    ]);
    expect(criteresPlantes([])).toEqual([]);
  });

  it("garde les plantes qui répondent au critère", () => {
    expect(
      SITUATIONS.filter(s => correspond(s, { sorte: "pot", valeur: "En pot" })),
    ).toHaveLength(2);
    expect(
      SITUATIONS.filter(s =>
        correspond(s, { sorte: "emplacement", valeur: "Extérieur" }),
      ),
    ).toHaveLength(2);
  });
});

describe("arrosage d'une plante (13/12/2026)", () => {
  const ete: PeriodeArrosage = {
    du: 5,
    au: 10,
    volume: "copieux",
    every: { count: 3, unit: "day" },
  };

  it("lit les périodes, aucune sans l'attribut", () => {
    expect(arrosageDe([texte("Espèce", "Citrus limon")])).toEqual([]);
    expect(
      arrosageDe([{ libelle: "Arrosage", type: "arrosage", valeur: [ete] }]),
    ).toEqual([ete]);
  });

  it("ajoute l'attribut, le remplace à sa place, le retire sans période", () => {
    const base = [
      texte("Espèce", "Citrus limon"),
      texte("Emplacement", "Véranda"),
    ];
    const avec = avecArrosage(base, [ete]);

    expect(avec).toEqual([
      ...base,
      { libelle: "Arrosage", type: "arrosage", valeur: [ete] },
    ]);
    expect(avecArrosage(avec, [{ ...ete, du: 6 }])[2]).toEqual({
      libelle: "Arrosage",
      type: "arrosage",
      valeur: [{ ...ete, du: 6 }],
    });
    expect(avecArrosage(avec, [])).toEqual(base);
  });

  it("⚠️ ne perd pas l'arrosage quand la plantation change", () => {
    const avec = avecArrosage([], [ete]);

    expect(
      arrosageDe(avecPlantation(avec, { ...plantation([]), pot: "En pot" })),
    ).toEqual([ete]);
  });
});
