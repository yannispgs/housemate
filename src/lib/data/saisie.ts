/**
 * What the person enters to add a fiche, an échéance or a
 * warranty, validated, then translated into rows to save. Pure logic: the
 * fields arrive from the form as text, the database receives safe values.
 *
 * First version (household decisions, 2026-10-13): blank fiche, échéance
 * with the four common recurrences, and warranty — which creates in one gesture the
 * object's fiche and the end-of-warranty échéance, derived from the purchase date
 * (§ 5.2): 2 years and one month's notice by default.
 */
import { z } from "zod";
import {
  EMPLACEMENTS_DE_DEPART,
  POT_OU_TERRE,
  type PotOuTerre,
} from "@/lib/data/plantes";
import {
  type RecurrenceJson,
  serializeRecurrence,
} from "@/lib/data/recurrence-json";
import { NATURES } from "@/lib/data/views";
import {
  type PeriodeArrosage,
  problemeDePeriodes,
  VOLUMES,
} from "@/lib/domain/arrosage";
import type { Month } from "@/lib/domain/month";
import {
  compare,
  daysBetween,
  daysInMonth,
  fromISO,
  type PlainDate,
  plainDate,
} from "@/lib/domain/plain-date";
import type { Duration, ScheduledRecurrence } from "@/lib/domain/recurrence";
import { leadKey, type Reminder, reminderDate } from "@/lib/domain/reminders";
import type { SoinSuivi } from "@/lib/domain/soins";
import { IMPORTANCES } from "@/lib/ui/deadline";

/* ------------------------------------------------------------------------ */
/* Attributes of a fiche (§ 4.2)                                            */
/* ------------------------------------------------------------------------ */

export type Attribut =
  | {
      readonly libelle: string;
      readonly type: "texte";
      readonly valeur: string;
    }
  | { readonly libelle: string; readonly type: "date"; readonly valeur: string }
  /** A temperature in °C: a plant's frost thresholds (§ 12.2). */
  | {
      readonly libelle: string;
      readonly type: "temperature";
      readonly valeur: number;
    }
  /**
   * A day of the year, the year optional: a birth date (§ 4.1,
   * decision of 27/10/2026). Without the year, no age.
   */
  | {
      readonly libelle: string;
      readonly type: "jour";
      readonly valeur: {
        readonly jour: number;
        readonly mois: number;
        readonly annee: number | null;
      };
    }
  /**
   * A whole number and its unit, which it keeps to display on its own: a
   * vehicle's power, « 5 CV », « 100 ch » (decision of 12/12/2026).
   */
  | {
      readonly libelle: string;
      readonly type: "nombre";
      readonly valeur: number;
      readonly unite: string;
    }
  /** An amount in euros, cents included (§ 4.1, decision of 27/10/2026). */
  | {
      readonly libelle: string;
      readonly type: "montant";
      readonly valeur: number;
    }
  | {
      readonly libelle: string;
      readonly type: "duree";
      readonly valeur: {
        readonly count: number;
        readonly unit: "month" | "year";
      };
    }
  /** A plant's watering periods (decision of 13/12/2026). */
  | {
      readonly libelle: string;
      readonly type: "arrosage";
      readonly valeur: readonly PeriodeArrosage[];
    }
  /**
   * A month of a known year, YYYY-MM: a pet's birth when the day is unknown
   * (decision of 14/12/2026).
   */
  | { readonly libelle: string; readonly type: "mois"; readonly valeur: string }
  /** A pet's followed care (decision of 14/12/2026). */
  | {
      readonly libelle: string;
      readonly type: "soins";
      readonly valeur: readonly SoinSuivi[];
    };

/* ------------------------------------------------------------------------ */
/* Champs                                                                   */
/* ------------------------------------------------------------------------ */

/** A form text field: spaces removed, empty = absent. */
const texteFacultatif = z
  .string()
  .trim()
  .max(120, "120 caractères au plus.")
  .transform(v => (v === "" ? null : v))
  .nullable()
  .optional()
  .transform(v => v ?? null);

const titre = z
  .string({ error: "Un nom est nécessaire." })
  .trim()
  .min(1, "Un nom est nécessaire.")
  .max(120, "120 caractères au plus.");

const dateIso = z.iso.date({ error: "Date invalide." });

/** The defects noted at a technical inspection: empty = absent. */
const defauts = z.preprocess(
  v => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z.string().trim().max(2000, "2 000 caractères au plus.").optional(),
);

const entier = (min: number, max: number) =>
  z.coerce
    .number({ error: "Un nombre entier est attendu." })
    .int("Un nombre entier est attendu.")
    .min(min, `${min} au moins.`)
    .max(max, `${max} au plus.`);

const unite = z.enum(["day", "week", "month", "year"], {
  error: "Unité inconnue.",
});

/* ------------------------------------------------------------------------ */
/* A month or a season instead of a date (household decision, 2026-10-18)    */
/* ------------------------------------------------------------------------ */

export const PRECISIONS = ["jour", "mois", "saison"] as const;
export type Precision = (typeof PRECISIONS)[number];

/**
 * The meteorological seasons, in whole months: winter begins in
 * December and ends in February of the following year.
 */
export const SAISONS = {
  printemps: { libelle: "Printemps (mars à mai)", debut: 3, mois: 3 },
  ete: { libelle: "Été (juin à août)", debut: 6, mois: 3 },
  automne: { libelle: "Automne (septembre à novembre)", debut: 9, mois: 3 },
  hiver: { libelle: "Hiver (décembre à février)", debut: 12, mois: 3 },
} as const;
export type Saison = keyof typeof SAISONS;

