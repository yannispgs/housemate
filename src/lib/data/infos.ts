/**
 * A fiche's basic info, by nature (SPEC § 4.1, decisions of
 * 27/10/2026): which ones, how to read them from the form, and the échéances
 * derived from them (§ 5.2) — end of warranty, renewal of a
 * document. The free fields (§ 4.2) will come with the fiche's mockup.
 */
import { z } from "zod";
import { arrosageDe } from "@/lib/data/plantes";
import {
  type Attribut,
  LIBELLE_DATE_ACHAT,
  LIBELLE_DUREE_GARANTIE,
  lire,
  marqueConnue,
  type NouvelleEcheance,
  PREAVIS_GARANTIE_JOURS,
  type Resultat,
  titreGarantie,
} from "@/lib/data/saisie";
import {
  LIBELLE_ESPECE,
  LIBELLE_NAISSANCE_ANIMAL,
  soinsDe,
} from "@/lib/data/soins";
import type { Nature } from "@/lib/data/views";
import {
  appelleUnRappel,
  masqueDePeriode,
  type PeriodeArrosage,
  touteLAnnee,
  VOLUME_LABELS,
} from "@/lib/domain/arrosage";
import { toSerialised } from "@/lib/domain/month-mask";
import {
  addYears,
  compare,
  fromISO,
  type PlainDate,
  toISO,
} from "@/lib/domain/plain-date";
import {
  ESPECES,
  preavisSoin,
  SOIN_LABELS,
  sourceSoin,
} from "@/lib/domain/soins";

/**
 * `choix`: one value among `options`, kept as text. `naissance`: a month and a
 * year, the day if it is known; kept as a `date` with the day, else as a `mois`.
 */
export type TypeInfo =
  | "texte"
  | "date"
  | "duree"
  | "montant"
  | "jour"
  | "naissance"
  | "nombre"
  | "choix";

interface BaseChamp {
  /**
   * The form field's name; a duration has two, `…Nombre` and
   * `…Unite`, a day or a birth three, `…Jour`, `…Mois` and `…Annee`.
   */
  readonly cle: string;
  readonly libelle: string;
  /** Under the field: where to find the value. */
  readonly aide?: string;
}

/** A `nombre` has its unit and its ceiling; a `choix`, its values. */
export type ChampInfo = BaseChamp &
  (
    | { readonly type: Exclude<TypeInfo, "nombre" | "choix"> }
    | { readonly type: "nombre"; readonly unite: string; readonly max: number }
    | {
        readonly type: "choix";
        readonly options: readonly [string, ...string[]];
      }
  );

/** Whether an attribute is of a type under which a field is kept. */
function estGarde(type: TypeInfo, garde: Attribut["type"]): boolean {
  if (type === "naissance") {
    return garde === "date" || garde === "mois";
  }

  return garde === (type === "choix" ? "texte" : type);
}

export const LIBELLE_EXPIRATION = "Date d'expiration";
export const LIBELLE_NAISSANCE = "Date de naissance";

export const LIBELLE_PREMIERE_IMMATRICULATION = "1re immatriculation";

/** A vehicle's energy (box P.3), in plain words rather than a code. */
export const ENERGIES = [
  "Essence",
  "Diesel",
  "Hybride essence",
  "Hybride diesel",
  "Électrique",
  "GPL",
  "Superéthanol E85",
] as const;

const champ = (
  cle: string,
  libelle: string,
  type: Exclude<TypeInfo, "nombre" | "choix">,
  aide?: string,
): ChampInfo => ({ cle, libelle, type, aide });

