import { describe, expect, it } from "vitest";
import type { Attribut } from "@/lib/data/saisie";
import {
  avecSoins,
  type EcheanceSoin,
  echeanceSoin,
  echeancesDesSoins,
  especeDe,
  type LigneSoin,
  lireSoins,
  premierSoin,
  soinsDe,
} from "@/lib/data/soins";
import { fromISO } from "@/lib/domain/plain-date";
import type { SoinSuivi } from "@/lib/domain/soins";

const TODAY = fromISO("2026-12-26");

const vaccin: SoinSuivi = {
  cle: "vaccin",
  every: { count: 1, unit: "year" },
  premier: "2027-05-03",
};

const echeance = (champs: Partial<EcheanceSoin>): EcheanceSoin => ({
  id: "e1",
  titre: "Vaccin",
  soin: null,
  archivee: false,
  derniere: null,
  prochaine: "2027-12-14",
  ...champs,
});

describe("les attributs", () => {
  const lapin: Attribut = {
    libelle: "Espèce",
    type: "texte",
    valeur: "Lapin",
  };

  it("lit l'espèce, seulement si elle est connue", () => {
    expect(especeDe([lapin])).toBe("Lapin");
    expect(especeDe([{ ...lapin, valeur: "Olea europaea" }])).toBeNull();
    expect(especeDe([])).toBeNull();
  });

  it("garde, remplace et retire les soins suivis", () => {
    const suivis = avecSoins([lapin], [vaccin]);

    expect(soinsDe(suivis)).toEqual([vaccin]);
    expect(avecSoins(suivis, [vaccin])).toEqual(suivis);
    expect(avecSoins(suivis, [])).toEqual([lapin]);
    expect(soinsDe([lapin])).toEqual([]);
  });
});

describe("lireSoins", () => {
  const coche = {
    vaccinSuivi: "on",
    vaccinNombre: "1",
    vaccinUnite: "year",
    vaccinDernier: "",
  };

  it("ne lit que ce qui est coché", () => {
    expect(lireSoins("Lapin", {}, TODAY)).toEqual({ ok: true, valeur: [] });
    expect(lireSoins("Lapin", { ...coche, griffesNombre: "0" }, TODAY)).toEqual(
      {
        ok: true,
        valeur: [
          { cle: "vaccin", every: { count: 1, unit: "year" }, dernier: null },
        ],
      },
    );
  });

  it("garde la dernière fois, aujourd'hui compris", () => {
    expect(
      lireSoins("Lapin", { ...coche, vaccinDernier: "2026-12-26" }, TODAY),
    ).toMatchObject({ valeur: [{ dernier: "2026-12-26" }] });
    // Absent from the form when its history already tells it.
    expect(
      lireSoins("Lapin", { ...coche, vaccinDernier: undefined }, TODAY),
    ).toMatchObject({ valeur: [{ dernier: null }] });
  });

  it.each([
    [{ vaccinNombre: "" }, "vaccinNombre", "Un nombre entier entre 1 et 99."],
    [
      { vaccinNombre: "100" },
      "vaccinNombre",
      "Un nombre entier entre 1 et 99.",
    ],
    [
      { vaccinNombre: "1.5" },
      "vaccinNombre",
      "Un nombre entier entre 1 et 99.",
    ],
    [{ vaccinUnite: "day" }, "vaccinUnite", "Unité inconnue."],
    [{ vaccinDernier: "2026-02-30" }, "vaccinDernier", "Date invalide."],
    [
      { vaccinDernier: "2026-12-27" },
      "vaccinDernier",
      "La date ne peut pas être dans le futur.",
    ],
  ])("refuse %o", (champs, cle, message) => {
    expect(lireSoins("Lapin", { ...coche, ...champs }, TODAY)).toEqual({
      ok: false,
      erreurs: { [cle]: message },
    });
  });

  it("⚠️ refuse un soin que l'espèce n'a pas", () => {
    const griffes = {
      griffesSuivi: "on",
      griffesNombre: "6",
      griffesUnite: "week",
    };

    expect(lireSoins("Lapin", griffes, TODAY).ok).toBe(true);

    for (const espece of ["Chat", "Autre", null] as const) {
      expect(lireSoins(espece, griffes, TODAY)).toEqual({
        ok: false,
        erreurs: {
          griffesSuivi: "Ce soin n'est pas proposé pour cette espèce.",
        },
      });
    }
  });
});

