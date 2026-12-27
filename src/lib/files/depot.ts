/**
 * Attach a file to a fiche (an object's invoice), in two steps:
 *
 * 1. `autoriserEnvoi`: is the announced file acceptable, the fiche visible to
 *    the signed-in person, the quota respected? If so, its room is reserved,
 *    and a signed upload link to the storage's waiting area is given, valid
 *    5 minutes, for this type and this size only.
 * 2. `confirmerEnvoi`: once the browser has sent the file, the server reads
 *    back what the storage REALLY received (size, type, first bytes) without
 *    believing the browser, copies it to the fiches area, and saves it.
 *
 * Pure logic: the database, the storage and the random id are injected. A
 * failure leaves at worst an orphan object in the storage (erased after a day
 * in the waiting area), never a row that points to nothing.
 */
import { z } from "zod";
import {
  cleEnAttente,
  lireCleEnAttente,
  OCTETS_SIGNATURE,
  type Stockage,
  signatureConforme,
  TAILLE_MAX,
  verifierFichier,
} from "@/lib/files/r2";

export interface DepotDeps {
  ficheVisible(ficheId: string): Promise<boolean>;
  /**
   * Reserve this upload's room in the household's quota, `false` if there is
   * none. The same key again: the same reservation.
   */
  reserver(cle: string, taille: number): Promise<boolean>;
  /** The upload is saved: it now counts as an attachment. */
  liberer(cle: string): Promise<void>;
  enregistrer(piece: {
    ficheId: string;
    nom: string;
    typeMime: string;
    taille: number;
    cle: string;
  }): Promise<string>;
  readonly stockage: Stockage;
  identifiant(): string;
}

export type Refus = {
  readonly ok: false;
  readonly statut: number;
  readonly erreur: string;
};

export type ResultatAutorisation =
  | { readonly ok: true; readonly cle: string; readonly url: string }
  | Refus;

export type ResultatConfirmation =
  | { readonly ok: true; readonly id: string }
  | Refus;

const ficheId = z.uuid();

const INTROUVABLE: Refus = {
  ok: false,
  statut: 404,
  erreur: "Fiche introuvable.",
};

const PLEIN: Refus = {
  ok: false,
  statut: 413,
  erreur: "L'espace des pièces jointes du foyer est plein (2 Go).",
};

/** The displayed name: the one given, otherwise the file's, shortened. */
export function nomAffiche(donne: string | null, fichier: string): string {
  const nom = (donne ?? "").trim() || fichier.trim() || "Pièce jointe";

  return nom.slice(0, 120);
}

export async function autoriserEnvoi(
  demande: {
    readonly ficheId: unknown;
    readonly type: unknown;
    readonly taille: unknown;
  },
  deps: DepotDeps,
): Promise<ResultatAutorisation> {
  const id = ficheId.safeParse(demande.ficheId);

  if (!id.success) {
    return { ok: false, statut: 400, erreur: "Fiche ou fichier manquant." };
  }

  const verification = verifierFichier({
    type: typeof demande.type === "string" ? demande.type : "",
    size: typeof demande.taille === "number" ? demande.taille : 0,
  });

  if (!verification.ok) {
    return { ok: false, statut: 400, erreur: verification.erreur };
  }

  // Someone else's private fiche, or another household's, is invisible: same
  // answer as a fiche that does not exist.
  if (!(await deps.ficheVisible(id.data))) {
    return INTROUVABLE;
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

export async function confirmerEnvoi(
  demande: {
    readonly ficheId: unknown;
    readonly cle: unknown;
    readonly nom: string | null;
    readonly nomFichier: string;
  },
  deps: DepotDeps,
): Promise<ResultatConfirmation> {
  const id = ficheId.safeParse(demande.ficheId);
  const attente =
    id.success && typeof demande.cle === "string"
      ? lireCleEnAttente(demande.cle, id.data)
      : null;

  if (!id.success || attente === null) {
    return { ok: false, statut: 400, erreur: "Envoi inconnu." };
  }

  if (!(await deps.ficheVisible(id.data))) {
    return INTROUVABLE;
  }

  const source = demande.cle as string;
  const recu = await deps.stockage.decrire(source);

  if (recu === null) {
    return {
      ok: false,
      statut: 400,
      erreur: "Le fichier n'est pas arrivé. Réessaie.",
    };
  }

  // The upload link already fixes the type and the size; what was received is
  // read back all the same, then the content itself.
  const conforme =
    recu.type === attente.type &&
    recu.taille > 0 &&
    recu.taille <= TAILLE_MAX &&
    signatureConforme(
      attente.type,
      await deps.stockage.debut(source, OCTETS_SIGNATURE),
    );

  // Refused, here or below, the upload keeps its reservation: its link could
  // still serve once the object is erased.
  if (!conforme) {
    await deps.stockage.supprimer(source);

    return {
      ok: false,
      statut: 400,
      erreur: "Ce fichier n'est pas une photo ou un PDF valide.",
    };
  }

  // Usually already reserved: only an expired reservation counts again.
  if (!(await deps.reserver(source, recu.taille))) {
    await deps.stockage.supprimer(source);

    return PLEIN;
  }

  await deps.stockage.copier(source, attente.definitive);
  const piece = await deps.enregistrer({
    ficheId: id.data,
    nom: nomAffiche(demande.nom, demande.nomFichier),
    typeMime: attente.type,
    taille: recu.taille,
    cle: attente.definitive,
  });
  await deps.liberer(source);
  // Harmless if it fails: the waiting area empties by itself.
  await deps.stockage.supprimer(source).catch(() => undefined);

  return { ok: true, id: piece };
}
