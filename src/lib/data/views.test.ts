import { describe, expect, it } from "vitest";
import type { ConsommableRow } from "@/lib/data/store";
import {
  consommablesDeFiche,
  controleACocher,
  debutRecherche,
  derniereFois,
  type EcheanceRow,
  echeancesACocher,
  echeancesDeFiche,
  homeDeadlines,
  iconFor,
  libelleFoyer,
  nextUpText,
  occurrenceACocher,
  occurrenceAFaire,
  recap,
  recordViews,
  SANS_CATEGORIE,
  semaineDuRecap,
  situer,
  soinsACocher,
  sorteEcheance,
  upcomingItems,
  whenText,
} from "@/lib/data/views";
import { fromISO } from "@/lib/domain/plain-date";

const d = fromISO;
const TODAY = d("2026-10-13");

const echeance = (overrides: Partial<EcheanceRow>): EcheanceRow => ({
  id: "e",
  titre: "Échéance",
  categorie: "Maison",
  recurrence: { kind: "once", on: d("2026-10-13") },
  toleranceJours: 3,
  preavisJours: 7,
  tenue: "souple",
  importance: "normal",
  ficheId: null,
  ficheTitre: null,
  destinataire: "Foyer",
  pourMoi: true,
  creeLe: d("2026-10-01"),
  completions: [],
  rappels: [],
  notifier: null,
  ...overrides,
});

describe("recordViews", () => {
  it("traduit la nature et range une fiche sans catégorie", () => {
    expect(
      recordViews([
        {
          id: "f",
          nature: "vehicule",
          titre: "La voiture",
          categorie: null,
          attributs: [
            { libelle: "Emplacement", type: "texte", valeur: "Garage" },
          ],
        },
      ]),
    ).toEqual([
      {
        id: "f",
        title: "La voiture",
        nature: "Véhicule",
        category: SANS_CATEGORIE,
        descriptor: "",
      },
    ]);
  });

  it("dit d'une plante si elle est en pot ou en terre, et où (§ 12.4)", () => {
    expect(
      recordViews([
        {
          id: "p",
          nature: "plante",
          titre: "Le citronnier",
          categorie: "Jardin",
          attributs: [
            { libelle: "Pot ou terre", type: "texte", valeur: "En pot" },
            { libelle: "Emplacement", type: "texte", valeur: "Véranda" },
          ],
        },
      ])[0]?.plante,
    ).toEqual({ pot: "En pot", emplacement: "Véranda" });
  });
});

describe("debutRecherche — une date saisie déjà passée", () => {
  const creeLe = d("2026-12-08");

  it("part de la date unique quand elle précède la création", () => {
    expect(
      debutRecherche({ kind: "once", on: d("2026-11-01") }, creeLe),
    ).toEqual(d("2026-11-01"));
    expect(
      debutRecherche(
        {
          kind: "derived",
          sourceDate: d("2023-05-01"),
          offset: { count: 2, unit: "year" },
        },
        creeLe,
      ),
    ).toEqual(d("2025-05-01"));
  });

  it("part de la création sinon", () => {
    expect(
      debutRecherche({ kind: "once", on: d("2027-01-01") }, creeLe),
    ).toEqual(creeLe);
    expect(
      debutRecherche(
        {
          kind: "interval",
          anchor: d("2020-01-01"),
          every: { count: 1, unit: "year" },
        },
        creeLe,
      ),
    ).toEqual(creeLe);
  });

  it("met en retard un document ferme saisi déjà expiré", () => {
    const expire = echeance({
      tenue: "ferme",
      toleranceJours: 0,
      recurrence: { kind: "once", on: d("2026-11-01") },
      creeLe,
    });

    expect(situer(expire, d("2026-12-08"))?.occurrence).toEqual({
      due: d("2026-11-01"),
      state: "retard",
    });
  });
});

