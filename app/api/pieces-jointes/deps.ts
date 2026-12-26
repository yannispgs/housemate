import type { Tx } from "@/lib/data/store";
import {
  ajouterPieceJointe,
  interventionDeFiche,
  lireFiche,
  volumePiecesJointes,
} from "@/lib/data/store";
import type { DepotDeps } from "@/lib/files/depot";
import { stockageDesPieces } from "@/lib/files/server";

/** What the deposit needs, on behalf of the signed-in person (RLS). */
export function depotDeps(tx: Tx): DepotDeps {
  return {
    ficheVisible: async id => (await lireFiche(tx, id)) !== null,
    interventionDeFiche: (ficheId, interventionId) =>
      interventionDeFiche(tx, ficheId, interventionId),
    volumeFoyer: () => volumePiecesJointes(tx),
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
