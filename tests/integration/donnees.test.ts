import { readFileSync } from "node:fs";
import postgres from "postgres";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { FACTURE_FICTIVE, jeuFictif } from "@/lib/data/jeu-fictif";
import { parseRecurrence } from "@/lib/data/recurrence-json";
import { foyerVide, remplirFoyer } from "@/lib/data/remplissage";
import {
  type Attribut,
  echeanceSaisie,
  garantieSaisie,
  lire,
  nouvelleEcheance,
  nouvelleGarantie,
} from "@/lib/data/saisie";
import {
  ajouterConsommable,
  ajouterPieceJointe,
  ajouterRappel,
  annulerCompletions,
  archiverFiche,
  choisirAnniversaire,
  commeMembre,
  completer,
  creerEcheance,
  creerFiche,
  creerGarantie,
  deriver,
  ficheEstArchivee,
  libererEnvoi,
  lireAnniversaire,
  lireCarnet,
  lireFiche,
  lireFoyer,
  lirePieceJointe,
  lirePlanEntretien,
  lireReglagesAnniversaires,
  listerCategories,
  listerConsommables,
  listerEcheances,
  listerEmplacements,
  listerFiches,
  listerFichesArchivees,
  listerMarques,
  modifierArrosage,
  modifierDureeDeVie,
  modifierInfos,
  modifierPlante,
  modifierTenueConsommable,
  natureDeFiche,
  noterIntervention,
  noterReleve,
  noterRemplacement,
  pieceEnregistree,
  reclasserFiche,
  reglerAnniversaires,
  reglerEntretien,
  remplacerConsommable,
  renommerFiche,
  reserverEnvoi,
  restaurerFiche,
  suivreEntretien,
  supprimerFiche,
} from "@/lib/data/store";
import { homeDeadlines, recap, situer, upcomingItems } from "@/lib/data/views";
import { etatConsommable } from "@/lib/domain/entretien";
import { fromISO } from "@/lib/domain/plain-date";
import {
  nextOccurrence,
  type ScheduledRecurrence,
} from "@/lib/domain/recurrence";
import { confirmerEnvoi, type DepotDeps } from "@/lib/files/depot";
import { DIRECT_URL } from "./env";

/**
 * The app's data layer (src/lib/data/store.ts) against the local
 * database: everything goes through `commeMembre`, so under the RLS of the
 * `authenticated` role, as in production.
 */
const owner = postgres(DIRECT_URL, { max: 1, onnotice: () => {} });

afterAll(async () => {
  await owner.end();
});

interface Membre {
  readonly foyer: string;
  readonly id: string;
  readonly compte: string;
}

let moi: Membre;
let conjoint: Membre;
let voisin: Membre;

async function foyer(nom: string): Promise<string> {
  const [row] = await owner`
    insert into app.foyers (nom) values (${nom}) returning id`;

  return row?.id as string;
}

async function membre(foyerId: string, compte: string): Promise<Membre> {
  const [row] = await owner`
    insert into app.membres (foyer_id, auth_user_id)
    values (${foyerId}, ${compte}) returning id`;

  return { foyer: foyerId, id: row?.id as string, compte };
}

beforeEach(async () => {
  const nous = await foyer("Nous");
  const eux = await foyer("Eux");
  const suffixe = crypto.randomUUID();
  moi = await membre(nous, `moi-${suffixe}`);
  conjoint = await membre(nous, `conjoint-${suffixe}`);
  voisin = await membre(eux, `voisin-${suffixe}`);
});

const sql = () => owner;

async function echeanceDe(
  m: Membre,
  champs: { titre: string; destinataire?: string | null; fiche?: string },
): Promise<string> {
  return commeMembre(sql(), m.compte, async tx => {
    const [row] = await tx`
      insert into app.echeances
        (titre, categorie, recurrence, tenue, destinataire_membre, fiche_id)
      values (${champs.titre}, 'Maison',
        ${tx.json({ kind: "once", on: "2026-10-20" })}, 'souple',
        ${champs.destinataire ?? null}, ${champs.fiche ?? null})
      returning id::text`;

    return row?.id as string;
  });
}

const VIERGE = {
  pot: null,
  emplacement: null,
  seuilDegats: null,
  seuilMort: null,
  seuilDegatsChaleur: null,
  seuilMortChaleur: null,
} as const;

describe("lecture au nom d'un membre", () => {
  it("liste les fiches du foyer, et seulement elles", async () => {
    await commeMembre(
      sql(),
      moi.compte,
      tx =>
        tx`insert into app.fiches (nature, titre) values ('vehicule', 'La voiture')`,
    );
    await commeMembre(
      sql(),
      voisin.compte,
      tx =>
        tx`insert into app.fiches (nature, titre) values ('plante', 'Leur rosier')`,
    );

    const titres = (
      await commeMembre(sql(), conjoint.compte, listerFiches)
    ).map(f => f.titre);

    expect(titres).toContain("La voiture");
    expect(titres).not.toContain("Leur rosier");
  });

  it("lit une échéance avec sa fiche, sa récurrence et son destinataire", async () => {
    const fiche = await commeMembre(sql(), moi.compte, async tx => {
      const [row] = await tx`
        insert into app.fiches (nature, titre) values ('equipement', 'La chaudière')
        returning id::text`;

      return row?.id as string;
    });
    await echeanceDe(moi, {
      titre: "Entretien",
      destinataire: moi.id,
      fiche,
    });

    const vueParMoi = (
      await commeMembre(sql(), moi.compte, listerEcheances)
    ).find(e => e.titre === "Entretien");
    const vueParConjoint = (
      await commeMembre(sql(), conjoint.compte, listerEcheances)
    ).find(e => e.titre === "Entretien");

    expect(vueParMoi).toMatchObject({
      ficheId: fiche,
      ficheTitre: "La chaudière",
      recurrence: { kind: "once", on: fromISO("2026-10-20") },
      destinataire: "Moi",
      completions: [],
    });
    // The label depends on who looks (§ 7.3): no nickname given here.
    expect(vueParConjoint?.destinataire).toBe("Un membre");
  });

  it("dit « Foyer » sans destinataire, et le surnom choisi sinon", async () => {
    await echeanceDe(moi, { titre: "Pour tous" });
    await echeanceDe(moi, { titre: "Pour moi", destinataire: moi.id });
    await commeMembre(
      sql(),
      conjoint.compte,
      tx =>
        tx`insert into app.surnoms (observe_membre, surnom) values (${moi.id}, 'Mon cœur')`,
    );

    const vues = await commeMembre(sql(), conjoint.compte, listerEcheances);

    expect(vues.find(e => e.titre === "Pour tous")?.destinataire).toBe("Foyer");
    expect(vues.find(e => e.titre === "Pour moi")?.destinataire).toBe(
      "Mon cœur",
    );
  });

  it("sait ce qui me concerne : à moi, à mon groupe, ou au foyer", async () => {
    const [groupe] = await owner`
      insert into app.groupes (foyer_id) values (${moi.foyer}) returning id`;
    await owner`
      insert into app.groupe_membres (groupe_id, membre_id)
      values (${groupe?.id as string}, ${conjoint.id})`;
    await echeanceDe(moi, { titre: "Pour tous" });
    await echeanceDe(moi, { titre: "Pour moi", destinataire: moi.id });
    await commeMembre(
      sql(),
      moi.compte,
      tx =>
        tx`insert into app.echeances
             (titre, recurrence, tenue, destinataire_groupe)
           values ('Pour le groupe',
             ${tx.json({ kind: "once", on: "2026-10-20" })}, 'souple',
             ${groupe?.id as string})`,
    );

    const pourMoi = async (m: Membre) =>
      Object.fromEntries(
        (await commeMembre(sql(), m.compte, listerEcheances)).map(e => [
          e.titre,
          e.pourMoi,
        ]),
      );

    expect(await pourMoi(moi)).toEqual({
      "Pour tous": true,
      "Pour moi": true,
      "Pour le groupe": false,
    });
    expect(await pourMoi(conjoint)).toEqual({
      "Pour tous": true,
      "Pour moi": false,
      "Pour le groupe": true,
    });
  });
});

describe("complétions", () => {
  it("coche une occurrence, au nom de son auteur", async () => {
    const id = await echeanceDe(moi, { titre: "À faire" });
    await commeMembre(sql(), conjoint.compte, tx =>
      completer(tx, id, fromISO("2026-10-20"), fromISO("2026-10-09")),
    );

    const [vue] = (
      await commeMembre(sql(), moi.compte, listerEcheances)
    ).filter(e => e.id === id);
    const [auteur] = await owner`
      select auteur from app.completions where echeance_id = ${id}`;

    expect(vue?.completions).toEqual([
      { occurrence: fromISO("2026-10-20"), faiteLe: fromISO("2026-10-09") },
    ]);
    expect(auteur?.auteur).toBe(conjoint.id);
  });

  it("ignore une complétion annulée, et une version corrigée", async () => {
    const id = await echeanceDe(moi, { titre: "Corrigée" });
    const [premiere] = await owner`
      insert into app.completions (foyer_id, echeance_id, occurrence, faite_le, auteur)
      values (${moi.foyer}, ${id}, '2026-10-20', '2026-10-08', ${moi.id})
      returning id`;
    await owner`
      insert into app.completions (foyer_id, echeance_id, occurrence, faite_le, auteur, corrige)
      values (${moi.foyer}, ${id}, '2026-10-20', '2026-10-09', ${moi.id}, ${premiere?.id})`;
    await owner`
      insert into app.completions (foyer_id, echeance_id, occurrence, faite_le, auteur, annulee)
      values (${moi.foyer}, ${id}, '2026-11-20', '2026-10-01', ${moi.id}, true)`;

    const [vue] = (
      await commeMembre(sql(), moi.compte, listerEcheances)
    ).filter(e => e.id === id);

    expect(vue?.completions).toEqual([
      { occurrence: fromISO("2026-10-20"), faiteLe: fromISO("2026-10-09") },
    ]);
  });

  it("annule une complétion par un nouvel événement, sans rien effacer", async () => {
    const id = await echeanceDe(moi, { titre: "Annulée" });
    const completion = await commeMembre(sql(), moi.compte, tx =>
      completer(tx, id, fromISO("2026-10-20"), fromISO("2026-10-09")),
    );
    await commeMembre(sql(), moi.compte, tx =>
      annulerCompletions(tx, [completion]),
    );

    const [vue] = (
      await commeMembre(sql(), moi.compte, listerEcheances)
    ).filter(e => e.id === id);
    const lignes = await owner`
      select annulee from app.completions where echeance_id = ${id}`;

    expect(vue?.completions).toEqual([]);
    expect(lignes.map(l => l.annulee).sort()).toEqual([false, true]);
  });

  it("⚠️ rejouer une annulation n'écrit rien de plus", async () => {
    const id = await echeanceDe(moi, { titre: "Rejouée" });
    const completion = await commeMembre(sql(), moi.compte, tx =>
      completer(tx, id, fromISO("2026-10-20"), fromISO("2026-10-09")),
    );
    const lignes = () => owner<{ id: string; annulee: boolean }[]>`
      select id::text, annulee from app.completions
      where echeance_id = ${id} order by annulee`;

    await commeMembre(sql(), moi.compte, tx =>
      annulerCompletions(tx, [completion]),
    );
    const annulation = (await lignes())[1]?.id as string;

    // Neither the cancelled completion, nor the cancellation itself.
    await commeMembre(sql(), conjoint.compte, tx =>
      annulerCompletions(tx, [completion, annulation]),
    );

    expect((await lignes()).map(l => l.annulee)).toEqual([false, true]);
  });

  it("⚠️ refuse de cocher l'échéance d'un autre foyer", async () => {
    const id = await echeanceDe(moi, { titre: "Chez nous" });

    await expect(
      commeMembre(sql(), voisin.compte, tx =>
        completer(tx, id, fromISO("2026-10-20"), fromISO("2026-10-20")),
      ),
    ).rejects.toThrow();
  });
});

describe("la porte unique", () => {
  it("⚠️ agit sous le rôle authenticated, jamais en propriétaire", async () => {
    const role = await commeMembre(
      sql(),
      moi.compte,
      async tx => (await tx`select current_user as role`)[0]?.role,
    );

    expect(role).toBe("authenticated");
  });
});