describe("homeDeadlines — l'accueil (§ 10.1)", () => {
  const ids = (rows: EcheanceRow[]) =>
    homeDeadlines(rows, TODAY).map(view => view.id);

  it("ordonne : critiques à faire, autres à faire, puis préavis", () => {
    expect(
      ids([
        echeance({
          id: "preavis",
          recurrence: { kind: "once", on: d("2026-10-16") },
        }),
        echeance({ id: "due" }),
        echeance({ id: "critique", importance: "critique" }),
      ]),
    ).toEqual(["critique", "due", "preavis"]);
  });

  it("⚠️ une critique en préavis reste au rang 4, en tête de son rang", () => {
    expect(
      ids([
        echeance({ id: "due" }),
        echeance({
          id: "preavis-normal",
          recurrence: { kind: "once", on: d("2026-10-15") },
        }),
        echeance({
          id: "preavis-critique",
          importance: "critique",
          recurrence: { kind: "once", on: d("2026-10-18") },
        }),
      ]),
    ).toEqual(["due", "preavis-critique", "preavis-normal"]);
  });

  it("n'affiche ni une échéance dormante, ni une échéance faite", () => {
    expect(
      ids([
        echeance({
          id: "dormante",
          recurrence: { kind: "once", on: d("2026-12-01") },
        }),
        echeance({
          id: "faite",
          completions: [{ occurrence: TODAY, faiteLe: TODAY }],
        }),
        echeance({ id: "illisible", recurrence: null }),
      ]),
    ).toEqual([]);
  });

  it("habille la carte : état, quand, détail, teinte, historique", () => {
    const [view] = homeDeadlines(
      [
        echeance({
          id: "ferme",
          tenue: "ferme",
          toleranceJours: 1,
          recurrence: {
            kind: "interval",
            anchor: d("2026-09-10"),
            every: { count: 1, unit: "month" },
          },
          creeLe: d("2026-09-01"),
          ficheTitre: "La chaudière",
          completions: [
            { occurrence: d("2026-09-10"), faiteLe: d("2026-09-11") },
          ],
        }),
      ],
      TODAY,
    );

    expect(view).toMatchObject({
      state: "en retard",
      when: "depuis 3 jours",
      detail: "10 octobre 2026 · La chaudière",
      tone: "critical",
      verb: "Fait",
      canPostpone: false,
      history: [{ date: "11 sept.", text: "Fait" }],
    });
  });

  it("⚠️ un contrôle technique demande sa date : la carte le sait", () => {
    const recurrence = {
      kind: "sinceCompletion" as const,
      after: { count: 2, unit: "year" as const },
      firstOn: d("2025-02-01"),
    };
    const vues = homeDeadlines(
      [
        echeance({ id: "jamais", controle: true, recurrence }),
        echeance({
          id: "passe",
          controle: true,
          recurrence,
          completions: [
            { occurrence: d("2025-02-01"), faiteLe: d("2025-01-20") },
          ],
          // Enough notice to be on the home page.
          preavisJours: 800,
        }),
        echeance({ id: "autre", recurrence }),
      ],
      TODAY,
    );
    const vue = (id: string) => vues.find(v => v.id === id);

    expect(vue("jamais")).toMatchObject({
      controle: { dernier: null, limite: "2025-02-01" },
    });
    expect(vue("passe")).toMatchObject({
      controle: { dernier: "2025-01-20", limite: "2027-01-20" },
    });
    expect(vue("autre")).toBeDefined();
    expect(vue("autre")).not.toHaveProperty("controle");
  });

  it("⚠️ « Fait » sur un contrôle technique coche l'occurrence affichée, ou rien", () => {
    const ct = echeance({
      controle: true,
      recurrence: {
        kind: "sinceCompletion",
        after: { count: 2, unit: "year" },
        firstOn: d("2025-02-01"),
      },
    });
    const note = {
      ...ct,
      completions: [{ occurrence: d("2025-02-01"), faiteLe: d("2025-01-20") }],
    };

    // On its past date, even before the notice.
    expect(controleACocher(ct, "2025-02-01", d("2025-01-20"), TODAY)).toEqual({
      occurrence: d("2025-02-01"),
    });
    // Noted elsewhere meanwhile: the stale screen does not tick the next.
    expect(controleACocher(note, "2025-02-01", TODAY, TODAY)).toEqual({
      erreur: "Ce contrôle a changé entre-temps : recharge la page.",
    });
    expect(controleACocher(note, "2027-01-20", d("2026-10-01"), TODAY)).toEqual(
      {
        occurrence: d("2027-01-20"),
      },
    );

    for (const row of [undefined, { ...ct, controle: undefined }]) {
      expect(controleACocher(row, "2025-02-01", TODAY, TODAY)).toEqual({
        erreur: "Ce contrôle a changé entre-temps : recharge la page.",
      });
    }

    expect(controleACocher(ct, "2025-02-01", d("2099-01-01"), TODAY)).toEqual({
      erreur: "La date ne peut pas être dans le futur.",
    });
  });

  it("⚠️ « Fait » direct ne coche jamais un contrôle technique", () => {
    const recurrence = {
      kind: "interval" as const,
      anchor: TODAY,
      every: { count: 1, unit: "month" as const },
    };

    expect(occurrenceAFaire(echeance({ recurrence }), TODAY)).toEqual(TODAY);
    expect(
      occurrenceAFaire(echeance({ recurrence, controle: true }), TODAY),
    ).toBeNull();
  });

  it("garde les trois derniers gestes, du plus récent au plus ancien", () => {
    const [view] = homeDeadlines(
      [
        echeance({
          recurrence: {
            kind: "interval",
            anchor: d("2026-09-01"),
            every: { count: 1, unit: "week" },
          },
          creeLe: d("2026-09-01"),
          completions: ["01", "08", "15", "22"].map(jour => ({
            occurrence: d(`2026-09-${jour}`),
            faiteLe: d(`2026-09-${jour}`),
          })),
        }),
      ],
      TODAY,
    );

    expect(view?.history.map(h => h.date)).toEqual([
      "22 sept.",
      "15 sept.",
      "8 sept.",
    ]);
  });

  it("teinte une critique : alerte à faire, sérieuse en préavis", () => {
    const [due, preavis] = homeDeadlines(
      [
        echeance({ id: "due", importance: "critique" }),
        echeance({
          id: "preavis",
          importance: "critique",
          recurrence: { kind: "once", on: d("2026-10-16") },
        }),
      ],
      TODAY,
    );

    expect(due?.tone).toBe("critical");
    expect(preavis?.tone).toBe("serious");
  });

  it("départage deux échéances du même rang par leur date", () => {
    expect(
      ids([
        echeance({
          id: "hier",
          recurrence: { kind: "once", on: d("2026-10-12") },
        }),
        echeance({
          id: "avant-hier",
          recurrence: { kind: "once", on: d("2026-10-11") },
        }),
      ]),
    ).toEqual(["avant-hier", "hier"]);
  });

  it("range une échéance sans catégorie sous « Sans catégorie »", () => {
    const [view] = homeDeadlines([echeance({ categorie: null })], TODAY);
    const [item] = upcomingItems([echeance({ categorie: null })], TODAY);

    expect(view?.category).toBe(SANS_CATEGORIE);
    expect(item?.category).toBe(SANS_CATEGORIE);
  });

  it("décrit l'ouverture du préavis", () => {
    const [view] = homeDeadlines(
      [echeance({ recurrence: { kind: "once", on: d("2026-10-18") } })],
      TODAY,
    );

    expect(view?.detail).toBe(
      "18 octobre 2026 · préavis ouvert depuis 2 jours sur 7",
    );
    expect(view?.tone).toBe("warning");
  });

  it("⚠️ fait monter une échéance ferme qui approche (handoff, règle 3)", () => {
    const [view] = homeDeadlines(
      [
        echeance({
          tenue: "ferme",
          preavisJours: 60,
          recurrence: { kind: "once", on: d("2026-11-01") },
        }),
      ],
      TODAY,
    );

    expect(view).toMatchObject({ importance: "important", raised: true });
  });

  it("donne un préavis de 7 jours à une échéance qui n'en a pas", () => {
    expect(
      ids([
        echeance({
          id: "sans-preavis",
          preavisJours: null,
          recurrence: { kind: "once", on: d("2026-10-20") },
        }),
      ]),
    ).toEqual(["sans-preavis"]);
  });
});

