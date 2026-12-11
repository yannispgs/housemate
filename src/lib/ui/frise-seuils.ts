/**
 * La frise des températures tolérées d'une plante (décision du 11/12/2026) :
 * ses quatre seuils sur une seule barre, gel à gauche, chaleur à droite.
 * Logique pure — l'échelle, la coupure, le placement et les bornes des
 * barres —, le composant ne fait que dessiner.
 *
 * Quand le gel et la chaleur sont loin l'un de l'autre, la barre se coupe
 * au milieu du vert (« // ») : chaque côté garde assez de largeur pour être
 * lu et réglé au doigt. La même échelle vaut des deux côtés.
 */
import type { SeuilsPlante } from "@/lib/data/plantes";

/** Les quatre seuils, en °C ; `null` = non renseigné. */
export interface Seuils {
  readonly mortFroid: number | null;
  readonly degatsFroid: number | null;
  readonly degatsChaleur: number | null;
  readonly mortChaleur: number | null;
}

/** Le nom d'un des quatre seuils. */
export type Cle = keyof Seuils;

/** De gauche à droite sur la frise. */
export const CLES: readonly Cle[] = [
  "mortFroid",
  "degatsFroid",
  "degatsChaleur",
  "mortChaleur",
];

/** Un côté de la frise : le gel à gauche, la chaleur à droite. */
export type Cote = "froid" | "chaleur";

/** Le demi-degré : le pas d'une barre au doigt comme au clavier. */
export const PAS = 0.5;
/** Borne basse : la frise ne descend jamais plus bas (et la saisie non plus). */
export const PLANCHER = -45;
/** Borne haute : la frise ne monte jamais plus haut (et la saisie non plus). */
export const PLAFOND = 60;
/** Marge autour des seuils extrêmes. */
const MARGE = 4;
/** Au-delà de cette étendue, la frise se coupe au milieu du vert. */
const ETENDUE_MAX = 50;
/** Largeur de la coupure, en % de la frise. */
export const COUPURE = 5;
/** Ce que fait « Renseigner » : des valeurs de départ, à ajuster. */
const DEPART = {
  froid: { degats: 0, mort: -5 },
  chaleur: { degats: 35, mort: 42 },
} as const;
/** L'écart de départ entre dégâts et mort, quand l'un des deux manque. */
const ECART = { froid: 4, chaleur: 5 } as const;
/** La largeur d'une moitié non renseignée, en °C. */
const MOITIE_INCONNUE = 20;

/** Un tronçon de frise : de `de` à `a` °C. */
export interface Troncon {
  readonly de: number;
  readonly a: number;
}

/** Un ou deux tronçons ; deux, c'est une frise coupée. */
export type Echelle = readonly [Troncon] | readonly [Troncon, Troncon];

/** Le tronçon du gel : le premier. */
export const premier = (e: Echelle): Troncon => e[0];
/** Le tronçon de la chaleur : le dernier (le même si la frise est entière). */
export const dernier = (e: Echelle): Troncon => e[1] ?? e[0];

/** Un seuil de mort, au froid ou à la chaleur. */
export const estMort = (cle: Cle) =>
  cle === "mortFroid" || cle === "mortChaleur";

/** Le côté de la frise où vit un seuil. */
export const coteDe = (cle: Cle): Cote =>
  cle === "mortFroid" || cle === "degatsFroid" ? "froid" : "chaleur";

// `+ 0` : jamais de −0, qui s'afficherait « −0 ».
const bas5 = (t: number) => Math.floor(t / 5) * 5 + 0;
const haut5 = (t: number) => Math.ceil(t / 5) * 5 + 0;

/** Un côté est renseigné dès qu'il a l'un de ses deux seuils. */
export function renseigne(s: Seuils, cote: Cote): boolean {
  return cote === "froid"
    ? s.degatsFroid !== null || s.mortFroid !== null
    : s.degatsChaleur !== null || s.mortChaleur !== null;
}

