/**
 * Le carnet d'entretien d'une fiche (SPEC § 5.3, décisions du 23/10/2026) :
 * ce qui a été fait, du plus récent au plus ancien. Une intervention
 * regroupe ce qui a été fait le même jour, au même compteur, avec son coût ;
 * un remplacement ou une échéance faite saisis seuls forment une entrée
 * d'une ligne.
 */

export interface EntreeCarnet {
  /** Un consommable remplacé, une échéance liée faite, ou une ligne libre. */
  readonly genre: "remplacement" | "echeance" | "libre";
  readonly libelle: string;
  /** AAAA-MM-JJ : la date réelle du geste. */
  readonly le: string;
  /** Le compteur ce jour-là, s'il a été noté. */
  readonly compteur: number | null;
  /** L'intervention qui la regroupe ; `null` : saisie seule. */
  readonly intervention: string | null;
  /** Le coût de son intervention, en euros. */
  readonly cout: number | null;
  /** Les défauts relevés d'un contrôle technique ; `null` sinon. */
  readonly note: string | null;
}

export interface Carnet {
  /**
   * Vrai si la fiche a un entretien : un plan, des échéances d'entretien
   * liées, ou déjà une intervention.
   */
  readonly entretien: boolean;
  /** Ses échéances d'entretien en cours : celles qu'une intervention coche. */
  readonly echeances: readonly string[];
  /**
   * Parmi elles, ses contrôles techniques : eux seuls se notent à une date
   * passée, avec leurs défauts (décision du 12/12/2026).
   */
  readonly controles: readonly string[];
  readonly entrees: readonly EntreeCarnet[];
}

const DATE = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const NOMBRE = new Intl.NumberFormat("fr-FR");

const EUROS = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
});
const EUROS_RONDS = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});

/** « 320 € », « 89,90 € » : les centimes seulement s'il y en a. */
export function euros(montant: number): string {
  return (Number.isInteger(montant) ? EUROS_RONDS : EUROS).format(montant);
}

/**
 * « 3 mars 2026 · 45 000 km · 320 € » : la date, puis le compteur et le coût
 * s'ils sont connus.
 */
