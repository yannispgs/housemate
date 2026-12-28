/**
 * The attachments storage: Cloudflare R2, in the EU, private buckets
 * (`housemate-prod`, `housemate-previews`). Never a public address (SPEC
 * § 7.1): every access goes through a short signed link, produced by the
 * server after checking the rights.
 *
 * The file goes straight from the browser to the storage (household decision,
 * 2026-10-14): the 4.5 MB limit of Vercel functions does not apply. Hence two
 * areas:
 * - `attente/`: what the browser sends, by a link that fixes the key, the type
 *   and the size. Erased by the storage after a day (lifecycle rule of the
 *   bucket): an upload never confirmed does not stay.
 *   `attente/ouvertures/` holds the copies opened by the members, under the
 *   name shown in the app: emptying `attente/` breaks a link just opened.
 * - `fiches/`: what the server has checked (size, type, first bytes) then
 *   stored: copied as is for a PDF, and for a photo rewritten without its
 *   metadata (`metadonnees.ts`), never copied raw. Only this area is saved in
 *   the database.
 *
 * The access keys are limited to ONE bucket (Object Read & Write): a preview
 * key can do nothing on prod.
 */
import { AwsClient } from "aws4fetch";

export interface R2Config {
  /** S3 address of the account, EU jurisdiction: `https://<compte>.eu.r2…`. */
  readonly endpoint: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

export function r2Config(
  env: Readonly<Record<string, string | undefined>>,
): R2Config {
  const {
    R2_ENDPOINT: endpoint,
    R2_BUCKET: bucket,
    R2_ACCESS_KEY_ID: accessKeyId,
    R2_SECRET_ACCESS_KEY: secretAccessKey,
  } = env;

  if (!endpoint?.startsWith("https://") || !bucket) {
    throw new Error("R2_ENDPOINT (HTTPS) et R2_BUCKET sont requis.");
  }

  if (!accessKeyId || !secretAccessKey) {
    throw new Error(
      "R2_ACCESS_KEY_ID et R2_SECRET_ACCESS_KEY sont requis pour les pièces jointes.",
    );
  }

  return {
    endpoint: endpoint.replace(/\/$/, ""),
    bucket,
    accessKeyId,
    secretAccessKey,
  };
}

/* ------------------------------------------------------------------------ */
/* Accepted files                                                           */
/* ------------------------------------------------------------------------ */

/** 25 MB: ample for an invoice or a scanned contract of several pages. */
export const TAILLE_MAX = 25 * 1024 * 1024;

/**
 * 2 GB per household, pending uploads included: a stolen account or a runaway
 * script cannot fill the storage (10 GB free for the whole account). The copies
 * made to open a file last a day, one per file and name.
 */
export const QUOTA_FOYER = 2 * 1024 * 1024 * 1024;

const EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
} as const;

export type TypeAccepte = keyof typeof EXTENSIONS;

export type Verification =
  | { readonly ok: true; readonly type: TypeAccepte }
  | { readonly ok: false; readonly erreur: string };

export function verifierFichier(fichier: {
  readonly type: string;
  readonly size: number;
}): Verification {
  if (!(fichier.type in EXTENSIONS)) {
    return {
      ok: false,
      erreur: "Seules les photos (JPEG, PNG, WebP) et les PDF sont acceptés.",
    };
  }

  if (!Number.isInteger(fichier.size) || fichier.size <= 0) {
    return { ok: false, erreur: "Le fichier est vide." };
  }

  if (fichier.size > TAILLE_MAX) {
    return { ok: false, erreur: "Le fichier dépasse 25 Mo." };
  }

  return { ok: true, type: fichier.type as TypeAccepte };
}

/** The first bytes expected of each type (`null`: any byte). */
const SIGNATURES: Record<TypeAccepte, readonly (number | null)[]> = {
  "image/jpeg": [0xff, 0xd8, 0xff],
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  // « RIFF », the size on 4 bytes, then « WEBP ».
  "image/webp": [
    0x52,
    0x49,
    0x46,
    0x46,
    null,
    null,
    null,
    null,
    0x57,
    0x45,
    0x42,
    0x50,
  ],
  "application/pdf": [0x25, 0x50, 0x44, 0x46, 0x2d], // « %PDF- »
};

/** Number of bytes to read to recognise any accepted type. */
export const OCTETS_SIGNATURE = 12;

/**
 * Is the content really of the announced type? The type is declared by the
 * browser: an HTML file or an executable renamed to `.pdf` is refused here.
 */
