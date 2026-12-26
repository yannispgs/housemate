/**
 * Ce qu'un écran montre d'une échéance, et comment une carte d'accueil
 * l'habille (handoff de design, § « Règles métier » et composant
 * `CarteEcheance`). Données d'affichage seulement : le calcul des dates et de
 * l'importance effective appartient au domaine.
 */
import type { Duration } from "@/lib/domain/recurrence";

/** Les quatre niveaux, du plus au moins pressant (ordre de tri du handoff). */
export const IMPORTANCES = [
  "critique",
  "important",
  "normal",
  "memoire",
] as const;

export type Importance = (typeof IMPORTANCES)[number];

/** Ferme : la date ne glisse pas. Souple : elle peut glisser. */
export type Tenure = "ferme" | "souple";

export const IMPORTANCE_LABELS: Readonly<Record<Importance, string>> = {
  critique: "Critique",
  important: "Important",
  normal: "Normal",
  memoire: "Pour mémoire",
};

/**
 * La teinte du statut, portée par la puce de la ligne d'état et la jauge de
 * fenêtre. Distincte de l'importance : une garantie « pour mémoire » peut
 * avoir un statut d'avertissement.
 */
export type StatusTone = "critical" | "serious" | "warning" | "neutral";

export type CategoryIcon =
  | "frost"
  | "warranty"
  | "vehicle"
  | "fertiliser"
  | "pruning"
  // Une catégorie sans icône propre (provisoire, pas dans la maquette).
  | "generic";

export interface HistoryEntry {
  readonly date: string;
  readonly text: string;
}

/** Une plante d'une échéance regroupée (tailles d'automne). */
export interface GroupedPlant {
  readonly id: string;
  readonly name: string;
  /** Consigne de coupe, courte. */
  readonly instruction: string;
  /** Lien du guide de coupe : un attribut de la plante, facultatif. */
  readonly guideUrl: string;
  /** Date de réalisation affichée, si elle est faite. */
  readonly doneOn: string | null;
  /** Sa fiche : son nom y mène. */
  readonly ficheId: string | null;
}

/** La fourchette de température d'une alerte de gel. */
export interface FrostRange {
  /** Borne basse, sur laquelle se prend la décision. */
  readonly lowerBound: number;
  readonly estimate: number;
  readonly margin: number;
  readonly damageThreshold: number;
  readonly deathThreshold: number;
  readonly explanation: string;
}

/**
 * Ce que « Fait » demande sur un consommable avant de confirmer (§ 5.3) :
 * la date, et le kilométrage s'il est au compteur.
 */
export interface RemplacementView {
  readonly consommableId: string;
  readonly auCompteur: boolean;
  /** Le compteur estimé, en indication seulement ; `null` sans relevé. */
  readonly estimation: number | null;
}

export interface DeadlineView {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  /** « due », « en préavis », « en tolérance ». */
  readonly state: string;
  /** « ce soir », « dans 19 jours ». */
  readonly when: string;
  readonly category: string;
  readonly recipient: string;
  /**
   * Libellé du bouton principal : « Fait », « Rendez-vous pris »… Vide :
   * pas de bouton (un consommable se remplace depuis sa fiche).
   */
  readonly verb: string;
  /** Comment l'échéance prévient : « notifiée », « récap seulement »… */
  readonly note: string;
  /** Importance EFFECTIVE (après montée des échéances fermes). */
  readonly importance: Importance;
  /** Vrai quand l'importance effective dépasse l'importance de base. */
  readonly raised: boolean;
  readonly tenure: Tenure;
  readonly tone: StatusTone;
  readonly icon: CategoryIcon;
  /** Fenêtre (tâche étalée sur une période) : avancement et libellé. */
  readonly window: { readonly percent: number; readonly text: string } | null;
  readonly frostRange: FrostRange | null;
  /** Une garantie ne se reporte pas ; une échéance regroupée non plus. */
  readonly canPostpone: boolean;
  readonly history: readonly HistoryEntry[];
  /** Échéance regroupée : les plantes, cochées une à une. */
  readonly plants: readonly GroupedPlant[] | null;
  /**
   * La fiche liée : « Voir la fiche » y mène, et n'apparaît pas sans elle.
   * Une échéance regroupée n'en a pas, chaque plante a la sienne.
   */
  readonly ficheId: string | null;
  /** Un consommable : « Fait » demande d'abord la date et le compteur. */
  readonly remplacement?: RemplacementView;
  /**
   * Un contrôle technique : « Fait » demande d'abord la date du passage et
   * les défauts. `dernier` (AAAA-MM-JJ, ou `null`) : le précédent passage,
   * pour annoncer le prochain avant d'enregistrer. `limite` (AAAA-MM-JJ) :
   * la date limite du contrôle qu'on coche, pour avertir d'une date de
   * passage qui en est loin (décision du 14/12/2026).
   */
  readonly controle?: {
    readonly dernier: string | null;
    readonly limite: string;
  };
  /**
   * A pet's care (decision of 14/12/2026): « Fait » first asks for its real
   * date, and which animals got it when several are due the same day.
   */
  readonly soins?: SoinsView;
}

