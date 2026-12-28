import { redirect } from "next/navigation";
import { describe, expect, it } from "vitest";
import { HORS_LIGNE, tenter, tenterChamps, tenterMessage } from "./envoi";

const lire = (message: string) => `refusé : ${message}`;

describe("tenter", () => {
  it("returns what the action answers", async () => {
    expect(await tenter(async () => null, lire)).toBeNull();
    expect(await tenter(async () => "Fiche introuvable.", lire)).toBe(
      "Fiche introuvable.",
    );
  });

  it("⚠️ turns an answer that never came into a message", async () => {
    expect(
      await tenter(async () => {
        throw new TypeError("Failed to fetch");
      }, lire),
    ).toBe(`refusé : ${HORS_LIGNE}`);
  });

  it("gives the message as is, or as the form's own error", async () => {
    const coupe = () => Promise.reject(new TypeError("Failed to fetch"));

    expect(await tenterMessage(coupe)).toBe(HORS_LIGNE);
    expect(await tenterChamps(coupe)).toEqual({ formulaire: HORS_LIGNE });
  });

  it("⚠️ lets a redirection through: the action succeeded", async () => {
    await expect(
      tenter(async () => redirect("/a-venir"), lire),
    ).rejects.toThrow("NEXT_REDIRECT");
  });
});
