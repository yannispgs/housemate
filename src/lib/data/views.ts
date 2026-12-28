/**
 * From the database's rows to the screens' views: the inventory (fiches), the
 * home page and « À venir » (échéances). Pure logic: each échéance's state
 * comes from the domain (`occurrence.ts`), and so does its effective
 * importance (`importance.ts`).
 *
 * The home page follows SPEC § 10.1: rank 1, the critical tasks to do; rank 3,
 * the other tasks to do (due, within tolerance, late); rank 4, those under
 * notice. Rank 2 (an event under way) will come with the stays. A dormant
 * échéance is only in « À venir ».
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
  type Duration,
  nextOccurrence,
  type ScheduledRecurrence,
} from "@/lib/domain/recurrence";
import type { Reminder } from "@/lib/domain/reminders";
import { type CleSoin, SOIN_LABELS } from "@/lib/domain/soins";
import type {
  CategoryIcon,
  DeadlineView,
  Importance,
  SoinsView,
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

/** Without a category, a fiche is filed under « Sans catégorie ». */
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
  /** The occurrence dealt with, by its due date. */
  readonly occurrence: PlainDate;
  /** The real date it was done. */
  readonly faiteLe: PlainDate;
}

export interface EcheanceRow {
  readonly id: string;
  readonly titre: string;
  readonly categorie: string | null;
  /** `null`: recurrence unreadable, or of a pattern not supported yet. */
  readonly recurrence: ScheduledRecurrence | null;
  readonly toleranceJours: number;
  /** `null`: no notice set, 7 days by default (§ 10.1). */
  readonly preavisJours: number | null;
  readonly tenue: Tenure;
  readonly importance: Importance;
  /** The linked fiche, for « Voir la fiche ». */
  readonly ficheId: string | null;
  readonly ficheTitre: string | null;
  /** Already worded for the person looking: « Foyer », « Moi »… */
  readonly destinataire: string;
  /** For me, one of my groups, or the whole household (§ 6). */
  readonly pourMoi: boolean;
  /** Day of creation: no occurrence is looked for before it. */
  readonly creeLe: PlainDate;
  readonly completions: readonly CompletionRow[];
  /** The reminders added by hand; those of the importance are computed. */
  readonly rappels: readonly Reminder[];
  /**
   * My exception for push notifications (§ 6): `true` makes it notify
   * whatever the table says, `false` silences it, `null` follows the table.
   */
  readonly notifier: boolean | null;
  /**
   * A derived technical inspection (§ 5.2): « Fait » asks for its date and
   * the defects (decision of 14/12/2026). Absent: not one.
   */
  readonly controle?: boolean;
  /**
   * A pet's regular care (decision of 14/12/2026): « Fait » asks for its real
   * date. Absent: not one.
   */
  readonly soin?: CleSoin;
}

/** The levels of the database and the screen, to the domain's, and back. */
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

/** Default notice of a task whose notice nobody has set. */
export const PREAVIS_PAR_DEFAUT = 7;

export interface Situee {
  readonly row: EcheanceRow;
  readonly occurrence: CurrentOccurrence;
  readonly importance: Importance;
  readonly raised: boolean;
}

/** Before any date: the only occurrence of a single-date pattern. */
const ORIGINE = plainDate(1, 1, 1);

/**
 * The day to look for the occurrence from: the creation, or earlier if the
 * échéance has a single date which precedes it. A document entered already
 * expired, a one-off date entered late: the occurrence is past, it counts.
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
 * The kind of an échéance (§ 5.4), computed from its shape, never entered: an
 * end of warranty is derived from a purchase date (§ 5.2); a consumable is
 * maintenance (§ 5.3); a pet's care names its source; the rest, a reminder.
 */
export type SorteEcheance = "garantie" | "entretien" | "soin" | "rappel";

export function sorteEcheance(row: EcheanceRow): SorteEcheance {
  if (row.soin) {
    return "soin";
  }

  return row.recurrence?.kind === "derived" ? "garantie" : "rappel";
}

/**
 * A card's icon: first the kind (an end of warranty keeps its icon, even filed
 * under « Cuisine »), then the category; generic failing that.
 */