/** The animals due the same care on the same day; often only one. */
export interface SoinsView {
  readonly every: Duration;
  readonly animaux: readonly {
    readonly echeanceId: string;
    readonly ficheId: string;
    readonly nom: string;
    /** YYYY-MM-DD, or `null`: never noted. */
    readonly dernier: string | null;
    /** YYYY-MM-DD: the due date being ticked. */
    readonly limite: string;
  }[];
}

export const TONE_INK: Readonly<Record<StatusTone, string>> = {
  critical: "var(--ink-critical)",
  serious: "var(--ink-serious)",
  warning: "var(--ink-warning)",
  neutral: "var(--ink-secondary)",
};

export interface CardFrame {
  readonly color: string;
  readonly width: string;
  /** Une échéance critique renforce sa ligne d'état. */
  readonly emphasised: boolean;
}

/**
 * Le contour d'une carte d'accueil : il dit l'importance sans rien écrire.
 * Critique : 2 px rouge ; important : 1,5 px orange ; le reste : le filet
 * ordinaire.
 */
export function cardFrame(importance: Importance): CardFrame {
  if (importance === "critique") {
    return { color: "var(--ink-critical)", width: "2px", emphasised: true };
  }

  if (importance === "important") {
    return { color: "var(--ink-serious)", width: "1.5px", emphasised: false };
  }

  return { color: "var(--border)", width: "1px", emphasised: false };
}

/** « 1 sur 3 faites », pour une échéance regroupée. */
export function plantsProgress(plants: readonly GroupedPlant[]): string {
  const done = plants.filter(plant => plant.doneOn !== null).length;

  return `${done} sur ${plants.length} faites`;
}

/** « 1 chose faite aujourd'hui », « 3 choses faites aujourd'hui ». */
export function doneTodayText(count: number): string {
  return count === 1
    ? "1 chose faite aujourd'hui"
    : `${count} choses faites aujourd'hui`;
}

const DECIMAL = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });

/** « −3,5 » : virgule française et vrai signe moins. */
export function formatTemperature(value: number): string {
  return DECIMAL.format(value).replace("-", "−");
}

export interface FrostScale {
  /** Positions en pourcentage de la largeur de la frise. */
  readonly death: number;
  readonly damage: number;
  readonly estimate: number;
  readonly lowerBound: number;
  readonly upperBound: number;
  /** Deux degrés au-dessus du seuil de dégâts : le vert commence là. */
  readonly safe: number;
}

/**
 * Où placer chaque repère sur la frise. L'échelle court de deux degrés sous
 * le seuil de mort à trois au-dessus du seuil de dégâts : avec les seuils du
 * citronnier (−5 et 0 °C), c'est exactement la frise de la maquette, 10 % par
 * degré. Une borne hors de l'échelle est ramenée au bord.
 */
export function frostScale(range: FrostRange): FrostScale {
  const low = range.deathThreshold - 2;
  const high = range.damageThreshold + 3;
  const at = (value: number) =>
    Math.min(100, Math.max(0, ((value - low) / (high - low)) * 100));

  return {
    death: at(range.deathThreshold),
    damage: at(range.damageThreshold),
    estimate: at(range.estimate),
    lowerBound: at(range.estimate - range.margin),
    upperBound: at(range.estimate + range.margin),
    safe: at(range.damageThreshold + SAFE_MARGIN),
  };
}

/** L'écart au-dessus du seuil de dégâts à partir duquel la plante est sauve. */
export const SAFE_MARGIN = 2;

/**
 * Le fond de la frise, par zones (demande du foyer, 2026-10-12) : rouge sous
 * le seuil de mort, orange jusqu'au seuil de dégâts, puis jaune vers vert
 * jusqu'à deux degrés au-dessus, vert au-delà. Les changements tombent net
 * sur les seuils ; seule la zone de sécurité se fond, parce que la marge y
 * est progressive.
 */
export function frostGradient(scale: FrostScale): string {
  const pct = (value: number) => `${value.toFixed(1)}%`;

  return [
    "linear-gradient(90deg",
    `var(--ink-critical) 0%`,
    `var(--ink-critical) ${pct(scale.death)}`,
    `var(--ink-serious) ${pct(scale.death)}`,
    `var(--ink-serious) ${pct(scale.damage)}`,
    `var(--ink-warning) ${pct(scale.damage)}`,
    `var(--ink-good) ${pct(scale.safe)}`,
    "var(--ink-good) 100%)",
  ].join(", ");
}
