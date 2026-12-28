/**
 * Attach a file to a fiche (an object's invoice), and if need be to one of its
 * visits (a prescription), in two steps:
 *
 * 1. `autoriserEnvoi`: is the announced file acceptable, the fiche visible to
 *    the signed-in person, the visit one of its own, the quota respected? If
 *    so, its room is reserved, and a signed upload link to the storage's
 *    waiting area is given, valid 5 minutes, for this type and this size only.
 * 2. `confirmerEnvoi`: once the browser has sent the file, the server reads
 *    again what the storage REALLY received (size, type, first bytes) without
 *    trusting the browser, stores it in the fiches' area, and records it. A
 *    PDF is copied on the storage side. A photo is read whole, stripped of its
 *    metadata (GPS position, EXIF, XMP… `metadonnees.ts`: the browser does it
 *    too, but a direct call to the API would bypass it) and the CLEANED bytes
 *    are written; the pending object is never copied raw. A photo whose
 *    structure cannot be read is refused like a wrong signature.
 *
 * Pure logic: the database, the storage and the random identifier are
 * injected. A failure never leaves a row that points to nothing: the row is
 * written last. It leaves at worst an orphan object in the storage. In the
 * waiting area, it is erased after a day. In `fiches/`, when the database
 * fails after the write, it may stay: the app never confirms the same key
 * again by itself, a new attempt takes a new key. A file already recorded is
 * never written again: its upload link lives a few minutes more, and could
 * bring other content to confirm under the same key.
 */
import { z } from "zod";
import { estPhoto, nettoyerMetadonnees } from "@/lib/files/metadonnees";
import {
  cleEnAttente,
  lireCleEnAttente,
  OCTETS_SIGNATURE,
  type Stockage,
  signatureConforme,
  TAILLE_MAX,
  type TypeAccepte,
  verifierFichier,
} from "@/lib/files/r2";

export interface DepotDeps {
  ficheVisible(ficheId: string): Promise<boolean>;
  /** Is this intervention one of this fiche's? */
  interventionDeFiche(
    ficheId: string,
    interventionId: string,
  ): Promise<boolean>;
  /**
   * Reserve this upload's room in the household's quota, `false` if there is
   * none. The same key again: the same reservation.
   */
  reserver(cle: string, taille: number): Promise<boolean>;
  /**
   * Is a file already recorded at this final key? Asked once `reserver` holds
   * the lock of the household, so a confirmation of the same upload running at
   * the same time is over, and seen.
   */
  dejaEnregistree(cle: string): Promise<boolean>;
  /** The upload is saved: it now counts as an attachment. */
  liberer(cle: string): Promise<void>;
  enregistrer(piece: {
    ficheId: string;
    nom: string;
    typeMime: string;
    taille: number;
    cle: string;
    interventionId: string | null;
  }): Promise<string>;
  readonly stockage: Stockage;
  identifiant(): string;
}

export type Refus = {
  readonly ok: false;
  readonly statut: number;
  readonly erreur: string;
  /** Only for the refusal the browser must tell apart: the file is saved. */
  readonly code?: "deja-enregistre";
};

export type ResultatAutorisation =
  | { readonly ok: true; readonly cle: string; readonly url: string }
  | Refus;

export type ResultatConfirmation =
  | { readonly ok: true; readonly id: string }
  | Refus;

const ficheId = z.uuid();
/** Absent: the file is attached to the fiche alone. */
const interventionId = z.uuid().nullish();

const INTROUVABLE: Refus = {
  ok: false,
  statut: 404,
  erreur: "Fiche introuvable.",
};

const VISITE_INTROUVABLE: Refus = {
  ok: false,
  statut: 404,
  erreur: "Visite introuvable sur cette fiche.",
};

const INVALIDE: Refus = {
  ok: false,
  statut: 400,
  erreur: "Ce fichier n'est pas une photo ou un PDF valide.",
};

const PLEIN: Refus = {
  ok: false,
  statut: 413,
  erreur: "L'espace des pièces jointes du foyer est plein (2 Go).",
};

const DEJA_ENREGISTRE: Refus = {
  ok: false,
  statut: 409,
  erreur: "Ce fichier est déjà enregistré.",
  code: "deja-enregistre",
};

/** Refuses an upload and erases it. Its reservation is left as it is. */
async function ecarter(
  source: string,
  refus: Refus,
  deps: DepotDeps,
): Promise<Refus> {
  await deps.stockage.supprimer(source);

  return refus;
}

/** The name displayed: the one given, otherwise the file's, shortened. */
export function nomAffiche(donne: string | null, fichier: string): string {
  const nom = (donne ?? "").trim() || fichier.trim() || "Pièce jointe";

  // By character, so as not to cut an emoji in half.
  return [...nom].slice(0, 120).join("");
}

/**
 * What forbids attaching to this fiche, and to this visit if there is one;
 * `null` if nothing does. The database refuses another fiche's visit too, but
 * with an exception.
 */
async function refusDeCible(
  fiche: string,
  intervention: string | null,
  deps: DepotDeps,
): Promise<Refus | null> {
  // Someone else's private fiche, or another household's, is invisible: same
  // answer as a fiche that does not exist.
  if (!(await deps.ficheVisible(fiche))) {
    return INTROUVABLE;
  }

  if (
    intervention !== null &&
    !(await deps.interventionDeFiche(fiche, intervention))
  ) {
    return VISITE_INTROUVABLE;
  }

  return null;
}