/**
 * Les seuils présents, dans l'ordre de la frise. Un seuil de dégâts absent
 * d'un côté renseigné se confond avec celui de mort : pas de zone de dégâts.
 */
function bornesDe(s: Seuils): {
  froid: { degats: number; mort: number | null } | null;
  chaleur: { degats: number; mort: number | null } | null;
} {
  const froid = s.degatsFroid ?? s.mortFroid;
  const chaleur = s.degatsChaleur ?? s.mortChaleur;

  return {
    froid: froid === null ? null : { degats: froid, mort: s.mortFroid },
    chaleur: chaleur === null ? null : { degats: chaleur, mort: s.mortChaleur },
  };
}

/** L'échelle d'une plante : ses seuils et 4 °C de marge, arrondis à 5 °C. */
export function echelleDe(s: Seuils): Echelle {
  const { froid, chaleur } = bornesDe(s);
  const tronconFroid =
    froid &&
    ({
      de: Math.max(PLANCHER, bas5((froid.mort ?? froid.degats) - MARGE)),
      a: haut5(froid.degats + MARGE),
    } satisfies Troncon);
  const tronconChaud =
    chaleur &&
    ({
      de: bas5(chaleur.degats - MARGE),
      a: Math.min(PLAFOND, haut5((chaleur.mort ?? chaleur.degats) + MARGE)),
    } satisfies Troncon);

  if (tronconFroid && tronconChaud) {
    const entiere =
      tronconChaud.a - tronconFroid.de <= ETENDUE_MAX ||
      tronconChaud.de <= tronconFroid.a;

    return entiere
      ? [{ de: tronconFroid.de, a: tronconChaud.a }]
      : [tronconFroid, tronconChaud];
  }

  // Un côté non renseigné garde sa moitié de frise, grisée.
  if (tronconFroid) {
    const de = Math.max(30, tronconFroid.a + 5);

    return [tronconFroid, { de, a: de + MOITIE_INCONNUE }];
  }

  if (tronconChaud) {
    const a = Math.min(5, tronconChaud.de - 5);

    return [{ de: a - MOITIE_INCONNUE, a }, tronconChaud];
  }

  return [
    { de: -15, a: 5 },
    { de: 30, a: 50 },
  ];
}

/** La largeur d'un degré, en % de la frise. */
function unite(e: Echelle): number {
  const degres = e.reduce((n, t) => n + t.a - t.de, 0);

  return (100 - (e.length - 1) * COUPURE) / degres;
}

/** Où finit le premier tronçon, en % ; 100 si la frise est entière. */
export function finPremier(e: Echelle): number {
  return e.length > 1 ? (e[0].a - e[0].de) * unite(e) : 100;
}

/** La position d'une température, en % ; dans la coupure, en son milieu. */
export function position(e: Echelle, t: number): number {
  const u = unite(e);
  const [gel, second] = e;

  if (second === undefined || t <= gel.a) {
    return (Math.min(Math.max(gel.de, t), gel.a) - gel.de) * u;
  }

  const fin = finPremier(e);

  if (t < second.de) {
    return fin + COUPURE / 2;
  }

  return fin + COUPURE + (Math.min(second.a, t) - second.de) * u;
}

/** L'inverse : la température sous le doigt, collée au bord de la coupure. */
export function temperatureA(e: Echelle, x: number): number {
  const u = unite(e);
  const [gel, second] = e;
  const fin = finPremier(e);

  if (second === undefined || x <= fin + COUPURE / 2) {
    return gel.de + Math.min(Math.max(0, x), fin) / u;
  }

  return second.de + Math.min(Math.max(0, x - fin - COUPURE), 100) / u;
}

/** Les graduations d'un tronçon : tous les 10 °C, ou 5 °C s'il est court. */
export function graduations(e: Echelle): number[] {
  return e.flatMap((t, i) => {
    const pas = t.a - t.de > 30 ? 10 : 5;
    const sortie: number[] = [];

    for (let v = Math.ceil(t.de / pas) * pas + 0; v <= t.a; v += pas) {
      // Rien contre la coupure : les deux nombres s'y toucheraient.
      const contreCoupure =
        e.length > 1 && ((i === 0 && v === t.a) || (i === 1 && v === t.de));

      if (!contreCoupure) {
        sortie.push(v);
      }
    }

    return sortie;
  });
}

