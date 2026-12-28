/**
 * The previews' fictional data: « in the household's image » (decision of
 * 2026-10-10), never its real data. A couple and a young child, a house with a
 * veranda and a garden, a car, two rabbits. ⚠️ The repository is public: no
 * real first name, no town, no real date of anyone's life.
 *
 * Every date is relative to the day the preview is filled (decision of
 * 2026-10-12): a preview opened today shows échéances due, in notice, late and
 * done, whatever the day.
 *
 * Each entry goes through the same validation as the add form: the data cannot
 * hold what the app would refuse.
 */
import { LIBELLE_PREMIERE_IMMATRICULATION } from "@/lib/data/infos";
import { attributsPlante, type PotOuTerre } from "@/lib/data/plantes";
import {
  type Attribut,
  type EcheanceSaisie,
  echeanceSaisie,
  type GarantieSaisie,
  garantieSaisie,
  type NouvelleEcheance,
  type NouvelleFiche,
  nouvelleEcheance,
  nouvelleGarantie,
} from "@/lib/data/saisie";
import {
  LIBELLE_ESPECE,
  LIBELLE_NAISSANCE_ANIMAL,
  lireSoins,
  type SoinSaisi,
} from "@/lib/data/soins";
import type { DureeDeVie, NouvellePieceJointe } from "@/lib/data/store";
import type { TenueConsommable } from "@/lib/domain/entretien";
import {
  addDays,
  addMonths,
  type PlainDate,
  toISO,
} from "@/lib/domain/plain-date";
import { type CleSoin, SOINS_PAR_ESPECE } from "@/lib/domain/soins";

type Garantie = ReturnType<typeof nouvelleGarantie>;

/**
 * The fictional invoice, put once and for all in the previews' storage
 * (`housemate-previews`, 2026-10-16): every preview references it, none
 * uploads it.
 */
export const FACTURE_FICTIVE: Omit<NouvellePieceJointe, "ficheId"> = {
  nom: "Facture (fictive)",
  typeMime: "application/pdf",
  taille: 708,
  cle: "demo/facture-fictive.pdf",
};

export interface GarantieFictive {
  readonly garantie: Garantie;
  /** Its fiche's attachments (`ficheId` set on insertion). */
  readonly pieces: readonly Omit<NouvellePieceJointe, "ficheId">[];
}

export interface ConsommableFictif {
  readonly intitule: string;
  readonly duree: DureeDeVie;
  /** Its own tenue; `null`: the object's. */
  readonly tenue: TenueConsommable | null;
  readonly remplacements: readonly {
    readonly le: PlainDate;
    readonly compteur: number | null;
  }[];
}

export interface FicheFictive {
  readonly fiche: NouvelleFiche;
  /** The échéances of this fiche (`ficheId` set on insertion). */
  readonly echeances: readonly NouvelleEcheance[];
  /** The object's maintenance settings; `null`: the default ones. */
  readonly entretien: {
    readonly tenue: TenueConsommable;
    readonly seuil: number;
  } | null;
  /** The maintenance plan (§ 5.3), most often empty. */
  readonly consommables: readonly ConsommableFictif[];
  /** The fiche's counter readings. */
  readonly releves: readonly {
    readonly le: PlainDate;
    readonly valeur: number;
  }[];
  /** A pet's followed care, whose échéances are derived on insertion. */
  readonly soins: readonly SoinSaisi[];
}

export interface JeuFictif {
  /** The day everything is dated from. */
  readonly jour: PlainDate;
  readonly fiches: readonly FicheFictive[];
  readonly garanties: readonly GarantieFictive[];
  /** The échéances without a fiche: an appointment, a chore. */
  readonly echeances: readonly NouvelleEcheance[];
}

type Saisie = Partial<EcheanceSaisie> & Pick<EcheanceSaisie, "titre" | "motif">;

