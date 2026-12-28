/**
 * The two e-mails of the authentication, in plain text: the sign-in code, and
 * the notice of a sign-in from a new device.
 */

export interface MailContent {
  readonly subject: string;
  readonly text: string;
}

const PARIS = "Europe/Paris";

function heure(date: Date): string {
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: PARIS,
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/** « lundi 28 décembre à 19:41 », in Paris. */
export function jourEtHeure(date: Date): string {
  const jour = new Intl.DateTimeFormat("fr-FR", {
    timeZone: PARIS,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);

  return `${jour} à ${heure(date)}`;
}

export function messageCode(code: string, expiresAt: Date): MailContent {
  return {
    // The code first in the subject: readable from the notification, without
    // opening the message.
    subject: `${code} — votre code de connexion à HouseMate`,
    text: [
      `Votre code de connexion à HouseMate : ${code}`,
      "",
      `Il est valable jusqu'à ${heure(expiresAt)}.`,
      "",
      "Si vous n'avez pas demandé ce code, ignorez ce message : sans lui, personne ne peut se connecter.",
    ].join("\n"),
  };
}

export interface NouvelAppareil {
  readonly description: string;
  readonly quand: Date;
  /** The address of the site signed in to (prod or preview). */
  readonly site: string;
}

export function messageNouvelAppareil(appareil: NouvelAppareil): MailContent {
  return {
    subject: "Nouvelle connexion à HouseMate",
    text: [
      "Une connexion à votre compte HouseMate vient d'avoir lieu depuis un appareil que HouseMate ne connaissait pas :",
      "",
      `  ${appareil.description}`,
      `  ${jourEtHeure(appareil.quand)}`,
      `  ${appareil.site}`,
      "",
      "Si c'était vous, il n'y a rien à faire.",
      "",
      "Sinon, quelqu'un a pu lire vos e-mails : changez tout de suite le mot de passe de votre messagerie, vérifiez que la double authentification y est active, et prévenez le reste du foyer.",
    ].join("\n"),
  };
}
