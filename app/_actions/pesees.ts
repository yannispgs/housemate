"use server";

import { revalidatePath } from "next/cache";
import { demoEnabled } from "@/demo/mode";
import { lire, peseeSaisie, peseeValide } from "@/lib/data/saisie";
import { enMonNom } from "@/lib/data/server";
import { noterPesee } from "@/lib/data/store";
import { aujourdhuiAParis } from "@/lib/data/today";
import { fromISO } from "@/lib/domain/plain-date";

/**
 * « Noter une pesée » on a pet's fiche, the weight typed in kilograms.
 * Returns `null` once saved, otherwise what is wrong.
 */
export async function peser(
  ficheId: string,
  le: string,
  poids: string,
): Promise<string | null> {
  const saisie = lire(peseeSaisie, { ficheId, le, poids });

  if (!saisie.ok) {
    return Object.values(saisie.erreurs)[0] ?? "Saisie invalide.";
  }

  const { valeur } = saisie;

  if (!peseeValide(valeur, aujourdhuiAParis())) {
    return "La date ne peut pas être dans le futur.";
  }

  // Demonstration: nothing to write into.
  if (demoEnabled()) {
    return null;
  }

  const notee = await enMonNom(tx =>
    noterPesee(tx, valeur.ficheId, fromISO(valeur.le), valeur.poids),
  );

  if (!notee) {
    return "Cette fiche n'accepte plus de pesée. Recharge la page.";
  }

  revalidatePath(`/fiches/${valeur.ficheId}`);

  return null;
}
