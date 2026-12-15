/**
 * Ce que la personne saisit pour ajouter une fiche, une échéance ou une
 * garantie, validé, puis traduit en lignes à enregistrer. Logique pure : les
 * champs arrivent du formulaire en texte, la base reçoit des valeurs sûres.
 *
 * Première version (décisions du foyer, 2026-10-13) : fiche vierge, échéance
 * aux quatre récurrences courantes, et garantie — qui crée d'un geste la fiche
 * de l'objet et l'échéance de fin de garantie, dérivée de la date d'achat
 * (§ 5.2) : 2 ans et un mois de préavis par défaut.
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
import { IMPORTANCES } from "@/lib/ui/deadline";

/* ------------------------------------------------------------------------ */
/* Attributs de fiche (§ 4.2)                                               */
/* ------------------------------------------------------------------------ */

export type Attribut =
  | {
      readonly libelle: string;
      readonly type: "texte";
      readonly valeur: string;
    }
  | { readonly libelle: string; readonly type: "date"; readonly valeur: string }
  /** Une température en °C : les seuils de gel d'une plante (§ 12.2). */
  | {
      readonly libelle: string;
      readonly type: "temperature";
      readonly valeur: number;
    }
  /**
   * Un jour de l'année, l'année facultative : une date de naissance (§ 4.1,
   * décision du 27/10/2026). Sans l'année, pas d'âge.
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
   * Un nombre entier et son unité, qu'il garde pour s'afficher seul : la
   * puissance d'un véhicule, « 5 CV », « 100 ch » (décision du 12/12/2026).
   */
  | {
      readonly libelle: string;
      readonly type: "nombre";
      readonly valeur: number;
      readonly unite: string;
    }
  /** Un montant en euros, centimes compris (§ 4.1, décision du 27/10/2026). */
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
    };

/* ------------------------------------------------------------------------ */
/* Champs                                                                   */
/* ------------------------------------------------------------------------ */

/** Un champ texte du formulaire : espaces retirés, vide = absent. */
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

/** Les défauts relevés d'un contrôle technique : vide = absent. */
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
/* Un mois ou une saison au lieu d'une date (décision du foyer, 2026-10-18)  */
/* ------------------------------------------------------------------------ */

export const PRECISIONS = ["jour", "mois", "saison"] as const;
export type Precision = (typeof PRECISIONS)[number];

/**
 * Les saisons météorologiques, en mois entiers : l'hiver commence en
 * décembre et finit en février de l'année suivante.
 */
export const SAISONS = {
  printemps: { libelle: "Printemps (mars à mai)", debut: 3, mois: 3 },
  ete: { libelle: "Été (juin à août)", debut: 6, mois: 3 },
  automne: { libelle: "Automne (septembre à novembre)", debut: 9, mois: 3 },
  hiver: { libelle: "Hiver (décembre à février)", debut: 12, mois: 3 },
} as const;
export type Saison = keyof typeof SAISONS;

/** Une année sans 29 février : la période d'une échéance annuelle. */
const ANNEE_ORDINAIRE = 2027;

/** Le premier et le dernier jour d'un mois ou d'une saison, cette année-là. */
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
/* Catégories (§ 5.4)                                                       */
/* ------------------------------------------------------------------------ */

/**
 * Les thèmes de départ (décision du foyer, 2026-10-17). La liste s'enrichit à
 * l'usage : toute catégorie déjà employée par le foyer y est proposée.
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

/** Une liste sans vides ni doublons de casse, dans l'ordre alphabétique. */
function sansDoublon(valeurs: readonly string[]): string[] {
  const parCle = new Map<string, string>();

  for (const valeur of valeurs) {
    if (valeur.trim() !== "" && !parCle.has(cle(valeur))) {
      parCle.set(cle(valeur), valeur.trim());
    }
  }

  return [...parCle.values()].sort((a, b) => a.localeCompare(b, "fr"));
}

/** Les catégories à proposer : celles de départ et celles déjà employées. */
export function categoriesProposees(employees: readonly string[]): string[] {
  return sansDoublon([...CATEGORIES_DE_DEPART, ...employees]);
}

/**
 * Une saisie, ramenée à la valeur connue dont elle ne diffère que par la
 * casse ou les espaces.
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
 * Une catégorie saisie, ramenée à une catégorie connue quand elle n'en diffère
 * que par la casse ou les espaces : « cuisine », « Cuisine␣ » → « Cuisine ».
 */
export const categorieConnue = valeurConnue;

/* ------------------------------------------------------------------------ */
/* Marques                                                                  */
/* ------------------------------------------------------------------------ */

/** Les marques déjà saisies par le foyer, sans doublon de casse. */
export const marquesConnues = sansDoublon;