describe("upcomingItems — À venir", () => {
  it("donne toute échéance à sa date, dormantes comprises, dans l'ordre", () => {
    expect(
      upcomingItems(
        [
          echeance({
            id: "tard",
            titre: "Tard",
            recurrence: { kind: "once", on: d("2026-12-01") },
          }),
          echeance({ id: "tot", titre: "Tôt", ficheTitre: "La télé" }),
        ],
        TODAY,
      ),
    ).toEqual([
      {
        date: "2026-10-13",
        title: "Tôt",
        detail: "La télé",
        category: "Maison",
        importance: "normal",
        raised: false,
        tenure: "souple",
      },
      expect.objectContaining({ date: "2026-12-01", title: "Tard" }),
    ]);
  });
});

describe("nextUpText — l'accueil vide", () => {
  it("annonce la prochaine échéance dormante", () => {
    expect(
      nextUpText(
        [
          echeance({
            titre: "Rentrer le citronnier",
            recurrence: { kind: "once", on: d("2026-11-01") },
          }),
        ],
        TODAY,
      ),
    ).toBe(
      "Le prochain rendez-vous est le 1 novembre 2026 : rentrer le citronnier. Il apparaîtra ici quand son préavis s'ouvrira.",
    );
  });

  it("choisit la plus proche des échéances dormantes", () => {
    expect(
      nextUpText(
        [
          echeance({
            titre: "Plus tard",
            recurrence: { kind: "once", on: d("2027-01-01") },
          }),
          echeance({
            titre: "Bientôt",
            recurrence: { kind: "once", on: d("2026-11-01") },
          }),
        ],
        TODAY,
      ),
    ).toContain("bientôt");
  });

  it("ne dit rien s'il n'y a rien à venir", () => {
    expect(nextUpText([], TODAY)).toBeNull();
  });
});

describe("occurrenceACocher — le bouton « Fait »", () => {
  it("coche l'occurrence en cours, même en préavis", () => {
    expect(occurrenceACocher(echeance({}), TODAY)).toEqual(TODAY);
    expect(
      occurrenceACocher(
        echeance({ recurrence: { kind: "once", on: d("2026-10-16") } }),
        TODAY,
      ),
    ).toEqual(d("2026-10-16"));
  });

  it("dit la dernière fois qu'elle a été faite", () => {
    expect(derniereFois(echeance({}))).toBeNull();
    expect(
      derniereFois(
        echeance({
          completions: [
            { occurrence: d("2026-10-01"), faiteLe: d("2026-10-02") },
            { occurrence: d("2026-09-01"), faiteLe: d("2026-09-01") },
          ],
        }),
      ),
    ).toEqual(d("2026-10-02"));
  });

  it("ne coche ni une échéance dormante, ni une échéance terminée", () => {
    expect(
      occurrenceACocher(
        echeance({ recurrence: { kind: "once", on: d("2026-12-01") } }),
        TODAY,
      ),
    ).toBeNull();
    expect(
      occurrenceACocher(
        echeance({ completions: [{ occurrence: TODAY, faiteLe: TODAY }] }),
        TODAY,
      ),
    ).toBeNull();
  });
});