/** The infos of each nature; the place and the stay have none. */
export const INFOS: Readonly<Record<Nature, readonly ChampInfo[]>> = {
  equipement: [
    champ("marque", "Marque", "texte"),
    champ("modele", "Modèle", "texte"),
    champ("numeroSerie", "N° de série", "texte"),
    champ("dateAchat", LIBELLE_DATE_ACHAT, "date"),
    champ("dureeGarantie", LIBELLE_DUREE_GARANTIE, "duree"),
  ],
  plante: [
    champ("espece", "Espèce", "texte"),
    champ("variete", "Variété", "texte"),
    champ("miseEnTerre", "Date de mise en terre", "date"),
  ],
  // The registration certificate's boxes (decision of 12/12/2026).
  vehicule: [
    champ("immatriculation", "Immatriculation", "texte", "Case A."),
    champ(
      "premiereImmatriculation",
      LIBELLE_PREMIERE_IMMATRICULATION,
      "date",
      "Case B : la mise en circulation.",
    ),
    champ("dateCertificat", "Date du certificat", "date", "Case I."),
    {
      cle: "energie",
      libelle: "Énergie",
      type: "choix",
      aide: "Case P.3.",
      options: ENERGIES,
    },
    {
      cle: "puissanceFiscale",
      libelle: "Puissance fiscale",
      type: "nombre",
      aide: "Case P.6.",
      unite: "CV",
      max: 999,
    },
    {
      cle: "puissance",
      libelle: "Puissance",
      type: "nombre",
      aide: "Case P.2, en kW : multiplie par 1,36.",
      unite: "ch",
      max: 2000,
    },
    champ(
      "vin",
      "N° d'identification (VIN)",
      "texte",
      "Case E, 17 caractères.",
    ),
  ],
  animal: [
    {
      cle: "espece",
      libelle: LIBELLE_ESPECE,
      type: "choix",
      options: ESPECES,
    },
    champ(
      "naissance",
      LIBELLE_NAISSANCE_ANIMAL,
      "naissance",
      "Le jour est facultatif.",
    ),
    champ("veterinaire", "Vétérinaire", "texte"),
    champ("puce", "N° de puce", "texte"),
  ],
  contrat: [
    champ("anniversaire", "Date anniversaire", "date"),
    champ("preavis", "Préavis de résiliation", "duree"),
    champ("montant", "Montant", "montant"),
  ],
  document: [
    champ("emission", "Date d'émission", "date"),
    champ("expiration", LIBELLE_EXPIRATION, "date"),
  ],
  personne: [champ("naissance", LIBELLE_NAISSANCE, "jour")],
  lieu: [],
  sejour: [],
};

/* ------------------------------------------------------------------------ */
/* Reading the form                                                         */
/* ------------------------------------------------------------------------ */

/** Empty, or only spaces: absent. */
const vide = (valeur: unknown) =>
  typeof valeur === "string" && valeur.trim() === "" ? undefined : valeur;

const texte = z.string().trim().max(120, "120 caractères au plus.").optional();

const date = z.preprocess(
  vide,
  z.iso.date({ error: "Date invalide." }).optional(),
);

const nombre = z.preprocess(
  vide,
  z.coerce
    .number({ error: "Un nombre entier est attendu." })
    .int("Un nombre entier est attendu.")
    .min(1, "1 au moins.")
    .max(99, "99 au plus.")
    .optional(),
);

const unite = z.preprocess(
  vide,
  z.enum(["month", "year"], { error: "Unité inconnue." }).default("year"),
);

/** « 12,50 € », « 1 200 »: comma, spaces and symbol tolerated. */
const montant = z.preprocess(
  valeur =>
    typeof valeur === "string"
      ? vide(valeur.replace(/[\s\u00a0\u202f€]/g, "").replace(",", "."))
      : valeur,
  z.coerce
    .number({ error: "Un montant est attendu, comme 12,50." })
    .min(0, "Un montant ne peut pas être négatif.")
    .max(1_000_000, "1 000 000 € au plus.")
    .transform(v => Math.round(v * 100) / 100)
    .optional(),
);

const entierFacultatif = (min: number, max: number, message: string) =>
  z.preprocess(
    vide,
    z.coerce
      .number({ error: message })
      .int(message)
      .min(min, message)
      .max(max, message)
      .optional(),
  );

/** The day, month and year of a birth: together, and possible. */
function jourValide(cle: string) {
  return (lu: Record<string, unknown>, ctx: z.RefinementCtx) => {
    const jour = lu[`${cle}Jour`] as number | undefined;
    const mois = lu[`${cle}Mois`] as number | undefined;
    const annee = lu[`${cle}Annee`] as number | undefined;

    if (jour === undefined && mois === undefined) {
      if (annee !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: [`${cle}Jour`],
          message: "Le jour et le mois sont nécessaires.",
        });
      }

      return;
    }

    if (jour === undefined || mois === undefined) {
      ctx.addIssue({
        code: "custom",
        path: [`${cle}Jour`],
        message: "Le jour et le mois sont nécessaires.",
      });

      return;
    }

    // Without a year, 29 February remains possible.
    const date = new Date(Date.UTC(annee ?? 2000, mois - 1, jour));

    if (date.getUTCMonth() !== mois - 1) {
      ctx.addIssue({
        code: "custom",
        path: [`${cle}Jour`],
        message: "Ce jour n'existe pas.",
      });
    }
  };
}

