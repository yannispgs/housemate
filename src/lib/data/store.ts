/**
 * What the app reads and writes in the database ON BEHALF of the signed-in person.
 *
 * ⚠️ A single door: `commeMembre`. It sets the identity for the transaction
 * only (never for the session, which would leak behind the pooler), reads it
 * a first time as owner, THEN takes the `authenticated` role: RLS
 * applies to everything that follows (order imposed by pg_session_jwt, see
 * migration 0003). No query of this module runs outside this
 * door.
 */
import type postgres from "postgres";
import {
  NIVEAUX,
  type Niveau,
  REGLAGES_PAR_DEFAUT,
  type ReglagesAnniversaires,
  recurrenceAnniversaire,
  titreAnniversaire,
} from "@/lib/data/anniversaires";
import type { Carnet, EntreeCarnet } from "@/lib/data/carnet";
import {
  avecInfos,
  echeancesDerivees,
  LIBELLE_EXPIRATION,
  LIBELLE_PREMIERE_IMMATRICULATION,
} from "@/lib/data/infos";
import {
  avecArrosage,
  avecAttribut,
  avecPlantation,
  LIBELLE_EMPLACEMENT,
  type Plantation,
} from "@/lib/data/plantes";
import { parseRecurrence } from "@/lib/data/recurrence-json";
import {
  type Attribut,
  avecEntretien,
  dureeDeVie,
  type EntretienSaisie,
  LIBELLE_DATE_ACHAT,
  type NouvelleEcheance,
  type NouvelleFiche,
} from "@/lib/data/saisie";
import {
  avecSoins,
  type EcheanceSoin,
  echeanceSoin,
  echeancesDesSoins,
  premierSoin,
  type SoinSaisi,
  soinsDe,
} from "@/lib/data/soins";
import type {
  CompletionRow,
  EcheanceRow,
  FicheRow,
  Nature,
} from "@/lib/data/views";
import type { PeriodeArrosage } from "@/lib/domain/arrosage";
import {
  type Consommable,
  PART_DU_PREAVIS,
  type Releve,
  type TenueConsommable,
} from "@/lib/domain/entretien";
import { fromISO, type PlainDate, toISO } from "@/lib/domain/plain-date";
import type { Pesee } from "@/lib/domain/poids";
import type { Duration } from "@/lib/domain/recurrence";
import type { Reminder, ReminderUnit } from "@/lib/domain/reminders";

import {
  CLES_SOIN,
  preavisSoinSuivi,
  soinDeSource,
  sourceSoin,
} from "@/lib/domain/soins";

import type { Importance, Tenure } from "@/lib/ui/deadline";
import type { FrostRow, MarginRow } from "@/lib/ui/frost";

export type Tx = postgres.TransactionSql;

export async function commeMembre<T>(
  sql: postgres.Sql,
  authUserId: string,
  run: (tx: Tx) => Promise<T>,
): Promise<T> {
  return (await sql.begin(async tx => {
    await tx`
      select set_config('request.jwt.claims', ${JSON.stringify({ sub: authUserId })}, true),
        auth.user_id()`;
    await tx`set local role authenticated`;

    return run(tx);
  })) as T;
}

/** The signed-in person's household name, or `null` without a household. */
export async function lireFoyer(tx: Tx): Promise<string | null> {
  const [row] = await tx`select nom from app.foyers`;

  return (row?.nom as string | undefined) ?? null;
}

/**
 * The categories already used by the household: those of fiches and
 * échéances only (a linked échéance takes its own from its fiche, § 5.4).
 */
export async function listerCategories(tx: Tx): Promise<string[]> {
  const rows = await tx<{ categorie: string }[]>`
    select categorie from app.fiches where categorie is not null
    union
    select categorie from app.echeances
    where fiche_id is null and categorie is not null`;

  return rows.map(r => r.categorie);
}

/** The brands already entered by the household: the « Marque » attribute of its fiches. */
export async function listerMarques(tx: Tx): Promise<string[]> {
  const rows = await tx<{ marque: string }[]>`
    select distinct attribut->>'valeur' as marque
    from app.fiches, jsonb_array_elements(attributs) as attribut
    where attribut->>'libelle' = 'Marque' and attribut->>'type' = 'texte'`;

  return rows.map(r => r.marque);
}

/** The locations already given to the household's plants (§ 12.4). */
export async function listerEmplacements(tx: Tx): Promise<string[]> {
  const rows = await tx<{ emplacement: string }[]>`
    select distinct attribut->>'valeur' as emplacement
    from app.fiches, jsonb_array_elements(attributs) as attribut
    where nature = 'plante'
      and attribut->>'libelle' = ${LIBELLE_EMPLACEMENT}
      and attribut->>'type' = 'texte'`;

  return rows.map(r => r.emplacement);
}

export async function listerFiches(tx: Tx): Promise<FicheRow[]> {
  return (await tx`
    select id::text, nature, titre, categorie, attributs
    from app.fiches
    where archivee_le is null
    order by titre`) as unknown as FicheRow[];
}

/** Archived fiches: out of the current view, still viewable (§ 4.5). */
export async function listerFichesArchivees(tx: Tx): Promise<FicheRow[]> {
  return (await tx`
    select id::text, nature, titre, categorie, attributs
    from app.fiches
    where archivee_le is not null
    order by titre`) as unknown as FicheRow[];
}

interface EcheanceSql {
  id: string;
  titre: string;
  categorie: string | null;
  recurrence: unknown;
  tolerance_jours: number;
  preavis_jours: number | null;
  tenue: Tenure;
  importance: Importance;
  fiche_id: string | null;
  fiche_titre: string | null;
  destinataire: string;
  pour_moi: boolean;
  cree_le: string;
  completions: { occurrence: string; faite_le: string }[];
  rappels: {
    nombre: number;
    unite: ReminderUnit;
    email: boolean;
    push: boolean;
  }[];
  notifier: boolean | null;
  controle: boolean;
  source: string | null;
}

/** The pet care an échéance follows, if it is one. */
function soinDe(source: string | null): Pick<EcheanceRow, "soin"> {
  const soin = soinDeSource(source);

  return soin === null ? {} : { soin };
}

