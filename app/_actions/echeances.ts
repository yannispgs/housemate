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
import { occurrenceACocher } from "@/lib/data/views";
import { compare, fromISO } from "@/lib/domain/plain-date";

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
    const occurrence = row && occurrenceACocher(row, today);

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
  le: string,
  note: string,
): Promise<string | null> {
  const saisie = lire(controleSaisie, { echeanceId, le, note });

  if (!saisie.ok) {
    return Object.values(saisie.erreurs)[0] ?? "Saisie invalide.";
  }

  const today = aujourdhuiAParis();
  const faitLe = fromISO(saisie.valeur.le);

  if (compare(faitLe, today) > 0) {
    return "La date ne peut pas être dans le futur.";
  }

  const enregistre = await enMonNom(async tx => {
    const row = (await listerEcheances(tx)).find(
      r => r.id === saisie.valeur.echeanceId,
    );
    const occurrence = row?.controle && occurrenceACocher(row, today, true);

    return occurrence
      ? completer(tx, row.id, occurrence, faitLe, saisie.valeur.note ?? null)
      : null;
  });

  if (enregistre === null) {
    return "Ce contrôle ne peut plus être noté ici : recharge la page.";
  }

  revalidatePath("/");
  revalidatePath("/a-venir");

  return null;
}

/** « Annuler » : annule les complétions faites depuis l'accueil. */
export async function annuler(completionIds: readonly string[]): Promise<void> {
  const ids = z.array(id).parse(completionIds);

  await enMonNom(tx => annulerCompletions(tx, ids));

  revalidatePath("/");
  revalidatePath("/a-venir");
}