export function iconFor(
  categorie: string | null,
  sorte: SorteEcheance = "rappel",
): CategoryIcon {
  const c = (categorie ?? "").toLowerCase();

  if (sorte === "soin") {
    return "pet";
  }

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

/** The date, the notice under way, then what it is about: its fiche(s). */
function detail(
  s: Situee,
  today: PlainDate,
  sujets: readonly string[],
): string {
  const { row, occurrence } = s;
  const parts = [longDate(occurrence.due)];

  if (occurrence.state === "preavis") {
    const notice = row.preavisJours ?? PREAVIS_PAR_DEFAUT;
    const open = notice - daysBetween(today, occurrence.due);
    parts.push(`préavis ouvert depuis ${open} jours sur ${notice}`);
  }

  if (sujets.length > 0) {
    parts.push(sujets.join(", "));
  }

  return parts.join(" · ");
}

/** What a care's card needs; `null` when the échéance is not a pet's care. */
interface Soignee {
  readonly s: Situee;
  readonly cle: CleSoin;
  readonly every: Duration;
  readonly ficheId: string;
  readonly nom: string;
}

function soignee(s: Situee): Soignee | null {
  const { soin, recurrence, ficheId, ficheTitre, titre } = s.row;

  return soin && ficheId !== null && recurrence?.kind === "sinceCompletion"
    ? {
        s,
        cle: soin,
        every: recurrence.after,
        ficheId,
        // A fiche hidden from me has no title here: the échéance names it.
        nom: ficheTitre ?? titre,
      }
    : null;
}

function soinsView(
  every: Duration,
  animaux: readonly Soignee[],
): { readonly soins: SoinsView } {
  return {
    soins: {
      every,
      animaux: animaux.map(({ s, ficheId, nom }) => ({
        echeanceId: s.row.id,
        ficheId,
        nom,
        dernier: iso(derniereFois(s.row)),
        limite: toISO(s.occurrence.due),
      })),
    },
  };
}

function deadlineView(s: Situee, today: PlainDate): DeadlineView {
  const { row, occurrence } = s;
  const soin = soignee(s);

  return {
    id: row.id,
    title: row.titre,
    detail: detail(s, today, row.ficheTitre === null ? [] : [row.ficheTitre]),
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
    // Postponing exists only for a stay's preparations (§ 3.6).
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
    ...(soin && soinsView(soin.every, [soin])),
  };
}

/** YYYY-MM-DD, or `null`. */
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

/** The rank on the home page (§ 10.1); `null`: not on it. */
function homeRank(s: Situee): 1 | 3 | 4 | null {
  if (ACTIONNABLE.has(s.occurrence.state)) {
    return s.importance === "critique" ? 1 : 3;
  }

  return s.occurrence.state === "preavis" ? 4 : null;
}

/**
 * The occurrence « Fait » ticks today; `null` if there is none. `enAvance`:
 * even dormant — a technical inspection is often passed before its notice, and
 * noted after the fact (decision of 12/12/2026).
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
 * The occurrence « Fait » ticks directly, today; `null` if there is none.
 * Never a technical inspection nor a pet's care, which ask for their date: a
 * screen left on the old version would tick them today (14/12/2026).
 */
export function occurrenceAFaire(
  row: EcheanceRow,
  today: PlainDate,
): PlainDate | null {
  return row.controle || row.soin ? null : occurrenceACocher(row, today);
}

/**
 * The occurrence a visit or a dated gesture ticks; `null` if there is none.
 * Even dormant, if the next one is counted from this one, or if there is no
 * next one. A series on fixed dates waits for its notice: ticked a year ahead,
 * that reminder would never come.
 */
export function occurrenceDatee(
  row: EcheanceRow,
  today: PlainDate,
): PlainDate | null {
  const kind = row.recurrence?.kind;

  return occurrenceACocher(
    row,
    today,
    kind === "sinceCompletion" || kind === "once",
  );
}

/** What to tick: the échéance, and the due date the screen showed. */
export interface SoinEnvoye {
  readonly echeanceId: string;
  /** YYYY-MM-DD. */
  readonly limite: string;
}

/**
 * What a gesture done on `le` ticks among `rows` (decision of 14/12/2026): each
 * at the occurrence the screen showed (`occurrenceDatee`). If one of
 * them changed meanwhile, nothing: better to record nothing than to tick the
 * next one, which would shift the whole series.
 */
export function vuesACocher(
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
    const occurrence = row && occurrenceDatee(row, today);

    return occurrence && toISO(occurrence) === limite
      ? [{ id: echeanceId, occurrence }]
      : [];
  });

  return soins.length < envoyes.length
    ? { erreur: "Une échéance a changé entre-temps : recharge la page." }
    : { soins };
}

/** The same, from the home page's « Fait »: a pet's followed care only. */
export function soinsACocher(
  rows: readonly EcheanceRow[],
  envoyes: readonly SoinEnvoye[],
  le: PlainDate,
  today: PlainDate,
): ReturnType<typeof vuesACocher> {
  return vuesACocher(
    rows.filter(row => row.soin !== undefined),
    envoyes,
    le,
    today,
  );
}

/**
 * What « Fait » on a technical inspection ticks (decision of 14/12/2026): the
 * occurrence the screen showed (`limite`), passed on `le`. If it changed —
 * noted meanwhile on another screen —, nothing: better to record nothing than
 * to tick the next one, which would shift the whole series.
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

/** The real date it was last done; `null`: never. */
export function derniereFois(row: EcheanceRow): PlainDate | null {
  return (
    row.completions
      .map(c => c.faiteLe)
      .sort(compare)
      .at(-1) ?? null
  );
}

