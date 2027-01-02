import { describe, expect, it } from "vitest";
import {
  avecInfos,
  avecMarqueConnue,
  echeancesDerivees,
  horsInfos,
  INFOS,
  infosDe,
  lireInfos as lireInfosLe,
  prochainControle,
  valeursInfos,
} from "@/lib/data/infos";
import type { Attribut } from "@/lib/data/saisie";
import { NATURES } from "@/lib/data/views";
import type { PeriodeArrosage } from "@/lib/domain/arrosage";
import { fromISO } from "@/lib/domain/plain-date";

const TODAY = fromISO("2026-12-28");

const lireInfos = (
  nature: Parameters<typeof lireInfosLe>[0],
  champs: Parameters<typeof lireInfosLe>[1],
  actuels?: readonly Attribut[],
) => lireInfosLe(nature, champs, TODAY, actuels);

const tele: Attribut[] = [
  { libelle: "Marque", type: "texte", valeur: "Samsung" },
  { libelle: "Date d'achat", type: "date", valeur: "2025-03-12" },
  {
    libelle: "Durée de garantie",
    type: "duree",
    valeur: { count: 2, unit: "year" },
  },
];

describe("INFOS", () => {
  it("donne à chaque nature des champs aux noms uniques", () => {
    for (const nature of NATURES) {
      const cles = INFOS[nature].map(c => c.cle);

      expect(new Set(cles).size).toBe(cles.length);
    }
  });

  it("suit le tableau du SPEC, sans le lieu", () => {
    expect(INFOS.equipement.map(c => c.libelle)).toEqual([
      "Marque",
      "Modèle",
      "N° de série",
      "Date d'achat",
      "Durée de garantie",
    ]);
    expect(INFOS.contrat.map(c => c.type)).toEqual([
      "date",
      "duree",
      "montant",
    ]);
    expect(INFOS.personne.map(c => c.type)).toEqual(["jour"]);
    expect(INFOS.lieu).toEqual([]);
  });
});

describe("lireInfos", () => {
  it("rend les infos remplies, dans l'ordre de la nature", () => {
    expect(
      lireInfos("equipement", {
        dureeGarantieNombre: "2",
        dureeGarantieUnite: "year",
        marque: " Samsung ",
        modele: "",
        numeroSerie: "   ",
        dateAchat: "2025-03-12",
        titre: "La télé",
      }),
    ).toEqual({ ok: true, valeur: tele });
  });

  it("ne garde rien d'une fiche laissée vide", () => {
    expect(lireInfos("document", { emission: "", expiration: "" })).toEqual({
      ok: true,
      valeur: [],
    });
    expect(lireInfos("lieu", {})).toEqual({ ok: true, valeur: [] });
  });

  it("lit un montant écrit à la française", () => {
    expect(
      lireInfos("contrat", {
        montant: "1 234,567 €",
        preavisNombre: "2",
        preavisUnite: "month",
      }),
    ).toEqual({
      ok: true,
      valeur: [
        {
          libelle: "Préavis de résiliation",
          type: "duree",
          valeur: { count: 2, unit: "month" },
        },
        { libelle: "Montant", type: "montant", valeur: 1234.57 },
      ],
    });
  });

  it("ignore une unité sans nombre", () => {
    expect(
      lireInfos("contrat", { preavisNombre: "", preavisUnite: "month" }),
    ).toEqual({ ok: true, valeur: [] });
  });

  it("dit ce qui ne va pas, champ par champ", () => {
    expect(
      lireInfos("contrat", {
        anniversaire: "2026-02-30",
        preavisNombre: "1,5",
        montant: "beaucoup",
      }),
    ).toEqual({
      ok: false,
      erreurs: {
        anniversaire: "Date invalide.",
        preavisNombre: "Un nombre entier est attendu.",
        montant: "Un montant est attendu, comme 12,50.",
      },
    });
    expect(lireInfos("contrat", { montant: "-3" })).toMatchObject({
      erreurs: { montant: "Un montant ne peut pas être négatif." },
    });
    expect(lireInfos("animal", { puce: "x".repeat(121) })).toMatchObject({
      erreurs: { puce: "120 caractères au plus." },
    });
  });
});

