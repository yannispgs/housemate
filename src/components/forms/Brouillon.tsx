"use client";

/**
 * Keeps what is typed in an add form on the phone, so that a reload — the « new
 * version » banner asks for one — costs nothing. The form is drawn from the
 * values handed to it, and anew when they change: a draft taken back, or
 * « Effacer ».
 */
import { Fragment, type ReactNode } from "react";
import { useSaisieFormulaire } from "@/hooks/use-saisie-formulaire";
import type { ChampsSaisie } from "@/lib/ui/saisie-formulaire";
import { SaisieReprise } from "../SaisieReprise";

export interface Reprise {
  /** The values to open the fields on; a name absent keeps its own default. */
  readonly valeurs: Readonly<Record<string, string>>;
  /** To call once the addition is saved. */
  readonly enregistre: () => void;
}

export function Brouillon({
  formulaire,
  champs,
  children,
}: Readonly<{
  /** Which form, and on what: `ajout.garantie`. */
  formulaire: string;
  /** A module constant, or memoised. */
  champs: ChampsSaisie;
  children: (reprise: Reprise) => ReactNode;
}>) {
  const { zone, depart, draft, prete, enregistre } = useSaisieFormulaire(
    formulaire,
    champs,
  );

  return (
    // `data-saisie`: from then on, what is typed is kept (the e2e wait for it).
    <div
      ref={zone}
      data-saisie={prete ? "prete" : undefined}
      className="flex flex-col gap-4"
    >
      <SaisieReprise draft={draft} />
      <Fragment key={depart.version}>
        {children({ valeurs: depart.valeurs, enregistre })}
      </Fragment>
    </div>
  );
}

/** A file is never kept: after a reload, it has to be chosen again. */
export function FichierARechoisir() {
  return (
    <span className="text-[13px] font-semibold text-ink">
      Choisis de nouveau le fichier : il n'est pas gardé.
    </span>
  );
}
