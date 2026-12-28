import { describe, expect, it } from "vitest";
import {
  achatValide,
  arrosageSaisie,
  avecEntretien,
  CATEGORIES_DE_DEPART,
  categorieConnue,
  categoriesProposees,
  champsIntervention,
  controleSaisie,
  dureeDeVie,
  echeanceSaisie,
  emplacementConnu,
  emplacementsProposes,
  entretienSaisie,
  entretienValide,
  erreursDesRappels,
  ficheSaisie,
  garantieSaisie,
  interventionSaisie,
  interventionValide,
  LIGNES_MAX,
  lire,
  marqueConnue,
  marquesConnues,
  marquesSuggerees,
  nouvelleEcheance,
  nouvelleGarantie,
  planteSaisie,
  RAPPEL_PASSE,
  RAPPELS_MAX,
  rappelsDejaPasses,
  remplacementSaisie,
  remplacementValide,
  SUGGESTIONS_MAX,
  soinsSaisie,
  titreSaisie,
  visiteSaisie,
  visiteValide,
} from "@/lib/data/saisie";
import { fromISO } from "@/lib/domain/plain-date";

/** A field set to `undefined` is absent from the form. */
const echeance = (champs: Record<string, string | undefined>) =>
  lire(
    echeanceSaisie,
    Object.fromEntries(
      Object.entries({
        titre: "Purger les radiateurs",
        importance: "normal",
        tenue: "souple",
        toleranceJours: "3",
        preavisJours: "7",
        motif: "once",
        date: "2026-11-01",
        ...champs,
      }).filter(([, v]) => v !== undefined),
    ),
  );

describe("fiche vierge", () => {
  it("accepte une nature, un nom et une catégorie facultative", () => {
    expect(
      lire(ficheSaisie, {
        nature: "plante",
        titre: " Le citronnier ",
        categorie: "",
      }),
    ).toEqual({
      ok: true,
      valeur: {
        nature: "plante",
        titre: "Le citronnier",
        categorie: null,
        potOuTerre: null,
        emplacement: null,
        seuilDegats: null,
        seuilMort: null,
        seuilDegatsChaleur: null,
        seuilMortChaleur: null,
      },
    });
  });

  it("lit en pot / en terre et l'emplacement d'une plante (§ 12.4)", () => {
    expect(
      lire(ficheSaisie, {
        nature: "plante",
        titre: "Le citronnier",
        potOuTerre: "En pot",
        emplacement: " Véranda ",
      }),
    ).toMatchObject({
      ok: true,
      valeur: { potOuTerre: "En pot", emplacement: "Véranda" },
    });
    expect(
      lire(ficheSaisie, { nature: "plante", titre: "x", potOuTerre: "En bac" }),
    ).toMatchObject({ ok: false, erreurs: { potOuTerre: "Choix inconnu." } });
  });

  it("lit les seuils de gel, au dixième, virgule et signe moins compris (§ 12.2)", () => {
    expect(
      lire(planteSaisie, {
        seuilDegats: " −2,46 ",
        seuilMort: "-10",
      }),
    ).toMatchObject({
      ok: true,
      valeur: { seuilDegats: -2.5, seuilMort: -10 },
    });
    expect(
      lire(planteSaisie, { seuilDegats: "", seuilMort: "-5" }),
    ).toMatchObject({
      ok: true,
      valeur: { seuilDegats: null, seuilMort: -5 },
    });
    expect(lire(planteSaisie, { seuilDegats: "gel" })).toMatchObject({
      ok: false,
      erreurs: { seuilDegats: "Une température est attendue." },
    });
    expect(lire(planteSaisie, { seuilDegats: "-45.5" })).toMatchObject({
      ok: false,
      erreurs: { seuilDegats: "−45 °C au moins." },
    });
    expect(lire(planteSaisie, { seuilMortChaleur: "61" })).toMatchObject({
      ok: false,
      erreurs: { seuilMortChaleur: "60 °C au plus." },
    });
    expect(
      lire(planteSaisie, { seuilDegatsChaleur: "38", seuilMortChaleur: "45" }),
    ).toMatchObject({
      ok: true,
      valeur: { seuilDegatsChaleur: 38, seuilMortChaleur: 45 },
    });
  });

  it("refuse un seuil de mort au-dessus de celui des dégâts", () => {
    const erreurs = {
      ok: false,
      erreurs: { seuilMort: "Le seuil de mort est sous celui des dégâts." },
    };

    expect(
      lire(planteSaisie, { seuilDegats: "-5", seuilMort: "0" }),
    ).toMatchObject(erreurs);
    expect(
      lire(ficheSaisie, {
        nature: "plante",
        titre: "x",
        seuilDegats: "-5",
        seuilMort: "0",
      }),
    ).toMatchObject(erreurs);
    expect(
      lire(planteSaisie, { seuilDegats: "-5", seuilMort: "-5" }),
    ).toMatchObject(erreurs);
  });

  it("refuse, à la chaleur, une mort sous les dégâts", () => {
    expect(
      lire(planteSaisie, { seuilDegatsChaleur: "45", seuilMortChaleur: "40" }),
    ).toMatchObject({ ok: false });
    expect(
      lire(planteSaisie, { seuilDegatsChaleur: "45", seuilMortChaleur: "45" }),
    ).toMatchObject({
      ok: false,
      erreurs: {
        seuilMortChaleur:
          "À la chaleur, le seuil de mort est au-dessus de celui des dégâts.",
      },
    });
  });

  it("refuse un gel qui ne reste pas sous la chaleur", () => {
    const erreurs = {
      ok: false,
      erreurs: {
        seuilDegatsChaleur:
          "Les seuils de chaleur sont au-dessus de ceux du gel.",
      },
    };

    expect(
      lire(planteSaisie, { seuilDegats: "10", seuilDegatsChaleur: "10" }),
    ).toMatchObject(erreurs);
    // A side reduced to its death threshold counts too.
    expect(
      lire(planteSaisie, { seuilMort: "20", seuilMortChaleur: "15" }),
    ).toMatchObject(erreurs);
    expect(
      lire(planteSaisie, { seuilDegats: "0", seuilMortChaleur: "40" }),
    ).toMatchObject({ ok: true });
  });

  it("renomme : même règle que le nom à la création", () => {
    expect(lire(titreSaisie, { titre: " Le citronnier " })).toEqual({
      ok: true,
      valeur: { titre: "Le citronnier" },
    });
    expect(lire(titreSaisie, { titre: "" })).toMatchObject({
      ok: false,
      erreurs: { titre: "Un nom est nécessaire." },
    });
  });

  it("refuse un nom vide et une nature inconnue, en le disant", () => {
    expect(lire(ficheSaisie, { nature: "robot", titre: "  " })).toEqual({
      ok: false,
      erreurs: { nature: "Nature inconnue.", titre: "Un nom est nécessaire." },
    });
  });

  it("refuse un nom trop long", () => {
    const r = lire(ficheSaisie, { nature: "lieu", titre: "x".repeat(121) });

    expect(r).toMatchObject({ ok: false, erreurs: { titre: /120/ } });
  });
});