/** A birth as kept: `2020-06`, or `2020-06-01` once its day is known. */
function dateNaissance(annee: number, mois: number, jour?: number): string {
  const debut = `${annee}-${deuxChiffres(mois)}`;

  return jour === undefined ? debut : `${debut}-${deuxChiffres(jour)}`;
}

/**
 * A pet's birth: the month and the year together, the day optional, and not
 * after today.
 */
function naissanceValide(cle: string, today: PlainDate) {
  return (lu: Record<string, unknown>, ctx: z.RefinementCtx) => {
    const jour = lu[`${cle}Jour`] as number | undefined;
    const mois = lu[`${cle}Mois`] as number | undefined;
    const annee = lu[`${cle}Annee`] as number | undefined;

    if (jour === undefined && mois === undefined && annee === undefined) {
      return;
    }

    if (mois === undefined || annee === undefined) {
      ctx.addIssue({
        code: "custom",
        path: [`${cle}Mois`],
        message: "Le mois et l'année sont nécessaires.",
      });

      return;
    }

    if (
      jour !== undefined &&
      new Date(Date.UTC(annee, mois - 1, jour)).getUTCMonth() !== mois - 1
    ) {
      ctx.addIssue({
        code: "custom",
        path: [`${cle}Jour`],
        message: "Ce jour n'existe pas.",
      });

      return;
    }

    const naissance = dateNaissance(annee, mois, jour);

    // Without the day, the month alone is compared.
    if (naissance > toISO(today).slice(0, naissance.length)) {
      ctx.addIssue({
        code: "custom",
        path: [`${cle}Mois`],
        message: "La date ne peut pas être dans le futur.",
      });
    }
  };
}

/** The value already kept for a choice, if any. */
function choixActuel(actuels: readonly Attribut[], libelle: string) {
  const a = actuels.find(x => x.libelle === libelle);

  return a?.type === "texte" ? a.valeur : undefined;
}

function schema(
  nature: Nature,
  actuels: readonly Attribut[],
  today: PlainDate,
) {
  const forme: Record<string, z.ZodType> = {};
  const verifications: ReturnType<typeof jourValide>[] = [];

  for (const c of INFOS[nature]) {
    const { cle } = c;

    if (c.type === "nombre") {
      forme[cle] = entierFacultatif(
        1,
        c.max,
        `Un nombre entier entre 1 et ${c.max}.`,
      );
    } else if (c.type === "choix") {
      // A value kept from before the list, or from another nature, stays.
      const actuel = choixActuel(actuels, c.libelle);
      forme[cle] = z.preprocess(
        vide,
        z
          .string()
          .refine(v => v === actuel || c.options.includes(v), {
            error: "Valeur inconnue.",
          })
          .optional(),
      );
    } else if (c.type === "jour" || c.type === "naissance") {
      forme[`${cle}Jour`] = entierFacultatif(1, 31, "Un jour entre 1 et 31.");
      forme[`${cle}Mois`] = entierFacultatif(1, 12, "Un mois entre 1 et 12.");
      forme[`${cle}Annee`] = entierFacultatif(
        1900,
        2100,
        "Une année entre 1900 et 2100.",
      );
      verifications.push(
        c.type === "jour" ? jourValide(cle) : naissanceValide(cle, today),
      );
    } else if (c.type === "duree") {
      forme[`${cle}Nombre`] = nombre;
      forme[`${cle}Unite`] = unite;
    } else {
      forme[cle] = { texte, date, montant }[c.type];
    }
  }

  return z.object(forme).superRefine((lu, ctx) => {
    for (const verifier of verifications) {
      verifier(lu, ctx);
    }
  });
}

const deuxChiffres = (n: number) => String(n).padStart(2, "0");

