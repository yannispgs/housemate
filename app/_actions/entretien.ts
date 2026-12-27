"use server";

import { revalidatePath } from "next/cache";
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
  lireCarnet,
  listerEcheances,
  noterIntervention,
  remplacerConsommable,
} from "@/lib/data/store";
import { aujourdhuiAParis } from "@/lib/data/today";
import { echeancesACocher } from "@/lib/data/views";
import { fromISO } from "@/lib/domain/plain-date";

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

  const enregistre = await enMonNom(tx =>
    remplacerConsommable(
      tx,
      saisie.valeur.consommableId,
      fromISO(saisie.valeur.le),
      saisie.valeur.compteur,
    ),
  );

  if (!enregistre) {
    return "Cette fiche est archivée.";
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

  const erreur = await enMonNom(async tx => {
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

    return id === null ? "Cette fiche est archivée." : null;
  });

  if (erreur === null) {
    revalidatePath("/");
    revalidatePath("/a-venir");
    revalidatePath(`/fiches/${valeur.ficheId}`);
  }

  return erreur;
}
