/**
 * Checks that a webhook really comes from Neon Auth: Ed25519 signature as a
 * detached JWS, timestamp bound to the signature (Neon Auth documentation,
 * « Webhooks › Signature verification »).
 *
 * ⚠️ Without this check, anyone could call the route: have an address
 * authorised by `user.before_create`, or have e-mails sent on behalf of the
 * household by `send.otp`.
 */
import { createPublicKey, type JsonWebKey, verify } from "node:crypto";

export interface SignedRequest {
  /** The body as received, BEFORE any `JSON.parse`: the signature covers these bytes. */
  readonly rawBody: string;
  readonly signature: string | null;
  readonly kid: string | null;
  /** Unix milliseconds, as text (`X-Neon-Timestamp` header). */
  readonly timestamp: string | null;
}

/** Finds the public key identified by `kid`, or `undefined`. */
export type KeyLookup = (kid: string) => Promise<JsonWebKey | undefined>;

/** Beyond, a signed request is a possible replay. */
const MAX_AGE_MS = 5 * 60 * 1000;
/** Clock tolerance the other way. */
const MAX_SKEW_MS = 60 * 1000;

export async function verifyNeonSignature(
  request: SignedRequest,
  lookup: KeyLookup,
  now: number,
): Promise<boolean> {
  const { rawBody, signature, kid, timestamp } = request;

  if (signature === null || kid === null || timestamp === null) {
    return false;
  }

  const sentAt = Number(timestamp);

  if (
    !/^\d+$/.test(timestamp) ||
    now - sentAt > MAX_AGE_MS ||
    sentAt - now > MAX_SKEW_MS
  ) {
    return false;
  }

  const parts = signature.split(".");

  if (parts.length !== 3 || parts[1] !== "") {
    return false;
  }

  const [header = "", , signed = ""] = parts;
  const jwk = await lookup(kid);

  if (jwk === undefined) {
    return false;
  }

  // Detached JWS, double encoding: the timestamp is bound to the body in the
  // signed payload.
  const payload = Buffer.from(
    `${timestamp}.${Buffer.from(rawBody, "utf8").toString("base64url")}`,
    "utf8",
  ).toString("base64url");

  try {
    return verify(
      null,
      Buffer.from(`${header}.${payload}`),
      createPublicKey({ key: jwk, format: "jwk" }),
      Buffer.from(signed, "base64url"),
    );
  } catch {
    // Key of an unexpected type, malformed signature: not a proof.
    return false;
  }
}

/** The least delay between two readings of the JWKS. */
const REFRESH_INTERVAL_MS = 60 * 1000;
/** Beyond, a known key is read again: Neon Auth may have withdrawn it. */
const KEY_MAX_AGE_MS = 10 * 60 * 1000;
/** Beyond, it is refused, if Neon Auth has not answered in the meantime. */
const KEY_GRACE_MS = 60 * 60 * 1000;
/** Beyond, a reading is given up: a silent Neon Auth holds no webhook. */
const READ_TIMEOUT_MS = 2 * 1000;

/**
 * The keys published by Neon Auth (`<base>/.well-known/jwks.json`), kept in
 * memory and read again when an unknown key shows up (rotation) or when they
 * are ten minutes old (withdrawal), at most once a minute: a caller who
 * makes up `kid`s does not hammer Neon Auth. If it does not answer, the known
 * keys still serve, up to one hour: a short outage closes nothing.
 */
export function jwksLookup(
  baseUrl: string,
  fetchJwks: (url: string, init: RequestInit) => Promise<Response> = fetch,
  clock: () => number = Date.now,
  readTimeoutMs = READ_TIMEOUT_MS,
): KeyLookup {
  let keys: readonly JsonWebKey[] = [];
  let readAt = Number.NEGATIVE_INFINITY;
  let triedAt = Number.NEGATIVE_INFINITY;
  let reading: Promise<void> = Promise.resolve();
  const url = `${baseUrl.replace(/\/$/, "")}/.well-known/jwks.json`;

  const find = (kid: string, maxAge: number) =>
    clock() - readAt < maxAge
      ? keys.find(key => (key as { kid?: string }).kid === kid)
      : undefined;

  const read = async () => {
    const response = await fetchJwks(url, {
      signal: AbortSignal.timeout(readTimeoutMs),
    });

    if (response.ok) {
      const body = (await response.json()) as { keys?: JsonWebKey[] };
      keys = body.keys ?? [];
      readAt = clock();
    }
  };

  return async kid => {
    const known = find(kid, KEY_MAX_AGE_MS);

    if (known !== undefined) {
      return known;
    }

    if (clock() - triedAt >= REFRESH_INTERVAL_MS) {
      triedAt = clock();
      // A network failure, or too long a silence, is worth no answer: the grace period applies.
      reading = read().catch(() => undefined);
    }

    // Shared: a webhook that arrives during the reading waits for it.
    await reading;

    return find(kid, KEY_GRACE_MS);
  };
}