/**
 * The échéances an intervention ticks, each at the occurrence the form showed
 * (§ 5.3). `null` if one of them no longer can be: it is not part of the
 * fiche's maintenance (`entretien`), or its occurrence changed — ticked
 * elsewhere meanwhile. Better to record nothing than to tick the next one,
 * which would shift the whole series. Only a technical inspection
 * (`controles`) keeps its note, the defects found.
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
/* Consumables of the maintenance plan (§ 5.3)                              */
/* ------------------------------------------------------------------------ */

export interface ConsommableSitue {
  readonly row: ConsommableRow;
  readonly due: PlainDate;
  readonly state: OccurrenceState;
  readonly importance: Importance;
  readonly raised: boolean;
  /** The date comes from the counter: it is an estimate. */
  readonly estimee: boolean;
  /** The estimated counter, to the nearest hundred; `null` without a reading. */
  readonly estimation: number | null;
  /**
   * The kilometres left before the limit, to the nearest hundred (negative
   * beyond); `null` without a counter limit or a reading.
   */
  readonly kmRestants: number | null;
}

/**
 * A consumable as an échéance « since the last time »: it opens at its
 * object's threshold (7.5 % of its lifetime by default), stays due as long as
 * no replacement is noted, and rises with its tenure — a firm one up to
 * critical, a flexible one never (§ 5.3). `null` without a computable date.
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
    // The notice opens in the unit of the term: kilometres or duration.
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
 * « dans 15 jours / 800 km »: on the counter, the first of the two terms is
 * enough, the (estimated) date as well as the kilometres.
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
    // « Fait » first asks for the date and the counter (§ 5.3).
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

/** A consumable's rank on the home page (§ 10.1); `null`: not on it. */
function rangConsommable(c: ConsommableSitue): 1 | 3 | 4 | null {
  if (c.state === "due" || c.state === "retard") {
    return c.importance === "critique" ? 1 : 3;
  }

  return c.state === "preavis" ? 4 : null;
}

/* ------------------------------------------------------------------------ */
/* Home page and « À venir »                                                */
/* ------------------------------------------------------------------------ */

interface Rangee {
  readonly rang: 1 | 3 | 4;
  readonly importance: Importance;
  readonly due: PlainDate;
  readonly vue: () => DeadlineView;
}

interface Affichee {
  readonly s: Situee;
  readonly rang: 1 | 3 | 4;
}

/** Past the same due date, how pressing each state is. */
const GRAVITE: Readonly<Record<OccurrenceState, number>> = {
  retard: 0,
  due: 1,
  tolerance: 2,
  preavis: 3,
  dormante: 4,
};

/** The most pressing first, among échéances due the same day. */
function parPression(a: Affichee, b: Affichee): number {
  return (
    a.rang - b.rang ||
    IMPORTANCE_RANK[a.s.importance] - IMPORTANCE_RANK[b.s.importance] ||
    GRAVITE[a.s.occurrence.state] - GRAVITE[b.s.occurrence.state] ||
    Number(b.s.row.tenue === "ferme") - Number(a.s.row.tenue === "ferme")
  );
}

/**
 * The same care due the same day for several animals (decision of
 * 14/12/2026): one card, which looks like the most pressing of them. Its id
 * is NOT an échéance's: the échéances to tick are in `soins`.
 */
function groupeView(
  id: string,
  tete: Situee,
  animaux: readonly Soignee[],
  { cle, every }: Pick<Soignee, "cle" | "every">,
  today: PlainDate,
): DeadlineView {
  return {
    ...deadlineView(tete, today),
    id,
    title: SOIN_LABELS[cle],
    detail: detail(
      tete,
      today,
      animaux.map(a => a.nom),
    ),
    history: animaux
      .flatMap(({ s, nom }) =>
        s.row.completions.map(({ faiteLe }) => ({ faiteLe, nom })),
      )
      .sort((a, b) => compare(b.faiteLe, a.faiteLe))
      .slice(0, 3)
      .map(c => ({ date: shortDate(c.faiteLe), text: c.nom })),
    // Each animal has its own fiche, linked by name on the card.
    ficheId: null,
    ...soinsView(every, animaux),
  };
}

/**
 * The échéances of the home page. The same care, due the same day, at the
 * same interval and for the same person, makes a single line.
 */
