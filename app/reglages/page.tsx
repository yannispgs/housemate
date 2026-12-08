import type { Metadata } from "next";
import { connection } from "next/server";
import { AppareilPush } from "@/components/AppareilPush";
import { NotificationsPanel } from "@/components/NotificationsPanel";
import { SettingsScreen } from "@/components/screens/SettingsScreen";
import { DEMO_MARGIN, DEMO_SESSIONS } from "@/demo/data";
import { demoEnabled } from "@/demo/mode";
import { resumeSessions, sessionsVisibles } from "@/lib/auth/sessions";
import { REGLAGES_PAR_DEFAUT as ANNIVERSAIRES_PAR_DEFAUT } from "@/lib/data/anniversaires";
import { REGLAGES_PAR_DEFAUT } from "@/lib/data/resumes";
import { lireReglagesResumes } from "@/lib/data/resumes-store";
import { enMonNom } from "@/lib/data/server";
import {
  lireMargePrevision,
  lireReglagesAnniversaires,
} from "@/lib/data/store";
import { clePubliqueVapid } from "@/lib/data/web-push";
import { marginView } from "@/lib/ui/frost";
import { reglerRappels } from "../_actions/anniversaires";
import {
  abonnerAppareil,
  desabonnerAppareil,
  enregistrerResumes,
} from "../_actions/reglages";
import { appliquerMarge } from "../_actions/veille";
import { lireMesSessions } from "../_lib/sessions";
import { deconnexion } from "../connexion/actions";

export const metadata: Metadata = { title: "Réglages" };

export default async function Page() {
  const demo = demoEnabled();
  const appareils = {
    title: "Appareils connectés",
    value: demo ? resumeSessions(DEMO_SESSIONS) : "",
    href: "/reglages/appareils",
  };
  const rows = [
    { title: "Membres du foyer", value: demo ? "Moi, Parents" : "" },
    {
      title: "Catégories",
      value: demo ? "Jardin, Véhicule, Garanties et 3 autres" : "",
    },
  ];

  if (demo) {
    return (
      <SettingsScreen
        signOut={deconnexion}
        notifications={
          <NotificationsPanel
            initial={REGLAGES_PAR_DEFAUT}
            enregistrer={null}
            appareil={
              <AppareilPush
                clePublique={clePubliqueVapid()}
                abonner={null}
                desabonner={null}
              />
            }
          />
        }
        rows={[appareils, ...rows]}
        marge={DEMO_MARGIN}
        anniversaires={{
          reglages: ANNIVERSAIRES_PAR_DEFAUT,
          regler: null,
        }}
      />
    );
  }

  // Lus à chaque visite, au nom de la personne connectée : une proposition
  // de marge peut arriver chaque matin.
  await connection();
  const [reglages, marge, anniversaires] = await enMonNom(tx =>
    Promise.all([
      lireReglagesResumes(tx),
      lireMargePrevision(tx),
      lireReglagesAnniversaires(tx),
    ]),
  );
  // Le résumé seul : si Neon Auth ne répond pas, Réglages reste utilisable.
  const resume = await lireMesSessions().then(
    ({ sessions, courante }) =>
      resumeSessions(sessionsVisibles(sessions, courante, new Date())),
    () => "",
  );

  return (
    <SettingsScreen
      signOut={deconnexion}
      notifications={
        <NotificationsPanel
          initial={reglages}
          enregistrer={enregistrerResumes}
          appareil={
            <AppareilPush
              clePublique={clePubliqueVapid()}
              abonner={abonnerAppareil}
              desabonner={desabonnerAppareil}
            />
          }
        />
      }
      rows={[{ ...appareils, value: resume }, ...rows]}
      marge={marge.length > 0 ? marginView(marge) : null}
      appliquerMarge={appliquerMarge}
      anniversaires={{ reglages: anniversaires, regler: reglerRappels }}
    />
  );
}
