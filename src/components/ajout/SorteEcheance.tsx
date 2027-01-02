"use client";

/**
 * Add an échéance: a reminder, or a maintenance (decision of 12/12/2026). The
 * toggle at the top chooses the form; the reminder's is the former one.
 */
import { useState } from "react";
import { z } from "zod";
import { useFormDraft } from "@/hooks/use-form-draft";
import type { DraftFields } from "@/lib/ui/form-draft";
import { EcheanceForm } from "./EcheanceForm";
import { EntretienForm, type FicheEntretenue } from "./EntretienForm";

/** What is added: a reminder, or a maintenance to follow. */
export type Sorte = "rappel" | "entretien";

/** The toggle is kept with the drafts: a reload lands on the same form. */
const CHAMPS_SORTE: DraftFields<{ sorte: Sorte }> = {
  sorte: { label: "Sorte d'échéance", schema: z.enum(["rappel", "entretien"]) },
};

const LIBELLES: Readonly<Record<Sorte, string>> = {
  rappel: "Rappel",
  entretien: "Entretien",
};

/** The Rappel / Entretien choice, then the matching form. */
export function SorteEcheance({
  sorte: depart,
  fiches,
  entretenues,
  ficheId,
  aujourdhui,
  categories,
}: Readonly<{
  sorte: Sorte;
  fiches: readonly { readonly id: string; readonly titre: string }[];
  /** Vehicles and equipments: those with a maintenance log. */
  entretenues: readonly FicheEntretenue[];
  /** The fiche chosen in advance, from its log. */
  ficheId?: string;
  aujourdhui: string;
  categories: readonly string[];
}>) {
  const [sorte, setSorte] = useState<Sorte>(depart);
  useFormDraft({
    form: `ajout.sorte.${depart}`,
    fields: CHAMPS_SORTE,
    value: { sorte },
    onResume: repris => setSorte(repris.sorte),
  });

  return (
    <div className="flex flex-col gap-4">
      <fieldset className="m-0 grid grid-cols-2 rounded-full border border-border bg-grid p-1">
        <legend className="sr-only">Sorte d'échéance</legend>
        {(["rappel", "entretien"] as const).map(s => (
          <label
            key={s}
            className={`flex h-11 cursor-pointer items-center justify-center rounded-full text-[15px] font-semibold has-focus-visible:outline-2 has-focus-visible:outline-ink ${sorte === s ? "bg-surface text-ink shadow-sm" : "text-ink-secondary"}`}
          >
            <input
              type="radio"
              name="sorte-echeance"
              value={s}
              checked={sorte === s}
              onChange={() => setSorte(s)}
              className="sr-only"
            />
            {LIBELLES[s]}
          </label>
        ))}
      </fieldset>
      {sorte === "rappel" ? (
        <EcheanceForm
          fiches={fiches}
          aujourdhui={aujourdhui}
          categories={categories}
        />
      ) : (
        <>
          <span className="text-[13px] leading-normal text-ink-secondary">
            Une pièce ou un produit à remplacer : tous les tant de kilomètres,
            ou tous les tant de mois.
          </span>
          <EntretienForm
            fiches={entretenues}
            ficheId={ficheId}
            aujourdhui={aujourdhui}
          />
        </>
      )}
    </div>
  );
}