function rangeesEcheances(
  rows: readonly EcheanceRow[],
  today: PlainDate,
): Rangee[] {
  const groupes = new Map<string, Affichee[]>();
  const parId = new Map<string, number>();

  for (const row of rows) {
    const s = situer(row, today);
    const rang = s && homeRank(s);

    if (!s || !rang) {
      continue;
    }

    const soin = soignee(s);
    const cle = soin ? `${idGroupe(soin)}${precision(soin)}` : row.id;
    const groupe = groupes.get(cle);

    if (groupe) {
      groupe.push({ s, rang });

      continue;
    }

    groupes.set(cle, [{ s, rang }]);

    if (soin) {
      const id = idGroupe(soin);
      parId.set(id, (parId.get(id) ?? 0) + 1);
    }
  }

  return [...groupes.values()].map(groupe => {
    groupe.sort(parPression);
    const animaux = groupe
      .flatMap(({ s }) => soignee(s) ?? [])
      .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
    const [{ s, rang }] = groupe as [Affichee];
    const [premier] = animaux;

    return {
      rang,
      importance: s.importance,
      due: s.occurrence.due,
      vue: () => {
        if (premier === undefined || animaux.length === 1) {
          return deadlineView(s, today);
        }

        const id = idGroupe(premier);
        // Another card for this care that day: the id says what differs.
        const unique = parId.get(id) === 1 ? id : `${id}${precision(premier)}`;

        return groupeView(unique, s, animaux, premier, today);
      },
    };
  });
}

const idGroupe = ({ cle, s }: Soignee) =>
  `soin-${cle}-${toISO(s.occurrence.due)}`;

const precision = ({ every, s }: Soignee) =>
  `-${every.count}-${every.unit}-${s.row.destinataire}`;

/**
 * The home page: ranks 1, 3 and 4, then the most pressing first. Consumables
 * take their place in it like firm échéances.
 */
export function homeDeadlines(
  rows: readonly EcheanceRow[],
  today: PlainDate,
  consommables: readonly ConsommableRow[] = [],
): DeadlineView[] {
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

  return [...rangeesEcheances(rows, today), ...remplacements]
    .sort(
      (a, b) =>
        a.rang - b.rang ||
        // Under notice, the critical one comes first in its rank.
        IMPORTANCE_RANK[a.importance] - IMPORTANCE_RANK[b.importance] ||
        compare(a.due, b.due),
    )
    .map(r => r.vue());
}

/** « À venir »: every échéance with an occurrence, every dated consumable. */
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
 * What an empty home page says: the next échéance, and when it will appear
 * (« quand son préavis s'ouvrira »). `null` if there is nothing.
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
 * The digest's week, Monday to Sunday: tomorrow's, like the screen's subtitle
 * (`recapWeek`). On Sunday, it is therefore the following one.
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
 * The digest (design handoff, § C). « Ce qui vient »: the occurrences of the
 * digest's week, and those already to do that linger. « Fait »: the last seven
 * days. « Pour mémoire » échéances never appear in it (§ 6).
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
 * What the desktop header says of the household: « Foyer · Dulong » for one
 * named « Foyer Dulong » or « Dulong ». Empty without a name.
 */
export function libelleFoyer(nom: string | null): string {
  const brut = (nom ?? "").trim();
  const sansFoyer = brut.replace(/^foyer(?=\s|$)/i, "").trim();
  // « de », « des », « du », « d' » are only dropped after « Foyer ».
  const reste =
    sansFoyer === brut ? brut : sansFoyer.replace(/^(?:d(?:es?|u)\s+|d')/i, "");

  if (reste === "") {
    return "";
  }

  return `Foyer · ${reste.charAt(0).toUpperCase()}${reste.slice(1)}`;
}

/* ------------------------------------------------------------------------ */
/* The fiche: its échéances and its consumables                             */
/* ------------------------------------------------------------------------ */

/** An échéance linked to a fiche; a tap opens its card in a modal. */
export interface EcheanceDeFiche {
  readonly id: string;
  readonly titre: string;
  /** « dans 19 jours », « depuis 2 jours »; `null` without an occurrence. */
  readonly quand: string | null;
  /** Its card; `null` without an occurrence (nothing more to show). */
  readonly vue: DeadlineView | null;
}

/** A fiche's échéances, from the nearest to the furthest. */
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

/** A consumable of the log: its last and its next replacement. */
export interface LigneConsommable {
  readonly id: string;
  readonly intitule: string;
  /** « 3 mars 2022 · 45 000 km »; `null`: never replaced. */
  readonly dernier: string | null;
  /** « vers le 12 janvier 2027 · 165 000 km »; `null`: not computable. */
  readonly prochain: string | null;
  /** « dans 19 jours »; `null` without a next replacement. */
  readonly quand: string | null;
  /** A replacement's counter, or a reading, is missing (§ 5.3). */
  readonly donneeManquante: boolean;
  /** Its card; `null` without a next replacement. */
  readonly vue: DeadlineView | null;
}

/** The nearest first; without a date, last. */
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

  // Never replaced: no starting point, hence no échéance.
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

/** A fiche's consumables, the next one to replace first. */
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