/** Ce qu'une zone de la frise veut dire. */
export type Sorte =
  | "mort"
  | "degats-froid"
  | "supporte"
  | "degats-chaleur"
  | "inconnu";

/** Un morceau de frise, de `de` à `a` °C, et ce qu'il dit. */
export interface Zone {
  readonly de: number;
  readonly a: number;
  readonly sorte: Sorte;
}

/**
 * Les zones de gauche à droite, en °C. Un côté non renseigné est une zone
 * « inconnu » qui couvre sa moitié ; le vert va jusqu'à elle.
 */
export function zones(s: Seuils, e: Echelle): Zone[] {
  const { froid, chaleur } = bornesDe(s);

  if (!froid && !chaleur) {
    return [{ de: PLANCHER, a: PLAFOND, sorte: "inconnu" }];
  }

  const sortie: Zone[] = [];
  const debutVert = froid ? froid.degats : premier(e).a;
  const finVert = chaleur ? chaleur.degats : dernier(e).de;

  if (froid) {
    const mort = froid.mort ?? PLANCHER;
    sortie.push(
      { de: PLANCHER, a: mort, sorte: "mort" },
      { de: mort, a: froid.degats, sorte: "degats-froid" },
    );
  } else {
    sortie.push({ de: PLANCHER, a: debutVert, sorte: "inconnu" });
  }

  sortie.push({ de: debutVert, a: finVert, sorte: "supporte" });

  if (chaleur) {
    const mort = chaleur.mort ?? PLAFOND;
    sortie.push(
      { de: chaleur.degats, a: mort, sorte: "degats-chaleur" },
      { de: mort, a: PLAFOND, sorte: "mort" },
    );
  } else {
    sortie.push({ de: finVert, a: PLAFOND, sorte: "inconnu" });
  }

  // Une zone vide n'a rien à dessiner.
  return sortie.filter(z => z.a > z.de);
}

/**
 * « Ajouter » le seuil qui manque à un côté à moitié renseigné : proposé à
 * quelques degrés de l'autre. Jamais fait sans geste de l'utilisateur, car
 * la veille gel lit ce qui est enregistré.
 */
export function completer(s: Seuils, cote: Cote): Seuils {
  if (cote === "froid") {
    return {
      ...s,
      mortFroid:
        s.mortFroid ??
        (s.degatsFroid === null ? null : s.degatsFroid - ECART.froid),
      degatsFroid:
        s.degatsFroid ??
        (s.mortFroid === null ? null : s.mortFroid + ECART.froid),
    };
  }

  return {
    ...s,
    mortChaleur:
      s.mortChaleur ??
      (s.degatsChaleur === null ? null : s.degatsChaleur + ECART.chaleur),
    degatsChaleur:
      s.degatsChaleur ??
      (s.mortChaleur === null ? null : s.mortChaleur - ECART.chaleur),
  };
}

/** Le seuil qui manque à un côté à moitié renseigné, sinon `null`. */
export function manquant(s: Seuils, cote: Cote): Cle | null {
  const [mort, degats]: [Cle, Cle] =
    cote === "froid"
      ? ["mortFroid", "degatsFroid"]
      : ["mortChaleur", "degatsChaleur"];

  if (s[mort] === null && s[degats] !== null) {
    return mort;
  }

  if (s[degats] === null && s[mort] !== null) {
    return degats;
  }

  return null;
}

/** « Renseigner » un côté : des valeurs de départ, du bon côté de l'autre. */
export function renseigner(s: Seuils, cote: Cote): Seuils {
  if (cote === "froid") {
    const degats = Math.min(
      DEPART.froid.degats,
      (s.degatsChaleur ?? PLAFOND) - 5,
    );

    return {
      ...s,
      degatsFroid: degats,
      mortFroid: degats + DEPART.froid.mort - DEPART.froid.degats,
    };
  }

  const degats = Math.max(
    DEPART.chaleur.degats,
    (s.degatsFroid ?? PLANCHER) + 5,
  );

  return {
    ...s,
    degatsChaleur: degats,
    mortChaleur: degats + DEPART.chaleur.mort - DEPART.chaleur.degats,
  };
}

