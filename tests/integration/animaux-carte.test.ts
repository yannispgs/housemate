import postgres from "postgres";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  commeMembre,
  completer,
  creerEcheance,
  creerFiche,
  listerEcheances,
  type Tx,
} from "@/lib/data/store";
import {
  echeancesDeFiche,
  homeDeadlines,
  type SoinEnvoye,
  soinsACocher,
} from "@/lib/data/views";
import { fromISO } from "@/lib/domain/plain-date";
import { sourceSoin } from "@/lib/domain/soins";
import type { DeadlineView } from "@/lib/ui/deadline";
import { DIRECT_URL } from "./env";

/**
 * The pets' care card, from the database to the home page and back: under the
 * RLS of the `authenticated` role, as in production.
 */
const owner = postgres(DIRECT_URL, { max: 1, onnotice: () => {} });

afterAll(async () => {
  await owner.end();
});

const TODAY = fromISO("2024-12-14");
const LIMITE = "2024-12-10";
let compte: string;

beforeEach(async () => {
  compte = `moi-${crypto.randomUUID()}`;
  const [foyer] = await owner`
    insert into app.foyers (nom) values ('Nous') returning id`;
  await owner`
    insert into app.membres (foyer_id, auth_user_id)
    values (${foyer?.id}, ${compte})`;
});

const enMonNom = <T>(run: (tx: Tx) => Promise<T>) =>
  commeMembre(owner, compte, run);

async function vaccinDe(nom: string) {
  return enMonNom(async tx => {
    const ficheId = await creerFiche(tx, {
      nature: "animal",
      titre: nom,
      categorie: "Animaux",
      attributs: [],
    });
    const id = await creerEcheance(tx, {
      titre: `Vaccin — ${nom}`,
      categorie: null,
      recurrence: {
        kind: "sinceCompletion",
        after: { count: 1, unit: "year" },
        firstOn: LIMITE,
        source: sourceSoin("vaccin"),
      },
      toleranceJours: 7,
      preavisJours: 14,
      tenue: "souple",
      importance: "normal",
      ficheId,
      derniereFois: null,
      rappels: [],
      notifier: null,
    });

    return { id, ficheId };
  });
}

/** What the `soigner` action does, once its input is read. */
const soigner = (soins: readonly SoinEnvoye[], le: string) =>
  enMonNom(async tx => {
    const cible = soinsACocher(
      await listerEcheances(tx),
      soins,
      fromISO(le),
      TODAY,
    );

    if ("erreur" in cible) {
      return cible.erreur;
    }

    for (const { id, occurrence } of cible.soins) {
      await completer(tx, id, occurrence, fromISO(le));
    }

    return null;
  });

const accueil = async (): Promise<DeadlineView[]> =>
  homeDeadlines(await enMonNom(listerEcheances), TODAY);

describe("the pets' care card", () => {
  it("reads a care back, on the ordinary card of its only animal", async () => {
    const { id, ficheId } = await vaccinDe("Rex");
    const rows = await enMonNom(listerEcheances);

    expect(rows).toMatchObject([{ id, soin: "vaccin" }]);
    expect(await accueil()).toMatchObject([
      {
        id,
        title: "Vaccin — Rex",
        ficheId,
        soins: { animaux: [{ echeanceId: id, limite: LIMITE }] },
      },
    ]);
  });

  it("⚠️ groups two animals, and leaves the unticked one due", async () => {
    const rex = await vaccinDe("Rex");
    const noisette = await vaccinDe("Noisette");
    const [carte, ...autres] = await accueil();

    expect(autres).toEqual([]);
    expect(carte).toMatchObject({
      id: `soin-vaccin-${LIMITE}`,
      title: "Vaccin",
      ficheId: null,
      soins: { animaux: [{ nom: "Noisette" }, { nom: "Rex" }] },
    });

    expect(
      await soigner([{ echeanceId: rex.id, limite: LIMITE }], "2024-12-08"),
    ).toBeNull();

    expect((await accueil()).map(v => v.id)).toEqual([noisette.id]);

    // The past date is the one recorded, and the next one counts from it.
    const rows = await enMonNom(listerEcheances);

    expect(rows.find(r => r.id === rex.id)?.completions).toEqual([
      { occurrence: fromISO(LIMITE), faiteLe: fromISO("2024-12-08") },
    ]);
    expect(echeancesDeFiche(rows, rex.ficheId, TODAY)).toMatchObject([
      {
        vue: {
          soins: {
            animaux: [{ dernier: "2024-12-08", limite: "2025-12-08" }],
          },
        },
      },
    ]);
  });

  it("clears the card once every animal is ticked", async () => {
    await vaccinDe("Rex");
    await vaccinDe("Noisette");
    const [carte] = await accueil();

    expect(await soigner(carte?.soins?.animaux ?? [], "2024-12-14")).toBeNull();
    expect(await accueil()).toEqual([]);
  });

  it("⚠️ records nothing if one of them changed meanwhile", async () => {
    const rex = await vaccinDe("Rex");
    const noisette = await vaccinDe("Noisette");
    const affiches = (await accueil())[0]?.soins?.animaux ?? [];
    await soigner([{ echeanceId: rex.id, limite: LIMITE }], "2024-12-08");

    expect(await soigner(affiches, "2024-12-14")).toBe(
      "Une échéance a changé entre-temps : recharge la page.",
    );

    const rows = await enMonNom(listerEcheances);

    expect(rows.find(r => r.id === noisette.id)?.completions).toEqual([]);
    expect(rows.find(r => r.id === rex.id)?.completions).toHaveLength(1);
  });
});
