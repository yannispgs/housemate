import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleDe,
  cleEnAttente,
  creerStockage,
  enTetesDEnvoi,
  LIEN_SECONDES,
  lireCleEnAttente,
  r2Config,
  signatureConforme,
  TAILLE_MAX,
  verifierFichier,
} from "@/lib/files/r2";

const CONFIG = {
  endpoint: "https://compte.eu.r2.cloudflarestorage.com",
  bucket: "housemate-previews",
  accessKeyId: "cle",
  secretAccessKey: "secret",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("r2Config", () => {
  it("lit la configuration et retire la barre finale", () => {
    expect(
      r2Config({
        R2_ENDPOINT: `${CONFIG.endpoint}/`,
        R2_BUCKET: CONFIG.bucket,
        R2_ACCESS_KEY_ID: "cle",
        R2_SECRET_ACCESS_KEY: "secret",
      }),
    ).toEqual(CONFIG);
  });

  it("exige une adresse HTTPS et un bucket", () => {
    expect(() => r2Config({ R2_ENDPOINT: "http://x", R2_BUCKET: "b" })).toThrow(
      /HTTPS/,
    );
    expect(() => r2Config({ R2_ENDPOINT: CONFIG.endpoint })).toThrow(
      /R2_BUCKET/,
    );
  });

  it("exige les clés, posées par le foyer", () => {
    expect(() =>
      r2Config({ R2_ENDPOINT: CONFIG.endpoint, R2_BUCKET: "b" }),
    ).toThrow(/R2_ACCESS_KEY_ID/);
  });
});

describe("verifierFichier", () => {
  it.each([
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/pdf",
  ])("accepte %s", type => {
    expect(verifierFichier({ type, size: 1000 })).toEqual({ ok: true, type });
  });

  it.each([
    [{ type: "text/html", size: 10 }, /photos .* et les PDF/],
    [{ type: "application/pdf", size: 0 }, /vide/],
    [{ type: "application/pdf", size: 1.5 }, /vide/],
    [{ type: "application/pdf", size: TAILLE_MAX + 1 }, /25 Mo/],
  ])("refuse %o", (fichier, message) => {
    expect(verifierFichier(fichier)).toEqual({
      ok: false,
      erreur: expect.stringMatching(message),
    });
  });

  it("accepte un fichier de 25 Mo tout juste", () => {
    expect(
      verifierFichier({ type: "application/pdf", size: TAILLE_MAX }).ok,
    ).toBe(true);
  });
});

describe("signatureConforme", () => {
  const octets = (...o: number[]) => new Uint8Array(o);
  const texte = (t: string) => new TextEncoder().encode(t);

  it.each([
    ["image/jpeg", octets(0xff, 0xd8, 0xff, 0xe0)],
    ["image/png", octets(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)],
    ["image/webp", texte("RIFF\u0001\u0002\u0003\u0004WEBP")],
    ["application/pdf", texte("%PDF-1.7")],
  ] as const)("reconnaît %s", (type, debut) => {
    expect(signatureConforme(type, debut)).toBe(true);
  });

  it("⚠️ refuse un contenu qui ment sur son type", () => {
    expect(signatureConforme("application/pdf", texte("<html><script>"))).toBe(
      false,
    );
    expect(signatureConforme("image/png", texte("%PDF-1.7 et la suite"))).toBe(
      false,
    );
    expect(signatureConforme("image/webp", texte("RIFF1234WAVE"))).toBe(false);
  });

  it("refuse un fichier plus court que la signature", () => {
    expect(signatureConforme("application/pdf", texte("%PD"))).toBe(false);
  });
});

describe("clés", () => {
  const FICHE = "6f1c2c9e-5a5b-4e3e-9d3c-2b1f0a9e8d7c";
  const ID = "0b8f8c51-3d2e-4f8a-9a63-0d1c2b3a4f5e";

  it("range sous la fiche, avec un identifiant et non le nom d'origine", () => {
    expect(cleDe("fiche-1", "image/jpeg", "abc")).toBe(
      "fiches/fiche-1/abc.jpg",
    );
    expect(cleDe("fiche-1", "application/pdf", "abc")).toBe(
      "fiches/fiche-1/abc.pdf",
    );
  });

  it("relit une clé en attente et donne sa place définitive", () => {
    const cle = cleEnAttente(FICHE, "image/webp", ID);

    expect(cle).toBe(`attente/fiches/${FICHE}/${ID}.webp`);
    expect(lireCleEnAttente(cle, FICHE)).toEqual({
      type: "image/webp",
      definitive: `fiches/${FICHE}/${ID}.webp`,
    });
  });

  it.each([
    [`attente/fiches/${FICHE}/${ID}.pdf`, "autre-fiche"],
    [`fiches/${FICHE}/${ID}.pdf`, FICHE],
    [`attente/fiches/${FICHE}/../${ID}.pdf`, FICHE],
    [`attente/fiches/${FICHE}/${ID}.html`, FICHE],
  ])("⚠️ refuse %s pour la fiche %s", (cle, fiche) => {
    expect(lireCleEnAttente(cle, fiche)).toBeNull();
  });
});

describe("creerStockage", () => {
  type Appel = (req: Request) => Response;

  function stub(repondre: Appel = () => new Response(null, { status: 200 })) {
    const fetchMock = vi.fn((req: Request) => Promise.resolve(repondre(req)));
    vi.stubGlobal("fetch", fetchMock);

    return () => fetchMock.mock.calls.map(([req]) => req);
  }

  const BASE = "https://compte.eu.r2.cloudflarestorage.com/housemate-previews";

  it("⚠️ signe un lien d'envoi qui fige type, taille et non-écrasement", async () => {
    const lien = new URL(
      await creerStockage(CONFIG).lienDEnvoi(
        "attente/fiches/f/abc.pdf",
        "application/pdf",
        1234,
      ),
    );

    expect(lien.pathname).toBe("/housemate-previews/attente/fiches/f/abc.pdf");
    expect(lien.searchParams.get("X-Amz-Expires")).toBe(String(LIEN_SECONDES));
    expect(lien.searchParams.get("X-Amz-SignedHeaders")).toBe(
      "content-length;content-type;host;if-none-match",
    );
    expect(enTetesDEnvoi("application/pdf")).toEqual({
      "content-type": "application/pdf",
      "if-none-match": "*",
    });
  });

  it("décrit un objet, ou rien s'il n'existe pas", async () => {
    stub(req =>
      req.url.endsWith("absent.pdf")
        ? new Response(null, { status: 404 })
        : new Response(null, {
            status: 200,
            headers: { "content-length": "42", "content-type": "image/png" },
          }),
    );
    const stockage = creerStockage(CONFIG);

    expect(await stockage.decrire("a/present.png")).toEqual({
      taille: 42,
      type: "image/png",
    });
    expect(await stockage.decrire("a/absent.pdf")).toBeNull();
  });

  it("décrit un objet sans type comme de type vide", async () => {
    stub(() => {
      const r = new Response(null, { status: 200 });
      r.headers.delete("content-type");

      return r;
    });

    expect(await creerStockage(CONFIG).decrire("a/b.pdf")).toMatchObject({
      type: "",
    });
  });

  // 403 rather than 5xx: aws4fetch retries server errors on its own.
  it("signale un refus du stockage", async () => {
    stub(() => new Response(null, { status: 403 }));

    await expect(creerStockage(CONFIG).decrire("a/b.pdf")).rejects.toThrow(
      /HTTP 403/,
    );
    await expect(creerStockage(CONFIG).supprimer("a/b.pdf")).rejects.toThrow(
      /Suppression .* HTTP 403/,
    );
  });

  it("lit les premiers octets par une requête partielle", async () => {
    const appels = stub(
      () => new Response(new Uint8Array([1, 2, 3]), { status: 206 }),
    );

    expect(await creerStockage(CONFIG).debut("a/b.pdf", 12)).toEqual(
      new Uint8Array([1, 2, 3]),
    );
    expect(appels()[0]?.headers.get("range")).toBe("bytes=0-11");
  });

  it("lit un objet en entier", async () => {
    const appels = stub(
      () => new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }),
    );

    expect(await creerStockage(CONFIG).lire("a/b.jpg")).toEqual(
      new Uint8Array([1, 2, 3, 4]),
    );
    expect(appels()[0]?.method).toBe("GET");
    expect(appels()[0]?.url).toBe(`${BASE}/a/b.jpg`);
    expect(appels()[0]?.headers.get("range")).toBeNull();
  });

  it("écrit un objet sous son type, et signale un refus", async () => {
    const appels = stub();
    const stockage = creerStockage(CONFIG);

    await stockage.ecrire(
      "fiches/f/a b.jpg",
      new Uint8Array([1, 2, 3]),
      "image/jpeg",
    );

    const [ecriture] = appels();
    expect(ecriture?.method).toBe("PUT");
    expect(ecriture?.url).toBe(`${BASE}/fiches/f/a%20b.jpg`);
    expect(ecriture?.headers.get("content-type")).toBe("image/jpeg");
    expect(ecriture?.headers.get("if-none-match")).toBeNull();
    expect(ecriture?.headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256/);
    expect(
      new Uint8Array((await ecriture?.arrayBuffer()) as ArrayBuffer),
    ).toEqual(new Uint8Array([1, 2, 3]));

    stub(() => new Response(null, { status: 403 }));

    await expect(stockage.lire("a/b.jpg")).rejects.toThrow(
      /Lecture .* HTTP 403/,
    );
    await expect(
      stockage.ecrire("a/b.jpg", new Uint8Array(), "image/jpeg"),
    ).rejects.toThrow(/Écriture .* HTTP 403/);
  });

  it("copie côté stockage, et supprime", async () => {
    const appels = stub();
    const stockage = creerStockage(CONFIG);

    await stockage.copier("attente/fiches/f/a b.pdf", "fiches/f/a b.pdf");
    await stockage.supprimer("attente/fiches/f/a b.pdf");

    const [copie, suppression] = appels();
    expect(copie?.method).toBe("PUT");
    expect(copie?.url).toBe(`${BASE}/fiches/f/a%20b.pdf`);
    expect(copie?.headers.get("x-amz-copy-source")).toBe(
      "/housemate-previews/attente/fiches/f/a%20b.pdf",
    );
    expect(copie?.headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256/);
    expect(suppression?.method).toBe("DELETE");
  });

  it("⚠️ ouvre une copie temporaire qui porte le nom, par un lien signé", async () => {
    const appels = stub();
    const lien = new URL(
      await creerStockage(CONFIG).lienDeLecture(
        "fiches/f/abc.pdf",
        "Facture balance.pdf",
      ),
    );

    // Emptied by the storage after a day; the saved file keeps its key.
    const copie = "attente/ouvertures/abc/Facture%20balance.pdf";
    expect(appels()).toHaveLength(1);
    expect(appels()[0]?.method).toBe("PUT");
    expect(appels()[0]?.url).toBe(`${BASE}/${copie}`);
    expect(appels()[0]?.headers.get("x-amz-copy-source")).toBe(
      "/housemate-previews/fiches/f/abc.pdf",
    );
    expect(lien.pathname).toBe(`/housemate-previews/${copie}`);
    expect(lien.searchParams.get("X-Amz-Expires")).toBe(String(LIEN_SECONDES));
    expect(lien.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(lien.searchParams.get("response-content-disposition")).toBe(
      "inline; filename*=UTF-8''Facture%20balance.pdf",
    );
  });

  it("⚠️ ouvre le fichier lui-même, sans réessayer, si la copie échoue", async () => {
    const journal = vi.spyOn(console, "error").mockReturnValue(undefined);
    const appels = stub(() => new Response(null, { status: 503 }));
    const lien = new URL(
      await creerStockage(CONFIG).lienDeLecture("fiches/f/abc.pdf", "Facture"),
    );

    expect(appels()).toHaveLength(1);
    expect(lien.pathname).toBe("/housemate-previews/fiches/f/abc.pdf");
    expect(lien.searchParams.get("response-content-disposition")).toBe(
      "inline; filename*=UTF-8''Facture.pdf",
    );
    expect(journal).toHaveBeenCalledOnce();
    journal.mockRestore();
  });

  it("⚠️ n'attend pas un stockage qui ne répond plus", async () => {
    const journal = vi.spyOn(console, "error").mockReturnValue(undefined);
    const delai = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(AbortSignal.abort());
    vi.stubGlobal(
      "fetch",
      vi.fn((_req: Request, init?: RequestInit) =>
        init?.signal?.aborted
          ? Promise.reject(init.signal.reason)
          : Promise.resolve(new Response(null, { status: 200 })),
      ),
    );
    const lien = new URL(
      await creerStockage(CONFIG).lienDeLecture("fiches/f/abc.pdf", "Facture"),
    );

    expect(delai).toHaveBeenCalledWith(5000);
    expect(lien.pathname).toBe("/housemate-previews/fiches/f/abc.pdf");
    expect(journal).toHaveBeenCalledOnce();
    delai.mockRestore();
    journal.mockRestore();
  });

  it("recopie une fois quand deux appuis se suivent de trop près", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const reponses = [429, 200];
    const appels = stub(
      () => new Response(null, { status: reponses.shift() ?? 500 }),
    );
    const ouverture = creerStockage(CONFIG).lienDeLecture(
      "fiches/f/abc.pdf",
      "Facture",
    );
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
    await vi.runAllTimersAsync();

    expect(new URL(await ouverture).pathname).toBe(
      "/housemate-previews/attente/ouvertures/abc/Facture.pdf",
    );
    expect(appels()).toHaveLength(2);
    vi.useRealTimers();
  });

  it.each([
    // Chrome drops the whole name on a bare apostrophe.
    [
      "abc.pdf",
      "Facture d'eau (mars)*.pdf",
      "Facture%20d%27eau%20%28mars%29%2A.pdf",
    ],
    ["abc.pdf", "Facture balance", "Facture%20balance.pdf"],
    // A slash would start another folder, and cut the name.
    ["abc.pdf", "Eau 12/2026\\bis\n", "Eau%2012-2026-bis-.pdf"],
    ["abc.pdf", "Relevé 12.2026", "Relev%C3%A9%2012.2026.pdf"],
    ["abc.pdf", "SCAN.PDF", "SCAN.PDF"],
    ["abc.jpg", "photo.jpeg", "photo.jpeg"],
    // Converted to JPEG before being sent.
    ["abc.jpg", "capture.png", "capture.jpg"],
  ])("⚠️ enregistre %s nommé « %s » sous ce nom", async (fichier, nom, attendu) => {
    stub();
    const lien = new URL(
      await creerStockage(CONFIG).lienDeLecture(`fiches/f/${fichier}`, nom),
    );

    expect(lien.pathname).toBe(
      `/housemate-previews/attente/ouvertures/abc/${attendu}`,
    );
    expect(lien.searchParams.get("response-content-disposition")).toBe(
      `inline; filename*=UTF-8''${attendu}`,
    );
  });
});