/** A year without 29 February: the period of a yearly échéance. */
const ANNEE_ORDINAIRE = 2027;

/** The first and last day of a month or a season, that year. */
export function bornesPeriode(
  annee: number,
  periode: { readonly mois: number } | { readonly saison: Saison },
): { readonly debut: PlainDate; readonly fin: PlainDate } {
  const [premier, nombre] =
    "mois" in periode
      ? [periode.mois, 1]
      : [SAISONS[periode.saison].debut, SAISONS[periode.saison].mois];
  const dernier = premier + nombre - 1;
  const anneeFin = annee + Math.floor((dernier - 1) / 12);
  const moisFin = ((dernier - 1) % 12) + 1;

  return {
    debut: plainDate(annee, premier, 1),
    fin: plainDate(anneeFin, moisFin, daysInMonth(anneeFin, moisFin as Month)),
  };
}

/* ------------------------------------------------------------------------ */
/* Categories (§ 5.4)                                                       */
/* ------------------------------------------------------------------------ */

/**
 * The starting themes (household decision, 2026-10-17). The list grows with
 * use: any category already used by the household is offered in it.
 */
export const CATEGORIES_DE_DEPART = [
  "Administratif",
  "Bricolage",
  "Cuisine",
  "Fêtes",
  "Jardin",
  "Maison",
  "Nettoyage",
  "Santé",
  "Véhicule",
] as const;

const cle = (categorie: string) =>
  categorie.trim().toLocaleLowerCase("fr").normalize("NFC");

/** A list without empties or case duplicates, in alphabetical order. */
function sansDoublon(valeurs: readonly string[]): string[] {
  const parCle = new Map<string, string>();

  for (const valeur of valeurs) {
    if (valeur.trim() !== "" && !parCle.has(cle(valeur))) {
      parCle.set(cle(valeur), valeur.trim());
    }
  }

  return [...parCle.values()].sort((a, b) => a.localeCompare(b, "fr"));
}

/** The categories to offer: the starting ones and those already used. */
export function categoriesProposees(employees: readonly string[]): string[] {
  return sansDoublon([...CATEGORIES_DE_DEPART, ...employees]);
}

/**
 * An entry, brought back to the known value it differs from only by
 * case or spaces.
 */
function valeurConnue(
  saisie: string | null,
  connues: readonly string[],
): string | null {
  if (saisie === null) {
    return null;
  }

  return connues.find(c => cle(c) === cle(saisie)) ?? saisie.trim();
}

/**
 * An entered category, brought back to a known category when it differs from it
 * only by case or spaces: « cuisine », « Cuisine␣ » → « Cuisine ».
 */
export const categorieConnue = valeurConnue;

/* ------------------------------------------------------------------------ */
/* Marques                                                                  */
/* ------------------------------------------------------------------------ */

/** The brands already entered by the household, without case duplicates. */
export const marquesConnues = sansDoublon;

/** An entered brand, brought back to the known brand it designates: « bosch » → « Bosch ». */
export const marqueConnue = valeurConnue;

export const SUGGESTIONS_MAX = 6;

/** To compare regardless of case and accents. */
const pli = (texte: string) =>
  texte.trim().normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr");

/**
 * The known brands that equal or contain the entry, as it is
 * typed (household decision, 2026-10-21), regardless of case and
 * accents: the one that equals it first, then those that start with
 * it, then the others; six at most.
 */
export function marquesSuggerees(
  saisie: string,
  connues: readonly string[],
): string[] {
  const cherche = pli(saisie);

  if (cherche === "") {
    return [];
  }

  const rang = (marque: string) => {
    const pliee = pli(marque);

    if (pliee === cherche) {
      return 0;
    }

    return pliee.startsWith(cherche) ? 1 : 2;
  };

  return connues
    .filter(marque => pli(marque).includes(cherche))
    .map(marque => ({ marque, rang: rang(marque) }))
    .sort((a, b) => a.rang - b.rang || a.marque.localeCompare(b.marque, "fr"))
    .slice(0, SUGGESTIONS_MAX)
    .map(s => s.marque);
}

/* ------------------------------------------------------------------------ */
/* Plant locations (§ 12.4)                                                 */
/* ------------------------------------------------------------------------ */

/** The locations to offer: the starting ones and those already used. */
export function emplacementsProposes(employes: readonly string[]): string[] {
  return sansDoublon([...EMPLACEMENTS_DE_DEPART, ...employes]);
}

/** An entered location, brought back to the one it designates: « véranda » → « Véranda ». */
export const emplacementConnu = valeurConnue;

/** Potted or in the ground: optional, empty = not given. */
const potOuTerre = z
  .union([z.enum(POT_OU_TERRE), z.literal("")], { error: "Choix inconnu." })
  .optional()
  .transform((v): PotOuTerre | null => v || null);

/**
 * A temperature threshold in °C, to the tenth: optional, empty = not
 * given. The comma and the true minus sign are accepted. From −45 to
 * 60 °C, the frieze's bounds: a veranda in full sun reaches 60 °C.
 */
const seuil = z.preprocess(
  v =>
    typeof v === "string"
      ? v.trim().replace(",", ".").replace("−", "-") || null
      : (v ?? null),
  z.coerce
    .number({ error: "Une température est attendue." })
    .min(-45, "−45 °C au moins.")
    .max(60, "60 °C au plus.")
    .transform(v => Math.round(v * 10) / 10)
    .nullable(),
);

