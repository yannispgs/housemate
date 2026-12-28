import { describe, expect, it } from "vitest";
import { age, valeurAffichee } from "@/lib/data/fiche-vue";
import { fromISO } from "@/lib/domain/plain-date";

describe("valeurAffichee", () => {
  it.each([
    [{ libelle: "Marque", type: "texte", valeur: "Terraillon" }, "Terraillon"],
    [{ libelle: "Seuil", type: "temperature", valeur: -2.5 }, "−2,5\u00a0°C"],
    [{ libelle: "Seuil", type: "temperature", valeur: 0 }, "0\u00a0°C"],
    [
      { libelle: "Date d'achat", type: "date", valeur: "2026-10-13" },
      "13 octobre 2026",
    ],
    [
      {
        libelle: "Garantie",
        type: "duree",
        valeur: { count: 2, unit: "year" },
      },
      "2 ans",
    ],
    [
      {
        libelle: "Garantie",
        type: "duree",
        valeur: { count: 1, unit: "year" },
      },
      "1 an",
    ],
    [
      {
        libelle: "Garantie",
        type: "duree",
        valeur: { count: 6, unit: "month" },
      },
      "6 mois",
    ],
    [{ libelle: "Montant", type: "montant", valeur: 12.5 }, "12,50\u00a0€"],
    [
      {
        libelle: "Arrosage",
        type: "arrosage",
        valeur: [
          {
            du: 5,
            au: 10,
            volume: "copieux",
            every: { count: 3, unit: "day" },
          },
          { du: 11, au: 4, volume: "leger", every: { count: 3, unit: "week" } },
        ],
      },
      "Mai → octobre : tous les 3 jours, copieux ; Novembre → avril : toutes les 3 semaines, léger",
    ],
    [
      { libelle: "Puissance", type: "nombre", valeur: 1200, unite: "ch" },
      "1\u202f200 ch",
    ],
  ] as const)("%o → %s", (attribut, texte) => {
    expect(valeurAffichee(attribut)).toBe(texte);
  });
});

describe("une date de naissance", () => {
  const naissance = (annee: number | null) =>
    ({
      libelle: "Date de naissance",
      type: "jour",
      valeur: { jour: 12, mois: 3, annee },
    }) as const;

  it("s'écrit avec ou sans l'année, le 29 février compris", () => {
    expect(valeurAffichee(naissance(null))).toBe("12 mars");
    expect(valeurAffichee(naissance(1958))).toBe("12 mars 1958");
    expect(
      valeurAffichee({
        libelle: "Date de naissance",
        type: "jour",
        valeur: { jour: 29, mois: 2, annee: null },
      }),
    ).toBe("29 février");
  });

  it("donne l'âge quand l'année est connue", () => {
    expect(valeurAffichee(naissance(1958), fromISO("2026-10-28"))).toBe(
      "12 mars 1958 · 68 ans",
    );
    expect(valeurAffichee(naissance(2025), fromISO("2026-03-12"))).toBe(
      "12 mars 2025 · 1 an",
    );
    // A typo in the year: no negative age.
    expect(valeurAffichee(naissance(2062), fromISO("2026-10-28"))).toBe(
      "12 mars 2062",
    );
    expect(valeurAffichee(naissance(null), fromISO("2026-10-28"))).toBe(
      "12 mars",
    );
  });

  it("compte l'âge à partir du jour anniversaire", () => {
    const nee = { jour: 12, mois: 3, annee: 2000 };

    expect(age(nee, fromISO("2026-03-11"))).toBe(25);
    expect(age(nee, fromISO("2026-03-12"))).toBe(26);
    expect(age(nee, fromISO("2026-02-28"))).toBe(25);
    expect(age(nee, fromISO("2026-04-01"))).toBe(26);
  });
});

describe("la naissance d'un animal (14/12/2026)", () => {
  const today = fromISO("2026-12-26");
  const vue = (type: "date" | "mois", valeur: string, libelle = "Naissance") =>
    valeurAffichee({ libelle, type, valeur }, today);

  it.each([
    ["date", "2020-06-01", "1 juin 2020 · 6 ans"],
    ["mois", "2020-06", "juin 2020 · 6 ans"],
    ["date", "2026-04-26", "26 avril 2026 · 8 mois"],
    ["date", "2026-04-27", "27 avril 2026 · 7 mois"],
    ["mois", "2025-01", "janvier 2025 · 23 mois"],
    ["mois", "2024-12", "décembre 2024 · 2 ans"],
    ["date", "2026-12-01", "1 décembre 2026 · moins d'un mois"],
    ["mois", "2026-12", "décembre 2026 · moins d'un mois"],
    // Upcoming: no negative age.
    ["date", "2026-12-27", "27 décembre 2026"],
    ["mois", "2027-01", "janvier 2027"],
  ] as const)("%s %s → %s", (type, valeur, texte) => {
    expect(vue(type, valeur)).toBe(texte);
  });

  it("⚠️ ne donne pas d'âge à une autre date, ni sans le jour courant", () => {
    expect(vue("date", "2020-06-01", "Date d'achat")).toBe("1 juin 2020");
    expect(
      valeurAffichee({
        libelle: "Naissance",
        type: "mois",
        valeur: "2020-06",
      }),
    ).toBe("juin 2020");
  });
});

it("écrit les soins suivis", () => {
  expect(
    valeurAffichee({
      libelle: "Soins suivis",
      type: "soins",
      valeur: [
        {
          cle: "vaccin",
          every: { count: 1, unit: "year" },
          premier: "2027-05-03",
        },
        {
          cle: "griffes",
          every: { count: 6, unit: "week" },
          premier: "2027-01-02",
        },
      ],
    }),
  ).toBe("Vaccin : chaque année ; Griffes : toutes les 6 semaines");
});
