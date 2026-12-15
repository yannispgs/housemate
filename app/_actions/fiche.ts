"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { avecMarqueConnue, lireInfos } from "@/lib/data/infos";
import {
  arrosageSaisie,
  categorieConnue,
  categoriesProposees,
  emplacementConnu,
  emplacementsProposes,
  lire,
  marquesConnues,
  planteSaisie,
  reclassementSaisie,
  titreSaisie,
} from "@/lib/data/saisie";
import { enMonNom } from "@/lib/data/server";
import {
  archiverFiche,
  deriver,
  listerCategories,
  listerEmplacements,
  listerMarques,
  modifierArrosage,
  modifierInfos,
  modifierPlante,
  natureDeFiche,
  reclasserFiche,
  renommerFiche,
  restaurerFiche,
  supprimerFiche,
} from "@/lib/data/store";
import type { PeriodeArrosage } from "@/lib/domain/arrosage";

const INTROUVABLE = "Fiche introuvable.";

function rafraichir(ficheId: string): void {
  revalidatePath(`/fiches/${ficheId}`);
  revalidatePath("/inventaire");
  revalidatePath("/");
  revalidatePath("/a-venir");
}

/**
 * Renommer une fiche (§ 4.2, décision du 25/10/2026). Rend `null` si c'est
 * enregistré, sinon ce qui ne va pas.
 */
export async function renommer(
  ficheId: string,
  titre: string,
): Promise<string | null> {
  const id = z.uuid().safeParse(ficheId);
  const saisie = lire(titreSaisie, { titre });

  if (!id.success) {
    return INTROUVABLE;
  }

  if (!saisie.ok) {
    return Object.values(saisie.erreurs)[0] ?? "Saisie invalide.";
  }

  const fait = await enMonNom(async tx => {
    const renommee = await renommerFiche(tx, id.data, saisie.valeur.titre);

    // Une échéance dérivée porte le nom de sa fiche : elle le suit.
    if (renommee) {
      await deriver(tx, id.data);
    }

    return renommee;
  });

  if (!fait) {
    return INTROUVABLE;
  }

  rafraichir(id.data);

  return null;
}

/**
 * Changer le type et la catégorie d'une fiche (décision du 09/12/2026) : ce
 * qui découlait de l'ancien type s'arrête, sans rien effacer. Rend `null` si
 * c'est enregistré, sinon ce qui ne va pas.
 */
export async function reclasser(
  ficheId: string,
  champs: Readonly<{ nature: string; categorie: string }>,
): Promise<string | null> {
  const id = z.uuid().safeParse(ficheId);
  const saisie = lire(reclassementSaisie, champs);

  if (!id.success) {
    return INTROUVABLE;
  }

  if (!saisie.ok) {
    return Object.values(saisie.erreurs)[0] ?? "Saisie invalide.";
  }

  const { nature, categorie } = saisie.valeur;
  const fait = await enMonNom(async tx => {
    // « cuisine » rejoint « Cuisine », comme à la création (§ 5.4).
    const connue = categorieConnue(
      categorie,
      categoriesProposees(await listerCategories(tx)),
    );
    const reclassee = await reclasserFiche(tx, id.data, nature, connue);

    // La garantie d'un équipement, le renouvellement d'un document : ils
    // s'arrêtent ou reviennent avec le type.
    if (reclassee) {
      await deriver(tx, id.data);
    }

    return reclassee;
  });

  if (!fait) {
    return INTROUVABLE;
  }

  rafraichir(id.data);

  return null;
}

/** Les champs de la section « Plantation », tels que saisis. */
export interface ChampsPlantation {
  readonly potOuTerre: string;
  readonly emplacement: string;
  readonly seuilDegats: string;
  readonly seuilMort: string;
  readonly seuilDegatsChaleur: string;
  readonly seuilMortChaleur: string;
}

/**
 * En pot ou en terre, l'emplacement et les seuils de gel et de chaleur d'une
 * plante (§ 12.2, § 12.4). Un emplacement qui ne diffère d'un connu que par la casse
 * est ramené à celui-ci.
 */