const champsPlante = {
  potOuTerre,
  emplacement: texteFacultatif,
  seuilDegats: seuil,
  seuilMort: seuil,
  seuilDegatsChaleur: seuil,
  seuilMortChaleur: seuil,
};

/**
 * Death, damage, damage, death, from bottom to top: in the cold, death comes below
 * damage; in the heat, above; and frost stays below heat.
 */
function seuilsCoherents(
  s: {
    seuilDegats: number | null;
    seuilMort: number | null;
    seuilDegatsChaleur: number | null;
    seuilMortChaleur: number | null;
  },
  ctx: z.RefinementCtx,
): void {
  // Strict, as on the frieze: two equal thresholds say nothing more
  // than a single one.
  const avant = (a: number | null, b: number | null) =>
    a !== null && b !== null && a >= b;

  if (avant(s.seuilMort, s.seuilDegats)) {
    ctx.addIssue({
      code: "custom",
      message: "Le seuil de mort est sous celui des dégâts.",
      path: ["seuilMort"],
    });
  }

  if (avant(s.seuilDegatsChaleur, s.seuilMortChaleur)) {
    ctx.addIssue({
      code: "custom",
      message:
        "À la chaleur, le seuil de mort est au-dessus de celui des dégâts.",
      path: ["seuilMortChaleur"],
    });
  }

  // The top of frost, the bottom of heat: one under the other.
  const froid = s.seuilDegats ?? s.seuilMort;
  const chaleur = s.seuilDegatsChaleur ?? s.seuilMortChaleur;

  if (froid !== null && chaleur !== null && froid >= chaleur) {
    ctx.addIssue({
      code: "custom",
      message: "Les seuils de chaleur sont au-dessus de ceux du gel.",
      path: ["seuilDegatsChaleur"],
    });
  }
}

/** What is said about a plant, at creation as on its fiche. */
export const planteSaisie = z.object(champsPlante).superRefine(seuilsCoherents);

/**
 * A plant's watering periods (decision of 13/12/2026). The frieze only
 * produces good ones; they are checked again: the server action can be called
 * by any client.
 */
export const arrosageSaisie = z
  .object({
    periodes: z
      .array(
        z.object({
          du: z.number().int().min(1).max(12),
          au: z.number().int().min(1).max(12),
          volume: z.enum(VOLUMES),
          every: z.object({
            count: z.number({ error: "Un intervalle est un nombre." }),
            unit: z.enum(["day", "week"]),
          }),
        }),
      )
      .max(12, "Douze périodes au plus."),
  })
  .superRefine((s, ctx) => {
    const probleme = problemeDePeriodes(s.periodes as PeriodeArrosage[]);

    if (probleme !== null) {
      ctx.addIssue({ code: "custom", message: probleme, path: ["periodes"] });
    }
  });

/* ------------------------------------------------------------------------ */
/* Fiche vierge                                                             */
/* ------------------------------------------------------------------------ */

export const ficheSaisie = z
  .object({
    nature: z.enum(NATURES, { error: "Nature inconnue." }),
    titre,
    categorie: texteFacultatif,
    ...champsPlante,
  })
  .superRefine(seuilsCoherents);

/** Rename a fiche (§ 4.2, decision of 25/10/2026). */
export const titreSaisie = z.object({ titre });

/** Change a fiche's type and category (decision of 09/12/2026). */
export const reclassementSaisie = z.object({
  nature: z.enum(NATURES, { error: "Type inconnu." }),
  categorie: texteFacultatif,
});

export type FicheSaisie = z.infer<typeof ficheSaisie>;

export interface NouvelleFiche {
  readonly nature: (typeof NATURES)[number];
  readonly titre: string;
  readonly categorie: string | null;
  readonly attributs: readonly Attribut[];
}

/* ------------------------------------------------------------------------ */
/* Échéance                                                                 */
/* ------------------------------------------------------------------------ */

/** The reminders that can be added in one gesture to an échéance (§ 6). */
export const RAPPELS_MAX = 5;

/** A manual reminder: « X units before », and its channels. Empty: none. */
const rappelSaisi = z.object({
  nombre: z
    // Empty first: `entier` would read "" as 0, « the same day ».
    .union([z.literal(""), entier(0, 1000)])
    .optional()
    .transform(v => (v === "" ? undefined : v)),
  unite: z
    .enum(["day", "week", "month"], { error: "Unité inconnue." })
    .optional(),
  email: z.literal("on").optional(),
  push: z.literal("on").optional(),
});

type RappelSaisi = z.infer<typeof rappelSaisi>;

const CHAMP_RAPPEL = /^rappel(\d)(Nombre|Unite|Email|Push)$/;

/**
 * The form's `rappel0Nombre`, `rappel0Unite`… fields, grouped into one
 * `rappels` list, in the order of their number. The form sends
 * flat fields: two fields of the same name would make only one.
 */
function regrouperRappels(champs: unknown): unknown {
  if (typeof champs !== "object" || champs === null) {
    return champs;
  }

  const rappels: Record<string, unknown>[] = [];
  const autres: Record<string, unknown> = {};

  for (const [nom, valeur] of Object.entries(champs)) {
    const trouve = CHAMP_RAPPEL.exec(nom);

    if (trouve === null) {
      autres[nom] = valeur;
    } else {
      const [, rang, champ] = trouve as unknown as [string, string, string];
      const rappel = rappels[Number(rang)] ?? {};
      rappel[champ.toLowerCase()] = valeur;
      rappels[Number(rang)] = rappel;
    }
  }

  return { ...autres, rappels: Array.from(rappels, r => r ?? {}) };
}