/** « Retirer » un côté : ses deux seuils redeviennent non renseignés. */
export function retirer(s: Seuils, cote: Cote): Seuils {
  return cote === "froid"
    ? { ...s, mortFroid: null, degatsFroid: null }
    : { ...s, degatsChaleur: null, mortChaleur: null };
}

/**
 * Les bornes d'une barre : à un demi-degré au moins de ses voisines
 * présentes, dans son tronçon.
 */
export function bornes(
  s: Seuils,
  cle: Cle,
  e: Echelle,
): { bas: number; haut: number } {
  const i = CLES.indexOf(cle);
  const troncon = coteDe(cle) === "froid" ? premier(e) : dernier(e);
  const voisines = CLES.map(k => s[k]);
  const avant = voisines.slice(0, i).filter((x): x is number => x !== null);
  const apres = voisines.slice(i + 1).filter((x): x is number => x !== null);

  return {
    bas: Math.max(troncon.de, ...avant.map(x => x + PAS)),
    haut: Math.min(troncon.a, ...apres.map(x => x - PAS)),
  };
}

/**
 * Place une barre en gardant l'ordre mort < dégâts < dégâts < mort, dans
 * ses bornes.
 */
export function placer(s: Seuils, cle: Cle, v: number, e: Echelle): Seuils {
  const { bas, haut } = bornes(s, cle, e);

  return { ...s, [cle]: Math.min(haut, Math.max(bas, v)) };
}

/** Au doigt : au demi-degré le plus proche. */
export const auDemiDegre = (t: number) => Math.round(t / PAS) * PAS;

/** Aux flèches : le demi-degré suivant dans ce sens, même depuis −2,3 °C. */
export function demiDegreSuivant(t: number, sens: -1 | 1): number {
  const suivant = sens > 0 ? Math.floor(t / PAS) + 1 : Math.ceil(t / PAS) - 1;

  return suivant * PAS;
}

/**
 * Une barre plaquée au bord pousse l'échelle d'un degré, jusqu'aux bornes
 * physiques : c'est ainsi qu'on descend à −30 °C.
 */
export function pousser(e: Echelle, sens: -1 | 1): Echelle {
  const [gel, chaud] = e;

  if (sens < 0) {
    const elargi = { ...gel, de: Math.max(PLANCHER, gel.de - 1) };

    return chaud === undefined ? [elargi] : [elargi, chaud];
  }

  return chaud === undefined
    ? [{ ...gel, a: Math.min(PLAFOND, gel.a + 1) }]
    : [gel, { ...chaud, a: Math.min(PLAFOND, chaud.a + 1) }];
}

/**
 * La barre la plus proche d'une position, parmi les seuils présents, si
 * elle est à moins de `rayon` (en % de la frise) : un doigt posé loin de
 * toute barre n'attrape rien.
 */
export function plusProche(
  s: Seuils,
  e: Echelle,
  x: number,
  rayon = Number.POSITIVE_INFINITY,
): Cle | null {
  let meilleure: Cle | null = null;
  let ecart = rayon;

  for (const cle of CLES) {
    const v = s[cle];

    if (v !== null && Math.abs(position(e, v) - x) <= ecart) {
      meilleure = cle;
      ecart = Math.abs(position(e, v) - x);
    }
  }

  return meilleure;
}

/** Les seuils d'une plante, dans l'ordre de la frise. */
export function seuilsDe(p: SeuilsPlante): Seuils {
  return {
    mortFroid: p.seuilMort,
    degatsFroid: p.seuilDegats,
    degatsChaleur: p.seuilDegatsChaleur,
    mortChaleur: p.seuilMortChaleur,
  };
}
