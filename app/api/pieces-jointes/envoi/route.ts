import { enMonNom } from "@/lib/data/server";
import { autoriserEnvoi } from "@/lib/files/depot";
import { enTetesDEnvoi } from "@/lib/files/r2";
import { corps, depotDeps } from "../deps";

/**
 * Ask to send a file (JSON: `ficheId`, `type`, `taille`, and `interventionId`
 * for a visit's file). Returns a signed upload link, valid 5 minutes, and the
 * headers to send along. Session required by the proxy; rights checked under
 * the RLS.
 */
export async function POST(request: Request): Promise<Response> {
  const demande = await corps(request);
  const resultat = await enMonNom(tx =>
    autoriserEnvoi(
      {
        ficheId: demande.ficheId,
        interventionId: demande.interventionId,
        type: demande.type,
        taille: demande.taille,
      },
      depotDeps(tx),
    ),
  );

  return resultat.ok
    ? Response.json(
        {
          cle: resultat.cle,
          url: resultat.url,
          enTetes: enTetesDEnvoi(demande.type as string),
        },
        { status: 201, headers: { "cache-control": "no-store" } },
      )
    : Response.json({ erreur: resultat.erreur }, { status: resultat.statut });
}