function rappelDe(r: RappelSaisi): Reminder | null {
  if (r.nombre === undefined) {
    return null;
  }

  return {
    amount: r.nombre,
    unit: r.unite ?? "day",
    channels: [
      ...(r.email ? (["email"] as const) : []),
      ...(r.push ? (["push"] as const) : []),
    ],
  };
}

export const echeanceSaisie = z.preprocess(
  regrouperRappels,
  z
    .object({
      titre,
      categorie: texteFacultatif,
      importance: z.enum(IMPORTANCES, { error: "Importance inconnue." }),
      tenue: z.enum(["souple", "ferme"], { error: "Tenue inconnue." }),
      // Absent for a firm échéance: it has no tolerance.
      toleranceJours: entier(0, 365).optional(),
      preavisJours: entier(0, 3650),
      ficheId: z
        .union([z.uuid(), z.literal("")])
        .optional()
        .transform(v => v || null),
      motif: z.enum(["once", "interval", "annual", "sinceCompletion"], {
        error: "Récurrence inconnue.",
      }),
      // For « N after the last time »: the last time, optional.
      // For the others: the échéance's date, or the first occurrence's.
      date: z
        .union([dateIso, z.literal("")])
        .optional()
        .transform(v => v || null),
      nombre: entier(1, 1000).optional(),
      unite: unite.optional(),
      // « Regularly »: the first time after a different delay (§ 3.4c).
      // The date is then the one counted from, not the first time.
      premierSaut: z
        .literal("on")
        .optional()
        .transform(v => v === "on"),
      // Left empty, the field arrives as "": absent, not 0.
      premierNombre: z.preprocess(
        v => (v === "" ? undefined : v),
        entier(1, 1000).optional(),
      ),
      premierUnite: unite.optional(),
      // « Once » and « every year »: a precise day, or a month,
      // or a season. The month and the season make the whole period the time
      // to do it.
      precision: z
        .enum(PRECISIONS, { error: "Précision inconnue." })
        .optional()
        .transform(v => v ?? "jour"),
      mois: entier(1, 12).optional(),
      saison: z
        .enum(Object.keys(SAISONS) as [Saison, ...Saison[]], {
          error: "Saison inconnue.",
        })
        .optional(),
      annee: entier(2000, 2200).optional(),
      // Manual reminders, optional (§ 6): a month before so as not to
      // forget, then the day before…
      rappels: z
        .array(rappelSaisi)
        .max(RAPPELS_MAX, `${RAPPELS_MAX} rappels au plus.`),
      // The push exception (§ 6): empty, the settings table decides.
      notifier: z
        .enum(["", "oui", "non"], { error: "Choix inconnu." })
        .optional()
        .transform(v => (v === "oui" || v === "non" ? v === "oui" : null)),
    })
    .superRefine((s, ctx) => {
      const delais = new Set<string>();

      for (const [rang, saisi] of s.rappels.entries()) {
        const rappel = rappelDe(saisi);

        if (rappel === null) {
          continue;
        }

        if (rappel.channels.length === 0) {
          ctx.addIssue({
            code: "custom",
            path: ["rappels", rang],
            message: "Choisis au moins un canal : e-mail ou notification.",
          });
        }

        // A week and seven days are the same delay (§ 6).
        if (delais.has(leadKey(rappel))) {
          ctx.addIssue({
            code: "custom",
            path: ["rappels", rang],
            message: "Un autre rappel tombe déjà à ce délai.",
          });
        }

        delais.add(leadKey(rappel));
      }

      verifierPeriode(s, ctx);

      if (
        (s.motif === "interval" || s.motif === "sinceCompletion") &&
        (s.nombre === undefined || s.unite === undefined)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["nombre"],
          message: "Indique tous les combien.",
        });
      }

      if (
        s.motif === "interval" &&
        s.premierSaut &&
        (s.premierNombre === undefined || s.premierUnite === undefined)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["premierNombre"],
          message: "Indique après combien vient la première fois.",
        });
      }
    }),
);

export type EcheanceSaisie = z.infer<typeof echeanceSaisie>;

/**
 * A date for a precise day; the month or the season otherwise, and the year for
 * a one-off.
 */
function verifierPeriode(s: EcheanceSaisie, ctx: z.RefinementCtx): void {
  const periode = precisionDe(s);

  if (periode === "jour" && s.motif !== "sinceCompletion" && s.date === null) {
    ctx.addIssue({
      code: "custom",
      path: ["date"],
      message: "Indique une date.",
    });
  }

  if (periode === "mois" && s.mois === undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["mois"],
      message: "Indique le mois.",
    });
  }

  if (periode === "saison" && s.saison === undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["saison"],
      message: "Indique la saison.",
    });
  }

  if (periode !== "jour" && s.motif === "once" && s.annee === undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["annee"],
      message: "Indique l'année.",
    });
  }
}

/** Only « once » and « every year » are given by period. */
function precisionDe(
  s: Pick<EcheanceSaisie, "motif" | "precision">,
): Precision {
  return s.motif === "once" || s.motif === "annual" ? s.precision : "jour";
}

/** The chosen period, in the year it falls; `null` for a precise day. */
function periodeDe(
  s: EcheanceSaisie,
): { readonly debut: PlainDate; readonly fin: PlainDate } | null {
  const precision = precisionDe(s);

  if (precision === "jour") {
    return null;
  }

  // `superRefine` guarantees the month, the season and, for a one-off,
  // the year: no fallback value, which would never be used.
  type Requis<K extends keyof EcheanceSaisie> = NonNullable<EcheanceSaisie[K]>;
  const annee =
    s.motif === "once" ? (s.annee as Requis<"annee">) : ANNEE_ORDINAIRE;

  return bornesPeriode(
    annee,
    precision === "mois"
      ? { mois: s.mois as Requis<"mois"> }
      : { saison: s.saison as Requis<"saison"> },
  );
}