describe("la carte grise (12/12/2026)", () => {
  it("suit les cases du certificat, la date B renommée", () => {
    expect(INFOS.vehicule.map(c => c.libelle)).toEqual([
      "Immatriculation",
      "1re immatriculation",
      "Date du certificat",
      "Énergie",
      "Puissance fiscale",
      "Puissance",
      "N° d'identification (VIN)",
    ]);
  });

  it("lit les puissances avec leur unité, l'énergie comme un texte", () => {
    expect(
      lireInfos("vehicule", {
        energie: "Essence",
        puissanceFiscale: "5",
        puissance: "100",
        vin: " ",
      }),
    ).toEqual({
      ok: true,
      valeur: [
        { libelle: "Énergie", type: "texte", valeur: "Essence" },
        {
          libelle: "Puissance fiscale",
          type: "nombre",
          valeur: 5,
          unite: "CV",
        },
        { libelle: "Puissance", type: "nombre", valeur: 100, unite: "ch" },
      ],
    });
  });

  it("refuse une énergie inconnue et une puissance hors bornes", () => {
    expect(
      lireInfos("vehicule", {
        energie: "Vapeur",
        puissanceFiscale: "0",
        puissance: "73,5",
      }),
    ).toMatchObject({
      ok: false,
      erreurs: {
        energie: "Valeur inconnue.",
        puissanceFiscale: "Un nombre entier entre 1 et 999.",
        puissance: "Un nombre entier entre 1 et 2000.",
      },
    });
  });

  it("retrouve et pré-remplit l'énergie et les puissances", () => {
    const attributs: Attribut[] = [
      { libelle: "Puissance", type: "nombre", valeur: 100, unite: "ch" },
      { libelle: "Énergie", type: "texte", valeur: "Diesel" },
    ];

    expect(infosDe(attributs, "vehicule")).toEqual([
      attributs[1],
      attributs[0],
    ]);
    expect(valeursInfos(attributs, "vehicule")).toEqual({
      energie: "Diesel",
      puissance: "100",
    });
  });
});

describe("sur la fiche", () => {
  const autres: Attribut[] = [
    { libelle: "Couleur", type: "texte", valeur: "Noire" },
    { libelle: "Marque", type: "texte", valeur: "Sony" },
  ];

  it("remplace les infos de la nature, garde les autres attributs", () => {
    expect(avecInfos(autres, "equipement", tele)).toEqual([
      ...tele,
      { libelle: "Couleur", type: "texte", valeur: "Noire" },
    ]);
    expect(avecInfos(autres, "equipement", [])).toEqual([autres[0]]);
  });

  it("sépare les infos des autres attributs", () => {
    const attributs = [autres[0] as Attribut, ...tele];

    expect(infosDe(attributs, "equipement")).toEqual(tele);
    expect(horsInfos(attributs, "equipement")).toEqual([autres[0]]);
  });

  it("pré-remplit le formulaire", () => {
    expect(
      valeursInfos(
        [...tele, { libelle: "Montant", type: "montant", valeur: 9.9 }],
        "equipement",
      ),
    ).toEqual({
      marque: "Samsung",
      dateAchat: "2025-03-12",
      dureeGarantieNombre: "2",
      dureeGarantieUnite: "year",
    });
    expect(
      valeursInfos(
        [{ libelle: "Montant", type: "montant", valeur: 9.9 }],
        "contrat",
      ),
    ).toEqual({ montant: "9,9" });
  });

  it("ramène la marque à celle du foyer", () => {
    expect(avecMarqueConnue(tele, ["SAMSUNG"])[0]).toEqual({
      libelle: "Marque",
      type: "texte",
      valeur: "SAMSUNG",
    });
    expect(avecMarqueConnue(tele, [])).toEqual(tele);
  });
});

