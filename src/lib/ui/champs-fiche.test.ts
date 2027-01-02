import { describe, expect, it } from "vitest";
import {
  CHAMPS_ANNIVERSAIRES,
  CHAMPS_PLANTATION,
  CHAMPS_SOINS,
  CHAMPS_TYPE,
  champsInfos,
} from "@/lib/ui/champs-fiche";

describe("the fiche forms' drafted fields", () => {
  it("covers a nature's own infos only", () => {
    const animal = Object.keys(champsInfos("animal"));

    expect(animal).toContain("espece");
    expect(animal).toContain("naissanceAnnee");
    expect(Object.keys(champsInfos("vehicule"))).not.toContain("espece");
    expect(Object.keys(champsInfos())).toEqual(expect.arrayContaining(animal));
  });

  it("covers each field of a plantation, a care and a type", () => {
    expect(Object.keys(CHAMPS_PLANTATION)).toContain("seuilMortChaleur");
    expect(Object.keys(CHAMPS_SOINS)).toContain("vaccinDernier");
    expect(Object.keys(CHAMPS_TYPE)).toEqual(["nature", "categorie"]);
  });

  it("covers both birthday levels", () => {
    expect(Object.keys(CHAMPS_ANNIVERSAIRES)).toEqual([
      "cadeauNombre",
      "cadeauUnite",
      "cadeauImportance",
      "simpleNombre",
      "simpleUnite",
      "simpleImportance",
    ]);
  });
});
