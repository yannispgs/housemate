import { describe, expect, it } from "vitest";
import {
  appelleUnRappel,
  INTERVALLE_PAR_DEFAUT,
  joursEntre,
  libellePlage,
  masqueDePeriode,
  moisArroses,
  moisDePeriode,
  type PeriodeArrosage,
  periodesDeMois,
  plagesDeMois,
  problemeDePeriodes,
  rythme,
  touteLAnnee,
} from "@/lib/domain/arrosage";
import { fromISO } from "@/lib/domain/plain-date";
import { nextOccurrence } from "@/lib/domain/recurrence";

const mai: PeriodeArrosage = {
  du: 5,
  au: 10,
  volume: "copieux",
  every: { count: 3, unit: "day" },
};
const hiver: PeriodeArrosage = {
  du: 11,
  au: 4,
  volume: "leger",
  every: { count: 3, unit: "week" },
};

describe("intervalle", () => {
  it("compte les semaines en jours", () => {
    expect(joursEntre({ count: 3, unit: "week" })).toBe(21);
    expect(joursEntre({ count: 3, unit: "day" })).toBe(3);
  });

  it("⚠️ n'appelle un rappel qu'à partir de 14 jours", () => {
    const avec = (count: number, unit: "day" | "week") =>
      appelleUnRappel({ ...mai, every: { count, unit } });

    expect(avec(13, "day")).toBe(false);
    expect(avec(14, "day")).toBe(true);
    expect(avec(2, "week")).toBe(true);
    expect(avec(1, "week")).toBe(false);
  });

  it.each([
    [{ count: 1, unit: "day" }, "chaque jour"],
    [{ count: 1, unit: "week" }, "chaque semaine"],
    [{ count: 3, unit: "day" }, "tous les 3 jours"],
    [{ count: 3, unit: "week" }, "toutes les 3 semaines"],
  ] as const)("%o se dit « %s »", (every, texte) => {
    expect(rythme(every)).toBe(texte);
  });
});

describe("mois d'une période", () => {
  it("passe le nouvel an", () => {
    expect(moisDePeriode(hiver)).toEqual([11, 12, 1, 2, 3, 4]);
    expect(moisDePeriode({ du: 3, au: 3 })).toEqual([3]);
  });

  it("fait un masque des mêmes mois", () => {
    expect(masqueDePeriode(hiver)[0]).toBe(true);
    expect(masqueDePeriode(hiver)[4]).toBe(false);
  });

  it("sait quand une période couvre toute l'année", () => {
    expect(touteLAnnee({ du: 1, au: 12 })).toBe(true);
    expect(touteLAnnee({ du: 6, au: 5 })).toBe(true);
    expect(touteLAnnee(mai)).toBe(false);
  });

  it("se dit en toutes lettres", () => {
    expect(libellePlage(mai)).toBe("Mai → octobre");
    expect(libellePlage({ du: 7, au: 7 })).toBe("En juillet");
  });
});

describe("plagesDeMois", () => {
  it("regroupe les mois de même valeur, passage d'année compris", () => {
    const mois = [1, 1, null, null, null, null, null, null, null, null, 1, 1];

    expect(plagesDeMois(mois)).toEqual([
      { du: 3, au: 10, valeur: null },
      { du: 11, au: 2, valeur: 1 },
    ]);
  });

  it("rend une seule plage quand les douze mois sont pareils", () => {
    expect(plagesDeMois(Array(12).fill("a"))).toEqual([
      { du: 1, au: 12, valeur: "a" },
    ]);
  });
});

describe("grille de douze mois", () => {
  it("lit et réécrit des périodes sans les changer", () => {
    const periodes = [mai, hiver];
    const mois = moisArroses(periodes);

    expect(mois).toEqual([
      "leger",
      "leger",
      "leger",
      "leger",
      "copieux",
      "copieux",
      "copieux",
      "copieux",
      "copieux",
      "copieux",
      "leger",
      "leger",
    ]);
    expect(
      periodesDeMois(
        mois,
        (du, volume) =>
          periodes.find(p => p.du === du && p.volume === volume)?.every,
      ).sort((a, b) => a.du - b.du),
    ).toEqual([mai, hiver].sort((a, b) => a.du - b.du));
  });

  it("laisse sans volume les mois qu'aucune période ne couvre", () => {
    expect(moisArroses([mai])).toEqual([
      null,
      null,
      null,
      null,
      "copieux",
      "copieux",
      "copieux",
      "copieux",
      "copieux",
      "copieux",
      null,
      null,
    ]);
  });

  it("propose l'intervalle de départ d'une période nouvelle", () => {
    const mois = [null, null, "leger", "leger", ...Array(8).fill(null)];

    expect(periodesDeMois(mois, () => undefined)).toEqual([
      { du: 3, au: 4, volume: "leger", every: INTERVALLE_PAR_DEFAUT.leger },
    ]);
  });

  it("ne rend rien quand aucun mois n'est arrosé", () => {
    expect(periodesDeMois(Array(12).fill(null), () => undefined)).toEqual([]);
  });
});

describe("problemeDePeriodes", () => {
  it("accepte des périodes qui ne se chevauchent pas", () => {
    expect(problemeDePeriodes([mai, hiver])).toBeNull();
    expect(problemeDePeriodes([])).toBeNull();
  });

  it.each([
    [{ ...mai, every: { count: 0, unit: "day" } }],
    [{ ...mai, every: { count: 1.5, unit: "day" } }],
    [{ ...mai, every: { count: Number.NaN, unit: "week" } }],
  ] as const)("refuse un intervalle qui n'est pas un entier ≥ 1", periode => {
    expect(problemeDePeriodes([periode])).toBe(
      "Un intervalle d'arrosage est un nombre entier, 1 au moins.",
    );
  });

  it("refuse un mois qui n'existe pas", () => {
    expect(problemeDePeriodes([{ ...mai, du: 13 as never }])).toBe(
      "Un mois d'arrosage est compris entre 1 et 12.",
    );
    expect(problemeDePeriodes([{ ...mai, au: 0 as never }])).toBe(
      "Un mois d'arrosage est compris entre 1 et 12.",
    );
  });

  it("refuse plus d'un an entre deux arrosages", () => {
    expect(
      problemeDePeriodes([{ ...mai, every: { count: 60, unit: "week" } }]),
    ).toBe("Un intervalle d'arrosage ne dépasse pas un an.");
  });

  it("⚠️ refuse un mois pris par deux périodes", () => {
    expect(problemeDePeriodes([mai, { ...hiver, au: 5 }])).toBe(
      "Mai est dans deux périodes d'arrosage.",
    );
  });
});

describe("la récurrence d'une période (saison de 3 semaines)", () => {
  it("retombe aux mêmes dates d'une année sur l'autre", () => {
    const recurrence = {
      kind: "seasonal",
      every: { count: 3, unit: "week" },
      season: masqueDePeriode(mai),
      startDay: 1,
    } as const;

    expect(nextOccurrence(recurrence, { from: fromISO("2026-05-02") })).toEqual(
      fromISO("2026-05-22"),
    );
    // Hors saison : la saison suivante recommence le 1er mai.
    expect(nextOccurrence(recurrence, { from: fromISO("2026-11-15") })).toEqual(
      fromISO("2027-05-01"),
    );
  });
});
