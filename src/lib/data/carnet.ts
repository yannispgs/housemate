/**
 * A fiche's log (SPEC § 5.3, decisions of 23/10/2026): what was done, from
 * most recent to oldest. An intervention groups what was done the same day,
 * at the same counter, with its cost; a replacement or a done échéance
 * entered alone forms a one-line entry. A pet's health log is the same one:
 * its visits are interventions (decision of 14/12/2026).
 */

export interface EntreeCarnet {
  /**
   * A consumable replaced, a linked échéance done, or a free line. « vide »:
   * a pet's visit that has no line left (its care was cancelled since), kept
   * for its cost and its note.
   */
  readonly genre: "remplacement" | "echeance" | "libre" | "vide";
  readonly libelle: string;
  /** YYYY-MM-DD: the real date of the gesture. */
  readonly le: string;
  /** The counter that day, if it was noted. */
  readonly compteur: number | null;
  /** The intervention that groups it; `null`: entered alone. */
  readonly intervention: string | null;
  /** Its intervention's cost, in euros. */
  readonly cout: number | null;
  /** The defects noted at a technical inspection; `null` otherwise. */
  readonly note: string | null;
  /** The note of its whole intervention: what the vet said. */
  readonly remarque: string | null;
}

export interface Carnet {
  /**
   * True if the fiche has maintenance: a plan, linked maintenance
   * échéances, or already an intervention.
   */
  readonly entretien: boolean;
  /** Its open maintenance échéances: those an intervention ticks. */
  readonly echeances: readonly string[];
  /**
   * Among them, its technical inspections: they alone are noted at a past
   * date, with their defects (decision of 12/12/2026).
   */
  readonly controles: readonly string[];
  /**
   * A pet's open care (decision of 14/12/2026): those a visit ticks, apart
   * from the maintenance échéances.
   */
  readonly soins: readonly string[];
  readonly entrees: readonly EntreeCarnet[];
}

const DATE = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const NOMBRE = new Intl.NumberFormat("fr-FR");

const EUROS = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
});
const EUROS_RONDS = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});

/** « 320 € », « 89,90 € »: the cents only if there are any. */
export function euros(montant: number): string {
  return (Number.isInteger(montant) ? EUROS_RONDS : EUROS).format(montant);
}

/**
 * « 3 mars 2026 · 45 000 km · 320 € »: the date, then the counter and the
 * cost if they are known.
 */