/**
 * The tolerance: the whole period for a month or a season (one has until
 * its end); none for a firm échéance, which is late from the
 * next day (household decision, 2026-10-18); otherwise the one entered.
 */
function toleranceDe(s: EcheanceSaisie): number {
  const periode = periodeDe(s);

  if (periode !== null) {
    return daysBetween(periode.debut, periode.fin);
  }

  return s.tenue === "ferme" ? 0 : (s.toleranceJours ?? 0);
}

export interface NouvelleEcheance {
  readonly titre: string;
  readonly categorie: string | null;
  readonly recurrence: RecurrenceJson;
  readonly toleranceJours: number;
  readonly preavisJours: number;
  readonly tenue: "souple" | "ferme";
  readonly importance: (typeof IMPORTANCES)[number];
  readonly ficheId: string | null;
  /** « N after the last time »: the last time, to record as done. */
  readonly derniereFois: string | null;
  /** The reminders added by hand. */
  readonly rappels: readonly Reminder[];
  /** My push exception: always notify, never, or according to the table. */
  readonly notifier: boolean | null;
}

function rappelsDe(s: EcheanceSaisie): Reminder[] {
  return s.rappels.map(rappelDe).filter(r => r !== null);
}

function recurrenceDe(s: EcheanceSaisie): ScheduledRecurrence {
  // `superRefine` guarantees a date, or a period, except for « since the
  // last time ». A period starts on the first day.
  const date = periodeDe(s)?.debut ?? fromISO(s.date ?? "1970-01-01");
  const every = { count: s.nombre ?? 1, unit: s.unite ?? "day" } as Duration;

  switch (s.motif) {
    case "once":
      return { kind: "once", on: date };
    case "interval":
      // The first occurrence falls on the chosen date, then every N;
      // with a first jump, on the chosen date plus that jump.
      return s.premierSaut
        ? {
            kind: "interval",
            anchor: date,
            every,
            // `superRefine` guarantees both with the first jump.
            firstAfter: {
              count: s.premierNombre,
              unit: s.premierUnite,
            } as Duration,
          }
        : { kind: "interval", anchor: date, every };
    case "annual":
      return { kind: "annual", month: date.month as Month, day: date.day };
    case "sinceCompletion":
      return { kind: "sinceCompletion", after: every };
  }
}

/**
 * The ranks of the reminders of a « once » échéance that would fall
 * today or before: they would warn of nothing, the entry refuses them
 * (§ 6). For a recurring échéance, a past reminder will count for the
 * following ones.
 */
export function rappelsDejaPasses(
  s: EcheanceSaisie,
  today: PlainDate,
): number[] {
  const recurrence = recurrenceDe(s);

  if (recurrence.kind !== "once") {
    return [];
  }

  return s.rappels.flatMap((saisi, rang) => {
    const rappel = rappelDe(saisi);

    return rappel !== null &&
      compare(reminderDate(recurrence.on, rappel), today) <= 0
      ? [rang]
      : [];
  });
}

export const RAPPEL_PASSE =
  "Ce rappel tomberait aujourd'hui ou avant : choisis un délai plus court.";

/**
 * The errors of the reminders, as the form holds them at this moment:
 * enough to show them while typing, before sending. The rest may be
 * still incomplete (no name): only those of the reminders count.
 */
export function erreursDesRappels(
  champs: Readonly<Record<string, unknown>>,
  today: PlainDate,
): Record<string, string> {
  const saisie = lire(echeanceSaisie, { ...champs, titre: "—" });

  if (!saisie.ok) {
    return Object.fromEntries(
      Object.entries(saisie.erreurs).filter(
        ([cle]) => cle === "rappels" || cle.startsWith("rappels."),
      ),
    );
  }

  return Object.fromEntries(
    rappelsDejaPasses(saisie.valeur, today).map(rang => [
      `rappels.${rang}`,
      RAPPEL_PASSE,
    ]),
  );
}

export function nouvelleEcheance(s: EcheanceSaisie): NouvelleEcheance {
  return {
    titre: s.titre,
    // Linked to a fiche, it inherits its category (§ 5.4): nothing to keep.
    categorie: s.ficheId === null ? s.categorie : null,
    recurrence: serializeRecurrence(recurrenceDe(s)),
    toleranceJours: toleranceDe(s),
    preavisJours: s.preavisJours,
    tenue: s.tenue,
    importance: s.importance,
    ficheId: s.ficheId,
    derniereFois: s.motif === "sinceCompletion" ? s.date : null,
    rappels: rappelsDe(s),
    notifier: s.notifier,
  };
}

/* ------------------------------------------------------------------------ */
/* Remplacement d'un consommable (§ 5.3)                                    */
/* ------------------------------------------------------------------------ */

export const remplacementSaisie = z.object({
  consommableId: z.uuid({ error: "Consommable inconnu." }),
  le: dateIso,
  // Optional: without it, the missing datum is flagged (§ 5.3). ⚠️ The
  // empty is read BEFORE the conversion to a number, which would make it 0 km.
  compteur: z.preprocess(
    v => (v === "" || v === undefined ? null : v),
    entier(0, 10_000_000).nullable(),
  ),
});