describe("échéance, tenue ferme", () => {
  it("n'a pas de tolérance, même si le champ en porte une", () => {
    const ferme = echeance({ tenue: "ferme", toleranceJours: "5" });
    const sansChamp = echeance({ tenue: "ferme", toleranceJours: undefined });
    const souple = echeance({ toleranceJours: undefined });

    expect(ferme.ok && nouvelleEcheance(ferme.valeur).toleranceJours).toBe(0);
    expect(
      sansChamp.ok && nouvelleEcheance(sansChamp.valeur).toleranceJours,
    ).toBe(0);
    expect(souple.ok && nouvelleEcheance(souple.valeur).toleranceJours).toBe(0);
  });
});

describe("échéance, un mois ou une saison au lieu d'une date", () => {
  const valeur = (champs: Record<string, string | undefined>) => {
    const r = echeance({ date: undefined, ...champs });

    if (!r.ok) {
      throw new Error(JSON.stringify(r.erreurs));
    }

    return nouvelleEcheance(r.valeur);
  };

  it("une seule fois en mars : du 1er au 31, ferme ou non", () => {
    expect(
      valeur({ precision: "mois", mois: "3", annee: "2027", tenue: "ferme" }),
    ).toMatchObject({
      recurrence: { kind: "once", on: "2027-03-01" },
      toleranceJours: 30,
    });
  });

  it("un hiver va de décembre à février de l'année suivante", () => {
    expect(
      valeur({ precision: "saison", saison: "hiver", annee: "2027" }),
    ).toMatchObject({
      recurrence: { kind: "once", on: "2027-12-01" },
      // 31 + 31 + 29 days (2028 is a leap year), minus the first.
      toleranceJours: 90,
    });
  });

  it("chaque année : le début de la période, sur une année ordinaire", () => {
    expect(
      valeur({ motif: "annual", precision: "mois", mois: "2" }),
    ).toMatchObject({
      recurrence: { kind: "annual", month: 2, day: 1 },
      toleranceJours: 27,
    });
    expect(
      valeur({ motif: "annual", precision: "saison", saison: "automne" }),
    ).toMatchObject({
      recurrence: { kind: "annual", month: 9, day: 1 },
      toleranceJours: 90,
    });
  });

  it("une période ne vaut que pour une seule fois et chaque année", () => {
    expect(
      valeur({
        motif: "interval",
        precision: "mois",
        date: "2026-11-01",
        nombre: "2",
        unite: "month",
      }),
    ).toMatchObject({
      recurrence: { kind: "interval", anchor: "2026-11-01" },
      toleranceJours: 3,
    });
  });

  it("⚠️ demande le mois, la saison ou l'année qui manque", () => {
    expect(
      echeance({ date: undefined, precision: "mois", annee: "2027" }),
    ).toEqual({
      ok: false,
      erreurs: { mois: "Indique le mois." },
    });
    expect(echeance({ date: undefined, precision: "saison" })).toEqual({
      ok: false,
      erreurs: { saison: "Indique la saison.", annee: "Indique l'année." },
    });
    expect(
      echeance({ motif: "annual", precision: "saison", saison: "mousson" }),
    ).toMatchObject({ ok: false, erreurs: { saison: "Saison inconnue." } });
  });

  it("un rappel déjà passé se juge au début de la période", () => {
    const r = echeance({
      date: undefined,
      precision: "mois",
      mois: "11",
      annee: "2026",
      rappel0Nombre: "1",
      rappel0Unite: "month",
      rappel0Email: "on",
    });

    if (!r.ok) {
      throw new Error("saisie refusée");
    }

    expect(rappelsDejaPasses(r.valeur, fromISO("2026-10-01"))).toEqual([0]);
    expect(rappelsDejaPasses(r.valeur, fromISO("2026-09-30"))).toEqual([]);
  });
});

describe("échéance, exception push", () => {
  it("toujours, jamais, ou selon le tableau", () => {
    const exception = (notifier?: string) => {
      const r = echeance(notifier === undefined ? {} : { notifier });

      return r.ok && nouvelleEcheance(r.valeur).notifier;
    };

    expect(exception("oui")).toBe(true);
    expect(exception("non")).toBe(false);
    expect(exception("")).toBeNull();
    expect(exception()).toBeNull();
    expect(echeance({ notifier: "peut-être" })).toEqual({
      ok: false,
      erreurs: { notifier: "Choix inconnu." },
    });
  });
});

