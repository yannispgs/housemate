/**
 * Changing a fiche's type (decision of 09/12/2026): what follows from the old
 * type stops, and it is announced before saving. Nothing is erased: everything
 * comes back if the fiche takes its type back, derived échéances included,
 * with their completions.
 */
import {
  echeancesDerivees,
  INFOS,
  infosDe,
  LIBELLE_NAISSANCE,
} from "@/lib/data/infos";
import { LIBELLES_PLANTATION } from "@/lib/data/plantes";
import type { Attribut } from "@/lib/data/saisie";
import { LIBELLES_SUIVI } from "@/lib/data/soins";
import { NATURE_LABELS, type Nature } from "@/lib/data/views";

/** The labels that a type holds in a section of its own, out of its infos. */
const SECTIONS: Readonly<Partial<Record<Nature, readonly string[]>>> = {
  plante: LIBELLES_PLANTATION,
  animal: LIBELLES_SUIVI,
};

/** What going from `ancienne` to `nouvelle` stops, sentence by sentence. */
export function consequencesDuReclassement(
  ancienne: Nature,
  nouvelle: Nature,
  titre: string,
  attributs: readonly Attribut[],
  /** The titles of its current échéances: only those are announced. */
  enCours: readonly string[],
): string[] {
  if (ancienne === nouvelle) {
    return [];
  }

  const phrases: string[] = [];

  if (
    ancienne === "personne" &&
    attributs.some(a => a.libelle === LIBELLE_NAISSANCE && a.type === "jour")
  ) {
    phrases.push("Les rappels d'anniversaire s'arrêtent.");
  }

  if (ancienne === "plante") {
    phrases.push(
      "La veille gel ne la surveille plus, et la section Plantation disparaît.",
    );
  }

  if (ancienne === "animal") {
    phrases.push(
      "Ses sections Soins réguliers, Carnet de santé et Poids disparaissent.",
    );
  }

  // Each type derives its own, from a source of its own: changing it stops
  // them all. A renewal entered by hand goes on.
  for (const derivee of echeancesDerivees(ancienne, titre, attributs)) {
    if (enCours.includes(derivee.titre)) {
      phrases.push(`« ${derivee.titre} » s'arrête.`);
    }
  }

  // They become read-only, except a label the new type has too (« Espèce »,
  // of a plant and of a pet): it stays editable.
  const section = SECTIONS[ancienne] ?? [];
  const perdues = [
    ...infosDe(attributs, ancienne),
    ...attributs.filter(a => section.includes(a.libelle)),
  ]
    .map(a => a.libelle)
    .filter(libelle => !INFOS[nouvelle].some(c => c.libelle === libelle));

  if (perdues.length > 0) {
    phrases.push(
      `Ses infos (${perdues.join(", ")}) restent visibles, en lecture seule.`,
    );
  }

  if (phrases.length > 0) {
    phrases.push(
      `Rien n'est effacé : tout revient si elle redevient « ${NATURE_LABELS[ancienne]} ».`,
    );
  }

  return phrases;
}
