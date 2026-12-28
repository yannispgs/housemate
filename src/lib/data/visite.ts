/**
 * A pet's visit to the vet (decision of 14/12/2026): the care its form offers
 * to tick, and what saving it does — all or nothing, in the transaction of the
 * signed-in person.
 */
import type { Carnet } from "@/lib/data/carnet";
import type { VisiteSaisie } from "@/lib/data/saisie";
import {
  lireCarnet,
  lireFiche,
  listerEcheances,
  noterIntervention,
  type Tx,
} from "@/lib/data/store";
import {
  derniereFois,
  type EcheanceRow,
  occurrenceACocher,
  soinsACocher,
} from "@/lib/data/views";
import { fromISO, type PlainDate, toISO } from "@/lib/domain/plain-date";
import type { Duration } from "@/lib/domain/recurrence";
import { SOIN_LABELS } from "@/lib/domain/soins";

const FICHE_FERMEE: ResultatVisite = {
  ok: false,
  erreur: "Une visite se note sur la fiche active d'un animal.",
};

/** A followed care, as the visit form offers it. */
export interface SoinPropose {
  readonly echeanceId: string;
  readonly nom: string;
  /** YYYY-MM-DD: the due date ticked; saving refuses if it changed. */
  readonly limite: string;
  readonly every: Duration;
  /** YYYY-MM-DD of the last time; `null`: never noted. */
  readonly dernier: string | null;
}

/** The care of a fiche a visit can tick, even early. */
export function soinsProposables(
  rows: readonly EcheanceRow[],
  carnet: Pick<Carnet, "soins">,
  today: PlainDate,
): SoinPropose[] {
  return rows.flatMap(row => {
    const occurrence = occurrenceACocher(row, today, true);

    if (
      !carnet.soins.includes(row.id) ||
      row.soin === undefined ||
      row.recurrence?.kind !== "sinceCompletion" ||
      occurrence === null
    ) {
      return [];
    }

    const dernier = derniereFois(row);

    return [
      {
        echeanceId: row.id,
        nom: SOIN_LABELS[row.soin],
        limite: toISO(occurrence),
        every: row.recurrence.after,
        dernier: dernier === null ? null : toISO(dernier),
      },
    ];
  });
}

export type ResultatVisite =
  | { readonly ok: true; readonly interventionId: string }
  | { readonly ok: false; readonly erreur: string };

/**
 * Save a visit: only on a living, visible fiche of a pet, and only with the
 * open care of that fiche. Nothing is written otherwise.
 */
export async function enregistrerVisite(
  tx: Tx,
  visite: VisiteSaisie,
  today: PlainDate,
): Promise<ResultatVisite> {
  const fiche = await lireFiche(tx, visite.ficheId);

  if (fiche?.nature !== "animal" || fiche.archiveeLe !== null) {
    return FICHE_FERMEE;
  }

  const le = fromISO(visite.le);
  const { soins: ouverts } = await lireCarnet(tx, visite.ficheId);
  const rows = await listerEcheances(tx);
  const coches = soinsACocher(
    rows.filter(row => ouverts.includes(row.id)),
    visite.soins,
    le,
    today,
  );

  if ("erreur" in coches) {
    return { ok: false, erreur: coches.erreur };
  }

  const interventionId = await noterIntervention(tx, {
    ficheId: visite.ficheId,
    le,
    compteur: null,
    cout: visite.cout,
    consommables: [],
    echeances: coches.soins.map(s => ({ ...s, note: null })),
    libres: visite.motif === null ? [] : [visite.motif],
    note: visite.note,
  });

  // Archived since it was read above.
  return interventionId === null ? FICHE_FERMEE : { ok: true, interventionId };
}