describe("échéance, rappels à la main", () => {
  it("lit plusieurs rappels et leurs canaux, dans l'ordre", () => {
    const r = echeance({
      rappel0Nombre: "1",
      rappel0Unite: "month",
      rappel0Email: "on",
      rappel1Nombre: "1",
      rappel1Unite: "day",
      rappel1Email: "on",
      rappel1Push: "on",
    });

    expect(r.ok && nouvelleEcheance(r.valeur).rappels).toEqual([
      { amount: 1, unit: "month", channels: ["email"] },
      { amount: 1, unit: "day", channels: ["email", "push"] },
    ]);
  });

  it("ignore un rappel sans délai, et prend les jours par défaut", () => {
    const r = echeance({
      rappel0Nombre: "",
      rappel0Email: "on",
      rappel2Nombre: "3",
      rappel2Push: "on",
    });

    expect(r.ok && nouvelleEcheance(r.valeur).rappels).toEqual([
      { amount: 3, unit: "day", channels: ["push"] },
    ]);
    expect(echeance({})).toMatchObject({ ok: true, valeur: { rappels: [] } });
  });

  it("⚠️ refuse un rappel sans canal, ou à une unité inconnue, à son rang", () => {
    expect(
      echeance({
        rappel0Nombre: "2",
        rappel0Email: "on",
        rappel1Nombre: "3",
      }),
    ).toEqual({
      ok: false,
      erreurs: {
        "rappels.1": "Choisis au moins un canal : e-mail ou notification.",
      },
    });
    expect(
      echeance({
        rappel0Nombre: "1",
        rappel0Unite: "year",
        rappel0Email: "on",
      }),
    ).toEqual({ ok: false, erreurs: { "rappels.0": "Unité inconnue." } });
  });

  it("⚠️ refuse deux rappels au même délai : une semaine vaut sept jours", () => {
    expect(
      echeance({
        rappel0Nombre: "1",
        rappel0Unite: "week",
        rappel0Email: "on",
        rappel1Nombre: "7",
        rappel1Unite: "day",
        rappel1Push: "on",
      }),
    ).toEqual({
      ok: false,
      erreurs: { "rappels.1": "Un autre rappel tombe déjà à ce délai." },
    });
  });

  it(`refuse plus de ${RAPPELS_MAX} rappels`, () => {
    const champs = Object.fromEntries(
      Array.from({ length: RAPPELS_MAX + 1 }, (_, rang) => [
        [`rappel${rang}Nombre`, String(rang + 1)],
        [`rappel${rang}Email`, "on"],
      ]).flat(),
    );

    expect(echeance(champs)).toEqual({
      ok: false,
      erreurs: { rappels: `${RAPPELS_MAX} rappels au plus.` },
    });
  });

  it("ne lit pas autre chose qu'un formulaire", () => {
    expect(echeanceSaisie.safeParse(null).success).toBe(false);
  });

  it("⚠️ repère les rappels déjà passés, pour une échéance unique seulement", () => {
    const valeur = (champs: Record<string, string>) => {
      const r = echeance(champs);

      if (!r.ok) {
        throw new Error("saisie refusée");
      }

      return r.valeur;
    };
    const aujourdhui = fromISO("2026-10-25");
    // On 1 November: a week before falls today, six days before
    // tomorrow, a month before is past.
    const trois = {
      rappel0Nombre: "1",
      rappel0Unite: "week",
      rappel0Email: "on",
      rappel1Nombre: "6",
      rappel1Email: "on",
      rappel2Nombre: "1",
      rappel2Unite: "month",
      rappel2Email: "on",
    };

    expect(rappelsDejaPasses(valeur(trois), aujourdhui)).toEqual([0, 2]);
    expect(
      rappelsDejaPasses(
        valeur({ ...trois, motif: "interval", nombre: "1", unite: "month" }),
        aujourdhui,
      ),
    ).toEqual([]);
    expect(
      rappelsDejaPasses(
        valeur({
          ...trois,
          motif: "sinceCompletion",
          date: "",
          nombre: "1",
          unite: "month",
        }),
        aujourdhui,
      ),
    ).toEqual([]);
    expect(
      rappelsDejaPasses(
        valeur({ rappel0Nombre: "", rappel0Email: "on" }),
        aujourdhui,
      ),
    ).toEqual([]);
  });
});

describe("échéance", () => {
  it("une seule fois, à une date", () => {
    const r = echeance({});

    expect(r.ok && nouvelleEcheance(r.valeur)).toEqual({
      titre: "Purger les radiateurs",
      categorie: null,
      recurrence: { kind: "once", on: "2026-11-01" },
      toleranceJours: 3,
      preavisJours: 7,
      tenue: "souple",
      importance: "normal",
      ficheId: null,
      derniereFois: null,
      rappels: [],
      notifier: null,
    });
  });

  it("tous les N, à partir d'une date", () => {
    const r = echeance({ motif: "interval", nombre: "3", unite: "month" });

    expect(r.ok && nouvelleEcheance(r.valeur).recurrence).toEqual({
      kind: "interval",
      anchor: "2026-11-01",
      every: { count: 3, unit: "month" },
    });
  });

  it("⚠️ tous les N, la première fois après un autre délai (§ 3.4c)", () => {
    const r = echeance({
      motif: "interval",
      nombre: "2",
      unite: "year",
      date: "2022-03-14",
      premierSaut: "on",
      premierNombre: "4",
      premierUnite: "year",
    });

    // The date remains the anchor: it is the first jump that differs.
    expect(r.ok && nouvelleEcheance(r.valeur).recurrence).toEqual({
      kind: "interval",
      anchor: "2022-03-14",
      every: { count: 2, unit: "year" },
      firstAfter: { count: 4, unit: "year" },
    });
  });

  it("ignore le premier saut hors « régulièrement »", () => {
    const r = echeance({
      premierSaut: "on",
      premierNombre: "4",
      premierUnite: "year",
    });

    expect(r.ok && nouvelleEcheance(r.valeur).recurrence).toEqual({
      kind: "once",
      on: "2026-11-01",
    });
  });

  it("exige le délai de la première fois quand il est demandé", () => {
    expect(
      echeance({
        motif: "interval",
        nombre: "2",
        unite: "year",
        premierSaut: "on",
        premierNombre: "",
      }),
    ).toEqual({
      ok: false,
      erreurs: {
        premierNombre: "Indique après combien vient la première fois.",
      },
    });
  });

  it("chaque année, au jour et au mois de la date", () => {
    const r = echeance({ motif: "annual", date: "2027-03-15" });

    expect(r.ok && nouvelleEcheance(r.valeur).recurrence).toEqual({
      kind: "annual",
      month: 3,
      day: 15,
    });
  });

  it("N après la dernière fois, qui devient une première complétion", () => {
    const r = echeance({
      motif: "sinceCompletion",
      nombre: "2",
      unite: "week",
      date: "2026-10-06",
    });

    expect(r.ok && nouvelleEcheance(r.valeur)).toMatchObject({
      recurrence: {
        kind: "sinceCompletion",
        after: { count: 2, unit: "week" },
      },
      derniereFois: "2026-10-06",
    });
  });

  it("N après la dernière fois, sans dernière fois connue", () => {
    const r = echeance({
      motif: "sinceCompletion",
      nombre: "2",
      unite: "week",
      date: "",
    });

    expect(r.ok && nouvelleEcheance(r.valeur).derniereFois).toBeNull();
  });

  it("exige une date, sauf pour « depuis la dernière fois »", () => {
    expect(echeance({ date: "" })).toEqual({
      ok: false,
      erreurs: { date: "Indique une date." },
    });
  });

  it("exige « tous les combien » pour un intervalle", () => {
    expect(echeance({ motif: "interval" })).toEqual({
      ok: false,
      erreurs: { nombre: "Indique tous les combien." },
    });
  });

  it("refuse une tolérance négative et une importance inconnue", () => {
    expect(echeance({ toleranceJours: "-1", importance: "urgent" })).toEqual({
      ok: false,
      erreurs: {
        toleranceJours: "0 au moins.",
        importance: "Importance inconnue.",
      },
    });
  });

  it("rattache à une fiche, ou à aucune", () => {
    const id = "6f1c2c9e-5a5b-4e3e-9d3c-2b1f0a9e8d7c";

    expect(echeance({ ficheId: id })).toMatchObject({
      ok: true,
      valeur: { ficheId: id },
    });
    expect(echeance({ ficheId: "pas-un-id" })).toMatchObject({ ok: false });
  });
});

