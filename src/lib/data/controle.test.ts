import { describe, expect, it } from "vitest";
import { fromISO } from "@/lib/domain/plain-date";
import { controleEloigne } from "./controle";

describe("une date de contrôle technique loin de sa limite (14/12/2026)", () => {
  it("⚠️ avertit pour la date du jour gardée sur un contrôle de 2025", () => {
    expect(controleEloigne(fromISO("2026-12-14"), "2025-02-01")).toBe(true);
  });

  it("se tait à six mois près, avant comme après la limite", () => {
    expect(controleEloigne(fromISO("2025-01-20"), "2025-02-01")).toBe(false);
    expect(controleEloigne(fromISO("2024-08-02"), "2025-02-01")).toBe(false);
    expect(controleEloigne(fromISO("2025-08-02"), "2025-02-01")).toBe(false);
  });

  it("avertit au-delà, dans les deux sens", () => {
    expect(controleEloigne(fromISO("2024-07-31"), "2025-02-01")).toBe(true);
    expect(controleEloigne(fromISO("2025-08-04"), "2025-02-01")).toBe(true);
  });
});