export async function listerEcheances(tx: Tx): Promise<EcheanceRow[]> {
  // A completion cancelled, or corrected by a more recent version, does not
  // count: only the last version of each gesture counts (§ 3.3).
  const rows = (await tx`
    select
      e.id::text, e.titre,
      coalesce(e.recurrence->>'source' = ${LIBELLE_PREMIERE_IMMATRICULATION},
        false) as controle,
      e.recurrence->>'source' as source,
      -- Linked to a fiche, the échéance takes its category (§ 5.4).
      case when e.fiche_id is null then e.categorie else f.categorie end
        as categorie,
      e.recurrence, e.tolerance_jours,
      e.preavis_jours, e.tenue, e.importance, e.fiche_id::text,
      f.titre as fiche_titre,
      case
        when e.destinataire_membre is null and e.destinataire_groupe is null
          then 'Foyer'
        when e.destinataire_membre = app.membre_courant() then 'Moi'
        else coalesce(
          (select s.surnom from app.surnoms s
            where s.observateur = app.membre_courant()
              and (s.observe_membre = e.destinataire_membre
                or s.observe_groupe = e.destinataire_groupe)),
          case when e.destinataire_groupe is null then 'Un membre'
            else 'Un groupe' end)
      end as destinataire,
      -- What concerns me (§ 6): mine, one of my groups', or the whole
      -- household's.
      coalesce(
        (e.destinataire_membre is null and e.destinataire_groupe is null)
          or e.destinataire_membre = app.membre_courant()
          or e.destinataire_groupe in (
            select g.groupe_id from app.groupe_membres g
            where g.membre_id = app.membre_courant()),
        false) as pour_moi,
      to_char(e.cree_le at time zone 'Europe/Paris', 'YYYY-MM-DD') as cree_le,
      coalesce((
        select json_agg(json_build_object(
          'occurrence', to_char(c.occurrence, 'YYYY-MM-DD'),
          'faite_le', to_char(c.faite_le, 'YYYY-MM-DD')))
        from app.completions c
        where c.echeance_id = e.id
          and not c.annulee
          and not exists (
            select from app.completions v where v.corrige = c.id)
      ), '[]') as completions,
      coalesce((
        select json_agg(json_build_object(
          'nombre', r.nombre, 'unite', r.unite, 'email', r.email,
          'push', r.push) order by r.nombre, r.unite)
        from app.rappels r where r.echeance_id = e.id
      ), '[]') as rappels,
      -- RLS only lets me read my own exceptions.
      (select x.notifier from app.exceptions_push x
        where x.echeance_id = e.id) as notifier
    from app.echeances e
    left join app.fiches f on f.id = e.fiche_id
    -- An archived fiche's échéances stop with it (§ 4.5), and resume if
    -- it is restored — even for someone who cannot see the fiche.
    where e.archivee_le is null
      and (e.fiche_id is null or not app.fiche_archivee(e.fiche_id))
      -- Birthday reminders stop when the fiche is no longer a person
      -- (decision of 09/12/2026), and resume if it becomes one again.
      -- A fiche I cannot see does not decide: the reminder stays.
      and (f.id is null or f.nature = 'personne' or not exists (
        select from app.anniversaires a where a.echeance_id = e.id))`) as unknown as EcheanceSql[];

  return rows.map(row => ({
    id: row.id,
    titre: row.titre,
    categorie: row.categorie,
    recurrence: parseRecurrence(row.recurrence),
    ...soinDe(row.source),
    toleranceJours: row.tolerance_jours,
    preavisJours: row.preavis_jours,
    tenue: row.tenue,
    importance: row.importance,
    ficheId: row.fiche_id,
    ficheTitre: row.fiche_titre,
    destinataire: row.destinataire,
    pourMoi: row.pour_moi,
    creeLe: fromISO(row.cree_le),
    completions: row.completions.map(
      (c): CompletionRow => ({
        occurrence: fromISO(c.occurrence),
        faiteLe: fromISO(c.faite_le),
      }),
    ),
    rappels: row.rappels.map(r => ({
      amount: r.nombre,
      unit: r.unite,
      channels: [
        ...(r.email ? (["email"] as const) : []),
        ...(r.push ? (["push"] as const) : []),
      ],
    })),
    notifier: row.notifier,
    ...(row.controle && { controle: true }),
  }));
}

/**
 * Tick an occurrence: « done », the real day of the gesture, and what was
 * noted about it (a technical inspection's defects). Returns its id.
 */
export async function completer(
  tx: Tx,
  echeanceId: string,
  occurrence: PlainDate,
  faiteLe: PlainDate,
  note: string | null = null,
): Promise<string> {
  const [row] = await tx`
    insert into app.completions (echeance_id, occurrence, faite_le, note)
    values (${echeanceId}, ${toISO(occurrence)}, ${toISO(faiteLe)}, ${note})
    returning id::text`;

  return row?.id as string;
}

/**
 * Cancel a completion. The log is never erased (§ 3.3): the cancellation
 * is a new row, which corrects the previous one by declaring it cancelled.
 * Replayed, it writes nothing more: a row already corrected, or itself a
 * cancellation, is left alone.
 */
export async function annulerCompletions(
  tx: Tx,
  completionIds: readonly string[],
): Promise<void> {
  await tx`
    insert into app.completions
      (echeance_id, occurrence, faite_le, corrige, annulee)
    select c.echeance_id, c.occurrence, c.faite_le, c.id, true
    from app.completions c
    where c.id = any(${completionIds as string[]}::uuid[])
      and not c.annulee
      and not exists (
        select from app.completions v where v.corrige = c.id)`;
}

/* ------------------------------------------------------------------------ */
/* Additions                                                                */
/* ------------------------------------------------------------------------ */

export async function creerFiche(
  tx: Tx,
  fiche: NouvelleFiche,
): Promise<string> {
  const [row] = await tx`
    insert into app.fiches (nature, titre, categorie, attributs)
    values (${fiche.nature}, ${fiche.titre}, ${fiche.categorie},
      ${tx.json(fiche.attributs as unknown as postgres.JSONValue)})
    returning id::text`;

  return row?.id as string;
}

export async function creerEcheance(
  tx: Tx,
  echeance: NouvelleEcheance,
): Promise<string> {
  const [row] = await tx`
    insert into app.echeances (
      titre, categorie, recurrence, tolerance_jours, preavis_jours, tenue,
      importance, fiche_id)
    values (${echeance.titre},
      ${echeance.ficheId === null ? echeance.categorie : null},
      ${tx.json(echeance.recurrence as postgres.JSONValue)},
      ${echeance.toleranceJours}, ${echeance.preavisJours}, ${echeance.tenue},
      ${echeance.importance}, ${echeance.ficheId})
    returning id::text`;
  const id = row?.id as string;

  // « N after the last time »: the last known time is a gesture done.
  if (echeance.derniereFois !== null) {
    const jour = fromISO(echeance.derniereFois);
    await completer(tx, id, jour, jour);
  }

  await Promise.all([
    ...echeance.rappels.map(r => ajouterRappel(tx, id, r)),
    ...(echeance.notifier === null
      ? []
      : [definirExceptionPush(tx, id, echeance.notifier)]),
  ]);

  return id;
}

/** Add a manual reminder to an échéance (§ 6). */
export async function ajouterRappel(
  tx: Tx,
  echeanceId: string,
  rappel: Reminder,
): Promise<void> {
  await tx`
    insert into app.rappels (echeance_id, nombre, unite, email, push)
    values (${echeanceId}, ${rappel.amount}, ${rappel.unit},
      ${rappel.channels.includes("email")}, ${rappel.channels.includes("push")})`;
}

/**
 * My push exception on an échéance (§ 6): make it notify whatever
 * the table says (`true`), silence it (`false`), or go back to the table
 * (`null`).
 */
export async function definirExceptionPush(
  tx: Tx,
  echeanceId: string,
  notifier: boolean | null,
): Promise<void> {
  await (notifier === null
    ? tx`delete from app.exceptions_push where echeance_id = ${echeanceId}`
    : tx`
        insert into app.exceptions_push (echeance_id, notifier)
        values (${echeanceId}, ${notifier})
        on conflict (membre_id, echeance_id)
          do update set notifier = excluded.notifier`);
}

/** The object's fiche and its end of warranty, together or not at all. */
export async function creerGarantie(
  tx: Tx,
  garantie: {
    readonly fiche: NouvelleFiche;
    readonly echeance: Omit<
      NouvelleEcheance,
      "ficheId" | "derniereFois" | "rappels" | "notifier"
    >;
  },
): Promise<string> {
  const ficheId = await creerFiche(tx, garantie.fiche);
  await creerEcheance(tx, {
    ...garantie.echeance,
    ficheId,
    derniereFois: null,
    rappels: [],
    notifier: null,
  });

  return ficheId;
}

export interface NouvellePieceJointe {
  readonly ficheId: string;
  readonly nom: string;
  readonly typeMime: string;
  readonly taille: number;
  readonly cle: string;
  /** The visit it comes from; absent: attached to the fiche alone. */
  readonly interventionId?: string | null;
}

export async function ajouterPieceJointe(
  tx: Tx,
  piece: NouvellePieceJointe,
): Promise<string> {
  const [row] = await tx`
    insert into app.pieces_jointes
      (fiche_id, nom, type_mime, taille, cle, intervention_id)
    values (${piece.ficheId}, ${piece.nom}, ${piece.typeMime}, ${piece.taille},
      ${piece.cle}, ${piece.interventionId ?? null})
    returning id::text`;

  return row?.id as string;
}

/**
 * Is a file already recorded at this storage key? The caller has checked that
 * the fiche named in the key is visible, and an attachment is visible with its
 * fiche: under RLS, none is missed.
 */