/** Une marque saisie, ramenée à la marque connue qu'elle désigne : « bosch » → « Bosch ». */
export const marqueConnue = valeurConnue;

export const SUGGESTIONS_MAX = 6;

/** Pour comparer sans tenir compte de la casse ni des accents. */
const pli = (texte: string) =>
  texte.trim().normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr");

/**
 * Les marques connues qui égalent ou contiennent la saisie, à mesure qu'on
 * l'écrit (décision du foyer, 2026-10-21), sans tenir compte de la casse ni
 * des accents : celle qui l'égale d'abord, puis celles qui commencent par
 * elle, puis les autres ; six au plus.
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
/* Emplacements des plantes (§ 12.4)                                        */
/* ------------------------------------------------------------------------ */

/** Les emplacements à proposer : ceux de départ et ceux déjà employés. */
export function emplacementsProposes(employes: readonly string[]): string[] {
  return sansDoublon([...EMPLACEMENTS_DE_DEPART, ...employes]);
}

/** Un emplacement saisi, ramené à celui qu'il désigne : « véranda » → « Véranda ». */
export const emplacementConnu = valeurConnue;

/** En pot ou en terre : facultatif, vide = non renseigné. */
const potOuTerre = z
  .union([z.enum(POT_OU_TERRE), z.literal("")], { error: "Choix inconnu." })
  .optional()
  .transform((v): PotOuTerre | null => v || null);

/**
 * Un seuil de température en °C, au dixième : facultatif, vide = non
 * renseigné. La virgule et le vrai signe moins sont acceptés. De −45 à
 * 60 °C, les bornes de la frise : une véranda en plein soleil monte à 60 °C.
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
 * Mort, dégâts, dégâts, mort, de bas en haut : au froid, la mort vient sous
 * les dégâts ; à la chaleur, au-dessus ; et le gel reste sous la chaleur.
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
  // Strict, comme sur la frise : deux seuils égaux ne disent rien de plus
  // qu'un seul.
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

  // Le haut du gel, le bas de la chaleur : l'un sous l'autre.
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

/** Ce qu'on dit d'une plante, à la création comme sur sa fiche. */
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

/** Renommer une fiche (§ 4.2, décision du 25/10/2026). */
export const titreSaisie = z.object({ titre });

/** Changer le type et la catégorie d'une fiche (décision du 09/12/2026). */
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

/** Les rappels qu'on peut ajouter d'un geste à une échéance (§ 6). */
export const RAPPELS_MAX = 5;

