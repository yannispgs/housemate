/**
 * A pet's followed care (decisions of 14/12/2026): how it is kept in the
 * fiche's « Soins suivis » attribute, read from the form, and which échéance
 * carries it. An échéance entered by hand for the same care is taken over
 * rather than doubled. Pure logic, shared by the form (which announces the
 * outcome) and the server (which decides it).
 */
import { z } from "zod";
import { type Attribut, lire, type Resultat } from "@/lib/data/saisie";
import { type CompletionRow, debutRecherche } from "@/lib/data/views";
import { currentOccurrence } from "@/lib/domain/occurrence";
import {
  compare,
  fromISO,
  type PlainDate,
  toISO,
} from "@/lib/domain/plain-date";
import {
  addDuration,
  type Duration,
  type ScheduledRecurrence,
} from "@/lib/domain/recurrence";
import {
  CLES_SOIN,
  type CleSoin,
  ESPECES,
  type Espece,
  type SoinSuivi,
  soinDeSource,
  soinsProposes,
} from "@/lib/domain/soins";
import type { Tenure } from "@/lib/ui/deadline";

export const LIBELLE_ESPECE = "Espèce";
/** A pet's birth; a person's is « Date de naissance ». */
export const LIBELLE_NAISSANCE_ANIMAL = "Naissance";
export const LIBELLE_SOINS = "Soins suivis";

/** The labels that the fiche's « Soins réguliers » section holds itself. */
export const LIBELLES_SUIVI: readonly string[] = [LIBELLE_SOINS];

/* ------------------------------------------------------------------------ */
/* The attributes                                                           */
/* ------------------------------------------------------------------------ */

/** A pet's species; `null` if it is missing or not one we know. */
export function especeDe(attributs: readonly Attribut[]): Espece | null {
  const attribut = attributs.find(a => a.libelle === LIBELLE_ESPECE);

  return ESPECES.find(e => e === attribut?.valeur) ?? null;
}

/** The care followed on a fiche; none if it has none. */
export function soinsDe(attributs: readonly Attribut[]): readonly SoinSuivi[] {
  const attribut = attributs.find(a => a.libelle === LIBELLE_SOINS);

  return attribut?.type === "soins" ? attribut.valeur : [];
}

/** The attributes with this followed care; no care, no attribute. */
export function avecSoins(
  attributs: readonly Attribut[],
  soins: readonly SoinSuivi[],
): Attribut[] {
  const autres = attributs.filter(a => a.libelle !== LIBELLE_SOINS);

  return soins.length === 0
    ? autres
    : [...autres, { libelle: LIBELLE_SOINS, type: "soins", valeur: soins }];
}

/* ------------------------------------------------------------------------ */
/* The form                                                                 */
/* ------------------------------------------------------------------------ */

/** The units a care's interval is entered in. */
export const UNITES_SOIN = ["week", "month", "year"] as const;

/** A care ticked in the form. */
export interface SoinSaisi {
  readonly cle: CleSoin;
  readonly every: Duration;
  /** YYYY-MM-DD: the last time, if it was typed. */
  readonly dernier: string | null;
}

const INTERVALLE = "Un nombre entier entre 1 et 99.";

const intervalle = z.coerce
  .number({ error: INTERVALLE })
  .int(INTERVALLE)
  .min(1, INTERVALLE)
  .max(99, INTERVALLE);

const uniteSoin = z.enum(UNITES_SOIN, { error: "Unité inconnue." });

const dernierSoin = (today: PlainDate) =>
  z
    .union([z.iso.date({ error: "Date invalide." }), z.literal("")], {
      error: "Date invalide.",
    })
    .optional()
    .transform(v => v || null)
    .refine(v => v === null || compare(fromISO(v), today) <= 0, {
      error: "La date ne peut pas être dans le futur.",
    });

const COCHE = "on";

/**
 * The care form: for each care, `<cle>Suivi` (ticked), `<cle>Nombre`,
 * `<cle>Unite` and `<cle>Dernier`. What is not ticked is not read. A ticked
 * care that the species is not offered is refused.
 */
export function lireSoins(
  espece: Espece | null,
  champs: Readonly<Record<string, unknown>>,
  today: PlainDate,
): Resultat<SoinSaisi[]> {
  const coches = CLES_SOIN.filter(cle => champs[`${cle}Suivi`] === COCHE);
  const proposes = new Set(soinsProposes(espece).map(s => s.cle));
  const forme: Record<string, z.ZodType> = {};

  for (const cle of coches) {
    forme[`${cle}Suivi`] = z.string().refine(() => proposes.has(cle), {
      error: "Ce soin n'est pas proposé pour cette espèce.",
    });
    forme[`${cle}Nombre`] = intervalle;
    forme[`${cle}Unite`] = uniteSoin;
    forme[`${cle}Dernier`] = dernierSoin(today);
  }

  const lu = lire(z.object(forme), champs);

  if (!lu.ok) {
    return lu;
  }

  const valeurs = lu.valeur as Record<string, unknown>;

  return {
    ok: true,
    valeur: coches.map(cle => ({
      cle,
      every: {
        count: valeurs[`${cle}Nombre`] as number,
        unit: valeurs[`${cle}Unite`] as Duration["unit"],
      },
      dernier: valeurs[`${cle}Dernier`] as string | null,
    })),
  };
}