export async function pieceEnregistree(tx: Tx, cle: string): Promise<boolean> {
  const rows = await tx`
    select 1 from app.pieces_jointes where cle = ${cle}`;

  return rows.length > 0;
}

/** Is it a visible intervention of this very fiche? */
export async function interventionDeFiche(
  tx: Tx,
  ficheId: string,
  interventionId: string,
): Promise<boolean> {
  const rows = await tx`
    select from app.interventions
    where id = ${interventionId} and fiche_id = ${ficheId}`;

  return rows.length === 1;
}

/** An intervention as it was recorded, to compare it with one sent again. */
export interface InterventionNotee {
  readonly ficheId: string;
  /** YYYY-MM-DD. */
  readonly le: string;
  readonly cout: number | null;
  readonly note: string | null;
  /** Its free lines, sorted. */
  readonly libres: readonly string[];
  /** The échéances it ticked, sorted, even if cancelled since. */
  readonly echeances: readonly string[];
}

/** A visible intervention, or `null`. */
export async function lireIntervention(
  tx: Tx,
  id: string,
): Promise<InterventionNotee | null> {
  const [row] = await tx<InterventionNotee[]>`
    select i.fiche_id::text as "ficheId", i.fait_le::text as le,
      i.cout::float8 as cout, i.note,
      array(select l.libelle from app.lignes_libres l
        where l.intervention_id = i.id) as libres,
      array(select distinct c.echeance_id::text from app.completions c
        where c.intervention_id = i.id) as echeances
    from app.interventions i
    where i.id = ${id}`;

  return row === undefined
    ? null
    : {
        ...row,
        libres: row.libres.toSorted(),
        echeances: row.echeances.toSorted(),
      };
}

/**
 * Hold a visible fiche until the end of the transaction: two recordings on it
 * then follow one another, the second seeing what the first did.
 */
export async function retenirFiche(tx: Tx, id: string): Promise<void> {
  await tx`select from app.fiches where id = ${id} for update`;
}

/**
 * Reserve the room of an upload in the household's quota, in bytes, private
 * fiches and pending uploads included (migration 0024). `false`: no room.
 */
export async function reserverEnvoi(
  tx: Tx,
  cle: string,
  taille: number,
  quota: number,
): Promise<boolean> {
  const [row] = await tx`
    select app.reserver_envoi(${cle}, ${taille}, ${quota}) as reserve`;

  return row?.reserve as boolean;
}

/** The upload is saved: its reservation has no more reason to be. */
export async function libererEnvoi(tx: Tx, cle: string): Promise<void> {
  await tx`select app.liberer_envoi(${cle})`;
}

/* ------------------------------------------------------------------------ */
/* A fiche, in detail                                                       */
/* ------------------------------------------------------------------------ */

export interface FicheDetail {
  readonly id: string;
  readonly nature: FicheRow["nature"];
  readonly titre: string;
  readonly categorie: string | null;
  readonly attributs: readonly Attribut[];
  /** ISO instant of the archiving, or `null` for an active fiche. */
  readonly archiveeLe: string | null;
  /**
   * Nothing hangs from it, not even a datum hidden from me (migration
   * 0020): it can be deleted; otherwise, it is archived.
   */
  readonly vide: boolean;
  readonly echeances: readonly {
    readonly id: string;
    readonly titre: string;
  }[];
  readonly pieces: readonly {
    readonly id: string;
    readonly nom: string;
    readonly typeMime: string;
    readonly taille: number;
    readonly ajouteeLe: string;
    /** The visit it comes from, if it is one. */
    readonly interventionId: string | null;
  }[];
}

/**
 * Rename a visible fiche (§ 4.2). Returns `false` if it does not exist or
 * is not visible: nothing is changed.
 */
export async function renommerFiche(
  tx: Tx,
  id: string,
  titre: string,
): Promise<boolean> {
  const rows = await tx`
    update app.fiches set titre = ${titre} where id = ${id} returning id`;

  return rows.length === 1;
}

/**
 * Change a fiche's type and category (decision of 09/12/2026). Returns
 * `false` if it is not found or archived. Its derived échéances follow: call
 * `deriver` afterwards.
 */
export async function reclasserFiche(
  tx: Tx,
  id: string,
  nature: Nature,
  categorie: string | null,
): Promise<boolean> {
  const rows = await tx`
    update app.fiches set nature = ${nature}, categorie = ${categorie}
    where id = ${id} and archivee_le is null returning id`;

  return rows.length === 1;
}

/**
 * Archive a visible fiche (§ 4.5): it leaves the current view and its
 * échéances stop. Returns `false` if it is not found or already
 * archived.
 */
export async function archiverFiche(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`
    update app.fiches set archivee_le = now()
    where id = ${id} and archivee_le is null
    returning id`;

  return rows.length === 1;
}

/**
 * Restore an archived fiche: it comes back, its échéances resume.
 * Returns `false` if it is not found or not archived.
 */
export async function restaurerFiche(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`
    update app.fiches set archivee_le = null
    where id = ${id} and archivee_le is not null
    returning id`;

  return rows.length === 1;
}

/** What became of a fiche we tried to delete. */
export type Suppression = "supprimee" | "introuvable" | "a-des-donnees";

/**
 * Delete an empty fiche (household decision, 07/12/2026). A datum that
 * hangs from it, even one invisible to me, makes the database refuse (foreign
 * key, migration 0020): the fiche survives, and so does the transaction
 * thanks to the savepoint.
 */
export async function supprimerFiche(tx: Tx, id: string): Promise<Suppression> {
  try {
    const rows = await tx.savepoint(
      sp => sp`delete from app.fiches where id = ${id} returning id`,
    );

    return rows.length === 1 ? "supprimee" : "introuvable";
  } catch (error_) {
    /* c8 ignore start -- defensive: only the foreign key refuses here. */
    if ((error_ as { code?: string }).code !== "23503") {
      throw error_;
    }
    /* c8 ignore stop */

    return "a-des-donnees";
  }
}

/**
 * Potted or in the ground, the location and the frost thresholds of a visible plant
 * (§ 12.2, § 12.4): replaced in place or removed if empty. Returns
 * `false` if the fiche is not a visible plant.
 */
export async function modifierPlante(
  tx: Tx,
  id: string,
  plante: Plantation,
): Promise<boolean> {
  const [fiche] = await tx<{ attributs: Attribut[] }[]>`
    select attributs from app.fiches
    where id = ${id} and nature = 'plante'
    for update`;

  if (fiche === undefined) {
    return false;
  }

  const attributs = avecPlantation(fiche.attributs, plante);
  await tx`
    update app.fiches
    set attributs = ${tx.json(attributs as unknown as postgres.JSONValue)}
    where id = ${id}`;

  return true;
}

/**
 * A visible plant's watering periods (decision of 13/12/2026). The « Arroser »
 * reminders that follow are brought back in line by `deriver`.
 * Returns `false` if the fiche is not a visible plant.
 */
export async function modifierArrosage(
  tx: Tx,
  id: string,
  periodes: readonly PeriodeArrosage[],
): Promise<boolean> {
  const [fiche] = await tx<{ attributs: Attribut[] }[]>`
    select attributs from app.fiches
    where id = ${id} and nature = 'plante'
    for update`;

  if (fiche === undefined) {
    return false;
  }

  const attributs = avecArrosage(fiche.attributs, periodes);
  await tx`
    update app.fiches
    set attributs = ${tx.json(attributs as unknown as postgres.JSONValue)}
    where id = ${id}`;
  await deriver(tx, id);

  return true;
}

/**
 * « Move » from the frost card (§ 12.8, decision of 26/10/2026): only the
 * location changes, until the next change. Returns `false` if the
 * fiche is not a visible plant.
 */
export async function deplacerPlante(
  tx: Tx,
  id: string,
  emplacement: string,
): Promise<boolean> {
  const [fiche] = await tx<{ attributs: Attribut[] }[]>`
    select attributs from app.fiches
    where id = ${id} and nature = 'plante' and archivee_le is null
    for update`;

  if (fiche === undefined) {
    return false;
  }

  const attributs = avecAttribut(
    fiche.attributs,
    LIBELLE_EMPLACEMENT,
    emplacement,
  );
  await tx`
    update app.fiches
    set attributs = ${tx.json(attributs as unknown as postgres.JSONValue)}
    where id = ${id}`;

  return true;
}

