/**
 * Des lignes de la base aux vues des écrans : l'Inventaire (fiches), l'Accueil
 * et À venir (échéances). Logique pure : l'état de chaque échéance vient du
 * domaine (`occurrence.ts`), l'importance effective aussi (`importance.ts`).
 *
 * L'accueil suit la SPEC § 10.1 : rang 1, les tâches critiques à faire ;
 * rang 3, les autres tâches à faire (dues, en tolérance, en retard) ; rang 4,
 * celles en préavis. Le rang 2 (événement en cours) viendra avec les séjours.
 * Une échéance dormante n'est qu'à « À venir ».
 */

import type { Carnet } from "@/lib/data/carnet";
import { situationPlante } from "@/lib/data/plantes";
import type { Attribut } from "@/lib/data/saisie";
import type { ConsommableRow } from "@/lib/data/store";
import {
  compteurEstime,
  etatConsommable,
  importanceConsommable,
} from "@/lib/domain/entretien";
import {
  type Importance as DomainImportance,
  effectiveImportance,
} from "@/lib/domain/importance";
import {
  type CurrentOccurrence,
  currentOccurrence,
  type OccurrenceState,
} from "@/lib/domain/occurrence";
import {
  addDays,
  compare,
  daysBetween,
  type PlainDate,
  plainDate,
  toISO,
} from "@/lib/domain/plain-date";
import {
  nextOccurrence,
  type ScheduledRecurrence,
} from "@/lib/domain/recurrence";
import type { Reminder } from "@/lib/domain/reminders";
import type { CleSoin } from "@/lib/domain/soins";
import type {
  CategoryIcon,
  DeadlineView,
  Importance,
  StatusTone,
  Tenure,
} from "@/lib/ui/deadline";
import type { RecordNature, RecordView } from "@/lib/ui/inventory";
import { asRow, type UpcomingItem, type UpcomingRow } from "@/lib/ui/upcoming";

/* ------------------------------------------------------------------------ */
/* Fiches                                                                   */
/* ------------------------------------------------------------------------ */

export const NATURES = [
  "equipement",
  "plante",
  "vehicule",
  "animal",
  "contrat",
  "document",
  "personne",
  "lieu",
  "sejour",
] as const;

export type Nature = (typeof NATURES)[number];

export const NATURE_LABELS: Readonly<Record<Nature, RecordNature>> = {
  equipement: "Équipement",
  plante: "Plante",
  vehicule: "Véhicule",
  animal: "Animal",
  contrat: "Contrat",
  document: "Document",
  personne: "Personne",
  lieu: "Lieu",
  sejour: "Séjour",
};

export interface FicheRow {
  readonly id: string;
  readonly nature: Nature;
  readonly titre: string;
  readonly categorie: string | null;
  readonly attributs: readonly Attribut[];
}

/** Sans catégorie, une fiche se range sous « Sans catégorie ». */
export const SANS_CATEGORIE = "Sans catégorie";

export function recordViews(fiches: readonly FicheRow[]): RecordView[] {
  return fiches.map(fiche => ({
    id: fiche.id,
    title: fiche.titre,
    nature: NATURE_LABELS[fiche.nature],
    category: fiche.categorie ?? SANS_CATEGORIE,
    descriptor: "",
    ...(fiche.nature === "plante" && {
      plante: situationPlante(fiche.attributs),
    }),
  }));
}

/* ------------------------------------------------------------------------ */
/* Échéances                                                                */
/* ------------------------------------------------------------------------ */

export interface CompletionRow {
  /** L'occurrence traitée, par sa date due. */
  readonly occurrence: PlainDate;
  /** La date réelle du geste. */
  readonly faiteLe: PlainDate;
}

