/**
 * Signing out leaves nothing typed on the phone: what the sign-out form calls
 * (`SettingsScreen`, and `tests/e2e/brouillon.spec.ts` for its wiring).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetEveryDraft } from "@/hooks/use-form-draft";
import { draftKey } from "@/lib/ui/form-draft";

/** `localStorage`, in memory. */
function memoryStorage(initial: Record<string, string>): Storage {
  const items = new Map(Object.entries(initial));

  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: key => items.get(key) ?? null,
    key: index => [...items.keys()][index] ?? null,
    removeItem: key => {
      items.delete(key);
    },
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("forgetEveryDraft", () => {
  it("drops the drafts of every account, and nothing else", () => {
    const storage = memoryStorage({
      [draftKey("moi", "ajout.fiche")]: "{}",
      [draftKey("moi", "visite.f1")]: "{}",
      [draftKey("autre", "anniversaires")]: "{}",
      theme: "sombre",
    });
    vi.stubGlobal("window", { localStorage: storage });

    forgetEveryDraft();

    expect(storage).toHaveLength(1);
    expect(storage.getItem("theme")).toBe("sombre");
  });

  it("does nothing on a browser which refuses its storage", () => {
    vi.stubGlobal("window", {
      get localStorage(): Storage {
        throw new Error("refused");
      },
    });

    expect(forgetEveryDraft).not.toThrow();
  });
});