describe("echeancesDerivees", () => {
  it("⚠️ dérive la fin de garantie d'un équipement (§ 5.2)", () => {
    expect(echeancesDerivees("equipement", "La télé", tele)).toEqual([
      {
        source: "Date d'achat",
        titre: "Fin de garantie — La télé",
        recurrence: {
          kind: "derived",
          sourceDate: "2025-03-12",
          offset: { count: 2, unit: "year" },
          source: "Date d'achat",
        },
        toleranceJours: 0,
        preavisJours: 30,
        tenue: "souple",
        importance: "memoire",
        rappels: [],
        notifier: null,
      },
    ]);
  });

  it("n'en dérive pas sans la date d'achat ou la durée", () => {
    expect(
      echeancesDerivees("equipement", "La télé", tele.slice(0, 2)),
    ).toEqual([]);
    expect(
      echeancesDerivees("equipement", "La télé", [
        tele[0] as Attribut,
        tele[2] as Attribut,
      ]),
    ).toEqual([]);
  });

  describe("l'arrosage d'une plante (13/12/2026, option A)", () => {
    const arrosage = (valeur: PeriodeArrosage[]): Attribut[] => [
      { libelle: "Arrosage", type: "arrosage", valeur },
    ];
    const ete: PeriodeArrosage = {
      du: 5,
      au: 10,
      volume: "copieux",
      every: { count: 3, unit: "week" },
    };

    it("⚠️ fait naître un rappel « Arroser » par période d'au moins 14 jours", () => {
      expect(
        echeancesDerivees("plante", "Citronnier", arrosage([ete])),
      ).toEqual([
        {
          source: "Arrosage 5",
          titre: "Arroser — Citronnier (copieux)",
          recurrence: {
            kind: "seasonal",
            every: { count: 3, unit: "week" },
            season: [0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0],
            startDay: 1,
            source: "Arrosage 5",
          },
          toleranceJours: 0,
          preavisJours: 0,
          tenue: "souple",
          importance: "normal",
          rappels: [],
          notifier: null,
        },
      ]);
    });

    it("ne fait pas naître de rappel sous 14 jours : on s'en souvient", () => {
      expect(
        echeancesDerivees(
          "plante",
          "Citronnier",
          arrosage([{ ...ete, every: { count: 13, unit: "day" } }]),
        ),
      ).toEqual([]);
    });

    it("prend un rappel par période, chacune avec sa source", () => {
      const hiver: PeriodeArrosage = {
        du: 11,
        au: 4,
        volume: "leger",
        every: { count: 4, unit: "week" },
      };

      expect(
        echeancesDerivees("plante", "Citronnier", arrosage([ete, hiver])).map(
          e => [e.source, e.titre],
        ),
      ).toEqual([
        ["Arrosage 5", "Arroser — Citronnier (copieux)"],
        ["Arrosage 11", "Arroser — Citronnier (léger)"],
      ]);
    });

    it("⚠️ une période de douze mois est un intervalle à date fixe", () => {
      const [rappel] = echeancesDerivees(
        "plante",
        "Cactus",
        arrosage([{ ...ete, du: 1, au: 12 }]),
      );

      expect(rappel?.recurrence).toEqual({
        kind: "interval",
        anchor: "2000-01-01",
        every: { count: 3, unit: "week" },
        source: "Arrosage 1",
      });
    });

    it("n'en dérive pas d'une plante sans arrosage", () => {
      expect(echeancesDerivees("plante", "Cactus", [])).toEqual([]);
    });
  });

  it("fait renouveler un document trois mois avant son expiration", () => {
    expect(
      echeancesDerivees("document", "Le passeport", [
        { libelle: "Date d'expiration", type: "date", valeur: "2031-05-01" },
      ]),
    ).toEqual([
      {
        source: "Date d'expiration",
        titre: "Renouveler — Le passeport",
        recurrence: {
          kind: "once",
          on: "2031-05-01",
          source: "Date d'expiration",
        },
        toleranceJours: 0,
        preavisJours: 90,
        tenue: "ferme",
        importance: "important",
        rappels: [],
        notifier: null,
      },
    ]);
    expect(echeancesDerivees("document", "Le passeport", [])).toEqual([]);
  });

  it("⚠️ dérive le contrôle technique de la 1re immatriculation", () => {
    expect(
      echeancesDerivees("vehicule", "La Clio", [
        { libelle: "1re immatriculation", type: "date", valeur: "2024-02-29" },
      ]),
    ).toEqual([
      {
        source: "1re immatriculation",
        titre: "Contrôle technique — La Clio",
        // 4 years after — 2028 is a leap year, 29 February holds; then
        // 2 years after the last one taken.
        recurrence: {
          kind: "sinceCompletion",
          after: { count: 2, unit: "year" },
          firstOn: "2028-02-29",
          source: "1re immatriculation",
        },
        toleranceJours: 0,
        preavisJours: 60,
        tenue: "ferme",
        importance: "important",
        rappels: [],
        notifier: null,
      },
    ]);
    expect(echeancesDerivees("vehicule", "La Clio", [])).toEqual([]);
  });

  it("ne dérive rien d'un contrat pour l'instant (§ 4.8)", () => {
    expect(
      echeancesDerivees("contrat", "L'assurance", [
        { libelle: "Date anniversaire", type: "date", valeur: "2026-03-01" },
      ]),
    ).toEqual([]);
  });
});

describe("le contrôle technique", () => {
  it("⚠️ le prochain tombe 2 ans après le plus récent des contrôles", () => {
    const d = fromISO;

    expect(prochainControle(d("2025-11-20"), null)).toEqual(d("2027-11-20"));
    expect(prochainControle(d("2025-11-20"), d("2023-11-02"))).toEqual(
      d("2027-11-20"),
    );
    // An older inspection entered after the fact does not push the next one back.
    expect(prochainControle(d("2021-11-10"), d("2025-11-20"))).toEqual(
      d("2027-11-20"),
    );
  });
});