export interface EcheanceRow {
  readonly id: string;
  readonly titre: string;
  readonly categorie: string | null;
  /** `null` : récurrence illisible ou d'un motif pas encore pris en charge. */
  readonly recurrence: ScheduledRecurrence | null;
  readonly toleranceJours: number;
  /** `null` : pas de préavis réglé, 7 jours par défaut (§ 10.1). */
  readonly preavisJours: number | null;
  readonly tenue: Tenure;
  readonly importance: Importance;
  /** La fiche liée, pour « Voir la fiche ». */
  readonly ficheId: string | null;
  readonly ficheTitre: string | null;
  /** Déjà traduit pour la personne qui regarde : « Foyer », « Moi »… */
  readonly destinataire: string;
  /** À moi, à l'un de mes groupes, ou à tout le foyer (§ 6). */
  readonly pourMoi: boolean;
  /** Jour de création : aucune occurrence n'est cherchée avant. */
  readonly creeLe: PlainDate;
  readonly completions: readonly CompletionRow[];
  /** Les rappels ajoutés à la main ; ceux de l'importance se calculent. */
  readonly rappels: readonly Reminder[];
  /**
   * Mon exception pour les notifications push (§ 6) : `true` la fait
   * notifier quel que soit le tableau, `false` la tait, `null` suit le
   * tableau.
   */
  readonly notifier: boolean | null;
  /**
   * Un contrôle technique dérivé (§ 5.2) : « Fait » demande la date du
   * passage et les défauts (décision du 14/12/2026). Absent : non.
   */
  readonly controle?: boolean;
  /**
   * A pet's regular care (decision of 14/12/2026): « Fait » asks for its real
   * date. Absent: not one.
   */
  readonly soin?: CleSoin;
}

/** Les niveaux de la base et de l'écran, vers ceux du domaine, et retour. */
export const TO_DOMAIN: Readonly<Record<Importance, DomainImportance>> = {
  critique: "critical",
  important: "important",
  normal: "normal",
  memoire: "memo",
};

const FROM_DOMAIN: Readonly<Record<DomainImportance, Importance>> = {
  critical: "critique",
  important: "important",
  normal: "normal",
  memo: "memoire",
};

/** Préavis par défaut d'une tâche dont personne n'a réglé le préavis. */
export const PREAVIS_PAR_DEFAUT = 7;

export interface Situee {
  readonly row: EcheanceRow;
  readonly occurrence: CurrentOccurrence;
  readonly importance: Importance;
  readonly raised: boolean;
}

/** Avant toute date : la seule occurrence d'un motif à date unique. */
const ORIGINE = plainDate(1, 1, 1);

/**
 * Le jour d'où chercher l'occurrence : la création, ou plus tôt si l'échéance
 * n'a qu'une date et qu'elle la précède. Un document saisi déjà expiré, une
 * date ponctuelle saisie en retard : l'occurrence est passée, elle compte.
 */
export function debutRecherche(
  recurrence: ScheduledRecurrence,
  creeLe: PlainDate,
): PlainDate {
  if (recurrence.kind !== "once" && recurrence.kind !== "derived") {
    return creeLe;
  }

  const unique = nextOccurrence(recurrence, { from: ORIGINE }) as PlainDate;

  return compare(unique, creeLe) < 0 ? unique : creeLe;
}

export function situer(row: EcheanceRow, today: PlainDate): Situee | null {
  if (row.recurrence === null) {
    return null;
  }

  const noticeDays = row.preavisJours ?? PREAVIS_PAR_DEFAUT;
  const lastDone = derniereFois(row) ?? undefined;
  const occurrence = currentOccurrence({
    recurrence: row.recurrence,
    tenue: row.tenue,
    toleranceDays: row.toleranceJours,
    noticeDays,
    completed: row.completions.map(c => c.occurrence),
    lastDone,
    since: debutRecherche(row.recurrence, row.creeLe),
    today,
  });

  if (occurrence === null) {
    return null;
  }

  const { importance, raised } = effectiveImportance({
    base: TO_DOMAIN[row.importance],
    firm: row.tenue === "ferme",
    noticeDays: row.preavisJours ?? undefined,
    today,
    due: occurrence.due,
  });

  return { row, occurrence, importance: FROM_DOMAIN[importance], raised };
}

const STATE_LABELS: Readonly<Record<OccurrenceState, string>> = {
  dormante: "à venir",
  preavis: "en préavis",
  due: "due",
  tolerance: "en tolérance",
  retard: "en retard",
};

const LONG = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function longDate(day: PlainDate): string {
  return LONG.format(new Date(Date.UTC(day.year, day.month - 1, day.day)));
}

/** « aujourd'hui », « demain », « dans 19 jours », « depuis 2 jours ». */
export function whenText(due: PlainDate, today: PlainDate): string {
  const days = daysBetween(today, due);

  if (days === 0) {
    return "aujourd'hui";
  }

  if (days === 1) {
    return "demain";
  }

  if (days === -1) {
    return "depuis hier";
  }

  return days > 0 ? `dans ${days} jours` : `depuis ${-days} jours`;
}

const NOTES: Readonly<Record<Importance, string>> = {
  critique: "notifiée",
  important: "récap",
  normal: "récap",
  memoire: "écran seulement",
};

