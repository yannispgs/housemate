import { describe, expect, it } from "vitest";
import { lire, peseeSaisie, peseeValide } from "@/lib/data/saisie";
import { fromISO } from "@/lib/domain/plain-date";

const FICHE = "6f1c2c9e-5a5b-4e3e-9d3c-2b1f0a9e8d7c";

const pesee = (poids: unknown, le = "2026-12-26") =>
  lire(peseeSaisie, { ficheId: FICHE, le, poids });

describe("pesée", () => {
  it("lit des kilos, à la virgule ou au point, en grammes entiers", () => {
    for (const [poids, grammes] of [
      ["2,35", 2350],
      ["2.35", 2350],
      [" 35 ", 35_000],
      // 1.005 * 1000 is not exact in floating point.
      ["1,005", 1005],
      ["0,001", 1],
      ["200", 200_000],
    ] as const) {
      expect(pesee(poids)).toEqual({
        ok: true,
        valeur: { ficheId: FICHE, le: "2026-12-26", poids: grammes },
      });
    }
  });

  it("refuse ce qui n'est pas un poids plausible", () => {
    const zero = "Un poids supérieur à zéro est attendu.";
    const texte = "Un poids en kilos est attendu.";

    for (const [poids, message] of [
      ["", zero],
      ["0", zero],
      ["-2", zero],
      ["0,0004", zero],
      ["200,001", "200 kg au plus."],
      ["lourd", texte],
      ["1.234,5", texte],
      [undefined, texte],
    ] as const) {
      expect(pesee(poids)).toEqual({ ok: false, erreurs: { poids: message } });
    }
  });

  it("refuse une date invalide ou future", () => {
    const today = fromISO("2026-12-26");
    const saisie = { ficheId: FICHE, poids: 2350 };

    expect(pesee("2", "")).toEqual({
      ok: false,
      erreurs: { le: "Date invalide." },
    });
    expect(peseeValide({ ...saisie, le: "2026-12-26" }, today)).toBe(true);
    expect(peseeValide({ ...saisie, le: "2026-12-27" }, today)).toBe(false);
  });
});
