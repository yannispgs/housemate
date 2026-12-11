import { describe, expect, it } from "vitest";
import {
  auDemiDegre,
  bornes,
  completer,
  coteDe,
  demiDegreSuivant,
  dernier,
  echelleDe,
  estMort,
  finPremier,
  graduations,
  manquant,
  PLAFOND,
  PLANCHER,
  placer,
  plusProche,
  position,
  pousser,
  premier,
  renseigne,
  renseigner,
  retirer,
  type Seuils,
  seuilsDe,
  temperatureA,
  zones,
} from "./frise-seuils";

const VIDE: Seuils = {
  mortFroid: null,
  degatsFroid: null,
  degatsChaleur: null,
  mortChaleur: null,
};
const CITRONNIER: Seuils = {
  mortFroid: -7,
  degatsFroid: -3,
  degatsChaleur: 38,
  mortChaleur: 45,
};
const TROPICALE: Seuils = {
  mortFroid: 2,
  degatsFroid: 8,
  degatsChaleur: 32,
  mortChaleur: 38,
};
const GEL_SEUL: Seuils = {
  ...CITRONNIER,
  degatsChaleur: null,
  mortChaleur: null,
};
const CHALEUR_SEULE: Seuils = {
  ...CITRONNIER,
  mortFroid: null,
  degatsFroid: null,
};

describe("echelleDe", () => {
  it("coupe la frise quand gel et chaleur sont à plus de 50 °C", () => {
    expect(echelleDe(CITRONNIER)).toEqual([
      { de: -15, a: 5 },
      { de: 30, a: 50 },
    ]);
    expect(
      echelleDe({
        mortFroid: -30,
        degatsFroid: -20,
        degatsChaleur: 35,
        mortChaleur: 42,
      }),
    ).toEqual([
      { de: -35, a: -15 },
      { de: 30, a: 50 },
    ]);
  });

  it("la garde entière sinon, ou quand les deux côtés se touchent", () => {
    expect(echelleDe(TROPICALE)).toEqual([{ de: -5, a: 45 }]);
    expect(
      echelleDe({
        mortFroid: -40,
        degatsFroid: 20,
        degatsChaleur: 22,
        mortChaleur: 55,
      }),
    ).toEqual([{ de: -45, a: 60 }]);
  });

  it("s'arrête aux bornes physiques", () => {
    expect(echelleDe({ ...VIDE, mortFroid: -44, degatsFroid: -40 })[0].de).toBe(
      PLANCHER,
    );
    expect(
      dernier(echelleDe({ ...VIDE, degatsChaleur: 50, mortChaleur: 58 })).a,
    ).toBe(PLAFOND);
  });

  it("donne sa moitié à un côté non renseigné", () => {
    expect(echelleDe(GEL_SEUL)).toEqual([
      { de: -15, a: 5 },
      { de: 30, a: 50 },
    ]);
    expect(echelleDe({ ...VIDE, degatsFroid: 30 })).toEqual([
      { de: 25, a: 35 },
      { de: 40, a: 60 },
    ]);
    expect(echelleDe(CHALEUR_SEULE)).toEqual([
      { de: -15, a: 5 },
      { de: 30, a: 50 },
    ]);
    expect(echelleDe({ ...VIDE, degatsChaleur: 5 })).toEqual([
      { de: -25, a: -5 },
      { de: 0, a: 10 },
    ]);
    expect(echelleDe(VIDE)).toEqual([
      { de: -15, a: 5 },
      { de: 30, a: 50 },
    ]);
  });

  it("prend un seuil de mort seul pour le bord de son côté", () => {
    expect(echelleDe({ ...VIDE, mortFroid: -7 })[0]).toEqual({
      de: -15,
      a: 0,
    });
  });
});