describe("echeancesACocher — une intervention", () => {
  const rows = [echeance({ id: "e1" }), echeance({ id: "e2" })];
  const entretien = { echeances: ["e1"], controles: [] };

  it("coche chaque échéance à l'occurrence montrée", () => {
    expect(
      echeancesACocher(
        rows,
        entretien,
        [{ id: "e1", occurrence: "2026-10-13" }],
        TODAY,
      ),
    ).toEqual([{ id: "e1", occurrence: TODAY, note: null }]);
    expect(echeancesACocher(rows, entretien, [], TODAY)).toEqual([]);
  });

  it("⚠️ ne garde une note que pour un contrôle technique", () => {
    const envoyee = { id: "e1", occurrence: "2026-10-13", note: "Feux" };

    expect(echeancesACocher(rows, entretien, [envoyee], TODAY)).toEqual([
      { id: "e1", occurrence: TODAY, note: null },
    ]);
    expect(
      echeancesACocher(
        rows,
        { echeances: ["e1"], controles: ["e1"] },
        [envoyee],
        TODAY,
      ),
    ).toEqual([{ id: "e1", occurrence: TODAY, note: "Feux" }]);
  });

  it("coche un contrôle technique même avant son préavis", () => {
    const controle = echeance({
      id: "e1",
      recurrence: {
        kind: "sinceCompletion",
        after: { count: 2, unit: "year" },
        firstOn: d("2027-06-01"),
      },
    });
    const envoyee = { id: "e1", occurrence: "2027-06-01" };

    expect(
      echeancesACocher([controle], entretien, [envoyee], TODAY),
    ).toBeNull();
    expect(
      echeancesACocher(
        [controle],
        { echeances: ["e1"], controles: ["e1"] },
        [envoyee],
        TODAY,
      ),
    ).toEqual([{ id: "e1", occurrence: d("2027-06-01"), note: null }]);
  });

  it("⚠️ refuse tout si une occurrence montrée n'est plus la bonne", () => {
    // Ticked elsewhere meanwhile: the next one is not ticked silently.
    expect(
      echeancesACocher(
        rows,
        entretien,
        [{ id: "e1", occurrence: "2026-10-06" }],
        TODAY,
      ),
    ).toBeNull();
    expect(
      echeancesACocher(
        [
          echeance({
            id: "e1",
            completions: [{ occurrence: TODAY, faiteLe: TODAY }],
          }),
        ],
        entretien,
        [{ id: "e1", occurrence: "2026-10-13" }],
        TODAY,
      ),
    ).toBeNull();
  });

  it("⚠️ refuse une échéance hors de l'entretien de la fiche, ou inconnue", () => {
    // Derived, birthday, private or another fiche's: not in the list.
    expect(
      echeancesACocher(
        rows,
        entretien,
        [
          { id: "e1", occurrence: "2026-10-13" },
          { id: "e2", occurrence: "2026-10-13" },
        ],
        TODAY,
      ),
    ).toBeNull();
    expect(
      echeancesACocher(
        rows,
        { echeances: ["e3"], controles: [] },
        [{ id: "e3", occurrence: "2026-10-13" }],
        TODAY,
      ),
    ).toBeNull();
  });
});

describe("textes et icônes", () => {
  it.each([
    ["2026-10-13", "aujourd'hui"],
    ["2026-10-14", "demain"],
    ["2026-10-20", "dans 7 jours"],
    ["2026-10-12", "depuis hier"],
    ["2026-10-10", "depuis 3 jours"],
  ])("whenText %s → %s", (due, texte) => {
    expect(whenText(d(due), TODAY)).toBe(texte);
  });

  it.each([
    ["Garanties", "warranty"],
    ["Véhicule", "vehicle"],
    ["Jardin", "fertiliser"],
    ["Administratif", "generic"],
    [null, "generic"],
  ])("iconFor %s → %s", (categorie, icone) => {
    expect(iconFor(categorie)).toBe(icone);
  });
});

describe("semaineDuRecap", () => {
  it.each([
    ["2026-10-13", "2026-10-12", "2026-10-18"],
    ["2026-10-17", "2026-10-12", "2026-10-18"],
    // On Sunday evening, the digest is about the week that starts.
    ["2026-10-18", "2026-10-19", "2026-10-25"],
  ])("le %s : du %s au %s", (jour, lundi, dimanche) => {
    expect(semaineDuRecap(d(jour))).toEqual({
      lundi: d(lundi),
      dimanche: d(dimanche),
    });
  });
});

