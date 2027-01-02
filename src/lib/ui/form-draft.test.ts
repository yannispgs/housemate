import { describe, expect, it } from "vitest";

import { z } from "zod";

import {
  clearDrafts,
  DRAFT_LIFETIME_MS,
  type DraftFields,
  draftId,
  draftKey,
  dropExpiredDrafts,
  readDraft,
  removeDraft,
  serialiseDraftValue,
  writeDraft,
} from "./form-draft";

interface Sheet {
  name: string;
  points: number;
  cells: Record<string, number>;
  note: string | undefined;
}

const FIELDS: DraftFields<Sheet> = {
  name: { label: "Nom", schema: z.string() },
  points: { label: "Points", schema: z.number() },
  cells: { label: "Cases", schema: z.record(z.string(), z.number()) },
  note: { label: "Note", schema: z.string().optional() },
};

const BASELINE: Sheet = { name: "Catan", points: 10, cells: {}, note: "x" };

const KEY = "housemate.draft.me.sheet";

const NOW = 1_700_000_000_000;

/** `localStorage`, in memory. */
function memoryStorage(initial: Record<string, string> = {}): Storage {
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

function keys(storage: Storage): Array<string | null> {
  return Array.from({ length: storage.length }, (_, i) => storage.key(i));
}

function write(storage: Storage, value: Partial<Sheet>, now = NOW) {
  writeDraft(storage, KEY, FIELDS, BASELINE, { ...BASELINE, ...value }, now);
}

function read(storage: Storage, baseline: Sheet = BASELINE, now = NOW) {
  return readDraft(storage, KEY, FIELDS, baseline, now);
}

/** A stored draft as written by hand, or by an older form. */
function stored(fields: unknown, savedAt = NOW): Storage {
  return memoryStorage({ [KEY]: JSON.stringify({ savedAt, fields }) });
}

describe("draftKey", () => {
  it("names the account and the form", () => {
    expect(draftKey("me", "faq.new")).toBe("housemate.draft.me.faq.new");
  });

  it("keeps two accounts apart", () => {
    const storage = memoryStorage();

    write(storage, { points: 12 });

    expect(
      readDraft(storage, draftKey("other", "sheet"), FIELDS, BASELINE, NOW),
    ).toBeNull();
  });
});

describe("writing and reading a draft", () => {
  it("brings back what was typed", () => {
    const storage = memoryStorage();

    write(storage, { points: 12, cells: { a: 1 } });

    expect(read(storage)).toEqual({
      value: { ...BASELINE, points: 12, cells: { a: 1 } },
      lost: [],
      changed: false,
    });
  });

  it("keeps only the touched fields, with their label and base", () => {
    const storage = memoryStorage();

    write(storage, { points: 12 });

    expect(JSON.parse(storage.getItem(KEY) as string)).toEqual({
      savedAt: NOW,
      fields: { points: { label: "Points", value: 12, base: 10 } },
    });
  });

  it("lets the untouched fields take the values of the moment", () => {
    const storage = memoryStorage();

    write(storage, { points: 12 });

    expect(read(storage, { ...BASELINE, name: "Catan Marins" })).toEqual({
      value: { ...BASELINE, name: "Catan Marins", points: 12 },
      lost: [],
      changed: false,
    });
  });

  it("brings back a field emptied to nothing", () => {
    const storage = memoryStorage();

    write(storage, { note: undefined });

    expect(read(storage)?.value.note).toBeUndefined();
    expect(read(storage)?.changed).toBe(false);
  });

  it("removes the entry once everything is back to the baseline", () => {
    const storage = memoryStorage();

    write(storage, { points: 12 });
    write(storage, {});

    expect(keys(storage)).toEqual([]);
  });

  it("does not take a record's key order for a change", () => {
    const storage = memoryStorage();
    const baseline = { ...BASELINE, cells: { a: 1, b: 2 } };

    writeDraft(
      storage,
      KEY,
      FIELDS,
      baseline,
      { ...baseline, cells: { b: 2, a: 1 } },
      NOW,
    );

    expect(keys(storage)).toEqual([]);
  });

  it("has nothing to bring back when nothing was kept", () => {
    expect(read(memoryStorage())).toBeNull();
  });
});

describe("a record changed elsewhere", () => {
  it("says so when a touched field moved", () => {
    const storage = memoryStorage();

    write(storage, { points: 12 });

    expect(read(storage, { ...BASELINE, points: 15 })).toEqual({
      value: { ...BASELINE, points: 12 },
      lost: [],
      changed: true,
    });
  });

  it("still says so after the resumed value was written again", () => {
    const storage = memoryStorage();
    const moved = { ...BASELINE, points: 15 };

    write(storage, { points: 12 });
    writeDraft(storage, KEY, FIELDS, moved, { ...moved, points: 12 }, NOW);

    expect(read(storage, moved)?.changed).toBe(true);
  });

  it("drops a draft the record has caught up with", () => {
    const storage = memoryStorage();

    write(storage, { points: 12 });

    expect(read(storage, { ...BASELINE, points: 12 })).toBeNull();
    expect(keys(storage)).toEqual([]);
  });
});

describe("a field the form suggests", () => {
  const suggesting: DraftFields<Sheet> = {
    ...FIELDS,
    name: { ...FIELDS.name, suggested: true },
  };
  const tomorrow = { ...BASELINE, name: "tomorrow" };

  it("is kept with the others, and is never said to have changed", () => {
    const storage = memoryStorage();

    writeDraft(
      storage,
      KEY,
      suggesting,
      BASELINE,
      { ...BASELINE, points: 12 },
      NOW,
    );

    expect(readDraft(storage, KEY, suggesting, tomorrow, NOW)).toEqual({
      value: { ...BASELINE, points: 12 },
      lost: [],
      changed: false,
    });
  });

  it("is not worth a draft on its own", () => {
    const storage = memoryStorage();

    writeDraft(storage, KEY, suggesting, BASELINE, BASELINE, NOW);

    expect(keys(storage)).toEqual([]);
  });
});

describe("expiry", () => {
  it("resumes until the last millisecond", () => {
    const storage = memoryStorage();

    write(storage, { points: 12 });

    expect(read(storage, BASELINE, NOW + DRAFT_LIFETIME_MS - 1)).not.toBeNull();
  });

  it("removes a draft 24 hours old", () => {
    const storage = memoryStorage();

    write(storage, { points: 12 });

    expect(DRAFT_LIFETIME_MS).toBe(86_400_000);
    expect(read(storage, BASELINE, NOW + DRAFT_LIFETIME_MS)).toBeNull();
    expect(keys(storage)).toEqual([]);
  });

  it("sweeps expired and unreadable drafts, and nothing else", () => {
    const old = JSON.stringify({
      savedAt: NOW - DRAFT_LIFETIME_MS,
      fields: {},
    });
    const fresh = JSON.stringify({ savedAt: NOW, fields: {} });
    const storage = memoryStorage({
      "housemate.draft.me.old": old,
      "housemate.draft.me.bad": "{",
      "housemate.draft.other.old": old,
      "housemate.draft.me.fresh": fresh,
      "housemate.autre.g": "{",
    });

    dropExpiredDrafts(storage, NOW);

    expect(keys(storage)).toEqual([
      "housemate.draft.me.fresh",
      "housemate.autre.g",
    ]);
  });
});

describe("a draft that cannot be trusted", () => {
  it.each([
    ["not JSON", "{"],
    ["another shape", JSON.stringify({ points: 12 })],
    ["JSON null", "null"],
    ["fields that are not entries", `{"savedAt":1,"fields":{"points":12}}`],
  ])("removes %s without throwing", (_, raw) => {
    const storage = memoryStorage({ [KEY]: raw });

    expect(read(storage)).toBeNull();
    expect(keys(storage)).toEqual([]);
  });

  it("names a field the form no longer has, and keeps the others", () => {
    const storage = stored({
      points: { label: "Points", value: 12, base: 10 },
      bonus: { label: "Bonus", value: 3, base: 0 },
      // A name every object carries is not a field of the form.
      constructor: { label: "Constructeur", value: 1, base: 0 },
    });

    expect(read(storage)).toEqual({
      value: { ...BASELINE, points: 12 },
      lost: ["Bonus", "Constructeur"],
      changed: false,
    });
  });

  it("names a field that no longer fits its schema", () => {
    const storage = stored({
      points: { label: "Points", value: "douze", base: 10 },
    });

    expect(read(storage)).toEqual({
      value: BASELINE,
      lost: ["Points"],
      changed: false,
    });
  });
});

describe("removing drafts", () => {
  const FILLED = {
    "housemate.draft.me.count.g.sheet": "1",
    "housemate.draft.me.count.g.piles": "2",
    "housemate.draft.me.feedback": "3",
    "housemate.draft.other.feedback": "4",
    "housemate.autre.g": "5",
  };

  it("removes one draft by its exact key", () => {
    const storage = memoryStorage({
      "housemate.draft.me.stage.1": "1",
      "housemate.draft.me.stage.10": "2",
    });

    removeDraft(storage, "housemate.draft.me.stage.1");

    expect(keys(storage)).toEqual(["housemate.draft.me.stage.10"]);
  });

  it("clears those under a prefix", () => {
    const storage = memoryStorage(FILLED);

    clearDrafts(storage, "housemate.draft.me.count.g.");

    expect(keys(storage)).toEqual([
      "housemate.draft.me.feedback",
      "housemate.draft.other.feedback",
      "housemate.autre.g",
    ]);
  });

  it("clears every draft, leaving the other keys", () => {
    const storage = memoryStorage(FILLED);

    clearDrafts(storage);

    expect(keys(storage)).toEqual(["housemate.autre.g"]);
  });

  it("copes with a key gone while they were listed", () => {
    const removed: string[] = [];
    const storage: Storage = {
      ...memoryStorage(),
      length: 2,
      key: index => (index === 0 ? "housemate.draft.me.feedback" : null),
      removeItem: key => {
        removed.push(key);
      },
    };

    clearDrafts(storage);

    expect(removed).toEqual(["housemate.draft.me.feedback"]);
  });
});

describe("storage that fails", () => {
  function refuse(): never {
    throw new Error("refused");
  }

  const broken: Storage = {
    get length(): number {
      return refuse();
    },
    clear: refuse,
    getItem: refuse,
    key: refuse,
    removeItem: refuse,
    setItem: refuse,
  };

  it("never throws", () => {
    expect(() => {
      write(broken, { points: 12 });
      write(broken, {});
      removeDraft(broken, KEY);
      clearDrafts(broken);
      dropExpiredDrafts(broken, NOW);
    }).not.toThrow();
    expect(read(broken)).toBeNull();
  });

  it("leaves no stale draft behind when full", () => {
    const storage = memoryStorage();

    write(storage, { points: 12 });
    write({ ...storage, setItem: refuse }, { points: 13 });

    expect(storage.getItem(KEY)).toBeNull();
  });
});

describe("serialiseDraftValue", () => {
  it("tells two values apart, whatever the key order", () => {
    expect(serialiseDraftValue({ a: 1, b: [{ d: 1, c: 2 }] })).toBe(
      serialiseDraftValue({ b: [{ c: 2, d: 1 }], a: 1 }),
    );
    expect(serialiseDraftValue({ a: 1 })).not.toBe(
      serialiseDraftValue({ a: 2 }),
    );
    expect(serialiseDraftValue(undefined)).toBe("");
  });
});

describe("draftId", () => {
  it("takes a string back as an id, and nothing else", () => {
    expect(draftId().safeParse("abc").success).toBe(true);
    expect(draftId().safeParse(3).success).toBe(false);
  });
});

describe("a field whose value may point at something deleted", () => {
  const fields: DraftFields<Sheet> = {
    ...FIELDS,
    cells: {
      ...FIELDS.cells,
      prune: cells =>
        Object.fromEntries(
          Object.entries(cells).filter(([cell]) => cell !== "gone"),
        ),
    },
  };

  it("takes back what is left, and says the rest was dropped", () => {
    const storage = memoryStorage();

    writeDraft(
      storage,
      KEY,
      fields,
      BASELINE,
      { ...BASELINE, cells: { here: 1, gone: 2 } },
      NOW,
    );

    expect(readDraft(storage, KEY, fields, BASELINE, NOW)).toEqual({
      value: { ...BASELINE, cells: { here: 1 } },
      lost: ["Cases"],
      changed: false,
    });
  });

  it("resumes nothing when nothing is left, but still says it", () => {
    const storage = memoryStorage();

    writeDraft(
      storage,
      KEY,
      fields,
      BASELINE,
      { ...BASELINE, cells: { gone: 2 } },
      NOW,
    );

    expect(readDraft(storage, KEY, fields, BASELINE, NOW)).toEqual({
      value: BASELINE,
      lost: ["Cases"],
      changed: false,
    });
  });
});
