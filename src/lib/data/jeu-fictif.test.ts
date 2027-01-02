import { describe, expect, it } from "vitest";
import { jeuFictif } from "@/lib/data/jeu-fictif";
import { parseRecurrence } from "@/lib/data/recurrence-json";
import { especeDe } from "@/lib/data/soins";
import { fromISO } from "@/lib/domain/plain-date";

describe("jeuFictif — le foyer fictif des previews", () => {
  // Any day must give valid data: end of month, 29 February, New Year's Eve.
  it.each(["2026-10-15", "2027-01-31", "2028-02-29", "2026-12-31"])(
    "se construit le %s",
    jour => {
      const jeu = jeuFictif(fromISO(jour));
      const echeances = [
        ...jeu.fiches.flatMap(f => f.echeances),
        ...jeu.garanties.map(g => g.garantie.echeance),
        ...jeu.echeances,
      ];

      expect(jeu.fiches.length + jeu.garanties.length).toBe(16);
      expect(echeances).toHaveLength(20);
      // Each recurrence reads back, as in the database.
      for (const e of echeances) {
        expect(parseRecurrence(e.recurrence)).not.toBeNull();
      }
    },
  );

  it("date tout à partir du jour de remplissage", () => {
    const jeu = jeuFictif(fromISO("2026-10-15"));
    const controle = jeu.fiches
      .flatMap(f => f.echeances)
      .find(e => e.titre === "Contrôle technique");

    expect(controle?.recurrence).toEqual({ kind: "once", on: "2026-11-29" });
    expect(
      jeu.echeances.find(e => e.titre === "Changer les draps"),
    ).toMatchObject({ derniereFois: "2026-10-05" });
  });

  it("compte deux lapins, leurs soins communs dus le même jour", () => {
    const jeu = jeuFictif(fromISO("2026-10-15"));
    const lapins = jeu.fiches.filter(f => f.fiche.nature === "animal");

    expect(lapins.map(l => especeDe(l.fiche.attributs))).toEqual([
      "Lapin",
      "Lapin",
    ]);
    expect(lapins.map(l => l.soins.map(s => s.cle))).toEqual([
      ["vaccin", "griffes", "vermifuge"],
      ["vaccin", "griffes"],
    ]);
    expect(lapins[0]?.soins.slice(0, 2)).toEqual(lapins[1]?.soins);
  });

  it("⚠️ ne contient aucune vraie donnée : que des titres neutres", () => {
    const textes = (v: unknown): string[] => {
      if (typeof v === "string") {
        return [v];
      }

      return typeof v === "object" && v !== null
        ? Object.values(v).flatMap(textes)
        : [];
    };

    // No e-mail address, no postcode in any text of the data.
    for (const texte of textes(jeuFictif(fromISO("2026-10-15")))) {
      expect(texte).not.toMatch(/@|\b\d{5}\b/);
    }
  });
});
