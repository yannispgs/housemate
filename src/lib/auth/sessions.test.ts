import { describe, expect, it } from "vitest";
import {
  jetonsARevoquer,
  resumeSessions,
  type SessionBrute,
  sessionsVisibles,
} from "./sessions";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const MAC_FIREFOX =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.0; rv:133.0) Gecko/20100101 Firefox/133.0";

const MAINTENANT = new Date("2026-12-07T12:00:00Z");

const session = (over: Partial<SessionBrute>): SessionBrute => ({
  id: "s",
  token: "jeton-s",
  userAgent: IPHONE,
  ipAddress: "203.0.113.7",
  createdAt: "2026-12-01T08:00:00Z",
  updatedAt: "2026-12-07T09:00:00Z",
  expiresAt: "2026-12-14T09:00:00Z",
  ...over,
});

describe("sessionsVisibles", () => {
  it("met la mienne d'abord, puis les plus récemment actives", () => {
    const vues = sessionsVisibles(
      [
        session({ id: "a", updatedAt: "2026-12-02T10:00:00Z" }),
        session({ id: "b", updatedAt: "2026-12-07T11:00:00Z" }),
        session({ id: "moi", updatedAt: new Date("2026-12-01T10:00:00Z") }),
      ],
      "moi",
      MAINTENANT,
    );

    expect(vues.map(v => [v.id, v.courante])).toEqual([
      ["moi", true],
      ["b", false],
      ["a", false],
    ]);
  });

  it("met la mienne d'abord, où qu'elle soit dans la liste", () => {
    const ordre = (ids: string[]) =>
      sessionsVisibles(
        ids.map(id => session({ id })),
        "moi",
        MAINTENANT,
      ).map(v => v.id)[0];

    expect(ordre(["moi", "a"])).toBe("moi");
    expect(ordre(["a", "moi"])).toBe("moi");
  });

  it("décrit l'appareil, garde l'IP et les instants, sans le jeton", () => {
    const [vue] = sessionsVisibles(
      [session({ id: "a", userAgent: MAC_FIREFOX })],
      null,
      MAINTENANT,
    );

    expect(vue).toEqual({
      id: "a",
      appareil: "Firefox sur Mac",
      ip: "203.0.113.7",
      connecteeLe: "2026-12-01T08:00:00.000Z",
      activeLe: "2026-12-07T09:00:00.000Z",
      courante: false,
    });
  });

  it("tait une session expirée, et ce que Neon Auth n'a pas noté", () => {
    const vues = sessionsVisibles(
      [
        session({ id: "vieille", expiresAt: "2026-12-07T11:59:59Z" }),
        session({ id: "muette", userAgent: null, ipAddress: "" }),
        session({ id: "sans", userAgent: undefined, ipAddress: null }),
      ],
      null,
      MAINTENANT,
    );

    expect(vues.map(v => [v.id, v.appareil, v.ip])).toEqual([
      ["muette", "Appareil non reconnu", null],
      ["sans", "Appareil non reconnu", null],
    ]);
  });
});

describe("resumeSessions", () => {
  const vue = (courante: boolean) => ({
    id: "x",
    appareil: "Safari sur iPhone",
    ip: null,
    connecteeLe: "",
    activeLe: "",
    courante,
  });

  it("compte les autres appareils", () => {
    expect(resumeSessions([vue(true)])).toBe("Cet appareil seulement");
    expect(resumeSessions([vue(true), vue(false)])).toBe(
      "Cet appareil et 1 autre",
    );
    expect(resumeSessions([vue(true), vue(false), vue(false)])).toBe(
      "Cet appareil et 2 autres",
    );
  });
});

describe("jetonsARevoquer", () => {
  const sessions = [
    session({ id: "moi", token: "j-moi" }),
    session({ id: "a", token: "j-a" }),
    session({ id: "b", token: "j-b" }),
  ];

  it("ferme une session, ou toutes les autres", () => {
    expect(jetonsARevoquer(sessions, "moi", "a")).toEqual(["j-a"]);
    expect(jetonsARevoquer(sessions, "moi", null)).toEqual(["j-a", "j-b"]);
  });

  it("ne ferme jamais la session courante, ni une session inconnue", () => {
    expect(jetonsARevoquer(sessions, "moi", "moi")).toEqual([]);
    expect(jetonsARevoquer(sessions, "moi", "ailleurs")).toEqual([]);
  });
});