describe("recap — le récap de la semaine", () => {
  const once = (on: string) => ({ kind: "once" as const, on: d(on) });

  it("garde la semaine, et ce qui traîne encore, dans l'ordre des dates", () => {
    const { coming } = recap(
      [
        echeance({
          id: "loin",
          titre: "Plus tard",
          recurrence: once("2026-10-25"),
        }),
        echeance({
          titre: "Jeudi",
          recurrence: once("2026-10-15"),
          ficheTitre: "La voiture",
        }),
        echeance({ titre: "Lundi", recurrence: once("2026-10-12") }),
        echeance({
          titre: "En retard",
          tenue: "ferme",
          recurrence: once("2026-10-08"),
        }),
      ],
      TODAY,
    );

    expect(
      coming.map(r => [r.weekday, r.dayOfMonth, r.title, r.detail]),
    ).toEqual([
      ["jeu", "08", "En retard", "en retard depuis 5 jours"],
      ["lun", "12", "Lundi", "en tolérance depuis hier"],
      ["jeu", "15", "Jeudi", "La voiture"],
    ]);
  });

  it("⚠️ n'y met jamais une échéance pour mémoire", () => {
    const { coming, done } = recap(
      [
        echeance({
          importance: "memoire",
          recurrence: once("2026-10-15"),
          completions: [
            { occurrence: d("2026-10-10"), faiteLe: d("2026-10-10") },
          ],
        }),
      ],
      TODAY,
    );

    expect(coming).toEqual([]);
    expect(done).toEqual([]);
  });

  it.each([
    [0, "Aucune échéance ferme cette semaine : tout peut glisser."],
    [1, "Une seule échéance ferme cette semaine. Le reste peut glisser."],
    [2, "2 échéances fermes cette semaine."],
  ])("compte %i échéance(s) ferme(s)", (fermes, note) => {
    const rows = Array.from({ length: 2 }, (_, i) =>
      echeance({
        id: `e${i}`,
        tenue: i < fermes ? "ferme" : "souple",
        recurrence: once("2026-10-16"),
      }),
    );

    expect(recap(rows, TODAY).comingNote).toBe(note);
  });

  it("montre ce qui a été fait ces sept derniers jours, le plus récent d'abord", () => {
    const { done } = recap(
      [
        echeance({
          titre: "Engrais",
          ficheTitre: "Citronnier",
          recurrence: {
            kind: "interval",
            anchor: d("2026-09-01"),
            every: { count: 1, unit: "day" },
          },
          completions: [
            { occurrence: d("2026-10-06"), faiteLe: d("2026-10-06") },
            { occurrence: d("2026-10-07"), faiteLe: d("2026-10-07") },
            { occurrence: d("2026-10-13"), faiteLe: d("2026-10-13") },
          ],
        }),
      ],
      TODAY,
    );

    expect(done.map(r => [r.weekday, r.dayOfMonth, r.title, r.detail])).toEqual(
      [
        ["mar", "13", "Engrais", "Citronnier"],
        ["mer", "07", "Engrais", "Citronnier"],
      ],
    );
  });

  it("range sans catégorie ce qui n'en a pas", () => {
    const { coming, done } = recap(
      [
        echeance({
          categorie: null,
          recurrence: once("2026-10-15"),
          completions: [
            { occurrence: d("2026-10-01"), faiteLe: d("2026-10-12") },
          ],
        }),
      ],
      TODAY,
    );

    expect(coming[0]?.category).toBe(SANS_CATEGORIE);
    expect(done[0]).toMatchObject({ category: SANS_CATEGORIE, detail: "" });
  });
});

describe("libelleFoyer", () => {
  it.each([
    ["Foyer Dulong", "Foyer · Dulong"],
    ["Dulong", "Foyer · Dulong"],
    ["  foyer de démonstration ", "Foyer · Démonstration"],
    ["Foyer d'Artagnan", "Foyer · Artagnan"],
    ["Foyer des Martin", "Foyer · Martin"],
    // Without « Foyer » in front, nothing is removed.
    ["Des Martin", "Foyer · Des Martin"],
    ["Foyer", ""],
    ["   ", ""],
    [null, ""],
  ])("« %s » → « %s »", (nom, libelle) => {
    expect(libelleFoyer(nom)).toBe(libelle);
  });
});

