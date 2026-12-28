/**
 * The mileage over time (SPEC § 5.3, decisions of 23/10/2026): the curve of
 * the actual readings, the kilometres of each calendar year, and their
 * scaling for a chart. Pure logic; the drawing is in `GraphiqueKilometrage`.
 * The periods and the scales also serve the weight curve (`poids.ts`).
 */
import type { Releve } from "./entretien";
import {
  addYears,
  compare,
  daysBetween,
  type PlainDate,
  plainDate,
  toISO,
} from "./plain-date";

/** The years shown; « tout » starts at the first reading. */
export type Periode = 1 | 2 | 5 | "tout";

export const PERIODES: readonly Periode[] = [1, 2, 5, "tout"];

/** Two years by default: the period of the reference pace. */
export const PERIODE_PAR_DEFAUT: Periode = 2;

/** What is dated: a counter reading, a weighing. */
export interface Datee {
  readonly le: PlainDate;
}

/** Oldest first; the order given does not matter. */
export function tries<T extends Datee>(donnees: readonly T[]): T[] {
  return [...donnees].sort((a, b) => compare(a.le, b.le));
}

/**
 * The counter on this date, interpolated between the two readings around it;
 * `null` if a reading is missing before or after.
 */
export function compteurAu(
  releves: readonly Releve[],
  date: PlainDate,
): number | null {
  const ordre = tries(releves);
  const avant = ordre.findLast(r => compare(r.le, date) <= 0);
  const apres = ordre.find(r => compare(r.le, date) >= 0);

  if (avant === undefined || apres === undefined) {
    return null;
  }

  const ecart = daysBetween(avant.le, apres.le);

  return ecart === 0
    ? avant.valeur
    : avant.valeur +
        ((apres.valeur - avant.valeur) * daysBetween(avant.le, date)) / ecart;
}

export interface KmAnnee {
  readonly annee: number;
  readonly km: number;
  /** The current year: up to the last reading only. */
  readonly enCours: boolean;
}

/**
 * The kilometres of each calendar year: from the counter on 1 January to the
 * one on the next 1 January, both interpolated. A year without a reading on
 * either side has no value. The current year goes up to the last reading.
 */
export function kmParAn(
  releves: readonly Releve[],
  aujourdhui: PlainDate,
): KmAnnee[] {
  const ordre = tries(releves);
  const premier = ordre[0];
  const dernier = ordre.at(-1);

  if (premier === undefined || dernier === undefined) {
    return [];
  }

  const annees: KmAnnee[] = [];

  for (let annee = premier.le.year; annee <= dernier.le.year; annee++) {
    const debut = compteurAu(ordre, plainDate(annee, 1, 1));
    const enCours = annee === aujourdhui.year;
    const fin = enCours
      ? dernier.valeur
      : compteurAu(ordre, plainDate(annee + 1, 1, 1));

    if (debut !== null && fin !== null) {
      annees.push({ annee, km: Math.round(fin - debut), enCours });
    }
  }

  return annees;
}

/** The first day shown: N years ago, or the first reading. */
export function debutDePeriode(
  periode: Periode,
  donnees: readonly Datee[],
  aujourdhui: PlainDate,
): PlainDate {
  if (periode !== "tout") {
    return addYears(aujourdhui, -periode);
  }

  return tries(donnees)[0]?.le ?? aujourdhui;
}

/**
 * The years to show as bars: those starting within the period (the first
 * year of a period that begins mid-year is not among them).
 */
export function anneesDeLaPeriode(
  annees: readonly KmAnnee[],
  debut: PlainDate,
): KmAnnee[] {
  const premiere =
    debut.month === 1 && debut.day === 1 ? debut.year : debut.year + 1;

  return annees.filter(a => a.annee >= premiere);
}

/** A « round » step (1, 2 or 5 × 10ⁿ) of at least `brut`. */
export function pasRond(brut: number): number {
  const puissance = 10 ** Math.floor(Math.log10(brut));

  return [1, 2, 5, 10].map(m => m * puissance).find(p => p >= brut) as number;
}

