import { describe, expect, it, vi } from "vitest";
import {
  autoriserEnvoi,
  confirmerEnvoi,
  type DepotDeps,
  nomAffiche,
} from "@/lib/files/depot";
import { TAILLE_MAX } from "@/lib/files/r2";

const FICHE = "6f1c2c9e-5a5b-4e3e-9d3c-2b1f0a9e8d7c";
const ID = "0b8f8c51-3d2e-4f8a-9a63-0d1c2b3a4f5e";
const VISITE = "1c9d7e52-8a4b-4c6d-8e0f-3a2b1c0d9e8f";
const ATTENTE = `attente/fiches/${FICHE}/${ID}.pdf`;
const DEFINITIVE = `fiches/${FICHE}/${ID}.pdf`;
const PDF = new TextEncoder().encode("%PDF-1.7 la suite");
const ATTENTE_PHOTO = `attente/fiches/${FICHE}/${ID}.jpg`;
const DEFINITIVE_PHOTO = `fiches/${FICHE}/${ID}.jpg`;
const SECRET = "48.8566N 2.3522E";

/** A JPEG with a GPS position in its EXIF and a comment, then one scan. */
function jpegAvecGps(): Uint8Array {
  const segment = (marqueur: number, charge: string) => [
    0xff,
    marqueur,
    0,
    charge.length + 2,
    ...Array.from(charge, c => c.codePointAt(0) as number),
  ];

  return Uint8Array.from([
    0xff,
    0xd8,
    ...segment(0xe1, `Exif\0\0${SECRET}`),
    ...segment(0xfe, "chez les Dupont"),
    ...segment(0xdb, "tables"),
    ...segment(0xda, "scan"),
    0x12,
    0xff,
    0x00,
    0x34,
    0xff,
    0xd9,
    ...Array.from("apres la fin", c => c.codePointAt(0) as number),
  ]);
}

/** Without the EXIF, the comment and what follows the end. */
const JPEG_PROPRE = Uint8Array.from([
  0xff,
  0xd8,
  ...[
    0xff,
    0xdb,
    0,
    8,
    ...Array.from("tables", c => c.codePointAt(0) as number),
  ],
  ...[0xff, 0xda, 0, 6, ...Array.from("scan", c => c.codePointAt(0) as number)],
  ...[0x12, 0xff, 0x00, 0x34, 0xff, 0xd9],
]);

function deps(
  options: {
    visible?: boolean;
    place?: boolean;
    visite?: boolean;
    enregistree?: boolean;
    recu?: { taille: number; type: string } | null;
    debut?: Uint8Array | null;
    lu?: Uint8Array | null;
  } = {},
) {
  const d = {
    ficheVisible: vi.fn(() => Promise.resolve(options.visible ?? true)),
    interventionDeFiche: vi.fn(() => Promise.resolve(options.visite ?? true)),
    reserver: vi.fn(() => Promise.resolve(options.place ?? true)),
    dejaEnregistree: vi.fn(() => Promise.resolve(options.enregistree ?? false)),
    liberer: vi.fn(() => Promise.resolve()),
    enregistrer: vi.fn(() => Promise.resolve("piece-1")),
    stockage: {
      lienDEnvoi: vi.fn(() => Promise.resolve("https://r2/lien-signe")),
      decrire: vi.fn(() =>
        Promise.resolve(
          options.recu === undefined
            ? { taille: 2048, type: "application/pdf" }
            : options.recu,
        ),
      ),
      debut: vi.fn(() =>
        Promise.resolve(options.debut === undefined ? PDF : options.debut),
      ),
      lire: vi.fn(() =>
        Promise.resolve(options.lu === undefined ? PDF : options.lu),
      ),
      ecrire: vi.fn(() => Promise.resolve()),
      copier: vi.fn(() => Promise.resolve()),
      supprimer: vi.fn(() => Promise.resolve()),
      lienDeLecture: vi.fn(),
    },
    identifiant: () => ID,
  } satisfies DepotDeps;

  return d;
}