describe("consommables à l'accueil et dans À venir (§ 5.3)", () => {
  // 50 km a day; 118,250 km on 13 October.
  const RELEVES = [
    { le: d("2025-10-13"), valeur: 100_000 },
    { le: d("2026-10-13"), valeur: 118_250 },
  ];
  const conso = (champs: Partial<ConsommableRow>): ConsommableRow => ({
    id: "c",
    intitule: "Vidange",
    ficheId: "f",
    ficheTitre: "La voiture",
    categorie: "Véhicule",
    tenue: "ferme",
    seuil: 0.075,
    dureeKm: 15_000,
    dureeTemps: null,
    remplacements: [{ le: d("2026-03-01"), compteur: 104_000 }],
    releves: RELEVES,
    ...champs,
  });
  const vue = (c: ConsommableRow) =>
    homeDeadlines([], TODAY, [c]).find(v => v.id === `consommable-${c.id}`);

  it("entre à l'accueil en préavis, avec une date estimée", () => {
    // Limit 119,000: 750 km, 15 days; notice 7.5 % = 23 days.
    expect(vue(conso({}))).toMatchObject({
      title: "Vidange",
      state: "en préavis",
      // The first of the two terms is enough: the estimated date, or the km.
      when: "dans 15 jours / 800 km",
      verb: "Fait",
      // « Fait » asks for the date and the counter, estimated as a hint.
      remplacement: {
        consommableId: "c",
        auCompteur: true,
        estimation: 118_300,
      },
      tenure: "ferme",
      importance: "normal",
      category: "Véhicule",
      icon: "vehicle",
      detail: "vers le 28 octobre 2026, estimé au compteur · La voiture",
      history: [{ text: expect.stringMatching(/^Remplacé à 104.000 km$/) }],
    });
  });

  it("⚠️ en retard, il monte à critique et passe au rang 1", () => {
    const ids = homeDeadlines([echeance({ id: "due" })], TODAY, [
      conso({ remplacements: [{ le: d("2026-01-01"), compteur: 100_000 }] }),
    ]).map(v => [v.id, v.importance, v.state]);

    expect(ids).toEqual([
      ["consommable-c", "critique", "en retard"],
      ["due", "normal", "due"],
    ]);
  });

  it("en retard, il dit les kilomètres de trop", () => {
    // Limit 115,000, 118,250 estimated: 3,250 km, 65 days.
    const [carte] = homeDeadlines([], TODAY, [
      conso({ remplacements: [{ le: d("2026-01-01"), compteur: 100_000 }] }),
    ]);

    expect(carte?.when).toBe("depuis 65 jours / 3\u202f200 km de trop");
  });

  it("souple, dû aujourd'hui : à faire, au rang 3, sans monter", () => {
    expect(
      vue(
        conso({
          tenue: "souple",
          dureeKm: null,
          dureeTemps: { count: 1, unit: "day" },
          remplacements: [{ le: d("2026-10-12"), compteur: null }],
          categorie: null,
          releves: [],
        }),
      ),
    ).toMatchObject({
      // By time alone, and without a reading: no mileage, no estimate.
      remplacement: { consommableId: "c", auCompteur: false, estimation: null },
      state: "due",
      importance: "normal",
      raised: false,
      tenure: "souple",
      detail: "13 octobre 2026 · La voiture",
      category: SANS_CATEGORIE,
      history: [{ text: "Remplacé" }],
    });
  });

  it("⚠️ souple et en retard : reste dû, normal, derrière les critiques", () => {
    const ids = homeDeadlines(
      [echeance({ id: "critique", importance: "critique" })],
      TODAY,
      [
        conso({
          tenue: "souple",
          remplacements: [{ le: d("2026-01-01"), compteur: 100_000 }],
        }),
      ],
    ).map(v => [v.id, v.importance, v.state]);

    expect(ids).toEqual([
      ["critique", "critique", "due"],
      ["consommable-c", "normal", "en retard"],
    ]);
  });

  it("ferme : important à la moitié du préavis, en kilomètres", () => {
    // Limit 118,500 km, 118,250 on the counter: 250 km left out of 1,125.
    expect(
      vue(
        conso({ remplacements: [{ le: d("2026-03-01"), compteur: 103_500 }] }),
      ),
    ).toMatchObject({ importance: "important", raised: true });
  });

  it("le seuil de l'objet ouvre le préavis plus tôt", () => {
    // 2,750 km left: outside the 7.5 % notice (1,125), inside at 20 %.
    const loin = conso({
      remplacements: [{ le: d("2026-03-01"), compteur: 106_000 }],
    });

    expect(vue(loin)).toBeUndefined();
    expect(vue({ ...loin, seuil: 0.2 })).toMatchObject({ state: "en préavis" });
  });

  it("loin : seulement dans À venir, à sa date estimée", () => {
    const courroie = conso({
      intitule: "Courroie",
      dureeKm: 120_000,
      remplacements: [{ le: d("2020-01-01"), compteur: 50_000 }],
    });

    expect(vue(courroie)).toBeUndefined();
    expect(upcomingItems([], TODAY, [courroie])).toEqual([
      {
        date: "2029-08-13",
        title: "Courroie",
        detail: "La voiture · date estimée au compteur",
        category: "Véhicule",
        importance: "normal",
        raised: false,
        tenure: "ferme",
      },
    ]);
  });

  it("À venir range consommables et échéances par date", () => {
    const items = upcomingItems(
      [
        echeance({
          titre: "Plus tard",
          recurrence: { kind: "once", on: d("2026-12-01") },
        }),
      ],
      TODAY,
      [
        conso({
          dureeKm: null,
          dureeTemps: { count: 1, unit: "month" },
          remplacements: [{ le: d("2026-10-01"), compteur: null }],
          categorie: null,
        }),
      ],
    );

    expect(items.map(i => [i.date, i.title, i.detail, i.category])).toEqual([
      ["2026-11-01", "Vidange", "La voiture", SANS_CATEGORIE],
      ["2026-12-01", "Plus tard", "", "Maison"],
    ]);
  });

  it("montre les derniers remplacements, le plus récent d'abord", () => {
    expect(
      vue(
        conso({
          remplacements: [
            { le: d("2025-09-01"), compteur: null },
            { le: d("2026-03-01"), compteur: 104_000 },
          ],
        }),
      )?.history.map(h => h.text),
    ).toEqual([expect.stringMatching(/^Remplacé à /), "Remplacé"]);
  });

  it("rien pour un consommable sans remplacement noté", () => {
    const sans = conso({ remplacements: [] });

    expect(homeDeadlines([], TODAY, [sans])).toEqual([]);
    expect(upcomingItems([], TODAY, [sans])).toEqual([]);
  });
});

describe("sorte d'une échéance et icône (§ 5.4)", () => {
  it("reconnaît une fin de garantie à sa forme, quelle que soit sa catégorie", () => {
    const garantie = echeance({
      categorie: "Cuisine",
      recurrence: {
        kind: "derived",
        sourceDate: d("2026-01-01"),
        offset: { count: 2, unit: "year" },
      },
    });

    expect(sorteEcheance(garantie)).toBe("garantie");
    expect(sorteEcheance(echeance({}))).toBe("rappel");
    expect(sorteEcheance(echeance({ recurrence: null }))).toBe("rappel");
    expect(homeDeadlines([garantie], d("2027-12-28"))[0]?.icon).toBe(
      "warranty",
    );
  });

  it("garde l'icône de la catégorie pour un entretien", () => {
    expect(iconFor("Véhicule", "entretien")).toBe("vehicle");
    expect(iconFor("Cuisine", "garantie")).toBe("warranty");
  });
});