export function jeuFictif(today: PlainDate): JeuFictif {
  const jour = (n: number) => toISO(addDays(today, n));
  const echeance = (s: Saisie): NouvelleEcheance =>
    nouvelleEcheance(
      echeanceSaisie.parse({
        importance: "normal",
        tenue: "souple",
        toleranceJours: 3,
        preavisJours: 7,
        ...s,
      }),
    );
  const garantie = (
    s: GarantieSaisie,
    pieces: GarantieFictive["pieces"] = [],
  ): GarantieFictive => ({
    garantie: nouvelleGarantie(garantieSaisie.parse(s)),
    pieces,
  });
  const fiche = (
    nature: NouvelleFiche["nature"],
    titre: string,
    categorie: string,
    echeances: readonly NouvelleEcheance[] = [],
    attributs: readonly Attribut[] = [],
  ): FicheFictive => ({
    fiche: { nature, titre, categorie, attributs },
    echeances,
    entretien: null,
    consommables: [],
    releves: [],
    soins: [],
  });
  /** A rabbit and its care, each with the days since the last time. */
  const lapin = (
    titre: string,
    naissance: Attribut,
    depuis: Readonly<Partial<Record<CleSoin, number>>>,
  ): FicheFictive => {
    const champs = SOINS_PAR_ESPECE.Lapin.flatMap(({ cle, every }) => {
      const jours = depuis[cle];

      return jours === undefined
        ? []
        : [
            [`${cle}Suivi`, "on"],
            [`${cle}Nombre`, String(every.count)],
            [`${cle}Unite`, every.unit],
            [`${cle}Dernier`, jour(-jours)],
          ];
    });
    const soins = lireSoins("Lapin", Object.fromEntries(champs), today);

    /* c8 ignore next 3 -- the entries above are valid, the test checks it. */
    if (!soins.ok) {
      throw new Error(Object.values(soins.erreurs).join(" "));
    }

    return {
      ...fiche(
        "animal",
        titre,
        "Animaux",
        [],
        [texte(LIBELLE_ESPECE, "Lapin"), naissance],
      ),
      soins: soins.valeur,
    };
  };
  // Potted or in the ground, the location (§ 12.4) and the frost thresholds
  // (§ 12.2): enough to try the filter and the frost watch. Heat ones, on a
  // single plant: the frieze also shows a side left empty.
  const plante = (
    pot: PotOuTerre,
    emplacement: string,
    seuilDegats: number,
    seuilMort: number,
    chaleur?: { readonly degats: number; readonly mort: number },
  ) =>
    attributsPlante({
      pot,
      emplacement,
      seuilDegats,
      seuilMort,
      seuilDegatsChaleur: chaleur?.degats ?? null,
      seuilMortChaleur: chaleur?.mort ?? null,
    });
  const texte = (libelle: string, valeur: string): Attribut => ({
    libelle,
    type: "texte",
    valeur,
  });
  const date = (libelle: string, valeur: string): Attribut => ({
    libelle,
    type: "date",
    valeur,
  });

  return {
    jour: today,
    fiches: [
      {
        ...fiche(
          "vehicule",
          "La voiture",
          "Véhicule",
          [
            // Firm, in notice: its importance rises as it approaches (§ 3.8a).
            echeance({
              titre: "Contrôle technique",
              categorie: "Véhicule",
              motif: "once",
              date: jour(45),
              tenue: "ferme",
              toleranceJours: 0,
              preavisJours: 60,
            }),
            echeance({
              titre: "Révision de la voiture",
              categorie: "Véhicule",
              motif: "interval",
              date: jour(120),
              nombre: 1,
              unite: "year",
              preavisJours: 30,
            }),
          ],
          [
            texte("Immatriculation", "AA-000-AA"),
            date(
              LIBELLE_PREMIERE_IMMATRICULATION,
              toISO(addMonths(today, -70)),
            ),
            texte("Énergie", "Essence"),
            {
              libelle: "Puissance fiscale",
              type: "nombre",
              valeur: 5,
              unite: "CV",
            },
            { libelle: "Puissance", type: "nombre", valeur: 100, unite: "ch" },
          ],
        ),
        // About 40 km a day (§ 5.3, pace).
        releves: [
          { le: addDays(today, -730), valeur: 61_000 },
          { le: addDays(today, -365), valeur: 75_600 },
          { le: addDays(today, -150), valeur: 84_200 },
          { le: addDays(today, -20), valeur: 89_400 },
        ],
        // A car is kept on time: its consumables rise (§ 5.3).
        entretien: { tenue: "ferme", seuil: 0.075 },
        consommables: [
          // Limit at 91,000 km, 90,200 estimated: in notice, on the home screen.
          {
            intitule: "Vidange",
            tenue: null,
            duree: { compteur: 15_000, temps: { count: 1, unit: "year" } },
            remplacements: [{ le: addDays(today, -200), compteur: 76_000 }],
          },
          // Far off: only in « À venir », at an estimated date.
          {
            intitule: "Courroie de distribution",
            tenue: null,
            duree: { compteur: 120_000, temps: { count: 10, unit: "year" } },
            remplacements: [{ le: addMonths(today, -70), compteur: 0 }],
          },
          // Soft despite the firm car: late, but without rising.
          {
            intitule: "Essuie-glaces",
            tenue: "souple",
            duree: { compteur: null, temps: { count: 1, unit: "year" } },
            remplacements: [{ le: addDays(today, -380), compteur: null }],
          },
        ],
      },
      fiche(
        "plante",
        "Le citronnier en pot",
        "Jardin",
        [
          // Since the last time (pattern 4): in notice.
          echeance({
            titre: "Engrais du citronnier",
            categorie: "Jardin",
            motif: "sinceCompletion",
            date: jour(-13),
            nombre: 15,
            unite: "day",
          }),
          echeance({
            titre: "Rentrer le citronnier sous abri",
            categorie: "Jardin",
            motif: "annual",
            date: jour(5),
            tenue: "ferme",
            importance: "important",
            toleranceJours: 2,
            preavisJours: 14,
          }),
        ],
        plante("En pot", "Extérieur", -5, -10),
      ),
      fiche(
        "plante",
        "Le laurier rose",
        "Jardin",
        [
          echeance({
            titre: "Hivernage du laurier rose",
            categorie: "Jardin",
            motif: "once",
            date: jour(30),
            preavisJours: 10,
          }),
        ],
        plante("En pot", "Véranda", 0, -5, { degats: 38, mort: 45 }),
      ),
      fiche(
        "plante",
        "Le rosier grimpant",
        "Jardin",
        [
          // Done three days ago: in the summary.
          echeance({
            titre: "Fleurs fanées du rosier",
            categorie: "Jardin",
            motif: "sinceCompletion",
            date: jour(-3),
            nombre: 15,
            unite: "day",
          }),
        ],
        plante("En terre", "Extérieur", -20, -25),
      ),
      fiche(
        "equipement",
        "La chaudière",
        "Maison",
        [
          echeance({
            titre: "Entretien annuel de la chaudière",
            categorie: "Maison",
            motif: "interval",
            date: jour(70),
            nombre: 1,
            unite: "year",
            tenue: "ferme",
            importance: "important",
            toleranceJours: 0,
            preavisJours: 30,
          }),
        ],
        [
          texte("Marque", "Marque fictive"),
          date("Mise en service", toISO(addMonths(today, -40))),
        ],
      ),
      fiche("equipement", "Le détecteur de fumée", "Maison", [
        // Critical and to do: rank 1 of the home screen, above everything.
        echeance({
          titre: "Changer la pile du détecteur de fumée",
          categorie: "Maison",
          motif: "sinceCompletion",
          date: toISO(addDays(addMonths(today, -12), -2)),
          nombre: 1,
          unite: "year",
          tenue: "ferme",
          importance: "critique",
          toleranceJours: 7,
        }),
      ]),
      fiche("equipement", "L'aspirateur", "Nettoyage", [
        // Due for a few days: to do, rank 3 of the home screen.
        echeance({
          titre: "Changer le filtre de l'aspirateur",
          categorie: "Maison",
          motif: "sinceCompletion",
          date: toISO(addDays(addMonths(today, -3), -4)),
          nombre: 3,
          unite: "month",
          toleranceJours: 7,
        }),
      ]),
      fiche("contrat", "Le contrat d'électricité", "Administratif", [
        echeance({
          titre: "Comparer les offres d'électricité",
          categorie: "Administratif",
          motif: "annual",
          date: jour(200),
          importance: "memoire",
          preavisJours: 30,
        }),
      ]),
      fiche("contrat", "L'assurance habitation", "Administratif", [
        echeance({
          titre: "Comparer l'assurance habitation",
          categorie: "Administratif",
          motif: "annual",
          date: jour(100),
          preavisJours: 30,
        }),
      ]),
      fiche("personne", "Mamie", "Fêtes", [
        echeance({
          titre: "Anniversaire de Mamie",
          categorie: "Fêtes",
          motif: "annual",
          date: jour(25),
          importance: "important",
          preavisJours: 21,
        }),
      ]),
      fiche(
        "document",
        "Le passeport",
        "Administratif",
        [
          // Far off: only in « À venir ».
          echeance({
            titre: "Renouveler le passeport",
            categorie: "Administratif",
            motif: "once",
            date: toISO(addMonths(today, 18)),
            tenue: "ferme",
            importance: "important",
            toleranceJours: 0,
            preavisJours: 60,
          }),
        ],
        [date("Date d'expiration", toISO(addMonths(today, 24)))],
      ),
      // The vaccine and the claws fall on the same day for both; one birth has
      // its day, the other only its month.
      lapin(
        "Noisette",
        date(LIBELLE_NAISSANCE_ANIMAL, toISO(addMonths(today, -50))),
        { vaccin: 350, griffes: 40, vermifuge: 60 },
      ),
      lapin(
        "Réglisse",
        {
          libelle: LIBELLE_NAISSANCE_ANIMAL,
          type: "mois",
          valeur: toISO(addMonths(today, -14)).slice(0, 7),
        },
        { vaccin: 350, griffes: 40 },
      ),
      fiche("lieu", "La véranda", "Maison"),
    ],
    garanties: [
      // End of warranty in three weeks: in notice, as a memo.
      garantie(
        {
          titre: "Le lave-linge",
          marque: "Marque fictive",
          modele: null,
          categorie: "Nettoyage",
          dateAchat: toISO(addDays(addMonths(today, -24), 21)),
          dureeNombre: 2,
          dureeUnite: "year",
        },
        [FACTURE_FICTIVE],
      ),
      garantie({
        titre: "La balance de cuisine",
        marque: null,
        modele: null,
        categorie: "Cuisine",
        dateAchat: jour(-60),
        dureeNombre: 2,
        dureeUnite: "year",
      }),
    ],
    echeances: [
      echeance({
        titre: "Changer les draps",
        categorie: "Maison",
        motif: "sinceCompletion",
        date: jour(-10),
        nombre: 2,
        unite: "week",
      }),
      // Critical, in notice: at the top of rank 4.
      echeance({
        titre: "Rendez-vous de vaccination de l'enfant",
        categorie: "Santé",
        motif: "once",
        date: jour(20),
        tenue: "ferme",
        importance: "critique",
        toleranceJours: 0,
        preavisJours: 30,
      }),
      // Firm and overdue: late, rank 3. A one-off échéance with a past date
      // could not be: no occurrence is looked for before the day of creation,
      // which is today.
      echeance({
        titre: "Purger les radiateurs",
        categorie: "Maison",
        motif: "sinceCompletion",
        date: toISO(addDays(addMonths(today, -12), -20)),
        nombre: 1,
        unite: "year",
        tenue: "ferme",
        toleranceJours: 7,
      }),
      echeance({
        titre: "Détartrer la cafetière",
        categorie: "Cuisine",
        motif: "sinceCompletion",
        date: jour(-40),
        nombre: 1,
        unite: "month",
      }),
      // Far off: only in « À venir », and in « le prochain rendez-vous ».
      echeance({
        titre: "Renouveler le nom de domaine",
        categorie: "Administratif",
        motif: "once",
        date: jour(300),
        tenue: "ferme",
        importance: "important",
        toleranceJours: 0,
        preavisJours: 30,
      }),
    ],
  };
}