/** What the storage holds for a photo: its description and its bytes. */
function recuPhoto(octets: Uint8Array) {
  return {
    recu: { taille: octets.length, type: "image/jpeg" },
    debut: octets.subarray(0, 12),
    lu: octets,
  };
}

const demande = (champs: Record<string, unknown> = {}) => ({
  ficheId: FICHE,
  type: "application/pdf",
  taille: 2048,
  ...champs,
});

describe("autoriserEnvoi", () => {
  it("donne un lien d'envoi vers la zone d'attente, pour ce type et cette taille", async () => {
    const d = deps();

    expect(await autoriserEnvoi(demande(), d)).toEqual({
      ok: true,
      cle: ATTENTE,
      url: "https://r2/lien-signe",
    });
    expect(d.stockage.lienDEnvoi).toHaveBeenCalledWith(
      ATTENTE,
      "application/pdf",
      2048,
    );
    expect(d.reserver).toHaveBeenCalledWith(ATTENTE, 2048);
  });

  it("⚠️ ne signe rien pour une fiche invisible, et ne dit pas pourquoi", async () => {
    const d = deps({ visible: false });

    expect(await autoriserEnvoi(demande(), d)).toEqual({
      ok: false,
      statut: 404,
      erreur: "Fiche introuvable.",
    });
    expect(d.stockage.lienDEnvoi).not.toHaveBeenCalled();
  });

  it.each([
    [{ type: "text/html" }],
    [{ type: 42 }],
    [{ taille: TAILLE_MAX + 1 }],
    [{ taille: "2048" }],
    [{ ficheId: "x" }],
    [{ interventionId: "x" }],
  ])("refuse %o avant toute autre chose", async champs => {
    const d = deps();

    expect(await autoriserEnvoi(demande(champs), d)).toMatchObject({
      ok: false,
      statut: 400,
    });
    expect(d.ficheVisible).not.toHaveBeenCalled();
  });

  it("⚠️ ne signe rien sans place réservée dans le quota du foyer", async () => {
    const d = deps({ place: false });

    expect(await autoriserEnvoi(demande(), d)).toMatchObject({
      ok: false,
      statut: 413,
    });
    expect(d.stockage.lienDEnvoi).not.toHaveBeenCalled();
  });
});

