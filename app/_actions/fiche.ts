"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { demoEnabled } from "@/demo/mode";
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
import { aujourdhuiAParis } from "@/lib/data/today";
import type { PeriodeArrosage } from "@/lib/domain/arrosage";

const INTROUVABLE = "Fiche introuvable.";

function rafraichir(ficheId: string): void {
  revalidatePath(`/fiches/${ficheId}`);
  revalidatePath("/inventaire");
  revalidatePath("/");
  revalidatePath("/a-venir");
}

/**
 * Rename a fiche (§ 4.2, decision of 25/10/2026). Returns `null` if it is
 * saved, otherwise what is wrong.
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

  // Demonstration: nothing to write into.
  if (demoEnabled()) {
    return null;
  }

  const fait = await enMonNom(async tx => {
    const renommee = await renommerFiche(tx, id.data, saisie.valeur.titre);

    // A derived échéance carries its fiche's name: it follows it.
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
 * Change a fiche's type and category (decision of 09/12/2026): what
 * followed from the old type stops, nothing is erased. Returns `null` if
 * it is saved, otherwise what is wrong.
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

  // Demonstration: nothing to write into.
  if (demoEnabled()) {
    return null;
  }

  const { nature, categorie } = saisie.valeur;
  const fait = await enMonNom(async tx => {
    // « cuisine » joins « Cuisine », as at creation (§ 5.4).
    const connue = categorieConnue(
      categorie,
      categoriesProposees(await listerCategories(tx)),
    );
    const reclassee = await reclasserFiche(tx, id.data, nature, connue);

    // An equipment's warranty, a document's renewal: they stop or come back
    // with the type.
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

/** The « Plantation » section's fields, as entered. */
export interface ChampsPlantation {
  readonly potOuTerre: string;
  readonly emplacement: string;
  readonly seuilDegats: string;
  readonly seuilMort: string;
  readonly seuilDegatsChaleur: string;
  readonly seuilMortChaleur: string;
}

/**
 * Potted or in the ground, the location and the frost and heat thresholds of a
 * plant (§ 12.2, § 12.4). A location that differs from a known one only by case
 * is brought back to it.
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

  // Demonstration: nothing to write into.
  if (demoEnabled()) {
    return null;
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

  // Demonstration: nothing to write into.
  if (demoEnabled()) {
    return null;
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
 * Archive a fiche that has data (§ 4.5): it leaves the current view,
 * its échéances stop, nothing is erased.
 */
export async function archiver(ficheId: string): Promise<string | null> {
  const id = z.uuid().safeParse(ficheId);

  if (!id.success || !(await enMonNom(tx => archiverFiche(tx, id.data)))) {
    return INTROUVABLE;
  }

  rafraichir(id.data);

  return null;
}

/** Put an archived fiche back in the current view. */
export async function restaurer(ficheId: string): Promise<string | null> {
  const id = z.uuid().safeParse(ficheId);

  if (!id.success || !(await enMonNom(tx => restaurerFiche(tx, id.data)))) {
    return INTROUVABLE;
  }

  rafraichir(id.data);

  return null;
}

/**
 * Delete an empty fiche (household decision, 07/12/2026). A fiche that has
 * data is not deleted: archiving is offered.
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
 * A fiche's basic info (§ 4.1, decisions of 27/10/2026), and the
 * échéances derived from it. Returns `null` if saved, otherwise the
 * errors per field (`formulaire`: the fiche itself).
 */
export async function renseigner(
  ficheId: string,
  saisie: Readonly<Record<string, string>>,
): Promise<Readonly<Record<string, string>> | null> {
  const id = z.uuid().safeParse(ficheId);

  if (!id.success) {
    return { formulaire: INTROUVABLE };
  }

  // Demonstration: nothing to write into.
  if (demoEnabled()) {
    return null;
  }

  const erreurs = await enMonNom(async tx => {
    const fiche = await natureDeFiche(tx, id.data);

    if (fiche === null) {
      return { formulaire: INTROUVABLE };
    }

    const lu = lireInfos(
      fiche.nature,
      saisie,
      aujourdhuiAParis(),
      fiche.attributs,
    );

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
