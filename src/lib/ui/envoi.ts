/**
 * Sending something to a server action from a transition. Without network, the
 * action's promise is rejected: left alone in a transition, React would replace
 * the whole page with an error, and what was typed would be lost.
 */
import { unstable_rethrow } from "next/navigation";
import type { EtatAjout } from "@/lib/data/ajout-etat";

export const HORS_LIGNE =
  "Pas de réseau, ou le serveur ne répond pas. Réessaie.";

/** An addition sent twice makes two: it may have been saved before the cut. */
export const AJOUT_INCERTAIN =
  "Pas de réponse du serveur. L'ajout est peut-être déjà enregistré : vérifie avant de renvoyer.";

/**
 * What the action answers, or `enEchec` of a message to show if no answer came.
 * A redirection is also a rejection, but it means success: it goes through.
 */
export async function tenter<T>(
  action: () => Promise<T>,
  enEchec: (message: string) => T,
): Promise<T> {
  try {
    return await action();
  } catch (error_) {
    unstable_rethrow(error_);

    return enEchec(HORS_LIGNE);
  }
}

/** For an action that answers a message, or `null` once saved. */
export const tenterMessage = (action: () => Promise<string | null>) =>
  tenter(action, message => message);

/** For a form's action, that answers its errors field by field. */
export const tenterChamps = (
  action: () => Promise<Readonly<Record<string, string>> | null>,
) => tenter(action, message => ({ formulaire: message }));

/**
 * For the action of a form that adds something; `enregistre` is called once the
 * addition is saved, told by its answer or by its redirection (the only thing
 * these actions throw on purpose).
 */
export async function tenterAjout(
  action: () => Promise<EtatAjout>,
  enregistre: () => void = () => {},
): Promise<EtatAjout> {
  try {
    const etat = await action();

    if (etat.etape === "creee") {
      enregistre();
    }

    return etat;
  } catch (error_) {
    try {
      unstable_rethrow(error_);
    } catch (error__) {
      // A redirection: the addition went through.
      enregistre();

      throw error__;
    }

    return { etape: "saisie", erreurs: { formulaire: AJOUT_INCERTAIN } };
  }
}
