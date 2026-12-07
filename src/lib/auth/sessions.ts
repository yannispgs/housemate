/**
 * Les appareils connectés à mon compte (décision du foyer, 07/12/2026) : voir
 * les sessions ouvertes, repérer celle qu'on ne reconnaît pas, et la fermer.
 * Logique pure ; l'appel à Neon Auth reste dans les server actions.
 *
 * ⚠️ Le jeton d'une session ne quitte jamais le serveur : l'écran ne connaît
 * que son identifiant, et la server action retrouve le jeton parmi MES
 * sessions — on ne peut donc fermer que les siennes.
 */
import { decrireAppareil } from "./appareils";

/** Une session telle que Neon Auth la rend (`listSessions`). */
export interface SessionBrute {
  readonly id: string;
  readonly token: string;
  readonly userAgent?: string | null;
  readonly ipAddress?: string | null;
  readonly createdAt: Date | string;
  readonly updatedAt: Date | string;
  readonly expiresAt: Date | string;
}

/** Ce que l'écran montre d'une session, sans son jeton. */
export interface SessionVue {
  readonly id: string;
  /** « Safari sur iPhone ». */
  readonly appareil: string;
  readonly ip: string | null;
  /** Instants ISO, formatés dans le navigateur (CONVENTIONS § 12). */
  readonly connecteeLe: string;
  readonly activeLe: string;
  /** La session de l'appareil qui regarde. */
  readonly courante: boolean;
}

function instant(valeur: Date | string): Date {
  return valeur instanceof Date ? valeur : new Date(valeur);
}

/**
 * Les sessions encore valables, la mienne d'abord, puis de la plus récemment
 * active à la plus ancienne.
 */
export function sessionsVisibles(
  sessions: readonly SessionBrute[],
  courante: string | null,
  maintenant: Date,
): SessionVue[] {
  return sessions
    .filter(s => instant(s.expiresAt) > maintenant)
    .map(s => ({
      id: s.id,
      appareil: decrireAppareil(s.userAgent ?? ""),
      ip: s.ipAddress || null,
      connecteeLe: instant(s.createdAt).toISOString(),
      activeLe: instant(s.updatedAt).toISOString(),
      courante: s.id === courante,
    }))
    .sort((a, b) => {
      if (a.courante !== b.courante) {
        return a.courante ? -1 : 1;
      }

      return b.activeLe.localeCompare(a.activeLe);
    });
}

/** La ligne de Réglages : « Cet appareil et 2 autres ». */
export function resumeSessions(vues: readonly SessionVue[]): string {
  const autres = vues.filter(v => !v.courante).length;

  if (autres === 0) {
    return "Cet appareil seulement";
  }

  return `Cet appareil et ${autres} autre${autres > 1 ? "s" : ""}`;
}

/**
 * Les jetons à révoquer : la session `cible`, ou toutes les autres (`null`).
 * Jamais la session courante — pour elle, il y a « Se déconnecter », qui
 * ramène aussi à la page de connexion.
 */
export function jetonsARevoquer(
  sessions: readonly SessionBrute[],
  courante: string | null,
  cible: string | null,
): string[] {
  return sessions
    .filter(s => s.id !== courante && (cible === null || s.id === cible))
    .map(s => s.token);
}
