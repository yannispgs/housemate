"use server";

import { revalidatePath } from "next/cache";
import { demoEnabled } from "@/demo/mode";
import {
  type ChampsVisite,
  lire,
  visiteSaisie,
  visiteValide,
} from "@/lib/data/saisie";
import { enMonNom } from "@/lib/data/server";
import { aujourdhuiAParis } from "@/lib/data/today";
import { enregistrerVisite, type ResultatVisite } from "@/lib/data/visite";

/**
 * « Noter une visite » from a pet's health log (decision of 14/12/2026): the
 * reason, the care ticked, the cost and the note, all at once. Returns the
 * visit's id, to attach its file to it, or what is wrong.
 */
export async function noterVisite(
  champs: ChampsVisite,
): Promise<ResultatVisite> {
  const saisie = lire(visiteSaisie, { ...champs });

  if (!saisie.ok) {
    return {
      ok: false,
      erreur: Object.values(saisie.erreurs)[0] ?? "Saisie invalide.",
    };
  }

  const today = aujourdhuiAParis();
  const { valeur } = saisie;

  if (!visiteValide(valeur, today)) {
    return {
      ok: false,
      erreur: "La date ne peut pas être dans le futur.",
    };
  }

  // Demonstration: nothing to write into.
  if (demoEnabled()) {
    return { ok: true, interventionId: valeur.id ?? valeur.ficheId };
  }

  const resultat = await enMonNom(tx => enregistrerVisite(tx, valeur, today));

  if (resultat.ok) {
    revalidatePath("/");
    revalidatePath("/a-venir");
    revalidatePath(`/fiches/${valeur.ficheId}`);
  }

  return resultat;
}
