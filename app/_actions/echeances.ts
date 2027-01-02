"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { demoEnabled } from "@/demo/mode";
import { controleSaisie, lire, soinsSaisie } from "@/lib/data/saisie";
import { enMonNom } from "@/lib/data/server";
import {
  annulerCompletions,
  completer,
  listerEcheances,
} from "@/lib/data/store";
import { aujourdhuiAParis } from "@/lib/data/today";
import {
  controleACocher,
  occurrenceAFaire,
  type SoinEnvoye,
  soinsACocher,
} from "@/lib/data/views";
import { fromISO } from "@/lib/domain/plain-date";

const id = z.uuid();

/**
 * « Fait » on a home page card: ticks the current occurrence, today. Returns
 * the completion's id (for « Annuler »), or `null` if there was nothing to
 * tick.
 */
export async function cocher(echeanceId: string): Promise<string | null> {
  const echeance = id.parse(echeanceId);
  const today = aujourdhuiAParis();
  const completion = await enMonNom(async tx => {
    const row = (await listerEcheances(tx)).find(r => r.id === echeance);

    // A version of the app from before 14/12/2026 ticks an inspection without
    // asking for its date: an error makes it show the card again, where `null`
    // would let it believe the inspection was noted.
    if (row?.controle) {
      throw new Error("Un contrôle technique se note avec sa date.");
    }

    // The same goes for a pet's care, which asks for its real date.
    if (row?.soin) {
      throw new Error("Un soin se note avec sa date.");
    }

    const occurrence = row && occurrenceAFaire(row, today);

    return occurrence ? completer(tx, echeance, occurrence, today) : null;
  });

  revalidatePath("/");
  revalidatePath("/a-venir");

  return completion;
}

/**
 * « Fait » on a technical inspection, once its date and the defects are
 * confirmed (decision of 14/12/2026). The date may be past: an inspection is
 * often noted after the fact, even before its notice. Returns `null` if it is
 * recorded, otherwise what is wrong.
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

  // Demonstration: nothing to write into.
  if (demoEnabled()) {
    return null;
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

/**
 * « Fait » on pets' care, once the real date and the animals are confirmed
 * (decision of 14/12/2026): all of them, or none. Returns `null` if it is
 * recorded, otherwise what is wrong.
 */
export async function soigner(
  soins: readonly SoinEnvoye[],
  le: string,
): Promise<string | null> {
  const saisie = lire(soinsSaisie, { soins, le });

  if (!saisie.ok) {
    return Object.values(saisie.erreurs)[0] ?? "Saisie invalide.";
  }

  // Demonstration: nothing to write into.
  if (demoEnabled()) {
    return null;
  }

  const faitLe = fromISO(saisie.valeur.le);
  const erreur = await enMonNom(async tx => {
    const cible = soinsACocher(
      await listerEcheances(tx),
      saisie.valeur.soins,
      faitLe,
      aujourdhuiAParis(),
    );

    if ("erreur" in cible) {
      return cible.erreur;
    }

    for (const { id: echeance, occurrence } of cible.soins) {
      await completer(tx, echeance, occurrence, faitLe);
    }

    return null;
  });

  revalidatePath("/");
  revalidatePath("/a-venir");
  revalidatePath("/fiches/[id]", "page");

  return erreur;
}

/** « Annuler »: cancels the completions made from the home page. */
export async function annuler(completionIds: readonly string[]): Promise<void> {
  const ids = z.array(id).parse(completionIds);

  await enMonNom(tx => annulerCompletions(tx, ids));

  revalidatePath("/");
  revalidatePath("/a-venir");
}