function tone(state: OccurrenceState, importance: Importance): StatusTone {
  if (state === "retard") {
    return "critical";
  }

  if (state === "preavis" || state === "dormante") {
    return importance === "critique" ? "serious" : "warning";
  }

  return importance === "critique" ? "critical" : "serious";
}

/**
 * La sorte d'une échéance (§ 5.4), calculée d'après sa forme, jamais saisie :
 * une fin de garantie est dérivée d'une date d'achat (§ 5.2) ; un consommable
 * est un entretien (§ 5.3) ; le reste, un rappel.
 */
export type SorteEcheance = "garantie" | "entretien" | "rappel";

export function sorteEcheance(row: EcheanceRow): SorteEcheance {
  return row.recurrence?.kind === "derived" ? "garantie" : "rappel";
}

/**
 * L'icône d'une carte : d'abord la sorte (une fin de garantie garde son
 * icône, même rangée sous « Cuisine »), puis la catégorie ; générique à
 * défaut.
 */
export function iconFor(
  categorie: string | null,
  sorte: SorteEcheance = "rappel",
): CategoryIcon {
  const c = (categorie ?? "").toLowerCase();

  if (sorte === "garantie" || /garantie/.test(c)) {
    return "warranty";
  }

  if (/v[ée]hicule|voiture/.test(c)) {
    return "vehicle";
  }

  if (/jardin|plante/.test(c)) {
    return "fertiliser";
  }

  return "generic";
}

const SHORT = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

export function shortDate(day: PlainDate): string {
  return SHORT.format(new Date(Date.UTC(day.year, day.month - 1, day.day)));
}

function detail(s: Situee, today: PlainDate): string {
  const { row, occurrence } = s;
  const parts = [longDate(occurrence.due)];

  if (occurrence.state === "preavis") {
    const notice = row.preavisJours ?? PREAVIS_PAR_DEFAUT;
    const open = notice - daysBetween(today, occurrence.due);
    parts.push(`préavis ouvert depuis ${open} jours sur ${notice}`);
  }

  if (row.ficheTitre !== null) {
    parts.push(row.ficheTitre);
  }

  return parts.join(" · ");
}

function deadlineView(s: Situee, today: PlainDate): DeadlineView {
  const { row, occurrence } = s;

  return {
    id: row.id,
    title: row.titre,
    detail: detail(s, today),
    state: STATE_LABELS[occurrence.state],
    when: whenText(occurrence.due, today),
    category: row.categorie ?? SANS_CATEGORIE,
    recipient: row.destinataire,
    verb: "Fait",
    note: NOTES[s.importance],
    importance: s.importance,
    raised: s.raised,
    tenure: row.tenue,
    tone: tone(occurrence.state, s.importance),
    icon: iconFor(row.categorie, sorteEcheance(row)),
    window: null,
    frostRange: null,
    // Reporter n'existe que pour les préparatifs d'un séjour (§ 3.6).
    canPostpone: false,
    history: [...row.completions]
      .sort((a, b) => compare(b.faiteLe, a.faiteLe))
      .slice(0, 3)
      .map(c => ({ date: shortDate(c.faiteLe), text: "Fait" })),
    plants: null,
    ficheId: row.ficheId,
    ...(row.controle && {
      controle: {
        dernier: iso(derniereFois(row)),
        limite: toISO(occurrence.due),
      },
    }),
  };
}

/** AAAA-MM-JJ, ou `null`. */
const iso = (jour: PlainDate | null) => (jour === null ? null : toISO(jour));

export const ACTIONNABLE: ReadonlySet<OccurrenceState> = new Set([
  "due",
  "tolerance",
  "retard",
]);

export const IMPORTANCE_RANK: Readonly<Record<Importance, number>> = {
  critique: 0,
  important: 1,
  normal: 2,
  memoire: 3,
};

/** Le rang d'accueil (§ 10.1) ; `null` : pas à l'accueil. */
function homeRank(s: Situee): 1 | 3 | 4 | null {
  if (ACTIONNABLE.has(s.occurrence.state)) {
    return s.importance === "critique" ? 1 : 3;
  }

  return s.occurrence.state === "preavis" ? 4 : null;
}

/**
 * L'occurrence que « Fait » coche aujourd'hui ; `null` s'il n'y en a pas.
 * `enAvance` : même dormante — un contrôle technique se passe souvent avant
 * son préavis, et se note après coup (décision du 12/12/2026).
 */