describe("pets' care (14/12/2026)", () => {
  const soin = (id: string, nom: string, champs: Partial<EcheanceRow> = {}) =>
    echeance({
      id,
      titre: `Vaccin — ${nom}`,
      categorie: "Animaux",
      soin: "vaccin",
      ficheId: `fiche-${id}`,
      ficheTitre: nom,
      recurrence: vaccin("2026-10-13"),
      ...champs,
    });
  const vaccin = (firstOn: string, count = 1) => ({
    kind: "sinceCompletion" as const,
    after: { count, unit: "year" as const },
    firstOn: d(firstOn),
  });

  it("asks for the date on its ordinary card when one animal is due", () => {
    const [vue, ...autres] = homeDeadlines(
      [
        soin("a", "Rex", {
          recurrence: vaccin("2024-01-01"),
          completions: [
            { occurrence: d("2024-01-01"), faiteLe: d("2025-10-15") },
          ],
        }),
      ],
      TODAY,
    );

    expect(autres).toEqual([]);
    expect(vue).toMatchObject({
      id: "a",
      title: "Vaccin — Rex",
      icon: "pet",
      ficheId: "fiche-a",
      soins: {
        every: { count: 1, unit: "year" },
        animaux: [
          {
            echeanceId: "a",
            ficheId: "fiche-a",
            nom: "Rex",
            dernier: "2025-10-15",
            limite: "2026-10-15",
          },
        ],
      },
    });
  });

  it("⚠️ makes one card of the same care due the same day", () => {
    const vues = homeDeadlines(
      [
        soin("a", "Rex", {
          completions: [
            { occurrence: d("2024-10-13"), faiteLe: d("2024-10-10") },
            { occurrence: d("2025-10-13"), faiteLe: d("2025-10-13") },
          ],
        }),
        soin("b", "Noisette"),
        echeance({ id: "autre" }),
      ],
      TODAY,
    );

    expect(vues.map(v => v.id).sort()).toEqual([
      "autre",
      "soin-vaccin-2026-10-13",
    ]);
    expect(vues.find(v => v.soins)).toMatchObject({
      title: "Vaccin",
      detail: "13 octobre 2026 · Noisette, Rex",
      icon: "pet",
      ficheId: null,
      history: [
        { date: "13 oct.", text: "Rex" },
        { date: "10 oct.", text: "Rex" },
      ],
      soins: {
        animaux: [
          { echeanceId: "b", nom: "Noisette", dernier: null },
          { echeanceId: "a", nom: "Rex", dernier: "2025-10-13" },
        ],
      },
    });
  });

  it("keeps apart another care, another day, another interval, another recipient", () => {
    const vues = homeDeadlines(
      [
        soin("a", "Rex"),
        soin("vermifuge", "Rex", { soin: "vermifuge" }),
        soin("demain", "Noisette", { recurrence: vaccin("2026-10-14") }),
        soin("bisannuel", "Noisette", { recurrence: vaccin("2026-10-13", 2) }),
        soin("moi", "Noisette", { destinataire: "Moi" }),
      ],
      TODAY,
    );

    expect(vues.map(v => v.id).sort()).toEqual([
      "a",
      "bisannuel",
      "demain",
      "moi",
      "vermifuge",
    ]);
  });

  it("⚠️ gives two cards of the same care and day distinct ids", () => {
    const vues = homeDeadlines(
      [
        soin("a", "Rex"),
        soin("b", "Noisette"),
        soin("c", "Rex", { destinataire: "Moi" }),
        soin("d", "Noisette", { destinataire: "Moi" }),
      ],
      TODAY,
    );

    expect(vues.map(v => v.id).sort()).toEqual([
      "soin-vaccin-2026-10-13-1-year-Foyer",
      "soin-vaccin-2026-10-13-1-year-Moi",
    ]);
  });

  it("looks like the most pressing of the group", () => {
    const passe = { recurrence: vaccin("2026-10-11"), toleranceJours: 0 };
    const vue = (...rows: EcheanceRow[]) => homeDeadlines(rows, TODAY)[0];

    expect(
      vue(
        soin("a", "Rex", { ...passe, toleranceJours: 5 }),
        soin("b", "Noisette", { ...passe, importance: "critique" }),
      ),
    ).toMatchObject({ importance: "critique", tone: "critical" });
    expect(
      vue(
        soin("a", "Rex", { ...passe, toleranceJours: 5 }),
        soin("b", "Noisette", {
          ...passe,
          tenue: "ferme",
          importance: "critique",
        }),
        soin("c", "Caramel", { ...passe, importance: "critique" }),
      ),
    ).toMatchObject({ state: "en retard", tenure: "ferme" });
    expect(
      vue(
        soin("a", "Rex", { importance: "critique" }),
        soin("b", "Noisette", { importance: "critique", tenue: "ferme" }),
      ),
    ).toMatchObject({ state: "due", tenure: "ferme" });
  });

  it("names the animal by its échéance when its fiche is hidden from me", () => {
    const [vue] = homeDeadlines(
      [soin("a", "Rex", { ficheTitre: null })],
      TODAY,
    );

    expect(vue?.soins?.animaux[0]?.nom).toBe("Vaccin — Rex");
  });

  it("⚠️ never groups a care it cannot tick with its date", () => {
    const vues = homeDeadlines(
      [
        soin("a", "Rex", { ficheId: null }),
        soin("b", "Noisette", { recurrence: { kind: "once", on: TODAY } }),
      ],
      TODAY,
    );

    expect(vues.map(v => [v.id, v.soins])).toEqual([
      ["a", undefined],
      ["b", undefined],
    ]);
  });

  it("keeps one line per animal in « À venir » and on its fiche", () => {
    const rows = [soin("a", "Rex"), soin("b", "Noisette")];

    expect(upcomingItems(rows, TODAY).map(i => i.title)).toEqual([
      "Vaccin — Rex",
      "Vaccin — Noisette",
    ]);
    expect(echeancesDeFiche(rows, "fiche-a", TODAY)).toMatchObject([
      { id: "a", vue: { id: "a", soins: { animaux: [{ nom: "Rex" }] } } },
    ]);
  });

  it("⚠️ ticks each at the occurrence shown, or nothing at all", () => {
    const rows = [
      soin("a", "Rex"),
      soin("b", "Noisette"),
      echeance({ id: "autre" }),
    ];
    const limite = "2026-10-13";
    const change = {
      erreur: "Une échéance a changé entre-temps : recharge la page.",
    };
    const cocher = (ids: string[], vue = limite, le = "2026-10-01") =>
      soinsACocher(
        rows,
        ids.map(echeanceId => ({ echeanceId, limite: vue })),
        d(le),
        TODAY,
      );

    expect(cocher(["a", "b"])).toEqual({
      soins: [
        { id: "a", occurrence: d(limite) },
        { id: "b", occurrence: d(limite) },
      ],
    });
    expect(cocher(["a", "autre"])).toEqual(change);
    expect(cocher(["a", "inconnue"])).toEqual(change);
    expect(cocher(["a"], "2025-10-13")).toEqual(change);
    expect(cocher(["a"], limite, "2026-10-14")).toEqual({
      erreur: "La date ne peut pas être dans le futur.",
    });
    expect(occurrenceAFaire(soin("a", "Rex"), TODAY)).toBeNull();
  });
});

