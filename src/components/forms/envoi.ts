"use client";

/**
 * Sending a form to its action without emptying it. With `action={agir}`, React
 * puts the fields back to their starting value as soon as the action answers,
 * even to refuse an entry: everything typed was lost.
 */
import { type FormEvent, useActionState, useTransition } from "react";
import { ETAT_AJOUT, type EtatAjout } from "@/lib/data/ajout-etat";
import { tenterAjout } from "@/lib/ui/envoi";

function useEnvoi(agir: (donnees: FormData) => void) {
  const [, demarrer] = useTransition();

  return (evenement: FormEvent<HTMLFormElement>) => {
    evenement.preventDefault();
    const donnees = new FormData(evenement.currentTarget);
    demarrer(() => agir(donnees));
  };
}

/**
 * A form that adds something: its state, its errors by field (`formulaire`: the
 * whole form, without network for instance), and how to send it.
 */
export function useAjout(
  ajouter: (precedent: EtatAjout, donnees: FormData) => Promise<EtatAjout>,
  /** Called once the addition is saved: the draft can go. */
  enregistre?: () => void,
) {
  const [etat, agir, enCours] = useActionState(
    (precedent: EtatAjout, donnees: FormData) =>
      tenterAjout(() => ajouter(precedent, donnees), enregistre),
    ETAT_AJOUT,
  );
  const envoyer = useEnvoi(agir);
  const erreurs: Readonly<Record<string, string>> =
    etat.etape === "saisie" ? (etat.erreurs ?? {}) : {};

  return { etat, erreurs, enCours, envoyer };
}
