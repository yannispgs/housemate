/**
 * Une plante en pot ou en terre, et son emplacement (SPEC § 12.4, décisions
 * du 25/10/2026) : deux attributs de la fiche, montrés en label et servant
 * de filtre dans l'inventaire. Et ses seuils de gel (§ 12.2), qui décident
 * de la veille du soir, et de chaleur (décision du 10/12/2026). Logique pure.
 */

import type { Attribut } from "@/lib/data/saisie";
import type { PeriodeArrosage } from "@/lib/domain/arrosage";

export const LIBELLE_POT = "Pot ou terre";
export const LIBELLE_EMPLACEMENT = "Emplacement";
export const LIBELLE_SEUIL_DEGATS = "Seuil de dégâts";
export const LIBELLE_SEUIL_MORT = "Seuil de mort";
export const LIBELLE_SEUIL_DEGATS_CHALEUR = "Seuil de dégâts (chaleur)";
export const LIBELLE_SEUIL_MORT_CHALEUR = "Seuil de mort (chaleur)";
export const LIBELLE_ARROSAGE = "Arrosage";

/** Les libellés que la section « Plantation » de la fiche tient elle-même. */
export const LIBELLES_PLANTATION: readonly string[] = [
  LIBELLE_POT,
  LIBELLE_EMPLACEMENT,
  LIBELLE_SEUIL_DEGATS,
  LIBELLE_SEUIL_MORT,
  LIBELLE_SEUIL_DEGATS_CHALEUR,
  LIBELLE_SEUIL_MORT_CHALEUR,
  LIBELLE_ARROSAGE,
];

export const POT_OU_TERRE = ["En pot", "En terre"] as const;
export type PotOuTerre = (typeof POT_OU_TERRE)[number];

/** Proposés d'office ; une pièce saisie une fois s'y ajoute. */
export const EMPLACEMENTS_DE_DEPART = ["Extérieur", "Véranda"] as const;

export interface SituationPlante {
  readonly pot: PotOuTerre | null;
  readonly emplacement: string | null;
}

function texte(attributs: readonly Attribut[], libelle: string): string | null {
  const attribut = attributs.find(
    a => a.libelle === libelle && a.type === "texte",
  );

  return attribut?.type === "texte" ? attribut.valeur : null;
}

/** Ce que les attributs disent de la plante ; une valeur inconnue est ignorée. */
export function situationPlante(
  attributs: readonly Attribut[],
): SituationPlante {
  const pot = texte(attributs, LIBELLE_POT);

  return {
    pot: POT_OU_TERRE.find(v => v === pot) ?? null,
    emplacement: texte(attributs, LIBELLE_EMPLACEMENT),
  };
}

/**
 * Les seuils d'une plante. Au gel (§ 12.2) : dégâts, qui déclenche l'alerte ;
 * mort, qui en dit la gravité. À la chaleur, les mêmes, vers le haut.
 */
export interface SeuilsPlante {
  readonly seuilDegats: number | null;
  readonly seuilMort: number | null;
  readonly seuilDegatsChaleur: number | null;
  readonly seuilMortChaleur: number | null;
}

/** Tout ce que la section « Plantation » d'une fiche dit de la plante. */
export type Plantation = SituationPlante & SeuilsPlante;

function temperature(
  attributs: readonly Attribut[],
  libelle: string,
): number | null {
  const attribut = attributs.find(a => a.libelle === libelle);

  return attribut?.type === "temperature" ? attribut.valeur : null;
}

export function seuilsPlante(attributs: readonly Attribut[]): SeuilsPlante {
  return {
    seuilDegats: temperature(attributs, LIBELLE_SEUIL_DEGATS),
    seuilMort: temperature(attributs, LIBELLE_SEUIL_MORT),
    seuilDegatsChaleur: temperature(attributs, LIBELLE_SEUIL_DEGATS_CHALEUR),
    seuilMortChaleur: temperature(attributs, LIBELLE_SEUIL_MORT_CHALEUR),
  };
}

export function plantation(attributs: readonly Attribut[]): Plantation {
  return { ...situationPlante(attributs), ...seuilsPlante(attributs) };
}

/** « En pot · Véranda », ou ce qui en est connu ; vide sinon. */
export function labelsPlante(situation: SituationPlante): string[] {
  return [situation.pot, situation.emplacement].filter(
    (v): v is string => v !== null,
  );
}