export type RemplacementSaisie = z.infer<typeof remplacementSaisie>;

/** A replacement cannot be dated in the future. */
export function remplacementValide(
  saisie: RemplacementSaisie,
  today: PlainDate,
): boolean {
  return compare(fromISO(saisie.le), today) <= 0;
}

/**
 * A pet's weighing: its date, and the weight typed in kilograms (« 2,35 » or
 * « 2.35 »), read as whole grams — the unit of the database.
 */
export const peseeSaisie = z.object({
  ficheId: z.uuid({ error: "Fiche inconnue." }),
  le: dateIso,
  // ⚠️ Rounded BEFORE the bounds: 0,0004 kg would otherwise be saved as 0 g.
  poids: z.preprocess(
    v => String(v).replace(",", ".").replaceAll(/\s/g, ""),
    z.coerce
      .number({ error: "Un poids en kilos est attendu." })
      .transform(kg => Math.round(kg * 1000))
      .pipe(
        z
          .number()
          .min(1, "Un poids supérieur à zéro est attendu.")
          .max(200_000, "200 kg au plus."),
      ),
  ),
});

export type PeseeSaisie = z.infer<typeof peseeSaisie>;

/** A weighing cannot be dated in the future. */
export function peseeValide(saisie: PeseeSaisie, today: PlainDate): boolean {
  return compare(fromISO(saisie.le), today) <= 0;
}

/**
 * « Done » on a technical inspection (decision of 14/12/2026): the date of the
 * inspection, often earlier, the defects noted, and the deadline that the
 * screen showed — so as to tick nothing else if it changed.
 */
export const controleSaisie = z.object({
  echeanceId: z.uuid({ error: "Échéance inconnue." }),
  limite: dateIso,
  le: dateIso,
  note: defauts,
});

/**
 * « Done » on pets' care (decision of 14/12/2026): the real date, and each
 * animal's échéance with the due date that the screen showed.
 */
export const soinsSaisie = z.object({
  soins: z
    .array(
      z.object({
        echeanceId: z.uuid({ error: "Échéance inconnue." }),
        limite: dateIso,
      }),
    )
    .min(1, "Coche au moins un animal.")
    .max(20, "20 animaux au plus.")
    .refine(
      soins =>
        new Set(soins.map(s => s.echeanceId.toLowerCase())).size ===
        soins.length,
      "Un animal est coché deux fois.",
    ),
  le: dateIso,
});

/**
 * A maintenance to follow (§ 5.3, decision of 12/12/2026): what is replaced
 * on a vehicle or an equipment, every so many kilometres and/or every so
 * many months. The last replacement is optional: without it, no next one is
 * announced before the first one noted.
 */
export const entretienSaisie = z
  .object({
    ficheId: z.uuid({ error: "Choisis un véhicule ou un équipement." }),
    intitule: titre,
    dureeKm: z.preprocess(
      v => (v === "" || v === undefined ? null : v),
      entier(1, 1_000_000).nullable(),
    ),
    dureeNombre: z.preprocess(
      v => (v === "" || v === undefined ? null : v),
      entier(1, 100).nullable(),
    ),
    dureeUnite: z.enum(["month", "year"], { error: "Unité inconnue." }),
    // ⚠️ The empty is read BEFORE the conversion to a number, which would make it 0 km.
    le: z.preprocess(
      v => (v === "" || v === undefined ? null : v),
      dateIso.nullable(),
    ),
    compteur: z.preprocess(
      v => (v === "" || v === undefined ? null : v),
      entier(0, 10_000_000).nullable(),
    ),
    tenue: z.preprocess(
      v => (v === "" || v === undefined ? null : v),
      z.enum(["souple", "ferme"], { error: "Tenue inconnue." }).nullable(),
    ),
  })
  .superRefine((s, ctx) => {
    if (s.dureeKm === null && s.dureeNombre === null) {
      ctx.addIssue({
        code: "custom",
        message: "Indique des kilomètres, une durée, ou les deux.",
        path: ["dureeKm"],
      });
    }

    if (s.le === null && s.compteur !== null) {
      ctx.addIssue({
        code: "custom",
        message: "Le compteur va avec la date du remplacement.",
        path: ["le"],
      });
    }
  });

export type EntretienSaisie = z.infer<typeof entretienSaisie>;

/** The lifespan of an entered maintenance. */
export function dureeDeVie(s: EntretienSaisie): {
  readonly compteur: number | null;
  readonly temps: {
    readonly count: number;
    readonly unit: "month" | "year";
  } | null;
} {
  return {
    compteur: s.dureeKm,
    temps:
      s.dureeNombre === null
        ? null
        : { count: s.dureeNombre, unit: s.dureeUnite },
  };
}

/** The natures that have a maintenance log (§ 5.3): some can be added to it. */
export function avecEntretien(nature: string): boolean {
  return nature === "vehicule" || nature === "equipement";
}

/** A maintenance's last replacement, if known, is not in the future. */
export function entretienValide(s: EntretienSaisie, today: PlainDate): boolean {
  return s.le === null || compare(fromISO(s.le), today) <= 0;
}

/** The most lines of each kind in one intervention: far above a real one. */
export const LIGNES_MAX = 100;

const TROP_DE_LIGNES = `${LIGNES_MAX} lignes au plus.`;
const LIGNE_EN_DOUBLE = "La même ligne est cochée deux fois.";

/** Whatever their case: the database reads both as the same row. */
const tousDistincts = (ids: readonly string[]) =>
  new Set(ids.map(id => id.toLowerCase())).size === ids.length;

