"use client";

/**
 * The detail of an échéance or a consumable from its fiche (household decision
 * of 04/11/2026): a tap on its line opens, in a modal, the home page's card,
 * unfolded, with its actions (« Fait », replacing a consumable). A tap outside
 * closes it, like Escape or « Fermer ».
 *
 * ⚠️ Provisional: not drawn in Claude Design yet (a-dessiner.md).
 */
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import type { SoinEnvoye } from "@/lib/data/views";
import type { DeadlineView } from "@/lib/ui/deadline";
import { DeadlineCard } from "../DeadlineCard";
import { Modale } from "../Modale";

/** The home page's actions, wired to the fiche. */
export interface ActionsFiche {
  /** Ticks the échéance; returns the completion's id, or `null`. */
  readonly cocher: (echeanceId: string) => Promise<string | null>;
  readonly annuler: (completionIds: readonly string[]) => Promise<void>;
  /** A consumable replaced; returns an error message, or `null`. */
  readonly remplacer: (
    consommableId: string,
    le: string,
    compteur: string,
  ) => Promise<string | null>;
  /** A technical inspection passed; returns an error message, or `null`. */
  readonly controler: (
    echeanceId: string,
    limite: string,
    le: string,
    note: string,
  ) => Promise<string | null>;
  /** Pets' care, once its date is confirmed; an error message, or `null`. */
  readonly soigner: (
    soins: readonly SoinEnvoye[],
    le: string,
  ) => Promise<string | null>;
}

/** Today's dates, computed in Paris by the page. */
export interface JourFiche {
  /** YYYY-MM-DD: the date offered when « Fait » asks for one. */
  readonly iso: string;
  /** « 4 nov. » */
  readonly court: string;
}

function ModaleEcheance({
  deadline,
  jour,
  fermer,
  faire,
  remplacer,
  controler,
  soigner,
}: Readonly<{
  deadline: DeadlineView;
  jour: JourFiche;
  fermer: () => void;
  faire: () => void;
  remplacer?: (le: string, compteur: string) => Promise<string | null>;
  controler?: (le: string, note: string) => Promise<string | null>;
  soigner?: ActionsFiche["soigner"];
}>) {
  return (
    // Escape, a tap outside, « Fermer » or the card's header close it.
    <Modale
      titre={deadline.title}
      fermerEnDehors
      onClose={fermer}
      className="w-[min(100%-32px,460px)]"
    >
      {fermerModale => (
        <div className="flex flex-col gap-2.5">
          <DeadlineCard
            // Already on the fiche: no « Voir la fiche », which would lead back.
            deadline={{ ...deadline, ficheId: null }}
            open
            todayLabel={jour.court}
            onToggle={fermerModale}
            onDone={faire}
            aujourdhui={jour.iso}
            onReplace={remplacer}
            onControl={controler}
            onCare={soigner}
          />
          <button
            type="button"
            onClick={fermerModale}
            className="min-h-11 cursor-pointer self-center rounded-full border border-border bg-surface px-5 font-display text-[14px] text-ink"
          >
            Fermer
          </button>
        </div>
      )}
    </Modale>
  );
}

/**
 * The modal of a fiche's section, and what it leaves behind: « Fait.
 * Annuler », or the error. `ouvrir` shows a card.
 */
export function useModaleEcheance(actions: ActionsFiche, jour: JourFiche) {
  const router = useRouter();
  const [ouverte, setOuverte] = useState<DeadlineView | null>(null);
  const [faite, setFaite] = useState<{
    titre: string;
    completion: string;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const faire = (deadline: DeadlineView) => {
    setOuverte(null);
    setMessage(null);
    actions
      .cocher(deadline.id)
      .then(completion => {
        if (completion === null) {
          setMessage(
            "Rien à cocher pour l'instant : la prochaine fois n'est pas encore ouverte.",
          );

          return;
        }

        setFaite({ titre: deadline.title, completion });
        router.refresh();
      })
      .catch(() => {
        setMessage("L'enregistrement a échoué. Réessaie dans un instant.");
      });
  };

  const annuler = (completion: string) => {
    setFaite(null);
    actions
      .annuler([completion])
      .then(() => router.refresh())
      .catch(() => {
        setMessage("L'annulation a échoué : recharge la page.");
      });
  };

  const remplacer = (deadline: DeadlineView) => {
    const r = deadline.remplacement;

    return (
      r &&
      ((le: string, compteur: string) =>
        actions.remplacer(r.consommableId, le, compteur).then(erreur => {
          if (erreur === null) {
            setOuverte(null);
            router.refresh();
          }

          return erreur;
        }))
    );
  };

  const controler = (deadline: DeadlineView) => {
    const c = deadline.controle;

    return (
      c &&
      ((le: string, note: string) =>
        actions.controler(deadline.id, c.limite, le, note).then(erreur => {
          if (erreur === null) {
            setOuverte(null);
            router.refresh();
          }

          return erreur;
        }))
    );
  };

  const soigner = (deadline: DeadlineView) =>
    deadline.soins &&
    ((soins: readonly SoinEnvoye[], le: string) =>
      actions.soigner(soins, le).then(erreur => {
        if (erreur === null) {
          setOuverte(null);
          router.refresh();
        }

        return erreur;
      }));

  const rendu: ReactNode = (
    <>
      {ouverte && (
        <ModaleEcheance
          deadline={ouverte}
          jour={jour}
          fermer={() => setOuverte(null)}
          faire={() => faire(ouverte)}
          remplacer={remplacer(ouverte)}
          controler={controler(ouverte)}
          soigner={soigner(ouverte)}
        />
      )}
      {faite && (
        <output className="flex items-center gap-3 text-[13px] text-ink-secondary">
          « {faite.titre} » : fait.
          <button
            type="button"
            onClick={() => annuler(faite.completion)}
            className="min-h-11 cursor-pointer border-0 bg-transparent p-0 text-[13px] text-ink underline"
          >
            Annuler
          </button>
        </output>
      )}
      {message && (
        <p role="alert" className="m-0 text-[13px] text-ink-critical">
          {message}
        </p>
      )}
    </>
  );

  return { ouvrir: setOuverte, rendu };
}

/** A line that opens its card: the whole line is the tap target. */
export function LigneOuvrante({
  onClick,
  children,
}: Readonly<{ onClick: (() => void) | null; children: ReactNode }>) {
  const classe = "flex w-full flex-col gap-0.5 py-2 text-left";

  return onClick === null ? (
    <div className={classe}>{children}</div>
  ) : (
    <button
      type="button"
      onClick={onClick}
      className={`${classe} min-h-11 cursor-pointer border-0 bg-transparent px-0 text-ink hover:bg-grid`}
    >
      {children}
    </button>
  );
}
