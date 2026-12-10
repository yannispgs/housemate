/**
 * Changer le type d'une fiche (décision du 09/12/2026) : ce qui découle de
 * l'ancien type s'arrête, et on l'annonce avant d'enregistrer. Rien n'est
 * effacé : tout revient si la fiche reprend son type.
 */
import {
  echeancesDerivees,
  INFOS,
  infosDe,
  LIBELLE_NAISSANCE,
} from "@/lib/data/infos";
import { LIBELLES_PLANTATION } from "@/lib/data/plantes";
import type { Attribut } from "@/lib/data/saisie";
import { NATURE_LABELS, type Nature } from "@/lib/data/views";

/** Ce que le passage de `ancienne` à `nouvelle` arrête, phrase par phrase. */
export function consequencesDuReclassement(
  ancienne: Nature,
  nouvelle: Nature,
  titre: string,
  attributs: readonly Attribut[],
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

  // Chaque type dérive les siennes, d'une source à lui : en changer les
  // arrête toutes.
  for (const derivee of echeancesDerivees(ancienne, titre, attributs)) {
    phrases.push(`« ${derivee.titre} » s'arrête.`);
  }

  const siennes = new Set(INFOS[nouvelle].map(c => c.libelle));
  const plantation =
    ancienne === "plante"
      ? attributs.filter(a => LIBELLES_PLANTATION.includes(a.libelle))
      : [];
  const perdues = [...infosDe(attributs, ancienne), ...plantation]
    .map(a => a.libelle)
    .filter(libelle => !siennes.has(libelle));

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
