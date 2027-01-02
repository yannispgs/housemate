import { describe, expect, it } from "vitest";
import {
  type Controle,
  champSaisi,
  lireSaisie,
  presentes,
} from "@/lib/ui/saisie-formulaire";

const champs = {
  titre: champSaisi("Nom"),
  motif: champSaisi("Quand", { valeurs: ["once", "annual"] }),
  date: champSaisi("Date", { suggested: true }),
  case: champSaisi("Case"),
  facture: champSaisi("Facture"),
};

/** A form on screen, by field name. */
const ecran =
  (controles: Record<string, Partial<Controle>>) =>
  (nom: string): Controle | null =>
    controles[nom] ? { type: "text", value: "", ...controles[nom] } : null;

describe("champSaisi", () => {
  it("takes back a string, or a field which was not on screen", () => {
    expect(champs.titre.schema.safeParse("Four").success).toBe(true);
    expect(champs.titre.schema.safeParse(undefined).success).toBe(true);
    expect(champs.titre.schema.safeParse(3).success).toBe(false);
  });

  it("refuses a value the form no longer offers", () => {
    expect(champs.motif.schema.safeParse("annual").success).toBe(true);
    expect(champs.motif.schema.safeParse("jamais").success).toBe(false);
  });

  it("marks a value the form opens on by itself", () => {
    expect(champs.date.suggested).toBe(true);
    expect(champs.titre.suggested).toBeUndefined();
  });
});

describe("lireSaisie", () => {
  it("tells a field off screen from an empty one", () => {
    const saisie = lireSaisie(champs, ecran({ titre: { value: "" } }));

    expect(saisie.titre).toBe("");
    expect(saisie.date).toBeUndefined();
  });

  it("reads a box as ticked or not, whatever its value", () => {
    const coche = (checked?: boolean) =>
      lireSaisie(
        champs,
        ecran({ case: { type: "checkbox", value: "x", checked } }),
      ).case;

    expect(coche(true)).toBe("on");
    expect(coche(false)).toBe("");
    expect(coche(undefined)).toBe("");
  });

  it("⚠️ keeps that a file was chosen, never its name", () => {
    const fichier = (length: number, avant?: string) =>
      lireSaisie(
        champs,
        ecran({
          facture: {
            type: "file",
            value: "C:\\fakepath\\facture-dupont.pdf",
            files: { length },
          },
        }),
        { facture: avant },
      ).facture;

    expect(fichier(1)).toBe("on");
    expect(fichier(0)).toBe("");
    // Chosen before a reload: asked for until another one is.
    expect(fichier(0, "on")).toBe("on");
  });

  it("holds without a list of files", () => {
    const saisie = lireSaisie(
      champs,
      ecran({ facture: { type: "file", files: null } }),
    );

    expect(saisie.facture).toBe("");
  });

  it("reads only the declared names", () => {
    const saisie = lireSaisie(champs, ecran({ code: { value: "123456" } }));

    expect(Object.keys(saisie)).toEqual(Object.keys(champs));
  });
});

describe("presentes", () => {
  it("keeps the fields which were on screen", () => {
    expect(presentes({ titre: "Four", date: undefined, motif: "" })).toEqual({
      titre: "Four",
      motif: "",
    });
  });
});