describe("confirmerEnvoi", () => {
  const confirmation = (champs: Record<string, unknown> = {}) => ({
    ficheId: FICHE,
    cle: ATTENTE,
    nom: "Facture",
    nomFichier: "scan.pdf",
    ...champs,
  });

  it("vérifie ce qui a été reçu, le range dans la fiche et l'enregistre", async () => {
    const d = deps();

    expect(await confirmerEnvoi(confirmation(), d)).toEqual({
      ok: true,
      id: "piece-1",
    });
    expect(d.stockage.copier).toHaveBeenCalledWith(ATTENTE, DEFINITIVE);
    // A PDF is not read: it is copied on the storage side.
    expect(d.stockage.lire).not.toHaveBeenCalled();
    expect(d.stockage.ecrire).not.toHaveBeenCalled();
    expect(d.enregistrer).toHaveBeenCalledWith({
      ficheId: FICHE,
      nom: "Facture",
      typeMime: "application/pdf",
      taille: 2048,
      cle: DEFINITIVE,
      interventionId: null,
    });
    expect(d.stockage.supprimer).toHaveBeenCalledWith(ATTENTE);
    expect(d.reserver).toHaveBeenCalledWith(ATTENTE, 2048);
    expect(d.liberer).toHaveBeenCalledWith(ATTENTE);
  });

  it.each([
    [{ cle: 42 }],
    [{ cle: DEFINITIVE }],
    [{ cle: `attente/fiches/${ID}/${ID}.pdf` }],
    [{ ficheId: "x" }],
    [{ interventionId: 42 }],
  ])(
    "⚠️ refuse une clé qu'il n'a pas produite pour cette fiche : %o",
    async champs => {
      const d = deps();

      expect(await confirmerEnvoi(confirmation(champs), d)).toEqual({
        ok: false,
        statut: 400,
        erreur: "Envoi inconnu.",
      });
      expect(d.stockage.decrire).not.toHaveBeenCalled();
    },
  );

  it("⚠️ ne confirme rien pour une fiche invisible", async () => {
    const d = deps({ visible: false });

    expect(await confirmerEnvoi(confirmation(), d)).toMatchObject({
      statut: 404,
    });
    expect(d.stockage.decrire).not.toHaveBeenCalled();
  });

  it("signale un fichier qui n'est pas arrivé", async () => {
    const d = deps({ recu: null });

    expect(await confirmerEnvoi(confirmation(), d)).toMatchObject({
      ok: false,
      statut: 400,
      erreur: expect.stringMatching(/pas arrivé/),
    });
    expect(d.enregistrer).not.toHaveBeenCalled();
  });

  it.each([
    [
      "un contenu qui ment sur son type",
      {
        debut: new TextEncoder().encode("<html><script>"),
      },
    ],
    [
      "un autre type que celui de la clé",
      {
        recu: { taille: 2048, type: "text/html" },
      },
    ],
    ["un contenu compressé par l'expéditeur", { debut: null }],
    ["un fichier vide", { recu: { taille: 0, type: "application/pdf" } }],
    [
      "un fichier trop gros",
      {
        recu: { taille: TAILLE_MAX + 1, type: "application/pdf" },
      },
    ],
  ])("⚠️ refuse et efface %s", async (_cas, options) => {
    const d = deps(options);

    expect(await confirmerEnvoi(confirmation(), d)).toMatchObject({
      ok: false,
      statut: 400,
    });
    expect(d.stockage.supprimer).toHaveBeenCalledWith(ATTENTE);
    expect(d.stockage.copier).not.toHaveBeenCalled();
    expect(d.enregistrer).not.toHaveBeenCalled();
    // Its link may still serve: its room stays reserved.
    expect(d.liberer).not.toHaveBeenCalled();
  });

  it("refuse et efface si le quota a été dépassé entre-temps", async () => {
    const d = deps({ place: false });

    expect(await confirmerEnvoi(confirmation(), d)).toMatchObject({
      statut: 413,
    });
    expect(d.stockage.supprimer).toHaveBeenCalledWith(ATTENTE);
    expect(d.enregistrer).not.toHaveBeenCalled();
  });

  it("n'enregistre pas un fichier que le stockage n'a pas pu ranger", async () => {
    const d = deps();
    d.stockage.copier.mockRejectedValueOnce(new Error("HTTP 500"));

    await expect(confirmerEnvoi(confirmation(), d)).rejects.toThrow(/500/);
    expect(d.enregistrer).not.toHaveBeenCalled();
  });

  it("reste confirmé si l'effacement de l'attente échoue", async () => {
    const d = deps();
    d.stockage.supprimer.mockRejectedValueOnce(new Error("HTTP 500"));

    expect(await confirmerEnvoi(confirmation(), d)).toEqual({
      ok: true,
      id: "piece-1",
    });
  });
});

