/**
 * What each add form keeps of what is typed, by field name, with the label said
 * when a field cannot be taken back. A field not declared here is never kept: a
 * new one must be added, or a reload loses it.
 */
import { INFOS } from "@/lib/data/infos";
import { RAPPELS_MAX } from "@/lib/data/saisie";
import { NATURES } from "@/lib/data/views";
import { CLES_SOIN, SOIN_LABELS } from "@/lib/domain/soins";
import { IMPORTANCES } from "@/lib/ui/deadline";
import { type ChampsSaisie, champSaisi } from "@/lib/ui/saisie-formulaire";

/** The invoice's file field: only whether a file was chosen is kept. */
export const FACTURE = "facture-locale";

export const MOTIFS_ECHEANCE = [
  "once",
  "interval",
  "annual",
  "sinceCompletion",
] as const;

export const PRECISIONS = ["jour", "mois", "saison"] as const;

export const TENUES = ["souple", "ferme"] as const;

export const CHAMPS_GARANTIE: ChampsSaisie = {
  titre: champSaisi("Objet"),
  marque: champSaisi("Marque"),
  modele: champSaisi("Modèle"),
  categorie: champSaisi("Catégorie"),
  dateAchat: champSaisi("Date d'achat", { suggested: true }),
  dureeNombre: champSaisi("Durée de garantie"),
  dureeUnite: champSaisi("Durée de garantie : unité"),
  [FACTURE]: champSaisi("Facture"),
};

/** The reminders added by hand, numbered by rank. */
function champsRappels(): ChampsSaisie {
  return Object.fromEntries(
    Array.from({ length: RAPPELS_MAX }, (_, rang) =>
      (["Nombre", "Unite", "Email", "Push"] as const).map(sorte => [
        `rappel${rang}${sorte}`,
        champSaisi(`Rappel ${rang + 1}`),
      ]),
    ).flat(),
  );
}

/** `ficheIds`: the fiches offered, one deleted since is reported as lost. */
export function champsEcheance(ficheIds: readonly string[]): ChampsSaisie {
  return {
    titre: champSaisi("Quoi"),
    motif: champSaisi("Quand", { valeurs: MOTIFS_ECHEANCE }),
    nombre: champSaisi("Tous les"),
    unite: champSaisi("Tous les : unité"),
    premierSaut: champSaisi("La première fois après un autre délai"),
    premierNombre: champSaisi("Première fois après"),
    premierUnite: champSaisi("Première fois après : unité"),
    precision: champSaisi("Précision", { valeurs: PRECISIONS }),
    date: champSaisi("Date", { suggested: true }),
    mois: champSaisi("Mois", { suggested: true }),
    saison: champSaisi("Saison"),
    annee: champSaisi("Année", { suggested: true }),
    importance: champSaisi("Importance", { valeurs: IMPORTANCES }),
    tenue: champSaisi("Tenue", { valeurs: TENUES }),
    preavisJours: champSaisi("Préavis"),
    toleranceJours: champSaisi("Tolérance"),
    ...champsRappels(),
    notifier: champSaisi("Notifications push"),
    ficheId: champSaisi("Fiche liée", { valeurs: ["", ...ficheIds] }),
    categorie: champSaisi("Catégorie"),
  };
}

/**
 * The first fiche is chosen on opening, hence `suggested`. One deleted since is
 * not refused here: the form then asks to choose, rather than fall back on
 * another vehicle.
 */
export const CHAMPS_ENTRETIEN: ChampsSaisie = {
  ficheId: champSaisi("Véhicule ou équipement", { suggested: true }),
  intitule: champSaisi("Quoi"),
  dureeKm: champSaisi("Kilomètres"),
  dureeNombre: champSaisi("Tous les"),
  dureeUnite: champSaisi("Tous les : unité"),
  le: champSaisi("Dernier remplacement"),
  compteur: champSaisi("Au compteur"),
  tenue: champSaisi("Tenue"),
};

/** The basic infos of every nature: a field name may be shared between two. */
function champsInfos(): ChampsSaisie {
  return Object.fromEntries(
    Object.values(INFOS)
      .flat()
      .flatMap(({ cle, libelle, type }) => {
        if (type === "jour" || type === "naissance") {
          return ["Jour", "Mois", "Annee"].map(suffixe => [
            `${cle}${suffixe}`,
            champSaisi(libelle),
          ]);
        }

        if (type === "duree") {
          return ["Nombre", "Unite"].map(suffixe => [
            `${cle}${suffixe}`,
            champSaisi(libelle),
          ]);
        }

        return [[cle, champSaisi(libelle)]];
      }),
  );
}

/** A pet's regular care. */
function champsSoins(): ChampsSaisie {
  return Object.fromEntries(
    CLES_SOIN.flatMap(cle =>
      (["Suivi", "Nombre", "Unite", "Dernier"] as const).map(suffixe => [
        `${cle}${suffixe}`,
        champSaisi(SOIN_LABELS[cle]),
      ]),
    ),
  );
}

export const CHAMPS_FICHE: ChampsSaisie = {
  nature: champSaisi("Nature", { valeurs: NATURES }),
  titre: champSaisi("Nom"),
  categorie: champSaisi("Catégorie"),
  potOuTerre: champSaisi("Pot ou terre"),
  emplacement: champSaisi("Emplacement"),
  seuilDegats: champSaisi("Températures tolérées"),
  seuilMort: champSaisi("Températures tolérées"),
  seuilDegatsChaleur: champSaisi("Températures tolérées"),
  seuilMortChaleur: champSaisi("Températures tolérées"),
  ...champsInfos(),
  ...champsSoins(),
};