export function signatureConforme(
  type: TypeAccepte,
  octets: Uint8Array,
): boolean {
  const attendue = SIGNATURES[type];

  return (
    octets.length >= attendue.length &&
    attendue.every((octet, i) => octet === null || octets[i] === octet)
  );
}

/* ------------------------------------------------------------------------ */
/* Keys                                                                     */
/* ------------------------------------------------------------------------ */

/**
 * The key of a checked file: under its fiche, with a random id. Never the
 * original name, which can tell things (« facture-dupont-12-rue-… »):
 * only the copy of a day opened by a member carries it (`cleDOuverture`).
 */
export function cleDe(ficheId: string, type: TypeAccepte, id: string): string {
  return `fiches/${ficheId}/${id}.${EXTENSIONS[type]}`;
}

const ZONE_ATTENTE = "attente/";

/** The key of an upload waiting to be checked. */
export function cleEnAttente(
  ficheId: string,
  type: TypeAccepte,
  id: string,
): string {
  return `${ZONE_ATTENTE}${cleDe(ficheId, type, id)}`;
}

const ATTENTE =
  /^attente\/fiches\/([0-9a-f-]{36})\/([0-9a-f-]{36})\.(jpg|png|webp|pdf)$/;

/**
 * Reads back a pending key sent by the browser. Returns `null` if it does not
 * have the exact form produced by `cleEnAttente`, or if it belongs to another
 * fiche: the browser cannot designate anything else.
 */
export function lireCleEnAttente(
  cle: string,
  ficheId: string,
): { readonly type: TypeAccepte; readonly definitive: string } | null {
  const morceaux = ATTENTE.exec(cle);

  if (morceaux?.[1] !== ficheId) {
    return null;
  }

  const type = (Object.keys(EXTENSIONS) as TypeAccepte[]).find(
    t => EXTENSIONS[t] === morceaux[3],
  ) as TypeAccepte;

  return { type, definitive: cle.slice(ZONE_ATTENTE.length) };
}

/* ------------------------------------------------------------------------ */
/* Access                                                                   */
/* ------------------------------------------------------------------------ */

/** How long a link is valid, for uploading as for reading. */
export const LIEN_SECONDES = 300;

/** R2 accepts about one write per second on a key. */
const REPRISE_MS = 1100;

/** How long one storage operation may last, and what is tried again. */
interface Patience {
  /** For the whole operation: every try, the waits and the body. */
  readonly delaiMs: number;
  readonly essais: number;
  /** Which answers are tried again; a cut connection always is. */
  reprendre(statut: number): boolean;
}

/**
 * The confirmation of an upload calls the storage while a database transaction
 * holds the lock of the household: a storage that hangs must not keep it.
 * (`client.fetch` would try eleven times, for half a minute.)
 */
const CONFIRMATION: Patience = {
  delaiMs: 20_000,
  essais: 3,
  reprendre: statut => statut === 429 || statut >= 500,
};

/**
 * The copy that gives an opened file its name: a convenience, the file opens
 * without it. Of the answers, only a 429 is tried again: two quick taps on the
 * same file.
 */
const OUVERTURE: Patience = {
  delaiMs: 5000,
  essais: 2,
  reprendre: statut => statut === 429,
};

export interface Stockage {
  /**
   * A signed upload link for ONE file. Its key, its type, its size and the
   * ban on overwriting (`if-none-match: *`) are in the signature (measured on
   * 2026-10-14: another size or type → 403, second upload → 412). Valid for
   * `LIEN_SECONDES`.
   */
  lienDEnvoi(cle: string, type: string, taille: number): Promise<string>;
  /** What the storage really holds at this key, or `null`. */
  decrire(cle: string): Promise<{ taille: number; type: string } | null>;
  /**
   * The first `n` bytes of the object, or `null` if it is stored compressed
   * (see `lire`).
   */
  debut(cle: string, n: number): Promise<Uint8Array | null>;
  /**
   * The whole object, or `null` if it does not hold exactly `taille` bytes: no
   * more than that is read. Also `null` if it carries a `Content-Encoding`,
   * which the sender chooses: `fetch` would decompress it, and 2 MB can give
   * hundreds.
   */
  lire(cle: string, taille: number): Promise<Uint8Array | null>;
  /**
   * Writes the object under its type, replacing any previous one at this key.
   * Not `if-none-match`: a write repeated after a lost answer, or after the
   * database failed, would get a 412. The app never confirms the same key again
   * by itself, so an object written before such a failure may stay in `fiches/`
   * without a row. What is already recorded is protected before, by
   * `confirmerEnvoi`.
   */
  ecrire(
    cle: string,
    octets: Uint8Array<ArrayBuffer>,
    type: string,
  ): Promise<void>;
  /** Copy on the storage side: nothing goes through the server. */
  copier(source: string, destination: string): Promise<void>;
  supprimer(cle: string): Promise<void>;
  /**
   * A signed link that opens the file under its name. Safari ignores the name
   * of an inline file and saves it under the end of its address: the link
   * points to a copy whose key ends with that name, in the pending area, which
   * the storage empties after a day.
   */
  lienDeLecture(cle: string, nom: string): Promise<string>;
}

