import { describe, expect, it } from "vitest";
import { INFOS } from "@/lib/data/infos";
import { RAPPELS_MAX } from "@/lib/data/saisie";
import {
  CHAMPS_ENTRETIEN,
  CHAMPS_FICHE,
  CHAMPS_GARANTIE,
  champsEcheance,
  FACTURE,
} from "@/lib/ui/champs-ajout";

describe("the add forms' drafted fields", () => {
  it("covers the warranty, its file included", () => {
    expect(Object.keys(CHAMPS_GARANTIE)).toContain(FACTURE);
    expect(CHAMPS_GARANTIE.dateAchat?.suggested).toBe(true);
  });

  it("covers every reminder an échéance may have", () => {
    const champs = champsEcheance(["f1"]);

    expect(champs[`rappel${RAPPELS_MAX - 1}Push`]).toBeDefined();
    expect(champs[`rappel${RAPPELS_MAX}Nombre`]).toBeUndefined();
  });

  it("refuses a fiche which is no longer offered", () => {
    const ficheId = champsEcheance(["f1"]).ficheId;

    expect(ficheId?.schema.safeParse("f1").success).toBe(true);
    expect(ficheId?.schema.safeParse("").success).toBe(true);
    expect(ficheId?.schema.safeParse("f2").success).toBe(false);
  });

  it("covers every basic info of every nature", () => {
    for (const { cle, type } of Object.values(INFOS).flat()) {
      const nom =
        type === "jour" || type === "naissance"
          ? `${cle}Annee`
          : type === "duree"
            ? `${cle}Nombre`
            : cle;

      expect(CHAMPS_FICHE[nom], nom).toBeDefined();
    }
  });

  it("covers a maintenance's fields", () => {
    expect(Object.keys(CHAMPS_ENTRETIEN)).toEqual([
      "ficheId",
      "intitule",
      "dureeKm",
      "dureeNombre",
      "dureeUnite",
      "le",
      "compteur",
      "tenue",
    ]);
  });
});
