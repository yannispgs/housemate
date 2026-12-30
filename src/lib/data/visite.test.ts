import { describe, expect, it, vi } from "vitest";
import * as store from "@/lib/data/store";
import type { EcheanceRow } from "@/lib/data/views";
import { enregistrerVisite, soinsProposables } from "@/lib/data/visite";
import { fromISO } from "@/lib/domain/plain-date";

const d = fromISO;
const TODAY = d("2026-12-14");

const vaccin = (champs: Partial<EcheanceRow> = {}): EcheanceRow => ({
  id: "vaccin",
  titre: "Vaccin",
  categorie: null,
  recurrence: {
    kind: "sinceCompletion",
    after: { count: 1, unit: "year" },
    firstOn: d("2027-03-01"),
  },
  toleranceJours: 0,
  preavisJours: 14,
  tenue: "souple",
  importance: "normal",
  ficheId: "rex",
  ficheTitre: "Rex",
  destinataire: "Foyer",
  pourMoi: true,
  creeLe: d("2026-01-01"),
  completions: [],
  rappels: [],
  notifier: null,
  soin: "vaccin",
  ...champs,
});

const proposer = (
  row: EcheanceRow,
  soins: readonly string[] = ["vaccin"],
  echeances: readonly string[] = [],
) => soinsProposables([row], { soins, echeances }, TODAY);

describe("soinsProposables", () => {
  it("propose un soin même loin de sa date, avec de quoi annoncer le prochain", () => {
    expect(proposer(vaccin())).toEqual([
      {
        echeanceId: "vaccin",
        nom: "Vaccin",
        limite: "2027-03-01",
        every: { count: 1, unit: "year" },
        dernier: null,
        soin: true,
      },
    ]);
    expect(
      proposer(
        vaccin({
          completions: [
            { occurrence: d("2026-03-01"), faiteLe: d("2026-03-10") },
          ],
        }),
      ),
    ).toMatchObject([{ limite: "2027-03-10", dernier: "2026-03-10" }]);
  });

  it("⚠️ propose aussi une échéance saisie à la main, sous son titre", () => {
    const main = (champs: Partial<EcheanceRow>) =>
      proposer(
        vaccin({ id: "main", titre: "Détartrage", soin: undefined, ...champs }),
        [],
        ["main"],
      );
    const propose = {
      echeanceId: "main",
      nom: "Détartrage",
      limite: "2027-03-01",
      dernier: null,
      soin: false,
    };

    // Counted from the last time: the next one can be announced.
    expect(main({})).toEqual([
      { ...propose, every: { count: 1, unit: "year" } },
    ]);
    // Only once: there is no next one.
    expect(main({ recurrence: { kind: "once", on: d("2027-03-01") } })).toEqual(
      [{ ...propose, every: null }],
    );
  });

  it("⚠️ n'avance pas une série à dates fixes : son prochain rappel se perdrait", () => {
    const serie = (champs: Partial<EcheanceRow>) =>
      proposer(
        vaccin({ id: "main", titre: "Rage", soin: undefined, ...champs }),
        [],
        ["main"],
      ).map(s => [s.limite, s.every]);
    const annuelle = { kind: "annual", month: 12, day: 20 } as const;

    // Announced, or due: this is the one the visit deals with.
    expect(serie({ recurrence: annuelle })).toEqual([["2026-12-20", null]]);
    // Already done: the next one, a year away, is not offered.
    expect(
      serie({
        recurrence: annuelle,
        completions: [
          { occurrence: d("2026-12-20"), faiteLe: d("2026-12-13") },
        ],
      }),
    ).toEqual([]);
    expect(serie({ recurrence: { kind: "annual", month: 3, day: 1 } })).toEqual(
      [],
    );
  });

  it("met les soins suivis avant les autres échéances", () => {
    const rows = [
      vaccin({ id: "main", titre: "Détartrage", soin: undefined }),
      vaccin(),
    ];

    expect(
      soinsProposables(
        rows,
        { soins: ["vaccin"], echeances: ["main"] },
        TODAY,
      ).map(s => s.nom),
    ).toEqual(["Vaccin", "Détartrage"]);
  });

  it("⚠️ écarte ce qui n'est pas ouvert sur la fiche, ou n'a pas de date", () => {
    expect(proposer(vaccin(), [])).toEqual([]);
    expect(proposer(vaccin({ recurrence: null }))).toEqual([]);
    expect(
      proposer(
        vaccin({
          recurrence: { kind: "once", on: d("2026-12-01") },
          completions: [
            { occurrence: d("2026-12-01"), faiteLe: d("2026-12-01") },
          ],
        }),
      ),
    ).toEqual([]);
  });
});

describe("enregistrerVisite", () => {
  it("⚠️ refuse une visite si la fiche est archivée entre-temps", async () => {
    vi.spyOn(store, "retenirFiche").mockResolvedValue();
    vi.spyOn(store, "lireFiche").mockResolvedValue({
      nature: "animal",
      archiveeLe: null,
    } as Awaited<ReturnType<typeof store.lireFiche>>);
    vi.spyOn(store, "lireCarnet").mockResolvedValue({
      soins: [],
      echeances: [],
    } as unknown as Awaited<ReturnType<typeof store.lireCarnet>>);
    vi.spyOn(store, "listerEcheances").mockResolvedValue([]);
    vi.spyOn(store, "noterIntervention").mockResolvedValue(null);

    expect(
      await enregistrerVisite(
        {} as store.Tx,
        {
          ficheId: "f",
          le: "2026-12-14",
          motif: "Contrôle",
          soins: [],
          cout: null,
          note: null,
        },
        fromISO("2026-12-14"),
      ),
    ).toEqual({
      ok: false,
      erreur: "Une visite se note sur la fiche active d'un animal.",
    });
    vi.restoreAllMocks();
  });
});
