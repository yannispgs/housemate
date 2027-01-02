"use client";

/**
 * Says that a form was filled back from what had been typed before, and offers
 * to empty it, once confirmed. Draws nothing when nothing was resumed.
 *
 * Inside a modal, or where a `<dialog>` would not be valid HTML (`enLigne`),
 * the confirmation is asked in place: a modal over a modal is fragile. Spans
 * only, so that it may sit in a heading.
 */
import { useContext, useState } from "react";
import type { FormDraft } from "@/hooks/use-form-draft";
import { DansUneModale, Modale } from "./Modale";

const BOUTON =
  "min-h-11 flex-1 cursor-pointer rounded-full border px-4 text-[15px] font-semibold";

const QUESTION = "Effacer la saisie reprise ?";

function Confirmation({
  annuler,
  effacer,
}: Readonly<{ annuler: () => void; effacer: () => void }>) {
  return (
    <span className="flex flex-col gap-3">
      <span className="text-[15px] leading-[1.3] text-ink">{QUESTION}</span>
      <span className="flex gap-2.5">
        <button
          type="button"
          onClick={annuler}
          className={`${BOUTON} border-border bg-transparent text-ink`}
        >
          Garder
        </button>
        <button
          type="button"
          onClick={effacer}
          className={`${BOUTON} border-transparent bg-ink-critical text-on-critical`}
        >
          Effacer
        </button>
      </span>
    </span>
  );
}

export function SaisieReprise({
  draft,
  enLigne = false,
}: Readonly<{ draft: FormDraft; enLigne?: boolean }>) {
  const [confirmation, setConfirmation] = useState(false);
  const dansUneModale = useContext(DansUneModale);
  const surPlace = enLigne || dansUneModale;
  const { resumed } = draft;

  if (resumed === null) {
    return null;
  }

  return (
    <span
      data-saisie-reprise=""
      className="flex flex-col gap-1 rounded-[var(--radius-lg)] border border-brand-border bg-surface px-4 py-1 text-left font-text text-[13.5px] font-normal leading-normal text-ink-secondary"
    >
      <span className="flex items-center justify-between gap-3">
        <span className="font-semibold text-ink">Saisie reprise</span>
        <button
          type="button"
          onClick={() => setConfirmation(true)}
          className="min-h-11 cursor-pointer bg-transparent px-2 text-ink underline"
          hidden={surPlace && confirmation}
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
      {confirmation && surPlace && (
        <span className="pb-3">
          <Confirmation
            annuler={() => setConfirmation(false)}
            effacer={() => {
              setConfirmation(false);
              draft.restart();
            }}
          />
        </span>
      )}
      {confirmation && !surPlace && (
        <Modale
          titre={QUESTION}
          fermerEnDehors
          onClose={() => setConfirmation(false)}
          className="w-[min(100%-32px,380px)]"
        >
          {fermer => (
            <div className="rounded-[var(--radius-lg)] bg-surface p-[18px]">
              <Confirmation
                annuler={fermer}
                effacer={() => {
                  fermer();
                  draft.restart();
                }}
              />
            </div>
          )}
        </Modale>
      )}
    </span>
  );
}
