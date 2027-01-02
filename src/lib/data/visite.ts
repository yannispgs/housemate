/**
 * A pet's visit to the vet (decision of 14/12/2026): the care its form offers
 * to tick, and what saving it does — all or nothing, in the transaction of the
 * signed-in person.
 */
import { isDeepStrictEqual } from "node:util";
import type { Carnet } from "@/lib/data/carnet";
import type { VisiteSaisie } from "@/lib/data/saisie";
import {
  lireCarnet,
  lireFiche,
  lireIntervention,
  listerEcheances,
  noterIntervention,
  retenirFiche,
  type Tx,
} from "@/lib/data/store";
import {
  derniereFois,
  type EcheanceRow,
  occurrenceDatee,
  vuesACocher,
} from "@/lib/data/views";
import { fromISO, type PlainDate, toISO } from "@/lib/domain/plain-date";
import type { Duration } from "@/lib/domain/recurrence";
import { SOIN_LABELS } from "@/lib/domain/soins";

const FICHE_FERMEE: ResultatVisite = {
  ok: false,
  erreur: "Une visite se note sur la fiche active d'un animal.",
};

/** A followed care or another échéance, as the visit form offers it. */
export interface SoinPropose {
  readonly echeanceId: string;
  readonly nom: string;
  /** YYYY-MM-DD: the due date ticked; saving refuses if it changed. */
  readonly limite: string;
  /** `null`: the next one is not counted from the visit. */
  readonly every: Duration | null;
  /** YYYY-MM-DD of the last time; `null`: never noted. */
  readonly dernier: string | null;
  /** A followed care, rather than an échéance entered by hand. */
  readonly soin: boolean;
}

/**
 * What a visit can tick on a fiche: its followed care first, then its other
 * open échéances, entered by hand (decision of 28/12/2026); early too, except a
 * series on fixed dates (`occurrenceDatee`).
 */
export function soinsProposables(
  rows: readonly EcheanceRow[],
  carnet: Pick<Carnet, "soins" | "echeances">,
  today: PlainDate,
): SoinPropose[] {
  const proposables = [carnet.soins, carnet.echeances].flatMap(ids =>
    rows.filter(row => ids.includes(row.id)),
  );

  return proposables.flatMap(row => {
    const occurrence = occurrenceDatee(row, today);

    if (occurrence === null) {
      return [];
    }

    const dernier = derniereFois(row);

    return [
      {
        echeanceId: row.id,
        nom: row.soin === undefined ? row.titre : SOIN_LABELS[row.soin],
        limite: toISO(occurrence),
        every:
          row.recurrence?.kind === "sinceCompletion"
            ? row.recurrence.after
            : null,
        dernier: dernier === null ? null : toISO(dernier),
        soin: row.soin !== undefined,
      },
    ];
  });
}

export type ResultatVisite =
  | { readonly ok: true; readonly interventionId: string }
  | {
      readonly ok: false;
      readonly erreur: string;
      /** It is saved already, as first sent: sending it again is no use. */
      readonly dejaNotee?: true;
    };

const refus = (erreur: string): ResultatVisite => ({ ok: false, erreur });

/**
 * The visit already recorded under this id: its first answer was lost, and the
 * form was sent again. What was changed since is not saved, and it is said.
 * `null`: it is a new visit.
 */
async function visiteDejaNotee(
  tx: Tx,
  visite: VisiteSaisie,
): Promise<ResultatVisite | null> {
  const { id } = visite;
  const notee = id === undefined ? null : await lireIntervention(tx, id);

  if (id === undefined || notee === null) {
    return null;
  }

  if (notee.ficheId !== visite.ficheId) {
    return refus("L'enregistrement a échoué : recharge la page.");
  }

  const envoyee: typeof notee = {
    ficheId: visite.ficheId,
    le: visite.le,
    cout: visite.cout,
    note: visite.note,
    libres: visite.motif === null ? [] : [visite.motif],
    echeances: visite.soins.map(s => s.echeanceId).toSorted(),
  };

  return isDeepStrictEqual(notee, envoyee)
    ? { ok: true, interventionId: id }
    : {
        ok: false,
        erreur:
          "Cette visite est déjà enregistrée, telle que tu l'avais saisie d'abord : ce que tu as changé depuis n'est pas gardé.",
        dejaNotee: true,
      };
}

/**
 * Save a visit: only on a living, visible fiche of a pet, only with the open
 * échéances of that fiche, and only once, however many times it is sent.
 * Nothing is written otherwise.
 */
export async function enregistrerVisite(
  tx: Tx,
  visite: VisiteSaisie,
  today: PlainDate,
): Promise<ResultatVisite> {
  await retenirFiche(tx, visite.ficheId);
  const deja = await visiteDejaNotee(tx, visite);

  if (deja !== null) {
    return deja;
  }

  const fiche = await lireFiche(tx, visite.ficheId);

  if (fiche?.nature !== "animal" || fiche.archiveeLe !== null) {
    return FICHE_FERMEE;
  }

  const le = fromISO(visite.le);
  const carnet = await lireCarnet(tx, visite.ficheId);
  const ouverts = new Set([...carnet.soins, ...carnet.echeances]);
  const rows = await listerEcheances(tx);
  const coches = vuesACocher(
    rows.filter(row => ouverts.has(row.id)),
    visite.soins,
    le,
    today,
  );

  if ("erreur" in coches) {
    return refus(coches.erreur);
  }

  const interventionId = await noterIntervention(tx, {
    id: visite.id,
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
