"use server";

import { revalidatePath } from "next/cache";
import { demoEnabled } from "@/demo/mode";
import {
  type ChampsIntervention,
  interventionSaisie,
  interventionValide,
  lire,
  remplacementSaisie,
  remplacementValide,
} from "@/lib/data/saisie";
import { enMonNom } from "@/lib/data/server";
import {
  ficheEstArchivee,
  lireCarnet,
  listerEcheances,
  noterIntervention,
  remplacerConsommable,
} from "@/lib/data/store";
import { aujourdhuiAParis } from "@/lib/data/today";
import { echeancesACocher } from "@/lib/data/views";
import { fromISO } from "@/lib/domain/plain-date";

const FICHE_ARCHIVEE = "Cette fiche est archivée.";

/**
 * « Done » on a consumable, once the date and the counter are confirmed
 * (§ 5.3). Returns `null` if it is saved, otherwise what is wrong.
 */
export async function remplacer(
  consommableId: string,
  le: string,
  compteur: string,
): Promise<string | null> {
  const saisie = lire(remplacementSaisie, { consommableId, le, compteur });

  if (!saisie.ok) {
    return Object.values(saisie.erreurs)[0] ?? "Saisie invalide.";
  }

  if (!remplacementValide(saisie.valeur, aujourdhuiAParis())) {
    return "La date ne peut pas être dans le futur.";
  }

  // Demonstration: nothing to write into.
  if (demoEnabled()) {
    return null;
  }

  const enregistre = await enMonNom(tx =>
    remplacerConsommable(
      tx,
      saisie.valeur.consommableId,
      fromISO(saisie.valeur.le),
      saisie.valeur.compteur,
    ),
  );

  if (!enregistre) {
    return FICHE_ARCHIVEE;
  }

  revalidatePath("/");
  revalidatePath("/a-venir");

  return null;
}

/**
 * « Noter une intervention » from the log (§ 5.3): everything ticked, in one
 * go. A linked échéance ticks its current occurrence, at the date of the
 * intervention; a technical inspection, with its defects. Returns `null` if
 * it is saved, otherwise what is wrong.
 */
export async function intervenir(
  champs: ChampsIntervention,
): Promise<string | null> {
  const saisie = lire(interventionSaisie, { ...champs });

  if (!saisie.ok) {
    return Object.values(saisie.erreurs)[0] ?? "Saisie invalide.";
  }

  const today = aujourdhuiAParis();
  const { valeur } = saisie;

  // Demonstration: nothing to write into.
  if (demoEnabled()) {
    return null;
  }

  const erreur = await enMonNom(async tx => {
    // Before the échéances: those of an archived fiche are no longer listed,
    // and a ticked one would pass for already done.
    if (await ficheEstArchivee(tx, valeur.ficheId)) {
      return FICHE_ARCHIVEE;
    }

    const carnet = await lireCarnet(tx, valeur.ficheId);
    const invalide = interventionValide(valeur, today, carnet.controles);

    if (invalide !== null) {
      return invalide;
    }

    const echeances = echeancesACocher(
      await listerEcheances(tx),
      carnet,
      valeur.echeances,
      today,
    );

    if (echeances === null) {
      return "Une échéance cochée vient d'être faite. Recharge la page.";
    }

    const id = await noterIntervention(tx, {
      ficheId: valeur.ficheId,
      le: fromISO(valeur.le),
      compteur: valeur.compteur,
      cout: valeur.cout,
      consommables: valeur.consommables,
      echeances,
      libres: valeur.libres,
    });

    return id === null ? FICHE_ARCHIVEE : null;
  });

  if (erreur === null) {
    revalidatePath("/");
    revalidatePath("/a-venir");
    revalidatePath(`/fiches/${valeur.ficheId}`);
  }

  return erreur;
}