export function occurrenceACocher(
  row: EcheanceRow,
  today: PlainDate,
  enAvance = false,
): PlainDate | null {
  const s = situer(row, today);

  return s === null || (s.occurrence.state === "dormante" && !enAvance)
    ? null
    : s.occurrence.due;
}

/**
 * L'occurrence que « Fait » coche directement, aujourd'hui ; `null` s'il n'y
 * en a pas. Jamais un contrôle technique, qui demande sa date : un écran
 * resté sur l'ancienne version le cocherait aujourd'hui (14/12/2026).
 */
export function occurrenceAFaire(
  row: EcheanceRow,
  today: PlainDate,
): PlainDate | null {
  return row.controle || row.soin ? null : occurrenceACocher(row, today);
}

/** A care to tick: its échéance, and the due date the screen showed. */
export interface SoinEnvoye {
  readonly echeanceId: string;
  /** YYYY-MM-DD. */
  readonly limite: string;
}

/**
 * What noting care done on `le` ticks (decision of 14/12/2026): each at the
 * occurrence the screen showed, even early or after the fact. If one of them
 * changed meanwhile, nothing: better to record nothing than to tick the next
 * one, which would shift the whole series.
 */
export function soinsACocher(
  rows: readonly EcheanceRow[],
  envoyes: readonly SoinEnvoye[],
  le: PlainDate,
  today: PlainDate,
):
  | {
      readonly soins: readonly {
        readonly id: string;
        readonly occurrence: PlainDate;
      }[];
    }
  | { readonly erreur: string } {
  if (compare(le, today) > 0) {
    return { erreur: "La date ne peut pas être dans le futur." };
  }

  const soins = envoyes.flatMap(({ echeanceId, limite }) => {
    const row = rows.find(r => r.id === echeanceId);
    const occurrence = row?.soin && occurrenceACocher(row, today, true);

    return occurrence && toISO(occurrence) === limite
      ? [{ id: echeanceId, occurrence }]
      : [];
  });

  return soins.length < envoyes.length
    ? { erreur: "Un soin a changé entre-temps : recharge la page." }
    : { soins };
}

/**
 * Ce que « Fait » sur un contrôle technique coche (décision du 14/12/2026) :
 * l'occurrence que l'écran montrait (`limite`), passée le `le`. Si elle a
 * changé — notée entre-temps sur un autre écran —, rien : mieux vaut ne rien
 * enregistrer que cocher la suivante, qui décalerait toute la série.
 */
export function controleACocher(
  row: EcheanceRow | undefined,
  limite: string,
  le: PlainDate,
  today: PlainDate,
): { readonly occurrence: PlainDate } | { readonly erreur: string } {
  if (compare(le, today) > 0) {
    return { erreur: "La date ne peut pas être dans le futur." };
  }

  const occurrence = row?.controle && occurrenceACocher(row, today, true);

  if (!occurrence || toISO(occurrence) !== limite) {
    return {
      erreur: "Ce contrôle a changé entre-temps : recharge la page.",
    };
  }

  return { occurrence };
}

/** La date réelle de la dernière fois qu'elle a été faite ; `null` : jamais. */
export function derniereFois(row: EcheanceRow): PlainDate | null {
  return (
    row.completions
      .map(c => c.faiteLe)
      .sort(compare)
      .at(-1) ?? null
  );
}

/**
 * Les échéances qu'une intervention coche, chacune à l'occurrence que le
 * formulaire montrait (§ 5.3). `null` si l'une ne peut plus l'être : elle
 * n'est pas de l'entretien de la fiche (`entretien`), ou son occurrence a
 * changé — cochée ailleurs entre-temps. Mieux vaut ne rien enregistrer que
 * cocher la suivante, qui décalerait toute la série. Seul un contrôle
 * technique (`controles`) garde sa note, ses défauts relevés.
 */
export function echeancesACocher(
  rows: readonly EcheanceRow[],
  carnet: Pick<Carnet, "echeances" | "controles">,
  envoyees: readonly { id: string; occurrence: string; note?: string }[],
  today: PlainDate,
): { id: string; occurrence: PlainDate; note: string | null }[] | null {
  const retenues = envoyees.flatMap(({ id, occurrence: vue, note }) => {
    const row = rows.find(r => r.id === id);
    const controle = carnet.controles.includes(id);
    const occurrence =
      row === undefined || !carnet.echeances.includes(id)
        ? null
        : occurrenceACocher(row, today, controle);

    return occurrence === null || toISO(occurrence) !== vue
      ? []
      : [{ id, occurrence, note: (controle && note) || null }];
  });

  return retenues.length < envoyees.length ? null : retenues;
}

