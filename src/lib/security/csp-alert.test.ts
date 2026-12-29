import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sql } from "@/lib/auth/store";
import { type AlertDeps, messageBlocage, signalerBlocages } from "./csp-alert";

const VIOLATION = {
  directive: "img-src",
  blocked: "https://cdn.evil.example",
  page: "https://www.house-mate.app/fiches/[id]",
  source: null,
};
/** 19:41 in Paris. */
const QUAND = new Date("2026-12-28T18:41:00Z");
const TO = "alerte@exemple.fr";

describe("messageBlocage", () => {
  it("says where, what and when, with no address to click", () => {
    const { subject, text } = messageBlocage(VIOLATION, QUAND);

    expect(subject).toBe("HouseMate : contenu bloqué (img-src)");
    expect(text).toContain("  Page : /fiches/[id]\n");
    expect(text).toContain("  Bloqué : hxxps://cdn[.]evil[.]example\n");
    expect(text).toContain("déformées exprès");
    expect(text).toContain("lundi 28 décembre à 19:41");
    expect(text).not.toMatch(/https?:|evil\.example/);
  });

  it.each([
    ["script-src-elem", "Un script"],
    ["worker-src", "Un script"],
    ["style-src-attr", "Une image, une police"],
    ["connect-src", "échanger des données"],
    ["form-action", "échanger des données"],
    ["frame-ancestors", "Un autre site a voulu afficher HouseMate"],
    ["frame-src", "La page a voulu charger"],
    ["base-uri", "détourner ses scripts"],
  ])("explains %s in plain words", (directive, words) => {
    const { text } = messageBlocage({ ...VIOLATION, directive }, QUAND);

    expect(text).toContain(words);
  });

  it.each([
    ["inline", "inline (code écrit dans la page)"],
    ["eval", "eval (code fabriqué par la page)"],
    ["wasm-eval", "wasm-eval (programme fabriqué par la page)"],
    ["data", "data (contenu écrit dans une adresse)"],
    ["blob", "blob (fichier fabriqué par la page)"],
    ["filesystem", "filesystem (fichier gardé par le navigateur)"],
    ["about", "about (page interne du navigateur)"],
    ["autre", "origine non précisée"],
  ])("puts %s in words, with no address to explain", (blocked, words) => {
    const { text } = messageBlocage({ ...VIOLATION, blocked }, QUAND);

    expect(text).toContain(`  Bloqué : ${words}\n`);
    expect(text).not.toContain("Venant de");
    expect(text).not.toContain("déformées exprès");
  });

  it.each([
    ["https://www.house-mate.app/", "/"],
    ["http://localhost:3000/connexion", "/connexion"],
    ["https://www.house-mate.app/fiches/[id]/…", "/fiches/[id]/…"],
  ])("writes the page %s as its path", (page, path) => {
    const { text } = messageBlocage({ ...VIOLATION, page }, QUAND);

    expect(text).toContain(`  Page : ${path}\n`);
  });

  it("explains the spelling of a WebSocket address too", () => {
    const { text } = messageBlocage(
      { ...VIOLATION, blocked: "wss://flux.example" },
      QUAND,
    );

    expect(text).toContain("  Bloqué : wss://flux[.]example\n");
    expect(text).toContain("déformées exprès");
  });

  it("says which other site the code came from, with nothing to click", () => {
    const { text } = messageBlocage(
      { ...VIOLATION, blocked: "eval", source: "https://tiers.example" },
      QUAND,
    );

    expect(text).toContain("  Venant de : hxxps://tiers[.]example\n");
    expect(text).toContain("déformées exprès");
  });
});

describe("signalerBlocages", () => {
  /** The database: answers each query with the next of `rows`. */
  const database = (...rows: Record<string, unknown>[]) =>
    vi.fn(async (..._query: Parameters<Sql>) => [rows.shift() ?? {}]);
  const deps = (over: Partial<AlertDeps> = {}) => ({
    destinataire: TO,
    sql: () => database({ id: 1 }, { id: 2 }),
    envoyer: () => vi.fn().mockResolvedValue(undefined),
    ...over,
  });

  beforeEach(() => {
    vi.spyOn(console, "warn").mockReturnValue();
    vi.spyOn(console, "error").mockReturnValue();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("logs the violation and sends the e-mail the database allows", async () => {
    const envoyer = vi.fn().mockResolvedValue(undefined);
    await signalerBlocages(
      [VIOLATION],
      QUAND,
      deps({ envoyer: () => envoyer }),
    );

    expect(console.warn).toHaveBeenCalledWith(
      "[csp] blocage",
      JSON.stringify(VIOLATION),
    );
    expect(envoyer).toHaveBeenCalledExactlyOnceWith(
      TO,
      messageBlocage(VIOLATION, QUAND),
    );
    expect(console.error).not.toHaveBeenCalled();
  });

  it("sends nothing when the database refuses", async () => {
    const envoyer = vi.fn();
    await signalerBlocages(
      [VIOLATION],
      QUAND,
      deps({ sql: () => database({ id: null }), envoyer: () => envoyer }),
    );

    expect(envoyer).not.toHaveBeenCalled();
  });

  it("only logs without a recipient, and touches nothing", async () => {
    const sql = vi.fn();
    const envoyer = vi.fn();
    await signalerBlocages([VIOLATION], QUAND, {
      destinataire: undefined,
      sql,
      envoyer,
    });

    expect(console.warn).toHaveBeenCalledOnce();
    expect(console.error).not.toHaveBeenCalled();
    expect(sql).not.toHaveBeenCalled();
    expect(envoyer).not.toHaveBeenCalled();
  });

  it("reserves nothing when e-mail is not configured", async () => {
    const sql = database();
    const failure = new Error("SMTP_LOGIN et SMTP_KEY sont requis");
    await signalerBlocages(
      [VIOLATION],
      QUAND,
      deps({
        sql: () => sql,
        envoyer: () => {
          throw failure;
        },
      }),
    );

    expect(sql).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(
      "[csp] alerte en échec",
      failure,
    );
  });

  it("confirms what was sent only, a failure holding back no other", async () => {
    const sql = database({ id: 7 }, { id: 8 });
    const failure = new Error("relais muet");
    const envoyer = vi
      .fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValue(undefined);
    await signalerBlocages(
      [VIOLATION, { ...VIOLATION, directive: "font-src" }],
      QUAND,
      deps({ sql: () => sql, envoyer: () => envoyer }),
    );

    expect(envoyer).toHaveBeenCalledTimes(2);
    expect(console.error).toHaveBeenCalledWith(
      "[csp] alerte en échec",
      failure,
    );
    // Two reservations, and one confirmation: the second attempt's.
    expect(sql.mock.calls.map(([, ...values]) => values)).toEqual([
      ["img-src", VIOLATION.blocked],
      ["font-src", VIOLATION.blocked],
      [8],
    ]);
  });

  it("never throws when the database is out of reach", async () => {
    const failure = new Error("base injoignable");
    await signalerBlocages(
      [VIOLATION],
      QUAND,
      deps({ sql: () => vi.fn().mockRejectedValue(failure) }),
    );

    expect(console.error).toHaveBeenCalledWith(
      "[csp] alerte en échec",
      failure,
    );
  });
});
