/** How a fiche attribute is displayed: « 13 octobre 2026 », « 2 ans ». */
import type { Attribut } from "@/lib/data/saisie";
import { LIBELLE_NAISSANCE_ANIMAL } from "@/lib/data/soins";
import { libellePlage, rythme, VOLUME_LABELS } from "@/lib/domain/arrosage";
import type { PlainDate } from "@/lib/domain/plain-date";
import { rythmeSoin, SOIN_LABELS } from "@/lib/domain/soins";

const LONG = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const DEGRES = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });

/** « −5 °C », with a real minus sign, and no line break before « °C ». */
export function celsius(valeur: number): string {
  return `${DEGRES.format(valeur).replace("-", "−")}\u00a0°C`;
}

const JOUR_MOIS = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

/** The age reached on the given day, from a complete birth date. */
export function age(
  naissance: { jour: number; mois: number; annee: number },
  aujourdhui: PlainDate,
): number {
  const passe =
    aujourdhui.month > naissance.mois ||
    (aujourdhui.month === naissance.mois && aujourdhui.day >= naissance.jour);

  return aujourdhui.year - naissance.annee - (passe ? 0 : 1);
}

/** « 1 octobre 2026 », from YYYY-MM-DD. */
export const dateLongue = (iso: string) =>
  LONG.format(new Date(`${iso}T00:00:00Z`));

/** Under two years, a pet's age is told in months. */
const AGE_EN_MOIS = 24;

/**
 * A pet's age from its birth, YYYY-MM-DD or YYYY-MM: « 8 mois », « 6 ans ».
 * `null` for an upcoming birth: no negative age.
 */
export function ageAnimal(
  naissance: string,
  aujourdhui: PlainDate,
): string | null {
  const [annee, mois, jour = 1] = naissance.split("-").map(Number) as [
    number,
    number,
    number?,
  ];
  const revolus =
    (aujourdhui.year - annee) * 12 +
    (aujourdhui.month - mois) -
    (aujourdhui.day < jour ? 1 : 0);

  if (revolus < 0) {
    return null;
  }

  if (revolus === 0) {
    return "moins d'un mois";
  }

  return revolus < AGE_EN_MOIS
    ? `${revolus} mois`
    : `${Math.floor(revolus / 12)} ans`;
}

/** A pet's birth followed by its age; any other date, alone. */
function avecAge(
  attribut: Extract<Attribut, { type: "date" | "mois" }>,
  texte: string,
  aujourdhui: PlainDate | undefined,
): string {
  const atteint =
    attribut.libelle === LIBELLE_NAISSANCE_ANIMAL && aujourdhui !== undefined
      ? ageAnimal(attribut.valeur, aujourdhui)
      : null;

  return atteint === null ? texte : `${texte} · ${atteint}`;
}

const MOIS_ANNEE = new Intl.DateTimeFormat("fr-FR", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const EUROS = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
});

const ENTIER = new Intl.NumberFormat("fr-FR");

const UNITES = {
  month: ["mois", "mois"],
  year: ["an", "ans"],
} as const;

export function valeurAffichee(
  attribut: Attribut,
  aujourdhui?: PlainDate,
): string {
  switch (attribut.type) {
    case "texte":
      return attribut.valeur;
    case "temperature":
      return celsius(attribut.valeur);
    case "date":
      return avecAge(attribut, dateLongue(attribut.valeur), aujourdhui);
    case "jour": {
      const { jour, mois, annee } = attribut.valeur;
      // A leap year: 29 February is written even without a year.
      const date = new Date(Date.UTC(annee ?? 2000, mois - 1, jour));

      if (annee === null) {
        return JOUR_MOIS.format(date);
      }

      const ans =
        aujourdhui === undefined
          ? null
          : age({ jour, mois, annee }, aujourdhui);

      // An upcoming birth (2062 for 1962): no negative age.
      if (ans === null || ans < 0) {
        return LONG.format(date);
      }

      return `${LONG.format(date)} · ${ans} an${ans > 1 ? "s" : ""}`;
    }
    case "nombre":
      return `${ENTIER.format(attribut.valeur)} ${attribut.unite}`;
    case "montant":
      return EUROS.format(attribut.valeur);
    case "arrosage":
      return attribut.valeur
        .map(
          p =>
            `${libellePlage(p)} : ${rythme(p.every)}, ${VOLUME_LABELS[p.volume].toLowerCase()}`,
        )
        .join(" ; ");
    case "mois":
      return avecAge(
        attribut,
        MOIS_ANNEE.format(new Date(`${attribut.valeur}-01T00:00:00Z`)),
        aujourdhui,
      );
    case "soins":
      return attribut.valeur
        .map(s => `${SOIN_LABELS[s.cle]} : ${rythmeSoin(s.every)}`)
        .join(" ; ");
    case "duree": {
      const [un, plusieurs] = UNITES[attribut.valeur.unit];

      return `${attribut.valeur.count} ${attribut.valeur.count > 1 ? plusieurs : un}`;
    }
  }
}