/* ------------------------------------------------------------------------ */
/* Consommables du plan d'entretien (§ 5.3)                                 */
/* ------------------------------------------------------------------------ */

export interface ConsommableSitue {
  readonly row: ConsommableRow;
  readonly due: PlainDate;
  readonly state: OccurrenceState;
  readonly importance: Importance;
  readonly raised: boolean;
  /** La date vient du compteur : c'est une estimation. */
  readonly estimee: boolean;
  /** Le compteur estimé, arrondi à la centaine ; `null` sans relevé. */
  readonly estimation: number | null;
  /**
   * Les kilomètres avant la limite, à la centaine (négatifs au-delà) ;
   * `null` sans limite au compteur ou sans relevé.
   */
  readonly kmRestants: number | null;
}

/**
 * Un consommable comme une échéance « depuis la dernière fois » : il s'ouvre
 * au seuil de son objet (7,5 % de sa durée de vie par défaut), reste dû tant
 * qu'aucun remplacement n'est noté, et monte selon sa tenue — ferme jusqu'à
 * critique, souple jamais (§ 5.3). `null` sans échéance calculable.
 */
export function situerConsommable(
  row: ConsommableRow,
  today: PlainDate,
): ConsommableSitue | null {
  const etat = etatConsommable(row, row.releves, today, row.seuil);

  if (etat.echeance === null || etat.reste === null) {
    return null;
  }

  const jours = daysBetween(today, etat.echeance);
  let state: OccurrenceState = "dormante";

  if (jours < 0) {
    state = "retard";
  } else if (jours === 0) {
    state = "due";
  } else if (etat.reste <= 1) {
    // Le préavis s'ouvre dans l'unité du terme : kilomètres ou durée.
    state = "preavis";
  }

  const importance = FROM_DOMAIN[importanceConsommable(row.tenue, etat.reste)];

  return {
    row,
    due: etat.echeance,
    state,
    importance,
    raised: importance !== "normal",
    estimee: etat.terme === "compteur",
    estimation: arrondiCentaine(compteurEstime(row.releves, today)),
    kmRestants: arrondiCentaine(kmAvantLimite(row, today)),
  };
}

function kmAvantLimite(row: ConsommableRow, today: PlainDate): number | null {
  const dernier = [...row.remplacements]
    .sort((a, b) => compare(a.le, b.le))
    .at(-1);
  const estime = compteurEstime(row.releves, today);

  return row.dureeKm === null || dernier?.compteur == null || estime === null
    ? null
    : dernier.compteur + row.dureeKm - estime;
}

/**
 * « dans 15 jours / 800 km » : au compteur, le premier des deux termes
 * suffit, la date (estimée) comme les kilomètres.
 */
function quandConsommable(c: ConsommableSitue, today: PlainDate): string {
  const quand = whenText(c.due, today);

  if (c.kmRestants === null) {
    return quand;
  }

  const km =
    c.kmRestants < 0
      ? `${KM.format(-c.kmRestants)} km de trop`
      : `${KM.format(c.kmRestants)} km`;

  return `${quand} / ${km}`;
}

const KM = new Intl.NumberFormat("fr-FR");

function arrondiCentaine(km: number | null): number | null {
  return km === null ? null : Math.round(km / 100) * 100;
}

function consommableView(c: ConsommableSitue, today: PlainDate): DeadlineView {
  const quand = c.estimee
    ? `vers le ${longDate(c.due)}, estimé au compteur`
    : longDate(c.due);

  return {
    id: `consommable-${c.row.id}`,
    title: c.row.intitule,
    detail: [quand, c.row.ficheTitre].join(" · "),
    state: STATE_LABELS[c.state],
    when: quandConsommable(c, today),
    category: c.row.categorie ?? SANS_CATEGORIE,
    recipient: "Foyer",
    // « Fait » demande d'abord la date et le compteur (§ 5.3).
    verb: "Fait",
    note: NOTES[c.importance],
    importance: c.importance,
    raised: c.raised,
    tenure: c.row.tenue,
    tone: tone(c.state, c.importance),
    icon: iconFor(c.row.categorie, "entretien"),
    window: null,
    frostRange: null,
    canPostpone: false,
    history: [...c.row.remplacements]
      .sort((a, b) => compare(b.le, a.le))
      .slice(0, 3)
      .map(r => ({
        date: shortDate(r.le),
        text:
          r.compteur === null
            ? "Remplacé"
            : `Remplacé à ${KM.format(r.compteur)} km`,
      })),
    plants: null,
    ficheId: c.row.ficheId,
    remplacement: {
      consommableId: c.row.id,
      auCompteur: c.row.dureeKm !== null,
      estimation: c.estimation,
    },
  };
}

