/**
 * A plant's watering (decisions of 12, 13 and 14/12/2026): periods of
 * consecutive months, each with a volume (copious or light) and an interval.
 * From a 14-day interval a « Arroser » reminder is born on its own; below
 * that, one remembers. No exemption for rain.
 *
 * Pure logic: periods are read and written on a twelve-month grid, like the
 * fiche's frieze.
 */
import {
  isMonth,
  MONTHS,
  type Month,
  monthName,
  nextMonth,
} from "@/lib/domain/month";
import { type MonthMask, maskFromRange } from "@/lib/domain/month-mask";

export const VOLUMES = ["copieux", "leger"] as const;
export type Volume = (typeof VOLUMES)[number];

export const VOLUME_LABELS: Readonly<Record<Volume, string>> = {
  copieux: "Copieux",
  leger: "Léger",
};

/** A watering interval, in days or weeks. */
export interface IntervalleArrosage {
  readonly count: number;
  readonly unit: "day" | "week";
}

/** Consecutive months, wrapping the year (October → April). */
export interface PeriodeArrosage {
  readonly du: Month;
  readonly au: Month;
  readonly volume: Volume;
  readonly every: IntervalleArrosage;
}

/** At least 14 days between two waterings: the reminder is born on its own. */
export const RAPPEL_A_PARTIR_DE_JOURS = 14;

/** Offered to a new period, to be corrected. */
export const INTERVALLE_PAR_DEFAUT: Readonly<
  Record<Volume, IntervalleArrosage>
> = {
  copieux: { count: 3, unit: "day" },
  leger: { count: 3, unit: "week" },
};

/** Input bound: once a year is the rarest watering that still counts. */
const INTERVALLE_MAX_JOURS = 365;

export const joursEntre = (every: IntervalleArrosage): number =>
  every.unit === "week" ? every.count * 7 : every.count;

/** Does this period call for an « Arroser » reminder? */
export const appelleUnRappel = (periode: PeriodeArrosage): boolean =>
  joursEntre(periode.every) >= RAPPEL_A_PARTIR_DE_JOURS;

/** « tous les 3 jours », « chaque semaine »… (user-facing text, in French). */
export function rythme(every: IntervalleArrosage): string {
  if (every.count === 1) {
    return every.unit === "week" ? "chaque semaine" : "chaque jour";
  }

  return every.unit === "week"
    ? `toutes les ${every.count} semaines`
    : `tous les ${every.count} jours`;
}

/** A period's months, in order, wrapping the year. */
export function moisDePeriode(
  periode: Pick<PeriodeArrosage, "du" | "au">,
): Month[] {
  const mois: Month[] = [periode.du];

  // At most eleven steps: a period never exceeds a year, even malformed.
  for (let m = periode.du, i = 0; m !== periode.au && i < 11; i += 1) {
    m = nextMonth(m);
    mois.push(m);
  }

  return mois;
}

export const masqueDePeriode = (
  periode: Pick<PeriodeArrosage, "du" | "au">,
): MonthMask => maskFromRange(periode.du, periode.au);

/** Does a period cover the whole year? */
export const touteLAnnee = (periode: Pick<PeriodeArrosage, "du" | "au">) =>
  moisDePeriode(periode).length === 12;

const capitale = (texte: string) => texte.replace(/^./, c => c.toUpperCase());

/** « Mai → octobre », « En mai » (user-facing text, in French). */
export function libellePlage(p: Readonly<{ du: Month; au: Month }>): string {
  if (p.du === p.au) {
    return `En ${monthName(p.du)}`;
  }

  return `${capitale(monthName(p.du))} → ${monthName(p.au)}`;
}

/**
 * Runs of consecutive months with the same value, wrapping the year: January
 * and February at `V`, the rest at `null`, give two runs. Twelve identical
 * months make a single run, from January to December.
 */
export function plagesDeMois<T>(
  mois: readonly T[],
): { du: Month; au: Month; valeur: T }[] {
  const debut = mois.findIndex((v, m) => v !== mois[(m + 11) % 12]);

  if (debut === -1) {
    return [{ du: 1, au: 12, valeur: mois[0] as T }];
  }

  const plages: { du: Month; au: Month; valeur: T }[] = [];

  for (let i = 0; i < 12; i += 1) {
    const m = (debut + i) % 12;
    const valeur = mois[m] as T;
    const derniere = plages.at(-1);

    if (derniere?.valeur === valeur) {
      derniere.au = (m + 1) as Month;
    } else {
      plages.push({ du: (m + 1) as Month, au: (m + 1) as Month, valeur });
    }
  }

  return plages;
}

/** The volume watered each month (January first), or `null`: no watering. */
export function moisArroses(
  periodes: readonly PeriodeArrosage[],
): (Volume | null)[] {
  return MONTHS.map(
    mois => periodes.find(p => moisDePeriode(p).includes(mois))?.volume ?? null,
  );
}

/**
 * The periods of a twelve-month grid: each run of the same volume forms one,
 * its interval being what `intervalle` gives (the volume's default otherwise).
 */
export function periodesDeMois(
  mois: readonly (Volume | null)[],
  intervalle: (du: Month, volume: Volume) => IntervalleArrosage | undefined,
): PeriodeArrosage[] {
  return plagesDeMois(mois).flatMap(({ du, au, valeur }) =>
    valeur === null
      ? []
      : [
          {
            du,
            au,
            volume: valeur,
            every: intervalle(du, valeur) ?? INTERVALLE_PAR_DEFAUT[valeur],
          },
        ],
  );
}

/** What is wrong with these periods (in French, for the user), or `null`. */
export function problemeDePeriodes(
  periodes: readonly PeriodeArrosage[],
): string | null {
  const pris = new Set<Month>();

  for (const periode of periodes) {
    const { count } = periode.every;

    if (!isMonth(periode.du) || !isMonth(periode.au)) {
      return "Un mois d'arrosage est compris entre 1 et 12.";
    }

    if (!Number.isInteger(count) || count < 1) {
      return "Un intervalle d'arrosage est un nombre entier, 1 au moins.";
    }

    if (joursEntre(periode.every) > INTERVALLE_MAX_JOURS) {
      return "Un intervalle d'arrosage ne dépasse pas un an.";
    }

    for (const mois of moisDePeriode(periode)) {
      if (pris.has(mois)) {
        return `${capitale(monthName(mois))} est dans deux périodes d'arrosage.`;
      }

      pris.add(mois);
    }
  }

  return null;
}