/** The night in progress (from 8 pm to the morning summary), visible plants only. */
export async function lireVeilleGel(
  tx: Tx,
  instant: Date,
): Promise<FrostRow[]> {
  const rows = await tx<FrostRow[]>`
    select
      to_char(nuit, 'YYYY-MM-DD') as nuit, chauffee, fiche_id::text as "ficheId",
      titre, emplacement_du_soir as "emplacementDuSoir", emplacement, niveau,
      estimation::float8 as estimation, borne_basse::float8 as "borneBasse",
      seuil_degats::float8 as "seuilDegats", seuil_mort::float8 as "seuilMort"
    from app.veille_gel_en_cours(${instant})
    order by titre, fiche_id`;

  return rows;
}

/** « Heat » the veranda tonight, or change one's mind. */
export async function declarerNuitChauffee(
  tx: Tx,
  instant: Date,
  chauffee: boolean,
): Promise<boolean> {
  const [row] = await tx<{ fait: boolean }[]>`
    select app.declarer_nuit_chauffee(${instant}, ${chauffee}) as fait`;

  /* c8 ignore next -- unreachable fallback: a select always returns its row. */
  return row?.fait ?? false;
}

/**
 * The measured margins of the frost watch, one per location: the one in
 * force, and the proposal pending. Empty outside a household.
 */
export async function lireMargePrevision(tx: Tx): Promise<MarginRow[]> {
  const rows = await tx<
    {
      emplacement: MarginRow["emplacement"];
      actuelle: number | null;
      appliquee_le: Date | null;
      proposition: string | null;
      proposee: number;
      nuits: number;
      ecart: number;
    }[]
  >`
    select emplacement, actuelle::float8 as actuelle, appliquee_le,
      proposition::text as proposition, proposee::float8 as proposee, nuits,
      ecart::float8 as ecart
    from app.marge_prevision()`;

  return rows.map(row => ({
    emplacement: row.emplacement,
    actuelle: row.actuelle,
    appliqueeLe: row.appliquee_le,
    proposition:
      row.proposition === null
        ? null
        : {
            id: row.proposition,
            valeur: row.proposee,
            nuits: row.nuits,
            ecart: row.ecart,
          },
  }));
}

/** « Apply » the proposed margin: `false` if it is no longer pending. */
export async function appliquerMargePrevision(
  tx: Tx,
  proposition: string,
): Promise<boolean> {
  const [row] = await tx<{ fait: boolean }[]>`
    select app.appliquer_marge_prevision(${proposition}) as fait`;

  /* c8 ignore next -- unreachable fallback: a select always returns its row. */
  return row?.fait ?? false;
}

/** The nature and the attributes of a visible fiche, or `null`. */
export async function natureDeFiche(
  tx: Tx,
  id: string,
): Promise<{ nature: Nature; attributs: Attribut[] } | null> {
  const [fiche] = await tx<{ nature: Nature; attributs: Attribut[] }[]>`
    select nature, attributs from app.fiches where id = ${id}`;

  return fiche ?? null;
}

/**
 * The basic infos of a visible fiche (§ 4.1, decisions of 27/10/2026):
 * those of its nature replaced, the other attributes kept, then its
 * derived échéances brought back in line. Returns `false` if the fiche is not
 * visible.
 */
export async function modifierInfos(
  tx: Tx,
  id: string,
  infos: readonly Attribut[],
): Promise<boolean> {
  const [fiche] = await tx<{ nature: Nature; attributs: Attribut[] }[]>`
    select nature, attributs from app.fiches where id = ${id} for update`;

  if (fiche === undefined) {
    return false;
  }

  const attributs = avecInfos(fiche.attributs, fiche.nature, infos);
  await tx`
    update app.fiches
    set attributs = ${tx.json(attributs as unknown as postgres.JSONValue)}
    where id = ${id}`;
  await deriver(tx, id);

  return true;
}

/**
 * A fiche's derived échéances (§ 5.2), brought back in line with its
 * attributes and its title: moved if their source changed, created if it
 * has just been filled in (or brought back, if they already existed), archived
 * if it was emptied. Their own settings
 * (notice, importance) do not move, except a care's notice, which follows its
 * interval (`preavisSoinSuivi`).
 */
export async function deriver(tx: Tx, ficheId: string): Promise<void> {
  const [fiche] = await tx<
    { nature: Nature; titre: string; attributs: Attribut[] }[]
  >`select nature, titre, attributs from app.fiches where id = ${ficheId}`;

  /* c8 ignore next 3 -- called right after reading or creating the fiche. */
  if (fiche === undefined) {
    return;
  }

  // An end of warranty created before 27/10/2026 does not name its source:
  // it is the purchase date, and its title recognises it. Archived ones are part of it:
  // a source filled in again, or the fiche taking back its type
  // (decision of 09/12/2026), brings back the last one with its completions and its
  // settings, rather than a new one. Only this function archives them.
  const existantes = await tx<
    {
      id: string;
      source: string;
      archivee: boolean;
      preavis: number | null;
      intervalle: Duration | null;
    }[]
  >`
    select id::text, coalesce(recurrence->>'source', ${LIBELLE_DATE_ACHAT}) as source,
      archivee_le is not null as archivee, preavis_jours as preavis,
      recurrence->'after' as intervalle
    from app.echeances
    where fiche_id = ${ficheId}
      and (recurrence ? 'source' or (
        recurrence->>'kind' = 'derived' and titre like 'Fin de garantie — %'))
    order by archivee_le desc nulls first`;
  // A renewal entered by hand (« Passeport à renouveler ») keeps the
  // lead: its date is often chosen before the expiry, so we do not add
  // a second one. Likewise for a technical inspection already followed by hand.
  const manuels = await tx<{ source: string }[]>`
    select case when titre ilike '%contr_le technique%'
      then ${LIBELLE_PREMIERE_IMMATRICULATION}
      else ${LIBELLE_EXPIRATION} end as source
    from app.echeances
    where fiche_id = ${ficheId} and archivee_le is null
      and not coalesce(recurrence ? 'source', false)
      and (titre ilike '%renouvel%' or titre ilike '%contr_le technique%')`;
  const voulues = echeancesDerivees(
    fiche.nature,
    fiche.titre,
    fiche.attributs,
  ).filter(v => !manuels.some(m => m.source === v.source));

  const suivis = soinsDe(fiche.attributs);
  const preavisSuivi = (
    source: string,
    { preavis, intervalle }: (typeof existantes)[number],
  ) => {
    const soin = suivis.find(s => sourceSoin(s.cle) === source);

    return soin === undefined
      ? preavis
      : preavisSoinSuivi(soin.cle, soin.every, {
          every: intervalle,
          jours: preavis,
        });
  };

  await Promise.all(
    voulues.map(({ source, ...echeance }) => {
      const existante = existantes.find(e => e.source === source);

      return existante === undefined
        ? creerEcheance(tx, {
            ...echeance,
            categorie: null,
            ficheId,
            derniereFois: null,
          })
        : tx`
            update app.echeances set
              titre = ${echeance.titre},
              recurrence = ${tx.json(echeance.recurrence as postgres.JSONValue)},
              preavis_jours = ${preavisSuivi(source, existante)},
              archivee_le = null
            where id = ${existante.id}`;
    }),
  );

  if (fiche.nature === "personne") {
    await suivreAnniversaires(tx, ficheId, fiche.titre, fiche.attributs);
  }

  const gardees = new Set(voulues.map(v => v.source));
  const videes = existantes
    .filter(e => !e.archivee && !gardees.has(e.source))
    .map(e => e.id);

  await tx`
    update app.echeances set archivee_le = now()
    where id = any(${videes}::uuid[])`;
}

