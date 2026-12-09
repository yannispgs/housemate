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
import { occurrenceACocher } from "@/lib/data/views";
import { fromISO, type PlainDate, toISO } from "@/lib/domain/plain-date";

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
 * date de l'intervention. Rend `null` si c'est enregistré, sinon ce qui ne
 * va pas.
 */
export async function intervenir(
  champs: ChampsIntervention,
): Promise<string | null> {
  const saisie = lire(interventionSaisie, { ...champs });

  if (!saisie.ok) {
    return Object.values(saisie.erreurs)[0] ?? "Saisie invalide.";
  }

  const today = aujourdhuiAParis();
  const invalide = interventionValide(saisie.valeur, today);

  if (invalide !== null) {
    return invalide;
  }

  const { valeur } = saisie;

  const erreur = await enMonNom(async tx => {
    const rows = await listerEcheances(tx);
    const { echeances: entretien } = await lireCarnet(tx, valeur.ficheId);
    const echeances = valeur.echeances.flatMap(({ id, occurrence: vue }) => {
      const row = rows.find(r => r.id === id);
      const occurrence: PlainDate | null =
        row === undefined || !entretien.includes(id)
          ? null
          : occurrenceACocher(row, today);

      return occurrence === null || toISO(occurrence) !== vue
        ? []
        : [{ id, occurrence }];
    });

    // Cochée par quelqu'un d'autre entre-temps, l'occurrence montrée n'est
    // plus celle à cocher : ne rien enregistrer, plutôt que de cocher la
    // suivante ou d'omettre une ligne.
    if (echeances.length < valeur.echeances.length) {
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
