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
 * - `fiches/`: what the server has checked (size, type, first bytes) then
 *   copied. Only this area is saved in the database.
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
 * script cannot fill the storage (10 GB free for the whole account).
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
 * original name, which can tell things (« facture-dupont-12-rue-… »).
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
  /** The first `n` bytes of the object. */
  debut(cle: string, n: number): Promise<Uint8Array>;
  /** Copy on the storage side: nothing goes through the server. */
  copier(source: string, destination: string): Promise<void>;
  supprimer(cle: string): Promise<void>;
  lienDeLecture(cle: string, nom: string): Promise<string>;
}

/** The headers the browser must send with the upload link. */
export function enTetesDEnvoi(type: string): Record<string, string> {
  return { "content-type": type, "if-none-match": "*" };
}

function exiger(reponse: Response, action: string): Response {
  if (!reponse.ok) {
    throw new Error(
      `${action} refusé par le stockage : HTTP ${reponse.status}.`,
    );
  }

  return reponse;
}

export function creerStockage(config: R2Config): Stockage {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: "s3",
    region: "auto",
  });
  const racine = `${config.endpoint}/${config.bucket}`;
  const url = (cle: string) =>
    `${racine}/${cle.split("/").map(encodeURIComponent).join("/")}`;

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
      const reponse = await client.fetch(url(cle), { method: "HEAD" });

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
        await client.fetch(url(cle), {
          headers: { range: `bytes=0-${n - 1}` },
        }),
        "Lecture",
      );

      return new Uint8Array(await reponse.arrayBuffer());
    },

    async copier(source, destination) {
      exiger(
        await client.fetch(url(destination), {
          method: "PUT",
          headers: {
            "x-amz-copy-source": `/${config.bucket}/${source.split("/").map(encodeURIComponent).join("/")}`,
          },
        }),
        "Copie",
      );
    },

    async supprimer(cle) {
      exiger(await client.fetch(url(cle), { method: "DELETE" }), "Suppression");
    },

    async lienDeLecture(cle, nom) {
      const lien = new URL(url(cle));
      lien.searchParams.set("X-Amz-Expires", String(LIEN_SECONDES));
      // Opened in the browser, under a readable name.
      lien.searchParams.set(
        "response-content-disposition",
        `inline; filename*=UTF-8''${encodeURIComponent(nom)}`,
      );
      const signe = await client.sign(lien.toString(), {
        method: "GET",
        aws: { signQuery: true },
      });

      return signe.url;
    },
  };
}