/* ------------------------------------------------------------------------ */
/* A pet's regular care (decisions of 14/12/2026)                           */
/* ------------------------------------------------------------------------ */

/**
 * The échéances of a fiche that carry a care, archived ones included, and the
 * active ones entered by hand, which a care may take over. Those hidden from
 * someone who sees the fiche (private, or masked) are left out: taken over,
 * they would leave that person with a care that has no échéance.
 */
export async function listerEcheancesSoins(
  tx: Tx,
  ficheId: string,
  today: PlainDate,
): Promise<EcheanceSoin[]> {
  const rows = await tx<
    {
      id: string;
      titre: string;
      source: string | null;
      archivee: boolean;
      recurrence: unknown;
      tenue: Tenure;
      tolerance_jours: number;
      cree_le: string;
      completions: { occurrence: string; faite_le: string }[];
    }[]
  >`
    select e.id::text, e.titre, e.recurrence->>'source' as source,
      e.archivee_le is not null as archivee,
      e.recurrence, e.tenue, e.tolerance_jours,
      to_char(e.cree_le at time zone 'Europe/Paris', 'YYYY-MM-DD') as cree_le,
      coalesce((
        select json_agg(json_build_object(
          'occurrence', to_char(c.occurrence, 'YYYY-MM-DD'),
          'faite_le', to_char(c.faite_le, 'YYYY-MM-DD')))
        from app.completions c
        where c.echeance_id = e.id
          and not c.annulee
          and not exists (
            select from app.completions v where v.corrige = c.id)
      ), '[]') as completions
    from app.echeances e
    join app.fiches f on f.id = e.fiche_id
    where e.fiche_id = ${ficheId}
      and (e.recurrence->>'source' like 'Soin %' or (
        e.recurrence->>'source' is null
        and e.archivee_le is null
        and (f.prive or not e.prive)
        and (e.masque_pour is null
          or e.masque_pour is not distinct from f.masque_pour)))
    order by e.archivee_le desc nulls first, e.cree_le, e.id`;

  return rows.map(row =>
    echeanceSoin(
      {
        id: row.id,
        titre: row.titre,
        source: row.source,
        archivee: row.archivee,
        recurrence: parseRecurrence(row.recurrence),
        tenue: row.tenue,
        toleranceJours: row.tolerance_jours,
        creeLe: fromISO(row.cree_le),
        completions: row.completions.map(c => ({
          occurrence: fromISO(c.occurrence),
          faiteLe: fromISO(c.faite_le),
        })),
      },
      today,
    ),
  );
}

/**
 * The care followed on a visible, active pet: exactly what is ticked. An
 * échéance entered by hand for one of them is taken over: naming its source is
 * enough for `deriver` to bring it in line. A last time typed for a care never
 * done is recorded as done, once. Returns `false` if there is no such pet.
 */
export async function modifierSoins(
  tx: Tx,
  id: string,
  saisis: readonly SoinSaisi[],
  today: PlainDate,
): Promise<boolean> {
  const [fiche] = await tx<{ attributs: Attribut[] }[]>`
    select attributs from app.fiches
    where id = ${id} and nature = 'animal' and archivee_le is null
    for update`;

  if (fiche === undefined) {
    return false;
  }

  const suivis = soinsDe(fiche.attributs);
  const porteuses = echeancesDesSoins(
    await listerEcheancesSoins(tx, id, today),
    saisis.map(s => s.cle),
  );
  const attributs = avecSoins(
    fiche.attributs,
    saisis.map(saisi => ({
      cle: saisi.cle,
      every: saisi.every,
      premier: premierSoin(
        saisi,
        porteuses.get(saisi.cle),
        suivis.find(s => s.cle === saisi.cle),
        toISO(today),
      ),
    })),
  );

  await tx`
    update app.fiches
    set attributs = ${tx.json(attributs as unknown as postgres.JSONValue)}
    where id = ${id}`;

  for (const [cle, { id: echeanceId, soin }] of porteuses) {
    if (soin === null) {
      await tx`
        update app.echeances
        set recurrence = recurrence
          || jsonb_build_object('source', ${sourceSoin(cle)}::text)
        where id = ${echeanceId}`;
    }
  }

  await deriver(tx, id);

  for (const { cle, dernier } of saisis) {
    if (dernier !== null && !porteuses.get(cle)?.derniere) {
      const [echeance] = await tx<{ id: string }[]>`
        select id::text from app.echeances
        where fiche_id = ${id} and archivee_le is null
          and recurrence->>'source' = ${sourceSoin(cle)}`;
      const jour = fromISO(dernier);
      await completer(tx, echeance?.id as string, jour, jour);
    }
  }

  return true;
}

/* ------------------------------------------------------------------------ */
/* Birthdays, per member (§ 4.1, decisions of 27 and 28/10/2026)            */
/* ------------------------------------------------------------------------ */

/**
 * A person's date or name changed: the reminders of all
 * members follow, even the private ones the signed-in person cannot see.
 */
async function suivreAnniversaires(
  tx: Tx,
  ficheId: string,
  nom: string,
  attributs: readonly Attribut[],
): Promise<void> {
  const recurrence = recurrenceAnniversaire(attributs);

  await tx`
    select app.suivre_anniversaires(${ficheId},
      ${recurrence === null ? null : tx.json(recurrence as postgres.JSONValue)},
      ${titreAnniversaire("cadeau", nom)}, ${titreAnniversaire("simple", nom)})`;
}

/** The signed-in person's settings, or the starting ones. */
export async function lireReglagesAnniversaires(
  tx: Tx,
): Promise<ReglagesAnniversaires> {
  const [row] = await tx<
    {
      cadeauPreavisJours: number;
      cadeauImportance: Importance;
      simplePreavisJours: number;
      simpleImportance: Importance;
    }[]
  >`
    select cadeau_preavis_jours as "cadeauPreavisJours",
      cadeau_importance as "cadeauImportance",
      simple_preavis_jours as "simplePreavisJours",
      simple_importance as "simpleImportance"
    from app.reglages_anniversaires`;

  return row === undefined
    ? REGLAGES_PAR_DEFAUT
    : {
        cadeau: {
          preavisJours: row.cadeauPreavisJours,
          importance: row.cadeauImportance,
        },
        simple: {
          preavisJours: row.simplePreavisJours,
          importance: row.simpleImportance,
        },
      };
}

/**
 * Save one's settings. The reminders already created follow, except those set
 * by hand: their notice or importance are no longer those of before.
 */
export async function reglerAnniversaires(
  tx: Tx,
  reglages: ReglagesAnniversaires,
): Promise<void> {
  const avant = await lireReglagesAnniversaires(tx);
  const { cadeau, simple } = reglages;

  await tx`
    insert into app.reglages_anniversaires (cadeau_preavis_jours,
      cadeau_importance, simple_preavis_jours, simple_importance)
    values (${cadeau.preavisJours}, ${cadeau.importance},
      ${simple.preavisJours}, ${simple.importance})
    on conflict (membre_id) do update set
      cadeau_preavis_jours = excluded.cadeau_preavis_jours,
      cadeau_importance = excluded.cadeau_importance,
      simple_preavis_jours = excluded.simple_preavis_jours,
      simple_importance = excluded.simple_importance`;

  await Promise.all(
    NIVEAUX.map(
      niveau => tx`
        update app.echeances e set
          preavis_jours = ${reglages[niveau].preavisJours},
          importance = ${reglages[niveau].importance}
        from app.anniversaires a
        where a.echeance_id = e.id and a.niveau = ${niveau}
          and e.archivee_le is null
          and e.preavis_jours = ${avant[niveau].preavisJours}
          and e.importance = ${avant[niveau].importance}`,
    ),
  );
}

/** The signed-in person's choice for a person: a level or nothing. */
export async function lireAnniversaire(
  tx: Tx,
  ficheId: string,
): Promise<Niveau | null> {
  const [row] = await tx<{ niveau: Niveau }[]>`
    select niveau from app.anniversaires where fiche_id = ${ficheId}`;

  return row?.niveau ?? null;
}

