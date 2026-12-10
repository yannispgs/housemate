import { describe, expect, it } from "vitest";
import { consequencesDuReclassement } from "@/lib/data/reclassement";
import type { Attribut } from "@/lib/data/saisie";

const tele: Attribut[] = [
  { libelle: "Marque", type: "texte", valeur: "Samsung" },
  { libelle: "Date d'achat", type: "date", valeur: "2025-03-12" },
  {
    libelle: "Durée de garantie",
    type: "duree",
    valeur: { count: 2, unit: "year" },
  },
];

describe("consequencesDuReclassement", () => {
  it("ne dit rien si le type ne change pas", () => {
    expect(
      consequencesDuReclassement("equipement", "equipement", "Télé", tele, []),
    ).toEqual([]);
  });

  it("ne dit rien quand rien ne découle de l'ancien type", () => {
    expect(
      consequencesDuReclassement("lieu", "sejour", "Gîte", [], []),
    ).toEqual([]);
    expect(
      consequencesDuReclassement("personne", "animal", "Rex", [], []),
    ).toEqual([]);
  });

  it("annonce la garantie arrêtée et les infos gardées en lecture seule", () => {
    expect(
      consequencesDuReclassement("equipement", "vehicule", "Télé", tele, [
        "Fin de garantie — Télé",
      ]),
    ).toEqual([
      "« Fin de garantie — Télé » s'arrête.",
      "Ses infos (Marque, Date d'achat, Durée de garantie) restent visibles, en lecture seule.",
      "Rien n'est effacé : tout revient si elle redevient « Équipement ».",
    ]);
  });

  it("annonce le renouvellement arrêté d'un document", () => {
    const papiers: Attribut[] = [
      { libelle: "Date d'expiration", type: "date", valeur: "2027-01-01" },
    ];

    expect(
      consequencesDuReclassement("document", "contrat", "Passeport", papiers, [
        "Renouveler — Passeport",
      ]),
    ).toEqual([
      "« Renouveler — Passeport » s'arrête.",
      "Ses infos (Date d'expiration) restent visibles, en lecture seule.",
      "Rien n'est effacé : tout revient si elle redevient « Document ».",
    ]);
  });

  it("n'annonce pas un renouvellement qui n'existe pas : le manuel continue", () => {
    const papiers: Attribut[] = [
      { libelle: "Date d'expiration", type: "date", valeur: "2027-01-01" },
    ];

    expect(
      consequencesDuReclassement("document", "contrat", "Passeport", papiers, [
        "Passeport à renouveler",
      ]),
    ).toEqual([
      "Ses infos (Date d'expiration) restent visibles, en lecture seule.",
      "Rien n'est effacé : tout revient si elle redevient « Document ».",
    ]);
  });

  it("arrête les rappels d'anniversaire d'une personne qui a sa date", () => {
    const naissance: Attribut[] = [
      {
        libelle: "Date de naissance",
        type: "jour",
        valeur: { jour: 3, mois: 5, annee: null },
      },
    ];

    expect(
      consequencesDuReclassement("personne", "animal", "Rex", naissance, []),
    ).toEqual([
      "Les rappels d'anniversaire s'arrêtent.",
      "Ses infos (Date de naissance) restent visibles, en lecture seule.",
      "Rien n'est effacé : tout revient si elle redevient « Personne ».",
    ]);
  });

  it("sort une plante de la veille gel, avec ses infos de plantation", () => {
    const olivier: Attribut[] = [
      { libelle: "Espèce", type: "texte", valeur: "Olea europaea" },
      { libelle: "Pot ou terre", type: "texte", valeur: "En pot" },
    ];

    expect(
      consequencesDuReclassement(
        "plante",
        "equipement",
        "Olivier",
        olivier,
        [],
      ),
    ).toEqual([
      "La veille gel ne la surveille plus, et la section Plantation disparaît.",
      "Ses infos (Espèce, Pot ou terre) restent visibles, en lecture seule.",
      "Rien n'est effacé : tout revient si elle redevient « Plante ».",
    ]);
  });
});