describe("position et temperatureA", () => {
  const coupee = echelleDe(CITRONNIER);
  const entiere = echelleDe(TROPICALE);

  it("place les températures, la coupure au milieu", () => {
    expect(finPremier(coupee)).toBe(47.5);
    expect(position(coupee, -15)).toBe(0);
    expect(position(coupee, 5)).toBe(47.5);
    expect(position(coupee, 10)).toBe(50);
    expect(position(coupee, 30)).toBe(52.5);
    expect(position(coupee, 50)).toBe(100);

    expect(position(coupee, -50)).toBe(0);
    expect(position(coupee, 60)).toBe(100);
  });

  it("garde une frise entière d'un bout à l'autre", () => {
    expect(finPremier(entiere)).toBe(100);
    expect(position(entiere, -5)).toBe(0);
    expect(position(entiere, 20)).toBe(50);
    expect(position(entiere, 50)).toBe(100);
  });

  it("relit la température sous le doigt, collée au bord de la coupure", () => {
    expect(temperatureA(coupee, -5)).toBe(-15);
    expect(temperatureA(coupee, 0)).toBe(-15);
    expect(temperatureA(coupee, 47.5)).toBe(5);
    expect(temperatureA(coupee, 49)).toBe(5);
    expect(temperatureA(coupee, 51)).toBe(30);
    expect(temperatureA(coupee, 100)).toBe(50);
    expect(temperatureA(entiere, 50)).toBe(20);
  });
});

describe("graduations", () => {
  it("tous les 5 °C sur un tronçon court, sans rien contre la coupure", () => {
    expect(graduations(echelleDe(CITRONNIER))).toEqual([
      -15, -10, -5, 0, 35, 40, 45, 50,
    ]);
  });

  it("tous les 10 °C sur une longue frise entière", () => {
    expect(graduations(echelleDe(TROPICALE))).toEqual([0, 10, 20, 30, 40]);
  });
});

describe("zones", () => {
  it("mort, dégâts, supporte, dégâts, mort", () => {
    expect(zones(CITRONNIER, echelleDe(CITRONNIER))).toEqual([
      { de: PLANCHER, a: -7, sorte: "mort" },
      { de: -7, a: -3, sorte: "degats-froid" },
      { de: -3, a: 38, sorte: "supporte" },
      { de: 38, a: 45, sorte: "degats-chaleur" },
      { de: 45, a: PLAFOND, sorte: "mort" },
    ]);
  });

  it("grise un côté non renseigné ; le vert va jusqu'à lui", () => {
    expect(zones(GEL_SEUL, echelleDe(GEL_SEUL))).toEqual([
      { de: PLANCHER, a: -7, sorte: "mort" },
      { de: -7, a: -3, sorte: "degats-froid" },
      { de: -3, a: 30, sorte: "supporte" },
      { de: 30, a: PLAFOND, sorte: "inconnu" },
    ]);
    expect(zones(CHALEUR_SEULE, echelleDe(CHALEUR_SEULE))).toEqual([
      { de: PLANCHER, a: 5, sorte: "inconnu" },
      { de: 5, a: 38, sorte: "supporte" },
      { de: 38, a: 45, sorte: "degats-chaleur" },
      { de: 45, a: PLAFOND, sorte: "mort" },
    ]);
    expect(zones(VIDE, echelleDe(VIDE))).toEqual([
      { de: PLANCHER, a: PLAFOND, sorte: "inconnu" },
    ]);
  });

  it("sans seuil de mort, les dégâts vont jusqu'au bout", () => {
    const s = { ...VIDE, degatsFroid: -3, degatsChaleur: 38 };

    expect(zones(s, echelleDe(s))).toEqual([
      { de: PLANCHER, a: -3, sorte: "degats-froid" },
      { de: -3, a: 38, sorte: "supporte" },
      { de: 38, a: PLAFOND, sorte: "degats-chaleur" },
    ]);
  });
});