function attribut(
  c: ChampInfo,
  lu: Readonly<Record<string, unknown>>,
): Attribut | null {
  const { libelle, type, cle } = c;

  if (type === "jour") {
    const jour = lu[`${cle}Jour`] as number | undefined;
    const mois = lu[`${cle}Mois`] as number;
    const annee = (lu[`${cle}Annee`] as number | undefined) ?? null;

    return jour === undefined
      ? null
      : { libelle, type, valeur: { jour, mois, annee } };
  }

  if (type === "naissance") {
    const jour = lu[`${cle}Jour`] as number | undefined;
    const mois = lu[`${cle}Mois`] as number | undefined;

    if (mois === undefined) {
      return null;
    }

    const annee = lu[`${cle}Annee`] as number;

    return {
      libelle,
      type: jour === undefined ? "mois" : "date",
      valeur: dateNaissance(annee, mois, jour),
    };
  }

  if (type === "duree") {
    const count = lu[`${cle}Nombre`] as number | undefined;
    const unit = lu[`${cle}Unite`] as "month" | "year";

    return count === undefined
      ? null
      : { libelle, type, valeur: { count, unit } };
  }

  const valeur = lu[cle];

  if (valeur === undefined || valeur === "") {
    return null;
  }

  if (c.type === "nombre") {
    return {
      libelle,
      type: "nombre",
      valeur: valeur as number,
      unite: c.unite,
    };
  }

  if (type === "montant") {
    return { libelle, type, valeur: valeur as number };
  }

  // A choice is kept as text.
  return type === "date"
    ? { libelle, type, valeur: valeur as string }
    : { libelle, type: "texte", valeur: valeur as string };
}

/**
 * A form opened before 14/12/2026 (an installed app not reloaded yet) sends a
 * birth as one date, and does not know the species: the date is split, and a
 * choice it did not have keeps its value. Nothing is erased unseen.
 */
function comblerAncien(
  nature: Nature,
  champs: Readonly<Record<string, unknown>>,
  actuels: readonly Attribut[],
): Record<string, unknown> {
  const complets: Record<string, unknown> = { ...champs };

  for (const { cle, libelle, type } of INFOS[nature]) {
    const recu = champs[cle];

    if (type === "choix" && recu === undefined) {
      complets[cle] = choixActuel(actuels, libelle);
    }

    if (type === "naissance" && typeof recu === "string" && recu !== "") {
      const [annee, mois, jour] = recu.split("-");
      complets[`${cle}Annee`] ??= annee;
      complets[`${cle}Mois`] ??= mois;
      complets[`${cle}Jour`] ??= jour;
    }
  }

  return complets;
}

/**
 * The infos entered for a nature: the filled attributes, or the errors.
 * `actuels`: the fiche's attributes, if it already exists.
 */
export function lireInfos(
  nature: Nature,
  champs: Readonly<Record<string, unknown>>,
  today: PlainDate,
  actuels: readonly Attribut[] = [],
): Resultat<Attribut[]> {
  const lu = lire(
    schema(nature, actuels, today),
    comblerAncien(nature, champs, actuels),
  );

  if (!lu.ok) {
    return lu;
  }

  return {
    ok: true,
    valeur: INFOS[nature]
      .map(c => attribut(c, lu.valeur as Record<string, unknown>))
      .filter(a => a !== null),
  };
}

/* ------------------------------------------------------------------------ */
/* On the fiche                                                             */
/* ------------------------------------------------------------------------ */

const libelles = (nature: Nature) => new Set(INFOS[nature].map(c => c.libelle));

/** The nature's infos, replaced; the other attributes, kept after them. */
export function avecInfos(
  attributs: readonly Attribut[],
  nature: Nature,
  infos: readonly Attribut[],
): Attribut[] {
  const siennes = libelles(nature);

  return [...infos, ...attributs.filter(a => !siennes.has(a.libelle))];
}

/** The attributes that are not infos of the nature. */
export function horsInfos(
  attributs: readonly Attribut[],
  nature: Nature,
): Attribut[] {
  const siennes = libelles(nature);

  return attributs.filter(a => !siennes.has(a.libelle));
}

/** A fiche's infos, in its nature's order; only the filled ones. */
export function infosDe(
  attributs: readonly Attribut[],
  nature: Nature,
): Attribut[] {
  return INFOS[nature]
    .map(c =>
      attributs.find(a => a.libelle === c.libelle && estGarde(c.type, a.type)),
    )
    .filter(a => a !== undefined);
}

/** A birth's three fields; none if it is not filled in. */
function valeursNaissance(
  cle: string,
  a: Attribut | undefined,
): Record<string, string> {
  if (a?.type !== "date" && a?.type !== "mois") {
    return {};
  }

  const [annee = "", mois, jour] = a.valeur.split("-");

  return {
    [`${cle}Jour`]: jour === undefined ? "" : String(Number(jour)),
    [`${cle}Mois`]: String(Number(mois)),
    [`${cle}Annee`]: annee,
  };
}