describe("ajouts", () => {
  const balance = lire(garantieSaisie, {
    titre: "Balance",
    marque: "Terraillon",
    categorie: "Salle de bain",
    dateAchat: "2026-10-01",
    dureeNombre: "2",
    dureeUnite: "year",
  });

  it("crée une garantie : la fiche et sa fin de garantie, liées", async () => {
    if (!balance.ok) {
      throw new Error("saisie invalide");
    }

    const ficheId = await commeMembre(sql(), moi.compte, tx =>
      creerGarantie(tx, nouvelleGarantie(balance.valeur)),
    );
    const fiche = await commeMembre(sql(), conjoint.compte, tx =>
      lireFiche(tx, ficheId),
    );
    const echeance = (
      await commeMembre(sql(), conjoint.compte, listerEcheances)
    ).find(e => e.titre === "Fin de garantie — Balance");

    expect(fiche).toMatchObject({
      nature: "equipement",
      titre: "Balance",
      categorie: "Salle de bain",
      attributs: [
        { libelle: "Marque", valeur: "Terraillon" },
        { libelle: "Date d'achat", valeur: "2026-10-01" },
        { libelle: "Durée de garantie", valeur: { count: 2, unit: "year" } },
      ],
      echeances: [{ titre: "Fin de garantie — Balance" }],
      pieces: [],
    });
    expect(echeance).toMatchObject({
      ficheTitre: "Balance",
      importance: "memoire",
      preavisJours: 30,
      recurrence: {
        kind: "derived",
        sourceDate: fromISO("2026-10-01"),
        offset: { count: 2, unit: "year" },
      },
    });
  });

  it("⚠️ crée une garantie entière ou pas du tout", async () => {
    if (!balance.ok) {
      throw new Error("saisie invalide");
    }

    const garantie = nouvelleGarantie(balance.valeur);
    await expect(
      commeMembre(sql(), moi.compte, tx =>
        creerGarantie(tx, {
          ...garantie,
          echeance: { ...garantie.echeance, tenue: "invalide" as "souple" },
        }),
      ),
    ).rejects.toThrow();

    const fiches = await commeMembre(sql(), moi.compte, listerFiches);
    expect(fiches.filter(f => f.titre === "Balance")).toHaveLength(0);
  });

  it("crée une fiche vierge", async () => {
    const id = await commeMembre(sql(), moi.compte, tx =>
      creerFiche(tx, {
        nature: "lieu",
        titre: "Le garage",
        categorie: null,
        attributs: [],
      }),
    );

    expect(
      await commeMembre(sql(), moi.compte, tx => lireFiche(tx, id)),
    ).toMatchObject({ titre: "Le garage", categorie: null, attributs: [] });
  });

  it("renomme une fiche, au nom de tout le foyer mais pas d'un autre", async () => {
    const id = await commeMembre(sql(), moi.compte, tx =>
      creerFiche(tx, {
        nature: "lieu",
        titre: "Garage",
        categorie: null,
        attributs: [],
      }),
    );

    expect(
      await commeMembre(sql(), conjoint.compte, tx =>
        renommerFiche(tx, id, "Le garage"),
      ),
    ).toBe(true);
    expect(
      await commeMembre(sql(), voisin.compte, tx =>
        renommerFiche(tx, id, "Piraté"),
      ),
    ).toBe(false);
    expect(
      (await commeMembre(sql(), moi.compte, tx => lireFiche(tx, id)))?.titre,
    ).toBe("Le garage");
  });

  it("situe une plante : en pot ou en terre, et son emplacement (§ 12.4)", async () => {
    const [plante, garage] = await commeMembre(sql(), moi.compte, tx =>
      Promise.all([
        creerFiche(tx, {
          nature: "plante",
          titre: "Le citronnier",
          categorie: null,
          attributs: [
            { libelle: "Espèce", type: "texte", valeur: "Citrus limon" },
            { libelle: "Emplacement", type: "texte", valeur: "Extérieur" },
          ],
        }),
        creerFiche(tx, {
          nature: "lieu",
          titre: "Garage",
          categorie: null,
          attributs: [],
        }),
      ]),
    );

    await commeMembre(sql(), conjoint.compte, async tx => {
      expect(
        await modifierPlante(tx, plante, {
          pot: "En pot",
          emplacement: "Salon",
          seuilDegats: -2.5,
          seuilMort: null,
          seuilDegatsChaleur: null,
          seuilMortChaleur: null,
        }),
      ).toBe(true);
      // This is not a plant: nothing changes.
      expect(
        await modifierPlante(tx, garage, { ...VIERGE, pot: "En pot" }),
      ).toBe(false);
    });
    expect(
      await commeMembre(sql(), voisin.compte, tx =>
        modifierPlante(tx, plante, VIERGE),
      ),
    ).toBe(false);

    const [fiches, emplacements, deLeurCote] = await Promise.all([
      commeMembre(sql(), moi.compte, listerFiches),
      commeMembre(sql(), moi.compte, listerEmplacements),
      commeMembre(sql(), voisin.compte, listerEmplacements),
    ]);

    expect(fiches.find(f => f.id === plante)?.attributs).toEqual([
      { libelle: "Espèce", type: "texte", valeur: "Citrus limon" },
      { libelle: "Emplacement", type: "texte", valeur: "Salon" },
      { libelle: "Pot ou terre", type: "texte", valeur: "En pot" },
      { libelle: "Seuil de dégâts", type: "temperature", valeur: -2.5 },
    ]);
    expect(emplacements).toEqual(["Salon"]);
    expect(deLeurCote).not.toContain("Salon");
  });

  it("⚠️ règle l'arrosage d'une plante : un rappel par période d'au moins 14 jours", async () => {
    const [plante, garage] = await commeMembre(sql(), moi.compte, tx =>
      Promise.all([
        creerFiche(tx, {
          nature: "plante",
          titre: "Le citronnier",
          categorie: null,
          attributs: [],
        }),
        creerFiche(tx, {
          nature: "lieu",
          titre: "Garage",
          categorie: null,
          attributs: [],
        }),
      ]),
    );
    const ete = {
      du: 5,
      au: 10,
      volume: "copieux",
      every: { count: 3, unit: "week" },
    } as const;
    const hiver = {
      du: 11,
      au: 4,
      volume: "leger",
      every: { count: 10, unit: "day" },
    } as const;
    const rappels = () =>
      owner<
        { titre: string; recurrence: unknown; archivee: boolean }[]
      >`select titre, recurrence, archivee_le is not null as archivee
        from app.echeances where fiche_id = ${plante} order by cree_le`;

    // Summer every 3 weeks: one reminder; winter every 10 days: none.
    await commeMembre(sql(), conjoint.compte, async tx => {
      expect(await modifierArrosage(tx, plante, [ete, hiver])).toBe(true);
      // Not a plant: nothing changes.
      expect(await modifierArrosage(tx, garage, [ete])).toBe(false);
    });
    expect(
      await commeMembre(sql(), voisin.compte, tx =>
        modifierArrosage(tx, plante, []),
      ),
    ).toBe(false);

    const [rappel, ...autres] = await rappels();

    expect(autres).toEqual([]);
    expect(rappel).toEqual({
      titre: "Arroser — Le citronnier (copieux)",
      recurrence: expect.objectContaining({
        kind: "seasonal",
        source: "Arrosage 5",
      }),
      archivee: false,
    });
    expect(
      nextOccurrence(
        parseRecurrence(rappel?.recurrence) as ScheduledRecurrence,
        { from: fromISO("2026-12-15") },
      ),
    ).toEqual(fromISO("2027-05-01"));
    expect(
      (await commeMembre(sql(), moi.compte, tx => lireFiche(tx, plante)))
        ?.attributs,
    ).toEqual([
      { libelle: "Arrosage", type: "arrosage", valeur: [ete, hiver] },
    ]);

    // Another interval: the same reminder, updated (not a second one).
    await commeMembre(sql(), moi.compte, tx =>
      modifierArrosage(tx, plante, [
        { ...ete, every: { count: 4, unit: "week" } },
      ]),
    );

    expect(await rappels()).toEqual([
      expect.objectContaining({
        recurrence: expect.objectContaining({
          every: { count: 4, unit: "week" },
        }),
        archivee: false,
      }),
    ]);

    // No more watering: the reminder stops, nothing is erased.
    await commeMembre(sql(), moi.compte, tx =>
      modifierArrosage(tx, plante, []),
    );

    expect(await rappels()).toEqual([
      expect.objectContaining({ archivee: true }),
    ]);
    expect(
      (await commeMembre(sql(), moi.compte, tx => lireFiche(tx, plante)))
        ?.attributs,
    ).toEqual([]);
  });

  it("crée une échéance « depuis la dernière fois » avec sa dernière fois", async () => {
    const saisie = lire(echeanceSaisie, {
      titre: "Changer les draps",
      importance: "normal",
      tenue: "souple",
      toleranceJours: "2",
      preavisJours: "0",
      motif: "sinceCompletion",
      nombre: "2",
      unite: "week",
      date: "2026-10-06",
    });

    if (!saisie.ok) {
      throw new Error("saisie invalide");
    }

    const id = await commeMembre(sql(), moi.compte, tx =>
      creerEcheance(tx, nouvelleEcheance(saisie.valeur)),
    );
    const [vue] = (
      await commeMembre(sql(), moi.compte, listerEcheances)
    ).filter(e => e.id === id);

    expect(vue?.completions).toEqual([
      { occurrence: fromISO("2026-10-06"), faiteLe: fromISO("2026-10-06") },
    ]);
  });
});

describe("rappels (§ 6)", () => {
  it("s'enregistrent avec l'échéance et se relisent avec elle", async () => {
    const saisie = lire(echeanceSaisie, {
      titre: "Contrôle technique",
      importance: "normal",
      tenue: "ferme",
      toleranceJours: "0",
      preavisJours: "30",
      motif: "once",
      date: "2026-12-01",
      // A month before so as not to forget it, then the day before.
      rappel0Nombre: "1",
      rappel0Unite: "month",
      rappel0Email: "on",
      rappel0Push: "on",
      rappel1Nombre: "1",
      rappel1Unite: "day",
      rappel1Push: "on",
    });

    if (!saisie.ok) {
      throw new Error("saisie invalide");
    }

    const id = await commeMembre(sql(), moi.compte, tx =>
      creerEcheance(tx, nouvelleEcheance(saisie.valeur)),
    );
    await commeMembre(sql(), conjoint.compte, tx =>
      ajouterRappel(tx, id, { amount: 2, unit: "week", channels: ["email"] }),
    );
    const vue = (await commeMembre(sql(), moi.compte, listerEcheances)).find(
      e => e.id === id,
    );

    expect(vue?.rappels).toEqual([
      { amount: 1, unit: "day", channels: ["push"] },
      { amount: 1, unit: "month", channels: ["email", "push"] },
      { amount: 2, unit: "week", channels: ["email"] },
    ]);
  });

  it("⚠️ suivent la visibilité de leur échéance", async () => {
    const id = await commeMembre(sql(), moi.compte, async tx => {
      const [row] = await tx`
        insert into app.echeances (titre, recurrence, tenue, prive)
        values ('Secret', ${tx.json({ kind: "once", on: "2026-12-01" })},
          'souple', true)
        returning id::text`;

      return row?.id as string;
    });
    await commeMembre(sql(), moi.compte, tx =>
      ajouterRappel(tx, id, { amount: 1, unit: "day", channels: ["push"] }),
    );

    await expect(
      commeMembre(sql(), conjoint.compte, tx =>
        ajouterRappel(tx, id, { amount: 2, unit: "day", channels: ["push"] }),
      ),
    ).rejects.toThrow(/row-level security/);
    expect(
      await commeMembre(
        sql(),
        conjoint.compte,
        tx => tx`select 1 from app.rappels where echeance_id = ${id}`,
      ),
    ).toHaveLength(0);
    expect(
      await commeMembre(
        sql(),
        voisin.compte,
        tx => tx`delete from app.rappels where echeance_id = ${id} returning 1`,
      ),
    ).toHaveLength(0);
  });

  it("⚠️ refusent un rappel sans canal, ou deux au même délai", async () => {
    const id = await echeanceDe(moi, { titre: "Doublon" });

    await expect(
      commeMembre(sql(), moi.compte, tx =>
        ajouterRappel(tx, id, { amount: 1, unit: "day", channels: [] }),
      ),
    ).rejects.toThrow(/check constraint/);
    await commeMembre(sql(), moi.compte, tx =>
      ajouterRappel(tx, id, { amount: 1, unit: "day", channels: ["email"] }),
    );
    await expect(
      commeMembre(sql(), moi.compte, tx =>
        ajouterRappel(tx, id, { amount: 1, unit: "day", channels: ["push"] }),
      ),
    ).rejects.toThrow(/duplicate key/);
  });
});