/* ------------------------------------------------------------------------ */
/* The échéances that carry the care                                        */
/* ------------------------------------------------------------------------ */

/** An échéance of the fiche that carries a care, or could. */
export interface EcheanceSoin {
  readonly id: string;
  readonly titre: string;
  /** The care it follows; `null`: entered by hand. */
  readonly soin: CleSoin | null;
  readonly archivee: boolean;
  /** YYYY-MM-DD: the last time it was done, or `null`: never. */
  readonly derniere: string | null;
  /** YYYY-MM-DD: its next due date, or `null` if it has none. */
  readonly prochaine: string | null;
}

/** The same, as read from the database. */
export interface LigneSoin {
  readonly id: string;
  readonly titre: string;
  readonly source: string | null;
  readonly archivee: boolean;
  readonly recurrence: ScheduledRecurrence | null;
  readonly tenue: Tenure;
  readonly toleranceJours: number;
  readonly creeLe: PlainDate;
  readonly completions: readonly CompletionRow[];
}

export function echeanceSoin(ligne: LigneSoin, today: PlainDate): EcheanceSoin {
  const { recurrence } = ligne;
  const derniere = ligne.completions
    .map(c => c.faiteLe)
    .sort(compare)
    .at(-1);
  const occurrence =
    recurrence &&
    currentOccurrence({
      recurrence,
      tenue: ligne.tenue,
      toleranceDays: ligne.toleranceJours,
      noticeDays: 0,
      completed: ligne.completions.map(c => c.occurrence),
      lastDone: derniere,
      since: debutRecherche(recurrence, ligne.creeLe),
      today,
    });

  return {
    id: ligne.id,
    titre: ligne.titre,
    soin: soinDeSource(ligne.source),
    archivee: ligne.archivee,
    derniere: derniere === undefined ? null : toISO(derniere),
    prochaine: occurrence ? toISO(occurrence.due) : null,
  };
}

/**
 * How a hand-made title names a care, without case nor accents. Fleas are
 * plural, or « anti-puce »: a lone « puce » is the identification chip.
 */
const MOTIFS: Readonly<Record<CleSoin, RegExp>> = {
  vaccin: /\b(re)?vaccin/,
  griffes: /\bgriffes?\b/,
  vermifuge: /\bvermifug/,
  antiparasitaire: /\banti-?\s?parasit|\bpuces\b|\banti-?\s?puce\b/,
};

const plie = (texte: string) =>
  texte.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr");

/**
 * The échéance that carries each ticked care: its own; else one entered by
 * hand whose title names it, taken over (the first, each only once); else its
 * own archived one, which comes back. Absent from the map: it is to be
 * created. `echeances` come active first, then from the oldest.
 */
export function echeancesDesSoins(
  echeances: readonly EcheanceSoin[],
  cles: readonly CleSoin[],
): ReadonlyMap<CleSoin, EcheanceSoin> {
  const trouvees = new Map<CleSoin, EcheanceSoin>();
  const reprises = new Set<string>();

  for (const cle of CLES_SOIN.filter(c => cles.includes(c))) {
    const siennes = echeances.filter(e => e.soin === cle);
    const trouvee =
      siennes.find(e => !e.archivee) ??
      echeances.find(
        e =>
          e.soin === null &&
          !e.archivee &&
          !reprises.has(e.id) &&
          MOTIFS[cle].test(plie(e.titre)),
      ) ??
      siennes[0];

    if (trouvee !== undefined) {
      trouvees.set(cle, trouvee);
      reprises.add(trouvee.id);
    }
  }

  return trouvees;
}

/**
 * When a care is next due once saved: counted from the last time, noted or
 * typed; else, never done, the date it already had — followed, or entered by
 * hand; ticked again, the one it had if it is still to come; else today.
 */
export function premierSoin(
  { every, dernier }: Pick<SoinSaisi, "every" | "dernier">,
  echeance: EcheanceSoin | undefined,
  suivi: SoinSuivi | undefined,
  today: string,
): string {
  const derniere = echeance?.derniere ?? dernier;

  if (derniere !== null) {
    return toISO(addDuration(fromISO(derniere), every, 1));
  }

  if (suivi !== undefined) {
    return suivi.premier;
  }

  const prochaine = echeance?.prochaine ?? today;

  // Unticked meanwhile, a date gone by was not missed: it starts afresh.
  return echeance?.soin !== null && prochaine < today ? today : prochaine;
}