/** Un rappel à la main : « X unités avant », et ses canaux. Vide : aucun. */
const rappelSaisi = z.object({
  nombre: z
    // Le vide d'abord : `entier` lirait "" comme 0, « le jour même ».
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
 * Les champs `rappel0Nombre`, `rappel0Unite`… du formulaire, regroupés en une
 * liste `rappels`, dans l'ordre de leur numéro. Le formulaire envoie des
 * champs à plat : deux champs du même nom n'en feraient qu'un.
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
      // Absente pour une échéance ferme : elle n'a pas de tolérance.
      toleranceJours: entier(0, 365).optional(),
      preavisJours: entier(0, 3650),
      ficheId: z
        .union([z.uuid(), z.literal("")])
        .optional()
        .transform(v => v || null),
      motif: z.enum(["once", "interval", "annual", "sinceCompletion"], {
        error: "Récurrence inconnue.",
      }),
      // Pour « N après la dernière fois » : la dernière fois, facultative.
      // Pour les autres : la date de l'échéance, ou de la première occurrence.
      date: z
        .union([dateIso, z.literal("")])
        .optional()
        .transform(v => v || null),
      nombre: entier(1, 1000).optional(),
      unite: unite.optional(),
      // « Régulièrement » : la première fois après un autre délai (§ 3.4c).
      // La date est alors celle d'où l'on compte, pas la première fois.
      premierSaut: z
        .literal("on")
        .optional()
        .transform(v => v === "on"),
      // Laissé vide, le champ arrive en "" : absent, pas 0.
      premierNombre: z.preprocess(
        v => (v === "" ? undefined : v),
        entier(1, 1000).optional(),
      ),
      premierUnite: unite.optional(),
      // « Une seule fois » et « chaque année » : un jour précis, ou un mois,
      // ou une saison. Le mois et la saison font de toute la période le temps
      // de le faire.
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
      // Des rappels à la main, facultatifs (§ 6) : un mois avant pour ne pas
      // oublier, puis la veille…
      rappels: z
        .array(rappelSaisi)
        .max(RAPPELS_MAX, `${RAPPELS_MAX} rappels au plus.`),
      // L'exception push (§ 6) : vide, le tableau des réglages décide.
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

        // Une semaine et sept jours sont le même délai (§ 6).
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
 * Une date pour un jour précis ; le mois ou la saison sinon, et l'année pour
 * une seule fois.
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

/** Seules « une seule fois » et « chaque année » se donnent par période. */
function precisionDe(
  s: Pick<EcheanceSaisie, "motif" | "precision">,
): Precision {
  return s.motif === "once" || s.motif === "annual" ? s.precision : "jour";
}

/** La période choisie, l'année venue ; `null` pour un jour précis. */
function periodeDe(
  s: EcheanceSaisie,
): { readonly debut: PlainDate; readonly fin: PlainDate } | null {
  const precision = precisionDe(s);

  if (precision === "jour") {
    return null;
  }

  // `superRefine` garantit le mois, la saison et, pour une seule fois,
  // l'année : pas de valeur de repli, qui ne servirait jamais.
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
 * La tolérance : toute la période pour un mois ou une saison (on a jusqu'à
 * sa fin) ; aucune pour une échéance ferme, qui est en retard dès le
 * lendemain (décision du foyer, 2026-10-18) ; sinon celle saisie.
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
  /** « N après la dernière fois » : la dernière fois, à enregistrer comme fait. */
  readonly derniereFois: string | null;
  /** Les rappels ajoutés à la main. */
  readonly rappels: readonly Reminder[];
  /** Mon exception push : notifier toujours, jamais, ou selon le tableau. */
  readonly notifier: boolean | null;
}

function rappelsDe(s: EcheanceSaisie): Reminder[] {
  return s.rappels.map(rappelDe).filter(r => r !== null);
}

function recurrenceDe(s: EcheanceSaisie): ScheduledRecurrence {
  // `superRefine` garantit une date, ou une période, hors « depuis la
  // dernière fois ». Une période commence le premier jour.
  const date = periodeDe(s)?.debut ?? fromISO(s.date ?? "1970-01-01");
  const every = { count: s.nombre ?? 1, unit: s.unite ?? "day" } as Duration;

  switch (s.motif) {
    case "once":
      return { kind: "once", on: date };
    case "interval":
      // La première occurrence tombe à la date choisie, puis tous les N ;
      // avec un premier saut, à la date choisie plus ce saut.
      return s.premierSaut
        ? {
            kind: "interval",
            anchor: date,
            every,
            // `superRefine` garantit les deux avec le premier saut.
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
 * Les rangs des rappels d'une échéance « une seule fois » qui tomberaient
 * aujourd'hui ou avant : ils ne préviendraient de rien, la saisie les refuse
 * (§ 6). Pour une échéance qui revient, un rappel passé vaudra pour les
 * suivantes.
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
 * Les erreurs des rappels, tels que le formulaire les contient à l'instant :
 * de quoi les montrer pendant la saisie, avant l'envoi. Le reste peut être
 * encore incomplet (pas de nom) : seules comptent celles des rappels.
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
    // Liée à une fiche, elle en hérite la catégorie (§ 5.4) : rien à garder.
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
  // Facultatif : sans lui, la donnée manquante est signalée (§ 5.3). ⚠️ Le
  // vide se lit AVANT la conversion en nombre, qui en ferait 0 km.
  compteur: z.preprocess(
    v => (v === "" || v === undefined ? null : v),
    entier(0, 10_000_000).nullable(),
  ),
});

export type RemplacementSaisie = z.infer<typeof remplacementSaisie>;

/** Un remplacement ne peut pas être daté du futur. */
export function remplacementValide(
  saisie: RemplacementSaisie,
  today: PlainDate,
): boolean {
  return compare(fromISO(saisie.le), today) <= 0;
}

/**
 * « Fait » sur un contrôle technique (décision du 14/12/2026) : la date du
 * passage, souvent antérieure, les défauts relevés, et la date limite que
 * l'écran montrait — pour ne rien cocher d'autre si elle a changé.
 */
export const controleSaisie = z.object({
  echeanceId: z.uuid({ error: "Échéance inconnue." }),
  limite: dateIso,
  le: dateIso,
  note: defauts,
});

/**
 * Un entretien à suivre (§ 5.3, décision du 12/12/2026) : ce qui se remplace
 * sur un véhicule ou un équipement, tous les tant de kilomètres et/ou tous
 * les tant de mois. Le dernier remplacement est facultatif : sans lui, pas
 * de prochain annoncé avant le premier noté.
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
    // ⚠️ Le vide se lit AVANT la conversion en nombre, qui en ferait 0 km.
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

/** La durée de vie d'un entretien saisi. */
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

/** Les natures qui ont un carnet d'entretien (§ 5.3) : on peut y en ajouter. */
export function avecEntretien(nature: string): boolean {
  return nature === "vehicule" || nature === "equipement";
}

/** Le dernier remplacement d'un entretien, s'il est connu, n'est pas futur. */
export function entretienValide(s: EntretienSaisie, today: PlainDate): boolean {
  return s.le === null || compare(fromISO(s.le), today) <= 0;
}

/**
 * Une intervention du carnet (§ 5.3) : une date, le compteur et le coût
 * facultatifs, et au moins une ligne — un consommable remplacé, une échéance
 * faite ou une ligne libre.
 */
export const interventionSaisie = z
  .object({
    ficheId: z.uuid({ error: "Fiche inconnue." }),
    le: dateIso,
    compteur: z.preprocess(
      v => (v === "" || v === undefined ? null : v),
      entier(0, 10_000_000).nullable(),
    ),
    // « 89,90 » s'écrit avec une virgule en France ; arrondi au centime.
    cout: z.preprocess(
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
    ),
    consommables: z.array(z.uuid({ error: "Consommable inconnu." })),
    // Chacune avec l'occurrence que le formulaire montrait, et pour un
    // contrôle technique, les défauts relevés.
    echeances: z.array(
      z.object({
        id: z.uuid({ error: "Échéance inconnue." }),
        occurrence: dateIso,
        note: defauts,
      }),
    ),
    libres: z.array(
      z
        .string()
        .trim()
        .min(1, "Une ligne vide ne dit rien.")
        .max(120, "120 caractères au plus."),
    ),
  })
  .refine(
    i => i.consommables.length + i.echeances.length + i.libres.length > 0,
    { error: "Coche ou ajoute au moins une ligne.", path: ["lignes"] },
  );

/** Ce que le formulaire d'une intervention envoie, tel quel. */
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

/** L'état du formulaire « Noter une intervention », tel qu'à l'envoi. */
export interface FormulaireIntervention {
  readonly ficheId: string;
  readonly le: string;
  /** Le jour à Paris quand le formulaire s'est ouvert, AAAA-MM-JJ. */
  readonly aujourdhui: string;
  readonly compteur: string;
  readonly cout: string;
  readonly consommables: readonly string[];
  /** Les échéances proposées, avec l'occurrence affichée. */
  readonly proposees: readonly { id: string; occurrence: string }[];
  readonly cochees: readonly string[];
  /** Parmi les proposées, les contrôles techniques. */
  readonly controles: readonly string[];
  /** Les défauts relevés, pour le contrôle technique coché. */
  readonly defauts: string;
  readonly libres: readonly string[];
  /** La ligne libre en cours de saisie, pas encore ajoutée. */
  readonly libre: string;
}

/**
 * Ce que le formulaire envoie. Une échéance ne part qu'à la date du jour,
 * sauf un contrôle technique (`interventionValide`), avec l'occurrence
 * affichée et, pour un contrôle, ses défauts ; une ligne tapée sans
 * « Ajouter » compte aussi, une fois.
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
 * Ce qui ne va pas dans une intervention, au regard du jour ; `null` si elle
 * peut s'enregistrer. Pas de date future. Et une échéance ne se coche qu'à
 * la date du jour : cocher l'occurrence en cours à une date passée la
 * validerait sans qu'elle ait été faite, et décalerait toute la suite sans
 * montrer la conséquence d'abord (SPEC § 3.3, saisie rétroactive à venir).
 * Seule exception, un contrôle technique (`controles`) : le formulaire montre
 * le prochain avant l'envoi (décision du 12/12/2026).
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

/* ------------------------------------------------------------------------ */
/* Garantie : la fiche de l'objet et sa fin de garantie                     */
/* ------------------------------------------------------------------------ */

export const GARANTIE_PAR_DEFAUT = { count: 2, unit: "year" } as const;
export const PREAVIS_GARANTIE_JOURS = 30;

/** La source d'une fin de garantie : l'échéance la suit (§ 5.2). */
export const LIBELLE_DATE_ACHAT = "Date d'achat";
export const LIBELLE_DUREE_GARANTIE = "Durée de garantie";

/** Le titre d'une fin de garantie, à la création comme quand elle suit sa fiche. */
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

/** Une date d'achat ne peut pas être dans le futur. */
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
    // Une garantie : souple, pour mémoire, sans « Reporter » (§ 3.8d), et
    // dérivée de la date d'achat (§ 5.2).
    echeance: {
      titre: titreGarantie(s.titre),
      // Liée à l'objet : elle en hérite la catégorie (§ 5.4).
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
/* Lecture du formulaire                                                    */
/* ------------------------------------------------------------------------ */

export type Resultat<T> =
  | { readonly ok: true; readonly valeur: T }
  | { readonly ok: false; readonly erreurs: Readonly<Record<string, string>> };

/**
 * Valide les champs d'un formulaire ; une erreur par champ, en français. Dans
 * une liste, une erreur par élément : `rappels.1` pour le deuxième rappel.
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
