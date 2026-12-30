"use client";

/**
 * « Appareils connectés » (settings, household decision of 07/12/2026): the
 * sessions open on my account, mine first. One can be closed, or all the
 * others at once — a session one does not recognise is the sign of a login
 * code fallen into other hands.
 * ⚠️ Provisional: not yet drawn in Claude Design.
 */
import { useEffect, useId, useRef, useState, useTransition } from "react";
import type { SessionVue } from "@/lib/auth/sessions";
import { tenterMessage } from "@/lib/ui/envoi";
import { Panel, Screen, SectionLabel } from "../Screen";

type Fermer = (id: string | null) => Promise<string | null>;

const JOUR = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

const MOMENT = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

const BOUTON =
  "min-h-11 flex-1 cursor-pointer rounded-full border px-4 text-[15px] font-semibold disabled:opacity-60";

/** The instants, read in the browser only (CONVENTIONS § 12). */
function useNavigateur(): boolean {
  const [pret, setPret] = useState(false);

  useEffect(() => setPret(true), []);

  return pret;
}

function Confirmation({
  question,
  detail,
  action,
  enCours,
  onCancel,
  onConfirm,
}: Readonly<{
  question: string;
  detail: string;
  action: string;
  enCours: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}>) {
  const annuler = useRef<HTMLButtonElement>(null);

  // The button that opened it disappears: the focus moves to « Annuler ».
  useEffect(() => annuler.current?.focus(), []);

  return (
    <span className="flex flex-col gap-2.5 pt-1">
      <span className="text-[15px] leading-[1.3] text-ink">{question}</span>
      <span className="text-[12.5px] leading-normal text-ink-secondary">
        {detail}
      </span>
      <span className="flex gap-2.5">
        <button
          ref={annuler}
          type="button"
          onClick={onCancel}
          className={`${BOUTON} border-border bg-transparent text-ink`}
        >
          Annuler
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={enCours}
          className={`${BOUTON} border-transparent bg-ink-critical text-white`}
        >
          {action}
        </button>
      </span>
    </span>
  );
}

function Ligne({
  session,
  pret,
  ouverte,
  enCours,
  onOuvrir,
  onFermer,
  onDeconnecter,
}: Readonly<{
  session: SessionVue;
  pret: boolean;
  ouverte: boolean;
  enCours: boolean;
  onOuvrir: () => void;
  onFermer: () => void;
  onDeconnecter: () => void;
}>) {
  const details = useId();
  const connectee = pret
    ? `Connecté le ${JOUR.format(new Date(session.connecteeLe))}`
    : "";
  const active = pret
    ? `Actif le ${MOMENT.format(new Date(session.activeLe))}`
    : "";

  return (
    <li className="flex flex-col gap-1 border-t border-border py-3 first:border-transparent">
      <span className="flex min-h-11 items-center justify-between gap-3">
        <span id={details} className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[15px] leading-[1.3] text-ink">
            {session.appareil}
            {session.courante && (
              <span className="ml-2 text-[12.5px] font-semibold text-ink-secondary">
                · cet appareil
              </span>
            )}
          </span>
          <span className="min-h-[1.3em] text-[12.5px] leading-[1.3] text-ink-secondary">
            {connectee}
          </span>
          <span className="min-h-[1.3em] text-[12.5px] leading-[1.3] text-ink-secondary">
            {active}
          </span>
          {session.ip && (
            <span className="text-[12.5px] leading-[1.3] text-ink-secondary">
              Adresse IP {session.ip}
            </span>
          )}
        </span>
        {!session.courante && !ouverte && (
          <button
            type="button"
            aria-label={`Déconnecter : ${session.appareil}`}
            aria-describedby={details}
            onClick={onOuvrir}
            disabled={enCours}
            className="inline-flex min-h-11 flex-none cursor-pointer items-center rounded-full bg-transparent px-3 text-[13.5px] font-semibold text-ink-critical hover:bg-grid disabled:opacity-60"
          >
            Déconnecter
          </button>
        )}
      </span>
      {ouverte && (
        <Confirmation
          question={`Déconnecter ${session.appareil} ?`}
          detail="Cet appareil devra demander un nouveau code par e-mail pour revenir."
          action="Déconnecter"
          enCours={enCours}
          onCancel={onFermer}
          onConfirm={onDeconnecter}
        />
      )}
    </li>
  );
}