/** A fiche's values, to pre-fill its infos form. */
export function valeursInfos(
  attributs: readonly Attribut[],
  nature: Nature,
): Record<string, string> {
  const valeurs: Record<string, string> = {};

  for (const { cle, libelle, type } of INFOS[nature]) {
    const a = attributs.find(x => x.libelle === libelle);

    if (type === "naissance") {
      Object.assign(valeurs, valeursNaissance(cle, a));
    } else if (a?.type === "jour") {
      valeurs[`${cle}Jour`] = String(a.valeur.jour);
      valeurs[`${cle}Mois`] = String(a.valeur.mois);
      valeurs[`${cle}Annee`] =
        a.valeur.annee === null ? "" : String(a.valeur.annee);
    } else if (a?.type === "duree") {
      valeurs[`${cle}Nombre`] = String(a.valeur.count);
      valeurs[`${cle}Unite`] = a.valeur.unit;
    } else if (a?.type === "montant") {
      valeurs[cle] = String(a.valeur).replace(".", ",");
    } else if (a !== undefined) {
      // Never the watering periods: no info field of any nature is one.
      valeurs[cle] = String(a.valeur as string | number);
    }
  }

  return valeurs;
}

/* ------------------------------------------------------------------------ */
/* Derived échéances (§ 5.2)                                                */
/* ------------------------------------------------------------------------ */

/** A document's renewal: 3 months, for the town hall's delays. */
export const PREAVIS_RENOUVELLEMENT_JOURS = 90;

export type EcheanceDerivee = Omit<
  NouvelleEcheance,
  "ficheId" | "derniereFois" | "categorie"
> & {
  /** The source attribute: through it the échéance finds its fiche. */
  readonly source: string;
};

function dateDe(attributs: readonly Attribut[], libelle: string) {
  const a = attributs.find(x => x.libelle === libelle);

  return a?.type === "date" ? a.valeur : null;
}

function dureeDe(attributs: readonly Attribut[], libelle: string) {
  const a = attributs.find(x => x.libelle === libelle);

  return a?.type === "duree" ? a.valeur : null;
}

/*
 * The technical inspection (decision of 12/12/2026): 4 years after the 1st
 * registration, then 2 years after the actual date of the last one taken. No
 * re-inspection: the inspection date and the defects noted are enough.
 */
const PREMIER_CONTROLE_ANS = 4;
const ENTRE_CONTROLES_ANS = 2;
const PREAVIS_CONTROLE_JOURS = 60;

/** A technical inspection's title, at creation and when it follows its fiche. */
const titreControle = (titre: string) => `Contrôle technique — ${titre}`;

/**
 * The next inspection, if this one is noted on `le`: 2 years after the most
 * recent of the two, because an older inspection entered after the fact does not
 * push the next one back.
 */
export function prochainControle(
  le: PlainDate,
  dernier: PlainDate | null,
): PlainDate {
  const base = dernier !== null && compare(dernier, le) > 0 ? dernier : le;

  return addYears(base, ENTRE_CONTROLES_ANS);
}

/**
 * The échéances that a fiche's infos call for. Empty when the source
 * is missing: the existing échéance is then withdrawn.
 */