describe("completer, renseigner, retirer", () => {
  it("propose le seuil qui manque à quelques degrés de l'autre", () => {
    const moitie = { ...VIDE, degatsFroid: -3, mortChaleur: 45 };

    expect(completer(moitie, "froid")).toEqual({ ...moitie, mortFroid: -7 });
    expect(completer(moitie, "chaleur")).toEqual({
      ...moitie,
      degatsChaleur: 40,
    });
    expect(completer({ ...VIDE, mortFroid: -8 }, "froid")).toMatchObject({
      degatsFroid: -4,
    });
    expect(completer({ ...VIDE, degatsChaleur: 38 }, "chaleur")).toMatchObject({
      mortChaleur: 43,
    });
    expect(completer(VIDE, "froid")).toEqual(VIDE);
    expect(completer(VIDE, "chaleur")).toEqual(VIDE);
    expect(completer(CITRONNIER, "froid")).toEqual(CITRONNIER);
  });

  it("nomme le seuil qui manque à un côté à moitié renseigné", () => {
    const moitie = { ...VIDE, degatsFroid: -3, mortChaleur: 45 };

    expect(manquant(moitie, "froid")).toBe("mortFroid");
    expect(manquant(moitie, "chaleur")).toBe("degatsChaleur");
    expect(manquant({ ...VIDE, mortFroid: -8 }, "froid")).toBe("degatsFroid");
    expect(manquant({ ...VIDE, degatsChaleur: 38 }, "chaleur")).toBe(
      "mortChaleur",
    );
    expect(manquant(VIDE, "froid")).toBeNull();
    expect(manquant(CITRONNIER, "chaleur")).toBeNull();
  });

  it("renseigne un côté avec des valeurs de départ, du bon côté de l'autre", () => {
    expect(renseigner(VIDE, "froid")).toEqual({
      ...VIDE,
      degatsFroid: 0,
      mortFroid: -5,
    });
    expect(renseigner({ ...VIDE, degatsChaleur: 3 }, "froid")).toMatchObject({
      degatsFroid: -2,
      mortFroid: -7,
    });
    expect(renseigner(VIDE, "chaleur")).toEqual({
      ...VIDE,
      degatsChaleur: 35,
      mortChaleur: 42,
    });
    expect(renseigner({ ...VIDE, degatsFroid: 33 }, "chaleur")).toMatchObject({
      degatsChaleur: 38,
      mortChaleur: 45,
    });
  });

  it("retire les deux seuils d'un côté", () => {
    expect(retirer(CITRONNIER, "froid")).toEqual(CHALEUR_SEULE);
    expect(retirer(CITRONNIER, "chaleur")).toEqual(GEL_SEUL);
    expect(renseigne(CHALEUR_SEULE, "froid")).toBe(false);
    expect(renseigne(CHALEUR_SEULE, "chaleur")).toBe(true);
    expect(renseigne({ ...VIDE, mortFroid: -5 }, "froid")).toBe(true);
    expect(renseigne({ ...VIDE, mortChaleur: 45 }, "chaleur")).toBe(true);
  });
});

describe("bornes", () => {
  it("tient une barre entre ses voisines et dans son tronçon", () => {
    const e = echelleDe(CITRONNIER);

    expect(bornes(CITRONNIER, "degatsFroid", e)).toEqual({
      bas: -6.5,
      haut: premier(e).a,
    });
    expect(bornes(CITRONNIER, "mortFroid", e)).toEqual({
      bas: premier(e).de,
      haut: -3.5,
    });
  });
});