export type ChoixAnniversaire = "fait" | "introuvable" | "sans-date";

/**
 * Choose one's reminder for a visible person: their échéance, private, is
 * created, changed of level (title, notice and importance from their settings),
 * or archived for « no reminder ».
 */
export async function choisirAnniversaire(
  tx: Tx,
  ficheId: string,
  niveau: Niveau | null,
): Promise<ChoixAnniversaire> {
  const [fiche] = await tx<{ titre: string; attributs: Attribut[] }[]>`
    select titre, attributs from app.fiches
    where id = ${ficheId} and nature = 'personne'`;

  if (fiche === undefined) {
    return "introuvable";
  }

  const [actuel] = await tx<{ echeanceId: string }[]>`
    select echeance_id::text as "echeanceId" from app.anniversaires
    where fiche_id = ${ficheId}
    for update`;

  if (niveau === null) {
    if (actuel !== undefined) {
      await tx`delete from app.anniversaires where fiche_id = ${ficheId}`;
      await tx`
        update app.echeances set archivee_le = now()
        where id = ${actuel.echeanceId}`;
    }

    return "fait";
  }

  const recurrence = recurrenceAnniversaire(fiche.attributs);

  if (recurrence === null) {
    return "sans-date";
  }

  const reglage = (await lireReglagesAnniversaires(tx))[niveau];
  const titre = titreAnniversaire(niveau, fiche.titre);

  if (actuel !== undefined) {
    await tx`
      update app.echeances set titre = ${titre},
        preavis_jours = ${reglage.preavisJours},
        importance = ${reglage.importance}
      where id = ${actuel.echeanceId}`;
    await tx`
      update app.anniversaires set niveau = ${niveau}
      where fiche_id = ${ficheId}`;

    return "fait";
  }

  const [echeance] = await tx`
    insert into app.echeances (titre, recurrence, tolerance_jours,
      preavis_jours, tenue, importance, fiche_id, prive)
    values (${titre}, ${tx.json(recurrence as postgres.JSONValue)}, 0,
      ${reglage.preavisJours}, 'souple', ${reglage.importance}, ${ficheId},
      true)
    returning id::text`;
  await tx`
    insert into app.anniversaires (fiche_id, niveau, echeance_id)
    values (${ficheId}, ${niveau}, ${echeance?.id as string})`;

  return "fait";
}

/** A fiche visible to the signed-in person, or `null`. */
export async function lireFiche(
  tx: Tx,
  id: string,
): Promise<FicheDetail | null> {
  const [fiche] = await tx`
    select f.id::text, f.nature, f.titre, f.categorie, f.attributs,
      f.archivee_le,
      app.fiche_vide(f.id)
        as vide
    from app.fiches f where f.id = ${id}`;

  if (fiche === undefined) {
    return null;
  }

  const echeances = await tx`
    select id::text, titre from app.echeances
    where fiche_id = ${id} and archivee_le is null
    order by titre`;
  const pieces = await tx`
    select id::text, nom, type_mime, taille, intervention_id::text,
      to_char(ajoutee_le at time zone 'Europe/Paris', 'YYYY-MM-DD') as ajoutee_le
    from app.pieces_jointes where fiche_id = ${id}
    order by ajoutee_le desc`;

  return {
    id: fiche.id,
    nature: fiche.nature,
    titre: fiche.titre,
    categorie: fiche.categorie,
    attributs: fiche.attributs,
    archiveeLe: fiche.archivee_le?.toISOString() ?? null,
    vide: fiche.vide,
    echeances: echeances.map(e => ({ id: e.id, titre: e.titre })),
    pieces: pieces.map(p => ({
      id: p.id,
      nom: p.nom,
      typeMime: p.type_mime,
      taille: p.taille,
      ajouteeLe: p.ajoutee_le,
      interventionId: p.intervention_id,
    })),
  };
}

/** The storage key of a visible attachment, or `null`. */
export async function lirePieceJointe(
  tx: Tx,
  id: string,
): Promise<{ cle: string; typeMime: string; nom: string } | null> {
  const [row] = await tx`
    select cle, type_mime, nom from app.pieces_jointes where id = ${id}`;

  return row === undefined
    ? null
    : { cle: row.cle, typeMime: row.type_mime, nom: row.nom };
}

/* ------------------------------------------------------------------------ */
/* Maintenance plan (§ 5.3)                                                 */
/* ------------------------------------------------------------------------ */

/**
 * A fiche's maintenance log: its consumable replacements and
 * the current completions of its linked échéances, archived ones included
 * (history outlives the échéance), from most recent to oldest. For a pet, it
 * is its health log: its care joins it, noted in a visit or alone.
 */
export async function lireCarnet(tx: Tx, ficheId: string): Promise<Carnet> {
  // A derived échéance (expiry, end of warranty, including those
  // from before 27/10/2026, without source) or a birthday reminder is
  // not maintenance: no log, no tick box, no history line.
  // The technical inspection, derived from the 1st registration, is: it is
  // taken at the garage and noted in the log, with its defects (12/12/2026).
  const controle = tx`e.recurrence->>'source' = ${LIBELLE_PREMIERE_IMMATRICULATION}`;
  const entretienSeul = tx`
    (${controle} or not coalesce(e.recurrence ? 'source', false))
    and not (e.recurrence->>'kind' = 'derived'
      and e.titre like 'Fin de garantie — %')
    and not exists (
      select from app.anniversaires a where a.echeance_id = e.id)`;
  // A pet's care names its own source: it is not maintenance, but its
  // completions belong to the log.
  const soin = tx`
    coalesce(e.recurrence->>'source' = any(${CLES_SOIN.map(sourceSoin)}::text[]),
      false)`;
  // An intervention is read by any member who sees the fiche: it does not
  // group an échéance hidden from one of them — private or masked, unless
  // the fiche is already so in the same way.
  // The log, though, also opens for an échéance only its author sees.
  const liees = await tx<
    {
      id: string;
      ouverte: boolean;
      commune: boolean;
      controle: boolean;
      soin: boolean;
    }[]
  >`
    select e.id::text, e.archivee_le is null as ouverte,
      coalesce(${controle}, false) as controle, ${soin} as soin,
      (not e.prive or f.prive)
        and (e.masque_pour is null
          or e.masque_pour is not distinct from f.masque_pour) as commune
    from app.echeances e
    join app.fiches f on f.id = e.fiche_id
    where e.fiche_id = ${ficheId} and (${soin} or (${entretienSeul}))`;
  const echeances = liees.filter(e => !e.soin);
  const [{ entretien }] = (await tx`
    select exists (select from app.consommables where fiche_id = ${ficheId})
      or exists (select from app.interventions where fiche_id = ${ficheId})
      or ${echeances.length > 0}
      as entretien`) as unknown as [{ entretien: boolean }];
  // A line of an intervention takes its date and its counter: that is what
  // groups them, in the log as on the chart.
  const entrees = await tx<EntreeCarnet[]>`
    select 'remplacement' as genre, c.intitule as libelle,
      r.fait_le::text as le, r.compteur,
      r.intervention_id::text as intervention, i.cout::float8 as cout,
      null as note, i.note as remarque
    from app.remplacements r
    join app.consommables c on c.id = r.consommable_id
    left join app.interventions i on i.id = r.intervention_id
    where c.fiche_id = ${ficheId}
    union all
    select 'echeance', e.titre, c.faite_le::text, i.compteur,
      c.intervention_id::text, i.cout::float8, c.note, i.note
    from app.completions c
    join app.echeances e on e.id = c.echeance_id
    left join app.interventions i on i.id = c.intervention_id
    where e.fiche_id = ${ficheId} and (${soin} or (${entretienSeul}))
      and not c.annulee
      and not exists (select from app.completions v where v.corrige = c.id)
    union all
    select 'libre', l.libelle, i.fait_le::text, i.compteur, i.id::text,
      i.cout::float8, null, i.note
    from app.lignes_libres l
    join app.interventions i on i.id = l.intervention_id
    where i.fiche_id = ${ficheId}
    union all
    -- A pet's visit whose only care was cancelled since: its cost and its
    -- note remain.
    select 'vide', '', i.fait_le::text, i.compteur, i.id::text,
      i.cout::float8, null, i.note
    from app.interventions i
    join app.fiches f on f.id = i.fiche_id
    where i.fiche_id = ${ficheId} and f.nature = 'animal'
      and (i.cout is not null or i.note is not null)
      and not exists (
        select from app.lignes_libres l where l.intervention_id = i.id)
      and not exists (
        select from app.remplacements r where r.intervention_id = i.id)
      and not exists (
        select from app.completions c
        where c.intervention_id = i.id and not c.annulee
          and not exists (
            select from app.completions v where v.corrige = c.id))
    order by le desc, compteur desc nulls last, intervention nulls last,
      genre desc, libelle`;

  const cochables = echeances.filter(e => e.ouverte && e.commune);
  const soins = liees.filter(e => e.soin && e.ouverte && e.commune);

  return {
    entretien,
    echeances: cochables.map(e => e.id),
    controles: cochables.filter(e => e.controle).map(e => e.id),
    soins: soins.map(e => e.id),
    entrees: entrees.map(entree => ({ ...entree })),
  };
}

