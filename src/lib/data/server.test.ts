import { afterEach, describe, expect, it, vi } from "vitest";

// The real kit imports `next/headers`, which only exists in Next.
const getSession = vi.fn();
vi.mock("@/lib/auth/server", () => ({
  neonAuth: () => ({ getSession }),
}));

const commeMembre = vi.fn((_sql: unknown, compte: string) =>
  Promise.resolve(`exécuté pour ${compte}`),
);
const lireFoyer = vi.fn();
vi.mock("@/lib/data/store", () => ({ commeMembre, lireFoyer }));

async function load() {
  vi.resetModules();

  return import("@/lib/data/server");
}

afterEach(() => {
  vi.unstubAllEnvs();
  getSession.mockReset();
});

describe("server-side data access", () => {
  it("requires the database address", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const server = await load();

    expect(() => server.baseApp()).toThrow(/DATABASE_URL/);
  });

  it("opens the database only once", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://app@127.0.0.1:1/base");
    const server = await load();

    expect(server.baseApp()).toBe(server.baseApp());
  });

  it("acts in the name of the session's account", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://app@127.0.0.1:1/base");
    getSession.mockResolvedValue({ data: { user: { id: "compte-1" } } });
    const server = await load();

    expect(await server.enMonNom(() => Promise.resolve(null))).toBe(
      "exécuté pour compte-1",
    );
  });

  it("⚠️ refuses to act without a session", async () => {
    getSession.mockResolvedValue({ data: null });
    const server = await load();

    await expect(server.compteConnecte()).rejects.toThrow(/Aucune session/);
  });
});

describe("contexteConnecte", () => {
  it("says nothing without a session (sign-in page)", async () => {
    getSession.mockResolvedValue({ data: null });
    commeMembre.mockClear();
    const server = await load();

    expect(await server.contexteConnecte()).toEqual({
      compte: undefined,
      foyer: "",
    });
    expect(commeMembre).not.toHaveBeenCalled();
  });

  it("names the account, and its household", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://app@127.0.0.1:1/base");
    getSession.mockResolvedValue({ data: { user: { id: "compte-1" } } });
    commeMembre.mockResolvedValueOnce("Foyer Dulong");
    const server = await load();

    expect(await server.contexteConnecte()).toEqual({
      compte: "compte-1",
      foyer: "Foyer · Dulong",
    });
    expect(commeMembre).toHaveBeenLastCalledWith(
      expect.anything(),
      "compte-1",
      lireFoyer,
    );
  });

  it("⚠️ never brings the page down when the database is silent", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://app@127.0.0.1:1/base");
    getSession.mockResolvedValue({ data: { user: { id: "compte-1" } } });
    commeMembre.mockRejectedValueOnce(new Error("base injoignable"));
    const signale = vi.spyOn(console, "error").mockImplementation(() => {});
    const server = await load();

    expect(await server.contexteConnecte()).toEqual({
      compte: "compte-1",
      foyer: "",
    });
    expect(signale).toHaveBeenCalled();
    signale.mockRestore();
  });
});