describe("confirmerEnvoi d'une photo", () => {
  const confirmation = (champs: Record<string, unknown> = {}) => ({
    ficheId: FICHE,
    cle: ATTENTE_PHOTO,
    nom: "Facture",
    nomFichier: "IMG_0042.jpg",
    ...champs,
  });

  it("⚠️ écrit la photo SANS ses métadonnées à sa place définitive, sans jamais copier l'envoi tel quel", async () => {
    const source = jpegAvecGps();
    const d = deps(recuPhoto(source));

    expect(await confirmerEnvoi(confirmation(), d)).toEqual({
      ok: true,
      id: "piece-1",
    });
    expect(d.stockage.lire).toHaveBeenCalledWith(ATTENTE_PHOTO, source.length);
    expect(d.stockage.ecrire).toHaveBeenCalledExactlyOnceWith(
      DEFINITIVE_PHOTO,
      JPEG_PROPRE,
      "image/jpeg",
    );
    expect(d.stockage.copier).not.toHaveBeenCalled();
    expect(Buffer.from(JPEG_PROPRE).includes(SECRET)).toBe(false);
    expect(Buffer.from(source).includes(SECRET)).toBe(true);
    expect(d.stockage.supprimer).toHaveBeenCalledWith(ATTENTE_PHOTO);
  });

  it("enregistre la taille de la photo nettoyée, et libère l'envoi", async () => {
    const source = jpegAvecGps();
    const d = deps(recuPhoto(source));

    await confirmerEnvoi(confirmation(), d);

    expect(JPEG_PROPRE.length).toBeLessThan(source.length);
    expect(d.enregistrer).toHaveBeenCalledWith({
      ficheId: FICHE,
      nom: "Facture",
      typeMime: "image/jpeg",
      taille: JPEG_PROPRE.length,
      cle: DEFINITIVE_PHOTO,
      interventionId: null,
    });
    // The room reserved is the received size: never smaller than the cleaned.
    expect(d.reserver).toHaveBeenCalledWith(ATTENTE_PHOTO, source.length);
    expect(d.liberer).toHaveBeenCalledWith(ATTENTE_PHOTO);
  });

  it("⚠️ refuse comme une fausse signature une photo à la structure illisible", async () => {
    const tronquee = jpegAvecGps().subarray(0, 20);
    const d = deps(recuPhoto(tronquee));

    expect(await confirmerEnvoi(confirmation(), d)).toEqual({
      ok: false,
      statut: 400,
      erreur: "Ce fichier n'est pas une photo ou un PDF valide.",
    });
    expect(d.stockage.supprimer).toHaveBeenCalledWith(ATTENTE_PHOTO);
    expect(d.stockage.ecrire).not.toHaveBeenCalled();
    expect(d.stockage.copier).not.toHaveBeenCalled();
    expect(d.enregistrer).not.toHaveBeenCalled();
    expect(d.liberer).not.toHaveBeenCalled();
  });

  it("⚠️ refuse un objet qui n'a plus la taille mesurée, ou compressé", async () => {
    const d = deps({ ...recuPhoto(jpegAvecGps()), lu: null });

    expect(await confirmerEnvoi(confirmation(), d)).toMatchObject({
      ok: false,
      statut: 400,
    });
    expect(d.stockage.ecrire).not.toHaveBeenCalled();
    expect(d.stockage.supprimer).toHaveBeenCalledWith(ATTENTE_PHOTO);
  });

  it("ne lit rien quand le quota est dépassé", async () => {
    const d = deps({ ...recuPhoto(jpegAvecGps()), place: false });

    expect(await confirmerEnvoi(confirmation(), d)).toMatchObject({
      statut: 413,
    });
    expect(d.stockage.lire).not.toHaveBeenCalled();
    expect(d.stockage.supprimer).toHaveBeenCalledWith(ATTENTE_PHOTO);
  });

  it("⚠️ n'enregistre rien si la photo ne peut être ni lue ni écrite", async () => {
    const lecture = deps(recuPhoto(jpegAvecGps()));
    lecture.stockage.lire.mockRejectedValueOnce(new Error("HTTP 500"));
    const ecriture = deps(recuPhoto(jpegAvecGps()));
    ecriture.stockage.ecrire.mockRejectedValueOnce(new Error("HTTP 503"));

    await expect(confirmerEnvoi(confirmation(), lecture)).rejects.toThrow(
      /500/,
    );
    await expect(confirmerEnvoi(confirmation(), ecriture)).rejects.toThrow(
      /503/,
    );

    for (const d of [lecture, ecriture]) {
      expect(d.enregistrer).not.toHaveBeenCalled();
      expect(d.liberer).not.toHaveBeenCalled();
      // Left to the waiting area, which empties itself.
      expect(d.stockage.supprimer).not.toHaveBeenCalled();
    }
  });
});

