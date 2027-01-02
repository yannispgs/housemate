import { describe, expect, it, vi } from "vitest";
import { registreHauteurs } from "./hauteurs-bandeau";

describe("registreHauteurs", () => {
  it("writes the tallest banner, and nothing once none is left", () => {
    const ecrire = vi.fn();
    const registre = registreHauteurs(ecrire);
    const page = {};
    const modale = {};

    registre.poser(page, 96);
    // A modal not shown yet has no height: the page's one still counts.
    registre.poser(modale, 0);
    expect(ecrire).toHaveBeenLastCalledWith(96);

    registre.poser(modale, 120);
    expect(ecrire).toHaveBeenLastCalledWith(120);

    registre.poser(modale, 100);
    expect(ecrire).toHaveBeenLastCalledWith(100);

    registre.retirer(modale);
    expect(ecrire).toHaveBeenLastCalledWith(96);

    registre.retirer(page);
    expect(ecrire).toHaveBeenLastCalledWith(null);
  });
});
