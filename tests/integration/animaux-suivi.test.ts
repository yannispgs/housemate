import postgres from "postgres";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  type Attribut,
  echeanceSaisie,
  nouvelleEcheance,
} from "@/lib/data/saisie";
import { type SoinSaisi, soinsDe } from "@/lib/data/soins";
import {
  annulerCompletions,
  archiverFiche,
  commeMembre,
  creerEcheance,
  creerFiche,
  lireFiche,
  listerEcheances,
  listerEcheancesSoins,
  modifierSoins,
  reclasserFiche,
  renommerFiche,
  type Tx,
} from "@/lib/data/store";
import { aujourdhuiAParis } from "@/lib/data/today";
import { situer } from "@/lib/data/views";
import { addDays, addYears, toISO } from "@/lib/domain/plain-date";
import { DIRECT_URL } from "./env";

/** A pet's followed care against the local database, under RLS. */
const owner = postgres(DIRECT_URL, { max: 1, onnotice: () => {} });

afterAll(async () => {
  await owner.end();
});

// The real day: the database refuses a completion dated in the future.
const TODAY = aujourdhuiAParis();
const jour = (n: number) => toISO(addDays(TODAY, n));
const AN = { count: 1, unit: "year" } as const;

const VACCIN: SoinSaisi = { cle: "vaccin", every: AN, dernier: null };
const GRIFFES: SoinSaisi = {
  cle: "griffes",
  every: { count: 6, unit: "week" },
  dernier: null,
};

let moi: string;
let conjoint: string;
let voisin: string;

async function membre(foyer: string, nom: string): Promise<string> {
  const compte = `${nom}-${crypto.randomUUID()}`;
  await owner`
    insert into app.membres (foyer_id, auth_user_id)
    values (${foyer}, ${compte})`;

  return compte;
}

beforeEach(async () => {
  const foyers = await owner<{ id: string }[]>`
    insert into app.foyers (nom) values ('Nous'), ('Eux') returning id`;
  const [nous, eux] = foyers.map(f => f.id) as [string, string];
  moi = await membre(nous, "moi");
  conjoint = await membre(nous, "conjoint");
  voisin = await membre(eux, "voisin");
});

const en = <T>(compte: string, run: (tx: Tx) => Promise<T>) =>
  commeMembre(owner, compte, run);

const ATTRIBUTS: Attribut[] = [
  { libelle: "Espèce", type: "texte", valeur: "Lapin" },
];

const animal = () =>
  en(moi, tx =>
    creerFiche(tx, {
      nature: "animal",
      titre: "Noisette",
      categorie: null,
      attributs: ATTRIBUTS,
    }),
  );

const suivre = (id: string, soins: readonly SoinSaisi[], compte = moi) =>
  en(compte, tx => modifierSoins(tx, id, soins, TODAY));

/** The fiche's current échéances, with their next date. */
async function echeances(id: string, compte = moi) {
  const rows = await en(compte, listerEcheances);

  return rows
    .filter(r => r.ficheId === id)
    .sort((a, b) => a.titre.localeCompare(b.titre, "fr"))
    .map(r => {
      const due = situer(r, TODAY)?.occurrence.due;

      return {
        id: r.id,
        titre: r.titre,
        soin: r.soin,
        due: due && toISO(due),
        faites: r.completions.map(c => toISO(c.faiteLe)),
      };
    });
}

/** An échéance entered by hand: every year from `date`. */
const aLaMain = (ficheId: string, titre: string, date: string, compte = moi) =>
  en(compte, tx =>
    creerEcheance(
      tx,
      nouvelleEcheance(
        echeanceSaisie.parse({
          titre,
          importance: "critique",
          tenue: "ferme",
          preavisJours: 45,
          ficheId,
          motif: "interval",
          date,
          nombre: 1,
          unite: "year",
          rappel0Nombre: "3",
          rappel0Unite: "day",
          rappel0Email: "on",
        }),
      ),
    ),
  );