describe("garantie — la fiche de l'objet et sa fin de garantie", () => {
  const balance = {
    titre: "Balance",
    marque: "Terraillon",
    modele: "",
    categorie: "Salle de bain",
    dateAchat: "2026-10-13",
    dureeNombre: "2",
    dureeUnite: "year",
  };

  it("crée la fiche de l'objet, avec ses attributs", () => {
    const r = lire(garantieSaisie, balance);

    expect(r.ok && nouvelleGarantie(r.valeur).fiche).toEqual({
      nature: "equipement",
      titre: "Balance",
      categorie: "Salle de bain",
      attributs: [
        { libelle: "Marque", type: "texte", valeur: "Terraillon" },
        { libelle: "Date d'achat", type: "date", valeur: "2026-10-13" },
        {
          libelle: "Durée de garantie",
          type: "duree",
          valeur: { count: 2, unit: "year" },
        },
      ],
    });
  });

  it("⚠️ dérive la fin de garantie de la date d'achat (§ 5.2)", () => {
    const r = lire(garantieSaisie, { ...balance, modele: "Ultra" });

    expect(r.ok && nouvelleGarantie(r.valeur).echeance).toEqual({
      titre: "Fin de garantie — Balance",
      // Linked to the object: it inherits its category (§ 5.4).
      categorie: null,
      recurrence: {
        kind: "derived",
        sourceDate: "2026-10-13",
        offset: { count: 2, unit: "year" },
        // It follows its fiche's purchase date.
        source: "Date d'achat",
      },
      toleranceJours: 0,
      preavisJours: 30,
      tenue: "souple",
      importance: "memoire",
    });
    expect(r.ok && nouvelleGarantie(r.valeur).fiche.attributs[1]).toEqual({
      libelle: "Modèle",
      type: "texte",
      valeur: "Ultra",
    });
  });

  it("se passe de marque et de modèle", () => {
    const r = lire(garantieSaisie, { ...balance, marque: "", modele: "" });

    expect(
      r.ok && nouvelleGarantie(r.valeur).fiche.attributs.map(a => a.libelle),
    ).toEqual(["Date d'achat", "Durée de garantie"]);
  });

  it("accepte une garantie en mois", () => {
    const r = lire(garantieSaisie, {
      ...balance,
      dureeNombre: "6",
      dureeUnite: "month",
    });

    expect(
      r.ok && nouvelleGarantie(r.valeur).echeance.recurrence,
    ).toMatchObject({ offset: { count: 6, unit: "month" } });
  });

  it("refuse une date d'achat dans le futur", () => {
    const r = lire(garantieSaisie, balance);

    expect(r.ok && achatValide(r.valeur, fromISO("2026-10-13"))).toBe(true);
    expect(r.ok && achatValide(r.valeur, fromISO("2026-10-12"))).toBe(false);
  });

  it("exige un nom, une date et une durée", () => {
    expect(
      lire(garantieSaisie, {
        titre: "",
        dateAchat: "13/10/2026",
        dureeNombre: "0",
        dureeUnite: "year",
      }),
    ).toEqual({
      ok: false,
      erreurs: {
        titre: "Un nom est nécessaire.",
        dateAchat: "Date invalide.",
        dureeNombre: "1 au moins.",
      },
    });
  });
});

describe("lire", () => {
  it("rattache une erreur sans champ au formulaire", () => {
    const r = lire(
      echeanceSaisie.refine(() => false, "Refusé."),
      {
        titre: "x",
        importance: "normal",
        tenue: "souple",
        toleranceJours: "0",
        preavisJours: "0",
        motif: "once",
        date: "2026-11-01",
      },
    );

    expect(r).toEqual({ ok: false, erreurs: { formulaire: "Refusé." } });
  });
});

describe("emplacements des plantes (§ 12.4)", () => {
  it("propose Extérieur, Véranda et ceux du foyer, et ramène une saisie", () => {
    const connus = emplacementsProposes(["salon", "Salon ", "Chambre"]);

    expect(connus).toEqual(["Chambre", "Extérieur", "salon", "Véranda"]);
    expect(emplacementConnu(" véranda", connus)).toBe("Véranda");
  });
});

describe("catégories (§ 5.4)", () => {
  it("propose les thèmes de départ et ceux du foyer, sans doublon de casse", () => {
    expect(categoriesProposees(["cuisine ", "Bateau", "  "])).toEqual(
      [...CATEGORIES_DE_DEPART, "Bateau"].sort((a, b) =>
        a.localeCompare(b, "fr"),
      ),
    );
  });

  it("ramène une saisie à la catégorie connue qu'elle désigne", () => {
    const connues = categoriesProposees([]);

    expect(categorieConnue("  cuisine ", connues)).toBe("Cuisine");
    expect(categorieConnue("SANTÉ", connues)).toBe("Santé");
    expect(categorieConnue(" Bateau ", connues)).toBe("Bateau");
    expect(categorieConnue(null, connues)).toBeNull();
  });

  it("⚠️ une échéance liée à une fiche ne garde pas de catégorie", () => {
    const base = {
      titre: "Vidange",
      categorie: "Véhicule",
      importance: "normal",
      tenue: "souple",
      toleranceJours: "3",
      preavisJours: "7",
      motif: "once",
      date: "2026-11-01",
    };
    const liee = lire(echeanceSaisie, {
      ...base,
      ficheId: "6f1c2c9e-5a5b-4e3e-9d3c-2b1f0a9e8d7c",
    });
    const seule = lire(echeanceSaisie, base);

    expect(liee.ok && nouvelleEcheance(liee.valeur).categorie).toBeNull();
    expect(seule.ok && nouvelleEcheance(seule.valeur).categorie).toBe(
      "Véhicule",
    );
  });
});