describe("placer", () => {
  const e = echelleDe(CITRONNIER);

  it("garde l'ordre, à un demi-degré des voisines", () => {
    expect(placer(CITRONNIER, "degatsFroid", -20, e).degatsFroid).toBe(-6.5);
    expect(placer(CITRONNIER, "mortChaleur", 37, e).mortChaleur).toBe(38.5);
  });

  it("reste dans son tronçon", () => {
    expect(placer(CITRONNIER, "degatsFroid", 10, e).degatsFroid).toBe(5);
    expect(placer(CITRONNIER, "mortFroid", -30, e).mortFroid).toBe(-15);
    expect(placer(CITRONNIER, "degatsChaleur", 20, e).degatsChaleur).toBe(30);
    expect(placer(CITRONNIER, "mortChaleur", 100, e).mortChaleur).toBe(50);
  });

  it("ignore les seuils absents", () => {
    const large = [{ de: PLANCHER, a: PLAFOND }] as const;

    expect(placer(GEL_SEUL, "degatsFroid", 50, large).degatsFroid).toBe(50);
  });
});

describe("le pas d'une barre", () => {
  it("au doigt, au demi-degré le plus proche", () => {
    expect(auDemiDegre(-2.3)).toBe(-2.5);
    expect(auDemiDegre(-2.2)).toBe(-2);
  });

  it("aux flèches, au demi-degré suivant", () => {
    expect(demiDegreSuivant(-2.3, 1)).toBe(-2);
    expect(demiDegreSuivant(-2.3, -1)).toBe(-2.5);
    expect(demiDegreSuivant(-2, 1)).toBe(-1.5);
    expect(demiDegreSuivant(-2, -1)).toBe(-2.5);
  });
});

describe("pousser", () => {
  it("élargit le bord tenu d'un degré, jusqu'aux bornes physiques", () => {
    const coupee = echelleDe(CITRONNIER);
    const entiere = echelleDe(TROPICALE);

    expect(pousser(coupee, -1)).toEqual([
      { de: -16, a: 5 },
      { de: 30, a: 50 },
    ]);
    expect(pousser(coupee, 1)).toEqual([
      { de: -15, a: 5 },
      { de: 30, a: 51 },
    ]);
    expect(pousser(entiere, -1)).toEqual([{ de: -6, a: 45 }]);
    expect(pousser(entiere, 1)).toEqual([{ de: -5, a: 46 }]);

    const bornee = [{ de: PLANCHER, a: PLAFOND }] as const;

    expect(pousser(bornee, -1)).toEqual(bornee);
    expect(pousser(bornee, 1)).toEqual(bornee);
  });
});

describe("plusProche", () => {
  const e = echelleDe(CITRONNIER);

  it("attrape la barre la plus proche du doigt", () => {
    expect(plusProche(CITRONNIER, e, 0)).toBe("mortFroid");
    expect(plusProche(CITRONNIER, e, position(e, -3))).toBe("degatsFroid");
    expect(plusProche(CITRONNIER, e, 100)).toBe("mortChaleur");
    expect(plusProche(CHALEUR_SEULE, e, 0)).toBe("degatsChaleur");
  });

  it("rien sans aucun seuil", () => {
    expect(plusProche(VIDE, e, 50)).toBeNull();
  });

  it("rien si le doigt est loin de toute barre", () => {
    const pres = position(e, -3);

    expect(plusProche(CITRONNIER, e, pres + 2, 3)).toBe("degatsFroid");
    expect(plusProche(CITRONNIER, e, 50, 3)).toBeNull();
  });
});

describe("petits utilitaires", () => {
  it("dit le côté et la gravité d'un seuil", () => {
    expect(estMort("mortFroid")).toBe(true);
    expect(estMort("degatsChaleur")).toBe(false);
    expect(coteDe("degatsFroid")).toBe("froid");
    expect(coteDe("mortChaleur")).toBe("chaleur");
  });

  it("donne le premier et le dernier tronçon", () => {
    const entiere = echelleDe(TROPICALE);

    expect(premier(entiere)).toBe(dernier(entiere));
  });

  it("relit les seuils d'une plante dans l'ordre de la frise", () => {
    expect(
      seuilsDe({
        seuilDegats: -3,
        seuilMort: -7,
        seuilDegatsChaleur: 38,
        seuilMortChaleur: 45,
      }),
    ).toEqual(CITRONNIER);
  });
});
