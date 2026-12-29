/**
 * The actual sending of a notification, by the Web Push protocol: encrypted
 * for the device, signed by the app's VAPID keys (`VAPID_PUBLIC_KEY`,
 * `VAPID_PRIVATE_KEY`). Without them, nothing goes out: `null`.
 */
import { sendNotification } from "web-push";
import { AbonnementPerime } from "./envoi-push";
import type { MessagePush } from "./push";
import type { Abonnement } from "./push-store";

/** Who is sending, for the push services: the app's public address. */
const SUJET = "https://www.house-mate.app";

/** A notification without a screen for 24 h no longer makes sense: it is dropped. */
const DUREE_DE_VIE = 24 * 60 * 60;

/**
 * The browsers' push services: Chrome, Edge on Android, Samsung (Google),
 * Firefox (Mozilla), Safari (Apple), Edge on Windows (Microsoft).
 */
const SERVICE_PUSH =
  /^https:\/\/(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z\d.-]+\.push\.apple\.com|[a-z\d.-]+\.notify\.windows\.com)\//;

/**
 * ⚠️ Is this address one of a push service? It comes from the browser, and the
 * server calls it: any other would let a member make it call anything.
 */
export const estServicePush = (endpoint: string) => SERVICE_PUSH.test(endpoint);

export type EnvoyerPush = (
  abonnement: Abonnement,
  message: MessagePush,
) => Promise<void>;

export function clePubliqueVapid(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null;
}

export function envoyerWebPush(): EnvoyerPush | null {
  const publique = clePubliqueVapid();
  const privee = process.env.VAPID_PRIVATE_KEY;

  if (publique === null || !privee) {
    return null;
  }

  return async (abonnement, message) => {
    // Checked when subscribing too; here for what was saved before.
    if (!estServicePush(abonnement.endpoint)) {
      throw new Error("Web Push : service de push inconnu.");
    }

    try {
      await sendNotification(abonnement, JSON.stringify(message), {
        vapidDetails: {
          subject: SUJET,
          publicKey: publique,
          privateKey: privee,
        },
        TTL: DUREE_DE_VIE,
        urgency: "normal",
      });
    } catch (error_) {
      // 404 and 410: the device has unsubscribed, or no longer exists.
      const statut = (error_ as { statusCode?: number }).statusCode;

      if (statut === 404 || statut === 410) {
        throw new AbonnementPerime(`Web Push : HTTP ${statut}.`);
      }

      throw error_;
    }
  };
}
