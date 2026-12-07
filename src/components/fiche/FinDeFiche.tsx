"use client";

/**
 * Supprimer ou archiver une fiche (décision du foyer du 07/12/2026) : un seul
 * bouton, selon la fiche. Vide, elle se supprime ; avec des données, elle
 * s'archive (SPEC § 4.5) et se restaure. Chaque geste définitif passe par
 * une confirmation. ⚠️ Provisoire : pas encore dessiné dans Claude Design.
 */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { archiver, restaurer, supprimer } from "../../../app/_actions/fiche";
import { Panel } from "../Screen";

const BOUTON =
  "min-h-11 flex-1 cursor-pointer rounded-full border px-4 text-[15px] font-semibold disabled:opacity-60";

const LIGNE =
  "flex min-h-14 w-full cursor-pointer items-center bg-transparent p-0 text-left text-[15px] leading-[1.3] disabled:opacity-60";

const JOUR = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** La date d'archivage, lue dans le navigateur seulement (CONVENTIONS § 12). */
function useJour(instant: string | null): string {
  const [jour, setJour] = useState("");

  useEffect(() => {
    setJour(instant === null ? "" : JOUR.format(new Date(instant)));
  }, [instant]);

  return jour;
}

function Confirmation({
  question,
  detail,
  action,
  definitif,
  enCours,
  onCancel,
  onConfirm,
}: Readonly<{
  question: string;
  detail: string;
  action: string;
  /** Rouge pour ce qui ne se rattrape pas ; l'archivage se restaure. */
  definitif: boolean;
  enCours: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}>) {
  const annuler = useRef<HTMLButtonElement>(null);

  // Le bouton qui l'a ouverte disparaît : le focus passe à « Annuler ».
  useEffect(() => annuler.current?.focus(), []);

  return (
    <span className="flex flex-col gap-2.5 py-3">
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
          className={`${BOUTON} border-transparent ${definitif ? "bg-ink-critical text-on-critical" : "bg-brand-strong text-white"}`}
        >
          {action}
        </button>
      </span>
    </span>
  );
}

type Geste = "supprimer" | "archiver";

/** Vide, elle se supprime ; sinon elle s'archive, si ce n'est déjà fait. */
function gesteDe(vide: boolean, archivee: boolean): Geste | null {
  if (vide) {
    return "supprimer";
  }

  return archivee ? null : "archiver";
}

/**
 * Le pied de la fiche : « Supprimer la fiche » si elle est vide, « Archiver
 * la fiche » sinon ; archivée, « Restaurer ».
 */
export function FinDeFiche({
  ficheId,
  titre,
  vide,
  archiveeLe,
}: Readonly<{
  ficheId: string;
  titre: string;
  vide: boolean;
  /** Instant ISO de l'archivage, ou `null` pour une fiche active. */
  archiveeLe: string | null;
}>) {
  const router = useRouter();
  const jour = useJour(archiveeLe);
  const [ouvert, setOuvert] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const archivee = archiveeLe !== null;
  const geste = gesteDe(vide, archivee);

  const agir = (
    action: (id: string) => Promise<string | null>,
    apres: () => void,
  ) =>
    demarrer(async () => {
      setErreur(null);
      let probleme: string | null;

      try {
        probleme = await action(ficheId);
      } catch {
        probleme = "Pas de réseau, ou le serveur ne répond pas. Réessaie.";
      }

      setOuvert(false);

      if (probleme === null) {
        apres();
      } else {
        setErreur(probleme);
        // Une donnée a pu s'y rattacher entre-temps : le bouton suit.
        router.refresh();
      }
    });

  return (
    <Panel className="px-[18px] py-1.5">
      {archivee && (
        <span className="flex min-h-14 items-center justify-between gap-3 py-2">
          <span className="flex flex-col gap-0.5">
            <span className="text-[15px] leading-[1.3] text-ink">
              Fiche archivée{jour && ` le ${jour}`}
            </span>
            <span className="text-[12.5px] leading-[1.3] text-ink-secondary">
              Hors de l'inventaire, ses échéances sont arrêtées.
            </span>
          </span>
          <button
            type="button"
            onClick={() => agir(restaurer, () => router.refresh())}
            disabled={enCours}
            className="inline-flex min-h-11 flex-none cursor-pointer items-center rounded-full border border-border bg-transparent px-4 text-[13.5px] font-semibold text-ink hover:bg-grid disabled:opacity-60"
          >
            Restaurer
          </button>
        </span>
      )}

      {geste === "supprimer" &&
        (ouvert ? (
          <Confirmation
            question={`Supprimer « ${titre} » ?`}
            detail="Elle est vide : rien d'autre ne sera effacé. C'est définitif."
            action="Supprimer"
            definitif
            enCours={enCours}
            onCancel={() => setOuvert(false)}
            onConfirm={() =>
              agir(supprimer, () => router.replace("/inventaire"))
            }
          />
        ) : (
          <button
            type="button"
            onClick={() => setOuvert(true)}
            disabled={enCours}
            className={`${LIGNE} text-ink-critical`}
          >
            Supprimer la fiche
          </button>
        ))}

      {geste === "archiver" &&
        (ouvert ? (
          <Confirmation
            question={`Archiver « ${titre} » ?`}
            detail="Elle quittera l'inventaire et ses échéances s'arrêteront. Son historique reste consultable, et tu pourras la restaurer."
            action="Archiver"
            definitif={false}
            enCours={enCours}
            onCancel={() => setOuvert(false)}
            onConfirm={() => agir(archiver, () => router.refresh())}
          />
        ) : (
          <button
            type="button"
            onClick={() => setOuvert(true)}
            disabled={enCours}
            className={`${LIGNE} text-ink`}
          >
            Archiver la fiche
          </button>
        ))}

      {erreur && (
        <p role="alert" className="m-0 pb-3 text-[13px] text-ink-critical">
          {erreur}
        </p>
      )}
    </Panel>
  );
}