describe("supprimer ou archiver une fiche (§ 4.5)", () => {
  async function nouvelle(m: Membre, titre: string): Promise<string> {
    return commeMembre(sql(), m.compte, tx =>
      creerFiche(tx, { nature: "lieu", titre, categorie: null, attributs: [] }),
    );
  }

  it("supprime une fiche vide, une seule fois", async () => {
    const id = await nouvelle(moi, "Doublon");

    expect(
      await commeMembre(sql(), moi.compte, tx => lireFiche(tx, id)),
    ).toMatchObject({ vide: true, archiveeLe: null });

    expect(
      await commeMembre(sql(), voisin.compte, tx => supprimerFiche(tx, id)),
    ).toBe("introuvable");
    expect(
      await commeMembre(sql(), conjoint.compte, tx => supprimerFiche(tx, id)),
    ).toBe("supprimee");
    expect(
      await commeMembre(sql(), moi.compte, tx => supprimerFiche(tx, id)),
    ).toBe("introuvable");
    expect(
      await commeMembre(sql(), moi.compte, tx => lireFiche(tx, id)),
    ).toBeNull();
  });

  it("⚠️ refuse de supprimer une fiche qui a des données, sans casser la transaction", async () => {
    const id = await nouvelle(moi, "Le garage");
    await echeanceDe(moi, { titre: "Ranger", fiche: id });

    const [issue, apres] = await commeMembre(sql(), moi.compte, async tx => [
      await supprimerFiche(tx, id),
      await lireFiche(tx, id),
    ]);

    expect(issue).toBe("a-des-donnees");
    expect(apres).toMatchObject({ titre: "Le garage", vide: false });
  });

  it("⚠️ ne la dit pas vide, ni ne la supprime, si la donnée m'est masquée", async () => {
    const id = await nouvelle(moi, "La cave");
    await commeMembre(
      sql(),
      moi.compte,
      tx => tx`
        insert into app.echeances (titre, recurrence, tenue, fiche_id, masque_pour)
        values ('Surprise', ${tx.json({ kind: "once", on: "2026-12-24" })},
          'souple', ${id}, ${conjoint.id})`,
    );

    // To them it does not look empty: archiving is offered, not a
    // « Supprimer » doomed to fail.
    expect(
      await commeMembre(sql(), conjoint.compte, tx => lireFiche(tx, id)),
    ).toMatchObject({ vide: false, echeances: [] });
    expect(
      await commeMembre(sql(), conjoint.compte, tx => supprimerFiche(tx, id)),
    ).toBe("a-des-donnees");
  });

  it("compte une pièce jointe comme une donnée", async () => {
    const id = await nouvelle(moi, "Le grenier");
    await commeMembre(sql(), moi.compte, tx =>
      ajouterPieceJointe(tx, {
        ficheId: id,
        nom: "Plan",
        typeMime: "application/pdf",
        taille: 10,
        cle: `fiches/${id}/plan.pdf`,
      }),
    );

    expect(
      await commeMembre(sql(), moi.compte, tx => lireFiche(tx, id)),
    ).toMatchObject({ vide: false });
  });

  it("archive une fiche et arrête ses échéances, puis la restaure", async () => {
    const id = await nouvelle(moi, "La vieille voiture");
    await echeanceDe(moi, { titre: "Vidange", fiche: id });
    const titres = async (m: Membre) =>
      (await commeMembre(sql(), m.compte, listerEcheances)).map(e => e.titre);

    expect(
      await commeMembre(sql(), voisin.compte, tx => archiverFiche(tx, id)),
    ).toBe(false);
    expect(
      await commeMembre(sql(), conjoint.compte, tx => archiverFiche(tx, id)),
    ).toBe(true);
    expect(
      await commeMembre(sql(), moi.compte, tx => archiverFiche(tx, id)),
    ).toBe(false);

    const [actives, archivees, fiche] = await commeMembre(
      sql(),
      moi.compte,
      tx =>
        Promise.all([
          listerFiches(tx),
          listerFichesArchivees(tx),
          lireFiche(tx, id),
        ]),
    );

    expect(actives.map(f => f.id)).not.toContain(id);
    expect(archivees.map(f => f.id)).toEqual([id]);
    expect(fiche?.archiveeLe).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(await titres(moi)).not.toContain("Vidange");

    expect(
      await commeMembre(sql(), moi.compte, tx => restaurerFiche(tx, id)),
    ).toBe(true);
    expect(
      await commeMembre(sql(), moi.compte, tx => restaurerFiche(tx, id)),
    ).toBe(false);
    expect(await titres(moi)).toContain("Vidange");
    expect(await commeMembre(sql(), moi.compte, listerFichesArchivees)).toEqual(
      [],
    );
  });
  it("⚠️ arrête les échéances d'une fiche archivée, même pour qui ne la voit pas", async () => {
    const id = await commeMembre(sql(), moi.compte, async tx => {
      const [row] = await tx`
        insert into app.fiches (nature, titre, prive)
        values ('lieu', 'Mon atelier', true) returning id::text`;

      return row?.id as string;
    });
    await echeanceDe(moi, { titre: "Huiler l'établi", fiche: id });
    const titres = async (m: Membre) =>
      (await commeMembre(sql(), m.compte, listerEcheances)).map(e => e.titre);

    expect(await titres(conjoint)).toContain("Huiler l'établi");

    await commeMembre(sql(), moi.compte, tx => archiverFiche(tx, id));

    expect(await titres(conjoint)).not.toContain("Huiler l'établi");
    // Nothing is said about archiving another household's fiche.
    expect(
      await commeMembre(
        sql(),
        voisin.compte,
        tx => tx`select app.fiche_archivee(${id}) as archivee`,
      ),
    ).toEqual([{ archivee: false }]);
  });

  it("compte une intervention, et le choix d'anniversaire d'un autre membre, comme des données", async () => {
    const atelier = await nouvelle(moi, "L'atelier");
    await commeMembre(sql(), moi.compte, tx =>
      noterIntervention(tx, {
        ficheId: atelier,
        le: fromISO("2026-03-03"),
        compteur: null,
        cout: null,
        consommables: [],
        echeances: [],
        libres: ["Lavage"],
      }),
    );
    const mamie = await commeMembre(sql(), moi.compte, async tx => {
      const id = await creerFiche(tx, {
        nature: "personne",
        titre: "Mamie",
        categorie: null,
        attributs: [
          {
            libelle: "Date de naissance",
            type: "jour",
            valeur: { jour: 12, mois: 3, annee: 1958 },
          },
        ],
      });
      await deriver(tx, id);

      return id;
    });
    await commeMembre(sql(), conjoint.compte, tx =>
      choisirAnniversaire(tx, mamie, "cadeau"),
    );

    for (const id of [atelier, mamie]) {
      expect(
        await commeMembre(sql(), moi.compte, tx => lireFiche(tx, id)),
      ).toMatchObject({ vide: false });
      expect(
        await commeMembre(sql(), moi.compte, tx => supprimerFiche(tx, id)),
      ).toBe("a-des-donnees");
    }
  });
});