describe("les soins suivis d'un animal", () => {
  it("font naître une échéance chacun, due aujourd'hui sans dernière fois", async () => {
    const id = await animal();

    expect(await suivre(id, [VACCIN, GRIFFES])).toBe(true);
    expect(await echeances(id)).toMatchObject([
      { titre: "Griffes — Noisette", soin: "griffes", due: jour(0) },
      { titre: "Vaccin — Noisette", soin: "vaccin", due: jour(0) },
    ]);

    await en(moi, async tx => {
      const fiche = await lireFiche(tx, id);

      expect(soinsDe(fiche?.attributs ?? []).map(s => s.premier)).toEqual([
        jour(0),
        jour(0),
      ]);
    });
  });

  it("⚠️ s'arrêtent décochés, et reviennent avec leur historique", async () => {
    const id = await animal();
    await suivre(id, [{ ...VACCIN, dernier: jour(-30) }]);
    const [avant] = await echeances(id);
    await suivre(id, []);

    expect(await echeances(id)).toEqual([]);

    await suivre(id, [VACCIN]);

    expect(await echeances(id)).toEqual([avant]);
  });

  it("⚠️ notent la dernière fois saisie, une seule fois", async () => {
    const id = await animal();
    const saisi = { ...VACCIN, dernier: jour(-30) };
    await suivre(id, [saisi]);
    await suivre(id, [saisi]);

    expect(await echeances(id)).toMatchObject([
      {
        faites: [jour(-30)],
        due: toISO(addYears(addDays(TODAY, -30), 1)),
      },
    ]);
  });

  it("notent la dernière fois d'un soin déjà suivi, jamais fait ou annulé", async () => {
    const id = await animal();
    await suivre(id, [VACCIN]);
    await suivre(id, [{ ...VACCIN, dernier: jour(-10) }]);

    expect(await echeances(id)).toMatchObject([{ faites: [jour(-10)] }]);

    await en(moi, async tx => {
      const faites = await tx<{ id: string }[]>`
        select c.id::text from app.completions c
        join app.echeances e on e.id = c.echeance_id
        where e.fiche_id = ${id}`;
      await annulerCompletions(
        tx,
        faites.map(c => c.id),
      );
    });
    await suivre(id, [{ ...VACCIN, dernier: jour(-20) }]);

    expect(await echeances(id)).toMatchObject([{ faites: [jour(-20)] }]);
  });

  it("gardent leur historique quand l'intervalle change", async () => {
    const id = await animal();
    await suivre(id, [{ ...GRIFFES, dernier: jour(-7) }]);
    await suivre(id, [{ ...GRIFFES, every: { count: 4, unit: "week" } }]);

    expect(await echeances(id)).toMatchObject([
      { faites: [jour(-7)], due: jour(21) },
    ]);
  });

  it("⚠️ ajustent leur préavis quand l'intervalle change, dans les deux sens", async () => {
    const id = await animal();
    const preavis = async () =>
      (await en(moi, listerEcheances)).map(r => r.preavisJours);
    await suivre(id, [VACCIN]);

    expect(await preavis()).toEqual([30]);

    await suivre(id, [{ ...VACCIN, every: { count: 3, unit: "week" } }]);

    expect(await preavis()).toEqual([10]);

    await suivre(id, [VACCIN]);

    expect(await preavis()).toEqual([30]);
  });

  it("suivent le nom de la fiche, et s'arrêtent avec son type", async () => {
    const id = await animal();
    await suivre(id, [VACCIN]);
    await en(moi, async tx => {
      await renommerFiche(tx, id, "Réglisse");
      await reclasserFiche(tx, id, "lieu", null);
    });

    // Not a pet any more: nothing to follow.
    expect(await suivre(id, [VACCIN])).toBe(false);

    await en(moi, tx => reclasserFiche(tx, id, "animal", null));
    await suivre(id, [VACCIN]);

    expect(await echeances(id)).toMatchObject([{ titre: "Vaccin — Réglisse" }]);
  });
});

