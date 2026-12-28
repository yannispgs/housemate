/**
 * Prepare and send an attachment, in the browser.
 *
 * ⚠️ A photo taken at home carries the home's GPS coordinates in its metadata
 * (SPEC § 7.1). Redrawn on a canvas then re-encoded as JPEG, it keeps none of
 * them, and weighs a few hundred KB instead of several MB. A PDF goes as is.
 * This is only a first pass, for the size: a direct call to the API would
 * bypass it, so the server strips the metadata of every photo itself before
 * storing it (`src/lib/files/metadonnees.ts`).
 */

import type { Refus } from "@/lib/files/depot";

/** The longest side of a photo sent: legible, without excess. */
const COTE_MAX = 2400;

export async function preparerFichier(fichier: File): Promise<File> {
  if (!fichier.type.startsWith("image/")) {
    return fichier;
  }

  const image = await createImageBitmap(fichier);
  const echelle = Math.min(1, COTE_MAX / Math.max(image.width, image.height));
  const canevas = document.createElement("canvas");
  canevas.width = Math.round(image.width * echelle);
  canevas.height = Math.round(image.height * echelle);
  canevas
    .getContext("2d")
    ?.drawImage(image, 0, 0, canevas.width, canevas.height);
  image.close();

  const jpeg = await new Promise<Blob | null>(resolve =>
    canevas.toBlob(resolve, "image/jpeg", 0.82),
  );

  if (jpeg === null) {
    throw new Error("La photo n'a pas pu être préparée.");
  }

  const nom = fichier.name.replace(/\.[^.]+$/, "") || "photo";

  return new File([jpeg], `${nom}.jpg`, { type: "image/jpeg" });
}

const ECHEC = "L'envoi de la pièce jointe a échoué.";

/** Why the server refused, as far as its answer can be read. */
async function refusDe(
  reponse: Response,
): Promise<Partial<Pick<Refus, "erreur" | "code">>> {
  return reponse.json().catch(() => ({}));
}

function enJson(corps: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corps),
  };
}

/**
 * Send the attachment; returns `null` if all is well, otherwise the error.
 *
 * Three steps: the server gives a signed upload link for this file, the
 * browser sends the file straight to the storage (without going through
 * Vercel, limited to 4.5 MB), then the server checks what was received.
 * `interventionId`: the visit it comes from, already saved.
 */
export async function envoyerPieceJointe(
  ficheId: string,
  fichier: File,
  nom: string,
  interventionId: string | null = null,
): Promise<string | null> {
  const pret = await preparerFichier(fichier);

  const autorisation = await fetch(
    "/api/pieces-jointes/envoi",
    enJson({ ficheId, interventionId, type: pret.type, taille: pret.size }),
  );

  if (!autorisation.ok) {
    return (await refusDe(autorisation)).erreur ?? ECHEC;
  }

  const { cle, url, enTetes } = (await autorisation.json()) as {
    cle: string;
    url: string;
    enTetes: Record<string, string>;
  };

  const envoi = await fetch(url, {
    method: "PUT",
    headers: enTetes,
    body: pret,
  }).catch(() => null);

  if (!envoi?.ok) {
    return ECHEC;
  }

  const confirmation = await fetch(
    "/api/pieces-jointes",
    enJson({ ficheId, interventionId, cle, nom, nomFichier: fichier.name }),
  );

  if (confirmation.ok) {
    return null;
  }

  const { code, erreur } = await refusDe(confirmation);

  // Confirmed twice, the first answer being lost: the file is there. The code,
  // not the status: another conflict stays an error.
  return code === "deja-enregistre" ? null : (erreur ?? ECHEC);
}
