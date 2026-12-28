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

describe("l'arrosage d'une plante qui change de type (13/12/2026)", () => {
  const citronnier: Attribut[] = [
    {
      libelle: "Arrosage",
      type: "arrosage",
      valeur: [
        { du: 5, au: 10, volume: "copieux", every: { count: 3, unit: "week" } },
      ],
    },
  ];

  it("annonce le rappel d'arrosage arrêté, et l'arrosage gardé en lecture seule", () => {
    expect(
      consequencesDuReclassement(
        "plante",
        "equipement",
        "Citronnier",
        citronnier,
        ["Arroser — Citronnier (copieux)"],
      ),
    ).toEqual([
      "La veille gel ne la surveille plus, et la section Plantation disparaît.",
      "« Arroser — Citronnier (copieux) » s'arrête.",
      "Ses infos (Arrosage) restent visibles, en lecture seule.",
      "Rien n'est effacé : tout revient si elle redevient « Plante ».",
    ]);
  });
});

describe("un animal qui change de type (14/12/2026)", () => {
  const noisette: Attribut[] = [
    { libelle: "Espèce", type: "texte", valeur: "Lapin" },
    { libelle: "Naissance", type: "mois", valeur: "2020-06" },
    {
      libelle: "Soins suivis",
      type: "soins",
      valeur: [
        {
          cle: "vaccin",
          every: { count: 1, unit: "year" },
          premier: "2027-05-03",
        },
      ],
    },
  ];
  const enCours = ["Vaccin — Noisette"];

  it("annonce les soins qui s'arrêtent", () => {
    expect(
      consequencesDuReclassement(
        "animal",
        "lieu",
        "Noisette",
        noisette,
        enCours,
      ),
    ).toEqual([
      "Ses sections Soins réguliers, Carnet de santé et Poids disparaissent.",
      "« Vaccin — Noisette » s'arrête.",
      "Ses infos (Espèce, Naissance, Soins suivis) restent visibles, en lecture seule.",
      "Rien n'est effacé : tout revient si elle redevient « Animal ».",
    ]);
  });

  it("⚠️ annonce les sections perdues, même sans rien de renseigné", () => {
    expect(
      consequencesDuReclassement("animal", "lieu", "Noisette", [], []),
    ).toEqual([
      "Ses sections Soins réguliers, Carnet de santé et Poids disparaissent.",
      "Rien n'est effacé : tout revient si elle redevient « Animal ».",
    ]);
  });

  it("ne dit pas en lecture seule l'espèce, qu'une plante a aussi", () => {
    expect(
      consequencesDuReclassement(
        "animal",
        "plante",
        "Noisette",
        noisette,
        enCours,
      ),
    ).toContain(
      "Ses infos (Naissance, Soins suivis) restent visibles, en lecture seule.",
    );
  });
});
