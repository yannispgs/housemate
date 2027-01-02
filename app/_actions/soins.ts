"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { demoEnabled } from "@/demo/mode";
import { enMonNom } from "@/lib/data/server";
import { especeDe, lireSoins } from "@/lib/data/soins";
import { lireFiche, modifierSoins } from "@/lib/data/store";
import { aujourdhuiAParis } from "@/lib/data/today";

const INTROUVABLE = { formulaire: "Fiche introuvable." };

/**
 * The care followed on a pet (decision of 14/12/2026), and the échéances that
 * follow from it. Returns `null` when saved, otherwise the errors per field
 * (`formulaire`: the fiche itself).
 */
export async function suivreSoins(
  ficheId: string,
  champs: Readonly<Record<string, string>>,
): Promise<Readonly<Record<string, string>> | null> {
  const id = z.uuid().safeParse(ficheId);

  if (!id.success) {
    return INTROUVABLE;
  }

  // Demonstration: nothing to write into.
  if (demoEnabled()) {
    return null;
  }

  const today = aujourdhuiAParis();
  const erreurs = await enMonNom(async tx => {
    const fiche = await lireFiche(tx, id.data);

    if (fiche === null) {
      return INTROUVABLE;
    }

    const lu = lireSoins(especeDe(fiche.attributs), champs, today);

    if (!lu.ok) {
      return lu.erreurs;
    }

    const fait = await modifierSoins(tx, id.data, lu.valeur, today);

    return fait ? null : INTROUVABLE;
  });

  if (erreurs === null) {
    revalidatePath(`/fiches/${id.data}`);
    revalidatePath("/inventaire");
    revalidatePath("/");
    revalidatePath("/a-venir");
  }

  return erreurs;
}