/** « 89,90 » is written with a comma in France; rounded to the cent. */
const cout = z.preprocess(
  v =>
    v === "" || v === undefined
      ? null
      : String(v).replace(",", ".").replaceAll(/\s/g, ""),
  z.coerce
    .number({ error: "Un montant en euros est attendu." })
    .min(0, "Un montant positif est attendu.")
    .max(1_000_000, "1 000 000 € au plus.")
    .transform(v => Math.round(v * 100) / 100)
    .nullable(),
);

/**
 * A log intervention (§ 5.3): a date, the counter and the cost
 * optional, and at least one line — a consumable replaced, an échéance
 * done or a free line. The log is never erased: the number of lines is
 * bounded, and each consumable or échéance counts once.
 */
export const interventionSaisie = z
  .object({
    ficheId: z.uuid({ error: "Fiche inconnue." }),
    le: dateIso,
    compteur: z.preprocess(
      v => (v === "" || v === undefined ? null : v),
      entier(0, 10_000_000).nullable(),
    ),
    cout,
    consommables: z
      .array(z.uuid({ error: "Consommable inconnu." }))
      .max(LIGNES_MAX, TROP_DE_LIGNES)
      .refine(tousDistincts, { error: LIGNE_EN_DOUBLE }),
    // Each with the occurrence the form showed, and for a technical
    // inspection, the defects noted.
    echeances: z
      .array(
        z.object({
          id: z.uuid({ error: "Échéance inconnue." }),
          occurrence: dateIso,
          note: defauts,
        }),
      )
      .max(LIGNES_MAX, TROP_DE_LIGNES)
      .refine(e => tousDistincts(e.map(({ id }) => id)), {
        error: LIGNE_EN_DOUBLE,
      }),
    libres: z
      .array(
        z
          .string()
          .trim()
          .min(1, "Une ligne vide ne dit rien.")
          .max(120, "120 caractères au plus."),
      )
      .max(LIGNES_MAX, TROP_DE_LIGNES),
  })
  .refine(
    i => i.consommables.length + i.echeances.length + i.libres.length > 0,
    { error: "Coche ou ajoute au moins une ligne.", path: ["lignes"] },
  );

/** What an intervention form sends, as is. */
export interface ChampsIntervention {
  readonly ficheId: string;
  readonly le: string;
  readonly compteur: string;
  readonly cout: string;
  readonly consommables: readonly string[];
  readonly echeances: readonly {
    id: string;
    occurrence: string;
    note?: string;
  }[];
  readonly libres: readonly string[];
}

export type InterventionSaisie = z.infer<typeof interventionSaisie>;

/** The state of the « Noter une intervention » form, as at sending. */
export interface FormulaireIntervention {
  readonly ficheId: string;
  readonly le: string;
  /** The day in Paris when the form opened, YYYY-MM-DD. */
  readonly aujourdhui: string;
  readonly compteur: string;
  readonly cout: string;
  readonly consommables: readonly string[];
  /** The proposed échéances, with the occurrence displayed. */
  readonly proposees: readonly { id: string; occurrence: string }[];
  readonly cochees: readonly string[];
  /** Among the proposed ones, the technical inspections. */
  readonly controles: readonly string[];
  /** The defects noted, for the ticked technical inspection. */
  readonly defauts: string;
  readonly libres: readonly string[];
  /** The free line being typed, not yet added. */
  readonly libre: string;
}

/**
 * What the form sends. An échéance goes only on today's date,
 * except a technical inspection (`interventionValide`), with the occurrence
 * displayed and, for an inspection, its defects; a line typed without
 * « Ajouter » counts too, once.
 */
export function champsIntervention(
  f: FormulaireIntervention,
): ChampsIntervention {
  const ligne = f.libre.trim();

  return {
    ficheId: f.ficheId,
    le: f.le,
    compteur: f.compteur,
    cout: f.cout,
    consommables: f.consommables,
    echeances: f.proposees
      .filter(
        e =>
          f.cochees.includes(e.id) &&
          (f.le === f.aujourdhui || f.controles.includes(e.id)),
      )
      .map(e =>
        f.controles.includes(e.id) && f.defauts.trim() !== ""
          ? { id: e.id, occurrence: e.occurrence, note: f.defauts }
          : { id: e.id, occurrence: e.occurrence },
      ),
    libres:
      ligne === "" || f.libres.includes(ligne)
        ? f.libres
        : [...f.libres, ligne],
  };
}

/**
 * What is wrong in an intervention, with regard to the day; `null` if it
 * can be saved. No future date. And an échéance is ticked only on
 * today's date: ticking the current occurrence on a past date would
 * validate it without it having been done, and shift the whole series without
 * showing the consequence first (SPEC § 3.3, retroactive entry to come).
 * The only exception, a technical inspection (`controles`): the form shows
 * the next one before sending (decision of 12/12/2026).
 */
export function interventionValide(
  saisie: InterventionSaisie,
  today: PlainDate,
  controles: readonly string[],
): string | null {
  const ecart = compare(fromISO(saisie.le), today);

  if (ecart > 0) {
    return "La date ne peut pas être dans le futur.";
  }

  return ecart < 0 && saisie.echeances.some(e => !controles.includes(e.id))
    ? "Une échéance ne se coche ici qu'à la date du jour."
    : null;
}

/**
 * A visit to the vet (decision of 14/12/2026): a date, a reason and/or care
 * done that day, the cost and a note optional. Each care comes with the due
 * date the form showed.
 */