/** Le rang d'accueil d'un consommable (§ 10.1) ; `null` : pas à l'accueil. */
function rangConsommable(c: ConsommableSitue): 1 | 3 | 4 | null {
  if (c.state === "due" || c.state === "retard") {
    return c.importance === "critique" ? 1 : 3;
  }

  return c.state === "preavis" ? 4 : null;
}

/* ------------------------------------------------------------------------ */
/* Accueil et À venir                                                       */
/* ------------------------------------------------------------------------ */

interface Rangee {
  readonly rang: 1 | 3 | 4;
  readonly importance: Importance;
  readonly due: PlainDate;
  readonly vue: () => DeadlineView;
}

/**
 * L'accueil : rangs 1, 3 et 4, puis le plus pressant devant. Les
 * consommables y prennent place comme des échéances fermes.
 */
export function homeDeadlines(
  rows: readonly EcheanceRow[],
  today: PlainDate,
  consommables: readonly ConsommableRow[] = [],
): DeadlineView[] {
  const echeances = rows.flatMap((row): Rangee[] => {
    const s = situer(row, today);
    const rang = s && homeRank(s);

    return s && rang
      ? [
          {
            rang,
            importance: s.importance,
            due: s.occurrence.due,
            vue: () => deadlineView(s, today),
          },
        ]
      : [];
  });
  const remplacements = consommables.flatMap((row): Rangee[] => {
    const c = situerConsommable(row, today);
    const rang = c && rangConsommable(c);

    return c && rang
      ? [
          {
            rang,
            importance: c.importance,
            due: c.due,
            vue: () => consommableView(c, today),
          },
        ]
      : [];
  });

  return [...echeances, ...remplacements]
    .sort(
      (a, b) =>
        a.rang - b.rang ||
        // En préavis, la critique passe en tête de son rang.
        IMPORTANCE_RANK[a.importance] - IMPORTANCE_RANK[b.importance] ||
        compare(a.due, b.due),
    )
    .map(r => r.vue());
}

/** À venir : toute échéance qui a une occurrence, et tout consommable, à sa date. */
export function upcomingItems(
  rows: readonly EcheanceRow[],
  today: PlainDate,
  consommables: readonly ConsommableRow[] = [],
): UpcomingItem[] {
  const echeances = rows
    .map(row => situer(row, today))
    .filter((s): s is Situee => s !== null)
    .map(s => ({
      date: toISO(s.occurrence.due),
      title: s.row.titre,
      detail: s.row.ficheTitre ?? "",
      category: s.row.categorie ?? SANS_CATEGORIE,
      importance: s.importance,
      raised: s.raised,
      tenure: s.row.tenue,
    }));
  const remplacements = consommables
    .map(row => situerConsommable(row, today))
    .filter((c): c is ConsommableSitue => c !== null)
    .map(c => ({
      date: toISO(c.due),
      title: c.row.intitule,
      detail: c.estimee
        ? `${c.row.ficheTitre} · date estimée au compteur`
        : c.row.ficheTitre,
      category: c.row.categorie ?? SANS_CATEGORIE,
      importance: c.importance,
      raised: c.raised,
      tenure: c.row.tenue,
    }));

  return [...echeances, ...remplacements].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
}

/**
 * Ce que dit un accueil vide : la prochaine échéance, et quand elle
 * apparaîtra (« quand son préavis s'ouvrira »). `null` s'il n'y a rien.
 */
export function nextUpText(
  rows: readonly EcheanceRow[],
  today: PlainDate,
): string | null {
  const next = rows
    .map(row => situer(row, today))
    .filter((s): s is Situee => s?.occurrence.state === "dormante")
    .sort((a, b) => compare(a.occurrence.due, b.occurrence.due))[0];

  if (next === undefined) {
    return null;
  }

  return `Le prochain rendez-vous est le ${longDate(next.occurrence.due)} : ${next.row.titre.toLowerCase()}. Il apparaîtra ici quand son préavis s'ouvrira.`;
}

/* ------------------------------------------------------------------------ */
/* Récap                                                                    */
/* ------------------------------------------------------------------------ */

