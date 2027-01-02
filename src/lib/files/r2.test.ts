import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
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
  it.each(["image/jpeg", "image/png", "image/webp", "application/pdf"])(
    "accepte %s",
    type => {
      expect(verifierFichier({ type, size: 1000 })).toEqual({ ok: true, type });
    },
  );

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
    const fetchMock = vi.fn((adresse: string, init?: RequestInit) =>
      Promise.resolve(repondre(new Request(adresse, init))),
    );
    vi.stubGlobal("fetch", fetchMock);

    return () =>
      fetchMock.mock.calls.map(([adresse, init]) => new Request(adresse, init));
  }

  /** Runs `action` to its end, skipping the waits between two tries. */
  async function sansAttendre<T>(action: () => Promise<T>): Promise<T> {
    vi.useFakeTimers({ toFake: ["setTimeout"] });

    try {
      let finie = false;
      const resultat = action().finally(() => {
        finie = true;
      });
      // The caller reads the failure; here, it must only not go unhandled.
      resultat.catch(() => undefined);

      while (!finie) {
        await vi.advanceTimersByTimeAsync(1100);
        await new Promise(resolve => setImmediate(resolve));
      }

      return await resultat;
    } finally {
      vi.useRealTimers();
    }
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

  // 403 rather than 5xx: server errors are tried again.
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

    expect(await creerStockage(CONFIG).lire("a/b.jpg", 4)).toEqual(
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

    await expect(stockage.lire("a/b.jpg", 4)).rejects.toThrow(
      /Lecture .* HTTP 403/,
    );
    await expect(
      stockage.ecrire("a/b.jpg", new Uint8Array(), "image/jpeg"),
    ).rejects.toThrow(/Écriture .* HTTP 403/);
  });

  // Next's patched `fetch` turns the body of a `Request` into a stream: no
  // `Content-Length`, and R2 answers 411. An address and bytes go through.
  it("⚠️ donne à fetch une adresse et des octets, jamais une Request", async () => {
    stub();
    const octets = new Uint8Array([1, 2, 3]);
    await creerStockage(CONFIG).ecrire("a/b.jpg", octets, "image/jpeg");

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      `${BASE}/a/b.jpg`,
      expect.objectContaining({ method: "PUT", body: octets }),
    );
  });

  it("⚠️ envoie la longueur du corps, et pas de découpage, sur le réseau", async () => {
    const recues: IncomingHttpHeaders[] = [];
    const serveur = createServer((req, res) => {
      recues.push(req.headers);
      req.resume().on("end", () => res.end());
    });
    await new Promise<void>(resolve =>
      serveur.listen(0, "127.0.0.1", () => resolve()),
    );
    const { port } = serveur.address() as AddressInfo;

    try {
      // A view into a larger buffer, as `nettoyerMetadonnees` returns.
      await creerStockage({
        ...CONFIG,
        endpoint: `http://127.0.0.1:${port}`,
      }).ecrire("a/b.jpg", new Uint8Array(100).subarray(0, 42), "image/jpeg");
    } finally {
      serveur.closeAllConnections();
      serveur.close();
    }

    expect(recues).toHaveLength(1);
    expect(recues[0]?.["content-length"]).toBe("42");
    expect(recues[0]?.["transfer-encoding"]).toBeUndefined();
  });

  type Operation = (s: ReturnType<typeof creerStockage>) => Promise<unknown>;
  const OPERATIONS: [string, Operation][] = [
    ["decrire", s => s.decrire("a/b.pdf")],
    ["debut", s => s.debut("a/b.pdf", 12)],
    ["lire", s => s.lire("a/b.pdf", 12)],
    ["ecrire", s => s.ecrire("a/b.pdf", new Uint8Array(1), "image/png")],
    ["copier", s => s.copier("a/b.pdf", "c/d.pdf")],
    ["supprimer", s => s.supprimer("a/b.pdf")],
  ];

  it.each(OPERATIONS)(
    "⚠️ %s : trois essais au plus, dans un délai de 20 s pour l'ensemble",
    async (_nom, operation) => {
      const delai = vi.spyOn(AbortSignal, "timeout");
      const appels = stub(() => new Response("occupé", { status: 503 }));

      await expect(
        sansAttendre(() => operation(creerStockage(CONFIG))),
      ).rejects.toThrow(/HTTP 503/);
      expect(appels()).toHaveLength(3);
      expect(delai).toHaveBeenCalledExactlyOnceWith(20_000);

      const signal = delai.mock.results[0]?.value;

      for (const [, init] of vi.mocked(fetch).mock.calls) {
        expect(init?.signal).toBe(signal);
      }

      delai.mockRestore();
    },
  );

  /** A connection cut `coupures` times, then an empty answer. */
  function stubCoupe(coupures: number) {
    let restantes = coupures;
    const fetchMock = vi.fn((_adresse: string, _init?: RequestInit) =>
      restantes-- > 0
        ? Promise.reject(new TypeError("ECONNRESET"))
        : Promise.resolve(new Response(new Uint8Array(12))),
    );
    vi.stubGlobal("fetch", fetchMock);

    return fetchMock;
  }

  it.each(OPERATIONS)(
    "⚠️ %s : reprend la même demande après une connexion coupée",
    async (_nom, operation) => {
      const appels = stubCoupe(1);
      await sansAttendre(() => operation(creerStockage(CONFIG)));

      expect(appels).toHaveBeenCalledTimes(2);

      const [premier, second] = appels.mock.calls;

      expect(second?.[0]).toBe(premier?.[0]);
      expect(second?.[1]?.method).toBe(premier?.[1]?.method);
      expect(second?.[1]?.body).toBe(premier?.[1]?.body);
      expect(second?.[1]?.signal).toBe(premier?.[1]?.signal);
    },
  );

  it.each(OPERATIONS)(
    "%s : rend l'erreur après trois connexions coupées",
    async (_nom, operation) => {
      const appels = stubCoupe(3);

      await expect(
        sansAttendre(() => operation(creerStockage(CONFIG))),
      ).rejects.toThrow(/ECONNRESET/);
      expect(appels).toHaveBeenCalledTimes(3);
    },
  );

  it("réussit au deuxième essai, sans réessayer un refus", async () => {
    const statuts = [429, 200];
    const appels = stub(
      () => new Response(null, { status: statuts.shift() ?? 500 }),
    );
    await sansAttendre(() => creerStockage(CONFIG).supprimer("a/b.pdf"));

    expect(appels()).toHaveLength(2);

    const refus = stub(() => new Response(null, { status: 403 }));

    await expect(creerStockage(CONFIG).supprimer("a/b.pdf")).rejects.toThrow(
      /403/,
    );
    expect(refus()).toHaveLength(1);
  });

  it("⚠️ n'ouvre pas un contenu compressé : le corps est abandonné sans être lu", async () => {
    // Even a body that cannot be cancelled only gives a refusal.
    const abandons = vi.fn(() => Promise.reject(new Error("coupé")));
    stub(
      () =>
        new Response(new ReadableStream({ cancel: abandons }), {
          headers: { "content-encoding": "gzip" },
        }),
    );
    const stockage = creerStockage(CONFIG);

    expect(await stockage.lire("a/b.jpg", 4)).toBeNull();
    expect(await stockage.debut("a/b.jpg", 4)).toBeNull();
    expect(abandons).toHaveBeenCalledTimes(2);
  });

  it("⚠️ ne lit pas au-delà de la taille attendue", async () => {
    const abandons = vi.fn();
    let morceaux = 0;
    stub(
      () =>
        // Never ends: only a bounded read comes back.
        new Response(
          new ReadableStream({
            pull(controle) {
              morceaux++;
              controle.enqueue(new Uint8Array(1000).fill(7));
            },
            cancel: abandons,
          }),
        ),
    );
    const stockage = creerStockage(CONFIG);

    expect(await stockage.lire("a/b.jpg", 2500)).toBeNull();
    expect(await stockage.debut("a/b.jpg", 12)).toEqual(
      new Uint8Array(12).fill(7),
    );
    expect(abandons).toHaveBeenCalledTimes(2);
    expect(morceaux).toBeLessThan(10);
  });

  it("refuse un objet plus court que prévu, ou vide", async () => {
    const stockage = creerStockage(CONFIG);
    stub(() => new Response(new Uint8Array(3)));

    expect(await stockage.lire("a/b.jpg", 4)).toBeNull();

    stub(() => new Response(null));

    expect(await stockage.lire("a/b.jpg", 4)).toBeNull();
    expect(await stockage.debut("a/b.jpg", 4)).toEqual(new Uint8Array());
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
      vi.fn((_adresse: string, init?: RequestInit) =>
        init?.signal?.aborted
          ? Promise.reject(init.signal.reason)
          : Promise.resolve(new Response(null, { status: 200 })),
      ),
    );
    const lien = new URL(
      await creerStockage(CONFIG).lienDeLecture("fiches/f/abc.pdf", "Facture"),
    );

    expect(delai).toHaveBeenCalledWith(5000);
    // The time is up: no other try.
    expect(fetch).toHaveBeenCalledOnce();
    expect(lien.pathname).toBe("/housemate-previews/fiches/f/abc.pdf");
    expect(journal).toHaveBeenCalledOnce();
    delai.mockRestore();
    journal.mockRestore();
  });

  it("recopie une fois quand deux appuis se suivent de trop près", async () => {
    const reponses = [429, 200];
    const appels = stub(
      () => new Response(null, { status: reponses.shift() ?? 500 }),
    );
    const lien = await sansAttendre(() =>
      creerStockage(CONFIG).lienDeLecture("fiches/f/abc.pdf", "Facture"),
    );

    expect(new URL(lien).pathname).toBe(
      "/housemate-previews/attente/ouvertures/abc/Facture.pdf",
    );
    expect(appels()).toHaveLength(2);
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
  ])(
    "⚠️ enregistre %s nommé « %s » sous ce nom",
    async (fichier, nom, attendu) => {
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
    },
  );
});
