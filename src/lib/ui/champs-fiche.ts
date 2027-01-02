/**
 * What each form of a fiche, and of the settings, keeps of what is typed, by
 * field name (`champs-ajout.ts` for the add forms, which share some of them).
 */
import { NIVEAU_LABELS, NIVEAUX } from "@/lib/data/anniversaires";
import { type ChampInfo, INFOS } from "@/lib/data/infos";
import { NATURES, type Nature } from "@/lib/data/views";
import { CLES_SOIN, SOIN_LABELS } from "@/lib/domain/soins";
import { type ChampsSaisie, champSaisi } from "@/lib/ui/saisie-formulaire";

/** The field names of one basic info: a date or a delay is typed in several. */
function champsInfo({ cle, libelle, type }: ChampInfo) {
  if (type === "jour" || type === "naissance") {
    return ["Jour", "Mois", "Annee"].map(
      suffixe => [`${cle}${suffixe}`, champSaisi(libelle)] as const,
    );
  }

  if (type === "duree") {
    return ["Nombre", "Unite"].map(
      suffixe => [`${cle}${suffixe}`, champSaisi(libelle)] as const,
    );
  }

  return [[cle, champSaisi(libelle)] as const];
}

/** The basic infos of one nature, or of every one: a name may be shared. */
export function champsInfos(nature?: Nature): ChampsSaisie {
  const infos =
    nature === undefined ? Object.values(INFOS).flat() : INFOS[nature];

  return Object.fromEntries(infos.flatMap(champsInfo));
}

export const CHAMPS_PLANTATION: ChampsSaisie = {
  potOuTerre: champSaisi("Pot ou terre"),
  emplacement: champSaisi("Emplacement"),
  seuilDegats: champSaisi("Températures tolérées"),
  seuilMort: champSaisi("Températures tolérées"),
  seuilDegatsChaleur: champSaisi("Températures tolérées"),
  seuilMortChaleur: champSaisi("Températures tolérées"),
};

/** A pet's regular care. */
export const CHAMPS_SOINS: ChampsSaisie = Object.fromEntries(
  CLES_SOIN.flatMap(cle =>
    (["Suivi", "Nombre", "Unite", "Dernier"] as const).map(suffixe => [
      `${cle}${suffixe}`,
      champSaisi(SOIN_LABELS[cle]),
    ]),
  ),
);

export const CHAMPS_TYPE: ChampsSaisie = {
  nature: champSaisi("Type", { valeurs: NATURES }),
  categorie: champSaisi("Catégorie"),
};

export const CHAMPS_ANNIVERSAIRES: ChampsSaisie = Object.fromEntries(
  NIVEAUX.flatMap(niveau =>
    (["Nombre", "Unite", "Importance"] as const).map(suffixe => [
      `${niveau}${suffixe}`,
      champSaisi(NIVEAU_LABELS[niveau]),
    ]),
  ),
);
