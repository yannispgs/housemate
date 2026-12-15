/**
 * Ce que l'app lit et écrit en base AU NOM de la personne connectée.
 *
 * ⚠️ Une seule porte : `commeMembre`. Elle pose l'identité pour la seule
 * transaction (jamais pour la session, qui fuirait derrière le pooler), la lit
 * une première fois en propriétaire, PUIS prend le rôle `authenticated` : la
 * RLS s'applique à tout ce qui suit (ordre imposé par pg_session_jwt, voir la
 * migration 0003). Aucune requête de ce module ne s'exécute hors de cette
 * porte.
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
import type { Duration } from "@/lib/domain/recurrence";
import type { Reminder, ReminderUnit } from "@/lib/domain/reminders";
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

/** Le nom du foyer de la personne connectée, ou `null` sans foyer. */
export async function lireFoyer(tx: Tx): Promise<string | null> {
  const [row] = await tx`select nom from app.foyers`;

  return (row?.nom as string | undefined) ?? null;
}

/**
 * Les catégories déjà employées par le foyer : celles des fiches et des
 * échéances seules (une échéance liée tient la sienne de sa fiche, § 5.4).
 */
export async function listerCategories(tx: Tx): Promise<string[]> {
  const rows = await tx<{ categorie: string }[]>`
    select categorie from app.fiches where categorie is not null
    union
    select categorie from app.echeances
    where fiche_id is null and categorie is not null`;

  return rows.map(r => r.categorie);
}

/** Les marques déjà saisies par le foyer : l'attribut « Marque » de ses fiches. */
export async function listerMarques(tx: Tx): Promise<string[]> {
  const rows = await tx<{ marque: string }[]>`
    select distinct attribut->>'valeur' as marque
    from app.fiches, jsonb_array_elements(attributs) as attribut
    where attribut->>'libelle' = 'Marque' and attribut->>'type' = 'texte'`;

  return rows.map(r => r.marque);
}

/** Les emplacements déjà donnés aux plantes du foyer (§ 12.4). */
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

/** Les fiches archivées : hors de la vue courante, encore consultables (§ 4.5). */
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
}

