import { describe, expect, it } from "vitest";
import { instantane, type Ligne, TABLES, type Table } from "./instantane";
import { enMarkdown } from "./markdown";

function tables(partiel: Partial<Record<Table, Ligne[]>>) {
  return instantane({
    ...(Object.fromEntries(TABLES.map(t => [t, []])) as unknown as Record<
      Table,
      Ligne[]
    >),
    ...partiel,
  });
}

describe("enMarkdown", () => {
  it("range tout sous sa fiche", () => {
    const md = enMarkdown(
      tables({
        fiches: [
          {
            id: "f1",
            titre: "Voiture",
            nature: "objet",
            categorie: "vehicule",
            attributs: [
              { libelle: "Marque", type: "texte", valeur: "Renault" },
              {
                libelle: "1re immatriculation",
                type: "date",
                valeur: "2019-04-02",
              },
              {
                libelle: "Garantie",
                type: "duree",
                valeur: { count: 2, unit: "year" },
              },
              { libelle: "Options", type: "texte", valeur: ["gps"] },
              {
                libelle: "Puissance",
                type: "nombre",
                valeur: 100,
                unite: "ch",
              },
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
              {
                libelle: "Seuil de dégâts",
                type: "temperature",
                valeur: -5,
              },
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
                ],
              },
            ],
            archivee_le: null,
          },
        ],
        pieces_jointes: [
          { id: "p1", fiche_id: "f1", nom: "carte-grise.pdf" },
          {
            id: "p2",
            fiche_id: "f1",
            nom: "ordonnance.pdf",
            intervention_id: "i2",
          },
        ],
        echeances: [
          {
            id: "e1",
            fiche_id: "f1",
            titre: "Contrôle technique",
            importance: "critique",
            tenue: "ferme",
            recurrence: { every: 2, unit: "year" },
            archivee_le: null,
          },
        ],
        completions: [
          {
            id: "c2",
            echeance_id: "e1",
            faite_le: "2026-03-02",
            occurrence: "2026-03-01",
            annulee: true,
            note: null,
          },
          {
            id: "c3",
            echeance_id: "e1",
            faite_le: "2026-01-10",
            occurrence: "2026-01-10",
            intervention_id: "i2",
            annulee: false,
            note: null,
          },
          {
            id: "c4",
            echeance_id: "e1",
            faite_le: "2026-01-10",
            occurrence: "2026-01-10",
            corrige: "c3",
            annulee: true,
            note: null,
          },
          {
            id: "c1",
            echeance_id: "e1",
            faite_le: "2024-02-27",
            occurrence: "2024-03-01",
            intervention_id: "i1",
            annulee: false,
            note: "OK sans contre-visite",
          },
        ],
        consommables: [
          {
            id: "k1",
            fiche_id: "f1",
            intitule: "Vidange",
            duree_compteur: 15000,
            duree_nombre: 1,
            duree_unite: "year",
          },
          {
            id: "k2",
            fiche_id: "f1",
            intitule: "Essuie-glaces",
            duree_compteur: null,
            duree_nombre: 6,
            duree_unite: "month",
          },
        ],
        remplacements: [
          {
            id: "r2",
            consommable_id: "k1",
            fait_le: "2026-01-10",
            compteur: 61000,
            intervention_id: "i2",
          },
          {
            id: "r1",
            consommable_id: "k1",
            fait_le: "2025-01-12",
            compteur: null,
          },
        ],
        interventions: [
          {
            id: "i2",
            fiche_id: "f1",
            fait_le: "2026-01-10",
            compteur: 61000,
            cout: 320.5,
            note: "Tout va bien.\nÀ revoir en juin.",
          },
          {
            id: "i1",
            fiche_id: "f1",
            fait_le: "2024-02-27",
            compteur: null,
            cout: null,
          },
        ],
        lignes_libres: [
          { id: "l1", intervention_id: "i2", libelle: "Plaquettes AR" },
        ],
        releves: [
          {
            id: "v2",
            fiche_id: "f1",
            le: "2026-09-01",
            valeur: 64000,
            attribut: "kilometrage",
          },
          {
            id: "v1",
            fiche_id: "f1",
            le: "2026-01-10",
            valeur: 61000,
            attribut: "kilometrage",
          },
        ],
      }),
      "2026-10-22",
    );

    expect(md).toBe(
      [
        "# Export HouseMate du 2026-10-22",
        "",
        "Format housemate-export 4. La référence est `export.json` ; ce fichier n'en est qu'une lecture.",
        "",
        "## Voiture",
        "",
        "objet, vehicule",
        "",
        "### Attributs",
        "",
        "- Marque : Renault",
        "- 1re immatriculation : 2019-04-02",
        "- Garantie : 2 year",
        '- Options : ["gps"]',
        "- Puissance : 100 ch",
        "- Naissance : juin 2020",
        "- Soins suivis : Vaccin : chaque année",
        "- Seuil de dégâts : −5\u00a0°C",
        "- Arrosage : 5→10 : 3 day, copieux",
        "",
        "### Pièces jointes",
        "",
        "- carte-grise.pdf → `pieces/p1.pdf.age`",
        "- ordonnance.pdf → `pieces/p2.pdf.age` (intervention du 2026-01-10)",
        "",
        "### Échéances",
        "",
        "- **Contrôle technique** — critique, ferme",
        '  - récurrence : `{"every":2,"unit":"year"}`',
        "  - fait le 2024-02-27 (échéance du 2024-03-01) — OK sans contre-visite",
        "  - fait le 2026-01-10 (échéance du 2026-01-10)",
        "  - fait le 2026-01-10 (échéance du 2026-01-10), annulé",
        "  - fait le 2026-03-02 (échéance du 2026-03-01), annulé",
        "",
        "### Consommables",
        "",
        "- **Vidange** — tous les 15000 au compteur ou 1 year",
        "  - remplacé le 2025-01-12",
        "  - remplacé le 2026-01-10 à 61000",
        "- **Essuie-glaces** — tous les 6 month",
        "",
        "### Interventions",
        "",
        "- 2024-02-27",
        "  - fait : Contrôle technique",
        "- 2026-01-10 · 61000 au compteur · 320.5 €",
        "  - remplacé : Vidange",
        "  - Plaquettes AR",
        "  - note : Tout va bien.",
        "    À revoir en juin.",
        "",
        "### Relevés",
        "",
        "- 2026-01-10 : 61000 (kilometrage)",
        "- 2026-09-01 : 64000 (kilometrage)",
        "",
      ].join("\n"),
    );
  });

  it("donne les pesées en kilos, pas dans l'unité du compteur", () => {
    const md = enMarkdown(
      tables({
        fiches: [{ id: "f1", titre: "Noisette", nature: "animal" }],
        releves: [
          {
            id: "v1",
            fiche_id: "f1",
            le: "2026-09-01",
            valeur: 2350,
            attribut: "poids",
          },
        ],
      }),
      "2026-10-22",
    );

    expect(md).toContain("- 2026-09-01 : 2,35\u00a0kg (poids)");
  });

  it("signale les archives, et garde les échéances sans fiche", () => {
    const md = enMarkdown(
      tables({
        fiches: [
          {
            id: "f1",
            titre: "Vieux frigo",
            nature: "objet",
            categorie: null,
            attributs: null,
            archivee_le: "2026-05-01",
          },
        ],
        consommables: [
          {
            id: "k1",
            fiche_id: "f1",
            intitule: "Filtre",
            duree_compteur: 500,
            duree_nombre: null,
            duree_unite: null,
          },
        ],
        echeances: [
          {
            id: "e1",
            fiche_id: null,
            titre: "Payer la cantine",
            importance: "important",
            tenue: "souple",
            recurrence: null,
            archivee_le: "2026-07-01",
          },
        ],
      }),
      "2026-10-22",
    );

    expect(md).toContain("objet, — — archivée le 2026-05-01");
    expect(md).not.toContain("### Attributs");
    expect(md).toContain("- **Filtre** — tous les 500 au compteur\n");
    expect(md).toContain(
      [
        "## Échéances sans fiche",
        "",
        "- **Payer la cantine** — important, souple, archivée le 2026-07-01",
        "  - récurrence : `—`",
      ].join("\n"),
    );
  });
});
