import type { Metadata } from "next";
import { connection } from "next/server";
import { SessionsScreen } from "@/components/screens/SessionsScreen";
import { DEMO_SESSIONS } from "@/demo/data";
import { demoEnabled } from "@/demo/mode";
import { sessionsVisibles } from "@/lib/auth/sessions";
import { deconnecterAutres, deconnecterSession } from "../../_actions/sessions";
import { lireMesSessions } from "../../_lib/sessions";

export const metadata: Metadata = { title: "Appareils connectés" };

/** Une action pour les deux boutons : une session, ou toutes les autres. */
async function fermer(id: string | null): Promise<string | null> {
  "use server";

  return id === null ? deconnecterAutres() : deconnecterSession(id);
}

export default async function Page() {
  if (demoEnabled()) {
    return <SessionsScreen initial={DEMO_SESSIONS} fermer={null} />;
  }

  // Lues à chaque visite : une session peut s'ouvrir à tout moment.
  await connection();
  // Neon Auth en panne : l'écran le dit, et garde son bouton Retour.
  const vues = await lireMesSessions().then(
    ({ sessions, courante }) =>
      sessionsVisibles(sessions, courante, new Date()),
    () => null,
  );

  if (vues === null) {
    return (
      <SessionsScreen
        initial={[]}
        fermer={null}
        indisponible="Impossible de lire les sessions pour le moment. Réessaie dans un moment."
      />
    );
  }

  return <SessionsScreen initial={vues} fermer={fermer} />;
}
