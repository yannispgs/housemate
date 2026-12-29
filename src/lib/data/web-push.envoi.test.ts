/**
 * The request really sent to the push service, with the real library: only
 * the network is stubbed. A library upgrade that changed what the phones
 * already subscribed receive would fail here.
 */
import { createECDH, createPublicKey, randomBytes, verify } from "node:crypto";
import { EventEmitter } from "node:events";
import https, { type RequestOptions } from "node:https";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AbonnementPerime } from "@/lib/data/envoi-push";
import { envoyerWebPush } from "@/lib/data/web-push";

/** A P-256 key pair, as a browser or the app holds it. */
function paireDeCles() {
  const courbe = createECDH("prime256v1");
  courbe.generateKeys();

  return {
    publique: courbe.getPublicKey().toString("base64url"),
    privee: courbe.getPrivateKey().toString("base64url"),
  };
}

const APP = paireDeCles();

const ABONNEMENT = {
  endpoint: "https://web.push.apple.com/QGuQ-abc_def",
  keys: {
    p256dh: paireDeCles().publique,
    auth: randomBytes(16).toString("base64url"),
  },
};
const MESSAGE = { title: "Vidange", body: "Aujourd'hui", url: "/" };

/** Answers every outgoing request with `statut`, and records it. */
function servicePush(statut: number) {
  const recu: { options?: RequestOptions; corps?: Buffer } = {};

  vi.spyOn(https, "request").mockImplementation(((
    options: RequestOptions,
    repondre: (reponse: EventEmitter) => void,
  ) => {
    recu.options = options;

    return Object.assign(new EventEmitter(), {
      write: (corps: Buffer) => {
        recu.corps = corps;
      },
      end: () => {
        const reponse = Object.assign(new EventEmitter(), {
          statusCode: statut,
          headers: {},
        });
        repondre(reponse);
        reponse.emit("end");
      },
    });
  }) as unknown as typeof https.request);

  return recu;
}

function envoyer() {
  vi.stubEnv("VAPID_PUBLIC_KEY", APP.publique);
  vi.stubEnv("VAPID_PRIVATE_KEY", APP.privee);

  return envoyerWebPush()?.(ABONNEMENT, MESSAGE);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("la requête envoyée au service de push", () => {
  it("chiffrée en aes128gcm, signée par la clé des abonnements", async () => {
    const recu = servicePush(201);

    await envoyer();

    expect(recu.options).toMatchObject({
      method: "POST",
      hostname: "web.push.apple.com",
      path: "/QGuQ-abc_def",
      headers: {
        TTL: 86_400,
        Urgency: "normal",
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        "Content-Length": recu.corps?.length,
      },
    });

    const autorisation = String(
      (recu.options?.headers as Record<string, string>).Authorization,
    );
    const [, jeton = "", cle] =
      /^vapid t=(.+), k=(.+)$/.exec(autorisation) ?? [];
    const [entete, charge = "", signature = ""] = jeton.split(".");
    const point = Buffer.from(APP.publique, "base64url");

    expect(cle).toBe(APP.publique);
    expect(
      JSON.parse(Buffer.from(charge, "base64url").toString()),
    ).toMatchObject({
      aud: "https://web.push.apple.com",
      sub: "https://www.house-mate.app",
    });
    expect(
      verify(
        "sha256",
        Buffer.from(`${entete}.${charge}`),
        {
          key: createPublicKey({
            format: "jwk",
            key: {
              kty: "EC",
              crv: "P-256",
              x: point.subarray(1, 33).toString("base64url"),
              y: point.subarray(33).toString("base64url"),
            },
          }),
          dsaEncoding: "ieee-p1363",
        },
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);
  });

  it("une réponse 410 de la bibliothèque périme l'abonnement", async () => {
    servicePush(410);

    await expect(envoyer()).rejects.toBeInstanceOf(AbonnementPerime);
  });
});
