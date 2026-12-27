"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  enregistrerAbonnement,
  retirerAbonnement,
} from "@/lib/data/push-store";
import { reglagesSaisis } from "@/lib/data/resumes";
import { enregistrerReglagesResumes } from "@/lib/data/resumes-store";
import { enMonNom } from "@/lib/data/server";
import { estServicePush } from "@/lib/data/web-push";

/** The Notifications section of the settings: the table and my summaries (§ 6). */
export async function enregistrerResumes(saisie: unknown): Promise<void> {
  const reglages = reglagesSaisis.parse(saisie);

  await enMonNom(tx => enregistrerReglagesResumes(tx, reglages));

  revalidatePath("/reglages");
}

const adresse = z.url({ protocol: /^https$/ });

const abonnement = z.object({
  endpoint: adresse.refine(estServicePush, {
    error: "Service de push inconnu.",
  }),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});

/** « Activer sur cet appareil »: the subscription the browser created. */
export async function abonnerAppareil(saisie: unknown): Promise<void> {
  const valeur = abonnement.parse(saisie);

  await enMonNom(tx => enregistrerAbonnement(tx, valeur));
}

/** « Désactiver sur cet appareil »: whatever its push service. */
export async function desabonnerAppareil(endpoint: unknown): Promise<void> {
  const valeur = adresse.parse(endpoint);

  await enMonNom(tx => retirerAbonnement(tx, valeur));
}