describe("pièces jointes", () => {
  const piece = (ficheId: string) => ({
    ficheId,
    nom: "Facture",
    typeMime: "application/pdf",
    taille: 1234,
    cle: `fiches/${ficheId}/${crypto.randomUUID()}.pdf`,
  });

  async function fiche(m: Membre, prive = false): Promise<string> {
    return commeMembre(sql(), m.compte, async tx => {
      const [row] = await tx`
        insert into app.fiches (nature, titre, prive)
        values ('equipement', 'Objet', ${prive}) returning id::text`;

      return row?.id as string;
    });
  }

  it("joint un fichier à une fiche, lisible par le foyer", async () => {
    const ficheId = await fiche(moi);
    const pieceId = await commeMembre(sql(), moi.compte, tx =>
      ajouterPieceJointe(tx, piece(ficheId)),
    );

    expect(
      await commeMembre(sql(), conjoint.compte, tx => lireFiche(tx, ficheId)),
    ).toMatchObject({
      pieces: [{ id: pieceId, nom: "Facture", typeMime: "application/pdf" }],
    });
    expect(
      await commeMembre(sql(), conjoint.compte, tx =>
        lirePieceJointe(tx, pieceId),
      ),
    ).toMatchObject({ typeMime: "application/pdf", nom: "Facture" });
  });

  it("⚠️ la facture d'une fiche privée reste privée", async () => {
    const ficheId = await fiche(moi, true);
    const pieceId = await commeMembre(sql(), moi.compte, tx =>
      ajouterPieceJointe(tx, piece(ficheId)),
    );

    expect(
      await commeMembre(sql(), conjoint.compte, tx =>
        lirePieceJointe(tx, pieceId),
      ),
    ).toBeNull();
    expect(
      await commeMembre(sql(), conjoint.compte, tx => lireFiche(tx, ficheId)),
    ).toBeNull();
  });

  it("⚠️ un autre foyer ne lit ni ne joint rien", async () => {
    const ficheId = await fiche(moi);
    const pieceId = await commeMembre(sql(), moi.compte, tx =>
      ajouterPieceJointe(tx, piece(ficheId)),
    );

    expect(
      await commeMembre(sql(), voisin.compte, tx =>
        lirePieceJointe(tx, pieceId),
      ),
    ).toBeNull();
    await expect(
      commeMembre(sql(), voisin.compte, tx =>
        ajouterPieceJointe(tx, piece(ficheId)),
      ),
    ).rejects.toThrow();
  });

  it("sait si une clé est déjà enregistrée, pour qui voit la fiche", async () => {
    const jointe = piece(await fiche(moi));
    const enregistree = (m: Membre) =>
      commeMembre(sql(), m.compte, tx => pieceEnregistree(tx, jointe.cle));

    expect(await enregistree(moi)).toBe(false);

    await commeMembre(sql(), moi.compte, tx => ajouterPieceJointe(tx, jointe));

    expect(await enregistree(moi)).toBe(true);
    expect(await enregistree(conjoint)).toBe(true);
    expect(await enregistree(voisin)).toBe(false);
  });

  describe("⚠️ une confirmation répétée ne remplace pas le fichier enregistré", () => {
    /** A storage in memory: what each key holds. */
    function stockageFictif(objets: Map<string, string>) {
      const absent = () => Promise.reject(new Error("hors du test"));

      return {
        lienDEnvoi: absent,
        lienDeLecture: absent,
        lire: absent,
        ecrire: absent,
        decrire: cle =>
          Promise.resolve(
            objets.has(cle) ? { taille: 20, type: "application/pdf" } : null,
          ),
        debut: () => Promise.resolve(new TextEncoder().encode("%PDF-1.7")),
        copier: (source, destination) => {
          objets.set(destination, objets.get(source) as string);

          return Promise.resolve();
        },
        supprimer: cle => {
          objets.delete(cle);

          return Promise.resolve();
        },
      } satisfies DepotDeps["stockage"];
    }

    async function preparer() {
      const ficheId = await fiche(moi);
      const definitive = `fiches/${ficheId}/${crypto.randomUUID()}.pdf`;
      const attente = `attente/${definitive}`;
      const objets = new Map([[attente, "facture"]]);
      const confirmer = (
        base: postgres.Sql,
        avantEnregistrement: () => Promise<void> = () => Promise.resolve(),
      ) =>
        commeMembre(base, moi.compte, tx =>
          confirmerEnvoi(
            { ficheId, cle: attente, nom: "Facture", nomFichier: "scan.pdf" },
            {
              ficheVisible: async id => (await lireFiche(tx, id)) !== null,
              interventionDeFiche: () => Promise.resolve(true),
              reserver: (cle, taille) => reserverEnvoi(tx, cle, taille, 1000),
              dejaEnregistree: cle => pieceEnregistree(tx, cle),
              liberer: cle => libererEnvoi(tx, cle),
              enregistrer: async nouvelle => {
                await avantEnregistrement();

                return ajouterPieceJointe(tx, nouvelle);
              },
              stockage: stockageFictif(objets),
              identifiant: () => crypto.randomUUID(),
            },
          ),
        );

      return { attente, definitive, objets, confirmer };
    }

    /** How many uploads still take room in the quota under this key. */
    async function reservations(cle: string): Promise<number> {
      const lignes = await sql()`
        select 1 from app.envois_en_attente where cle = ${cle}`;

      return lignes.length;
    }

    it("quand l'envoi est refait après coup", async () => {
      const { attente, definitive, objets, confirmer } = await preparer();

      expect(await confirmer(sql())).toMatchObject({ ok: true });

      // The link still lives: other content, of the same size.
      objets.set(attente, "autre chose");

      expect(await confirmer(sql())).toMatchObject({ ok: false, statut: 409 });
      expect(Object.fromEntries(objets)).toEqual({ [definitive]: "facture" });
      // Counted once, as a file: not as an upload too.
      expect(await reservations(attente)).toBe(0);
    });

    it("quand la même confirmation est rejouée", async () => {
      const { attente, definitive, objets, confirmer } = await preparer();

      expect(await confirmer(sql())).toMatchObject({ ok: true });
      expect(await confirmer(sql())).toMatchObject({ ok: false, statut: 409 });
      expect(Object.fromEntries(objets)).toEqual({ [definitive]: "facture" });
      expect(await reservations(attente)).toBe(0);
    });

    it("quand les deux confirmations se croisent", async () => {
      const { attente, definitive, objets, confirmer } = await preparer();
      const autre = postgres(DIRECT_URL, { max: 1, onnotice: () => {} });
      const rangee = Promise.withResolvers<void>();
      const suite = Promise.withResolvers<void>();

      try {
        const une = confirmer(sql(), async () => {
          rangee.resolve();
          await suite.promise;
        });
        await rangee.promise;
        objets.set(attente, "autre chose");
        const deux = confirmer(autre);
        // Time for the second one to reach the lock of the household.
        const issue = await Promise.race([
          deux,
          new Promise(resolve => setTimeout(resolve, 300, "attend")),
        ]);
        suite.resolve();

        expect(issue).toBe("attend");
        expect(await une).toMatchObject({ ok: true });
        expect(await deux).toMatchObject({ ok: false, statut: 409 });
        expect(objets.get(definitive)).toBe("facture");
      } finally {
        suite.resolve();
        await autre.end();
      }
    });

    it("mais une reprise après un échec de la base aboutit", async () => {
      const { definitive, objets, confirmer } = await preparer();

      await expect(
        confirmer(sql(), () => Promise.reject(new Error("base coupée"))),
      ).rejects.toThrow(/base coupée/);
      expect(objets.get(definitive)).toBe("facture");
      expect(await confirmer(sql())).toMatchObject({ ok: true });
    });
  });

  it("refuse un type de fichier non prévu et un fichier trop gros", async () => {
    const ficheId = await fiche(moi);

    await expect(
      commeMembre(sql(), moi.compte, tx =>
        ajouterPieceJointe(tx, { ...piece(ficheId), typeMime: "text/html" }),
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      commeMembre(sql(), moi.compte, tx =>
        ajouterPieceJointe(tx, { ...piece(ficheId), taille: 30_000_000 }),
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it("accepte une facture de 25 Mo", async () => {
    const ficheId = await fiche(moi);

    await expect(
      commeMembre(sql(), moi.compte, tx =>
        ajouterPieceJointe(tx, { ...piece(ficheId), taille: 25 * 1024 * 1024 }),
      ),
    ).resolves.toBeTypeOf("string");
  });

  const enAttente = () => `attente/fiches/x/${crypto.randomUUID()}.pdf`;

  const reserver = (m: Membre, taille: number, quota: number) =>
    commeMembre(sql(), m.compte, tx =>
      reserverEnvoi(tx, enAttente(), taille, quota),
    );

  it("⚠️ le quota compte les fiches privées des autres, pas les autres foyers", async () => {
    const privee = await fiche(moi, true);
    const commune = await fiche(moi);
    const ailleurs = await fiche(voisin);
    await commeMembre(sql(), moi.compte, async tx => {
      await ajouterPieceJointe(tx, piece(privee));
      await ajouterPieceJointe(tx, piece(commune));
    });
    await commeMembre(sql(), voisin.compte, tx =>
      ajouterPieceJointe(tx, piece(ailleurs)),
    );

    expect(await reserver(conjoint, 101, 2 * 1234 + 100)).toBe(false);
    expect(await reserver(conjoint, 100, 2 * 1234 + 100)).toBe(true);
  });

  it("⚠️ le quota compte les envois en attente du foyer, pas ceux des autres", async () => {
    expect(await reserver(voisin, 900, 1000)).toBe(true);
    expect(await reserver(moi, 900, 1000)).toBe(true);
    expect(await reserver(conjoint, 101, 1000)).toBe(false);
    expect(await reserver(conjoint, 100, 1000)).toBe(true);
  });

  it("⚠️ deux demandes simultanées ne prennent pas la même place", async () => {
    const autre = postgres(DIRECT_URL, { max: 1, onnotice: () => {} });
    const premiere = Promise.withResolvers<void>();
    const suite = Promise.withResolvers<void>();

    try {
      const une = commeMembre(sql(), moi.compte, async tx => {
        const obtenue = await reserverEnvoi(tx, enAttente(), 600, 1000);
        premiere.resolve();
        await suite.promise;

        return obtenue;
      });
      await premiere.promise;
      const deux = commeMembre(autre, conjoint.compte, tx =>
        reserverEnvoi(tx, enAttente(), 600, 1000),
      );
      // Time for the second request to reach the database.
      const issue = await Promise.race([
        deux,
        new Promise(resolve => setTimeout(resolve, 300, "attend")),
      ]);
      suite.resolve();

      expect(issue).toBe("attend");
      expect(await Promise.all([une, deux])).toEqual([true, false]);
    } finally {
      suite.resolve();
      await autre.end();
    }
  });

  it("réserve une seule fois la même clé, et rend sa place", async () => {
    const cle = enAttente();
    const encore = () =>
      commeMembre(sql(), moi.compte, tx => reserverEnvoi(tx, cle, 900, 1000));

    expect(await encore()).toBe(true);
    expect(await encore()).toBe(true);
    expect(await reserver(moi, 900, 1000)).toBe(false);

    // Another household cannot release it.
    await commeMembre(sql(), voisin.compte, tx => libererEnvoi(tx, cle));
    expect(await reserver(moi, 900, 1000)).toBe(false);

    await commeMembre(sql(), conjoint.compte, tx => libererEnvoi(tx, cle));
    expect(await reserver(moi, 900, 1000)).toBe(true);
  });

  it("oublie une réservation au bout d'un jour", async () => {
    expect(await reserver(moi, 900, 1000)).toBe(true);
    await owner`
      update app.envois_en_attente set reserve_le = now() - interval '25 hours'
      where foyer_id = ${moi.foyer}`;

    expect(await reserver(moi, 900, 1000)).toBe(true);
  });

  it("⚠️ les réservations ne se lisent ni ne s'effacent directement", async () => {
    await expect(
      commeMembre(
        sql(),
        moi.compte,
        tx => tx`delete from app.envois_en_attente`,
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("⚠️ rien ne s'efface : ni modification ni suppression", async () => {
    const ficheId = await fiche(moi);
    const pieceId = await commeMembre(sql(), moi.compte, tx =>
      ajouterPieceJointe(tx, piece(ficheId)),
    );

    await expect(
      commeMembre(
        sql(),
        moi.compte,
        tx => tx`delete from app.pieces_jointes where id = ${pieceId}`,
      ),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("plan d'entretien (§ 5.3)", () => {
  const COURROIE = {
    compteur: 80_000,
    temps: { count: 10, unit: "year" as const },
  };

  async function voiture(m: Membre, prive = false): Promise<string> {
    return commeMembre(sql(), m.compte, async tx => {
      const [row] = await tx`
        insert into app.fiches (nature, titre, prive)
        values ('vehicule', 'La voiture', ${prive}) returning id::text`;

      return row?.id as string;
    });
  }

  it("relit consommables, remplacements et relevés, et en calcule l'échéance", async () => {
    const ficheId = await voiture(moi);
    await commeMembre(sql(), moi.compte, async tx => {
      const id = await ajouterConsommable(tx, ficheId, "Courroie", COURROIE);
      await noterRemplacement(tx, id, fromISO("2020-10-15"), 50_000);
      await noterReleve(tx, ficheId, fromISO("2025-10-15"), 100_000);
      await noterReleve(tx, ficheId, fromISO("2026-10-15"), 118_250);
      await ajouterConsommable(tx, ficheId, "Bougies", {
        compteur: 60_000,
        temps: null,
      });
    });

    // Seen by the household's other member.
    const plan = await commeMembre(sql(), conjoint.compte, tx =>
      lirePlanEntretien(tx, ficheId),
    );

    expect(plan.consommables.map(c => [c.intitule, c.dureeTemps])).toEqual([
      ["Bougies", null],
      ["Courroie", { count: 10, unit: "year" }],
    ]);
    expect(plan.releves).toEqual([
      { le: fromISO("2025-10-15"), valeur: 100_000 },
      { le: fromISO("2026-10-15"), valeur: 118_250 },
    ]);
    const courroie = plan.consommables.find(c => c.intitule === "Courroie");
    expect(
      courroie &&
        etatConsommable(courroie, plan.releves, fromISO("2026-10-15")),
    ).toMatchObject({
      echeance: fromISO("2027-06-07"),
      donneeManquante: false,
    });
  });

  it("⚠️ la durée de vie se corrige, et rien d'autre ne s'efface", async () => {
    const ficheId = await voiture(moi);
    const id = await commeMembre(sql(), moi.compte, async tx => {
      const c = await ajouterConsommable(tx, ficheId, "Courroie", COURROIE);
      await noterRemplacement(tx, c, fromISO("2026-01-10"), null);

      return c;
    });

    expect(
      await commeMembre(sql(), conjoint.compte, tx =>
        modifierDureeDeVie(tx, id, { ...COURROIE, compteur: 100_000 }),
      ),
    ).toBe(true);
    expect(
      (
        await commeMembre(sql(), moi.compte, tx =>
          lirePlanEntretien(tx, ficheId),
        )
      ).consommables[0],
    ).toMatchObject({
      dureeKm: 100_000,
      remplacements: [{ le: fromISO("2026-01-10"), compteur: null }],
    });

    // Now purely mileage-based.
    await commeMembre(sql(), moi.compte, tx =>
      modifierDureeDeVie(tx, id, { compteur: 90_000, temps: null }),
    );
    expect(
      (
        await commeMembre(sql(), moi.compte, tx =>
          lirePlanEntretien(tx, ficheId),
        )
      ).consommables[0],
    ).toMatchObject({ dureeKm: 90_000, dureeTemps: null });

    for (const table of ["remplacements", "consommables", "releves"]) {
      await expect(
        commeMembre(
          sql(),
          moi.compte,
          tx => tx`delete from ${tx("app")}.${tx(table)}`,
        ),
      ).rejects.toThrow(/permission denied/);
    }
  });

  it("⚠️ un autre foyer ne voit, ne corrige ni n'ajoute rien", async () => {
    const ficheId = await voiture(moi);
    const id = await commeMembre(sql(), moi.compte, tx =>
      ajouterConsommable(tx, ficheId, "Courroie", COURROIE),
    );

    expect(
      await commeMembre(sql(), voisin.compte, tx =>
        lirePlanEntretien(tx, ficheId),
      ),
    ).toEqual({ tenue: "souple", seuil: 0.075, consommables: [], releves: [] });
    expect(
      await commeMembre(sql(), voisin.compte, tx =>
        modifierDureeDeVie(tx, id, COURROIE),
      ),
    ).toBe(false);
    await expect(
      commeMembre(sql(), voisin.compte, tx =>
        noterReleve(tx, ficheId, fromISO("2026-10-15"), 1),
      ),
    ).rejects.toThrow();
    await expect(
      commeMembre(sql(), voisin.compte, tx =>
        noterRemplacement(tx, id, fromISO("2026-10-15"), null),
      ),
    ).rejects.toThrow();
  });

  it("⚠️ le plan d'une fiche privée reste privé", async () => {
    const ficheId = await voiture(moi, true);
    await commeMembre(sql(), moi.compte, tx =>
      ajouterConsommable(tx, ficheId, "Courroie", COURROIE),
    );

    expect(
      (
        await commeMembre(sql(), conjoint.compte, tx =>
          lirePlanEntretien(tx, ficheId),
        )
      ).consommables,
    ).toEqual([]);
  });

  it("⚠️ liste les consommables visibles, hors fiches archivées", async () => {
    const active = await voiture(moi);
    const archivee = await voiture(moi);
    const privee = await voiture(moi, true);
    await commeMembre(sql(), moi.compte, async tx => {
      const c = await ajouterConsommable(tx, active, "Courroie", COURROIE);
      await noterRemplacement(tx, c, fromISO("2020-10-15"), 50_000);
      await noterReleve(tx, active, fromISO("2026-10-15"), 118_250);
      await ajouterConsommable(tx, archivee, "Pneus", COURROIE);
      await ajouterConsommable(tx, privee, "Secret", COURROIE);
    });
    await owner`update app.fiches set archivee_le = now() where id = ${archivee}`;

    expect(
      await commeMembre(sql(), conjoint.compte, listerConsommables),
    ).toEqual([
      {
        id: expect.any(String),
        intitule: "Courroie",
        ficheId: active,
        ficheTitre: "La voiture",
        categorie: null,
        tenue: "souple",
        seuil: 0.075,
        dureeKm: 80_000,
        dureeTemps: { count: 10, unit: "year" },
        remplacements: [{ le: fromISO("2020-10-15"), compteur: 50_000 }],
        releves: [{ le: fromISO("2026-10-15"), valeur: 118_250 }],
      },
    ]);
    expect(await commeMembre(sql(), voisin.compte, listerConsommables)).toEqual(
      [],
    );
  });

  it("⚠️ la tenue se règle sur l'objet, se remplace par consommable, et revient", async () => {
    const ficheId = await voiture(moi);
    const [courroie, balais] = await commeMembre(sql(), moi.compte, tx =>
      Promise.all([
        ajouterConsommable(tx, ficheId, "Courroie", COURROIE),
        ajouterConsommable(tx, ficheId, "Balais", COURROIE, "souple"),
      ]),
    );
    const tenues = async () =>
      Object.fromEntries(
        (await commeMembre(sql(), conjoint.compte, listerConsommables)).map(
          c => [c.intitule, [c.tenue, c.seuil]],
        ),
      );

    // Soft and 7.5 % by default.
    expect(await tenues()).toEqual({
      Balais: ["souple", 0.075],
      Courroie: ["souple", 0.075],
    });

    expect(
      await commeMembre(sql(), conjoint.compte, tx =>
        reglerEntretien(tx, ficheId, { tenue: "ferme", seuil: 0.15 }),
      ),
    ).toBe(true);
    // The belt inherits; the wipers keep their own hold.
    expect(await tenues()).toEqual({
      Balais: ["souple", 0.15],
      Courroie: ["ferme", 0.15],
    });

    await commeMembre(sql(), moi.compte, tx =>
      Promise.all([
        modifierTenueConsommable(tx, balais, null),
        modifierTenueConsommable(tx, courroie, "souple"),
      ]),
    );
    expect(await tenues()).toEqual({
      Balais: ["ferme", 0.15],
      Courroie: ["souple", 0.15],
    });
    expect(
      await commeMembre(sql(), moi.compte, tx =>
        lirePlanEntretien(tx, ficheId),
      ),
    ).toMatchObject({
      tenue: "ferme",
      seuil: 0.15,
      consommables: [
        { intitule: "Balais", tenue: null },
        { intitule: "Courroie", tenue: "souple" },
      ],
    });
  });

  it("⚠️ borne le seuil, et un autre foyer ne règle rien", async () => {
    const ficheId = await voiture(moi);
    const id = await commeMembre(sql(), moi.compte, tx =>
      ajouterConsommable(tx, ficheId, "Courroie", COURROIE),
    );

    await expect(
      commeMembre(sql(), moi.compte, tx =>
        reglerEntretien(tx, ficheId, { tenue: "ferme", seuil: 0.6 }),
      ),
    ).rejects.toThrow(/check constraint/);
    expect(
      await commeMembre(sql(), voisin.compte, tx =>
        reglerEntretien(tx, ficheId, { tenue: "ferme", seuil: 0.1 }),
      ),
    ).toBe(false);
    expect(
      await commeMembre(sql(), voisin.compte, tx =>
        modifierTenueConsommable(tx, id, "ferme"),
      ),
    ).toBe(false);
    expect(
      await commeMembre(sql(), voisin.compte, tx =>
        lirePlanEntretien(tx, ficheId),
      ),
    ).toEqual({ tenue: "souple", seuil: 0.075, consommables: [], releves: [] });
  });

  it("⚠️ « Fait » note le remplacement et, s'il est donné, le relevé du jour", async () => {
    const ficheId = await voiture(moi);
    const id = await commeMembre(sql(), moi.compte, tx =>
      ajouterConsommable(tx, ficheId, "Vidange", COURROIE),
    );

    await commeMembre(sql(), conjoint.compte, async tx => {
      await remplacerConsommable(tx, id, fromISO("2026-10-17"), 90_200);
      // Without mileage: the replacement alone, without a reading.
      await remplacerConsommable(tx, id, fromISO("2026-10-18"), null);
    });

    const plan = await commeMembre(sql(), moi.compte, tx =>
      lirePlanEntretien(tx, ficheId),
    );
    expect(plan.consommables[0]?.remplacements).toEqual([
      { le: fromISO("2026-10-17"), compteur: 90_200 },
      { le: fromISO("2026-10-18"), compteur: null },
    ]);
    expect(plan.releves).toEqual([
      { le: fromISO("2026-10-17"), valeur: 90_200 },
    ]);

    // Another household replaces nothing.
    await expect(
      commeMembre(sql(), voisin.compte, tx =>
        remplacerConsommable(tx, id, fromISO("2026-10-17"), 1),
      ),
    ).rejects.toThrow();
  });

  it("refuse un consommable sans durée de vie, ou une durée sans unité", async () => {
    const ficheId = await voiture(moi);

    await expect(
      commeMembre(sql(), moi.compte, tx =>
        ajouterConsommable(tx, ficheId, "Rien", {
          compteur: null,
          temps: null,
        }),
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      commeMembre(
        sql(),
        moi.compte,
        tx => tx`
          insert into app.consommables (fiche_id, intitule, duree_nombre)
          values (${ficheId}, 'Filtre', 3)`,
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it("⚠️ ne met au carnet ni une échéance cachée à un membre, ni une vieille fin de garantie", async () => {
    const ficheId = await voiture(moi);
    const [, garantie] = await commeMembre(sql(), moi.compte, async tx => {
      const rows = await tx`
          insert into app.echeances
            (titre, recurrence, tenue, fiche_id, prive, masque_pour)
          values
            ('Surprise', ${tx.json({ kind: "once", on: "2026-10-20" })},
              'souple', ${ficheId}, true, null),
            -- Created before 27/10/2026: derived, but without a source.
            ('Fin de garantie — La voiture', ${tx.json({
              kind: "derived",
              sourceDate: "2025-03-12",
              offset: { count: 2, unit: "year" },
            })}, 'souple', ${ficheId}, false, null),
            ('Cadeau', ${tx.json({ kind: "once", on: "2026-10-20" })},
              'souple', ${ficheId}, false, ${conjoint.id})
          returning id::text`;

      return rows.map(r => r.id as string);
    });

    // Its author keeps the log, without being able to tick it in an
    // intervention that everyone will read.
    expect(
      await commeMembre(sql(), moi.compte, tx => lireCarnet(tx, ficheId)),
    ).toEqual({
      entretien: true,
      echeances: [],
      controles: [],
      soins: [],
      entrees: [],
    });

    // Done: its completion does not join the history either.
    await commeMembre(sql(), moi.compte, tx =>
      completer(
        tx,
        garantie as string,
        fromISO("2026-10-13"),
        fromISO("2026-10-13"),
      ),
    );

    expect(
      await commeMembre(sql(), moi.compte, tx => lireCarnet(tx, ficheId)),
    ).toEqual({
      entretien: true,
      echeances: [],
      controles: [],
      soins: [],
      entrees: [],
    });
    expect(
      await commeMembre(sql(), conjoint.compte, tx => lireCarnet(tx, ficheId)),
    ).toEqual({
      entretien: false,
      echeances: [],
      controles: [],
      soins: [],
      entrees: [],
    });
  });

  it("propose l'échéance privée d'une fiche privée à son auteur", async () => {
    const ficheId = await voiture(moi, true);
    const privee = await commeMembre(sql(), moi.compte, async tx => {
      const [row] = await tx`
        insert into app.echeances (titre, recurrence, tenue, fiche_id, prive)
        values ('Révision', ${tx.json({ kind: "once", on: "2026-10-20" })},
          'souple', ${ficheId}, true)
        returning id::text`;

      return row?.id as string;
    });

    expect(
      await commeMembre(sql(), moi.compte, tx => lireCarnet(tx, ficheId)),
    ).toEqual({
      entretien: true,
      echeances: [privee],
      controles: [],
      soins: [],
      entrees: [],
    });
  });

  it("tient le carnet : remplacements et échéances faites, du plus récent au plus ancien", async () => {
    const ficheId = await voiture(moi);
    const vide = await commeMembre(sql(), moi.compte, tx =>
      lireCarnet(tx, ficheId),
    );
    const revision = await echeanceDe(moi, {
      titre: "Révision",
      fiche: ficheId,
    });
    const ct = await echeanceDe(moi, {
      titre: "Contrôle technique",
      fiche: ficheId,
    });
    await commeMembre(sql(), moi.compte, async tx => {
      const huile = await ajouterConsommable(tx, ficheId, "Vidange", {
        compteur: 15_000,
        temps: null,
      });
      await noterRemplacement(tx, huile, fromISO("2026-03-03"), 45_000);
      await noterRemplacement(tx, huile, fromISO("2025-03-01"), null);
      await completer(
        tx,
        revision,
        fromISO("2026-03-01"),
        fromISO("2026-03-03"),
      );
      const annulee = await completer(
        tx,
        ct,
        fromISO("2026-01-10"),
        fromISO("2026-01-10"),
      );
      await annulerCompletions(tx, [annulee]);
    });
    // Archived: its history stays in the log.
    await owner`update app.echeances set archivee_le = now() where id = ${revision}`;

    expect(vide).toEqual({
      entretien: false,
      echeances: [],
      controles: [],
      soins: [],
      entrees: [],
    });
    expect(
      await commeMembre(sql(), conjoint.compte, tx => lireCarnet(tx, ficheId)),
    ).toEqual({
      entretien: true,
      echeances: [ct],
      controles: [],
      soins: [],
      entrees: [
        {
          genre: "remplacement",
          libelle: "Vidange",
          le: "2026-03-03",
          compteur: 45_000,

          intervention: null,
          cout: null,
          note: null,
          remarque: null,
        },
        {
          genre: "echeance",
          libelle: "Révision",
          le: "2026-03-03",
          compteur: null,

          intervention: null,
          cout: null,
          note: null,
          remarque: null,
        },
        {
          genre: "remplacement",
          libelle: "Vidange",
          le: "2025-03-01",
          compteur: null,

          intervention: null,
          cout: null,
          note: null,
          remarque: null,
        },
      ],
    });
    expect(
      await commeMembre(sql(), voisin.compte, tx => lireCarnet(tx, ficheId)),
    ).toEqual({
      entretien: false,
      echeances: [],
      controles: [],
      soins: [],
      entrees: [],
    });
  });

  it("⚠️ note une intervention d'un coup : remplacements, échéance, lignes libres, relevé", async () => {
    const ficheId = await voiture(moi);
    const revision = await echeanceDe(moi, {
      titre: "Révision",
      fiche: ficheId,
    });
    const [huile, filtre] = await commeMembre(sql(), moi.compte, tx =>
      Promise.all([
        ajouterConsommable(tx, ficheId, "Vidange", COURROIE),
        ajouterConsommable(tx, ficheId, "Filtre à air", COURROIE),
      ]),
    );

    await commeMembre(sql(), conjoint.compte, tx =>
      noterIntervention(tx, {
        ficheId,
        le: fromISO("2026-03-03"),
        compteur: 45_000,
        cout: 320.5,
        consommables: [huile as string, filtre as string],
        echeances: [
          { id: revision, occurrence: fromISO("2026-10-20"), note: null },
        ],
        libres: ["Plaquettes AR"],
      }),
    );

    const [carnet, plan] = await commeMembre(sql(), moi.compte, tx =>
      Promise.all([lireCarnet(tx, ficheId), lirePlanEntretien(tx, ficheId)]),
    );
    const intervention = carnet.entrees[0]?.intervention;
    const ligne = {
      le: "2026-03-03",
      compteur: 45_000,
      cout: 320.5,
      note: null,
      remarque: null,
    };

    expect(intervention).toEqual(expect.any(String));
    expect(carnet.entrees).toEqual([
      {
        ...ligne,
        genre: "remplacement",
        libelle: "Filtre à air",
        intervention,
      },
      { ...ligne, genre: "remplacement", libelle: "Vidange", intervention },
      { ...ligne, genre: "libre", libelle: "Plaquettes AR", intervention },
      { ...ligne, genre: "echeance", libelle: "Révision", intervention },
    ]);
    // Mileage is also a reading, and every replacement counts.
    expect(plan.releves).toEqual([
      { le: fromISO("2026-03-03"), valeur: 45_000 },
    ]);
    expect(plan.consommables.map(c => c.remplacements)).toEqual([
      [{ le: fromISO("2026-03-03"), compteur: 45_000 }],
      [{ le: fromISO("2026-03-03"), compteur: 45_000 }],
    ]);

    // Another household sees none of it.
    expect(
      await commeMembre(sql(), voisin.compte, tx => lireCarnet(tx, ficheId)),
    ).toEqual({
      entretien: false,
      echeances: [],
      controles: [],
      soins: [],
      entrees: [],
    });
  });

  it("⚠️ note un contrôle technique passé, avec ses défauts, au carnet", async () => {
    const ficheId = await commeMembre(sql(), moi.compte, async tx => {
      const id = await creerFiche(tx, {
        nature: "vehicule",
        titre: "La Clio",
        categorie: null,
        attributs: [
          {
            libelle: "1re immatriculation",
            type: "date",
            valeur: "2016-01-01",
          },
        ],
      });
      await deriver(tx, id);

      return id;
    });
    const avant = await commeMembre(sql(), moi.compte, tx =>
      lireCarnet(tx, ficheId),
    );
    const [controle] = avant.controles;

    // A log, even empty: the technical inspection is maintenance.
    expect(avant).toEqual({
      entretien: true,
      echeances: [controle],
      controles: [expect.any(String)],
      soins: [],
      entrees: [],
    });

    await commeMembre(sql(), conjoint.compte, tx =>
      noterIntervention(tx, {
        ficheId,
        le: fromISO("2025-11-20"),
        compteur: 98_000,
        cout: 78,
        consommables: [],
        echeances: [
          {
            id: controle as string,
            occurrence: fromISO("2020-01-01"),
            note: "Usure des pneus AV",
          },
        ],
        libres: [],
      }),
    );

    const [carnet, echeances] = await commeMembre(sql(), moi.compte, tx =>
      Promise.all([lireCarnet(tx, ficheId), listerEcheances(tx)]),
    );

    expect(carnet.entrees).toEqual([
      {
        genre: "echeance",
        libelle: "Contrôle technique — La Clio",
        le: "2025-11-20",
        compteur: 98_000,
        intervention: expect.any(String),
        cout: 78,
        remarque: null,
        note: "Usure des pneus AV",
      },
    ]);
    // The next one, 2 years after the actual inspection.
    const ct = echeances.find(e => e.id === controle);

    expect(ct && situer(ct, fromISO("2026-12-13"))?.occurrence).toMatchObject({
      due: fromISO("2027-11-20"),
      state: "dormante",
    });
  });

  it("⚠️ « Fait » sur un contrôle technique : à sa date passée, avec ses défauts", async () => {
    const ficheId = await commeMembre(sql(), moi.compte, async tx => {
      const id = await creerFiche(tx, {
        nature: "vehicule",
        titre: "La Corsa",
        categorie: null,
        attributs: [
          {
            libelle: "1re immatriculation",
            type: "date",
            valeur: "2021-02-01",
          },
        ],
      });
      await deriver(tx, id);

      return id;
    });
    const avant = await commeMembre(sql(), moi.compte, listerEcheances);
    const ct = avant.find(e => e.ficheId === ficheId);

    // Only the échéance derived from the 1st registration is one.
    expect(ct?.controle).toBe(true);
    expect(avant.filter(e => e.controle).map(e => e.id)).toContain(ct?.id);
    expect(avant.filter(e => !e.controle && "controle" in e)).toEqual([]);

    await commeMembre(sql(), moi.compte, tx =>
      completer(
        tx,
        ct?.id as string,
        fromISO("2025-02-01"),
        fromISO("2025-01-20"),
        "Usure des pneus AV",
      ),
    );
    const [carnet, apres] = await commeMembre(sql(), moi.compte, tx =>
      Promise.all([lireCarnet(tx, ficheId), listerEcheances(tx)]),
    );
    const suivi = apres.find(e => e.id === ct?.id);

    expect(carnet.entrees).toMatchObject([
      { le: "2025-01-20", note: "Usure des pneus AV" },
    ]);
    // The next one, 2 years after the actual inspection, not after the entry.
    expect(
      suivi && situer(suivi, fromISO("2026-12-14"))?.occurrence,
    ).toMatchObject({ due: fromISO("2027-01-20") });
  });

  it("une intervention sans compteur ni coût ne note aucun relevé", async () => {
    const ficheId = await voiture(moi);

    await commeMembre(sql(), moi.compte, tx =>
      noterIntervention(tx, {
        ficheId,
        le: fromISO("2026-03-03"),
        compteur: null,
        cout: null,
        consommables: [],
        echeances: [],
        libres: ["Lavage"],
      }),
    );

    const [carnet, plan] = await commeMembre(sql(), moi.compte, tx =>
      Promise.all([lireCarnet(tx, ficheId), lirePlanEntretien(tx, ficheId)]),
    );

    expect(carnet.entrees).toMatchObject([
      { genre: "libre", libelle: "Lavage", compteur: null, cout: null },
    ]);
    expect(plan.releves).toEqual([]);
  });

  it("⚠️ refuse une intervention datée du futur, ou qui mêle une autre fiche", async () => {
    const ficheId = await voiture(moi);
    const autre = await voiture(moi);
    const ailleurs = await commeMembre(sql(), moi.compte, tx =>
      ajouterConsommable(tx, autre, "Vidange", COURROIE),
    );
    const intervention = {
      ficheId,
      le: fromISO("2026-03-03"),
      compteur: null,
      cout: null,
      consommables: [],
      echeances: [],
      libres: ["Lavage"],
    };

    await expect(
      commeMembre(sql(), moi.compte, tx =>
        noterIntervention(tx, { ...intervention, le: fromISO("2999-01-01") }),
      ),
    ).rejects.toThrow(/futur/);
    await expect(
      commeMembre(sql(), moi.compte, tx =>
        noterIntervention(tx, { ...intervention, consommables: [ailleurs] }),
      ),
    ).rejects.toThrow(/sa fiche/);
    // Nor in another household.
    await expect(
      commeMembre(sql(), voisin.compte, tx =>
        noterIntervention(tx, intervention),
      ),
    ).rejects.toThrow(/row-level security/);
    // Nothing was left of these trials.
    expect(
      (await commeMembre(sql(), moi.compte, tx => lireCarnet(tx, ficheId)))
        .entrees,
    ).toEqual([]);
  });

  it("⚠️ refuse une intervention sur une fiche archivée, sans rien écrire", async () => {
    const ficheId = await voiture(moi);
    const huile = await commeMembre(sql(), moi.compte, tx =>
      ajouterConsommable(tx, ficheId, "Vidange", COURROIE),
    );

    expect(
      await commeMembre(sql(), moi.compte, tx => ficheEstArchivee(tx, ficheId)),
    ).toBe(false);

    await commeMembre(sql(), moi.compte, tx => archiverFiche(tx, ficheId));

    expect(
      await commeMembre(sql(), moi.compte, tx => ficheEstArchivee(tx, ficheId)),
    ).toBe(true);
    expect(
      await commeMembre(sql(), moi.compte, tx =>
        noterIntervention(tx, {
          ficheId,
          le: fromISO("2026-03-03"),
          compteur: 45_000,
          cout: null,
          consommables: [huile as string],
          echeances: [],
          libres: ["Lavage"],
        }),
      ),
    ).toBeNull();
    expect(
      await commeMembre(sql(), moi.compte, tx => lireCarnet(tx, ficheId)),
    ).toMatchObject({ entrees: [] });
    expect(
      await owner`select from app.releves where fiche_id = ${ficheId}`,
    ).toHaveLength(0);
  });

  it("⚠️ refuse « Fait » sur une fiche archivée, sans rien écrire", async () => {
    const ficheId = await voiture(moi);
    const id = await commeMembre(sql(), moi.compte, tx =>
      ajouterConsommable(tx, ficheId, "Vidange", COURROIE),
    );
    await commeMembre(sql(), moi.compte, tx => archiverFiche(tx, ficheId));

    expect(
      await commeMembre(sql(), moi.compte, tx =>
        remplacerConsommable(tx, id as string, fromISO("2026-03-03"), 45_000),
      ),
    ).toBe(false);
    expect(
      await owner`select from app.remplacements where consommable_id = ${id}`,
    ).toHaveLength(0);
    expect(
      await owner`select from app.releves where fiche_id = ${ficheId}`,
    ).toHaveLength(0);
  });
});

describe("remplissage d'une preview", () => {
  const TODAY = fromISO("2026-10-15");

  // The fictitious invoice is referenced only once per database (unique key):
  // each test fills a new household of the same local database.
  beforeEach(async () => {
    await owner`delete from app.pieces_jointes where cle = ${FACTURE_FICTIVE.cle}`;
  });

  it("remplit un foyer vide, sous la RLS, et rien d'autre", async () => {
    expect(await commeMembre(sql(), moi.compte, foyerVide)).toBe(true);

    expect(
      await commeMembre(sql(), moi.compte, tx =>
        remplirFoyer(tx, jeuFictif(TODAY)),
      ),
    ).toEqual({ fiches: 16, echeances: 25, consommables: 3 });

    expect(await commeMembre(sql(), conjoint.compte, foyerVide)).toBe(false);
    // ⚠️ The neighbouring household sees none of it.
    expect(await commeMembre(sql(), voisin.compte, foyerVide)).toBe(true);
  });

  it("⚠️ remplit chaque section de l'interface", async () => {
    await commeMembre(sql(), moi.compte, tx =>
      remplirFoyer(tx, jeuFictif(TODAY)),
    );
    const echeances = await commeMembre(sql(), moi.compte, listerEcheances);
    const consommables = await commeMembre(
      sql(),
      moi.compte,
      listerConsommables,
    );
    const fiches = await commeMembre(sql(), moi.compte, listerFiches);
    const accueil = homeDeadlines(echeances, TODAY, consommables);

    // A consumable in notice on the home screen, another far off in « À venir ».
    expect(accueil.find(v => v.title === "Vidange")).toMatchObject({
      state: "en préavis",
      verb: "Fait",
      tenure: "ferme",
    });
    // Soft despite the firm car: late, without rising.
    expect(accueil.find(v => v.title === "Essuie-glaces")).toMatchObject({
      state: "en retard",
      importance: "normal",
      tenure: "souple",
    });
    expect(
      upcomingItems(echeances, TODAY, consommables).map(i => i.title),
    ).toContain("Courroie de distribution");

    // Home screen: rank 1 (critical to do), rank 3 (to do), rank 4 (notice).
    // A late firm one rises by itself to critical (§ 3.8a): rank 1
    // then counts the radiators like the detector.
    expect(accueil[0]?.importance).toBe("critique");
    expect(
      accueil.filter(v => v.importance === "critique").map(v => v.title),
    ).toContain("Changer la pile du détecteur de fumée");
    expect(accueil.map(v => v.state)).toEqual(
      expect.arrayContaining(["en retard", "due", "en préavis"]),
    );
    // « À venir », summary.
    expect(upcomingItems(echeances, TODAY).length).toBeGreaterThan(0);
    const { coming, done } = recap(echeances, TODAY);
    expect(coming.length).toBeGreaterThan(0);
    expect(done.length).toBeGreaterThan(0);
    // Fiche: information, attachments, échéances.
    const id = (titre: string) => fiches.find(f => f.titre === titre)?.id ?? "";
    const laveLinge = await commeMembre(sql(), moi.compte, tx =>
      lireFiche(tx, id("Le lave-linge")),
    );
    expect(laveLinge?.attributs.length).toBeGreaterThan(0);
    expect(laveLinge?.echeances).toHaveLength(1);
    expect(laveLinge?.pieces).toMatchObject([
      { nom: "Facture (fictive)", typeMime: "application/pdf" },
    ]);
    expect(
      (
        await commeMembre(sql(), moi.compte, tx =>
          lireFiche(tx, id("La voiture")),
        )
      )?.attributs.map(a => a.libelle),
    ).toEqual([
      "Immatriculation",
      "1re immatriculation",
      "Énergie",
      "Puissance fiscale",
      "Puissance",
    ]);
  });
});

describe("foyer", () => {
  it("⚠️ chacun ne lit que le nom de son foyer", async () => {
    expect(await commeMembre(sql(), moi.compte, lireFoyer)).toBe("Nous");
    expect(await commeMembre(sql(), voisin.compte, lireFoyer)).toBe("Eux");
  });

  it("rien pour un compte sans foyer", async () => {
    expect(await commeMembre(sql(), "inconnu", lireFoyer)).toBeNull();
  });
});

describe("catégories (§ 5.4)", () => {
  const echeanceDe = (ficheId: string | null, categorie: string | null) => ({
    titre: "Échéance",
    categorie,
    recurrence: { kind: "once", on: "2026-11-01" } as const,
    toleranceJours: 0,
    preavisJours: 7,
    tenue: "souple" as const,
    importance: "normal" as const,
    ficheId,
    derniereFois: null,
    rappels: [],
    notifier: null,
  });

  it("⚠️ une échéance liée tient sa catégorie de sa fiche, et la suit", async () => {
    const ficheId = await commeMembre(sql(), moi.compte, tx =>
      creerFiche(tx, {
        nature: "equipement",
        titre: "Le four",
        categorie: "Cuisine",
        attributs: [],
      }),
    );
    const id = await commeMembre(sql(), moi.compte, tx =>
      // A category passed for a linked échéance is not kept.
      creerEcheance(tx, echeanceDe(ficheId, "Ignorée")),
    );
    const categorieDe = async () =>
      (await commeMembre(sql(), conjoint.compte, listerEcheances)).find(
        e => e.id === id,
      )?.categorie;

    expect(await categorieDe()).toBe("Cuisine");
    await owner`update app.fiches set categorie = 'Nettoyage' where id = ${ficheId}`;
    expect(await categorieDe()).toBe("Nettoyage");
    expect(
      (await owner`select categorie from app.echeances where id = ${id}`)[0]
        ?.categorie,
    ).toBeNull();
  });

  it("liste les catégories du foyer : fiches et échéances seules", async () => {
    const ficheId = await commeMembre(sql(), moi.compte, tx =>
      creerFiche(tx, {
        nature: "equipement",
        titre: "Le four",
        categorie: "Cuisine",
        attributs: [],
      }),
    );
    await commeMembre(sql(), moi.compte, async tx => {
      await creerEcheance(tx, echeanceDe(null, "Santé"));
      await creerEcheance(tx, echeanceDe(ficheId, "Ignorée"));
    });
    await commeMembre(sql(), voisin.compte, tx =>
      creerFiche(tx, {
        nature: "equipement",
        titre: "Le bateau",
        categorie: "Bateau",
        attributs: [],
      }),
    );

    expect(
      (await commeMembre(sql(), conjoint.compte, listerCategories)).sort(),
    ).toEqual(["Cuisine", "Santé"]);
  });

  it("liste les marques du foyer : l'attribut « Marque » de ses fiches", async () => {
    const fiche = (titre: string, attributs: Attribut[]) => ({
      nature: "equipement" as const,
      titre,
      categorie: null,
      attributs,
    });
    await commeMembre(sql(), moi.compte, async tx => {
      await creerFiche(
        tx,
        fiche("Le four", [
          { libelle: "Marque", type: "texte", valeur: "Bosch" },
          { libelle: "Modèle", type: "texte", valeur: "Serie 6" },
        ]),
      );
      await creerFiche(
        tx,
        fiche("Le lave-vaisselle", [
          { libelle: "Marque", type: "texte", valeur: "Bosch" },
        ]),
      );
      await creerFiche(tx, fiche("La perceuse", []));
    });
    await commeMembre(sql(), voisin.compte, tx =>
      creerFiche(
        tx,
        fiche("Le bateau", [
          { libelle: "Marque", type: "texte", valeur: "Bénéteau" },
        ]),
      ),
    );

    expect(await commeMembre(sql(), conjoint.compte, listerMarques)).toEqual([
      "Bosch",
    ]);
  });
});

describe("infos de base (§ 4.1)", () => {
  const achat = (date: string, ans: number): Attribut[] => [
    { libelle: "Marque", type: "texte", valeur: "Samsung" },
    { libelle: "Date d'achat", type: "date", valeur: date },
    {
      libelle: "Durée de garantie",
      type: "duree",
      valeur: { count: ans, unit: "year" },
    },
  ];

  /** The fiche's échéances, archived ones included. */
  const echeancesDeFiche = (ficheId: string) =>
    owner`
      select titre, recurrence, preavis_jours, importance, tenue,
        archivee_le is not null as archivee
      from app.echeances where fiche_id = ${ficheId} order by cree_le`;

  it("dérive la fin de garantie, la déplace, puis la retire", async () => {
    const tele = await commeMembre(sql(), moi.compte, async tx => {
      const id = await creerFiche(tx, {
        nature: "equipement",
        titre: "La télé",
        categorie: null,
        attributs: [{ libelle: "Couleur", type: "texte", valeur: "Noire" }],
      });
      await deriver(tx, id);

      return id;
    });

    expect(await echeancesDeFiche(tele)).toEqual([]);

    await commeMembre(sql(), conjoint.compte, async tx => {
      expect(await natureDeFiche(tx, tele)).toMatchObject({
        nature: "equipement",
      });
      expect(await modifierInfos(tx, tele, achat("2025-03-12", 2))).toBe(true);
    });

    expect(await echeancesDeFiche(tele)).toEqual([
      {
        titre: "Fin de garantie — La télé",
        recurrence: {
          kind: "derived",
          sourceDate: "2025-03-12",
          offset: { count: 2, unit: "year" },
          source: "Date d'achat",
        },
        preavis_jours: 30,
        importance: "memoire",
        tenue: "souple",
        archivee: false,
      },
    ]);
    // The other attributes are kept, after the infos.
    expect(
      (await commeMembre(sql(), moi.compte, tx => lireFiche(tx, tele)))
        ?.attributs,
    ).toEqual([
      ...achat("2025-03-12", 2),
      { libelle: "Couleur", type: "texte", valeur: "Noire" },
    ]);

    // A notice set by hand stays; the date and the name follow the fiche.
    await owner`update app.echeances set preavis_jours = 60 where fiche_id = ${tele}`;
    await commeMembre(sql(), moi.compte, async tx => {
      await modifierInfos(tx, tele, achat("2025-04-01", 3));
      await renommerFiche(tx, tele, "La télé du salon");
      await deriver(tx, tele);
    });

    expect(await echeancesDeFiche(tele)).toEqual([
      expect.objectContaining({
        titre: "Fin de garantie — La télé du salon",
        recurrence: expect.objectContaining({
          sourceDate: "2025-04-01",
          offset: { count: 3, unit: "year" },
        }),
        preavis_jours: 60,
        archivee: false,
      }),
    ]);

    // No more duration: no more warranty to follow.
    await commeMembre(sql(), moi.compte, tx =>
      modifierInfos(tx, tele, achat("2025-04-01", 3).slice(0, 2)),
    );

    expect((await echeancesDeFiche(tele)).map(e => e.archivee)).toEqual([true]);
  });

  it("arrête la garantie quand la fiche change de type, sans effacer ses infos", async () => {
    const tele = await commeMembre(sql(), moi.compte, async tx => {
      const id = await creerFiche(tx, {
        nature: "equipement",
        titre: "Télé",
        categorie: null,
        attributs: achat("2025-03-12", 2),
      });
      await deriver(tx, id);

      return id;
    });

    await owner`update app.echeances set preavis_jours = 60 where fiche_id = ${tele}`;

    // The spouse makes it a vehicle, put away in the garage.
    await commeMembre(sql(), conjoint.compte, async tx => {
      expect(await reclasserFiche(tx, tele, "vehicule", "Garage")).toBe(true);
      await deriver(tx, tele);
    });

    expect((await echeancesDeFiche(tele)).map(e => e.archivee)).toEqual([true]);
    expect(
      await commeMembre(sql(), moi.compte, tx => lireFiche(tx, tele)),
    ).toEqual(
      expect.objectContaining({
        nature: "vehicule",
        categorie: "Garage",
        attributs: achat("2025-03-12", 2),
      }),
    );

    // Back to being an equipment, it takes its warranty back, with its notice
    // set by hand: not a new one.
    await commeMembre(sql(), moi.compte, async tx => {
      await reclasserFiche(tx, tele, "equipement", null);
      await deriver(tx, tele);
    });

    expect(await echeancesDeFiche(tele)).toEqual([
      expect.objectContaining({ preavis_jours: 60, archivee: false }),
    ]);

    // Archived, the fiche keeps its type.
    await owner`update app.fiches set archivee_le = now() where id = ${tele}`;
    await commeMembre(sql(), moi.compte, async tx => {
      expect(await reclasserFiche(tx, tele, "lieu", null)).toBe(false);
    });
    await owner`update app.fiches set archivee_le = null where id = ${tele}`;

    // A neighbour does not touch it.
    await commeMembre(sql(), voisin.compte, async tx => {
      expect(await reclasserFiche(tx, tele, "lieu", null)).toBe(false);
    });

    expect(
      await commeMembre(sql(), moi.compte, tx => natureDeFiche(tx, tele)),
    ).toMatchObject({ nature: "equipement" });
  });

  it("reconnaît une fin de garantie créée avant qu'elle nomme sa source", async () => {
    const balance = await commeMembre(sql(), moi.compte, async tx => {
      const id = await creerFiche(tx, {
        nature: "equipement",
        titre: "Balance",
        categorie: null,
        attributs: achat("2026-10-01", 2),
      });
      await creerEcheance(tx, {
        titre: "Fin de garantie — Balance",
        categorie: null,
        recurrence: {
          kind: "derived",
          sourceDate: "2026-10-01",
          offset: { count: 2, unit: "year" },
        },
        toleranceJours: 0,
        preavisJours: 30,
        tenue: "souple",
        importance: "memoire",
        rappels: [],
        notifier: null,
        ficheId: id,
        derniereFois: null,
      });

      return id;
    });

    await commeMembre(sql(), moi.compte, tx =>
      modifierInfos(tx, balance, achat("2026-09-15", 2)),
    );

    expect(await echeancesDeFiche(balance)).toEqual([
      expect.objectContaining({
        recurrence: expect.objectContaining({
          sourceDate: "2026-09-15",
          source: "Date d'achat",
        }),
        archivee: false,
      }),
    ]);
  });

  it("fait renouveler un document", async () => {
    const passeport = await commeMembre(sql(), moi.compte, async tx => {
      const id = await creerFiche(tx, {
        nature: "document",
        titre: "Le passeport",
        categorie: null,
        attributs: [
          { libelle: "Date d'expiration", type: "date", valeur: "2031-05-01" },
        ],
      });
      await deriver(tx, id);

      return id;
    });

    expect(await echeancesDeFiche(passeport)).toEqual([
      expect.objectContaining({
        titre: "Renouveler — Le passeport",
        recurrence: {
          kind: "once",
          on: "2031-05-01",
          source: "Date d'expiration",
        },
        preavis_jours: 90,
        tenue: "ferme",
        importance: "important",
      }),
    ]);
    // A renewal is not maintenance: no log.
    expect(
      await commeMembre(sql(), moi.compte, tx => lireCarnet(tx, passeport)),
    ).toEqual({
      entretien: false,
      echeances: [],
      controles: [],
      soins: [],
      entrees: [],
    });
  });

  it("n'ajoute pas de renouvellement à un document qui en a un saisi à la main", async () => {
    const passeport = await commeMembre(sql(), moi.compte, async tx => {
      const id = await creerFiche(tx, {
        nature: "document",
        titre: "Le vieux passeport",
        categorie: null,
        attributs: [
          { libelle: "Date d'expiration", type: "date", valeur: "2031-05-01" },
        ],
      });
      await creerEcheance(tx, {
        titre: "Passeport à renouveler",
        categorie: null,
        recurrence: { kind: "once", on: "2030-11-01" },
        toleranceJours: 0,
        preavisJours: 30,
        tenue: "ferme",
        importance: "important",
        rappels: [],
        notifier: null,
        ficheId: id,
        derniereFois: null,
      });

      return id;
    });

    await commeMembre(sql(), moi.compte, async tx => {
      await renommerFiche(tx, passeport, "Le passeport");
      await deriver(tx, passeport);
    });

    expect(await echeancesDeFiche(passeport)).toEqual([
      expect.objectContaining({
        titre: "Passeport à renouveler",
        recurrence: { kind: "once", on: "2030-11-01" },
        archivee: false,
      }),
    ]);
  });

  it("⚠️ dérive le contrôle technique d'un véhicule, sauf s'il est suivi à la main", async () => {
    const immatriculee = (valeur: string): Attribut[] => [
      { libelle: "1re immatriculation", type: "date", valeur },
    ];
    const [clio, twingo] = await commeMembre(sql(), moi.compte, tx =>
      Promise.all(
        ["La Clio", "La Twingo"].map(async titre => {
          const id = await creerFiche(tx, {
            nature: "vehicule",
            titre,
            categorie: null,
            attributs: [],
          });

          if (titre === "La Twingo") {
            await creerEcheance(tx, {
              titre: "Renouveler le contrôle technique",
              categorie: null,
              recurrence: { kind: "once", on: "2027-04-01" },
              toleranceJours: 0,
              preavisJours: 30,
              tenue: "ferme",
              importance: "important",
              rappels: [],
              notifier: null,
              ficheId: id,
              derniereFois: null,
            });
          }

          await modifierInfos(tx, id, immatriculee("2021-02-01"));

          return id;
        }),
      ),
    );

    expect(await echeancesDeFiche(clio as string)).toEqual([
      {
        titre: "Contrôle technique — La Clio",
        recurrence: {
          kind: "sinceCompletion",
          after: { count: 2, unit: "year" },
          firstOn: "2025-02-01",
          source: "1re immatriculation",
        },
        preavis_jours: 60,
        importance: "important",
        tenue: "ferme",
        archivee: false,
      },
    ]);
    expect(
      (await echeancesDeFiche(twingo as string)).map(e => e.titre),
    ).toEqual(["Renouveler le contrôle technique"]);

    // The corrected date moves the first time.
    await commeMembre(sql(), moi.compte, tx =>
      modifierInfos(tx, clio as string, immatriculee("2022-06-15")),
    );

    expect(await echeancesDeFiche(clio as string)).toMatchObject([
      { recurrence: { firstOn: "2026-06-15" }, archivee: false },
    ]);
  });

  it("ne touche pas à la fiche d'un autre foyer", async () => {
    const tele = await commeMembre(sql(), moi.compte, tx =>
      creerFiche(tx, {
        nature: "equipement",
        titre: "La télé",
        categorie: null,
        attributs: [],
      }),
    );

    await commeMembre(sql(), voisin.compte, async tx => {
      expect(await natureDeFiche(tx, tele)).toBeNull();
      expect(await modifierInfos(tx, tele, achat("2025-03-12", 2))).toBe(false);
    });

    expect(await echeancesDeFiche(tele)).toEqual([]);
  });
});

describe("anniversaires, par membre (§ 4.1)", () => {
  const nee = (jour: number, mois: number): Attribut[] => [
    {
      libelle: "Date de naissance",
      type: "jour",
      valeur: { jour, mois, annee: 1958 },
    },
  ];

  async function personne(attributs: Attribut[]): Promise<string> {
    return commeMembre(sql(), moi.compte, async tx => {
      const id = await creerFiche(tx, {
        nature: "personne",
        titre: "Mamie",
        categorie: null,
        attributs,
      });
      await deriver(tx, id);

      return id;
    });
  }

  /** The fiche's reminders, from all members, archived ones included. */
  const rappels = (ficheId: string) =>
    owner`
      select m.auth_user_id as compte, e.titre, e.recurrence, e.preavis_jours,
        e.importance, e.tenue, e.prive, e.archivee_le is not null as archivee
      from app.echeances e join app.membres m on m.id = e.cree_par
      where e.fiche_id = ${ficheId} order by e.cree_le`;

  const titresVus = async (m: Membre) =>
    (await commeMembre(sql(), m.compte, listerEcheances)).map(e => e.titre);

  it("ne crée rien sans choix, puis un rappel privé par membre", async () => {
    const mamie = await personne(nee(12, 3));

    expect(await rappels(mamie)).toEqual([]);

    await commeMembre(sql(), moi.compte, async tx => {
      expect(await choisirAnniversaire(tx, mamie, "cadeau")).toBe("fait");
      expect(await lireAnniversaire(tx, mamie)).toBe("cadeau");
      // A birthday reminder is not maintenance: no log.
      expect(await lireCarnet(tx, mamie)).toEqual({
        entretien: false,
        echeances: [],
        controles: [],
        soins: [],
        entrees: [],
      });
    });
    await commeMembre(sql(), conjoint.compte, async tx => {
      expect(await lireAnniversaire(tx, mamie)).toBeNull();
      expect(await choisirAnniversaire(tx, mamie, "simple")).toBe("fait");
    });

    expect(await rappels(mamie)).toEqual([
      {
        compte: moi.compte,
        titre: "Cadeau — anniversaire de Mamie",
        recurrence: { kind: "annual", month: 3, day: 12 },
        preavis_jours: 60,
        importance: "normal",
        tenue: "souple",
        prive: true,
        archivee: false,
      },
      expect.objectContaining({
        compte: conjoint.compte,
        titre: "Anniversaire de Mamie",
        preavis_jours: 1,
        importance: "memoire",
        prive: true,
      }),
    ]);
    expect(await titresVus(moi)).toContain("Cadeau — anniversaire de Mamie");
    expect(await titresVus(moi)).not.toContain("Anniversaire de Mamie");
    expect(await titresVus(conjoint)).toContain("Anniversaire de Mamie");
    expect(await titresVus(conjoint)).not.toContain(
      "Cadeau — anniversaire de Mamie",
    );
  });

  it("change de niveau, puis s'arrête avec « pas de rappel »", async () => {
    const mamie = await personne(nee(12, 3));

    await commeMembre(sql(), moi.compte, async tx => {
      await choisirAnniversaire(tx, mamie, "cadeau");
      await choisirAnniversaire(tx, mamie, "simple");
    });

    expect(await rappels(mamie)).toEqual([
      expect.objectContaining({
        titre: "Anniversaire de Mamie",
        preavis_jours: 1,
        importance: "memoire",
        archivee: false,
      }),
    ]);

    await commeMembre(sql(), moi.compte, async tx => {
      expect(await choisirAnniversaire(tx, mamie, null)).toBe("fait");
      expect(await lireAnniversaire(tx, mamie)).toBeNull();
      // Already without a reminder: nothing to do.
      expect(await choisirAnniversaire(tx, mamie, null)).toBe("fait");
    });

    expect(await rappels(mamie)).toEqual([
      expect.objectContaining({ archivee: true }),
    ]);
  });

  it("refuse sans date, hors d'une personne ou hors du foyer", async () => {
    const sansDate = await personne([]);
    const tele = await commeMembre(sql(), moi.compte, tx =>
      creerFiche(tx, {
        nature: "equipement",
        titre: "La télé",
        categorie: null,
        attributs: [],
      }),
    );
    const mamie = await personne(nee(12, 3));

    await commeMembre(sql(), moi.compte, async tx => {
      expect(await choisirAnniversaire(tx, sansDate, "cadeau")).toBe(
        "sans-date",
      );
      expect(await choisirAnniversaire(tx, tele, "cadeau")).toBe("introuvable");
    });
    await commeMembre(sql(), voisin.compte, async tx => {
      expect(await choisirAnniversaire(tx, mamie, "cadeau")).toBe(
        "introuvable",
      );
    });

    expect(await rappels(sansDate)).toEqual([]);
    expect(await rappels(mamie)).toEqual([]);
  });

  it("arrête les rappels quand la fiche n'est plus une personne, et les reprend", async () => {
    const mamie = await personne(nee(12, 3));

    for (const m of [moi, conjoint]) {
      await commeMembre(sql(), m.compte, tx =>
        choisirAnniversaire(tx, mamie, m === moi ? "cadeau" : "simple"),
      );
    }

    await commeMembre(sql(), moi.compte, async tx => {
      await reclasserFiche(tx, mamie, "animal", null);
      await deriver(tx, mamie);
    });

    expect(await titresVus(moi)).toEqual([]);
    expect(await titresVus(conjoint)).toEqual([]);
    // Nothing is erased: everyone's choice stays.
    expect((await rappels(mamie)).map(r => r.archivee)).toEqual([false, false]);

    await commeMembre(sql(), conjoint.compte, async tx => {
      await reclasserFiche(tx, mamie, "personne", null);
      await deriver(tx, mamie);
    });

    expect(await titresVus(moi)).toEqual(["Cadeau — anniversaire de Mamie"]);
    expect(await titresVus(conjoint)).toEqual(["Anniversaire de Mamie"]);
  });

  it("déplace les rappels de tous quand la date ou le nom changent", async () => {
    const mamie = await personne(nee(12, 3));

    for (const m of [moi, conjoint]) {
      await commeMembre(sql(), m.compte, tx =>
        choisirAnniversaire(tx, mamie, m === moi ? "cadeau" : "simple"),
      );
    }

    // The spouse corrects the date, then the name: the other member's
    // private reminder follows, without them seeing it.
    await commeMembre(sql(), conjoint.compte, async tx => {
      await modifierInfos(tx, mamie, nee(21, 4));
      await renommerFiche(tx, mamie, "Mamie Jo");
      await deriver(tx, mamie);
    });

    expect(await rappels(mamie)).toEqual([
      expect.objectContaining({
        titre: "Cadeau — anniversaire de Mamie Jo",
        recurrence: { kind: "annual", month: 4, day: 21 },
        archivee: false,
      }),
      expect.objectContaining({
        titre: "Anniversaire de Mamie Jo",
        recurrence: { kind: "annual", month: 4, day: 21 },
        archivee: false,
      }),
    ]);

    // A neighbour can do nothing, even by calling the function directly.
    await commeMembre(
      sql(),
      voisin.compte,
      tx => tx`select app.suivre_anniversaires(${mamie}, null, 'x', 'y')`,
    );
    expect(await rappels(mamie)).toEqual([
      expect.objectContaining({ archivee: false }),
      expect.objectContaining({ archivee: false }),
    ]);

    // The date removed: the reminders stop, the choices are forgotten.
    await commeMembre(sql(), moi.compte, tx => modifierInfos(tx, mamie, []));

    expect(await rappels(mamie)).toEqual([
      expect.objectContaining({ archivee: true }),
      expect.objectContaining({ archivee: true }),
    ]);
    expect(
      await commeMembre(sql(), conjoint.compte, tx =>
        lireAnniversaire(tx, mamie),
      ),
    ).toBeNull();
  });

  it("retire son rappel au membre qui ne voit plus la fiche", async () => {
    const mamie = await personne(nee(12, 3));

    for (const m of [moi, conjoint]) {
      await commeMembre(sql(), m.compte, tx =>
        choisirAnniversaire(tx, mamie, "cadeau"),
      );
    }

    // The author hides it from the spouse (a surprise), then renames it.
    await owner`
      update app.fiches set masque_pour = ${conjoint.id}
      where id = ${mamie}`;
    await commeMembre(sql(), moi.compte, async tx => {
      await renommerFiche(tx, mamie, "Surprise");
      await deriver(tx, mamie);
    });

    expect(await rappels(mamie)).toEqual([
      expect.objectContaining({
        compte: moi.compte,
        titre: "Cadeau — anniversaire de Surprise",
        archivee: false,
      }),
      expect.objectContaining({
        compte: conjoint.compte,
        titre: "Cadeau — anniversaire de Mamie",
        archivee: true,
      }),
    ]);
    expect(await titresVus(conjoint)).not.toContain(
      "Cadeau — anniversaire de Surprise",
    );
  });

  it("n'écrit qu'une récurrence annuelle, dans les rappels de la fiche", async () => {
    const mamie = await personne(nee(12, 3));

    await commeMembre(sql(), conjoint.compte, tx =>
      choisirAnniversaire(tx, mamie, "cadeau"),
    );
    await commeMembre(
      sql(),
      moi.compte,
      tx =>
        tx`select app.suivre_anniversaires(${mamie},
          ${tx.json({ kind: "bidon" })}, 'x', 'y')`,
    );

    expect(await rappels(mamie)).toEqual([
      expect.objectContaining({
        titre: "Cadeau — anniversaire de Mamie",
        recurrence: { kind: "annual", month: 3, day: 12 },
      }),
    ]);
  });

  it("refuse de lier un choix à une échéance qui n'est pas son rappel privé", async () => {
    const mamie = await personne(nee(12, 3));
    const commune = await commeMembre(sql(), moi.compte, tx =>
      creerEcheance(tx, {
        titre: "Fleurs",
        categorie: null,
        recurrence: { kind: "annual", month: 3, day: 12 },
        toleranceJours: 0,
        preavisJours: 1,
        tenue: "souple",
        importance: "memoire",
        rappels: [],
        notifier: null,
        ficheId: mamie,
        derniereFois: null,
      }),
    );

    await expect(
      commeMembre(
        sql(),
        moi.compte,
        tx => tx`
          insert into app.anniversaires (fiche_id, niveau, echeance_id)
          values (${mamie}, 'cadeau', ${commune})`,
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("règle ses délais pour soi, les rappels non retouchés suivent", async () => {
    const mamie = await personne(nee(12, 3));
    const papi = await commeMembre(sql(), moi.compte, async tx => {
      const id = await creerFiche(tx, {
        nature: "personne",
        titre: "Papi",
        categorie: null,
        attributs: nee(1, 6),
      });
      await choisirAnniversaire(tx, id, "cadeau");
      await choisirAnniversaire(tx, mamie, "cadeau");

      return id;
    });
    await commeMembre(sql(), conjoint.compte, tx =>
      choisirAnniversaire(tx, mamie, "cadeau"),
    );
    // Papi's, set by hand.
    await owner`
      update app.echeances set preavis_jours = 10
      where fiche_id = ${papi}`;

    await commeMembre(sql(), moi.compte, async tx => {
      expect(await lireReglagesAnniversaires(tx)).toEqual({
        cadeau: { preavisJours: 60, importance: "normal" },
        simple: { preavisJours: 1, importance: "memoire" },
      });
      await reglerAnniversaires(tx, {
        cadeau: { preavisJours: 21, importance: "important" },
        simple: { preavisJours: 0, importance: "memoire" },
      });
      expect((await lireReglagesAnniversaires(tx)).cadeau).toEqual({
        preavisJours: 21,
        importance: "important",
      });
      // A second time: the row exists, it is updated.
      await reglerAnniversaires(tx, {
        cadeau: { preavisJours: 28, importance: "important" },
        simple: { preavisJours: 0, importance: "memoire" },
      });
    });

    expect(await rappels(mamie)).toEqual([
      expect.objectContaining({
        compte: moi.compte,
        preavis_jours: 28,
        importance: "important",
      }),
      // The spouse's do not move.
      expect.objectContaining({
        compte: conjoint.compte,
        preavis_jours: 60,
        importance: "normal",
      }),
    ]);
    expect(await rappels(papi)).toEqual([
      expect.objectContaining({ preavis_jours: 10, importance: "normal" }),
    ]);
    expect(
      await commeMembre(sql(), conjoint.compte, lireReglagesAnniversaires),
    ).toEqual({
      cadeau: { preavisJours: 60, importance: "normal" },
      simple: { preavisJours: 1, importance: "memoire" },
    });

    // A new choice takes the settings of the moment.
    await commeMembre(sql(), moi.compte, tx =>
      choisirAnniversaire(tx, mamie, "simple"),
    );
    expect((await rappels(mamie))[0]).toEqual(
      expect.objectContaining({ preavis_jours: 0, importance: "memoire" }),
    );
  });
});

describe("un entretien à suivre (12/12/2026)", () => {
  const VIDANGE = {
    intitule: "Vidange",
    dureeKm: 15_000,
    dureeNombre: 1,
    dureeUnite: "year" as const,
    le: "2026-03-12",
    compteur: 48_200,
    tenue: null,
  };

  async function fiche(nature: string): Promise<string> {
    return commeMembre(sql(), moi.compte, async tx => {
      const [row] = await tx`
        insert into app.fiches (nature, titre)
        values (${nature}, 'Objet') returning id::text`;

      return row?.id as string;
    });
  }

  it("crée le consommable, son remplacement et le relevé, d'un coup", async () => {
    const ficheId = await fiche("vehicule");
    const id = await commeMembre(sql(), moi.compte, tx =>
      suivreEntretien(tx, { ...VIDANGE, ficheId }),
    );

    // Seen by the household's other member.
    const plan = await commeMembre(sql(), conjoint.compte, tx =>
      lirePlanEntretien(tx, ficheId),
    );

    expect(plan.consommables).toMatchObject([
      {
        id,
        intitule: "Vidange",
        dureeKm: 15_000,
        dureeTemps: { count: 1, unit: "year" },
        remplacements: [{ le: fromISO("2026-03-12"), compteur: 48_200 }],
      },
    ]);
    expect(plan.releves).toEqual([
      { le: fromISO("2026-03-12"), valeur: 48_200 },
    ]);
  });

  it("sans dernier remplacement, ne crée que le consommable", async () => {
    const ficheId = await fiche("equipement");
    await commeMembre(sql(), moi.compte, tx =>
      suivreEntretien(tx, {
        ...VIDANGE,
        ficheId,
        dureeKm: null,
        le: null,
        compteur: null,
      }),
    );
    const plan = await commeMembre(sql(), moi.compte, tx =>
      lirePlanEntretien(tx, ficheId),
    );

    expect(plan.consommables).toMatchObject([
      { intitule: "Vidange", dureeKm: null, remplacements: [] },
    ]);
    expect(plan.releves).toEqual([]);
  });

  it("⚠️ n'écrit rien sur une plante, une fiche archivée ou inconnue", async () => {
    const plante = await fiche("plante");
    const archivee = await fiche("vehicule");
    await owner`update app.fiches set archivee_le = now() where id = ${archivee}`;

    const refus = await commeMembre(sql(), moi.compte, tx =>
      Promise.all(
        [plante, archivee, "6f1c2c9e-5a5b-4e3e-9d3c-2b1f0a9e8d7c"].map(
          ficheId => suivreEntretien(tx, { ...VIDANGE, ficheId }),
        ),
      ),
    );

    expect(refus).toEqual([null, null, null]);
    expect(
      await owner`
        select 1 from app.consommables
        where fiche_id in (${plante}, ${archivee})`,
    ).toHaveLength(0);
  });
});

describe("migration 0021 : la 1re immatriculation (12/12/2026)", () => {
  it("⚠️ renomme la date des véhicules, sans rien toucher d'autre", async () => {
    const attributs = [
      { libelle: "Immatriculation", type: "texte", valeur: "AA-000-AA" },
      { libelle: "Mise en circulation", type: "date", valeur: "2019-04-02" },
      { libelle: "Couleur", type: "texte", valeur: "Bleue" },
    ];
    const [vehicule, plante] = await commeMembre(sql(), moi.compte, tx =>
      Promise.all(
        (["vehicule", "plante"] as const).map(async nature => {
          const [row] = await tx`
            insert into app.fiches (nature, titre, attributs)
            values (${nature}, 'Objet', ${tx.json(attributs)})
            returning id::text`;

          return row?.id as string;
        }),
      ),
    );

    await owner.unsafe(
      readFileSync("db/migrations/0021_premiere_immatriculation.sql", "utf8"),
    );
    const lus = await owner<{ id: string; attributs: unknown }[]>`
      select id::text, attributs from app.fiches
      where id in (${vehicule as string}, ${plante as string})`;

    expect(lus.find(l => l.id === vehicule)?.attributs).toEqual([
      attributs[0],
      { ...attributs[1], libelle: "1re immatriculation" },
      attributs[2],
    ]);
    expect(lus.find(l => l.id === plante)?.attributs).toEqual(attributs);
  });
});

describe("migration 0022 : le contrôle technique des véhicules (12/12/2026)", () => {
  it("⚠️ l'ajoute aux véhicules immatriculés qui n'en ont pas, une fois", async () => {
    const immatriculee = [
      { libelle: "1re immatriculation", type: "date", valeur: "2016-01-01" },
    ];
    const fiches = await commeMembre(sql(), moi.compte, tx =>
      Promise.all(
        [
          ["vehicule", "Immatriculée", immatriculee],
          ["vehicule", "Sans date", []],
          ["equipement", "Pas un véhicule", immatriculee],
        ].map(async ([nature, titre, attributs]) => {
          const [row] = await tx`
            insert into app.fiches (nature, titre, attributs)
            values (${nature as string}, ${titre as string},
              ${tx.json(attributs as postgres.JSONValue)})
            returning id::text`;

          return row?.id as string;
        }),
      ),
    );
    const migrer = () =>
      owner.unsafe(
        readFileSync("db/migrations/0022_controle_technique.sql", "utf8"),
      );

    await migrer();
    // Replayed, it does not add a second one.
    await migrer();
    const lues = await owner<
      { fiche: string; titre: string; recurrence: unknown; foyer: boolean }[]
    >`
      select e.fiche_id::text as fiche, e.titre, e.recurrence,
        e.foyer_id = f.foyer_id and e.cree_par = f.cree_par as foyer
      from app.echeances e join app.fiches f on f.id = e.fiche_id
      where e.fiche_id = any(${fiches}::uuid[])`;

    expect(lues).toEqual([
      {
        fiche: fiches[0],
        titre: "Contrôle technique — Immatriculée",
        recurrence: {
          kind: "sinceCompletion",
          after: { count: 2, unit: "year" },
          firstOn: "2020-01-01",
          source: "1re immatriculation",
        },
        foyer: true,
      },
    ]);

    // What it adds is what the application would have derived: nothing
    // moves when the fiche is derived again.
    await commeMembre(sql(), moi.compte, tx =>
      deriver(tx, fiches[0] as string),
    );

    expect(
      await owner`
        select recurrence from app.echeances
        where fiche_id = ${fiches[0] as string} and archivee_le is null`,
    ).toEqual([{ recurrence: lues[0]?.recurrence }]);
  });
});
