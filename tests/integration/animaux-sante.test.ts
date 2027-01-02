import postgres from "postgres";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  depensesDuCarnet,
  interventionsDuCarnet,
  reperesDuCarnet,
} from "@/lib/data/carnet";
import { lire, type VisiteSaisie, visiteSaisie } from "@/lib/data/saisie";
import {
  ajouterPieceJointe,
  annulerCompletions,
  archiverFiche,
  commeMembre,
  completer,
  creerEcheance,
  creerFiche,
  interventionDeFiche,
  lireCarnet,
  lireFiche,
  listerEcheances,
  noterIntervention,
  type Tx,
} from "@/lib/data/store";
import type { Nature } from "@/lib/data/views";
import { enregistrerVisite, soinsProposables } from "@/lib/data/visite";
import { fromISO } from "@/lib/domain/plain-date";
import { type CleSoin, SOIN_LABELS, sourceSoin } from "@/lib/domain/soins";
import { DIRECT_URL } from "./env";

/**
 * A pet's health log (decision of 14/12/2026) against the local database,
 * under the RLS of the `authenticated` role.
 */
const owner = postgres(DIRECT_URL, { max: 1, onnotice: () => {} });
const TODAY = fromISO("2026-12-14");

afterAll(async () => {
  await owner.end();
});

let moi: string;
let conjoint: string;
let voisin: string;

async function foyer(nom: string): Promise<string> {
  const [row] = await owner`
    insert into app.foyers (nom) values (${nom}) returning id`;

  return row?.id as string;
}

async function membre(foyerId: string, nom: string): Promise<string> {
  const compte = `${nom}-${crypto.randomUUID()}`;
  await owner`
    insert into app.membres (foyer_id, auth_user_id)
    values (${foyerId}, ${compte})`;

  return compte;
}

beforeEach(async () => {
  const nous = await foyer("Nous");
  moi = await membre(nous, "moi");
  conjoint = await membre(nous, "conjoint");
  voisin = await membre(await foyer("Eux"), "voisin");
});

const comme = <T>(compte: string, run: (tx: Tx) => Promise<T>) =>
  commeMembre(owner, compte, run);

const fiche = (titre: string, nature: Nature = "animal") =>
  comme(moi, tx =>
    creerFiche(tx, { nature, titre, categorie: null, attributs: [] }),
  );

const soin = (ficheId: string, cle: CleSoin, premier: string) =>
  comme(moi, tx =>
    creerEcheance(tx, {
      titre: SOIN_LABELS[cle],
      categorie: null,
      recurrence: {
        kind: "sinceCompletion",
        after: { count: 1, unit: "year" },
        firstOn: premier,
        source: sourceSoin(cle),
      },
      toleranceJours: 0,
      preavisJours: 14,
      tenue: "souple",
      importance: "normal",
      ficheId,
      derniereFois: null,
      rappels: [],
      notifier: null,
    }),
  );

function saisie(champs: Record<string, unknown>): VisiteSaisie {
  const lue = lire(visiteSaisie, {
    le: "2026-12-10",
    motif: "",
    soins: [],
    cout: "",
    note: "",
    ...champs,
  });

  if (!lue.ok) {
    throw new Error(JSON.stringify(lue.erreurs));
  }

  return lue.valeur;
}

const visiter = (compte: string, champs: Record<string, unknown>) =>
  comme(compte, tx => enregistrerVisite(tx, saisie(champs), TODAY));

async function visiteReussie(champs: Record<string, unknown>): Promise<string> {
  const resultat = await visiter(moi, champs);

  if (!resultat.ok) {
    throw new Error(resultat.erreur);
  }

  return resultat.interventionId;
}

const carnetDe = (compte: string, ficheId: string) =>
  comme(compte, tx => lireCarnet(tx, ficheId));

const piece = (ficheId: string, interventionId?: string) => ({
  ficheId,
  nom: "Ordonnance",
  typeMime: "application/pdf",
  taille: 1024,
  cle: `fiches/${ficheId}/${crypto.randomUUID()}.pdf`,
  interventionId,
});