describe("un entretien à suivre (§ 5.3, 12/12/2026)", () => {
  const FICHE = "6f1c2c9e-5a5b-4e3e-9d3c-2b1f0a9e8d7c";
  const VIDANGE = {
    ficheId: FICHE,
    intitule: " Vidange ",
    dureeKm: "15000",
    dureeNombre: "1",
    dureeUnite: "year",
    le: "2026-03-12",
    compteur: "48200",
    tenue: "",
  };

  it("lit les kilomètres, la durée, le dernier remplacement et la tenue", () => {
    const saisie = lire(entretienSaisie, VIDANGE);

    expect(saisie).toEqual({
      ok: true,
      valeur: {
        ficheId: FICHE,
        intitule: "Vidange",
        dureeKm: 15_000,
        dureeNombre: 1,
        dureeUnite: "year",
        le: "2026-03-12",
        compteur: 48_200,
        tenue: null,
      },
    });
    expect(saisie.ok && dureeDeVie(saisie.valeur)).toEqual({
      compteur: 15_000,
      temps: { count: 1, unit: "year" },
    });
  });

  it("se contente des kilomètres, ou de la durée", () => {
    const auCompteur = lire(entretienSaisie, { ...VIDANGE, dureeNombre: "" });
    const auTemps = lire(entretienSaisie, {
      ...VIDANGE,
      dureeKm: "",
      dureeNombre: "6",
      dureeUnite: "month",
      tenue: "ferme",
    });

    expect(auCompteur.ok && dureeDeVie(auCompteur.valeur)).toEqual({
      compteur: 15_000,
      temps: null,
    });
    expect(auTemps.ok && dureeDeVie(auTemps.valeur)).toEqual({
      compteur: null,
      temps: { count: 6, unit: "month" },
    });
    expect(auTemps).toMatchObject({ ok: true, valeur: { tenue: "ferme" } });
  });

  it("accepte un dernier remplacement inconnu", () => {
    expect(
      lire(entretienSaisie, { ...VIDANGE, le: "", compteur: "" }),
    ).toMatchObject({ ok: true, valeur: { le: null, compteur: null } });
  });

  it("refuse sans aucune durée, ou un compteur sans date", () => {
    expect(
      lire(entretienSaisie, { ...VIDANGE, dureeKm: "", dureeNombre: "" }),
    ).toMatchObject({
      ok: false,
      erreurs: { dureeKm: "Indique des kilomètres, une durée, ou les deux." },
    });
    expect(lire(entretienSaisie, { ...VIDANGE, le: "" })).toMatchObject({
      ok: false,
      erreurs: { le: "Le compteur va avec la date du remplacement." },
    });
  });

  it("refuse une fiche inconnue, un nom vide, une unité ou une tenue inconnues", () => {
    expect(
      lire(entretienSaisie, {
        ...VIDANGE,
        ficheId: "",
        intitule: " ",
        dureeUnite: "day",
        tenue: "molle",
      }),
    ).toMatchObject({
      ok: false,
      erreurs: {
        ficheId: "Choisis un véhicule ou un équipement.",
        intitule: "Un nom est nécessaire.",
        dureeUnite: "Unité inconnue.",
        tenue: "Tenue inconnue.",
      },
    });
  });

  it("⚠️ refuse un dernier remplacement daté du futur, accepte aujourd'hui", () => {
    const saisie = lire(entretienSaisie, VIDANGE);
    const inconnu = lire(entretienSaisie, { ...VIDANGE, le: "", compteur: "" });

    expect(
      saisie.ok && entretienValide(saisie.valeur, fromISO("2026-03-12")),
    ).toBe(true);
    expect(
      saisie.ok && entretienValide(saisie.valeur, fromISO("2026-03-11")),
    ).toBe(false);
    expect(
      inconnu.ok && entretienValide(inconnu.valeur, fromISO("2026-01-01")),
    ).toBe(true);
  });

  it("n'en propose qu'aux véhicules et équipements", () => {
    expect(
      ["vehicule", "equipement", "plante", "lieu", "animal"].map(avecEntretien),
    ).toEqual([true, true, false, false, false]);
  });
});

describe("« Fait » sur un contrôle technique (14/12/2026)", () => {
  const ID = "6f1c2c9e-5a5b-4e3e-9d3c-2b1f0a9e8d7c";

  it("garde la date et les défauts ; des défauts vides sont absents", () => {
    expect(
      lire(controleSaisie, {
        echeanceId: ID,
        limite: "2025-02-01",
        le: "2025-01-20",
        note: "  Usure des pneus AV ",
      }),
    ).toEqual({
      ok: true,
      valeur: {
        echeanceId: ID,
        limite: "2025-02-01",
        le: "2025-01-20",
        note: "Usure des pneus AV",
      },
    });
    expect(
      lire(controleSaisie, {
        echeanceId: ID,
        limite: "2025-02-01",
        le: "2025-01-20",
        note: "  ",
      }),
    ).toEqual({
      ok: true,
      valeur: { echeanceId: ID, limite: "2025-02-01", le: "2025-01-20" },
    });
  });

  it("refuse une date illisible, une échéance inconnue, des défauts trop longs", () => {
    expect(
      lire(controleSaisie, {
        echeanceId: ID,
        limite: "2025-02-01",
        le: "20/01/2025",
        note: "",
      }),
    ).toMatchObject({ ok: false, erreurs: { le: "Date invalide." } });
    expect(
      lire(controleSaisie, {
        echeanceId: "x",
        limite: "2025-02-01",
        le: "2025-01-20",
        note: "",
      }),
    ).toMatchObject({
      ok: false,
      erreurs: { echeanceId: "Échéance inconnue." },
    });
    expect(
      lire(controleSaisie, {
        echeanceId: ID,
        limite: "2025-02-01",
        le: "2025-01-20",
        note: "a".repeat(2001),
      }),
    ).toMatchObject({
      ok: false,
      erreurs: { note: "2 000 caractères au plus." },
    });
  });
});

describe("remplacement d'un consommable (§ 5.3)", () => {
  const ID = "6f1c2c9e-5a5b-4e3e-9d3c-2b1f0a9e8d7c";

  it("accepte un kilométrage, ou son absence", () => {
    expect(
      lire(remplacementSaisie, {
        consommableId: ID,
        le: "2026-10-17",
        compteur: "90200",
      }),
    ).toEqual({
      ok: true,
      valeur: { consommableId: ID, le: "2026-10-17", compteur: 90_200 },
    });
    expect(
      lire(remplacementSaisie, {
        consommableId: ID,
        le: "2026-10-17",
        compteur: "",
      }),
    ).toMatchObject({ ok: true, valeur: { compteur: null } });
    expect(
      lire(remplacementSaisie, { consommableId: ID, le: "2026-10-17" }),
    ).toMatchObject({ ok: true, valeur: { compteur: null } });
  });

  it("refuse un kilométrage négatif ou décimal, et un consommable inconnu", () => {
    for (const compteur of ["-1", "12.5"]) {
      expect(
        lire(remplacementSaisie, {
          consommableId: ID,
          le: "2026-10-17",
          compteur,
        }),
      ).toMatchObject({ ok: false, erreurs: { compteur: expect.any(String) } });
    }
    expect(
      lire(remplacementSaisie, { consommableId: "x", le: "2026-10-17" }),
    ).toMatchObject({
      ok: false,
      erreurs: { consommableId: "Consommable inconnu." },
    });
  });

  it("⚠️ refuse une date dans le futur", () => {
    const saisie = { consommableId: ID, le: "2026-10-18", compteur: null };

    expect(remplacementValide(saisie, fromISO("2026-10-17"))).toBe(false);
    expect(
      remplacementValide(
        { ...saisie, le: "2026-10-17" },
        fromISO("2026-10-17"),
      ),
    ).toBe(true);
  });
});

