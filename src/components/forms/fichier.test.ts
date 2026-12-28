import { afterEach, describe, expect, it, vi } from "vitest";
import { envoyerPieceJointe } from "@/components/forms/fichier";

const LIEN = "https://r2.test/lien-signe";
const PDF = new File(["%PDF-1.7"], "scan.pdf", { type: "application/pdf" });

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The server and the storage: only the confirmation's answer changes. */
function stub(confirmation: Response) {
  const reponses = new Map([
    [
      "/api/pieces-jointes/envoi",
      Response.json({ cle: "attente/abc.pdf", url: LIEN, enTetes: {} }),
    ],
    [LIEN, new Response(null)],
    ["/api/pieces-jointes", confirmation],
  ]);
  const fetchMock = vi.fn((adresse: string) =>
    Promise.resolve(reponses.get(adresse) as Response),
  );
  vi.stubGlobal("fetch", fetchMock);

  return () => fetchMock.mock.calls.map(([adresse]) => adresse);
}

describe("envoyerPieceJointe", () => {
  it("demande un lien, envoie le fichier, puis confirme", async () => {
    const appels = stub(Response.json({ id: "piece-1" }, { status: 201 }));

    expect(await envoyerPieceJointe("fiche-1", PDF, "Facture")).toBeNull();
    expect(appels()).toEqual([
      "/api/pieces-jointes/envoi",
      LIEN,
      "/api/pieces-jointes",
    ]);
  });

  it("⚠️ tient pour réussi un fichier déjà enregistré", async () => {
    stub(
      Response.json(
        { erreur: "Ce fichier est déjà enregistré.", code: "deja-enregistre" },
        { status: 409 },
      ),
    );

    expect(await envoyerPieceJointe("fiche-1", PDF, "Facture")).toBeNull();
  });

  it.each([
    [
      "un autre conflit",
      Response.json({ erreur: "Autre conflit." }, { status: 409 }),
      "Autre conflit.",
    ],
    [
      "un refus",
      Response.json({ erreur: "Fiche introuvable." }, { status: 404 }),
      "Fiche introuvable.",
    ],
    [
      "une réponse illisible",
      new Response("<html>", { status: 502 }),
      "L'envoi de la pièce jointe a échoué.",
    ],
  ])("⚠️ %s reste une erreur", async (_cas, reponse, erreur) => {
    stub(reponse);

    expect(await envoyerPieceJointe("fiche-1", PDF, "Facture")).toBe(erreur);
  });
});
