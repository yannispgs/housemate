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
 * « Fait » sur un consommable, une fois la date et le compteur confirmés
 * (§ 5.3). Rend `null` si c'est enregistré, sinon ce qui ne va pas.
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

  await enMonNom(tx =>
    remplacerConsommable(
      tx,
      saisie.valeur.consommableId,
      fromISO(saisie.valeur.le),
      saisie.valeur.compteur,
    ),
  );
  revalidatePath("/");
  revalidatePath("/a-venir");

  return null;
}

/**
 * « Noter une intervention » depuis le carnet (§ 5.3) : tout ce qui est
 * coché, d'un coup. Une échéance liée coche son occurrence en cours, à la
 * date de l'intervention ; un contrôle technique, avec ses défauts. Rend
 * `null` si c'est enregistré, sinon ce qui ne va pas.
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

    await noterIntervention(tx, {
      ficheId: valeur.ficheId,
      le: fromISO(valeur.le),
      compteur: valeur.compteur,
      cout: valeur.cout,
      consommables: valeur.consommables,
      echeances,
      libres: valeur.libres,
    });

    return null;
  });

  if (erreur === null) {
    revalidatePath("/");
    revalidatePath("/a-venir");
    revalidatePath(`/fiches/${valeur.ficheId}`);
  }

  return erreur;
}