export const visiteSaisie = z
  .object({
    // Chosen by the form, to recognise a visit sent twice. Absent from an
    // installed app not reloaded since 28/12/2026.
    id: z.uuid({ error: "Visite inconnue." }).optional(),
    ficheId: z.uuid({ error: "Fiche inconnue." }),
    le: dateIso,
    motif: texteFacultatif,
    soins: z
      .array(
        z.object({
          echeanceId: z.uuid({ error: "Soin inconnu." }),
          limite: dateIso,
        }),
      )
      .max(LIGNES_MAX, TROP_DE_LIGNES)
      .refine(soins => tousDistincts(soins.map(s => s.echeanceId)), {
        error: "Un soin est coché deux fois.",
      }),
    cout,
    note: z.preprocess(
      v => (typeof v === "string" && v.trim() === "" ? null : (v ?? null)),
      z.string().trim().max(2000, "2 000 caractères au plus.").nullable(),
    ),
  })
  .refine(v => v.motif !== null || v.soins.length > 0, {
    error: "Donne un motif ou coche ce qui a été fait.",
    path: ["motif"],
  });

export type VisiteSaisie = z.infer<typeof visiteSaisie>;

/** What the « Noter une visite » form sends, as is. */
export interface ChampsVisite {
  /** Drawn when the form opens, the same at each attempt. */
  readonly id: string;
  readonly ficheId: string;
  readonly le: string;
  readonly motif: string;
  readonly soins: readonly { echeanceId: string; limite: string }[];
  readonly cout: string;
  readonly note: string;
}

/** A visit cannot be dated in the future. */
export function visiteValide(saisie: VisiteSaisie, today: PlainDate): boolean {
  return compare(fromISO(saisie.le), today) <= 0;
}

/* ------------------------------------------------------------------------ */
/* Warranty: the object's fiche and its end of warranty                     */
/* ------------------------------------------------------------------------ */

export const GARANTIE_PAR_DEFAUT = { count: 2, unit: "year" } as const;
export const PREAVIS_GARANTIE_JOURS = 30;

/** The source of an end of warranty: the échéance follows it (§ 5.2). */
export const LIBELLE_DATE_ACHAT = "Date d'achat";
export const LIBELLE_DUREE_GARANTIE = "Durée de garantie";

/** An end of warranty's title, at creation and when it follows its fiche. */
export const titreGarantie = (titre: string) => `Fin de garantie — ${titre}`;

export const garantieSaisie = z.object({
  titre,
  marque: texteFacultatif,
  modele: texteFacultatif,
  categorie: texteFacultatif,
  dateAchat: dateIso,
  dureeNombre: entier(1, 50),
  dureeUnite: z.enum(["month", "year"], { error: "Unité inconnue." }),
});

export type GarantieSaisie = z.infer<typeof garantieSaisie>;

/** A purchase date cannot be in the future. */
export function achatValide(saisie: GarantieSaisie, today: PlainDate): boolean {
  return compare(fromISO(saisie.dateAchat), today) <= 0;
}

export function nouvelleGarantie(s: GarantieSaisie): {
  readonly fiche: NouvelleFiche;
  readonly echeance: Omit<
    NouvelleEcheance,
    "ficheId" | "derniereFois" | "rappels" | "notifier"
  >;
} {
  const duree = { count: s.dureeNombre, unit: s.dureeUnite } as const;
  const attributs: Attribut[] = [
    ...(s.marque
      ? [{ libelle: "Marque", type: "texte", valeur: s.marque } as const]
      : []),
    ...(s.modele
      ? [{ libelle: "Modèle", type: "texte", valeur: s.modele } as const]
      : []),
    { libelle: LIBELLE_DATE_ACHAT, type: "date", valeur: s.dateAchat },
    { libelle: LIBELLE_DUREE_GARANTIE, type: "duree", valeur: duree },
  ];

  return {
    fiche: {
      nature: "equipement",
      titre: s.titre,
      categorie: s.categorie,
      attributs,
    },
    // A warranty: soft, for memory, without « Reporter » (§ 3.8d), and
    // derived from the purchase date (§ 5.2).
    echeance: {
      titre: titreGarantie(s.titre),
      // Linked to the object: it inherits its category (§ 5.4).
      categorie: null,
      recurrence: {
        kind: "derived",
        sourceDate: s.dateAchat,
        offset: duree,
        source: LIBELLE_DATE_ACHAT,
      },
      toleranceJours: 0,
      preavisJours: PREAVIS_GARANTIE_JOURS,
      tenue: "souple",
      importance: "memoire",
    },
  };
}

/* ------------------------------------------------------------------------ */
/* Reading the form                                                         */
/* ------------------------------------------------------------------------ */

export type Resultat<T> =
  | { readonly ok: true; readonly valeur: T }
  | { readonly ok: false; readonly erreurs: Readonly<Record<string, string>> };

/**
 * Validates a form's fields; one error per field, in French. In
 * a list, one error per element: `rappels.1` for the second reminder.
 */
export function lire<T>(
  schema: z.ZodType<T>,
  champs: Readonly<Record<string, unknown>>,
): Resultat<T> {
  const parsed = schema.safeParse(champs);

  if (parsed.success) {
    return { ok: true, valeur: parsed.data };
  }

  const erreurs: Record<string, string> = {};

  for (const issue of parsed.error.issues) {
    const [champ = "formulaire", rang] = issue.path;
    const cle =
      typeof rang === "number" ? `${String(champ)}.${rang}` : String(champ);
    erreurs[cle] ??= issue.message;
  }

  return { ok: false, erreurs };
}