/** The question of « tout déconnecter », agreeing with the devices' count. */
function questionAutres(nombre: number): string {
  if (nombre === 1) {
    return "Déconnecter l'autre appareil ?";
  }

  return `Déconnecter les ${nombre} autres appareils ?`;
}

/**
 * The « Appareils connectés » page: my sessions, mine first, each of which can
 * be closed after a confirmation, or all the others at once.
 */
export function SessionsScreen({
  initial,
  fermer,
  indisponible,
}: Readonly<{
  /** Read again by the server after each closing (`revalidatePath`). */
  initial: readonly SessionVue[];
  /** Server action; absent in demo, where the list changes in place. */
  fermer: Fermer | null;
  /** Neon Auth did not return the sessions: what we say about it. */
  indisponible?: string;
}>) {
  const pret = useNavigateur();
  // Closed here and not read again yet: otherwise the list follows the server,
  // which tells the truth after a partial failure.
  const [fermees, setFermees] = useState<ReadonlySet<string>>(new Set());
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const sessions = initial.filter(s => !fermees.has(s.id));
  const autres = sessions.filter(s => !s.courante);

  const deconnecter = (id: string | null) =>
    demarrer(async () => {
      setErreur(null);
      const probleme = fermer ? await tenterMessage(() => fermer(id)) : null;

      if (probleme === null) {
        const ids = id === null ? autres.map(s => s.id) : [id];
        setFermees(f => new Set([...f, ...ids]));
        setOuverte(null);
      } else {
        setErreur(probleme);
      }
    });
  return (
    <Screen title="Appareils connectés" back="/reglages">
      <div className="flex flex-col gap-3.5">
        <Panel className="gap-1 px-[18px] pt-[18px] pb-1.5">
          <SectionLabel count={sessions.length}>Sessions ouvertes</SectionLabel>
          <span className="text-[12.5px] leading-normal text-ink-secondary">
            Un appareil que tu ne reconnais pas ? Déconnecte-le : quelqu'un
            s'est peut-être connecté avec un de tes codes.
          </span>
          <ul className="m-0 flex list-none flex-col p-0">
            {sessions.map(session => (
              <Ligne
                key={session.id}
                session={session}
                pret={pret}
                ouverte={ouverte === session.id}
                enCours={enCours}
                onOuvrir={() => setOuverte(session.id)}
                onFermer={() => setOuverte(null)}
                onDeconnecter={() => deconnecter(session.id)}
              />
            ))}
          </ul>
        </Panel>

        {autres.length > 0 && (
          <Panel className="px-[18px] py-1.5">
            {ouverte === "autres" ? (
              <span className="py-3">
                <Confirmation
                  question={questionAutres(autres.length)}
                  detail="Seul cet appareil restera connecté. Les autres devront demander un nouveau code par e-mail."
                  action="Tout déconnecter"
                  enCours={enCours}
                  onCancel={() => setOuverte(null)}
                  onConfirm={() => deconnecter(null)}
                />
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setOuverte("autres")}
                disabled={enCours}
                className="flex min-h-14 w-full cursor-pointer items-center bg-transparent p-0 text-left text-[15px] leading-[1.3] text-ink-critical disabled:opacity-60"
              >
                Déconnecter tous les autres appareils
              </button>
            )}
          </Panel>
        )}

        {indisponible && (
          <p role="alert" className="m-0 px-1 text-[13px] text-ink-critical">
            {indisponible}
          </p>
        )}

        {erreur && (
          <p role="alert" className="m-0 px-1 text-[13px] text-ink-critical">
            {erreur}
          </p>
        )}
      </div>
    </Screen>
  );
}
