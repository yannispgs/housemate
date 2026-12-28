import { enMonNom } from "@/lib/data/server";
import { confirmerEnvoi } from "@/lib/files/depot";
import { corps, depotDeps } from "./deps";

/**
 * Confirm an upload (JSON: `ficheId`, `cle`, `nom`, `nomFichier`, and
 * `interventionId` for a visit's file): the server checks what the storage
 * received, then attaches the file to the fiche. Session required by the
 * proxy; rights checked under the RLS.
 */
export async function POST(request: Request): Promise<Response> {
  const demande = await corps(request);
  const texte = (valeur: unknown) => (typeof valeur === "string" ? valeur : "");

  const resultat = await enMonNom(tx =>
    confirmerEnvoi(
      {
        ficheId: demande.ficheId,
        interventionId: demande.interventionId,
        cle: demande.cle,
        nom: texte(demande.nom),
        nomFichier: texte(demande.nomFichier),
      },
      depotDeps(tx),
    ),
  );

  return resultat.ok
    ? Response.json({ id: resultat.id }, { status: 201 })
    : Response.json(
        { erreur: resultat.erreur, code: resultat.code },
        { status: resultat.statut },
      );
}