describe("noter une visite", () => {
  it("⚠️ garde d'un coup le motif, le soin à sa date réelle, le coût et la note", async () => {
    const rex = await fiche("Rex");
    const vaccin = await soin(rex, "vaccin", "2026-12-20");
    const avant = await carnetDe(moi, rex);

    // The care is not maintenance: it opens no maintenance log.
    expect(avant).toEqual({
      entretien: false,
      echeances: [],
      controles: [],
      soins: [vaccin],
      entrees: [],
    });

    const interventionId = await visiteReussie({
      ficheId: rex,
      motif: "Contrôle",
      soins: [{ echeanceId: vaccin, limite: "2026-12-20" }],
      cout: "62,50",
      note: "Tout va bien.",
    });
    const [carnet, rows] = await comme(conjoint, tx =>
      Promise.all([lireCarnet(tx, rex), listerEcheances(tx)]),
    );
    const visites = interventionsDuCarnet(carnet.entrees);

    expect(visites).toMatchObject([
      {
        cle: interventionId,
        le: "2026-12-10",
        cout: 62.5,
        remarque: "Tout va bien.",
      },
    ]);
    expect(visites[0]?.lignes.map(l => l.libelle).sort()).toEqual([
      "Contrôle",
      "Vaccin",
    ]);
    expect(depensesDuCarnet(visites, 2026)[0]?.total).toBe(62.5);
    // The next one is counted from the real date.
    expect(rows.find(r => r.id === vaccin)?.completions).toEqual([
      { occurrence: fromISO("2026-12-20"), faiteLe: fromISO("2026-12-10") },
    ]);
    expect(soinsProposables(rows, carnet, TODAY)).toMatchObject([
      { echeanceId: vaccin, limite: "2027-12-10", dernier: "2026-12-10" },
    ]);
  });

  it("met au carnet un soin noté seul, depuis l'accueil", async () => {
    const rex = await fiche("Rex");
    const griffes = await soin(rex, "griffes", "2026-12-14");
    await comme(moi, tx =>
      completer(tx, griffes, fromISO("2026-12-14"), fromISO("2026-12-13")),
    );

    expect((await carnetDe(moi, rex)).entrees).toEqual([
      {
        genre: "echeance",
        libelle: "Griffes",
        le: "2026-12-13",
        compteur: null,
        intervention: null,
        cout: null,
        note: null,
        remarque: null,
      },
    ]);
  });

  it("⚠️ garde une fois la visite dont le seul soin a été annulé", async () => {
    const rex = await fiche("Rex");
    const vaccin = await soin(rex, "vaccin", "2026-12-20");
    const interventionId = await visiteReussie({
      ficheId: rex,
      soins: [{ echeanceId: vaccin, limite: "2026-12-20" }],
      cout: "40",
    });
    const [faite] = await owner`
      select id::text from app.completions where echeance_id = ${vaccin}`;
    await comme(moi, tx => annulerCompletions(tx, [faite?.id as string]));

    expect(
      interventionsDuCarnet((await carnetDe(moi, rex)).entrees),
    ).toMatchObject([{ cle: interventionId, cout: 40, lignes: [] }]);
  });

  it("⚠️ n'enregistre rien si un soin a changé, ou n'est pas de cette fiche", async () => {
    const rex = await fiche("Rex");
    const noisette = await fiche("Noisette");
    const deRex = await soin(rex, "vaccin", "2026-12-20");
    const deNoisette = await soin(noisette, "vaccin", "2026-12-20");
    const changee = {
      ok: false,
      erreur: "Une échéance a changé entre-temps : recharge la page.",
    };

    expect(
      await visiter(moi, {
        ficheId: rex,
        motif: "Contrôle",
        soins: [{ echeanceId: deRex, limite: "2026-12-01" }],
      }),
    ).toEqual(changee);
    expect(
      await visiter(moi, {
        ficheId: rex,
        motif: "Contrôle",
        soins: [
          { echeanceId: deRex, limite: "2026-12-20" },
          { echeanceId: deNoisette, limite: "2026-12-20" },
        ],
      }),
    ).toEqual(changee);
    expect((await carnetDe(moi, rex)).entrees).toEqual([]);
    expect((await carnetDe(moi, noisette)).entrees).toEqual([]);
  });

  it("⚠️ refuse une fiche archivée, d'une autre nature ou d'un autre foyer", async () => {
    const rex = await fiche("Rex");
    const archivee = await fiche("Noisette");
    const voiture = await fiche("La voiture", "vehicule");
    await comme(moi, tx => archiverFiche(tx, archivee));
    const refus = {
      ok: false,
      erreur: "Une visite se note sur la fiche active d'un animal.",
    };

    expect(
      await visiter(moi, { ficheId: archivee, motif: "Contrôle" }),
    ).toEqual(refus);
    expect(await visiter(moi, { ficheId: voiture, motif: "Contrôle" })).toEqual(
      refus,
    );
    expect(await visiter(voisin, { ficheId: rex, motif: "Contrôle" })).toEqual(
      refus,
    );
  });

  it("⚠️ ne propose ni un soin masqué à un membre, ni un soin arrêté", async () => {
    const rex = await fiche("Rex");
    const prive = await soin(rex, "vaccin", "2026-12-20");
    const arrete = await soin(rex, "griffes", "2026-12-20");
    await owner`update app.echeances set prive = true where id = ${prive}`;
    await owner`
      update app.echeances set archivee_le = now() where id = ${arrete}`;

    expect((await carnetDe(moi, rex)).soins).toEqual([]);
  });
});

