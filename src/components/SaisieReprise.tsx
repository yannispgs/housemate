"use client";

/**
 * Says that a form was filled back from what had been typed before, and offers
 * to empty it, once confirmed. Draws nothing when nothing was resumed.
 */
import { useState } from "react";
import type { FormDraft } from "@/hooks/use-form-draft";
import { Modale } from "./Modale";

const BOUTON =
  "min-h-11 flex-1 cursor-pointer rounded-full border px-4 text-[15px] font-semibold";

export function SaisieReprise({ draft }: Readonly<{ draft: FormDraft }>) {
  const [confirmation, setConfirmation] = useState(false);
  const { resumed } = draft;

  if (resumed === null) {
    return null;
  }

  return (
    <div className="flex flex-col gap-1 rounded-[var(--radius-lg)] border border-brand-border bg-surface px-4 py-1 text-[13.5px] leading-normal text-ink-secondary">
      <span className="flex items-center justify-between gap-3">
        <span className="font-semibold text-ink">Saisie reprise</span>
        <button
          type="button"
          onClick={() => setConfirmation(true)}
          className="min-h-11 cursor-pointer bg-transparent px-2 text-ink underline"
        >
          Effacer
        </button>
      </span>
      {resumed.lost.length > 0 && (
        <span className="pb-2 text-ink">
          Ces champs n'existent plus et n'ont pas été repris :{" "}
          {[...new Set(resumed.lost)].join(", ")}.
        </span>
      )}
      {resumed.changed && (
        <span className="pb-2 text-ink">
          Ces informations ont changé depuis : vérifie avant d'enregistrer.
        </span>
      )}
      {confirmation && (
        <Modale
          titre="Effacer la saisie reprise ?"
          fermerEnDehors
          onClose={() => setConfirmation(false)}
          className="w-[min(100%-32px,380px)]"
        >
          {fermer => (
            <div className="flex flex-col gap-3 rounded-[var(--radius-lg)] bg-surface p-[18px] text-ink">
              <span className="text-[15px] leading-[1.3]">
                Effacer la saisie reprise ?
              </span>
              <span className="flex gap-2.5">
                <button
                  type="button"
                  onClick={fermer}
                  className={`${BOUTON} border-border bg-transparent text-ink`}
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => {
                    fermer();
                    draft.restart();
                  }}
                  className={`${BOUTON} border-transparent bg-ink-critical text-on-critical`}
                >
                  Effacer
                </button>
              </span>
            </div>
          )}
        </Modale>
      )}
    </div>
  );
}
