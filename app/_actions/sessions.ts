"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { neonAuth } from "@/lib/auth/server";
import { jetonsARevoquer } from "@/lib/auth/sessions";
import { lireMesSessions } from "../_lib/sessions";

const identifiant = z.string().min(1).max(200);

const INJOIGNABLE =
  "Impossible de joindre le service de connexion. Réessaie dans un moment.";

/**
 * Ferme une de mes sessions (`id`), ou toutes les autres (`null`). Le jeton
 * est retrouvé ici, parmi MES sessions : un identifiant venu d'ailleurs ne
 * ferme rien. Rend `null` si c'est fait, sinon ce qui ne va pas.
 */
async function fermer(cible: string | null): Promise<string | null> {
  const lues = await lireMesSessions().catch(() => null);

  if (lues === null) {
    return INJOIGNABLE;
  }

  const { sessions, courante } = lues;
  const jetons = jetonsARevoquer(sessions, courante, cible);

  if (cible !== null && jetons.length === 0) {
    return "Cette session n'existe plus, ou c'est celle de cet appareil.";
  }

  const resultats = await Promise.all(
    jetons.map(token => neonAuth().revokeSession({ token })),
  );

  revalidatePath("/reglages");
  revalidatePath("/reglages/appareils");

  return resultats.some(r => r.error)
    ? "Une session n'a pas pu être fermée. Réessaie."
    : null;
}

/** « Déconnecter » sur une session de la liste. */
export async function deconnecterSession(id: unknown): Promise<string | null> {
  const lu = identifiant.safeParse(id);

  if (!lu.success) {
    return "Session introuvable.";
  }

  return fermer(lu.data);
}

/** « Déconnecter tous les autres appareils ». */
export async function deconnecterAutres(): Promise<string | null> {
  return fermer(null);
}