describe("les échéances saisies à la main", () => {
  const main = (
    ficheId: string,
    titre: string,
    recurrence: Parameters<typeof creerEcheance>[1]["recurrence"],
  ) =>
    comme(moi, tx =>
      creerEcheance(tx, {
        titre,
        categorie: null,
        recurrence,
        toleranceJours: 0,
        preavisJours: 14,
        tenue: "souple",
        importance: "normal",
        ficheId,
        derniereFois: null,
        rappels: [],
        notifier: null,
      }),
    );

  it("⚠️ se cochent dans la visite, à la date vue, même en avance", async () => {
    const rex = await fiche("Rex");
    const detartrage = await main(rex, "Détartrage", {
      kind: "once",
      on: "2027-03-01",
    });
    const autre = await main(rex, "Bilan surprise", {
      kind: "once",
      on: "2027-03-01",
    });
    await owner`update app.echeances set prive = true where id = ${autre}`;
    const proposees = () =>
      comme(moi, async tx =>
        soinsProposables(
          await listerEcheances(tx),
          await lireCarnet(tx, rex),
          TODAY,
        ),
      );

    // The private one stays out: the household reads the visit.
    expect(await proposees()).toMatchObject([
      { echeanceId: detartrage, nom: "Détartrage", limite: "2027-03-01" },
    ]);

    const visite = await visiteReussie({
      ficheId: rex,
      soins: [{ echeanceId: detartrage, limite: "2027-03-01" }],
      cout: "80",
    });

    expect(await proposees()).toEqual([]);
    expect(
      interventionsDuCarnet((await carnetDe(moi, rex)).entrees),
    ).toMatchObject([
      { cle: visite, cout: 80, lignes: [{ libelle: "Détartrage" }] },
    ]);
    // A series on fixed dates is not ticked ahead: that reminder would be lost.
    const rage = await main(rex, "Rage", { kind: "annual", month: 3, day: 1 });

    expect(await proposees()).toEqual([]);
    expect(
      await visiter(moi, {
        ficheId: rex,
        soins: [{ echeanceId: rage, limite: "2027-03-01" }],
      }),
    ).toMatchObject({ ok: false });
    // Private, it is refused even if it is sent.
    expect(
      await visiter(moi, {
        ficheId: rex,
        soins: [{ echeanceId: autre, limite: "2027-03-01" }],
      }),
    ).toMatchObject({ ok: false });
  });
});