export function echeancesDerivees(
  nature: Nature,
  titre: string,
  attributs: readonly Attribut[],
): EcheanceDerivee[] {
  if (nature === "equipement") {
    const achat = dateDe(attributs, LIBELLE_DATE_ACHAT);
    const duree = dureeDe(attributs, LIBELLE_DUREE_GARANTIE);

    return achat === null || duree === null
      ? []
      : [
          {
            source: LIBELLE_DATE_ACHAT,
            titre: titreGarantie(titre),
            recurrence: {
              kind: "derived",
              sourceDate: achat,
              offset: duree,
              source: LIBELLE_DATE_ACHAT,
            },
            // Like the Garantie form (§ 3.8d).
            toleranceJours: 0,
            preavisJours: PREAVIS_GARANTIE_JOURS,
            tenue: "souple",
            importance: "memoire",
            rappels: [],
            notifier: null,
          },
        ];
  }

  if (nature === "document") {
    const expiration = dateDe(attributs, LIBELLE_EXPIRATION);

    return expiration === null
      ? []
      : [
          {
            source: LIBELLE_EXPIRATION,
            titre: `Renouveler — ${titre}`,
            recurrence: {
              kind: "once",
              on: expiration,
              source: LIBELLE_EXPIRATION,
            },
            toleranceJours: 0,
            preavisJours: PREAVIS_RENOUVELLEMENT_JOURS,
            tenue: "ferme",
            importance: "important",
            rappels: [],
            notifier: null,
          },
        ];
  }

  if (nature === "vehicule") {
    const immatriculation = dateDe(attributs, LIBELLE_PREMIERE_IMMATRICULATION);

    return immatriculation === null
      ? []
      : [
          {
            source: LIBELLE_PREMIERE_IMMATRICULATION,
            titre: titreControle(titre),
            recurrence: {
              kind: "sinceCompletion",
              after: { count: ENTRE_CONTROLES_ANS, unit: "year" },
              firstOn: toISO(
                addYears(fromISO(immatriculation), PREMIER_CONTROLE_ANS),
              ),
              source: LIBELLE_PREMIERE_IMMATRICULATION,
            },
            toleranceJours: 0,
            preavisJours: PREAVIS_CONTROLE_JOURS,
            tenue: "ferme",
            importance: "important",
            rappels: [],
            notifier: null,
          },
        ];
  }

  if (nature === "plante") {
    return echeancesArrosage(titre, attributs);
  }

  if (nature === "animal") {
    return echeancesSoins(titre, attributs);
  }

  return [];
}

/*
 * Watering (decision of 13/12/2026, option A): a period with an interval of
 * at least 14 days gives birth to an « Arroser » reminder, with nothing to tick
 * in the form. Two periods of a plant never share a month, so their first
 * month tells them apart: it is their source.
 */
const sourceArrosage = (periode: PeriodeArrosage) => `Arrosage ${periode.du}`;

/**
 * One reminder per season (every May → October, every 3 days). A twelve-month
 * period has no season: a plain interval, anchored on a fixed date so the
 * series does not move with the day of the computation.
 */
const ANCRE_ARROSAGE_ANNEE_PLEINE = "2000-01-01";

function recurrenceArrosage(
  periode: PeriodeArrosage,
): EcheanceDerivee["recurrence"] {
  const source = sourceArrosage(periode);

  if (touteLAnnee(periode)) {
    return {
      kind: "interval",
      anchor: ANCRE_ARROSAGE_ANNEE_PLEINE,
      every: periode.every,
      source,
    };
  }

  return {
    kind: "seasonal",
    every: periode.every,
    season: toSerialised(masqueDePeriode(periode)),
    startDay: 1,
    source,
  };
}

function echeancesArrosage(
  titre: string,
  attributs: readonly Attribut[],
): EcheanceDerivee[] {
  return arrosageDe(attributs)
    .filter(appelleUnRappel)
    .map(periode => ({
      source: sourceArrosage(periode),
      titre: `Arroser — ${titre} (${VOLUME_LABELS[periode.volume].toLowerCase()})`,
      recurrence: recurrenceArrosage(periode),
      // A missed watering is not made up: the next date is already there.
      toleranceJours: 0,
      preavisJours: 0,
      tenue: "souple",
      importance: "normal",
      rappels: [],
      notifier: null,
    }));
}

/** A pet's followed care (decision of 14/12/2026): one échéance each. */
function echeancesSoins(
  titre: string,
  attributs: readonly Attribut[],
): EcheanceDerivee[] {
  return soinsDe(attributs).map(({ cle, every, premier }) => ({
    source: sourceSoin(cle),
    titre: `${SOIN_LABELS[cle]} — ${titre}`,
    recurrence: {
      kind: "sinceCompletion",
      after: every,
      firstOn: premier,
      source: sourceSoin(cle),
    },
    toleranceJours: 0,
    preavisJours: preavisSoin(cle, every),
    // A late vaccine starts its protocol over; the rest can wait a little.
    tenue: cle === "vaccin" ? "ferme" : "souple",
    importance: cle === "vaccin" ? "important" : "normal",
    rappels: [],
    notifier: null,
  }));
}

/** The brand entered, brought back to the household's one it designates: « bosch » → « Bosch ». */
export function avecMarqueConnue(
  infos: readonly Attribut[],
  connues: readonly string[],
): Attribut[] {
  return infos.map(a =>
    a.libelle === "Marque" && a.type === "texte"
      ? // Never `null`: only a missing entry is.
        { ...a, valeur: marqueConnue(a.valeur, connues) as string }
      : a,
  );
}