export interface Recap {
  readonly coming: UpcomingRow[];
  readonly comingNote: string;
  readonly done: UpcomingRow[];
}

/**
 * La semaine du récap, du lundi au dimanche : celle de demain, comme le
 * sous-titre de l'écran (`recapWeek`). Le dimanche, c'est donc la suivante.
 */
export function semaineDuRecap(today: PlainDate): {
  lundi: PlainDate;
  dimanche: PlainDate;
} {
  const demain = addDays(today, 1);
  const jour = new Date(
    Date.UTC(demain.year, demain.month - 1, demain.day),
  ).getUTCDay();
  const lundi = addDays(demain, -((jour + 6) % 7));

  return { lundi, dimanche: addDays(lundi, 6) };
}

function noteDeLaSemaine(fermes: number): string {
  if (fermes === 0) {
    return "Aucune échéance ferme cette semaine : tout peut glisser.";
  }

  return fermes === 1
    ? "Une seule échéance ferme cette semaine. Le reste peut glisser."
    : `${fermes} échéances fermes cette semaine.`;
}

/**
 * Le récap (handoff de design, § C). « Ce qui vient » : les occurrences de la
 * semaine du récap, et celles déjà à faire qui traînent. « Fait » : les sept
 * derniers jours. Les échéances « pour mémoire » n'y figurent jamais (§ 6).
 */
export function recap(rows: readonly EcheanceRow[], today: PlainDate): Recap {
  const { lundi, dimanche } = semaineDuRecap(today);

  const coming = rows
    .map(row => situer(row, today))
    .filter(
      (s): s is Situee =>
        s !== null &&
        s.importance !== "memoire" &&
        compare(s.occurrence.due, dimanche) <= 0 &&
        (compare(s.occurrence.due, lundi) >= 0 ||
          ACTIONNABLE.has(s.occurrence.state)),
    )
    .sort(
      (a, b) =>
        compare(a.occurrence.due, b.occurrence.due) ||
        IMPORTANCE_RANK[a.importance] - IMPORTANCE_RANK[b.importance],
    );

  const done = rows
    .filter(row => row.importance !== "memoire")
    .flatMap(row =>
      row.completions
        .filter(
          c =>
            compare(c.faiteLe, addDays(today, -6)) >= 0 &&
            compare(c.faiteLe, today) <= 0,
        )
        .map(c => ({ row, faiteLe: c.faiteLe })),
    )
    .sort((a, b) => compare(b.faiteLe, a.faiteLe));

  return {
    coming: coming.map(s => {
      const enRetard =
        ACTIONNABLE.has(s.occurrence.state) &&
        compare(s.occurrence.due, today) < 0;

      return asRow({
        date: toISO(s.occurrence.due),
        title: s.row.titre,
        detail: [
          enRetard
            ? `${STATE_LABELS[s.occurrence.state]} ${whenText(s.occurrence.due, today)}`
            : "",
          s.row.ficheTitre ?? "",
        ]
          .filter(Boolean)
          .join(" · "),
        category: s.row.categorie ?? SANS_CATEGORIE,
        importance: s.importance,
        raised: s.raised,
        tenure: s.row.tenue,
      });
    }),
    comingNote: noteDeLaSemaine(
      coming.filter(s => s.row.tenue === "ferme").length,
    ),
    done: done.map(({ row, faiteLe }) =>
      asRow({
        date: toISO(faiteLe),
        title: row.titre,
        detail: row.ficheTitre ?? "",
        category: row.categorie ?? SANS_CATEGORIE,
        importance: row.importance,
        raised: false,
        tenure: row.tenue,
      }),
    ),
  };
}

/**
 * Ce que l'en-tête du bureau dit du foyer : « Foyer · Dulong » pour un foyer
 * nommé « Foyer Dulong » ou « Dulong ». Vide sans nom.
 */