export async function autoriserEnvoi(
  demande: {
    readonly ficheId: unknown;
    readonly interventionId?: unknown;
    readonly type: unknown;
    readonly taille: unknown;
  },
  deps: DepotDeps,
): Promise<ResultatAutorisation> {
  const id = ficheId.safeParse(demande.ficheId);
  const visite = interventionId.safeParse(demande.interventionId);

  if (!id.success || !visite.success) {
    return { ok: false, statut: 400, erreur: "Fiche ou fichier manquant." };
  }

  const verification = verifierFichier({
    type: typeof demande.type === "string" ? demande.type : "",
    size: typeof demande.taille === "number" ? demande.taille : 0,
  });

  if (!verification.ok) {
    return { ok: false, statut: 400, erreur: verification.erreur };
  }

  const refus = await refusDeCible(id.data, visite.data ?? null, deps);

  if (refus !== null) {
    return refus;
  }

  const taille = demande.taille as number;
  const cle = cleEnAttente(id.data, verification.type, deps.identifiant());

  // Reserved BEFORE signing: links requested without ever confirming, or all
  // at once, do not go around the quota.
  if (!(await deps.reserver(cle, taille))) {
    return PLEIN;
  }

  return {
    ok: true,
    cle,
    url: await deps.stockage.lienDEnvoi(cle, verification.type, taille),
  };
}

/** Is what the storage holds the announced file, judging by its first bytes? */
async function envoiConforme(
  source: string,
  type: TypeAccepte,
  recu: { readonly taille: number; readonly type: string },
  stockage: Stockage,
): Promise<boolean> {
  if (recu.type !== type || recu.taille <= 0 || recu.taille > TAILLE_MAX) {
    return false;
  }

  const debut = await stockage.debut(source, OCTETS_SIGNATURE);

  return debut !== null && signatureConforme(type, debut);
}

/**
 * Puts the checked upload in its final place: a PDF as is, a photo without its
 * metadata. The size stored, or `null` if the photo cannot be read.
 */
async function ranger(
  source: string,
  { type, definitive }: { type: TypeAccepte; definitive: string },
  taille: number,
  stockage: Stockage,
): Promise<number | null> {
  if (!estPhoto(type)) {
    await stockage.copier(source, definitive);

    return taille;
  }

  // Exactly what was measured and reserved, or nothing.
  const octets = await stockage.lire(source, taille);
  const propre = octets && nettoyerMetadonnees(type, octets);

  if (propre === null) {
    return null;
  }

  await stockage.ecrire(definitive, propre, type);

  return propre.length;
}

export async function confirmerEnvoi(
  demande: {
    readonly ficheId: unknown;
    readonly interventionId?: unknown;
    readonly cle: unknown;
    readonly nom: string | null;
    readonly nomFichier: string;
  },
  deps: DepotDeps,
): Promise<ResultatConfirmation> {
  const id = ficheId.safeParse(demande.ficheId);
  const visite = interventionId.safeParse(demande.interventionId);
  const attente =
    id.success && typeof demande.cle === "string"
      ? lireCleEnAttente(demande.cle, id.data)
      : null;

  if (!id.success || !visite.success || attente === null) {
    return { ok: false, statut: 400, erreur: "Envoi inconnu." };
  }

  const refus = await refusDeCible(id.data, visite.data ?? null, deps);

  if (refus !== null) {
    return refus;
  }

  const source = demande.cle as string;
  const recu = await deps.stockage.decrire(source);

  if (recu === null) {
    // A confirmation repeated after it succeeded (its answer was lost): the
    // upload is gone because the file is saved.
    if (await deps.dejaEnregistree(attente.definitive)) {
      return DEJA_ENREGISTRE;
    }

    return {
      ok: false,
      statut: 400,
      erreur: "Le fichier n'est pas arrivé. Réessaie.",
    };
  }

  // The upload link already fixes the type and the size; what was received is
  // still read again, then the content itself. Refused, here or below, the
  // upload keeps its reservation (unless its file is already saved): its link
  // could still serve once the object is erased.
  if (!(await envoiConforme(source, attente.type, recu, deps.stockage))) {
    return ecarter(source, INVALIDE, deps);
  }

  // Usually already reserved: only an expired reservation counts again. What
  // is stored is never bigger than what was received (but for one padding
  // byte, see `metadonnees.ts`), so this room is enough.
  if (!(await deps.reserver(source, recu.taille))) {
    return ecarter(source, PLEIN, deps);
  }

  if (await deps.dejaEnregistree(attente.definitive)) {
    // Just made again above, while the saved file already counts.
    await deps.liberer(source);

    return ecarter(source, DEJA_ENREGISTRE, deps);
  }

  const taille = await ranger(source, attente, recu.taille, deps.stockage);

  if (taille === null) {
    return ecarter(source, INVALIDE, deps);
  }

  const piece = await deps.enregistrer({
    ficheId: id.data,
    nom: nomAffiche(demande.nom, demande.nomFichier),
    typeMime: attente.type,
    taille,
    cle: attente.definitive,
    interventionId: visite.data ?? null,
  });
  await deps.liberer(source);
  // Harmless if this fails: the waiting area empties itself.
  await deps.stockage.supprimer(source).catch(() => undefined);

  return { ok: true, id: piece };
}