/** The headers the browser must send with the upload link. */
export function enTetesDEnvoi(type: string): Record<string, string> {
  return { "content-type": type, "if-none-match": "*" };
}

/** The extensions of the accepted types, as a member may have typed them. */
const EXTENSION_FINALE = /\.(?:jpe?g|png|webp|pdf)$/i;

/**
 * The name the file is saved under: the one shown in the app, with the
 * extension of its key. The member may have typed none, or a photo named
 * `.png` may have been converted to JPEG before being sent. Without slash nor
 * control character: it also ends the address of the opened file.
 */
function nomDeFichier(cle: string, nomDonne: string): string {
  const nom = nomDonne.replace(/[/\\\p{Cc}]/gu, "-");
  const extension = cle.slice(cle.lastIndexOf("."));
  const donnee = EXTENSION_FINALE.exec(nom)?.[0].toLowerCase();

  return donnee?.replace("jpeg", "jpg") === extension
    ? nom
    : `${nom.replace(EXTENSION_FINALE, "")}${extension}`;
}

/** The key of the copy opened by the member, the same at each opening. */
function cleDOuverture(cle: string, fichier: string): string {
  const id = cle.slice(cle.lastIndexOf("/") + 1, cle.lastIndexOf("."));

  return `${ZONE_ATTENTE}ouvertures/${id}/${fichier}`;
}

/** What `encodeURIComponent` leaves as is, but RFC 3986 reserves. */
const RESERVES: Readonly<Record<string, string>> = {
  "'": "%27",
  "(": "%28",
  ")": "%29",
  "*": "%2A",
};

