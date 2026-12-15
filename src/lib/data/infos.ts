/**
 * Les infos de base d'une fiche, selon sa nature (SPEC § 4.1, décisions du
 * 27/10/2026) : lesquelles, comment les lire du formulaire, et les échéances
 * qui en dérivent (§ 5.2) — la fin de garantie, le renouvellement d'un
 * document. Les champs libres (§ 4.2) viendront avec la maquette de la fiche.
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

/** `choix` : une valeur parmi `options`, gardée comme un texte. */
export type TypeInfo =
  | "texte"
  | "date"
  | "duree"
  | "montant"
  | "jour"
  | "nombre"
  | "choix";

interface BaseChamp {
  /**
   * Le nom du champ de formulaire ; une durée en a deux, `…Nombre` et
   * `…Unite`, un jour trois, `…Jour`, `…Mois` et `…Annee`.
   */
  readonly cle: string;
  readonly libelle: string;
  /** Sous le champ : où trouver la valeur. */
  readonly aide?: string;
}

/** Un `nombre` a son unité et son plafond ; un `choix`, ses valeurs. */
export type ChampInfo = BaseChamp &
  (
    | { readonly type: Exclude<TypeInfo, "nombre" | "choix"> }
    | { readonly type: "nombre"; readonly unite: string; readonly max: number }
    | {
        readonly type: "choix";
        readonly options: readonly [string, ...string[]];
      }
  );

/** Le type sous lequel un champ est gardé dans les attributs. */
export const typeGarde = (type: TypeInfo) =>
  type === "choix" ? "texte" : type;

export const LIBELLE_EXPIRATION = "Date d'expiration";
export const LIBELLE_NAISSANCE = "Date de naissance";

export const LIBELLE_PREMIERE_IMMATRICULATION = "1re immatriculation";

/** L'énergie d'un véhicule (case P.3), en clair plutôt qu'en code. */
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

/** Les infos de chaque nature ; le lieu et le séjour n'en ont pas. */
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
  // Les cases de la carte grise (décision du 12/12/2026).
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
    champ("naissance", "Naissance", "date"),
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
/* Lecture du formulaire                                                    */
/* ------------------------------------------------------------------------ */

/** Vide, ou seulement des espaces : absent. */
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

/** « 12,50 € », « 1 200 » : la virgule, les espaces et le symbole tolérés. */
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

/** Le jour, le mois et l'année d'une naissance : ensemble, et possibles. */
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

    // Sans année, le 29 février reste possible.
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

function schema(nature: Nature) {
  const forme: Record<string, z.ZodType> = {};
  const jours: string[] = [];

  for (const c of INFOS[nature]) {
    const { cle } = c;

    if (c.type === "nombre") {
      forme[cle] = entierFacultatif(
        1,
        c.max,
        `Un nombre entier entre 1 et ${c.max}.`,
      );
    } else if (c.type === "choix") {
      forme[cle] = z.preprocess(
        vide,
        z.enum(c.options, { error: "Valeur inconnue." }).optional(),
      );
    } else if (c.type === "jour") {
      forme[`${cle}Jour`] = entierFacultatif(1, 31, "Un jour entre 1 et 31.");
      forme[`${cle}Mois`] = entierFacultatif(1, 12, "Un mois entre 1 et 12.");
      forme[`${cle}Annee`] = entierFacultatif(
        1900,
        2100,
        "Une année entre 1900 et 2100.",
      );
      jours.push(cle);
    } else if (c.type === "duree") {
      forme[`${cle}Nombre`] = nombre;
      forme[`${cle}Unite`] = unite;
    } else {
      forme[cle] = { texte, date, montant }[c.type];
    }
  }

  return z.object(forme).superRefine((lu, ctx) => {
    for (const cle of jours) {
      jourValide(cle)(lu, ctx);
    }
  });
}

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

  // Un choix se garde comme un texte.
  return type === "date"
    ? { libelle, type, valeur: valeur as string }
    : { libelle, type: "texte", valeur: valeur as string };
}

