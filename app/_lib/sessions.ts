/**
 * Mes sessions, lues chez Neon Auth au nom de la personne connectée : il ne
 * rend que les siennes. Colle à l'API de Neon Auth, couverte par les e2e et
 * la preview ; la logique est dans `src/lib/auth/sessions.ts`.
 */
import { neonAuth } from "@/lib/auth/server";
import type { SessionBrute } from "@/lib/auth/sessions";

/** Mes sessions ouvertes, et celle de l'appareil qui demande. */
export interface MesSessions {
  readonly sessions: readonly SessionBrute[];
  /** L'identifiant de la session de cet appareil. */
  readonly courante: string;
}

/**
 * Lit mes sessions. Lève une erreur si Neon Auth ne rend pas la liste, ou
 * pas la session courante : sans elle, « toutes les autres » fermerait aussi
 * celle de cet appareil.
 */
export async function lireMesSessions(): Promise<MesSessions> {
  const auth = neonAuth();
  const [session, liste] = await Promise.all([
    auth.getSession(),
    auth.listSessions(),
  ]);

  if (liste.error || !Array.isArray(liste.data)) {
    throw new Error("Neon Auth n'a pas rendu la liste des sessions.");
  }

  const courante = session.data?.session?.id;

  if (!courante) {
    throw new Error("Neon Auth n'a pas rendu la session de cet appareil.");
  }

  return { sessions: liste.data as SessionBrute[], courante };
}