describe("une visite envoyée deux fois", () => {
  const deja = {
    ok: false,
    erreur:
      "Cette visite est déjà enregistrée, telle que tu l'avais saisie d'abord : ce que tu as changé depuis n'est pas gardé.",
    dejaNotee: true,
  };

  it("⚠️ n'est notée qu'une fois, même si la première réponse s'est perdue", async () => {
    const rex = await fiche("Rex");
    const vaccin = await soin(rex, "vaccin", "2026-12-20");
    const envoi = {
      id: crypto.randomUUID(),
      ficheId: rex,
      motif: "Contrôle",
      soins: [{ echeanceId: vaccin, limite: "2026-12-20" }],
      cout: "62,50",
      note: "Tout va bien.",
    };

    expect(await visiteReussie(envoi)).toBe(envoi.id);
    expect(await visiteReussie(envoi)).toBe(envoi.id);

    const visites = interventionsDuCarnet((await carnetDe(moi, rex)).entrees);

    expect(visites).toHaveLength(1);
    expect(visites[0]?.lignes).toHaveLength(2);
  });

  it("⚠️ n'est notée qu'une fois par deux envois simultanés", async () => {
    const rex = await fiche("Rex");
    const vaccin = await soin(rex, "vaccin", "2026-12-20");
    const envoi = saisie({
      id: crypto.randomUUID(),
      ficheId: rex,
      soins: [{ echeanceId: vaccin, limite: "2026-12-20" }],
      cout: "40",
    });
    const second = postgres(DIRECT_URL, { max: 1, onnotice: () => {} });

    try {
      const resultats = await Promise.all(
        [owner, second].map(sql =>
          commeMembre(sql, moi, tx => enregistrerVisite(tx, envoi, TODAY)),
        ),
      );

      expect(resultats).toEqual([
        { ok: true, interventionId: envoi.id },
        { ok: true, interventionId: envoi.id },
      ]);
    } finally {
      await second.end();
    }

    expect(
      interventionsDuCarnet((await carnetDe(moi, rex)).entrees),
    ).toHaveLength(1);
  });

  it.each([
    ["la date", { le: "2026-12-09" }],
    ["le motif", { motif: "Urgence" }],
    ["le coût", { cout: "50" }],
    ["la note", { note: "À revoir." }],
    ["les soins", { soins: [] }],
  ])("⚠️ le dit, renvoyée avec un changement : %s", async (_quoi, change) => {
    const rex = await fiche("Rex");
    const vaccin = await soin(rex, "vaccin", "2026-12-20");
    const envoi = {
      id: crypto.randomUUID(),
      ficheId: rex,
      motif: "Contrôle",
      soins: [{ echeanceId: vaccin, limite: "2026-12-20" }],
      cout: "40",
    };
    await visiteReussie(envoi);

    // Nothing typed since is lost unseen.
    expect(await visiter(moi, { ...envoi, ...change })).toEqual(deja);
  });

  it("⚠️ ne prend pas l'identifiant d'une autre fiche", async () => {
    const rex = await fiche("Rex");
    const noisette = await fiche("Noisette");
    const id = await visiteReussie({ ficheId: rex, motif: "Contrôle" });

    expect(
      await visiter(moi, { id, ficheId: noisette, motif: "Contrôle" }),
    ).toEqual({
      ok: false,
      erreur: "L'enregistrement a échoué : recharge la page.",
    });
    expect((await carnetDe(moi, noisette)).entrees).toEqual([]);
  });
});

