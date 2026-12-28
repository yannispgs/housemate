import { describe, expect, it } from "vitest";
import {
  ancreCarnet,
  consommablesDesReperes,
  couloirsDuCarnet,
  depensesDuCarnet,
  type EntreeCarnet,
  enteteEntree,
  euros,
  interventionsDuCarnet,
  reperesDuCarnet,
} from "./carnet";

describe("enteteEntree", () => {
  it("date l'entrée, avec le compteur quand il a été noté", () => {
    const vidange = {
      genre: "remplacement",
      libelle: "Vidange",
      le: "2026-03-03",
      compteur: 45_000,
      intervention: null,
      cout: null,
      note: null,
      remarque: null,
    } as const;

    expect(enteteEntree(vidange)).toBe("3 mars 2026 · 45 000 km");
    expect(enteteEntree({ ...vidange, compteur: null })).toBe("3 mars 2026");
  });

  it("ajoute le coût d'une intervention", () => {
    expect(
      enteteEntree({ le: "2026-03-03", compteur: 45_000, cout: 320 }),
    ).toBe("3 mars 2026 · 45 000 km · 320 €");
    expect(enteteEntree({ le: "2026-03-03", compteur: null, cout: 89.9 })).toBe(
      "3 mars 2026 · 89,90 €",
    );
  });
});

describe("euros", () => {
  it("garde les centimes seulement s'il y en a", () => {
    expect(euros(1210)).toBe("1 210 €");
    expect(euros(12.5)).toBe("12,50 €");
  });
});

const entree = (
  champs: Partial<EntreeCarnet> & Pick<EntreeCarnet, "libelle" | "le">,
): EntreeCarnet => ({
  genre: "remplacement",
  compteur: null,
  intervention: null,
  cout: null,
  note: null,
  remarque: null,
  ...champs,
});

describe("interventionsDuCarnet", () => {
  it("regroupe les lignes d'une intervention, laisse seules les autres", () => {
    const garage = {
      le: "2026-03-03",
      compteur: 45_000,
      intervention: "i1",
      cout: 320,
    };

    expect(
      interventionsDuCarnet([
        entree({ ...garage, libelle: "Vidange" }),
        // Entered alone the same day: it does not join the intervention.
        entree({ le: "2026-03-03", libelle: "Essuie-glaces" }),
        entree({
          ...garage,
          genre: "echeance",
          libelle: "Révision",
          note: "Usure des pneus AV",
        }),
        entree({ ...garage, genre: "libre", libelle: "Plaquettes AR" }),
        entree({ le: "2025-05-01", libelle: "Pneus" }),
      ]),
    ).toEqual([
      {
        cle: "i1",
        le: "2026-03-03",
        compteur: 45_000,
        cout: 320,
        remarque: null,
        lignes: [
          {
            genre: "remplacement",
            libelle: "Vidange",
            note: null,
            cle: "remplacement Vidange",
          },
          {
            genre: "echeance",
            libelle: "Révision",
            note: "Usure des pneus AV",
            cle: "echeance Révision",
          },
          {
            genre: "libre",
            libelle: "Plaquettes AR",
            note: null,
            cle: "libre Plaquettes AR",
          },
        ],
      },
      {
        cle: "seule-1",
        le: "2026-03-03",
        compteur: null,
        cout: null,
        remarque: null,
        lignes: [
          {
            genre: "remplacement",
            libelle: "Essuie-glaces",
            note: null,
            cle: "remplacement Essuie-glaces",
          },
        ],
      },
      {
        cle: "seule-4",
        le: "2025-05-01",
        compteur: null,
        cout: null,
        remarque: null,
        lignes: [
          {
            genre: "remplacement",
            libelle: "Pneus",
            note: null,
            cle: "remplacement Pneus",
          },
        ],
      },
    ]);
  });

  it("distingue deux lignes de même intitulé dans une intervention", () => {
    const garage = { le: "2026-03-03", intervention: "i1" };
    const [seule] = interventionsDuCarnet([
      entree({ ...garage, libelle: "Ampoule" }),
      entree({ ...garage, libelle: "Ampoule" }),
    ]);

    expect(seule?.lignes.map(l => l.cle)).toEqual([
      "remplacement Ampoule",
      "remplacement Ampoule 2",
    ]);
  });
});

describe("une visite (14/12/2026)", () => {
  const visite = {
    le: "2026-12-14",
    intervention: "v1",
    cout: 62,
    remarque: "Poids stable.",
  };

  it("porte sa note une seule fois, quelles que soient ses lignes", () => {
    const [groupe, ...reste] = interventionsDuCarnet([
      entree({ ...visite, genre: "libre", libelle: "Contrôle" }),
      entree({ ...visite, genre: "echeance", libelle: "Vaccin" }),
    ]);

    expect(reste).toEqual([]);
    expect(groupe).toMatchObject({ cout: 62, remarque: "Poids stable." });
    expect(groupe?.lignes.map(l => l.libelle)).toEqual(["Contrôle", "Vaccin"]);
  });

  it("reste au carnet sans aucune ligne, et compte dans les dépenses", () => {
    const visites = interventionsDuCarnet([
      entree({ ...visite, genre: "vide", libelle: "" }),
    ]);

    expect(visites).toEqual([
      {
        cle: "v1",
        le: "2026-12-14",
        compteur: null,
        cout: 62,
        remarque: "Poids stable.",
        lignes: [],
      },
    ]);
    expect(depensesDuCarnet(visites, 2026)[0]?.total).toBe(62);
  });
});

describe("depensesDuCarnet", () => {
  const intervention = (le: string, cout: number | null) => ({
    cle: le,
    le,
    compteur: null,
    cout,
    remarque: null,
    lignes: [],
  });

  it("totalise l'année en cours et la précédente", () => {
    expect(
      depensesDuCarnet(
        [
          intervention("2026-03-03", 320),
          intervention("2026-01-10", 89.9),
          intervention("2025-06-01", null),
          intervention("2025-02-01", 1210),
          intervention("2024-02-01", 500),
        ],
        2026,
      ),
    ).toEqual([
      { annee: 2026, total: 409.9 },
      { annee: 2025, total: 1210 },
    ]);
  });

  it("ne montre rien tant qu'aucun coût n'est noté sur ces deux années", () => {
    expect(depensesDuCarnet([intervention("2026-03-03", null)], 2026)).toEqual(
      [],
    );
    expect(depensesDuCarnet([intervention("2023-03-03", 450)], 2026)).toEqual(
      [],
    );
  });

  it("additionne en centimes, sans erreur d'arrondi", () => {
    expect(
      depensesDuCarnet(
        [intervention("2026-03-03", 100.1), intervention("2026-01-10", 99.9)],
        2026,
      ),
    ).toEqual([
      { annee: 2026, total: 200 },
      { annee: 2025, total: 0 },
    ]);
  });
});

describe("reperesDuCarnet", () => {
  it("regroupe ce qui a été fait le même jour, au même compteur", () => {
    const entree = (libelle: string, le: string, compteur: number | null) =>
      ({
        genre: "remplacement",
        libelle,
        le,
        compteur,
        intervention: null,
        cout: null,
        note: null,
        remarque: null,
      }) as const;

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
          intervention: "i1",
          cout: null,
          note: null,
          remarque: null,
        },
        // A free line of the same intervention: not a consumable either.
        {
          genre: "libre",
          libelle: "Lavage",
          le: "2026-05-02",
          compteur: 47_000,
          intervention: "i1",
          cout: null,
          note: null,
          remarque: null,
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
