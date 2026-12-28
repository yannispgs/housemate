import type { Tx } from "@/lib/data/store";
import {
  ajouterPieceJointe,
  interventionDeFiche,
  libererEnvoi,
  lireFiche,
  pieceEnregistree,
  reserverEnvoi,
} from "@/lib/data/store";
import type { DepotDeps } from "@/lib/files/depot";
import { QUOTA_FOYER } from "@/lib/files/r2";
import { stockageDesPieces } from "@/lib/files/server";

/** What the deposit needs, on behalf of the signed-in person (RLS). */
export function depotDeps(tx: Tx): DepotDeps {
  return {
    ficheVisible: async id => (await lireFiche(tx, id)) !== null,
    interventionDeFiche: (ficheId, interventionId) =>
      interventionDeFiche(tx, ficheId, interventionId),
    reserver: (cle, taille) => reserverEnvoi(tx, cle, taille, QUOTA_FOYER),
    dejaEnregistree: cle => pieceEnregistree(tx, cle),
    liberer: cle => libererEnvoi(tx, cle),
    enregistrer: piece => ajouterPieceJointe(tx, piece),
    stockage: stockageDesPieces(),
    identifiant: () => crypto.randomUUID(),
  };
}

/** A request's JSON body, or an empty object if it is unreadable. */
export async function corps(
  request: Request,
): Promise<Record<string, unknown>> {
  const valeur: unknown = await request.json().catch(() => null);

  return typeof valeur === "object" && valeur !== null
    ? (valeur as Record<string, unknown>)
    : {};
}
