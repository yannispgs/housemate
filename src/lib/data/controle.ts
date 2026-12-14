/**
 * Un contrôle technique coché (décision du 14/12/2026) : une date de passage
 * loin de la date limite du contrôle qu'on coche trahit le plus souvent une
 * erreur — la date du jour gardée pour un contrôle passé il y a deux ans, ou
 * la mauvaise année. On avertit, sans bloquer. Logique pure.
 */
import { daysBetween, fromISO, type PlainDate } from "@/lib/domain/plain-date";

/** Au-delà, la date de passage mérite un second regard. */
export const ECART_CONTROLE_JOURS = 183;

/** Vrai si le passage (`le`) est à plus de six mois de la `limite`. */
export function controleEloigne(le: PlainDate, limite: string): boolean {
  return Math.abs(daysBetween(fromISO(limite), le)) > ECART_CONTROLE_JOURS;
}
