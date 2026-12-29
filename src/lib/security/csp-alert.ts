/**
 * The e-mail that says the Content-Security-Policy blocked something. Reports
 * are anonymous and may be forged: nothing in the message can be clicked, and
 * the database decides whether it leaves (migration 0025).
 */
import { jourEtHeure, type MailContent } from "@/lib/auth/messages";
import type { Sql } from "@/lib/auth/store";
import type { Envoyer } from "@/lib/mail/envoyer";
import { confirmerAlerte, reserverAlerte } from "./csp-alert-store";
import type { CspViolation, SortedViolations } from "./csp-report";

/** What a blocked item may mean, by the first pattern its directive matches. */
const MEANINGS: readonly (readonly [RegExp, string])[] = [
  [
    /^base-uri/,
    "Quelque chose a voulu changer l'adresse d'où la page charge ses fichiers, ce qui peut servir à détourner ses scripts. L'app ne le fait jamais d'elle-même : c'est un cas à regarder de près.",
  ],
  [
    /^(script|worker|object)-src/,
    "Un script non prévu a voulu s'exécuter. C'est le cas à regarder de plus près : un oubli lors d'une mise à jour de l'app, un logiciel installé sur l'appareil ou, plus rarement, une tentative de piratage.",
  ],
  [
    /^(style|font|img|media|manifest)-src/,
    "Une image, une police ou un style non prévu a voulu se charger. C'est le plus souvent un oubli lors d'une mise à jour de l'app, rarement une attaque.",
  ],
  [
    /^(connect-src|form-action)/,
    "La page a voulu échanger des données avec une adresse non prévue : un service ajouté sans être autorisé ou, plus rarement, une tentative de vol de données.",
  ],
  [
    /^frame-ancestors/,
    "Un autre site a voulu afficher HouseMate dans une de ses pages, ce qui peut servir à piéger des clics. Le navigateur ne dit pas lequel.",
  ],
];

const OTHER_MEANING =
  "La page a voulu charger un élément non prévu : le plus souvent un oubli lors d'une mise à jour de l'app.";

/** What a violation names instead of an address, in plain words. */
const KEYWORDS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    inline: "inline (code écrit dans la page)",
    eval: "eval (code fabriqué par la page)",
    "wasm-eval": "wasm-eval (programme fabriqué par la page)",
    data: "data (contenu écrit dans une adresse)",
    blob: "blob (fichier fabriqué par la page)",
    filesystem: "filesystem (fichier gardé par le navigateur)",
    about: "about (page interne du navigateur)",
    app: "HouseMate (l'app elle-même)",
    inhabituel: "adresse de forme inhabituelle (non affichée)",
    autre: "origine non précisée",
  }),
);

const DEFANGED =
  "Les adresses des autres sites sont déformées exprès (« hxxp », « [.] »), pour que la messagerie n'en fasse pas des liens : elles peuvent être dangereuses, ne les ouvrez pas.";

/** An address no e-mail reader turns into a link: `hxxps://evil[.]example`. */
function defang(address: string): string {
  return address.replace(/^http/, "hxxp").replaceAll(".", "[.]");
}

/** What was blocked, or where it came from: in words, or as inert text. */
function originText(origin: string): string {
  return KEYWORDS.get(origin) ?? defang(origin);
}

/** The alert about one violation, reported at `quand`. */
export function messageBlocage(
  { directive, blocked, page, source }: CspViolation,
  quand: Date,
): MailContent {
  const meaning = MEANINGS.find(([pattern]) => pattern.test(directive));
  const hasAddress = `${blocked} ${source}`.includes("://");

  return {
    subject: `HouseMate : contenu bloqué (${directive})`,
    text: [
      "Un navigateur signale que la protection de HouseMate a bloqué un contenu non prévu :",
      "",
      // Its path alone: made of plain words (`ownPage`), it is no link either.
      // Cut from the text: `URL.pathname` would encode its « … ».
      `  Page : ${page.replace(/^https?:\/\/[^/]+/, "")}`,
      `  Bloqué : ${originText(blocked)}`,
      ...(source === null ? [] : [`  Venant de : ${originText(source)}`]),
      `  Règle : ${directive}`,
      `  Date : ${jourEtHeure(quand)}`,
      "",
      ...(hasAddress ? [DEFANGED, ""] : []),
      meaning?.[1] ?? OTHER_MEANING,
      "",
      "Le contenu a été bloqué : il n'y a rien d'urgent à faire. N'importe qui peut envoyer un faux signalement : à vérifier avant d'en tirer une conclusion.",
      "",
      "Le même blocage ne sera pas signalé à nouveau pendant 30 jours, et il part au plus 3 alertes par jour. Les autres sont en général dans les journaux du serveur.",
    ].join("\n"),
  };
}

export interface AlertDeps {
  /** Where the alerts go; without it, violations are only logged. */
  readonly destinataire: string | undefined;
  /** Both throw when their configuration is missing. */
  readonly sql: () => Sql;
  readonly envoyer: () => Envoyer;
}

/** Never throws: a failure is logged, with how far the alert had gone. */
async function alerter(
  violation: CspViolation,
  quand: Date,
  destinataire: string,
  deps: AlertDeps,
): Promise<void> {
  let echec = "[csp] alerte non réservée";

  try {
    // Both first: a missing setting must not use up an attempt.
    const sql = deps.sql();
    const envoyer = deps.envoyer();
    const id = await reserverAlerte(sql, violation);

    if (id === null) {
      return;
    }

    echec = "[csp] alerte réservée, mais non envoyée";
    await envoyer(destinataire, messageBlocage(violation, quand));

    // Only now: an attempt that failed, or was cut short, may be made again in
    // an hour. Better the same alert twice than one lost.
    echec = "[csp] alerte envoyée, mais non enregistrée";
    await confirmerAlerte(sql, id);
  } catch (error) {
    console.error(echec, error);
  }
}

/**
 * Writes the `logged` violations to the server logs, then sends an e-mail
 * about each of the `alerts` the database allows. One after the other: the
 * database allows three a day, and the first ones matter most. Never throws,
 * and a failure does not hold back the next alert.
 */
export async function signalerBlocages(
  { logged, alerts }: SortedViolations,
  quand: Date,
  deps: AlertDeps,
): Promise<void> {
  for (const violation of logged) {
    console.warn("[csp] blocage", JSON.stringify(violation));
  }

  const { destinataire } = deps;

  if (!destinataire) {
    return;
  }

  for (const violation of alerts) {
    await alerter(violation, quand, destinataire, deps);
  }
}