describe("une échéance saisie à la main pour le même soin", () => {
  it("⚠️ est reprise, sa date et ses réglages gardés", async () => {
    const id = await animal();
    const main = await aLaMain(id, "Vaccin de Noisette", jour(353));
    await suivre(id, [VACCIN]);

    expect(await echeances(id)).toEqual([
      {
        id: main,
        titre: "Vaccin — Noisette",
        soin: "vaccin",
        due: jour(353),
        faites: [],
      },
    ]);

    const row = (await en(moi, listerEcheances)).find(r => r.id === main);

    expect(row).toMatchObject({
      preavisJours: 45,
      importance: "critique",
      rappels: [{ amount: 3, unit: "day", channels: ["email"] }],
    });

    // Saved again, its date does not move.
    await suivre(id, [VACCIN]);

    expect(await echeances(id)).toMatchObject([{ id: main, due: jour(353) }]);
  });

  it("⚠️ décochée puis recochée, garde sa date sans avoir été faite", async () => {
    const id = await animal();
    const main = await aLaMain(id, "Vaccin", jour(353));
    await suivre(id, [VACCIN]);
    await suivre(id, []);

    expect(await echeances(id)).toEqual([]);

    await suivre(id, [VACCIN]);

    expect(await echeances(id)).toMatchObject([{ id: main, due: jour(353) }]);
  });

  it("⚠️ reçoit la dernière fois saisie", async () => {
    const id = await animal();
    const main = await aLaMain(id, "Vaccin", jour(100));
    await suivre(id, [{ ...VACCIN, dernier: jour(-5) }]);

    expect(await echeances(id)).toMatchObject([
      { id: main, faites: [jour(-5)] },
    ]);
  });

  it("laisse les autres : la plus ancienne seule est reprise", async () => {
    const id = await animal();
    const ancienne = await aLaMain(id, "Vaccin VHD", jour(100));
    const recente = await aLaMain(id, "Vaccin myxomatose", jour(200));
    await owner`
      update app.echeances set cree_le = cree_le - interval '1 day'
      where id = ${ancienne}`;
    await suivre(id, [VACCIN]);

    expect(await echeances(id)).toMatchObject([
      { id: ancienne, titre: "Vaccin — Noisette", due: jour(100) },
      { id: recente, titre: "Vaccin myxomatose", soin: undefined },
    ]);
  });

  it("⚠️ privée ou masquée, n'est pas reprise : le foyer verrait un soin sans échéance", async () => {
    const id = await animal();
    const privee = await aLaMain(id, "Vaccin", jour(100));
    const masquee = await aLaMain(id, "Vaccin surprise", jour(100));
    await owner`update app.echeances set prive = true where id = ${privee}`;
    await owner`
      update app.echeances set masque_pour = (
        select id from app.membres where auth_user_id = ${conjoint})
      where id = ${masquee}`;
    await suivre(id, [VACCIN]);

    expect((await echeances(id)).map(e => e.titre)).toEqual([
      "Vaccin",
      "Vaccin — Noisette",
      "Vaccin surprise",
    ]);
    expect(await echeances(id, conjoint)).toMatchObject([
      { titre: "Vaccin — Noisette", soin: "vaccin" },
    ]);
  });

  it("privée comme sa fiche, est reprise", async () => {
    const id = await animal();
    const main = await aLaMain(id, "Vaccin", jour(100));
    await owner`update app.fiches set prive = true where id = ${id}`;
    await owner`update app.echeances set prive = true where id = ${main}`;
    await suivre(id, [VACCIN]);

    expect(await echeances(id)).toMatchObject([{ id: main, soin: "vaccin" }]);
  });
});

describe("l'accès", () => {
  it("⚠️ un autre foyer ne lit ni ne change rien", async () => {
    const id = await animal();
    await suivre(id, [VACCIN]);

    expect(await suivre(id, [], voisin)).toBe(false);
    expect(await en(voisin, tx => listerEcheancesSoins(tx, id, TODAY))).toEqual(
      [],
    );
    expect(await echeances(id)).toHaveLength(1);

    // My household can.
    expect(await suivre(id, [], conjoint)).toBe(true);
    expect(await echeances(id)).toEqual([]);
  });

  it("une fiche archivée ne change plus", async () => {
    const id = await animal();
    await en(moi, tx => archiverFiche(tx, id));

    expect(await suivre(id, [VACCIN])).toBe(false);
  });
});
