/**
 * What a screen shows of an échéance, and how a home page card dresses it
 * (design handoff, § « Règles métier » and component `CarteEcheance`). Display
 * data only: computing the dates and the effective importance belongs to the
 * domain.
 */
import type { Duration } from "@/lib/domain/recurrence";

/** The four levels, most pressing first (the handoff's sort order). */
export const IMPORTANCES = [
  "critique",
  "important",
  "normal",
  "memoire",
] as const;

export type Importance = (typeof IMPORTANCES)[number];

/** Firm: the date does not slip. Flexible: it may. */
export type Tenure = "ferme" | "souple";

export const IMPORTANCE_LABELS: Readonly<Record<Importance, string>> = {
  critique: "Critique",
  important: "Important",
  normal: "Normal",
  memoire: "Pour mémoire",
};

/**
 * The status hue, carried by the dot of the status line and the window's
 * gauge. Distinct from the importance: a « pour mémoire » warranty can have a
 * warning status.
 */
export type StatusTone = "critical" | "serious" | "warning" | "neutral";

export type CategoryIcon =
  | "frost"
  | "warranty"
  | "vehicle"
  | "fertiliser"
  | "pruning"
  | "pet"
  // A category without its own icon (provisional, not in the mock-up).
  | "generic";

export interface HistoryEntry {
  readonly date: string;
  readonly text: string;
}

/** A plant of a grouped échéance (autumn pruning). */
export interface GroupedPlant {
  readonly id: string;
  readonly name: string;
  /** Pruning instruction, short. */
  readonly instruction: string;
  /** Link to the pruning guide: an attribute of the plant, optional. */
  readonly guideUrl: string;
  /** The date shown as done, if it is. */
  readonly doneOn: string | null;
  /** Its fiche: its name leads there. */
  readonly ficheId: string | null;
}

/** The temperature range of a frost alert. */
export interface FrostRange {
  /** Lower bound, the one the decision is made on. */
  readonly lowerBound: number;
  readonly estimate: number;
  readonly margin: number;
  readonly damageThreshold: number;
  readonly deathThreshold: number;
  readonly explanation: string;
}

/**
 * What « Fait » asks for a consumable before confirming (§ 5.3): the date, and
 * the mileage if it goes by the counter.
 */
export interface RemplacementView {
  readonly consommableId: string;
  readonly auCompteur: boolean;
  /** The estimated counter, as a hint only; `null` without a reading. */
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
   * Label of the main button: « Fait », « Rendez-vous pris »… Empty: no
   * button (a consumable is replaced from its fiche).
   */
  readonly verb: string;
  /** How the échéance warns: « notifiée », « récap seulement »… */
  readonly note: string;
  /** EFFECTIVE importance (once firm échéances have risen). */
  readonly importance: Importance;
  /** Vrai quand l'importance effective dépasse l'importance de base. */
  readonly raised: boolean;
  readonly tenure: Tenure;
  readonly tone: StatusTone;
  readonly icon: CategoryIcon;
  /** Window (a task spread over a period): progress and label. */
  readonly window: { readonly percent: number; readonly text: string } | null;
  readonly frostRange: FrostRange | null;
  /** A warranty cannot be postponed; nor can a grouped échéance. */
  readonly canPostpone: boolean;
  readonly history: readonly HistoryEntry[];
  /** Grouped échéance: the plants, ticked one by one. */
  readonly plants: readonly GroupedPlant[] | null;
  /**
   * The linked fiche: « Voir la fiche » leads there, and is absent without it.
   * A grouped échéance has none, each plant or animal has its own.
   */
  readonly ficheId: string | null;
  /** A consumable: « Fait » first asks for the date and the counter. */
  readonly remplacement?: RemplacementView;
  /**
   * A technical inspection: « Fait » first asks for its date and the defects.
   * `dernier` (YYYY-MM-DD, or `null`): the previous one, to announce the next
   * before saving. `limite` (YYYY-MM-DD): the due date of the inspection being
   * ticked, to warn of a date far from it (decision of 14/12/2026).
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
  /** A critical échéance strengthens its status line. */
  readonly emphasised: boolean;
}

/**
 * A home page card's outline: it tells the importance without a word.
 * Critical: 2 px red; important: 1.5 px orange; the rest: the ordinary
 * hairline.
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

/** « 1 sur 3 faites », for a grouped échéance. */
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

/** « −3,5 »: French comma and a real minus sign. */
export function formatTemperature(value: number): string {
  return DECIMAL.format(value).replace("-", "−");
}

export interface FrostScale {
  /** Positions as a percentage of the frieze's width. */
  readonly death: number;
  readonly damage: number;
  readonly estimate: number;
  readonly lowerBound: number;
  readonly upperBound: number;
  /** Two degrees above the damage threshold: green starts there. */
  readonly safe: number;
}

/**
 * Where to put each mark on the frieze. The scale runs from two degrees below
 * the death threshold to three above the damage threshold: with the lemon
 * tree's thresholds (−5 and 0 °C), it is exactly the mock-up's frieze, 10 % per
 * degree. A bound outside the scale is brought back to the edge.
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

/** The gap above the damage threshold from which the plant is safe. */
export const SAFE_MARGIN = 2;

/**
 * The frieze's background, by zones (household request, 2026-10-12): red below
 * the death threshold, orange up to the damage threshold, then yellow to green
 * up to two degrees above, green beyond. The changes fall sharply on the
 * thresholds; only the safety zone blends, because the margin there is
 * gradual.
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
