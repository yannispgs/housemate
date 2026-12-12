"use client";

/**
 * Ajouter une échéance : un rappel, ou un entretien (décision du
 * 12/12/2026). La bascule en tête choisit le formulaire ; le rappel reste
 * celui d'avant.
 */
import { useState } from "react";
import { EcheanceForm } from "./EcheanceForm";
import { EntretienForm, type FicheEntretenue } from "./EntretienForm";

/** Ce qu'on ajoute : un rappel, ou un entretien à suivre. */
export type Sorte = "rappel" | "entretien";

const LIBELLES: Readonly<Record<Sorte, string>> = {
  rappel: "Rappel",
  entretien: "Entretien",
};

/** Le choix Rappel / Entretien, puis le formulaire qui va avec. */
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
  /** Les véhicules et équipements : ceux qui ont un carnet d'entretien. */
  entretenues: readonly FicheEntretenue[];
  /** La fiche choisie d'avance, depuis son carnet. */
  ficheId?: string;
  aujourdhui: string;
  categories: readonly string[];
}>) {
  const [sorte, setSorte] = useState<Sorte>(depart);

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