describe("une date de naissance", () => {
  const lue = (champs: Record<string, string>) => lireInfos("personne", champs);

  it("se lit avec ou sans l'année", () => {
    expect(
      lue({ naissanceJour: "12", naissanceMois: "3", naissanceAnnee: "1958" }),
    ).toEqual({
      ok: true,
      valeur: [
        {
          libelle: "Date de naissance",
          type: "jour",
          valeur: { jour: 12, mois: 3, annee: 1958 },
        },
      ],
    });
    expect(lue({ naissanceJour: "29", naissanceMois: "2" })).toEqual({
      ok: true,
      valeur: [
        {
          libelle: "Date de naissance",
          type: "jour",
          valeur: { jour: 29, mois: 2, annee: null },
        },
      ],
    });
    expect(lue({ naissanceJour: "", naissanceMois: "" })).toEqual({
      ok: true,
      valeur: [],
    });
  });

  it.each([
    [{ naissanceJour: "12" }, "Le jour et le mois sont nécessaires."],
    [{ naissanceMois: "3" }, "Le jour et le mois sont nécessaires."],
    [{ naissanceAnnee: "1958" }, "Le jour et le mois sont nécessaires."],
    [{ naissanceJour: "31", naissanceMois: "4" }, "Ce jour n'existe pas."],
    [
      { naissanceJour: "29", naissanceMois: "2", naissanceAnnee: "2023" },
      "Ce jour n'existe pas.",
    ],
    [{ naissanceJour: "32", naissanceMois: "1" }, "Un jour entre 1 et 31."],
    [{ naissanceJour: "1", naissanceMois: "13" }, "Un mois entre 1 et 12."],
    [
      { naissanceJour: "1", naissanceMois: "1", naissanceAnnee: "1800" },
      "Une année entre 1900 et 2100.",
    ],
  ])("refuse %o", (champs, message) => {
    const lu = lue(champs);

    expect(lu.ok).toBe(false);
    expect(Object.values(lu.ok ? {} : lu.erreurs)).toContain(message);
  });

  it("pré-remplit le formulaire", () => {
    expect(
      valeursInfos(
        [
          {
            libelle: "Date de naissance",
            type: "jour",
            valeur: { jour: 12, mois: 3, annee: null },
          },
        ],
        "personne",
      ),
    ).toEqual({ naissanceJour: "12", naissanceMois: "3", naissanceAnnee: "" });
    expect(
      valeursInfos(
        [
          {
            libelle: "Date de naissance",
            type: "jour",
            valeur: { jour: 1, mois: 1, annee: 1990 },
          },
        ],
        "personne",
      ),
    ).toEqual({
      naissanceJour: "1",
      naissanceMois: "1",
      naissanceAnnee: "1990",
    });
  });
});

