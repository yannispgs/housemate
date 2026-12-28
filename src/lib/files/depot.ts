/**
 * Attach a file to a fiche (an object's invoice), and if need be to one of its
 * visits (a prescription), in two steps:
 *
 * 1. `autoriserEnvoi`: is the announced file acceptable, the fiche visible to
 *    the signed-in person, the visit one of its own, the quota respected? If
 *    so, a signed upload link to the storage's waiting area, valid 5 minutes,
 *    for this type and this size only.
 * 2. `confirmerEnvoi`: once the browser has sent the file, the server reads
 *    again what the storage REALLY received (size, type, first bytes) without
 *    trusting the browser, copies it to the fiches' area, and records it.
 *
 * Pure logic: the database, the storage and the random identifier are
 * injected. A failure leaves at worst an orphan object in the storage (erased
 * after a day in the waiting area), never a row that points to nothing.
 */
import { z } from "zod";
import {
  cleEnAttente,
  lireCleEnAttente,
  OCTETS_SIGNATURE,
  QUOTA_FOYER,
  type Stockage,
  signatureConforme,
  TAILLE_MAX,
  verifierFichier,
  ZONE_ATTENTE,
} from "@/lib/files/r2";

export interface DepotDeps {
  ficheVisible(ficheId: string): Promise<boolean>;
  /** Is this intervention one of this fiche's? */
  interventionDeFiche(
    ficheId: string,
    interventionId: string,
  ): Promise<boolean>;
  /** The volume of the attachments already recorded by the household. */
  volumeFoyer(): Promise<number>;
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

const PLEIN: Refus = {
  ok: false,
  statut: 413,
  erreur: "L'espace des pièces jointes du foyer est plein (2 Go).",
};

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

/**
 * Can the household receive `taille` more bytes? The uploads waiting count
 * too: asking for links without ever confirming does not get around the
 * quota.
 */
async function place(taille: number, deps: DepotDeps): Promise<boolean> {
  const [enregistre, enAttente] = await Promise.all([
    deps.volumeFoyer(),
    deps.stockage.volume(ZONE_ATTENTE),
  ]);

  return enregistre + enAttente + taille <= QUOTA_FOYER;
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

  if (!(await place(taille, deps))) {
    return PLEIN;
  }

  const cle = cleEnAttente(id.data, verification.type, deps.identifiant());

  return {
    ok: true,
    cle,
    url: await deps.stockage.lienDEnvoi(cle, verification.type, taille),
  };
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
    return {
      ok: false,
      statut: 400,
      erreur: "Le fichier n'est pas arrivé. Réessaie.",
    };
  }

  // The upload link already fixes the type and the size; what was received is
  // still read again, then the content itself.
  const conforme =
    recu.type === attente.type &&
    recu.taille > 0 &&
    recu.taille <= TAILLE_MAX &&
    signatureConforme(
      attente.type,
      await deps.stockage.debut(source, OCTETS_SIGNATURE),
    );

  if (!conforme) {
    await deps.stockage.supprimer(source);

    return {
      ok: false,
      statut: 400,
      erreur: "Ce fichier n'est pas une photo ou un PDF valide.",
    };
  }

  // The waiting upload is already counted in the storage's volume.
  if (!(await place(0, deps))) {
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
    interventionId: visite.data ?? null,
  });
  // Harmless if this fails: the waiting area empties itself.
  await deps.stockage.supprimer(source).catch(() => undefined);

  return { ok: true, id: piece };
}
