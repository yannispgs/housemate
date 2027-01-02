/**
 * What the add forms offer without authentication: the demonstration's fiches,
 * under made-up identifiers. Nothing is saved (`app/_actions/ajout.ts`).
 */
import { categoriesProposees, emplacementsProposes } from "@/lib/data/saisie";
import { DEMO_RECORDS } from "./data";

/** An identifier shaped like a real one, as the forms' checks expect. */
export const identifiant = (rang: number) =>
  `00000000-0000-4000-8000-${String(rang).padStart(12, "0")}`;

/** The fiche an addition claims to have created. */
export const FICHE_DEMO = identifiant(0);

const lues = DEMO_RECORDS.map((fiche, rang) => ({
  id: identifiant(rang + 1),
  titre: fiche.title,
  nature: fiche.nature,
}));

export const SAISIE_DEMO = {
  fiches: lues.map(({ id, titre }) => ({ id, titre })),
  entretenues: lues
    .filter(f => f.nature === "Véhicule" || f.nature === "Équipement")
    .map(({ id, titre, nature }) => ({
      id,
      titre,
      vehicule: nature === "Véhicule",
    })),
  categories: categoriesProposees([]),
  emplacements: emplacementsProposes([]),
  marques: [] as readonly string[],
};