function encoder(texte: string): string {
  return encodeURIComponent(texte).replace(
    /['()*]/g,
    c => RESERVES[c] as string,
  );
}

/**
 * The header that opens the file in the browser under its name. An apostrophe
 * separates the parts of `filename*`: left as is, it makes Chrome drop the
 * whole name and save under the end of the address.
 */
function disposition(nom: string): string {
  return `inline; filename*=UTF-8''${encoder(nom)}`;
}

function exiger(reponse: Response, action: string): Response {
  if (!reponse.ok) {
    throw new Error(
      `${action} refusé par le stockage : HTTP ${reponse.status}.`,
    );
  }

  return reponse;
}

/** Is the content compressed by whoever stored it? */
function estEncode(reponse: Response): boolean {
  return reponse.headers.has("content-encoding");
}

/** Gives up on a body: the connection is freed, a failure does not matter. */
async function abandonner(reponse: Response): Promise<void> {
  await reponse.body?.cancel().catch(() => undefined);
}

/**
 * The first `max` bytes of the body, never more in memory whatever the storage
 * sends: the rest is not read.
 */
async function lireAuPlus(reponse: Response, max: number): Promise<Uint8Array> {
  const octets = new Uint8Array(max);
  const lecteur = reponse.body?.getReader();
  let lus = 0;

  while (lecteur && lus < max) {
    const { done, value } = await lecteur.read();

    if (done) {
      break;
    }

    const utiles = value.subarray(0, max - lus);
    octets.set(utiles, lus);
    lus += utiles.length;
  }

  await lecteur?.cancel();

  return octets.subarray(0, lus);
}

export function creerStockage(config: R2Config): Stockage {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: "s3",
    region: "auto",
  });
  const racine = `${config.endpoint}/${config.bucket}`;
  const chemin = (cle: string) => cle.split("/").map(encoder).join("/");
  const url = (cle: string) => `${racine}/${chemin(cle)}`;
  const demandeDeCopie = (source: string) => ({
    method: "PUT",
    headers: { "x-amz-copy-source": `/${config.bucket}/${chemin(source)}` },
  });

  /**
   * One storage operation, within its `patience`. A connection cut before the
   * answer (a kept-alive one that the storage had closed) is tried again, not
   * knowing whether the storage acted: every operation here can be repeated.
   * HEAD and GET only read, a PUT writes the same bytes or the same copy to
   * the same key, and DELETE succeeds on an absent key.
   *
   * The signed request is NOT handed to `fetch` as a `Request` (what
   * `client.fetch` does): Next's patched `fetch` rebuilds it with a stream for
   * body, so without `Content-Length`, and R2 refuses it (411). With an
   * address and plain bytes, the length is known and sent.
   */
  async function demander(
    cle: string,
    demande: {
      readonly method: string;
      readonly headers?: Record<string, string>;
      readonly body?: Uint8Array<ArrayBuffer>;
    },
    patience: Patience = CONFIRMATION,
  ): Promise<Response> {
    const { method, headers, body } = demande;
    const signal = AbortSignal.timeout(patience.delaiMs);
    /** `null`: the connection was cut, and there is time to try again. */
    const essayer = async (dernier: boolean) => {
      // The body is not part of the signature (`UNSIGNED-PAYLOAD`).
      const signee = await client.sign(url(cle), { method, headers });

      try {
        return await fetch(signee.url, {
          method,
          headers: signee.headers,
          body,
          signal,
        });
      } catch (error_) {
        if (dernier || signal.aborted) {
          throw error_;
        }

        return null;
      }
    };

    for (let essai = 1; ; essai++) {
      const dernier = essai >= patience.essais;
      const reponse = await essayer(dernier);

      if (reponse && (dernier || !patience.reprendre(reponse.status))) {
        return reponse;
      }

      if (reponse) {
        await abandonner(reponse);
      }

      await new Promise(resolve => setTimeout(resolve, REPRISE_MS));
    }
  }

  /**
   * The key to open: the named copy, or the file itself when the copy fails.
   */
  async function cleAOuvrir(cle: string, fichier: string): Promise<string> {
    const copie = cleDOuverture(cle, fichier);

    try {
      exiger(await demander(copie, demandeDeCopie(cle), OUVERTURE), "Copie");

      return copie;
    } catch (error_) {
      console.error("[pièces jointes] ouverture sans le nom", error_);

      return cle;
    }
  }

  return {
    async lienDEnvoi(cle, type, taille) {
      const lien = new URL(url(cle));
      lien.searchParams.set("X-Amz-Expires", String(LIEN_SECONDES));
      const signe = await client.sign(lien.toString(), {
        method: "PUT",
        headers: { ...enTetesDEnvoi(type), "content-length": String(taille) },
        aws: { signQuery: true, allHeaders: true },
      });

      return signe.url;
    },

    async decrire(cle) {
      const reponse = await demander(cle, { method: "HEAD" });

      if (reponse.status === 404) {
        return null;
      }

      exiger(reponse, "Lecture");

      return {
        taille: Number(reponse.headers.get("content-length")),
        type: reponse.headers.get("content-type") ?? "",
      };
    },

    async debut(cle, n) {
      const reponse = exiger(
        await demander(cle, {
          method: "GET",
          headers: { range: `bytes=0-${n - 1}` },
        }),
        "Lecture",
      );

      if (estEncode(reponse)) {
        await abandonner(reponse);

        return null;
      }

      return lireAuPlus(reponse, n);
    },

    async lire(cle, taille) {
      const reponse = exiger(await demander(cle, { method: "GET" }), "Lecture");

      if (estEncode(reponse)) {
        await abandonner(reponse);

        return null;
      }

      // One byte more than expected is enough to know it is too long.
      const octets = await lireAuPlus(reponse, taille + 1);

      return octets.length === taille ? octets : null;
    },

    async ecrire(cle, octets, type) {
      exiger(
        await demander(cle, {
          method: "PUT",
          headers: { "content-type": type },
          body: octets,
        }),
        "Écriture",
      );
    },

    async copier(source, destination) {
      exiger(await demander(destination, demandeDeCopie(source)), "Copie");
    },

    async supprimer(cle) {
      exiger(await demander(cle, { method: "DELETE" }), "Suppression");
    },

    async lienDeLecture(cle, nom) {
      const fichier = nomDeFichier(cle, nom);
      const lien = new URL(url(await cleAOuvrir(cle, fichier)));
      lien.searchParams.set("X-Amz-Expires", String(LIEN_SECONDES));
      // Opened in the browser, under a readable name.
      lien.searchParams.set(
        "response-content-disposition",
        disposition(fichier),
      );
      const signe = await client.sign(lien.toString(), {
        method: "GET",
        aws: { signQuery: true },
      });

      return signe.url;
    },
  };
}
