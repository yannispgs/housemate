import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendNotification = vi.hoisted(() => vi.fn());
vi.mock("web-push", () => ({ default: { sendNotification } }));

import { AbonnementPerime } from "@/lib/data/envoi-push";
import {
  clePubliqueVapid,
  envoyerWebPush,
  estServicePush,
} from "@/lib/data/web-push";

const ABONNEMENT = {
  endpoint: "https://fcm.googleapis.com/fcm/send/1",
  keys: { p256dh: "p", auth: "a" },
};
const MESSAGE = { title: "Vidange", body: "Aujourd'hui", url: "/" };

beforeEach(() => {
  vi.stubEnv("VAPID_PUBLIC_KEY", "publique");
  vi.stubEnv("VAPID_PRIVATE_KEY", "privee");
  sendNotification.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("estServicePush", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ])("reconnaît le service d'un navigateur : %s", endpoint => {
    expect(estServicePush(endpoint)).toBe(true);
  });

  it.each([
    "https://intranet.exemple/1",
    "https://169.254.169.254/latest",
    "http://fcm.googleapis.com/fcm/send/1",
    "https://fcm.googleapis.com:8443/1",
    "https://fcm.googleapis.com@exemple.fr/1",
    "https://fcm.googleapis.com.exemple.fr/1",
    "https://exemple.fr/?https://fcm.googleapis.com/1",
    "https://fauxpush.apple.com/1",
    "https://exemple.fr\\.push.apple.com/1",
  ])("⚠️ refuse toute autre adresse : %s", endpoint => {
    expect(estServicePush(endpoint)).toBe(false);
  });
});

describe("envoyerWebPush", () => {
  it("sans clés VAPID, pas de push", () => {
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    expect(envoyerWebPush()).toBeNull();

    vi.stubEnv("VAPID_PUBLIC_KEY", "");
    expect(clePubliqueVapid()).toBeNull();
    expect(envoyerWebPush()).toBeNull();
  });

  it("envoie le message, signé par les clés de l'app", async () => {
    sendNotification.mockResolvedValue({ statusCode: 201 });

    await envoyerWebPush()?.(ABONNEMENT, MESSAGE);

    expect(sendNotification).toHaveBeenCalledWith(
      ABONNEMENT,
      JSON.stringify(MESSAGE),
      expect.objectContaining({
        vapidDetails: {
          subject: "https://www.house-mate.app",
          publicKey: "publique",
          privateKey: "privee",
        },
      }),
    );
  });

  it("⚠️ n'appelle jamais une adresse hors des services de push", async () => {
    const envoi = envoyerWebPush()?.(
      { ...ABONNEMENT, endpoint: "https://intranet.exemple/1" },
      MESSAGE,
    );

    // An ordinary error: the row stays, nothing is deleted on a doubt.
    await expect(envoi).rejects.toThrow(/service de push inconnu/);
    await expect(envoi).rejects.not.toBeInstanceOf(AbonnementPerime);
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("un appareil disparu (404, 410) est périmé", async () => {
    const envoyer = envoyerWebPush();

    for (const statusCode of [404, 410]) {
      sendNotification.mockRejectedValueOnce({ statusCode });
      await expect(envoyer?.(ABONNEMENT, MESSAGE)).rejects.toBeInstanceOf(
        AbonnementPerime,
      );
    }
  });

  it("toute autre erreur remonte telle quelle", async () => {
    const panne = new Error("réseau");
    sendNotification.mockRejectedValueOnce(panne);

    await expect(envoyerWebPush()?.(ABONNEMENT, MESSAGE)).rejects.toBe(panne);
  });
});