/** An intervention to record (§ 5.3, maintenance log). */
export interface NouvelleIntervention {
  /** Chosen by the form; absent: the database draws one. */
  readonly id?: string;
  readonly ficheId: string;
  readonly le: PlainDate;
  /** The counter that day, if it was noted. */
  readonly compteur: number | null;
  /** In euros, for the whole intervention. */
  readonly cout: number | null;
  /** The consumables replaced. */
  readonly consommables: readonly string[];
  /**
   * The linked échéances done, each at the occurrence it ticks, with
   * its note: the defects noted at a technical inspection.
   */
  readonly echeances: readonly {
    readonly id: string;
    readonly occurrence: PlainDate;
    readonly note: string | null;
  }[];
  /** What is off-plan. */
  readonly libres: readonly string[];
  /** For the whole intervention: what the vet said. Absent: nothing. */
  readonly note?: string | null;
}

/** Whether the fiche is archived: its log is closed. */
export async function ficheEstArchivee(
  tx: Tx,
  ficheId: string,
): Promise<boolean> {
  const [{ archivee }] = (await tx`
    select app.fiche_archivee(${ficheId}) as archivee`) as unknown as [
    { archivee: boolean },
  ];

  return archivee;
}

/**
 * Record an intervention in one go: every replacement and every
 * completion ticked, at its date and its counter, the free lines, and the
 * mileage as a counter reading (§ 5.3). Returns its id, or `null` if the
 * fiche is archived: its log is closed, nothing is written.
 */
export async function noterIntervention(
  tx: Tx,
  intervention: NouvelleIntervention,
): Promise<string | null> {
  const le = toISO(intervention.le);
  const [row] = await tx`
    insert into app.interventions
      (id, fiche_id, fait_le, compteur, cout, note)
    select coalesce(${intervention.id ?? null}::uuid, gen_random_uuid()),
      ${intervention.ficheId}, ${le}, ${intervention.compteur}::integer,
      ${intervention.cout}::numeric, ${intervention.note ?? null}::text
    where not app.fiche_archivee(${intervention.ficheId})
    returning id::text`;

  if (row === undefined) {
    return null;
  }

  const id = row.id as string;

  await tx`
    insert into app.remplacements
      (consommable_id, fait_le, compteur, intervention_id)
    select consommable, ${le}, ${intervention.compteur}, ${id}
    from unnest(${intervention.consommables as string[]}::uuid[])
      as consommable`;
  await tx`
    insert into app.completions
      (echeance_id, occurrence, faite_le, intervention_id, note)
    select echeance, occurrence, ${le}, ${id}, note
    from unnest(
      ${intervention.echeances.map(e => e.id)}::uuid[],
      ${intervention.echeances.map(e => toISO(e.occurrence))}::date[],
      ${intervention.echeances.map(e => e.note) as string[]}::text[]
    ) as faites (echeance, occurrence, note)`;
  await tx`
    insert into app.lignes_libres (intervention_id, libelle)
    select ${id}, libelle
    from unnest(${intervention.libres as string[]}::text[]) as libelle`;

  if (intervention.compteur !== null) {
    await noterReleve(
      tx,
      intervention.ficheId,
      intervention.le,
      intervention.compteur,
    );
  }

  return id;
}

export interface DureeDeVie {
  /** By the fiche's counter; `null`: purely calendar-based. */
  readonly compteur: number | null;
  /** By time; `null`: purely counter-based. */
  readonly temps: Duration | null;
}

export async function ajouterConsommable(
  tx: Tx,
  ficheId: string,
  intitule: string,
  duree: DureeDeVie,
  /** Its own hold; `null`: the object's. */
  tenue: TenueConsommable | null = null,
): Promise<string> {
  const [row] = await tx`
    insert into app.consommables
      (fiche_id, intitule, duree_compteur, duree_nombre, duree_unite, tenue)
    values (${ficheId}, ${intitule}, ${duree.compteur},
      ${duree.temps?.count ?? null}, ${duree.temps?.unit ?? null}, ${tenue})
    returning id::text`;

  return row?.id as string;
}

/**
 * Correct the lifespan: the échéance, computed, follows by itself — it
 * may lose importance, or leave the home screen (§ 5.3). Returns false if the
 * consumable is not visible.
 */
export async function modifierDureeDeVie(
  tx: Tx,
  consommableId: string,
  duree: DureeDeVie,
): Promise<boolean> {
  const rows = await tx`
    update app.consommables set
      duree_compteur = ${duree.compteur},
      duree_nombre = ${duree.temps?.count ?? null},
      duree_unite = ${duree.temps?.unit ?? null}
    where id = ${consommableId}
    returning id`;

  return rows.length === 1;
}

/**
 * An object's maintenance settings: its consumables' hold and the
 * alert threshold (share of the lifespan, from 1 % to 50 %). Returns false if the
 * fiche is not visible.
 */
export async function reglerEntretien(
  tx: Tx,
  ficheId: string,
  reglages: { readonly tenue: TenueConsommable; readonly seuil: number },
): Promise<boolean> {
  const rows = await tx`
    update app.fiches set
      tenue_entretien = ${reglages.tenue},
      seuil_entretien = ${reglages.seuil}
    where id = ${ficheId}
    returning id`;

  return rows.length === 1;
}

/**
 * A consumable's own hold, or `null` to go back to its
 * object's. Returns false if the consumable is not visible.
 */
export async function modifierTenueConsommable(
  tx: Tx,
  consommableId: string,
  tenue: TenueConsommable | null,
): Promise<boolean> {
  const rows = await tx`
    update app.consommables set tenue = ${tenue}
    where id = ${consommableId}
    returning id`;

  return rows.length === 1;
}

/** A replacement, with the day's counter if known. */
export async function noterRemplacement(
  tx: Tx,
  consommableId: string,
  le: PlainDate,
  compteur: number | null,
): Promise<void> {
  await tx`
    insert into app.remplacements (consommable_id, fait_le, compteur)
    values (${consommableId}, ${toISO(le)}, ${compteur})`;
}

/**
 * « Done » on a consumable (§ 5.3): the replacement, and — if
 * given — the day's mileage, which is also a reading of the
 * counter series of its fiche. Both together, or nothing: `false` if the
 * fiche is archived, its log is closed.
 */
export async function remplacerConsommable(
  tx: Tx,
  consommableId: string,
  le: PlainDate,
  compteur: number | null,
): Promise<boolean> {
  const [archivee] = await tx`
    select from app.consommables
    where id = ${consommableId} and app.fiche_archivee(fiche_id)`;

  if (archivee !== undefined) {
    return false;
  }

  await noterRemplacement(tx, consommableId, le, compteur);

  if (compteur !== null) {
    await tx`
      insert into app.releves (fiche_id, le, valeur)
      select fiche_id, ${toISO(le)}, ${compteur}
      from app.consommables where id = ${consommableId}`;
  }

  return true;
}

