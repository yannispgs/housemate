"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { controleSaisie, lire } from "@/lib/data/saisie";
import { enMonNom } from "@/lib/data/server";
import {
  annulerCompletions,
  completer,
  listerEcheances,
} from "@/lib/data/store";
import { aujourdhuiAParis } from "@/lib/data/today";
import { controleACocher, occurrenceAFaire } from "@/lib/data/views";
import { fromISO } from "@/lib/domain/plain-date";

const id = z.uuid();

/**
 * « Fait » sur une carte de l'accueil : coche l'occurrence en cours,
 * aujourd'hui. Rend l'id de la complétion (pour « Annuler »), ou `null` s'il
 * n'y avait rien à cocher.
 */
export async function cocher(echeanceId: string): Promise<string | null> {
  const echeance = id.parse(echeanceId);
  const today = aujourdhuiAParis();
  const completion = await enMonNom(async tx => {
    const row = (await listerEcheances(tx)).find(r => r.id === echeance);

    // Une version de l'app d'avant le 14/12/2026 coche un contrôle technique
    // sans demander sa date : une erreur la fait réafficher la carte, là où
    // `null` la laisserait croire le contrôle noté.
    if (row?.controle) {
      throw new Error("Un contrôle technique se note avec sa date.");
    }

    const occurrence = row && occurrenceAFaire(row, today);

    return occurrence ? completer(tx, echeance, occurrence, today) : null;
  });

  revalidatePath("/");
  revalidatePath("/a-venir");

  return completion;
}

/**
 * « Fait » sur un contrôle technique, une fois la date du passage et les
 * défauts confirmés (décision du 14/12/2026). La date peut être passée : un
 * contrôle se note souvent après coup, même avant son préavis. Rend `null`
 * si c'est enregistré, sinon ce qui ne va pas.
 */
export async function controler(
  echeanceId: string,
  limite: string,
  le: string,
  note: string,
): Promise<string | null> {
  const saisie = lire(controleSaisie, { echeanceId, limite, le, note });

  if (!saisie.ok) {
    return Object.values(saisie.erreurs)[0] ?? "Saisie invalide.";
  }

  const { echeanceId: id, note: defauts } = saisie.valeur;
  const faitLe = fromISO(saisie.valeur.le);
  const erreur = await enMonNom(async tx => {
    const row = (await listerEcheances(tx)).find(r => r.id === id);
    const cible = controleACocher(
      row,
      saisie.valeur.limite,
      faitLe,
      aujourdhuiAParis(),
    );

    if ("erreur" in cible) {
      return cible.erreur;
    }

    await completer(tx, id, cible.occurrence, faitLe, defauts ?? null);

    return null;
  });

  revalidatePath("/");
  revalidatePath("/a-venir");

  return erreur;
}

/** « Annuler » : annule les complétions faites depuis l'accueil. */
export async function annuler(completionIds: readonly string[]): Promise<void> {
  const ids = z.array(id).parse(completionIds);

  await enMonNom(tx => annulerCompletions(tx, ids));

  revalidatePath("/");
  revalidatePath("/a-venir");
}
