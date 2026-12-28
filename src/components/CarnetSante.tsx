"use client";

/**
 * A pet's « Carnet de santé » (decision of 14/12/2026): what was spent this
 * year and the previous one, « Noter une visite », then the history by visit,
 * from most recent to oldest. Care noted alone, from the home screen, is an
 * entry too. Weighings and the followed care have their own sections.
 */
import { useState } from "react";
import {
  depensesDuCarnet,
  type EntreeCarnet,
  enteteEntree,
  euros,
  type InterventionCarnet,
  interventionsDuCarnet,
} from "@/lib/data/carnet";
import { NoterVisite, type OptionsVisite } from "./NoterVisite";
import { Panel, SectionLabel } from "./Screen";

/** An attachment of the fiche, with the visit it comes from. */
export interface PieceDeVisite {
  readonly id: string;
  readonly nom: string;
  readonly typeMime: string;
  readonly interventionId: string | null;
}

/** The visits shown without opening the history. */
const VISIBLES = 3;

function Visite({
  visite,
  pieces,
}: Readonly<{
  visite: InterventionCarnet;
  pieces: readonly PieceDeVisite[];
}>) {
  return (
    <li className="flex flex-col gap-0.5">
      <span className="text-[12.5px] text-ink-secondary">
        {enteteEntree(visite)}
      </span>
      {visite.lignes.map(ligne => (
        <span key={ligne.cle} className="flex flex-col">
          <span className="text-[15px] text-ink">{ligne.libelle}</span>
          {ligne.note && (
            <span className="whitespace-pre-line text-[13.5px] text-ink-secondary">
              {ligne.note}
            </span>
          )}
        </span>
      ))}
      {visite.remarque && (
        <span className="whitespace-pre-line text-[13.5px] text-ink-secondary">
          {visite.remarque}
        </span>
      )}
      {pieces.map(piece => (
        <a
          key={piece.id}
          href={`/api/pieces-jointes/${piece.id}`}
          target="_blank"
          rel="noopener"
          className="flex min-h-11 items-center self-start text-[13.5px] text-ink underline"
        >
          {piece.nom} ({piece.typeMime === "application/pdf" ? "PDF" : "photo"})
        </a>
      ))}
    </li>
  );
}

export function CarnetSante({
  entrees,
  pieces,
  annee,
  modifiable,
  visite,
}: Readonly<{
  entrees: readonly EntreeCarnet[];
  /** All the fiche's attachments: those of a visit show with it. */
  pieces: readonly PieceDeVisite[];
  /** The current year, in Paris. */
  annee: number;
  /** False on an archived fiche: its log is only read. */
  modifiable: boolean;
  visite: OptionsVisite;
}>) {
  const [ouvert, setOuvert] = useState(false);
  const visites = interventionsDuCarnet(entrees);
  const depenses = depensesDuCarnet(visites, annee);
  const caches = visites.length - VISIBLES;

  return (
    <Panel className="gap-3 p-[18px]">
      <SectionLabel count={visites.length}>Carnet de santé</SectionLabel>
      {depenses.length > 0 && (
        <span className="text-[13.5px] text-ink-secondary">
          Dépensé :{" "}
          {depenses.map(d => `${euros(d.total)} en ${d.annee}`).join(", ")}
        </span>
      )}
      {visites.length === 0 && (
        <span className="text-[13.5px] leading-normal text-ink-secondary">
          {modifiable
            ? "Rien de noté pour l'instant. Note une visite chez le vétérinaire : ce qui a été fait, son coût, l'ordonnance."
            : "Rien n'a été noté dans ce carnet."}
        </span>
      )}
      {modifiable && <NoterVisite options={visite} />}
      {visites.length > 0 && (
        <ol className="m-0 flex list-none flex-col gap-3 p-0">
          {(ouvert ? visites : visites.slice(0, VISIBLES)).map(v => (
            <Visite
              key={v.cle}
              visite={v}
              pieces={pieces.filter(p => p.interventionId === v.cle)}
            />
          ))}
        </ol>
      )}
      {caches > 0 && (
        <button
          type="button"
          aria-expanded={ouvert}
          onClick={() => setOuvert(!ouvert)}
          className="min-h-11 cursor-pointer self-start border-0 bg-transparent p-0 text-[13.5px] text-ink underline"
        >
          {ouvert
            ? "Masquer les plus anciennes"
            : `Voir les plus anciennes (${caches})`}
        </button>
      )}
    </Panel>
  );
}