export async function situer(
  ficheId: string,
  champs: ChampsPlantation,
): Promise<string | null> {
  const id = z.uuid().safeParse(ficheId);
  const saisie = lire(planteSaisie, { ...champs });

  if (!id.success) {
    return INTROUVABLE;
  }

  if (!saisie.ok) {
    return Object.values(saisie.erreurs)[0] ?? "Saisie invalide.";
  }

  const fait = await enMonNom(async tx =>
    modifierPlante(tx, id.data, {
      pot: saisie.valeur.potOuTerre,
      seuilDegats: saisie.valeur.seuilDegats,
      seuilMort: saisie.valeur.seuilMort,
      seuilDegatsChaleur: saisie.valeur.seuilDegatsChaleur,
      seuilMortChaleur: saisie.valeur.seuilMortChaleur,
      emplacement: emplacementConnu(
        saisie.valeur.emplacement,
        emplacementsProposes(await listerEmplacements(tx)),
      ),
    }),
  );

  if (!fait) {
    return INTROUVABLE;
  }

  rafraichir(id.data);

  return null;
}

/**
 * A plant's watering periods (decision of 13/12/2026): the « Arroser »
 * reminders follow, one per period with an interval of 14 days or more.
 * Returns `null` when saved, otherwise what is wrong.
 */
export async function arroser(
  ficheId: string,
  periodes: unknown,
): Promise<string | null> {
  const id = z.uuid().safeParse(ficheId);
  const saisie = lire(arrosageSaisie, { periodes });

  if (!id.success) {
    return INTROUVABLE;
  }

  if (!saisie.ok) {
    return Object.values(saisie.erreurs)[0] ?? "Saisie invalide.";
  }

  const fait = await enMonNom(tx =>
    modifierArrosage(tx, id.data, saisie.valeur.periodes as PeriodeArrosage[]),
  );

  if (!fait) {
    return INTROUVABLE;
  }

  rafraichir(id.data);

  return null;
}

/**
 * Archiver une fiche qui a des données (§ 4.5) : elle quitte la vue
 * courante, ses échéances s'arrêtent, rien n'est effacé.
 */
export async function archiver(ficheId: string): Promise<string | null> {
  const id = z.uuid().safeParse(ficheId);

  if (!id.success || !(await enMonNom(tx => archiverFiche(tx, id.data)))) {
    return INTROUVABLE;
  }

  rafraichir(id.data);

  return null;
}

/** Remettre une fiche archivée dans la vue courante. */
export async function restaurer(ficheId: string): Promise<string | null> {
  const id = z.uuid().safeParse(ficheId);

  if (!id.success || !(await enMonNom(tx => restaurerFiche(tx, id.data)))) {
    return INTROUVABLE;
  }

  rafraichir(id.data);

  return null;
}

/**
 * Supprimer une fiche vide (décision du foyer, 07/12/2026). Une fiche qui a
 * des données ne se supprime pas : on propose de l'archiver.
 */
export async function supprimer(ficheId: string): Promise<string | null> {
  const id = z.uuid().safeParse(ficheId);

  if (!id.success) {
    return INTROUVABLE;
  }

  const issue = await enMonNom(tx => supprimerFiche(tx, id.data));

  if (issue === "introuvable") {
    return INTROUVABLE;
  }

  if (issue === "a-des-donnees") {
    return "Cette fiche a des données : elle ne peut plus être supprimée, archive-la.";
  }

  rafraichir(id.data);

  return null;
}

/**
 * Les infos de base d'une fiche (§ 4.1, décisions du 27/10/2026), et les
 * échéances qui en dérivent. Rend `null` si c'est enregistré, sinon les
 * erreurs par champ (`formulaire` : la fiche elle-même).
 */
export async function renseigner(
  ficheId: string,
  saisie: Readonly<Record<string, string>>,
): Promise<Readonly<Record<string, string>> | null> {
  const id = z.uuid().safeParse(ficheId);

  if (!id.success) {
    return { formulaire: INTROUVABLE };
  }

  const erreurs = await enMonNom(async tx => {
    const nature = await natureDeFiche(tx, id.data);

    if (nature === null) {
      return { formulaire: INTROUVABLE };
    }

    const lu = lireInfos(nature, saisie);

    if (!lu.ok) {
      return lu.erreurs;
    }

    await modifierInfos(
      tx,
      id.data,
      avecMarqueConnue(lu.valeur, marquesConnues(await listerMarques(tx))),
    );

    return null;
  });

  if (erreurs === null) {
    rafraichir(id.data);
  }

  return erreurs;
}