/**
 * A maintenance to follow (decision of 12/12/2026): the consumable, and its
 * last replacement if known — with the counter, which is also a
 * reading. Returns its id, or `null` if the fiche is neither a vehicle nor a
 * living, visible equipment: nothing is then written.
 */
export async function suivreEntretien(
  tx: Tx,
  s: EntretienSaisie,
): Promise<string | null> {
  const [fiche] = await tx<{ nature: Nature }[]>`
    select nature from app.fiches
    where id = ${s.ficheId} and archivee_le is null`;

  if (fiche === undefined || !avecEntretien(fiche.nature)) {
    return null;
  }

  const id = await ajouterConsommable(
    tx,
    s.ficheId,
    s.intitule,
    dureeDeVie(s),
    s.tenue,
  );

  if (s.le !== null) {
    await remplacerConsommable(tx, id, fromISO(s.le), s.compteur);
  }

  return id;
}

/** A reading of the fiche's counter. */
export async function noterReleve(
  tx: Tx,
  ficheId: string,
  le: PlainDate,
  valeur: number,
): Promise<void> {
  await tx`
    insert into app.releves (fiche_id, le, valeur)
    values (${ficheId}, ${toISO(le)}, ${valeur})`;
}

/**
 * A pet's weighing, in grams: a reading of its own series, apart from the
 * mileage. Returns `false`, and writes nothing, if the fiche is not a living,
 * visible pet.
 */
export async function noterPesee(
  tx: Tx,
  ficheId: string,
  le: PlainDate,
  grammes: number,
): Promise<boolean> {
  const rows = await tx`
    insert into app.releves (fiche_id, attribut, le, valeur)
    select id, 'poids', ${toISO(le)}, ${grammes}
    from app.fiches
    where id = ${ficheId} and nature = 'animal' and archivee_le is null
    returning id`;

  return rows.length === 1;
}

/**
 * A visible fiche's weighings, oldest first. Nothing is ever erased: of two
 * weighings on the same day, the last one entered corrects the other.
 */
export async function lirePesees(tx: Tx, ficheId: string): Promise<Pesee[]> {
  const rows = await tx<{ jour: string; valeur: number }[]>`
    select distinct on (le) to_char(le, 'YYYY-MM-DD') as jour, valeur
    from app.releves
    where fiche_id = ${ficheId} and attribut = 'poids'
    order by le, ajoute_le desc`;

  return rows.map(r => ({ le: fromISO(r.jour), grammes: r.valeur }));
}

export interface PlanEntretien {
  /** The object's hold, inherited by its consumables. */
  readonly tenue: TenueConsommable;
  /** The object's alert threshold, as a share of the lifespan. */
  readonly seuil: number;
  readonly consommables: readonly (Consommable & {
    readonly id: string;
    readonly intitule: string;
    /** Its own hold; `null`: it inherits the object's. */
    readonly tenue: TenueConsommable | null;
  })[];
  readonly releves: readonly Releve[];
}

/** A consumable's duration in time; number and unit are null together. */
function dureeTemps(
  nombre: number | null,
  unite: Duration["unit"] | null,
): Duration | null {
  return unite === null ? null : { count: nombre as number, unit: unite };
}

/** A visible fiche's maintenance plan; empty otherwise. */
export async function lirePlanEntretien(
  tx: Tx,
  ficheId: string,
): Promise<PlanEntretien> {
  const consommables = await tx<
    {
      id: string;
      intitule: string;
      duree_compteur: number | null;
      duree_nombre: number | null;
      duree_unite: Duration["unit"] | null;
      tenue: TenueConsommable | null;
      remplacements: { le: string; compteur: number | null }[];
    }[]
  >`
    select c.id::text, c.intitule, c.duree_compteur, c.duree_nombre,
      c.duree_unite, c.tenue,
      coalesce((
        select json_agg(json_build_object('le', r.fait_le, 'compteur', r.compteur)
          order by r.fait_le)
        from app.remplacements r where r.consommable_id = c.id
      ), '[]') as remplacements
    from app.consommables c
    where c.fiche_id = ${ficheId}
    order by c.intitule`;
  const [fiche] = await tx<{ tenue: TenueConsommable; seuil: number }[]>`
    select tenue_entretien as tenue, seuil_entretien::float8 as seuil
    from app.fiches where id = ${ficheId}`;
  const releves = await tx<{ le: string; valeur: number }[]>`
    select to_char(le, 'YYYY-MM-DD') as le, valeur from app.releves
    where fiche_id = ${ficheId} and attribut = 'kilometrage'
    order by le`;

  return {
    // An invisible fiche has no plan: the default settings.
    tenue: fiche?.tenue ?? "souple",
    seuil: fiche?.seuil ?? PART_DU_PREAVIS,
    consommables: consommables.map(c => ({
      id: c.id,
      intitule: c.intitule,
      tenue: c.tenue,
      dureeKm: c.duree_compteur,
      dureeTemps: dureeTemps(c.duree_nombre, c.duree_unite),
      remplacements: c.remplacements.map(r => ({
        le: fromISO(r.le),
        compteur: r.compteur,
      })),
    })),
    releves: releves.map(r => ({ le: fromISO(r.le), valeur: r.valeur })),
  };
}

/** A consumable, with what the home screen and « À venir » show of it. */
export interface ConsommableRow extends Consommable {
  readonly id: string;
  readonly intitule: string;
  readonly ficheId: string;
  readonly ficheTitre: string;
  readonly categorie: string | null;
  /** Its effective hold: its own, otherwise its object's. */
  readonly tenue: TenueConsommable;
  /** Its object's alert threshold. */
  readonly seuil: number;
  /** The readings of its fiche's counter. */
  readonly releves: readonly Releve[];
}

/**
 * All visible consumables, of non-archived fiches (§ 4.5: the
 * échéances of an archived fiche stop).
 */
export async function listerConsommables(tx: Tx): Promise<ConsommableRow[]> {
  const rows = await tx<
    {
      id: string;
      intitule: string;
      fiche_id: string;
      fiche_titre: string;
      categorie: string | null;
      tenue: TenueConsommable;
      seuil: number;
      duree_compteur: number | null;
      duree_nombre: number | null;
      duree_unite: Duration["unit"] | null;
      remplacements: { le: string; compteur: number | null }[];
      releves: { le: string; valeur: number }[];
    }[]
  >`
    select c.id::text, c.intitule, c.fiche_id::text, f.titre as fiche_titre, f.categorie,
      coalesce(c.tenue, f.tenue_entretien) as tenue,
      f.seuil_entretien::float8 as seuil,
      c.duree_compteur, c.duree_nombre, c.duree_unite,
      coalesce((
        select json_agg(json_build_object('le', r.fait_le, 'compteur', r.compteur)
          order by r.fait_le)
        from app.remplacements r where r.consommable_id = c.id
      ), '[]') as remplacements,
      coalesce((
        select json_agg(json_build_object('le', v.le, 'valeur', v.valeur)
          order by v.le)
        from app.releves v
        where v.fiche_id = c.fiche_id and v.attribut = 'kilometrage'
      ), '[]') as releves
    from app.consommables c
    join app.fiches f on f.id = c.fiche_id
    where f.archivee_le is null
    order by f.titre, c.intitule`;

  return rows.map(c => ({
    id: c.id,
    intitule: c.intitule,
    ficheId: c.fiche_id,
    ficheTitre: c.fiche_titre,
    categorie: c.categorie,
    tenue: c.tenue,
    seuil: c.seuil,
    dureeKm: c.duree_compteur,
    dureeTemps: dureeTemps(c.duree_nombre, c.duree_unite),
    remplacements: c.remplacements.map(r => ({
      le: fromISO(r.le),
      compteur: r.compteur,
    })),
    releves: c.releves.map(r => ({ le: fromISO(r.le), valeur: r.valeur })),
  }));
}
