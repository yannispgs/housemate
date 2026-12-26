import postgres from "postgres";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  ajouterConsommable,
  archiverFiche,
  commeMembre,
  lirePesees,
  lirePlanEntretien,
  listerConsommables,
  noterPesee,
  noterReleve,
  type Tx,
} from "@/lib/data/store";
import { fromISO } from "@/lib/domain/plain-date";
import { DIRECT_URL } from "./env";

/** A pet's weighings, under the RLS of the `authenticated` role. */
const owner = postgres(DIRECT_URL, { max: 1, onnotice: () => {} });

afterAll(async () => {
  await owner.end();
});

let moi: string;
let conjoint: string;
let voisin: string;

async function foyer(nom: string, ...comptes: string[]): Promise<void> {
  const [row] = await owner`
    insert into app.foyers (nom) values (${nom}) returning id`;

  for (const compte of comptes) {
    await owner`
      insert into app.membres (foyer_id, auth_user_id)
      values (${row?.id}, ${compte})`;
  }
}

beforeEach(async () => {
  const suffixe = crypto.randomUUID();
  moi = `moi-${suffixe}`;
  conjoint = `conjoint-${suffixe}`;
  voisin = `voisin-${suffixe}`;
  await foyer("Nous", moi, conjoint);
  await foyer("Eux", voisin);
});

const en = <T>(compte: string, run: (tx: Tx) => Promise<T>) =>
  commeMembre(owner, compte, run);

async function fiche(nature: string, titre: string): Promise<string> {
  return en(moi, async tx => {
    const [row] = await tx`
      insert into app.fiches (nature, titre)
      values (${nature}, ${titre}) returning id::text`;

    return row?.id as string;
  });
}

const peser = (compte: string, ficheId: string, le: string, grammes: number) =>
  en(compte, tx => noterPesee(tx, ficheId, fromISO(le), grammes));

describe("pesées d'un animal", () => {
  it("les rend de la plus ancienne à la plus récente, à tout le foyer", async () => {
    const rex = await fiche("animal", "Rex");

    expect(await peser(moi, rex, "2026-12-01", 35_000)).toBe(true);
    expect(await peser(conjoint, rex, "2026-06-01", 34_200)).toBe(true);

    for (const compte of [moi, conjoint]) {
      expect(await en(compte, tx => lirePesees(tx, rex))).toEqual([
        { le: fromISO("2026-06-01"), grammes: 34_200 },
        { le: fromISO("2026-12-01"), grammes: 35_000 },
      ]);
    }
  });

  it("⚠️ le même jour, la dernière saisie remplace, sans rien effacer", async () => {
    const rex = await fiche("animal", "Rex");
    await peser(moi, rex, "2026-12-01", 53_000);
    await peser(moi, rex, "2026-12-01", 35_000);

    expect(await en(moi, tx => lirePesees(tx, rex))).toEqual([
      { le: fromISO("2026-12-01"), grammes: 35_000 },
    ]);
    expect(
      await owner`
        select valeur from app.releves where fiche_id = ${rex}
        order by ajoute_le`,
    ).toEqual([{ valeur: 53_000 }, { valeur: 35_000 }]);
  });

  it("⚠️ poids et kilométrage ne se mélangent pas", async () => {
    // One fiche with both series: weighed as a pet, then reclassified.
    const id = await fiche("animal", "Noisette");
    await peser(moi, id, "2026-12-01", 2350);
    await en(moi, async tx => {
      await noterReleve(tx, id, fromISO("2026-12-02"), 61_000);
      await ajouterConsommable(tx, id, "Courroie", {
        compteur: 60_000,
        temps: null,
      });
    });
    const km = [{ le: fromISO("2026-12-02"), valeur: 61_000 }];

    expect((await en(moi, tx => lirePlanEntretien(tx, id))).releves).toEqual(
      km,
    );
    expect(
      (await en(moi, tx => listerConsommables(tx))).map(c => c.releves),
    ).toEqual([km]);
    expect(await en(moi, tx => lirePesees(tx, id))).toEqual([
      { le: fromISO("2026-12-01"), grammes: 2350 },
    ]);
  });

  it("refuse une autre nature, une fiche archivée ou inconnue", async () => {
    const voiture = await fiche("vehicule", "La voiture");
    const rex = await fiche("animal", "Rex");
    await peser(moi, rex, "2026-06-01", 34_200);
    await en(moi, tx => archiverFiche(tx, rex));

    expect(await peser(moi, voiture, "2026-12-01", 35_000)).toBe(false);
    expect(await peser(moi, rex, "2026-12-01", 35_000)).toBe(false);
    expect(await peser(moi, crypto.randomUUID(), "2026-12-01", 35_000)).toBe(
      false,
    );

    // The archived one keeps its history.
    expect(await en(moi, tx => lirePesees(tx, rex))).toHaveLength(1);
    expect(await en(moi, tx => lirePesees(tx, voiture))).toEqual([]);
  });

  it("⚠️ un autre foyer ne pèse ni ne lit rien", async () => {
    const rex = await fiche("animal", "Rex");
    await peser(moi, rex, "2026-06-01", 34_200);

    expect(await peser(voisin, rex, "2026-12-01", 35_000)).toBe(false);
    expect(await en(voisin, tx => lirePesees(tx, rex))).toEqual([]);
    expect(await en(moi, tx => lirePesees(tx, rex))).toHaveLength(1);
  });
});