describe("⚠️ un fichier déjà enregistré ne se remplace pas", () => {
  // The upload link lives 5 minutes: other content, then a second confirmation.
  it.each([
    ["un PDF", ATTENTE, DEFINITIVE, {}],
    ["une photo", ATTENTE_PHOTO, DEFINITIVE_PHOTO, recuPhoto(jpegAvecGps())],
  ])("%s", async (_cas, cle, definitive, options) => {
    const d = deps({ ...options, enregistree: true });

    expect(
      await confirmerEnvoi(
        { ficheId: FICHE, cle, nom: "Facture", nomFichier: "scan" },
        d,
      ),
    ).toEqual({
      ok: false,
      statut: 409,
      erreur: "Ce fichier est déjà enregistré.",
      code: "deja-enregistre",
    });
    expect(d.dejaEnregistree).toHaveBeenCalledWith(definitive);
    // Only the lock taken by the reservation makes the answer certain.
    expect(d.dejaEnregistree).toHaveBeenCalledAfter(d.reserver);
    expect(d.stockage.ecrire).not.toHaveBeenCalled();
    expect(d.stockage.copier).not.toHaveBeenCalled();
    expect(d.enregistrer).not.toHaveBeenCalled();
    // The saved file already counts: not a second time as an upload.
    expect(d.liberer).toHaveBeenCalledExactlyOnceWith(cle);
    expect(d.liberer).toHaveBeenCalledAfter(d.reserver);
    // The new content goes, the recorded file is not touched.
    expect(d.stockage.supprimer).toHaveBeenCalledExactlyOnceWith(cle);
  });

  it("⚠️ une confirmation rejouée dit « déjà enregistré », pas « pas arrivé »", async () => {
    // The first one succeeded, and erased the upload.
    const d = deps({ recu: null, enregistree: true });

    expect(
      await confirmerEnvoi(
        { ficheId: FICHE, cle: ATTENTE, nom: "Facture", nomFichier: "scan" },
        d,
      ),
    ).toMatchObject({ statut: 409, code: "deja-enregistre" });
    expect(d.dejaEnregistree).toHaveBeenCalledExactlyOnceWith(DEFINITIVE);
    expect(d.reserver).not.toHaveBeenCalled();
    expect(d.enregistrer).not.toHaveBeenCalled();
  });
});

describe("le fichier d'une visite (14/12/2026)", () => {
  const confirmation = {
    ficheId: FICHE,
    interventionId: VISITE,
    cle: ATTENTE,
    nom: "Ordonnance",
    nomFichier: "scan.pdf",
  };

  it("se joint à sa visite", async () => {
    const d = deps();

    expect(
      await autoriserEnvoi(demande({ interventionId: VISITE }), d),
    ).toMatchObject({ ok: true });
    expect(await confirmerEnvoi(confirmation, d)).toMatchObject({ ok: true });
    expect(d.interventionDeFiche).toHaveBeenCalledWith(FICHE, VISITE);
    expect(d.enregistrer).toHaveBeenCalledWith(
      expect.objectContaining({ interventionId: VISITE }),
    );
  });

  it("⚠️ est refusé, sans exception, si la visite est d'une autre fiche", async () => {
    const d = deps({ visite: false });
    const refus = {
      ok: false,
      statut: 404,
      erreur: "Visite introuvable sur cette fiche.",
    };

    expect(
      await autoriserEnvoi(demande({ interventionId: VISITE }), d),
    ).toEqual(refus);
    expect(await confirmerEnvoi(confirmation, d)).toEqual(refus);
    expect(d.stockage.lienDEnvoi).not.toHaveBeenCalled();
    expect(d.enregistrer).not.toHaveBeenCalled();
  });
});

describe("nomAffiche", () => {
  it("préfère le nom donné, puis celui du fichier", () => {
    expect(nomAffiche(" Facture ", "scan.pdf")).toBe("Facture");
    expect(nomAffiche(null, "scan.pdf")).toBe("scan.pdf");
    expect(nomAffiche("", "  ")).toBe("Pièce jointe");
    expect(nomAffiche("x".repeat(200), "")).toHaveLength(120);
    // An emoji at the limit stays whole.
    expect(nomAffiche(`${"x".repeat(119)}🐈🐈`, "")).toBe(
      `${"x".repeat(119)}🐈`,
    );
  });
});