describe("le fichier d'une visite", () => {
  it("se relit avec sa visite, et sans visite reste à la fiche", async () => {
    const rex = await fiche("Rex");
    const visite = await visiteReussie({ ficheId: rex, motif: "Contrôle" });
    const [jointe, seule] = await comme(moi, async tx => [
      await ajouterPieceJointe(tx, piece(rex, visite)),
      await ajouterPieceJointe(tx, piece(rex)),
    ]);
    const lue = await comme(conjoint, tx => lireFiche(tx, rex));

    expect(new Map(lue?.pieces.map(p => [p.id, p.interventionId]))).toEqual(
      new Map([
        [jointe, visite],
        [seule, null],
      ]),
    );
  });

  it("⚠️ ne rejoint pas la visite d'une autre fiche", async () => {
    const rex = await fiche("Rex");
    const noisette = await fiche("Noisette");
    const visite = await visiteReussie({ ficheId: rex, motif: "Contrôle" });

    expect(await comme(moi, tx => interventionDeFiche(tx, rex, visite))).toBe(
      true,
    );
    expect(
      await comme(moi, tx => interventionDeFiche(tx, noisette, visite)),
    ).toBe(false);
    // The last word belongs to the database.
    await expect(
      comme(moi, tx => ajouterPieceJointe(tx, piece(noisette, visite))),
    ).rejects.toThrow(/intervention de sa fiche/);
  });
});

describe("la visite d'un autre foyer", () => {
  it("⚠️ ne se voit ni ne s'écrit", async () => {
    const rex = await fiche("Rex");
    const vaccin = await soin(rex, "vaccin", "2026-12-20");
    const visite = await visiteReussie({
      ficheId: rex,
      soins: [{ echeanceId: vaccin, limite: "2026-12-20" }],
      cout: "40",
      note: "Tout va bien.",
    });

    expect(await carnetDe(voisin, rex)).toEqual({
      entretien: false,
      echeances: [],
      controles: [],
      soins: [],
      entrees: [],
    });
    expect(
      await comme(voisin, tx => interventionDeFiche(tx, rex, visite)),
    ).toBe(false);
    await expect(
      comme(voisin, tx => ajouterPieceJointe(tx, piece(rex, visite))),
    ).rejects.toThrow();
    await expect(
      comme(voisin, tx =>
        noterIntervention(tx, {
          ficheId: rex,
          le: TODAY,
          compteur: null,
          cout: null,
          consommables: [],
          echeances: [],
          libres: ["Intrus"],
          note: "Intrus",
        }),
      ),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("le carnet d'un véhicule", () => {
  it("⚠️ ne change pas : ni soin, ni visite sans ligne", async () => {
    const voiture = await fiche("La voiture", "vehicule");
    const revision = await comme(moi, tx =>
      creerEcheance(tx, {
        titre: "Révision",
        categorie: null,
        recurrence: { kind: "once", on: "2026-12-10" },
        toleranceJours: 0,
        preavisJours: 14,
        tenue: "souple",
        importance: "normal",
        ficheId: voiture,
        derniereFois: null,
        rappels: [],
        notifier: null,
      }),
    );
    await comme(moi, tx =>
      noterIntervention(tx, {
        ficheId: voiture,
        le: fromISO("2026-12-10"),
        compteur: 45_000,
        cout: 320,
        consommables: [],
        echeances: [
          { id: revision, occurrence: fromISO("2026-12-10"), note: null },
        ],
        libres: [],
      }),
    );
    const carnet = await carnetDe(moi, voiture);

    expect(carnet).toMatchObject({
      entretien: true,
      echeances: [revision],
      soins: [],
      entrees: [{ libelle: "Révision", cout: 320, remarque: null }],
    });
    expect(reperesDuCarnet(carnet.entrees)).toEqual([
      { le: "2026-12-10", compteur: 45_000, libelles: [] },
    ]);

    const [faite] = await owner`
      select id::text from app.completions where echeance_id = ${revision}`;
    await comme(moi, tx => annulerCompletions(tx, [faite?.id as string]));

    expect((await carnetDe(moi, voiture)).entrees).toEqual([]);
  });
});
