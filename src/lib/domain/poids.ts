/**
 * A pet's weight over time: the dated weighings, the difference between the
 * last two, and the curve scaled for a chart. Pure logic, in whole grams; the
 * drawing is in `PoidsFiche`. The periods and the scales are the mileage's
 * (`kilometrage.ts`); the ticks are not: a rabbit varies by a hundred grams,
 * and a pet followed for a month needs more than years under the axis.
 */
import {
  type Dimensions,
  debutDePeriode,
  echelles,
  type Periode,
  type Point,
  pasRond,
  tries,
} from "./kilometrage";
import {
  addDays,
  addMonths,
  compare,
  daysBetween,
  type PlainDate,
  plainDate,
} from "./plain-date";

export interface Pesee {
  readonly le: PlainDate;
  readonly grammes: number;
}

const KILOS = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 });

/** The number alone, for an axis: « 2,35 ». */
export function nombreDeKilos(grammes: number): string {
  return KILOS.format(grammes / 1000);
}

/** « 2,35 kg », without a line break before « kg ». */
export function enKilos(grammes: number): string {
  return `${nombreDeKilos(grammes)}\u00a0kg`;
}

/** A difference, always signed: « +0,15 kg », « −0,15 kg », « stable ». */
export function ecartEnKilos(grammes: number): string {
  if (grammes === 0) {
    return "stable";
  }

  // A real minus sign, as for the temperatures.
  return `${grammes > 0 ? "+" : "−"}${enKilos(Math.abs(grammes))}`;
}

export interface PeseeComparee extends Pesee {
  /** The difference with the previous weighing; `null` for the first one. */
  readonly ecart: number | null;
}

/**
 * The weighings, most recent first, each with its difference with the one
 * before. The first of the list tells the last weight and how it changed.
 */
export function peseesComparees(pesees: readonly Pesee[]): PeseeComparee[] {
  return tries(pesees)
    .map((pesee, index, ordre) => {
      const precedente = ordre[index - 1];

      return {
        ...pesee,
        ecart:
          precedente === undefined ? null : pesee.grammes - precedente.grammes,
      };
    })
    .reverse();
}

/** Five time ticks at most: beyond, « 12 déc. » overlaps on a phone. */
const GRADUATIONS_MAX = 5;

/** Below this span, the ticks are days; above, months then years. */
const JOURS_MAX = 62;

const MOIS = new Intl.DateTimeFormat("fr-FR", {
  month: "short",
  timeZone: "UTC",
});
const JOUR = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

function ecrire(format: Intl.DateTimeFormat, le: PlainDate): string {
  return format.format(new Date(Date.UTC(le.year, le.month - 1, le.day)));
}

export interface GraduationTemps {
  readonly le: PlainDate;
  /** « 12 déc. », « avr. », or the year on 1 January. */
  readonly libelle: string;
}

/** A few days or weeks: ticks counted back from today. */
function graduationsJours(
  jours: number,
  aujourdhui: PlainDate,
): GraduationTemps[] {
  const pas = [1, 2, 3, 7, 14].find(
    p => p >= jours / GRADUATIONS_MAX,
  ) as number;
  const nombre = Math.max(Math.ceil(jours / pas), 1);

  return Array.from({ length: nombre }, (_, index) => {
    const le = addDays(aujourdhui, (index + 1 - nombre) * pas);

    return { le, libelle: ecrire(JOUR, le) };
  });
}

/** Months or years: ticks on the 1st, aligned with January. */
function graduationsMois(
  debut: PlainDate,
  aujourdhui: PlainDate,
): GraduationTemps[] {
  const mois =
    (aujourdhui.year - debut.year) * 12 +
    (aujourdhui.month - debut.month) +
    (aujourdhui.day > debut.day ? 1 : 0);
  const pas =
    [1, 2, 3, 6].find(p => p >= mois / GRADUATIONS_MAX) ??
    12 * pasRond(Math.max(mois / 12 / GRADUATIONS_MAX, 1));
  // Counted from year 0, so that a step of 24 falls on even years.
  const rang = debut.year * 12 + debut.month - 1;
  const graduations: GraduationTemps[] = [];

  for (
    let le = addMonths(
      plainDate(debut.year, debut.month, 1),
      pas - (rang % pas),
    );
    compare(le, aujourdhui) <= 0;
    le = addMonths(le, pas)
  ) {
    graduations.push({
      le,
      libelle: le.month === 1 ? String(le.year) : ecrire(MOIS, le),
    });
  }

  return graduations;
}

/** At most five legible time ticks, whatever the span, a single day included. */
export function graduationsTemps(
  debut: PlainDate,
  aujourdhui: PlainDate,
): GraduationTemps[] {
  const jours = daysBetween(debut, aujourdhui);

  return jours <= JOURS_MAX
    ? graduationsJours(jours, aujourdhui)
    : graduationsMois(debut, aujourdhui);
}

/**
 * The grams covered by the axis, by round steps. The step is at least a
 * fortieth of the weight: a normal variation must not look like a fall. A
 * steady weight keeps a step above and below, rather than lie on the edge.
 */
function axeDuPoids(grammes: readonly number[]): {
  readonly bas: number;
  readonly haut: number;
  readonly pas: number;
} {
  const min = Math.min(...grammes);
  const max = Math.max(...grammes);
  const pas = pasRond(Math.max((max - min) / 4, max / 40, 1));
  const bas = Math.floor(min / pas) * pas;
  const haut = Math.ceil(max / pas) * pas;

  return haut - bas < 2 * pas
    ? { bas: Math.max(bas - pas, 0), haut: haut + pas, pas }
    : { bas, haut, pas };
}

export interface CourbePoids {
  readonly points: readonly (Point & Pesee)[];
  readonly graduationsX: readonly (GraduationTemps & { readonly x: number })[];
  readonly graduationsY: readonly {
    readonly y: number;
    readonly grammes: number;
  }[];
}

/** The weighings of the period, scaled; all empty if it has none. */
export function courbePoids(
  pesees: readonly Pesee[],
  periode: Periode,
  aujourdhui: PlainDate,
  dims: Dimensions,
): CourbePoids {
  const debut = debutDePeriode(periode, pesees, aujourdhui);
  const montrees = tries(pesees).filter(
    p => compare(debut, p.le) <= 0 && compare(p.le, aujourdhui) <= 0,
  );

  if (montrees.length === 0) {
    return { points: [], graduationsX: [], graduationsY: [] };
  }

  const { bas, haut, pas } = axeDuPoids(montrees.map(p => p.grammes));
  const { x, y } = echelles(debut, aujourdhui, bas, haut - bas, dims);
  const graduationsY = [];

  for (let grammes = bas; grammes <= haut; grammes += pas) {
    graduationsY.push({ y: y(grammes), grammes });
  }

  return {
    points: montrees.map(p => ({ ...p, x: x(p.le), y: y(p.grammes) })),
    graduationsX: graduationsTemps(debut, aujourdhui).map(g => ({
      ...g,
      x: x(g.le),
    })),
    graduationsY,
  };
}