describe("la fiche : ses échéances et ses consommables", () => {
  it("range les échéances de la fiche, sans occurrence à la fin", () => {
    const lieeA = (id: string, titre: string, on: string | null) =>
      echeance({
        id,
        titre,
        ficheId: "f",
        recurrence: on === null ? null : { kind: "once", on: d(on) },
      });
    const lignes = echeancesDeFiche(
      [
        lieeA("tard", "Assurance", "2026-10-20"),
        lieeA("sans-b", "Rangement", null),
        lieeA("tot", "Contrôle", "2026-10-15"),
        lieeA("sans-a", "Nettoyage", null),
        echeance({ id: "ailleurs", ficheId: "g" }),
      ],
      "f",
      TODAY,
    );

    expect(lignes.map(l => [l.id, l.quand])).toEqual([
      ["tot", "dans 2 jours"],
      ["tard", "dans 7 jours"],
      ["sans-a", null],
      ["sans-b", null],
    ]);
    expect(lignes[0]?.vue).toMatchObject({ id: "tot", title: "Contrôle" });
    expect(lignes[2]?.vue).toBeNull();
  });

  // 50 km a day; 118,250 km on 13 October.
  const RELEVES = [
    { le: d("2025-10-13"), valeur: 100_000 },
    { le: d("2026-10-13"), valeur: 118_250 },
  ];
  const conso = (champs: Partial<ConsommableRow>): ConsommableRow => ({
    id: "c",
    intitule: "Vidange",
    ficheId: "f",
    ficheTitre: "La voiture",
    categorie: "Véhicule",
    tenue: "ferme",
    seuil: 0.075,
    dureeKm: 15_000,
    dureeTemps: null,
    remplacements: [{ le: d("2026-03-01"), compteur: 104_000 }],
    releves: RELEVES,
    ...champs,
  });

  it("donne le dernier et le prochain remplacement, le plus proche devant", () => {
    const lignes = consommablesDeFiche(
      [
        conso({
          id: "temps",
          intitule: "Filtre",
          dureeKm: null,
          dureeTemps: { count: 1, unit: "year" },
          remplacements: [
            { le: d("2025-03-01"), compteur: null },
            { le: d("2026-03-01"), compteur: null },
          ],
        }),
        conso({ id: "jamais", intitule: "Bougies", remplacements: [] }),
        conso({ id: "km" }),
        conso({
          id: "sans-km",
          intitule: "Courroie",
          remplacements: [{ le: d("2026-03-01"), compteur: null }],
        }),
        conso({ id: "ailleurs", ficheId: "g" }),
      ],
      "f",
      TODAY,
    );

    expect(lignes.map(({ vue: _, ...l }) => l)).toEqual([
      {
        id: "km",
        intitule: "Vidange",
        dernier: "1 mars 2026 · 104\u202f000 km",
        prochain: "vers le 28 octobre 2026 · 119\u202f000 km",
        quand: "dans 15 jours / 800 km",
        donneeManquante: false,
      },
      {
        id: "temps",
        intitule: "Filtre",
        dernier: "1 mars 2026",
        prochain: "1 mars 2027",
        quand: "dans 139 jours",
        donneeManquante: false,
      },
      {
        id: "jamais",
        intitule: "Bougies",
        dernier: null,
        prochain: null,
        quand: null,
        donneeManquante: true,
      },
      {
        id: "sans-km",
        intitule: "Courroie",
        dernier: "1 mars 2026 · km non noté",
        prochain: null,
        quand: null,
        donneeManquante: true,
      },
    ]);
    expect(lignes[0]?.vue).toMatchObject({ id: "consommable-km" });
    expect(lignes[2]?.vue).toBeNull();
  });
});