describe("marques : proposées à mesure qu'on les écrit", () => {
  const connues = marquesConnues([
    "Bosch",
    "bosch ",
    "Brandt",
    "De'Longhi",
    "Électrolux",
    "Rosières",
    "Ambosch",
    "  ",
  ]);

  it("garde les marques du foyer sans vide ni doublon de casse", () => {
    expect(connues).toEqual([
      "Ambosch",
      "Bosch",
      "Brandt",
      "De'Longhi",
      "Électrolux",
      "Rosières",
    ]);
  });

  it("propose celle qui égale la saisie, puis celles qui la commencent, puis celles qui la contiennent", () => {
    expect(marquesSuggerees("bosch", [...connues, "Boschmann"])).toEqual([
      "Bosch",
      "Boschmann",
      "Ambosch",
    ]);
    expect(marquesSuggerees("b", connues)).toEqual([
      "Bosch",
      "Brandt",
      "Ambosch",
    ]);
  });

  it("ne tient compte ni de la casse, ni des accents, ni des espaces autour", () => {
    expect(marquesSuggerees("  ELECTRO", connues)).toEqual(["Électrolux"]);
    expect(marquesSuggerees("rosie", connues)).toEqual(["Rosières"]);
  });

  it("ne propose rien pour une saisie vide ou sans correspondance", () => {
    expect(marquesSuggerees("", connues)).toEqual([]);
    expect(marquesSuggerees("   ", connues)).toEqual([]);
    expect(marquesSuggerees("Miele", connues)).toEqual([]);
  });

  it(`en propose ${SUGGESTIONS_MAX} au plus`, () => {
    const nombreuses = Array.from({ length: 10 }, (_, i) => `Marque ${i}`);

    expect(marquesSuggerees("marque", nombreuses)).toHaveLength(
      SUGGESTIONS_MAX,
    );
  });

  it("ramène une marque saisie à la marque connue qu'elle désigne", () => {
    expect(marqueConnue(" bosch ", connues)).toBe("Bosch");
    expect(marqueConnue(" Miele ", connues)).toBe("Miele");
    expect(marqueConnue(null, connues)).toBeNull();
  });
});

describe("erreurs des rappels pendant la saisie", () => {
  const aujourdhui = fromISO("2026-10-25");
  // The form as it opens: no name yet.
  const formulaire = {
    importance: "normal",
    tenue: "souple",
    toleranceJours: "3",
    preavisJours: "7",
    motif: "once",
    date: "2026-11-01",
  };

  it("signale un rappel déjà passé, sans attendre le nom", () => {
    expect(
      erreursDesRappels(
        {
          ...formulaire,
          rappel0Nombre: "1",
          rappel0Email: "on",
          rappel1Nombre: "1",
          rappel1Unite: "week",
          rappel1Email: "on",
        },
        aujourdhui,
      ),
    ).toEqual({ "rappels.1": RAPPEL_PASSE });
  });

  it("ne garde que les erreurs des rappels", () => {
    expect(
      erreursDesRappels(
        {
          ...formulaire,
          preavisJours: "-1",
          rappel0Nombre: "1",
          rappel0Unite: "year",
          rappel0Email: "on",
        },
        aujourdhui,
      ),
    ).toEqual({ "rappels.0": "Unité inconnue." });
    expect(
      erreursDesRappels({ ...formulaire, rappel0Nombre: "2" }, aujourdhui),
    ).toEqual({
      "rappels.0": "Choisis au moins un canal : e-mail ou notification.",
    });
    expect(erreursDesRappels(formulaire, aujourdhui)).toEqual({});
  });
});

describe("visite chez le vétérinaire (14/12/2026)", () => {
  const FICHE = "6f1c2c9e-5a5b-4e3e-9d3c-2b1f0a9e8d7c";
  const VACCIN = {
    echeanceId: "0b8a4c1e-2f3d-4a5b-8c6d-7e8f9a0b1c2d",
    limite: "2026-12-20",
  };
  const base = {
    ficheId: FICHE,
    le: "2026-12-14",
    motif: " Contrôle ",
    soins: [],
    cout: "",
    note: " ",
  };

  it("lit un motif seul, ou des soins avec un coût et une note", () => {
    expect(lire(visiteSaisie, base)).toEqual({
      ok: true,
      valeur: { ...base, motif: "Contrôle", cout: null, note: null },
    });
    expect(
      lire(visiteSaisie, {
        ...base,
        motif: "",
        soins: [VACCIN],
        cout: "62,50",
        note: " Tout va bien. ",
      }),
    ).toEqual({
      ok: true,
      valeur: {
        ...base,
        motif: null,
        soins: [VACCIN],
        cout: 62.5,
        note: "Tout va bien.",
      },
    });
    expect(lire(visiteSaisie, { ...base, note: undefined })).toMatchObject({
      ok: true,
      valeur: { note: null },
    });
  });

  it("garde l'identifiant donné par le formulaire, s'il en donne un", () => {
    const id = "3d5e7f90-1a2b-4c3d-8e4f-5a6b7c8d9e0f";

    expect(lire(visiteSaisie, { ...base, id })).toMatchObject({
      ok: true,
      valeur: { id },
    });
    expect(lire(visiteSaisie, { ...base, id: "1" }).ok).toBe(false);
  });

  it("⚠️ refuse une visite sans motif ni soin, ou un soin coché deux fois", () => {
    expect(lire(visiteSaisie, { ...base, motif: "  " })).toEqual({
      ok: false,
      erreurs: { motif: "Donne un motif ou coche ce qui a été fait." },
    });
    expect(lire(visiteSaisie, { ...base, soins: [VACCIN, VACCIN] })).toEqual({
      ok: false,
      erreurs: { soins: "Un soin est coché deux fois." },
    });
  });

  it("⚠️ borne le nombre de soins d'une visite", () => {
    const soins = Array.from({ length: LIGNES_MAX + 1 }, () => ({
      ...VACCIN,
      echeanceId: crypto.randomUUID(),
    }));

    expect(lire(visiteSaisie, { ...base, soins })).toEqual({
      ok: false,
      erreurs: { soins: `${LIGNES_MAX} lignes au plus.` },
    });
  });

  it.each([
    ["motif", "x".repeat(121)],
    ["note", "x".repeat(2001)],
    ["cout", "-5"],
    ["le", "14/12/2026"],
    ["ficheId", "x"],
  ])("refuse un champ invalide : %s", (champ, valeur) => {
    expect(lire(visiteSaisie, { ...base, [champ]: valeur })).toEqual({
      ok: false,
      erreurs: { [champ]: expect.any(String) },
    });
  });

  it("⚠️ refuse une date dans le futur", () => {
    const lue = lire(visiteSaisie, base);

    expect(lue.ok && visiteValide(lue.valeur, fromISO("2026-12-13"))).toBe(
      false,
    );
    expect(lue.ok && visiteValide(lue.valeur, fromISO("2026-12-14"))).toBe(
      true,
    );
  });
});