/**
 * Les attributs avec ce libellé remplacé par la valeur (en texte), à la même
 * place ; ajouté à la fin s'il manquait, retiré si la valeur est `null`.
 */
/** L'attribut `libelle` remplacé à sa place, ajouté à la fin, ou retiré. */
function remplacer(
  attributs: readonly Attribut[],
  libelle: string,
  nouveau: Attribut | null,
): Attribut[] {
  const index = attributs.findIndex(a => a.libelle === libelle);

  if (index === -1) {
    return nouveau === null ? [...attributs] : [...attributs, nouveau];
  }

  return attributs.flatMap((a, i) => {
    if (i !== index) {
      return [a];
    }

    return nouveau === null ? [] : [nouveau];
  });
}

/** Les attributs d'une plante nouvelle, dans l'ordre de la fiche. */
export function avecAttribut(
  attributs: readonly Attribut[],
  libelle: string,
  valeur: string | null,
): Attribut[] {
  return remplacer(
    attributs,
    libelle,
    valeur === null ? null : { libelle, type: "texte", valeur },
  );
}

function avecTemperature(
  attributs: readonly Attribut[],
  libelle: string,
  valeur: number | null,
): Attribut[] {
  return remplacer(
    attributs,
    libelle,
    valeur === null ? null : { libelle, type: "temperature", valeur },
  );
}

/** Les attributs d'une fiche, avec ce que dit la section « Plantation ». */
export function avecPlantation(
  attributs: readonly Attribut[],
  plante: Plantation,
): Attribut[] {
  const situes = avecAttribut(
    avecAttribut(attributs, LIBELLE_POT, plante.pot),
    LIBELLE_EMPLACEMENT,
    plante.emplacement,
  );

  const seuils: readonly [string, number | null][] = [
    [LIBELLE_SEUIL_DEGATS, plante.seuilDegats],
    [LIBELLE_SEUIL_MORT, plante.seuilMort],
    [LIBELLE_SEUIL_DEGATS_CHALEUR, plante.seuilDegatsChaleur],
    [LIBELLE_SEUIL_MORT_CHALEUR, plante.seuilMortChaleur],
  ];

  return seuils.reduce<Attribut[]>(
    (acc, [libelle, valeur]) => avecTemperature(acc, libelle, valeur),
    situes,
  );
}

/** A plant's watering periods; none if it has none. */
export function arrosageDe(
  attributs: readonly Attribut[],
): readonly PeriodeArrosage[] {
  const attribut = attributs.find(a => a.libelle === LIBELLE_ARROSAGE);

  return attribut?.type === "arrosage" ? attribut.valeur : [];
}

/** The attributes with these watering periods; no period, no attribute. */
export function avecArrosage(
  attributs: readonly Attribut[],
  periodes: readonly PeriodeArrosage[],
): Attribut[] {
  return remplacer(
    attributs,
    LIBELLE_ARROSAGE,
    periodes.length === 0
      ? null
      : { libelle: LIBELLE_ARROSAGE, type: "arrosage", valeur: periodes },
  );
}

export function attributsPlante(plante: Plantation): Attribut[] {
  return avecPlantation([], plante);
}

/* ------------------------------------------------------------------------ */
/* Filtre de l'inventaire                                                   */
/* ------------------------------------------------------------------------ */

/** Un critère du menu « Plantes » : en pot / en terre, ou un emplacement. */
export type CriterePlante =
  | { readonly sorte: "pot"; readonly valeur: PotOuTerre }
  | { readonly sorte: "emplacement"; readonly valeur: string };

/**
 * Les critères à proposer, en deux groupes : en pot / en terre, puis les
 * emplacements réellement employés, dans l'ordre alphabétique.
 */
export function criteresPlantes(
  situations: readonly SituationPlante[],
): CriterePlante[] {
  const pots = POT_OU_TERRE.filter(v => situations.some(s => s.pot === v));
  const emplacements = [
    ...new Set(
      situations.map(s => s.emplacement).filter((v): v is string => v !== null),
    ),
  ].sort((a, b) => a.localeCompare(b, "fr"));

  return [
    ...pots.map(valeur => ({ sorte: "pot", valeur }) as const),
    ...emplacements.map(valeur => ({ sorte: "emplacement", valeur }) as const),
  ];
}

export function correspond(
  situation: SituationPlante,
  critere: CriterePlante,
): boolean {
  return critere.sorte === "pot"
    ? situation.pot === critere.valeur
    : situation.emplacement === critere.valeur;
}
