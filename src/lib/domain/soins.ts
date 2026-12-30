/**
 * A pet's regular care (decisions of 14/12/2026): what each species is
 * offered, and when the next one falls. Nothing is followed without being
 * ticked; the intervals are starting points, editable. Pure logic.
 */
import { compare, daysBetween, type PlainDate } from "./plain-date";
import { addDuration, type Duration } from "./recurrence";

export const ESPECES = ["Lapin", "Chat", "Chien", "Autre"] as const;
export type Espece = (typeof ESPECES)[number];

export const CLES_SOIN = [
  "vaccin",
  "griffes",
  "vermifuge",
  "antiparasitaire",
] as const;
export type CleSoin = (typeof CLES_SOIN)[number];

/** A care followed on a fiche, kept in its « Soins suivis » attribute. */
export interface SoinSuivi {
  readonly cle: CleSoin;
  readonly every: Duration;
  /** YYYY-MM-DD: the date due while it has never been noted. */
  readonly premier: string;
}

/** A care's short name, the one its échéance carries. */
export const SOIN_LABELS: Readonly<Record<CleSoin, string>> = {
  vaccin: "Vaccin",
  griffes: "Griffes",
  vermifuge: "Vermifuge",
  antiparasitaire: "Antiparasitaire",
};

/** What a species is offered: the interval, and what to know about it. */
export interface ModeleSoin {
  readonly cle: CleSoin;
  readonly every: Duration;
  readonly detail: string;
}

const CARNIVORE: readonly ModeleSoin[] = [
  {
    cle: "vaccin",
    every: { count: 1, unit: "year" },
    detail: "Rappel annuel chez le vétérinaire.",
  },
  {
    cle: "vermifuge",
    every: { count: 3, unit: "month" },
    detail: "Rythme à confirmer avec le vétérinaire.",
  },
  {
    cle: "antiparasitaire",
    every: { count: 1, unit: "month" },
    detail: "Puces et tiques ; la durée dépend du produit.",
  },
];

export const SOINS_PAR_ESPECE: Readonly<Record<Espece, readonly ModeleSoin[]>> =
  {
    Lapin: [
      {
        cle: "vaccin",
        every: { count: 1, unit: "year" },
        detail: "Myxomatose et VHD, chez le vétérinaire.",
      },
      {
        cle: "griffes",
        every: { count: 6, unit: "week" },
        detail: "À couper dès qu'elles dépassent du poil.",
      },
      {
        cle: "vermifuge",
        every: { count: 6, unit: "month" },
        detail: "Rythme à confirmer avec le vétérinaire.",
      },
    ],
    Chat: CARNIVORE,
    Chien: CARNIVORE,
    Autre: [],
  };

/** The care offered to a species, as entered; none while it is unknown. */
export function soinsProposes(espece: string | null): readonly ModeleSoin[] {
  const connue = ESPECES.find(e => e === espece);

  return connue === undefined ? [] : SOINS_PAR_ESPECE[connue];
}

/** A care's notice, in days: an appointment to make, a product to buy. */
const PREAVIS_JOURS: Readonly<Record<CleSoin, number>> = {
  vaccin: 30,
  griffes: 3,
  vermifuge: 7,
  antiparasitaire: 3,
};

const JOURS_PAR_UNITE: Readonly<Record<Duration["unit"], number>> = {
  day: 1,
  week: 7,
  month: 30,
  year: 365,
};

/** Half an interval, in whole days. */
const moitie = ({ count, unit }: Duration) =>
  Math.floor((count * JOURS_PAR_UNITE[unit]) / 2);

/**
 * A care's notice at this interval: its own, but never more than half the
 * interval. Beyond, a care repeated every three weeks would warn again on the
 * very day it was done.
 */
export function preavisSoin(cle: CleSoin, every: Duration): number {
  return Math.min(PREAVIS_JOURS[cle], moitie(every));
}

/**
 * The notice of a care already followed, once its interval is `every`: it
 * follows the interval, unless it was chosen by hand on the échéance the care
 * took over. That one is kept, within half the interval.
 */
export function preavisSoinSuivi(
  cle: CleSoin,
  every: Duration,
  avant: {
    /** The interval until now; `null`: not counted from the last time. */
    readonly every: Duration | null;
    readonly jours: number | null;
  },
): number {
  const automatique =
    avant.jours === null ||
    avant.jours === PREAVIS_JOURS[cle] ||
    (avant.every !== null && avant.jours === preavisSoin(cle, avant.every));

  return automatique
    ? preavisSoin(cle, every)
    : Math.min(avant.jours, moitie(every));
}

const RYTHMES: Readonly<
  Record<Duration["unit"], readonly [un: string, plusieurs: string]>
> = {
  day: ["chaque jour", "tous les N jours"],
  week: ["chaque semaine", "toutes les N semaines"],
  month: ["chaque mois", "tous les N mois"],
  year: ["chaque année", "tous les N ans"],
};

/** « chaque année », « toutes les 6 semaines ». */
export function rythmeSoin(every: Duration): string {
  const [un, plusieurs] = RYTHMES[every.unit];

  return every.count === 1 ? un : plusieurs.replace("N", String(every.count));
}

const PREFIXE = "Soin ";

/** The source an échéance names, by which its fiche finds it again. */
export const sourceSoin = (cle: CleSoin) => `${PREFIXE}${cle}`;

/** The care an échéance follows, from its source; `null` if it is not one. */
export function soinDeSource(source: string | null): CleSoin | null {
  return CLES_SOIN.find(cle => sourceSoin(cle) === source) ?? null;
}

/**
 * The next care, if this one is noted on `le`: counted from the most recent of
 * the two, because an older care entered after the fact does not push the
 * next one back.
 */
export function prochainSoin(
  every: Duration,
  le: PlainDate,
  dernier: PlainDate | null,
): PlainDate {
  const base = dernier !== null && compare(dernier, le) > 0 ? dernier : le;

  return addDuration(base, every, 1);
}

/** Below a week, a gap says nothing, however short the interval. */
const ECART_MINIMAL_JOURS = 7;

/**
 * True if a care noted on `le` is more than half an interval away from the
 * due date it ticks: most often the wrong year, or today's date left on an
 * older care. Six months for a yearly vaccine, three weeks for claws trimmed
 * every six weeks. Worth a second look, never blocking.
 */
export function soinEloigne(
  every: Duration,
  le: PlainDate,
  limite: PlainDate,
): boolean {
  const intervalle = daysBetween(limite, addDuration(limite, every, 1));

  return (
    Math.abs(daysBetween(limite, le)) >
    Math.max(intervalle / 2, ECART_MINIMAL_JOURS)
  );
}