describe("intervention du carnet (§ 5.3)", () => {
  const FICHE = "6f1c2c9e-5a5b-4e3e-9d3c-2b1f0a9e8d7c";
  const VIDANGE = "0b8a4c1e-2f3d-4a5b-8c6d-7e8f9a0b1c2d";
  const base = {
    ficheId: FICHE,
    le: "2026-03-03",
    compteur: "45000",
    cout: "",
    consommables: [VIDANGE],
    echeances: [],
    libres: [],
  };

  it("lit le compteur et le coût, facultatifs, à la française", () => {
    expect(lire(interventionSaisie, base)).toEqual({
      ok: true,
      valeur: { ...base, compteur: 45_000, cout: null },
    });
    expect(
      lire(interventionSaisie, { ...base, compteur: "", cout: "1 089,906" }),
    ).toMatchObject({ ok: true, valeur: { compteur: null, cout: 1089.91 } });
  });

  it("nettoie les lignes libres et en refuse une vide", () => {
    expect(
      lire(interventionSaisie, {
        ...base,
        consommables: [],
        libres: ["  Plaquettes AR "],
      }),
    ).toMatchObject({ ok: true, valeur: { libres: ["Plaquettes AR"] } });
    expect(lire(interventionSaisie, { ...base, libres: ["  "] })).toMatchObject(
      { ok: false },
    );
  });

  it("refuse une intervention sans aucune ligne, ou un coût négatif", () => {
    expect(
      lire(interventionSaisie, { ...base, consommables: [] }),
    ).toMatchObject({
      ok: false,
      erreurs: { lignes: "Coche ou ajoute au moins une ligne." },
    });
    expect(lire(interventionSaisie, { ...base, cout: "-5" })).toMatchObject({
      ok: false,
      erreurs: { cout: "Un montant positif est attendu." },
    });
    expect(
      lire(interventionSaisie, { ...base, cout: "beaucoup" }),
    ).toMatchObject({ ok: false, erreurs: { cout: expect.any(String) } });
  });

  it.each([
    ["consommables", () => crypto.randomUUID()],
    [
      "echeances",
      () => ({ id: crypto.randomUUID(), occurrence: "2026-03-03" }),
    ],
    ["libres", () => "Lavage"],
  ])("⚠️ borne le nombre de lignes : %s", (champ, ligne) => {
    const lignes = (n: number) =>
      lire(interventionSaisie, {
        ...base,
        [champ]: Array.from({ length: n }, () => ligne()),
      });

    expect(lignes(LIGNES_MAX)).toMatchObject({ ok: true });
    expect(lignes(LIGNES_MAX + 1)).toMatchObject({
      ok: false,
      erreurs: { [champ]: "100 lignes au plus." },
    });
  });

  it("⚠️ refuse deux fois le même consommable ou la même échéance", () => {
    const echeance = { id: FICHE, occurrence: "2026-03-03" };
    const id = "0a1b2c3d-1111-4222-8333-abcdefabcdef";

    expect(
      lire(interventionSaisie, {
        ...base,
        consommables: [id, id.toUpperCase()],
      }),
    ).toMatchObject({
      ok: false,
      erreurs: { consommables: "La même ligne est cochée deux fois." },
    });
    expect(
      lire(interventionSaisie, {
        ...base,
        echeances: [echeance, { ...echeance, occurrence: "2026-04-03" }],
      }),
    ).toMatchObject({
      ok: false,
      erreurs: { echeances: "La même ligne est cochée deux fois." },
    });
  });

  it("⚠️ refuse une date dans le futur", () => {
    const lue = lire(interventionSaisie, base);

    expect(
      lue.ok && interventionValide(lue.valeur, fromISO("2026-03-02"), []),
    ).toBe("La date ne peut pas être dans le futur.");
    expect(
      lue.ok && interventionValide(lue.valeur, fromISO("2026-03-03"), []),
    ).toBeNull();
  });

  it("⚠️ ne coche une échéance qu'à la date du jour", () => {
    const lue = lire(interventionSaisie, {
      ...base,
      echeances: [{ id: FICHE, occurrence: "2026-03-03" }],
    });

    // The 03/03 entered on 10/03: the current occurrence would wrongly be validated.
    expect(
      lue.ok && interventionValide(lue.valeur, fromISO("2026-03-10"), []),
    ).toBe("Une échéance ne se coche ici qu'à la date du jour.");
    expect(
      lue.ok && interventionValide(lue.valeur, fromISO("2026-03-03"), []),
    ).toBeNull();

    // Without an échéance, a past date remains possible.
    const sansEcheance = lire(interventionSaisie, base);

    expect(
      sansEcheance.ok &&
        interventionValide(sansEcheance.valeur, fromISO("2026-03-10"), []),
    ).toBeNull();
  });

  it("⚠️ coche un contrôle technique à une date passée, lui seul", () => {
    const CONTROLE = "7d1f3a4e-2b6c-4d8e-9f0a-1b2c3d4e5f60";
    const lue = lire(interventionSaisie, {
      ...base,
      echeances: [{ id: CONTROLE, occurrence: "2026-03-03" }],
    });
    const melee = lire(interventionSaisie, {
      ...base,
      echeances: [
        { id: CONTROLE, occurrence: "2026-03-03" },
        { id: FICHE, occurrence: "2026-03-03" },
      ],
    });

    expect(
      lue.ok &&
        interventionValide(lue.valeur, fromISO("2026-03-10"), [CONTROLE]),
    ).toBeNull();
    expect(
      melee.ok &&
        interventionValide(melee.valeur, fromISO("2026-03-10"), [CONTROLE]),
    ).toBe("Une échéance ne se coche ici qu'à la date du jour.");
  });

  it("garde les défauts relevés, sans une note vide", () => {
    const avec = (note: string) =>
      lire(interventionSaisie, {
        ...base,
        echeances: [{ id: FICHE, occurrence: "2026-03-03", note }],
      });

    expect(avec("  Usure des pneus AV ")).toMatchObject({
      ok: true,
      valeur: { echeances: [{ note: "Usure des pneus AV" }] },
    });
    expect(avec("  ")).toMatchObject({
      ok: true,
      valeur: { echeances: [{ id: FICHE, occurrence: "2026-03-03" }] },
    });
    expect(avec("x".repeat(2001))).toMatchObject({ ok: false });
  });

  describe("champsIntervention", () => {
    const formulaire = {
      ficheId: FICHE,
      le: "2026-03-03",
      aujourdhui: "2026-03-03",
      compteur: "",
      cout: "",
      consommables: [],
      proposees: [
        { id: "e1", occurrence: "2026-03-01" },
        { id: "e2", occurrence: "2026-04-01" },
      ],
      cochees: ["e2"],
      controles: [],
      defauts: "",
      libres: ["Plaquettes AR"],
      libre: "",
    };

    it("envoie les échéances cochées avec l'occurrence affichée", () => {
      expect(champsIntervention(formulaire).echeances).toEqual([
        { id: "e2", occurrence: "2026-04-01" },
      ]);
    });

    it("n'envoie aucune échéance à une autre date que le jour", () => {
      expect(
        champsIntervention({ ...formulaire, le: "2026-03-02" }).echeances,
      ).toEqual([]);
    });

    it("envoie un contrôle technique à toute date, avec ses défauts", () => {
      const controle = {
        ...formulaire,
        le: "2026-03-02",
        cochees: ["e1", "e2"],
        controles: ["e1"],
        defauts: "Usure des pneus AV",
      };

      expect(champsIntervention(controle).echeances).toEqual([
        { id: "e1", occurrence: "2026-03-01", note: "Usure des pneus AV" },
      ]);
      // Defects go only to the inspection; empty, they are not sent.
      expect(
        champsIntervention({ ...controle, le: "2026-03-03" }).echeances,
      ).toEqual([
        { id: "e1", occurrence: "2026-03-01", note: "Usure des pneus AV" },
        { id: "e2", occurrence: "2026-04-01" },
      ]);
      expect(
        champsIntervention({ ...controle, defauts: " " }).echeances,
      ).toEqual([{ id: "e1", occurrence: "2026-03-01" }]);
    });

    it("compte une ligne tapée sans « Ajouter », une seule fois", () => {
      expect(
        champsIntervention({ ...formulaire, libre: "  Lavage " }).libres,
      ).toEqual(["Plaquettes AR", "Lavage"]);
      expect(
        champsIntervention({ ...formulaire, libre: "Plaquettes AR" }).libres,
      ).toEqual(["Plaquettes AR"]);
      expect(champsIntervention({ ...formulaire, libre: " " }).libres).toEqual([
        "Plaquettes AR",
      ]);
    });
  });
});