describe("un animal (14/12/2026)", () => {
  const lire = (champs: Record<string, string>) => lireInfos("animal", champs);

  it("commence par l'espèce", () => {
    expect(INFOS.animal.map(c => c.libelle)).toEqual([
      "Espèce",
      "Naissance",
      "Vétérinaire",
      "N° de puce",
    ]);
    expect(lire({ espece: "Lapin" })).toEqual({
      ok: true,
      valeur: [{ libelle: "Espèce", type: "texte", valeur: "Lapin" }],
    });
    expect(lire({ espece: "Dragon" }).ok).toBe(false);
  });

  it.each([
    [{ naissanceJour: "1" }, { type: "date", valeur: "2020-06-01" }],
    [{ naissanceJour: "" }, { type: "mois", valeur: "2020-06" }],
  ] as const)(
    "⚠️ garde la naissance avec ou sans le jour : %o",
    (jour, garde) => {
      const attributs: Attribut[] = [{ libelle: "Naissance", ...garde }];
      const lu = lire({ naissanceMois: "6", naissanceAnnee: "2020", ...jour });

      expect(lu).toEqual({ ok: true, valeur: attributs });
      expect(infosDe(attributs, "animal")).toEqual(attributs);
      expect(valeursInfos(attributs, "animal")).toEqual({
        naissanceMois: "6",
        naissanceAnnee: "2020",
        ...jour,
      });
      expect(avecInfos(attributs, "animal", [])).toEqual([]);
    },
  );

  it("⚠️ un formulaire d'avant l'espèce n'efface ni elle, ni la naissance", () => {
    const attributs: Attribut[] = [
      { libelle: "Espèce", type: "texte", valeur: "Lapin" },
      { libelle: "Naissance", type: "date", valeur: "2020-06-01" },
    ];

    expect(
      lireInfos("animal", { naissance: "2020-06-01", puce: "" }, attributs),
    ).toEqual({ ok: true, valeur: attributs });
    expect(lireInfos("animal", { naissance: "" }, attributs)).toEqual({
      ok: true,
      valeur: attributs.slice(0, 1),
    });
    // Today's form can empty it.
    expect(lireInfos("animal", { espece: "" }, attributs)).toEqual({
      ok: true,
      valeur: [],
    });
  });

  it("⚠️ garde l'espèce hors liste d'une ancienne plante, elle seule", () => {
    const attributs: Attribut[] = [
      { libelle: "Espèce", type: "texte", valeur: "Lapin nain" },
    ];

    expect(lireInfos("animal", { espece: "Lapin nain" }, attributs)).toEqual({
      ok: true,
      valeur: attributs,
    });
    expect(lireInfos("animal", { espece: "Dragon" }, attributs)).toEqual({
      ok: false,
      erreurs: { espece: "Valeur inconnue." },
    });
  });

  it("laisse la naissance vide", () => {
    expect(lire({ naissanceJour: "", naissanceMois: "" })).toEqual({
      ok: true,
      valeur: [],
    });
    expect(valeursInfos([], "animal")).toEqual({});
  });

  const SANS_MOIS = "Le mois et l'année sont nécessaires.";

  it.each([
    [{ naissanceJour: "3" }, { naissanceMois: SANS_MOIS }],
    [{ naissanceMois: "3" }, { naissanceMois: SANS_MOIS }],
    [{ naissanceAnnee: "2020" }, { naissanceMois: SANS_MOIS }],
    [
      { naissanceJour: "29", naissanceMois: "2", naissanceAnnee: "2023" },
      { naissanceJour: "Ce jour n'existe pas." },
    ],
  ])("refuse %o", (champs, erreurs) => {
    expect(lire(champs as Record<string, string>)).toEqual({
      ok: false,
      erreurs,
    });
  });

  it.each([
    [{ naissanceMois: "6", naissanceAnnee: "2062" }],
    [{ naissanceMois: "1", naissanceAnnee: "2027" }],
    [{ naissanceJour: "29", naissanceMois: "12", naissanceAnnee: "2026" }],
  ])("⚠️ refuse une naissance à venir : %o", champs => {
    expect(lire(champs as Record<string, string>)).toEqual({
      ok: false,
      erreurs: { naissanceMois: "La date ne peut pas être dans le futur." },
    });
  });

  it("accepte une naissance du jour, ou du mois en cours", () => {
    const mois = { naissanceMois: "12", naissanceAnnee: "2026" };

    expect(lire(mois).ok).toBe(true);
    expect(lire({ ...mois, naissanceJour: "28" }).ok).toBe(true);
  });

  it("⚠️ borne le préavis d'un soin rapproché", () => {
    expect(
      echeancesDerivees("animal", "Noisette", [
        {
          libelle: "Soins suivis",
          type: "soins",
          valeur: [
            {
              cle: "vaccin",
              every: { count: 3, unit: "week" },
              premier: "2026-12-28",
            },
          ],
        },
      ]),
    ).toMatchObject([{ preavisJours: 10 }]);
  });

  it("⚠️ dérive une échéance par soin suivi", () => {
    const attributs: Attribut[] = [
      {
        libelle: "Soins suivis",
        type: "soins",
        valeur: [
          {
            cle: "vaccin",
            every: { count: 1, unit: "year" },
            premier: "2027-05-03",
          },
          {
            cle: "griffes",
            every: { count: 6, unit: "week" },
            premier: "2027-01-02",
          },
        ],
      },
    ];

    expect(echeancesDerivees("animal", "Noisette", attributs)).toEqual([
      {
        source: "Soin vaccin",
        titre: "Vaccin — Noisette",
        recurrence: {
          kind: "sinceCompletion",
          after: { count: 1, unit: "year" },
          firstOn: "2027-05-03",
          source: "Soin vaccin",
        },
        toleranceJours: 0,
        preavisJours: 30,
        tenue: "ferme",
        importance: "important",
        rappels: [],
        notifier: null,
      },
      {
        source: "Soin griffes",
        titre: "Griffes — Noisette",
        recurrence: {
          kind: "sinceCompletion",
          after: { count: 6, unit: "week" },
          firstOn: "2027-01-02",
          source: "Soin griffes",
        },
        toleranceJours: 0,
        preavisJours: 3,
        tenue: "souple",
        importance: "normal",
        rappels: [],
        notifier: null,
      },
    ]);
    expect(echeancesDerivees("lieu", "Noisette", attributs)).toEqual([]);
  });
});