export function enteteEntree({
  le,
  compteur,
  cout = null,
}: Pick<EntreeCarnet, "le" | "compteur"> & {
  readonly cout?: number | null;
}): string {
  return [
    DATE.format(new Date(`${le}T00:00:00Z`)),
    compteur === null ? null : `${NOMBRE.format(compteur)} km`,
    cout === null ? null : euros(cout),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Une entrée du carnet : une intervention, ou une ligne saisie seule. */
export interface InterventionCarnet {
  readonly cle: string;
  readonly le: string;
  readonly compteur: number | null;
  readonly cout: number | null;
  readonly lignes: readonly LigneIntervention[];
}

export interface LigneIntervention
  extends Pick<EntreeCarnet, "genre" | "libelle" | "note"> {
  /** Unique dans son intervention, même si deux lignes s'intitulent pareil. */
  readonly cle: string;
}

/**
 * Le carnet par intervention (§ 5.3) : les lignes d'une même intervention
 * ensemble, à la place de la première ; une ligne saisie seule reste seule.
 */
export function interventionsDuCarnet(
  entrees: readonly EntreeCarnet[],
): InterventionCarnet[] {
  const groupes = new Map<string, InterventionCarnet>();

  entrees.forEach((entree, index) => {
    const cle = entree.intervention ?? `seule-${index}`;
    const groupe = groupes.get(cle);
    const base = `${entree.genre} ${entree.libelle}`;
    const memes = (groupe?.lignes ?? []).filter(
      l => `${l.genre} ${l.libelle}` === base,
    ).length;

    groupes.set(cle, {
      cle,
      le: entree.le,
      compteur: entree.compteur,
      cout: entree.cout,
      lignes: [
        ...(groupe?.lignes ?? []),
        {
          genre: entree.genre,
          libelle: entree.libelle,
          note: entree.note,
          cle: memes === 0 ? base : `${base} ${memes + 1}`,
        },
      ],
    });
  });

  return [...groupes.values()];
}

/**
 * En tête du carnet (§ 5.3) : le total de l'année en cours et de l'année
 * précédente. Vide tant qu'aucune intervention n'a de coût.
 */
export function depensesDuCarnet(
  interventions: readonly InterventionCarnet[],
  annee: number,
): { readonly annee: number; readonly total: number }[] {
  // En centimes : 100,10 + 99,90 doit faire 200 tout rond.
  const totaux = [annee, annee - 1].map(a => ({
    annee: a,
    centimes: interventions
      .filter(i => i.le.startsWith(`${a}-`))
      .reduce((total, i) => total + Math.round((i.cout ?? 0) * 100), 0),
  }));

  // Rien sur ces deux années : « 0 € en 2026, 0 € en 2025 » ne dit rien.
  if (totaux.every(t => t.centimes === 0)) {
    return [];
  }

  return totaux.map(t => ({ annee: t.annee, total: t.centimes / 100 }));
}

/** L'ancre d'une date du carnet, pour y mener depuis le graphique. */
export function ancreCarnet(le: string): string {
  return `carnet-${le}`;
}

export interface RepereCarnet {
  readonly le: string;
  readonly compteur: number;
  readonly libelles: readonly string[];
}

/**
 * Les repères du graphique du kilométrage : les entrées notées avec un
 * compteur, regroupées par jour et par compteur (ce qui a été fait ensemble).
 * Toute entrée au compteur donne un point de la courbe ; seuls les
 * remplacements donnent un couloir — une échéance faite au garage n'est pas
 * un consommable.
 */
export function reperesDuCarnet(
  entrees: readonly EntreeCarnet[],
): RepereCarnet[] {
  const groupes = new Map<string, RepereCarnet>();

  for (const { genre, le, compteur, libelle } of entrees) {
    if (compteur !== null) {
      const cle = `${le} ${compteur}`;
      const libelles = groupes.get(cle)?.libelles ?? [];
      groupes.set(cle, {
        le,
        compteur,
        libelles: genre === "remplacement" ? [...libelles, libelle] : libelles,
      });
    }
  }

  return [...groupes.values()];
}

/** Les consommables des repères, chacun une fois, dans l'ordre alphabétique. */
export function consommablesDesReperes(
  reperes: readonly RepereCarnet[],
): string[] {
  return [...new Set(reperes.flatMap(r => r.libelles))].sort((a, b) =>
    a.localeCompare(b, "fr"),
  );
}

/** Un couloir du graphique du kilométrage : un consommable et ses changements. */
export interface Couloir {
  readonly consommable: string;
  /** Les index, dans les repères, des interventions où il a été changé. */
  readonly indices: readonly number[];
  /** Le compteur du dernier changement. */
  readonly dernier: number;
  /** Les kilomètres entre deux changements, en moyenne ; null s'il n'y en a qu'un. */
  readonly intervalleMoyen: number | null;
}

/**
 * Un couloir par consommable (décision du foyer, 19/11/2026) : sous la
 * courbe, chaque consommable a sa ligne, reconnue à sa place et non à une
 * couleur, ce qui tient quel que soit leur nombre.
 */
export function couloirsDuCarnet(reperes: readonly RepereCarnet[]): Couloir[] {
  return consommablesDesReperes(reperes).map(consommable => {
    const changes = reperes.flatMap((r, index) =>
      r.libelles.includes(consommable) ? [{ index, compteur: r.compteur }] : [],
    );
    const compteurs = changes.map(c => c.compteur);
    const dernier = Math.max(...compteurs);
    const premier = Math.min(...compteurs);

    return {
      consommable,
      indices: changes.map(c => c.index),
      dernier,
      intervalleMoyen:
        changes.length > 1
          ? Math.round((dernier - premier) / (changes.length - 1))
          : null,
    };
  });
}