describe("arrosageSaisie (13/12/2026)", () => {
  const ete = {
    du: 5,
    au: 10,
    volume: "copieux",
    every: { count: 3, unit: "day" },
  };

  it("accepte des périodes, ou aucune", () => {
    expect(lire(arrosageSaisie, { periodes: [ete] }).ok).toBe(true);
    expect(lire(arrosageSaisie, { periodes: [] }).ok).toBe(true);
  });

  it.each([
    ["un mois hors de 1 à 12", [{ ...ete, du: 13 }]],
    ["un volume inconnu", [{ ...ete, volume: "diluvien" }]],
    ["une unité inconnue", [{ ...ete, every: { count: 3, unit: "year" } }]],
    ["un intervalle nul", [{ ...ete, every: { count: 0, unit: "day" } }]],
    ["un mois dans deux périodes", [ete, { ...ete, du: 10, au: 11 }]],
  ])("⚠️ refuse %s", (_, periodes) => {
    expect(lire(arrosageSaisie, { periodes }).ok).toBe(false);
  });

  it("refuse plus de douze périodes", () => {
    expect(lire(arrosageSaisie, { periodes: Array(13).fill(ete) }).ok).toBe(
      false,
    );
  });

  it("dit ce qui ne va pas, en français", () => {
    expect(
      lire(arrosageSaisie, { periodes: [ete, { ...ete, du: 10, au: 11 }] }),
    ).toEqual({
      ok: false,
      erreurs: { periodes: "Octobre est dans deux périodes d'arrosage." },
    });
  });
});

describe("soinsSaisie — pets' care noted (14/12/2026)", () => {
  const soin = { echeanceId: crypto.randomUUID(), limite: "2026-10-13" };
  const lus = (soins: unknown, le = "2026-10-10") =>
    lire(soinsSaisie, { soins, le });

  it("accepts one animal or several, on a date", () => {
    const soins = [soin, { ...soin, echeanceId: crypto.randomUUID() }];

    expect(lus(soins)).toEqual({
      ok: true,
      valeur: { soins, le: "2026-10-10" },
    });
  });

  it.each([
    ["no animal", [], "Coche au moins un animal."],
    [
      "the same one twice",
      [soin, { ...soin, echeanceId: soin.echeanceId.toUpperCase() }],
      "Un animal est coché deux fois.",
    ],
    [
      "more than twenty",
      Array.from({ length: 21 }, () => ({
        ...soin,
        echeanceId: crypto.randomUUID(),
      })),
      "20 animaux au plus.",
    ],
  ])("⚠️ refuses %s", (_, soins, message) => {
    expect(lus(soins)).toEqual({ ok: false, erreurs: { soins: message } });
  });

  it("refuses an unknown échéance or an unreadable date", () => {
    expect(lus([{ ...soin, echeanceId: "x" }]).ok).toBe(false);
    expect(lus([{ ...soin, limite: "13/10/2026" }]).ok).toBe(false);
    expect(lus([soin], "")).toEqual({
      ok: false,
      erreurs: { le: "Date invalide." },
    });
  });
});
