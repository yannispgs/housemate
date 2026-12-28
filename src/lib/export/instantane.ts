/**
 * The exported snapshot (SPEC § 14.1): every row of the household's data,
 * serialised canonically — sorted keys, rows ordered by identifier — so that
 * the same content always gives the same text, hence the same fingerprint
 * (§ 14.2: only what changed is exported).
 */
import { createHash } from "node:crypto";

export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [cle: string]: Json };

export type Ligne = Readonly<Record<string, Json>>;

/**
 * The exported tables. Left out: the weather (the hub and Open-Meteo keep its
 * history), sessions and devices, push subscriptions and the sending logs —
 * technical, or secret.
 */
export const TABLES = [
  "foyers",
  "membres",
  "groupes",
  "groupe_membres",
  "surnoms",
  "fiches",
  "echeances",
  "completions",
  "rappels",
  "consommables",
  "remplacements",
  "interventions",
  "lignes_libres",
  "releves",
  "pieces_jointes",
  "adresses",
  "reglages_resumes",
  "exceptions_push",
  "anniversaires",
  "reglages_anniversaires",
] as const;

export type Table = (typeof TABLES)[number];

/**
 * The tables of the `app` schema left out on purpose, with their reason. A new
 * table must enter one of the two lists: a test checks it.
 */
export const HORS_EXPORT = [
  "abonnements_push", // browser secrets
  "alertes_csp", // sending log
  "appareils", // technical
  "envois_en_attente", // upload reservations, one day at most
  "exports", // the log of the export itself
  "liste_blanche", // sign-in addresses, set outside the app
  "push_envoyes", // sending log
  "resumes_envoyes", // sending log
] as const;

/**
 * The export's format: to increment at every change of form. 4: an
 * intervention's `note`, an attachment's `intervention_id` (migration 0023).
 */
export const FORMAT = { nom: "housemate-export", version: 4 } as const;

export interface Instantane {
  readonly format: typeof FORMAT;
  readonly tables: Readonly<Record<Table, readonly Ligne[]>>;
}

/**
 * The order of code units, and not `localeCompare`: the linguistic order
 * depends on the ICU version, and a canonical form must depend on nothing.
 */
export function ordreBinaire(a: string, b: string): number {
  if (a === b) {
    return 0;
  }

  return a < b ? -1 : 1;
}

/** What identifies a row to sort it: its `id`, otherwise all its values. */
function cleDeTri(ligne: Ligne): string {
  return typeof ligne.id === "string" ? ligne.id : jsonCanonique(ligne);
}

export function instantane(
  tables: Readonly<Record<Table, readonly Ligne[]>>,
): Instantane {
  const triees = Object.fromEntries(
    TABLES.map(table => [
      table,
      [...tables[table]].sort((a, b) => ordreBinaire(cleDeTri(a), cleDeTri(b))),
    ]),
  ) as unknown as Record<Table, readonly Ligne[]>;

  return { format: FORMAT, tables: triees };
}

/** JSON with keys sorted at every level, without spaces: a single form. */
export function jsonCanonique(valeur: Json): string {
  if (Array.isArray(valeur)) {
    return `[${valeur.map(jsonCanonique).join(",")}]`;
  }

  if (valeur !== null && typeof valeur === "object") {
    const objet = valeur as { readonly [cle: string]: Json };

    return `{${Object.keys(objet)
      .sort(ordreBinaire)
      .map(cle => `${JSON.stringify(cle)}:${jsonCanonique(objet[cle] as Json)}`)
      .join(",")}}`;
  }

  return JSON.stringify(valeur);
}

/** A text's SHA-256 fingerprint (hexadecimal). */
export function empreinte(texte: string): string {
  return createHash("sha256").update(texte, "utf8").digest("hex");
}