export function libelleFoyer(nom: string | null): string {
  const brut = (nom ?? "").trim();
  const sansFoyer = brut.replace(/^foyer(?=\s|$)/i, "").trim();
  // « de », « des », « du », « d' » ne tombent qu'après « Foyer ».
  const reste =
    sansFoyer === brut ? brut : sansFoyer.replace(/^(?:d(?:es?|u)\s+|d')/i, "");

  if (reste === "") {
    return "";
  }

  return `Foyer · ${reste.charAt(0).toUpperCase()}${reste.slice(1)}`;
}

/* ------------------------------------------------------------------------ */
/* La fiche : ses échéances et ses consommables                             */
/* ------------------------------------------------------------------------ */

/** Une échéance liée à une fiche ; un tap ouvre sa carte dans une modale. */
export interface EcheanceDeFiche {
  readonly id: string;
  readonly titre: string;
  /** « dans 19 jours », « depuis 2 jours » ; `null` sans occurrence. */
  readonly quand: string | null;
  /** Sa carte d'échéance ; `null` sans occurrence (rien à montrer de plus). */
  readonly vue: DeadlineView | null;
}

/** Les échéances liées à une fiche, de la plus proche à la plus lointaine. */
export function echeancesDeFiche(
  rows: readonly EcheanceRow[],
  ficheId: string,
  today: PlainDate,
): EcheanceDeFiche[] {
  return rows
    .filter(row => row.ficheId === ficheId)
    .map(row => ({ row, s: situer(row, today) }))
    .sort(
      (a, b) =>
        parDate(a.s?.occurrence.due, b.s?.occurrence.due) ||
        a.row.titre.localeCompare(b.row.titre, "fr"),
    )
    .map(({ row, s }) => ({
      id: row.id,
      titre: row.titre,
      quand: s && whenText(s.occurrence.due, today),
      vue: s && deadlineView(s, today),
    }));
}

/** Un consommable du carnet d'entretien : son dernier et son prochain remplacement. */
export interface LigneConsommable {
  readonly id: string;
  readonly intitule: string;
  /** « 3 mars 2022 · 45 000 km » ; `null` : jamais remplacé. */
  readonly dernier: string | null;
  /** « vers le 12 janvier 2027 · 165 000 km » ; `null` : incalculable. */
  readonly prochain: string | null;
  /** « dans 19 jours » ; `null` sans prochain remplacement. */
  readonly quand: string | null;
  /** Il manque le compteur d'un remplacement, ou un relevé (§ 5.3). */
  readonly donneeManquante: boolean;
  /** Sa carte d'échéance ; `null` sans prochain remplacement. */
  readonly vue: DeadlineView | null;
}

/** Les plus proches devant ; sans date, à la fin. */
function parDate(a: PlainDate | undefined, b: PlainDate | undefined): number {
  if (a === undefined || b === undefined) {
    return Number(a === undefined) - Number(b === undefined);
  }

  return compare(a, b);
}

type Ligne = LigneConsommable & { readonly due: PlainDate | undefined };

function ligneConsommable(row: ConsommableRow, today: PlainDate): Ligne {
  const { donneeManquante } = etatConsommable(
    row,
    row.releves,
    today,
    row.seuil,
  );
  const dernier = [...row.remplacements]
    .sort((a, b) => compare(a.le, b.le))
    .at(-1);
  const ligne = {
    id: row.id,
    intitule: row.intitule,
    donneeManquante,
  };

  // Jamais remplacé : pas de point de départ, donc pas d'échéance.
  if (dernier === undefined) {
    return {
      ...ligne,
      dernier: null,
      prochain: null,
      quand: null,
      vue: null,
      due: undefined,
    };
  }

  const c = situerConsommable(row, today);
  let kmDernier: string | null = null;
  let kmProchain: string | null = null;

  if (row.dureeKm !== null) {
    kmDernier =
      dernier.compteur === null
        ? "km non noté"
        : `${KM.format(dernier.compteur)} km`;
    kmProchain =
      dernier.compteur === null
        ? null
        : `${KM.format(dernier.compteur + row.dureeKm)} km`;
  }

  const date =
    c && (c.estimee ? `vers le ${longDate(c.due)}` : longDate(c.due));

  return {
    ...ligne,
    dernier: [longDate(dernier.le), kmDernier].filter(Boolean).join(" · "),
    prochain: date && [date, kmProchain].filter(Boolean).join(" · "),
    quand: c && quandConsommable(c, today),
    vue: c && consommableView(c, today),
    due: c?.due,
  };
}

/** Les consommables d'une fiche, le prochain à remplacer devant. */
export function consommablesDeFiche(
  rows: readonly ConsommableRow[],
  ficheId: string,
  today: PlainDate,
): LigneConsommable[] {
  return rows
    .filter(row => row.ficheId === ficheId)
    .map(row => ligneConsommable(row, today))
    .sort(
      (a, b) =>
        parDate(a.due, b.due) || a.intitule.localeCompare(b.intitule, "fr"),
    )
    .map(({ due: _, ...ligne }) => ligne);
}