describe("echeanceSoin", () => {
  const ligne: LigneSoin = {
    id: "e1",
    titre: "Vaccin",
    source: null,
    archivee: false,
    recurrence: {
      kind: "interval",
      anchor: fromISO("2027-12-14"),
      every: { count: 1, unit: "year" },
    },
    tenue: "ferme",
    toleranceJours: 0,
    creeLe: fromISO("2026-12-14"),
    completions: [],
  };

  it("dit sa prochaine date, et la dernière fois", () => {
    expect(echeanceSoin(ligne, TODAY)).toEqual(echeance({}));
    expect(
      echeanceSoin(
        {
          ...ligne,
          source: "Soin vaccin",
          recurrence: {
            kind: "sinceCompletion",
            after: { count: 1, unit: "year" },
          },
          completions: ["2026-03-02", "2025-03-01"].map(iso => ({
            occurrence: fromISO(iso),
            faiteLe: fromISO(iso),
          })),
        },
        TODAY,
      ),
    ).toMatchObject({
      soin: "vaccin",
      derniere: "2026-03-02",
      prochaine: "2027-03-02",
    });
  });

  it("n'a pas de prochaine date si elle est illisible ou passée", () => {
    expect(
      echeanceSoin({ ...ligne, recurrence: null }, TODAY).prochaine,
    ).toBeNull();
    expect(
      echeanceSoin(
        {
          ...ligne,
          tenue: "souple",
          recurrence: { kind: "once", on: fromISO("2026-12-20") },
        },
        TODAY,
      ).prochaine,
    ).toBeNull();
  });
});

describe("echeancesDesSoins", () => {
  it.each([
    ["vaccin", "Rappel de VACCIN"],
    ["vaccin", "Vaccination annuelle"],
    ["griffes", "Couper les griffes"],
    ["griffes", "Griffe cassée"],
    ["vermifuge", "Vermifuger Rex"],
    ["antiparasitaire", "Traitement antiparasitaire"],
    ["antiparasitaire", "Anti-puces de Rex"],
    ["antiparasitaire", "Pipette contre les puces"],
    ["antiparasitaire", "Anti-puce"],
  ] as const)("reprend pour %s « %s »", (cle, titre) => {
    const e = echeance({ titre });

    expect(echeancesDesSoins([e], [cle]).get(cle)).toBe(e);
  });

  it.each([
    "Enregistrer le N° de puce",
    "Puce électronique",
    "Changer la litière",
    "Capuces",
  ])("⚠️ ne reprend pas « %s » pour l'antiparasitaire", titre => {
    expect(
      echeancesDesSoins([echeance({ titre })], ["antiparasitaire"]).size,
    ).toBe(0);
  });

  it("prend la première, et laisse les autres", () => {
    const premiere = echeance({ id: "a" });
    const seconde = echeance({ id: "b" });

    expect(
      echeancesDesSoins([premiere, seconde], ["vaccin"]).get("vaccin"),
    ).toBe(premiere);
  });

  it("⚠️ ne donne pas une même échéance à deux soins", () => {
    const e = echeance({ titre: "Vaccin et vermifuge" });
    const trouvees = echeancesDesSoins([e], ["vermifuge", "vaccin"]);

    expect([...trouvees.keys()]).toEqual(["vaccin"]);
    expect(echeancesDesSoins([e], ["vermifuge"]).get("vermifuge")).toBe(e);
  });

  it("préfère la sienne ; à défaut une saisie à la main ; puis l'archivée", () => {
    const main = echeance({ id: "main" });
    const active = echeance({ id: "active", soin: "vaccin" });
    const archivee = echeance({
      id: "archivee",
      soin: "vaccin",
      archivee: true,
    });
    const id = (echeances: EcheanceSoin[]) =>
      echeancesDesSoins(echeances, ["vaccin"]).get("vaccin")?.id;

    expect(id([main, active, archivee])).toBe("active");
    expect(id([main, archivee])).toBe("main");
    expect(id([archivee])).toBe("archivee");
    expect(id([{ ...main, archivee: true }])).toBeUndefined();
  });
});

describe("premierSoin", () => {
  const saisi = {
    every: { count: 6, unit: "month" },
    dernier: null,
  } as const;
  const jour = "2026-12-26";

  it("compte depuis la dernière fois, notée ou saisie", () => {
    expect(
      premierSoin({ ...saisi, dernier: "2026-08-31" }, undefined, vaccin, jour),
    ).toBe("2027-02-28");
    // The one noted wins over the one typed.
    expect(
      premierSoin(
        { ...saisi, dernier: "2026-08-31" },
        echeance({ derniere: "2026-12-01" }),
        undefined,
        jour,
      ),
    ).toBe("2027-06-01");
  });

  it("⚠️ jamais fait, garde la date qu'il avait déjà", () => {
    expect(premierSoin(saisi, echeance({}), vaccin, jour)).toBe("2027-05-03");
    expect(premierSoin(saisi, echeance({}), undefined, jour)).toBe(
      "2027-12-14",
    );
  });

  it("sinon commence aujourd'hui", () => {
    expect(premierSoin(saisi, undefined, undefined, jour)).toBe(jour);
    expect(
      premierSoin(saisi, echeance({ prochaine: null }), undefined, jour),
    ).toBe(jour);
  });

  it("⚠️ recoché, retrouve sa date si elle est à venir", () => {
    const decoche = (prochaine: string) =>
      premierSoin(
        saisi,
        echeance({ soin: "vaccin", archivee: true, prochaine }),
        undefined,
        jour,
      );

    expect(decoche("2027-12-14")).toBe("2027-12-14");
    expect(decoche("2026-01-05")).toBe(jour);
  });

  it("⚠️ saisi à la main et en retard, le reste", () => {
    expect(
      premierSoin(
        saisi,
        echeance({ prochaine: "2026-01-05" }),
        undefined,
        jour,
      ),
    ).toBe("2026-01-05");
  });
});