export async function listerEcheances(tx: Tx): Promise<EcheanceRow[]> {
  // Une complétion annulée, ou corrigée par une version plus récente, ne
  // compte pas : seule la dernière version de chaque geste vaut (§ 3.3).
  const rows = (await tx`
    select
      e.id::text, e.titre,
      coalesce(e.recurrence->>'source' = ${LIBELLE_PREMIERE_IMMATRICULATION},
        false) as controle,
      -- Liée à une fiche, l'échéance en tient sa catégorie (§ 5.4).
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
      -- Ce qui me concerne (§ 6) : à moi, à l'un de mes groupes, ou à tout
      -- le foyer.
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
      -- La RLS ne me laisse lire que mes exceptions.
      (select x.notifier from app.exceptions_push x
        where x.echeance_id = e.id) as notifier
    from app.echeances e
    left join app.fiches f on f.id = e.fiche_id
    -- Les échéances d'une fiche archivée s'arrêtent avec elle (§ 4.5), et
    -- reprennent si on la restaure — même pour qui ne voit pas la fiche.
    where e.archivee_le is null
      and (e.fiche_id is null or not app.fiche_archivee(e.fiche_id))
      -- Les rappels d'anniversaire s'arrêtent quand la fiche n'est plus une
      -- personne (décision du 09/12/2026), et reprennent si elle le redevient.
      -- Une fiche que je ne vois pas n'en décide pas : le rappel reste.
      and (f.id is null or f.nature = 'personne' or not exists (
        select from app.anniversaires a where a.echeance_id = e.id))`) as unknown as EcheanceSql[];

  return rows.map(row => ({
    id: row.id,
    titre: row.titre,
    categorie: row.categorie,
    recurrence: parseRecurrence(row.recurrence),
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
 * Coche une occurrence : « fait », le jour réel du geste, et ce qu'on en a
 * noté (les défauts d'un contrôle technique). Rend son id.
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
 * Annule une complétion. Le journal ne s'efface jamais (§ 3.3) : l'annulation
 * est une nouvelle ligne, qui corrige la précédente en la déclarant annulée.
 */
export async function annulerCompletions(
  tx: Tx,
  completionIds: readonly string[],
): Promise<void> {
  await tx`
    insert into app.completions
      (echeance_id, occurrence, faite_le, corrige, annulee)
    select echeance_id, occurrence, faite_le, id, true
    from app.completions where id = any(${completionIds as string[]}::uuid[])`;
}

/* ------------------------------------------------------------------------ */
/* Ajouts                                                                   */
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

  // « N après la dernière fois » : la dernière fois connue est un geste fait.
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

/** Ajoute un rappel à la main sur une échéance (§ 6). */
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
 * Mon exception push sur une échéance (§ 6) : la faire notifier quel que
 * soit le tableau (`true`), la taire (`false`), ou revenir au tableau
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

/** La fiche de l'objet et sa fin de garantie, ensemble ou pas du tout. */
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
}

export async function ajouterPieceJointe(
  tx: Tx,
  piece: NouvellePieceJointe,
): Promise<string> {
  const [row] = await tx`
    insert into app.pieces_jointes (fiche_id, nom, type_mime, taille, cle)
    values (${piece.ficheId}, ${piece.nom}, ${piece.typeMime}, ${piece.taille},
      ${piece.cle})
    returning id::text`;

  return row?.id as string;
}

/** Le volume des pièces jointes du foyer, en octets, fiches privées comprises. */
export async function volumePiecesJointes(tx: Tx): Promise<number> {
  const [row] = await tx`select app.volume_pieces_jointes()::text as volume`;

  return Number(row?.volume);
}

/* ------------------------------------------------------------------------ */
/* Une fiche, en détail                                                     */
/* ------------------------------------------------------------------------ */

export interface FicheDetail {
  readonly id: string;
  readonly nature: FicheRow["nature"];
  readonly titre: string;
  readonly categorie: string | null;
  readonly attributs: readonly Attribut[];
  /** Instant ISO de l'archivage, ou `null` pour une fiche active. */
  readonly archiveeLe: string | null;
  /**
   * Rien ne s'y rattache, pas même une donnée qui m'est masquée (migration
   * 0020) : elle se supprime ; sinon, elle s'archive.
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
  }[];
}

/**
 * Renommer une fiche visible (§ 4.2). Rend `false` si elle n'existe pas ou
 * n'est pas visible : rien n'est modifié.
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
 * Changer le type et la catégorie d'une fiche (décision du 09/12/2026). Rend
 * `false` si elle est introuvable ou archivée. Ses échéances dérivées suivent : à
 * appeler `deriver` ensuite.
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
 * Archiver une fiche visible (§ 4.5) : elle quitte la vue courante et ses
 * échéances s'arrêtent. Rend `false` si elle est introuvable ou déjà
 * archivée.
 */
export async function archiverFiche(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`
    update app.fiches set archivee_le = now()
    where id = ${id} and archivee_le is null
    returning id`;

  return rows.length === 1;
}

/**
 * Restaurer une fiche archivée : elle revient, ses échéances reprennent.
 * Rend `false` si elle est introuvable ou n'est pas archivée.
 */
export async function restaurerFiche(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`
    update app.fiches set archivee_le = null
    where id = ${id} and archivee_le is not null
    returning id`;

  return rows.length === 1;
}

/** Ce qu'est devenue une fiche qu'on a voulu supprimer. */
export type Suppression = "supprimee" | "introuvable" | "a-des-donnees";

/**
 * Supprimer une fiche vide (décision du foyer, 07/12/2026). Une donnée qui
 * s'y rattache, même invisible pour moi, fait refuser la base (clé
 * étrangère, migration 0020) : la fiche survit, et la transaction aussi
 * grâce au point de sauvegarde.
 */
export async function supprimerFiche(tx: Tx, id: string): Promise<Suppression> {
  try {
    const rows = await tx.savepoint(
      sp => sp`delete from app.fiches where id = ${id} returning id`,
    );

    return rows.length === 1 ? "supprimee" : "introuvable";
  } catch (error_) {
    /* c8 ignore start -- défensif : seule la clé étrangère refuse ici. */
    if ((error_ as { code?: string }).code !== "23503") {
      throw error_;
    }
    /* c8 ignore stop */

    return "a-des-donnees";
  }
}

/**
 * En pot ou en terre, l'emplacement et les seuils de gel d'une plante visible
 * (§ 12.2, § 12.4) : remplacés à leur place ou retirés s'ils sont vides. Rend
 * `false` si la fiche n'est pas une plante visible.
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
 * « Déplacer » depuis la carte de gel (§ 12.8, décision du 26/10/2026) : le
 * seul emplacement change, jusqu'au prochain changement. Rend `false` si la
 * fiche n'est pas une plante visible.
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

/** La nuit en cours (de 20 h au bilan du matin), plantes visibles seulement. */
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

/** « Chauffer » la véranda cette nuit, ou se raviser. */
export async function declarerNuitChauffee(
  tx: Tx,
  instant: Date,
  chauffee: boolean,
): Promise<boolean> {
  const [row] = await tx<{ fait: boolean }[]>`
    select app.declarer_nuit_chauffee(${instant}, ${chauffee}) as fait`;

  /* c8 ignore next -- repli inatteignable : un select rend toujours sa ligne. */
  return row?.fait ?? false;
}

/**
 * Les marges mesurées de la veille gel, une par emplacement : celle en
 * vigueur, et la proposition en attente. Vide hors d'un foyer.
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

/** « Appliquer » la marge proposée : `false` si elle n'est plus en attente. */
export async function appliquerMargePrevision(
  tx: Tx,
  proposition: string,
): Promise<boolean> {
  const [row] = await tx<{ fait: boolean }[]>`
    select app.appliquer_marge_prevision(${proposition}) as fait`;

  /* c8 ignore next -- repli inatteignable : un select rend toujours sa ligne. */
  return row?.fait ?? false;
}

/** La nature d'une fiche visible, ou `null`. */
export async function natureDeFiche(
  tx: Tx,
  id: string,
): Promise<Nature | null> {
  const [fiche] = await tx<{ nature: Nature }[]>`
    select nature from app.fiches where id = ${id}`;

  return fiche?.nature ?? null;
}

/**
 * Les infos de base d'une fiche visible (§ 4.1, décisions du 27/10/2026) :
 * celles de sa nature remplacées, les autres attributs gardés, puis ses
 * échéances dérivées remises d'accord. Rend `false` si la fiche n'est pas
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
 * Les échéances dérivées d'une fiche (§ 5.2), remises d'accord avec ses
 * attributs et son titre : déplacées si leur source a changé, créées si elle
 * vient d'être remplie (ou ramenées, si elles l'ont déjà été), archivées
 * si elle a été vidée. Leurs réglages propres
 * (préavis, importance) ne bougent pas.
 */
export async function deriver(tx: Tx, ficheId: string): Promise<void> {
  const [fiche] = await tx<
    { nature: Nature; titre: string; attributs: Attribut[] }[]
  >`select nature, titre, attributs from app.fiches where id = ${ficheId}`;

  /* c8 ignore next 3 -- appelée juste après avoir lu ou créé la fiche. */
  if (fiche === undefined) {
    return;
  }

  // Une fin de garantie créée avant le 27/10/2026 ne nomme pas sa source :
  // c'est la date d'achat, et son titre la reconnaît. Les archivées en sont :
  // une source remplie de nouveau, ou la fiche qui reprend son type
  // (décision du 09/12/2026), ramène la dernière avec ses complétions et ses
  // réglages, plutôt qu'une neuve. Seule cette fonction les archive.
  const existantes = await tx<
    { id: string; source: string; archivee: boolean }[]
  >`
    select id::text, coalesce(recurrence->>'source', ${LIBELLE_DATE_ACHAT}) as source,
      archivee_le is not null as archivee
    from app.echeances
    where fiche_id = ${ficheId}
      and (recurrence ? 'source' or (
        recurrence->>'kind' = 'derived' and titre like 'Fin de garantie — %'))
    order by archivee_le desc nulls first`;
  // Un renouvellement saisi à la main (« Passeport à renouveler ») garde la
  // main : sa date est souvent choisie avant l'expiration, on n'en ajoute pas
  // un second. De même pour un contrôle technique déjà suivi à la main.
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
/* Les anniversaires, par membre (§ 4.1, décisions des 27 et 28/10/2026)    */
/* ------------------------------------------------------------------------ */

/**
 * La date ou le nom d'une personne ont changé : les rappels de tous les
 * membres suivent, même ceux, privés, que la personne connectée ne voit pas.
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

/** Les réglages de la personne connectée, ou ceux de départ. */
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
 * Enregistrer ses réglages. Ses rappels déjà créés suivent, sauf ceux réglés
 * à la main : leur préavis ou leur importance ne sont plus ceux d'avant.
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

/** Le choix de la personne connectée pour une personne : un niveau ou rien. */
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
 * Choisir son rappel pour une personne visible : son échéance, privée, est
 * créée, changée de niveau (titre, préavis et importance de ses réglages),
 * ou archivée pour « pas de rappel ».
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

/** Une fiche visible de la personne connectée, ou `null`. */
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
    select id::text, nom, type_mime, taille,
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
    })),
  };
}

/** La clé de stockage d'une pièce jointe visible, ou `null`. */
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
/* Plan d'entretien (§ 5.3)                                                 */
/* ------------------------------------------------------------------------ */

/**
 * Le carnet d'entretien d'une fiche : ses remplacements de consommables et
 * les complétions en vigueur de ses échéances liées, archivées comprises
 * (l'historique survit à l'échéance), du plus récent au plus ancien.
 */
export async function lireCarnet(tx: Tx, ficheId: string): Promise<Carnet> {
  // Une échéance dérivée (expiration, fin de garantie, y compris celles
  // d'avant le 27/10/2026, sans source) ou le rappel d'un anniversaire n'est
  // pas de l'entretien : ni carnet, ni case à cocher, ni ligne d'historique.
  // Le contrôle technique, dérivé de la 1re immatriculation, en est : il se
  // passe au garage et se note au carnet, avec ses défauts (12/12/2026).
  const controle = tx`e.recurrence->>'source' = ${LIBELLE_PREMIERE_IMMATRICULATION}`;
  const entretienSeul = tx`
    (${controle} or not coalesce(e.recurrence ? 'source', false))
    and not (e.recurrence->>'kind' = 'derived'
      and e.titre like 'Fin de garantie — %')
    and not exists (
      select from app.anniversaires a where a.echeance_id = e.id)`;
  // Une intervention se lit par tout membre qui voit la fiche : elle ne
  // regroupe pas une échéance cachée à l'un d'eux — privée ou masquée, sauf
  // si la fiche l'est déjà de la même façon.
  // Le carnet, lui, s'ouvre aussi pour une échéance que seul son auteur voit.
  const echeances = await tx<
    { id: string; ouverte: boolean; commune: boolean; controle: boolean }[]
  >`
    select e.id::text, e.archivee_le is null as ouverte,
      coalesce(${controle}, false) as controle,
      (not e.prive or f.prive)
        and (e.masque_pour is null
          or e.masque_pour is not distinct from f.masque_pour) as commune
    from app.echeances e
    join app.fiches f on f.id = e.fiche_id
    where e.fiche_id = ${ficheId} and ${entretienSeul}`;
  const [{ entretien }] = (await tx`
    select exists (select from app.consommables where fiche_id = ${ficheId})
      or exists (select from app.interventions where fiche_id = ${ficheId})
      or ${echeances.length > 0}
      as entretien`) as unknown as [{ entretien: boolean }];
  // Une ligne d'une intervention prend sa date et son compteur : c'est ce
  // qui les regroupe, au carnet comme sur le graphique.
  const entrees = await tx<EntreeCarnet[]>`
    select 'remplacement' as genre, c.intitule as libelle,
      r.fait_le::text as le, r.compteur,
      r.intervention_id::text as intervention, i.cout::float8 as cout,
      null as note
    from app.remplacements r
    join app.consommables c on c.id = r.consommable_id
    left join app.interventions i on i.id = r.intervention_id
    where c.fiche_id = ${ficheId}
    union all
    select 'echeance', e.titre, c.faite_le::text, i.compteur,
      c.intervention_id::text, i.cout::float8, c.note
    from app.completions c
    join app.echeances e on e.id = c.echeance_id
    left join app.interventions i on i.id = c.intervention_id
    where e.fiche_id = ${ficheId} and ${entretienSeul}
      and not c.annulee
      and not exists (select from app.completions v where v.corrige = c.id)
    union all
    select 'libre', l.libelle, i.fait_le::text, i.compteur, i.id::text,
      i.cout::float8, null
    from app.lignes_libres l
    join app.interventions i on i.id = l.intervention_id
    where i.fiche_id = ${ficheId}
    order by le desc, compteur desc nulls last, intervention nulls last,
      genre desc, libelle`;

  const cochables = echeances.filter(e => e.ouverte && e.commune);

  return {
    entretien,
    echeances: cochables.map(e => e.id),
    controles: cochables.filter(e => e.controle).map(e => e.id),
    entrees: entrees.map(entree => ({ ...entree })),
  };
}

/** Une intervention à enregistrer (§ 5.3, carnet d'entretien). */
export interface NouvelleIntervention {
  readonly ficheId: string;
  readonly le: PlainDate;
  /** Le compteur ce jour-là, s'il a été noté. */
  readonly compteur: number | null;
  /** En euros, pour l'intervention entière. */
  readonly cout: number | null;
  /** Les consommables remplacés. */
  readonly consommables: readonly string[];
  /**
   * Les échéances liées faites, chacune à l'occurrence qu'elle coche, avec
   * sa note : les défauts relevés d'un contrôle technique.
   */
  readonly echeances: readonly {
    readonly id: string;
    readonly occurrence: PlainDate;
    readonly note: string | null;
  }[];
  /** Ce qui est hors plan. */
  readonly libres: readonly string[];
}

/**
 * Enregistre une intervention d'un coup : chaque remplacement et chaque
 * complétion cochés, à sa date et à son compteur, les lignes libres, et le
 * kilométrage comme relevé du compteur (§ 5.3). Rend son id.
 */
export async function noterIntervention(
  tx: Tx,
  intervention: NouvelleIntervention,
): Promise<string> {
  const le = toISO(intervention.le);
  const [row] = await tx`
    insert into app.interventions (fiche_id, fait_le, compteur, cout)
    values (${intervention.ficheId}, ${le}, ${intervention.compteur},
      ${intervention.cout})
    returning id::text`;
  const id = row?.id as string;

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
  /** Au compteur de la fiche ; `null` : purement calendaire. */
  readonly compteur: number | null;
  /** Au temps ; `null` : purement au compteur. */
  readonly temps: Duration | null;
}

export async function ajouterConsommable(
  tx: Tx,
  ficheId: string,
  intitule: string,
  duree: DureeDeVie,
  /** Sa tenue propre ; `null` : celle de l'objet. */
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
 * Corrige la durée de vie : l'échéance, calculée, suit d'elle-même — elle
 * peut perdre de l'importance, ou quitter l'accueil (§ 5.3). Rend faux si le
 * consommable n'est pas visible.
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
 * Les réglages d'entretien d'un objet : la tenue de ses consommables et le
 * seuil d'alerte (part de la durée de vie, de 1 % à 50 %). Rend faux si la
 * fiche n'est pas visible.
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
 * La tenue propre d'un consommable, ou `null` pour revenir à celle de son
 * objet. Rend faux si le consommable n'est pas visible.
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

/** Un remplacement, avec le compteur du jour s'il est connu. */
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
 * « Fait » sur un consommable (§ 5.3) : le remplacement, et — s'il est
 * donné — le kilométrage du jour, qui est aussi un relevé de la série du
 * compteur de sa fiche. Les deux ensemble, ou rien.
 */
export async function remplacerConsommable(
  tx: Tx,
  consommableId: string,
  le: PlainDate,
  compteur: number | null,
): Promise<void> {
  await noterRemplacement(tx, consommableId, le, compteur);

  if (compteur !== null) {
    await tx`
      insert into app.releves (fiche_id, le, valeur)
      select fiche_id, ${toISO(le)}, ${compteur}
      from app.consommables where id = ${consommableId}`;
  }
}

/**
 * Un entretien à suivre (décision du 12/12/2026) : le consommable, et son
 * dernier remplacement s'il est connu — avec le compteur, qui est aussi un
 * relevé. Rend son id, ou `null` si la fiche n'est ni un véhicule ni un
 * équipement vivant et visible : rien n'est alors écrit.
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

/** Un relevé du compteur de la fiche. */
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

export interface PlanEntretien {
  /** La tenue de l'objet, héritée par ses consommables. */
  readonly tenue: TenueConsommable;
  /** Le seuil d'alerte de l'objet, en part de la durée de vie. */
  readonly seuil: number;
  readonly consommables: readonly (Consommable & {
    readonly id: string;
    readonly intitule: string;
    /** Sa tenue propre ; `null` : il hérite de l'objet. */
    readonly tenue: TenueConsommable | null;
  })[];
  readonly releves: readonly Releve[];
}

/** La durée au temps d'un consommable ; nombre et unité sont nuls ensemble. */
function dureeTemps(
  nombre: number | null,
  unite: Duration["unit"] | null,
): Duration | null {
  return unite === null ? null : { count: nombre as number, unit: unite };
}

/** Le plan d'entretien d'une fiche visible ; vide sinon. */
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
    // Une fiche invisible n'a pas de plan : les réglages par défaut.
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

/** Un consommable, avec ce que l'accueil et À venir en montrent. */
export interface ConsommableRow extends Consommable {
  readonly id: string;
  readonly intitule: string;
  readonly ficheId: string;
  readonly ficheTitre: string;
  readonly categorie: string | null;
  /** Sa tenue effective : la sienne, sinon celle de son objet. */
  readonly tenue: TenueConsommable;
  /** Le seuil d'alerte de son objet. */
  readonly seuil: number;
  /** Les relevés du compteur de sa fiche. */
  readonly releves: readonly Releve[];
}

/**
 * Tous les consommables visibles, des fiches non archivées (§ 4.5 : les
 * échéances d'une fiche archivée s'arrêtent).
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