export function enteteEntree({
  le,
  compteur,
  cout = null,
}: Pick<EntreeCarnet, "le" | "compteur"> & {
  readonly cout?: number | null;
}): string {
  return [
    DATE.format(new Date(`${le}T00:00:00Z`)),
    compteur === null ? null : `${NOMBRE.format(compteur)} km`,
    cout === null ? null : euros(cout),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** A log entry: an intervention, or a line entered alone. */
export interface InterventionCarnet {
  readonly cle: string;
  readonly le: string;
  readonly compteur: number | null;
  readonly cout: number | null;
  /** The note of the whole intervention. */
  readonly remarque: string | null;
  readonly lignes: readonly LigneIntervention[];
}

export interface LigneIntervention
  extends Pick<EntreeCarnet, "genre" | "libelle" | "note"> {
  /** Unique within its intervention, even if two lines share a title. */
  readonly cle: string;
}

/**
 * The log by intervention (§ 5.3): the lines of one intervention together,
 * in the place of the first; a line entered alone stays alone.
 */
export function interventionsDuCarnet(
  entrees: readonly EntreeCarnet[],
): InterventionCarnet[] {
  const groupes = new Map<string, InterventionCarnet>();

  entrees.forEach((entree, index) => {
    const cle = entree.intervention ?? `seule-${index}`;
    const groupe = groupes.get(cle);
    const base = `${entree.genre} ${entree.libelle}`;
    const memes = (groupe?.lignes ?? []).filter(
      l => `${l.genre} ${l.libelle}` === base,
    ).length;

    groupes.set(cle, {
      cle,
      le: entree.le,
      compteur: entree.compteur,
      cout: entree.cout,
      remarque: entree.remarque,
      lignes:
        entree.genre === "vide"
          ? []
          : [
              ...(groupe?.lignes ?? []),
              {
                genre: entree.genre,
                libelle: entree.libelle,
                note: entree.note,
                cle: memes === 0 ? base : `${base} ${memes + 1}`,
              },
            ],
    });
  });

  return [...groupes.values()];
}

/**
 * At the top of the log (§ 5.3): the total of the current year and of the
 * previous one. Empty while no intervention has a cost.
 */
export function depensesDuCarnet(
  interventions: readonly InterventionCarnet[],
  annee: number,
): { readonly annee: number; readonly total: number }[] {
  // In cents: 100.10 + 99.90 must make exactly 200.
  const totaux = [annee, annee - 1].map(a => ({
    annee: a,
    centimes: interventions
      .filter(i => i.le.startsWith(`${a}-`))
      .reduce((total, i) => total + Math.round((i.cout ?? 0) * 100), 0),
  }));

  // Nothing over these two years: « 0 € en 2026, 0 € en 2025 » says nothing.
  if (totaux.every(t => t.centimes === 0)) {
    return [];
  }

  return totaux.map(t => ({ annee: t.annee, total: t.centimes / 100 }));
}

/** The anchor of a date in the log, to lead there from the chart. */
export function ancreCarnet(le: string): string {
  return `carnet-${le}`;
}

export interface RepereCarnet {
  readonly le: string;
  readonly compteur: number;
  readonly libelles: readonly string[];
}

/**
 * The marks of the mileage chart: the entries noted with a counter, grouped
 * by day and by counter (what was done together). Every entry with a counter
 * gives a point of the curve; only replacements give a lane — an échéance
 * done at the garage is not a consumable.
 */
export function reperesDuCarnet(
  entrees: readonly EntreeCarnet[],
): RepereCarnet[] {
  const groupes = new Map<string, RepereCarnet>();

  for (const { genre, le, compteur, libelle } of entrees) {
    if (compteur !== null) {
      const cle = `${le} ${compteur}`;
      const libelles = groupes.get(cle)?.libelles ?? [];
      groupes.set(cle, {
        le,
        compteur,
        libelles: genre === "remplacement" ? [...libelles, libelle] : libelles,
      });
    }
  }

  return [...groupes.values()];
}

/** The consumables of the marks, each once, in alphabetical order. */
export function consommablesDesReperes(
  reperes: readonly RepereCarnet[],
): string[] {
  return [...new Set(reperes.flatMap(r => r.libelles))].sort((a, b) =>
    a.localeCompare(b, "fr"),
  );
}

/** A lane of the mileage chart: a consumable and its changes. */
export interface Couloir {
  readonly consommable: string;
  /** The indexes, in the marks, of the interventions where it was changed. */
  readonly indices: readonly number[];
  /** The counter at the last change. */
  readonly dernier: number;
  /** The kilometres between two changes, on average; null if there is only one. */
  readonly intervalleMoyen: number | null;
}

/**
 * One lane per consumable (household decision, 19/11/2026): under the curve,
 * each consumable has its line, recognised by its place and not by a colour,
 * which holds whatever their number.
 */
export function couloirsDuCarnet(reperes: readonly RepereCarnet[]): Couloir[] {
  return consommablesDesReperes(reperes).map(consommable => {
    const changes = reperes.flatMap((r, index) =>
      r.libelles.includes(consommable) ? [{ index, compteur: r.compteur }] : [],
    );
    const compteurs = changes.map(c => c.compteur);
    const dernier = Math.max(...compteurs);
    const premier = Math.min(...compteurs);

    return {
      consommable,
      indices: changes.map(c => c.index),
      dernier,
      intervalleMoyen:
        changes.length > 1
          ? Math.round((dernier - premier) / (changes.length - 1))
          : null,
    };
  });
}