export interface Dimensions {
  readonly largeur: number;
  readonly hauteur: number;
  /**
   * Margins: on the left for the values, at the bottom for the dates, at the
   * top so that the highest tick is not cropped.
   */
  readonly gauche: number;
  readonly bas: number;
  readonly haut: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** From a date and a value to a point of the drawing. */
export interface Echelles {
  readonly x: (le: PlainDate) => number;
  readonly y: (valeur: number) => number;
}

/** The scales of a chart from `debut` to today, `etendue` high from `bas`. */
export function echelles(
  debut: PlainDate,
  aujourdhui: PlainDate,
  bas: number,
  etendue: number,
  dims: Dimensions,
): Echelles {
  const jours = Math.max(daysBetween(debut, aujourdhui), 1);
  const largeurUtile = dims.largeur - dims.gauche;
  const hauteurUtile = dims.hauteur - dims.bas - dims.haut;

  return {
    x: le => dims.gauche + (daysBetween(debut, le) / jours) * largeurUtile,
    y: valeur =>
      dims.haut + hauteurUtile - ((valeur - bas) / etendue) * hauteurUtile,
  };
}

export interface Courbe {
  readonly points: readonly (Point & Releve)[];
  readonly reperes: readonly (Point & { readonly index: number })[];
  readonly graduationsX: readonly {
    readonly x: number;
    readonly annee: number;
  }[];
  readonly graduationsY: readonly { readonly y: number; readonly km: number }[];
}

/** A mark to place: an intervention, at its date and its counter. */
export interface RepereKm {
  readonly le: PlainDate;
  readonly compteur: number;
}

/**
 * All the counter's data (household decision, 06/11/2026): the readings, and
 * the replacements noted with a counter. A day that has both keeps its
 * reading.
 */
export function serieKilometrique(
  releves: readonly Releve[],
  reperes: readonly RepereKm[],
): Releve[] {
  const parJour = new Map(
    reperes.map(r => [toISO(r.le), { le: r.le, valeur: r.compteur }]),
  );

  for (const releve of releves) {
    parJour.set(toISO(releve.le), releve);
  }

  return tries([...parJour.values()]);
}

/**
 * The scaled curve: the readings and the marks of the period, one tick per
 * 1 January and four or five steps of kilometres.
 */
export function courbe(
  releves: readonly Releve[],
  reperes: readonly RepereKm[],
  periode: Periode,
  aujourdhui: PlainDate,
  dims: Dimensions,
): Courbe {
  const debut = debutDePeriode(periode, releves, aujourdhui);
  const dans = (le: PlainDate) =>
    compare(debut, le) <= 0 && compare(le, aujourdhui) <= 0;
  const montres = tries(releves).filter(r => dans(r.le));
  const visibles = reperes
    .map((repere, index) => ({ ...repere, index }))
    .filter(repere => dans(repere.le));
  const valeurs = [
    ...montres.map(r => r.valeur),
    ...visibles.map(r => r.compteur),
  ];

  if (valeurs.length === 0) {
    return { points: [], reperes: [], graduationsX: [], graduationsY: [] };
  }

  const pas = pasRond(
    Math.max((Math.max(...valeurs) - Math.min(...valeurs)) / 4, 1000),
  );
  const bas = Math.floor(Math.min(...valeurs) / pas) * pas;
  const haut = Math.ceil(Math.max(...valeurs) / pas) * pas || pas;
  const etendue = Math.max(haut - bas, pas);
  const { x, y } = echelles(debut, aujourdhui, bas, etendue, dims);

  const graduationsX = [];

  for (let annee = debut.year + 1; annee <= aujourdhui.year; annee++) {
    graduationsX.push({ x: x(plainDate(annee, 1, 1)), annee });
  }

  const graduationsY = [];

  for (let km = bas; km <= bas + etendue; km += pas) {
    graduationsY.push({ y: y(km), km });
  }

  return {
    points: montres.map(r => ({ ...r, x: x(r.le), y: y(r.valeur) })),
    reperes: visibles.map(r => ({
      index: r.index,
      x: x(r.le),
      y: y(r.compteur),
    })),
    graduationsX,
    graduationsY,
  };
}
