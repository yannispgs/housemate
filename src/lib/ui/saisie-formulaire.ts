/**
 * An add form read as a flat record of its named fields, which is what a draft
 * keeps (`form-draft.ts`) and what the form takes back as its opening values.
 * Pure: the fields are found through a function handed in.
 *
 * Only the declared names are ever read, so nothing else (a code, a password)
 * can be kept.
 *
 * A value is `undefined` when its field is not on screen, `""` when it is
 * empty or unticked: an unticked box is not the same as a missing one, whose
 * own default must apply again.
 */
import { z } from "zod";
import type { DraftFields } from "@/lib/ui/form-draft";

export type Saisie = Readonly<Record<string, string | undefined>>;

/** What a form may keep, by field name. */
export type ChampsSaisie = DraftFields<Record<string, string | undefined>>;

/** What is read from a field: an input, a select or a text area. */
export interface Controle {
  readonly type: string;
  readonly value: string;
  readonly checked?: boolean;
  readonly files?: { readonly length: number } | null;
  /** `data-intact`: a date showing the current day, not typed. */
  readonly dataset?: Readonly<Record<string, string | undefined>>;
}

/** A ticked box, or a chosen file. */
export const COCHE = "on";

/**
 * One field of a form. `valeurs`: the only ones it can take back, otherwise it
 * is reported as lost. `suggested`: the form opens on a value of its own, which
 * moves with time or with the household's records.
 */
export function champSaisi(
  label: string,
  {
    valeurs,
    suggested,
  }: { valeurs?: readonly string[]; suggested?: true } = {},
): ChampsSaisie[string] {
  return {
    label,
    schema: z
      .custom<string>(
        v =>
          typeof v === "string" &&
          (valeurs === undefined || valeurs.includes(v)),
      )
      .optional(),
    ...(suggested && { suggested }),
  };
}

/**
 * The form as it stands. A file is never read, only whether one was chosen; one
 * chosen before a reload stays asked for (`depart`, the values the form was
 * opened on again).
 *
 * `ouverture`: the form as it first opened. A date left as it was shown
 * (`data-intact`) counts for nothing alone, but is kept as soon as anything else
 * is typed: taken back the next day, it must not have moved.
 */
export function lireSaisie(
  champs: ChampsSaisie,
  trouver: (nom: string) => Controle | null,
  depart: Saisie = {},
  ouverture: Saisie | null = null,
): Saisie {
  const noms = Object.keys(champs);
  const lue = Object.fromEntries(
    noms.map(nom => {
      const controle = trouver(nom);

      return [nom, controle === null ? undefined : lire(controle, depart[nom])];
    }),
  );

  if (ouverture === null || noms.every(nom => lue[nom] === ouverture[nom])) {
    return lue;
  }

  return Object.fromEntries(
    noms.map(nom => [nom, lue[nom] ?? dateMontree(trouver(nom))]),
  );
}

/** An untouched date, as it is shown; `undefined` for none. */
function dateMontree(controle: Controle | null): string | undefined {
  return controle?.dataset?.intact === undefined
    ? undefined
    : controle.value || undefined;
}

function lire(
  controle: Controle,
  avant: string | undefined,
): string | undefined {
  // Untouched, it says nothing by itself.
  if (controle.dataset?.intact !== undefined) {
    return undefined;
  }

  if (controle.type === "checkbox") {
    return controle.checked ? COCHE : "";
  }

  if (controle.type === "file") {
    return (controle.files?.length ?? 0) > 0 || avant === COCHE ? COCHE : "";
  }

  return controle.value;
}

/** The fields a form takes back: those which were on screen. */
export function presentes(saisie: Saisie): Record<string, string> {
  return Object.fromEntries(
    Object.entries(saisie).filter(
      (entree): entree is [string, string] => entree[1] !== undefined,
    ),
  );
}

/**
 * The named fields of a form which no declaration covers, hence would be lost
 * by a reload. `exclus`: technical fields not meant to be kept.
 */
export function champsOublies(
  noms: readonly string[],
  champs: ChampsSaisie,
  exclus: readonly string[] = [],
): string[] {
  return [...new Set(noms)].filter(
    nom => !Object.hasOwn(champs, nom) && !exclus.includes(nom),
  );
}