/** Les infos saisies pour une nature : les attributs remplis, ou les erreurs. */
export function lireInfos(
  nature: Nature,
  champs: Readonly<Record<string, unknown>>,
): Resultat<Attribut[]> {
  const lu = lire(schema(nature), champs);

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
/* Sur la fiche                                                             */
/* ------------------------------------------------------------------------ */

const libelles = (nature: Nature) => new Set(INFOS[nature].map(c => c.libelle));

/** Les infos de la nature, remplacées ; les autres attributs, gardés après elles. */
export function avecInfos(
  attributs: readonly Attribut[],
  nature: Nature,
  infos: readonly Attribut[],
): Attribut[] {
  const siennes = libelles(nature);

  return [...infos, ...attributs.filter(a => !siennes.has(a.libelle))];
}

/** Les attributs qui ne sont pas des infos de la nature. */
export function horsInfos(
  attributs: readonly Attribut[],
  nature: Nature,
): Attribut[] {
  const siennes = libelles(nature);

  return attributs.filter(a => !siennes.has(a.libelle));
}

/** Les infos d'une fiche, dans l'ordre de sa nature ; seulement les remplies. */
export function infosDe(
  attributs: readonly Attribut[],
  nature: Nature,
): Attribut[] {
  return INFOS[nature]
    .map(c =>
      attributs.find(
        a => a.libelle === c.libelle && a.type === typeGarde(c.type),
      ),
    )
    .filter(a => a !== undefined);
}

/** Les valeurs d'une fiche, pour pré-remplir le formulaire de ses infos. */
export function valeursInfos(
  attributs: readonly Attribut[],
  nature: Nature,
): Record<string, string> {
  const valeurs: Record<string, string> = {};

  for (const { cle, libelle } of INFOS[nature]) {
    const a = attributs.find(x => x.libelle === libelle);

    if (a?.type === "jour") {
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
/* Échéances dérivées (§ 5.2)                                               */
/* ------------------------------------------------------------------------ */

/** Le renouvellement d'un document : 3 mois, pour les délais de mairie. */
export const PREAVIS_RENOUVELLEMENT_JOURS = 90;

export type EcheanceDerivee = Omit<
  NouvelleEcheance,
  "ficheId" | "derniereFois" | "categorie"
> & {
  /** L'attribut source : c'est par lui que l'échéance retrouve sa fiche. */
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
 * Le contrôle technique (décision du 12/12/2026) : 4 ans après la 1re
 * immatriculation, puis 2 ans après la date réelle du dernier passé. Pas de
 * contre-visite : la date du contrôle et les défauts relevés suffisent.
 */
const PREMIER_CONTROLE_ANS = 4;
const ENTRE_CONTROLES_ANS = 2;
const PREAVIS_CONTROLE_JOURS = 60;

/** Le titre d'un contrôle technique, à la création comme quand il suit sa fiche. */
const titreControle = (titre: string) => `Contrôle technique — ${titre}`;

/**
 * Le contrôle suivant, si celui-ci est noté le `le` : 2 ans après le plus
 * récent des deux, car un contrôle plus ancien saisi après coup ne recule
 * pas le prochain.
 */
export function prochainControle(
  le: PlainDate,
  dernier: PlainDate | null,
): PlainDate {
  const base = dernier !== null && compare(dernier, le) > 0 ? dernier : le;

  return addYears(base, ENTRE_CONTROLES_ANS);
}

/**
 * Les échéances que les infos d'une fiche appellent. Vide quand la source
 * manque : l'échéance existante est alors retirée.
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
            // Comme le formulaire Garantie (§ 3.8d).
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

/** La marque saisie, ramenée à celle du foyer qu'elle désigne : « bosch » → « Bosch ». */
export function avecMarqueConnue(
  infos: readonly Attribut[],
  connues: readonly string[],
): Attribut[] {
  return infos.map(a =>
    a.libelle === "Marque" && a.type === "texte"
      ? // Jamais `null` : seule une saisie absente l'est.
        { ...a, valeur: marqueConnue(a.valeur, connues) as string }
      : a,
  );
}
