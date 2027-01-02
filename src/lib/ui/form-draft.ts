/**
 * What is typed in a form, kept on the phone so that a reload — the « new
 * version » banner asks for one — costs nothing. Pure: the storage and the
 * clock are handed in, and nothing here throws. A phone whose storage is full
 * or refused simply keeps no draft.
 *
 * Only the **touched** fields are kept: the others take the values of the
 * moment, so a record changed elsewhere is not written back whole. Values go
 * through JSON, so they have to survive it (no `Set`, `Map` or `File`).
 *
 * Never describe a password, a code or a sign-in address as a field.
 */

import { z } from "zod";

/** One field of a form: what it is called, and what it may hold. */
export interface DraftField<T> {
  /** As the form names it: said when the field cannot be taken back. */
  label: string;
  schema: z.ZodType<T>;
  /**
   * The form opens on a value of its own, which moves with time (today's date):
   * kept as shown as soon as anything else is, and never said to have changed.
   */
  suggested?: true;
  /**
   * The part of a taken back value which still exists: a ticked line deleted
   * since is dropped, and said.
   */
  prune?: (value: T) => T;
}

/** Every field of a form's value, optional ones included. */
export type DraftFields<V> = { [K in keyof V]-?: DraftField<V[K]> };

export interface ResumedDraft<V> {
  /** The baseline, with the kept fields put back over it. */
  value: V;
  /** Labels of the kept fields the form cannot take any more. */
  lost: string[];
  /** Whether a resumed field also changed on the record since it was typed. */
  changed: boolean;
}

export const DRAFT_LIFETIME_MS = 24 * 60 * 60 * 1000;

const PREFIX = "housemate.draft.";

const storedSchema = z.object({
  savedAt: z.number(),
  fields: z.record(
    z.string(),
    z.object({
      label: z.string(),
      // Absent when the value was `undefined`: JSON has no word for it.
      value: z.unknown().optional(),
      base: z.unknown().optional(),
    }),
  ),
});

type StoredDraft = z.infer<typeof storedSchema>;

/** Where one account's draft of one form is kept. */
export function draftKey(owner: string, form: string): string {
  return `${PREFIX}${owner}.${form}`;
}

/** A field holding an id: any string, typed as the form's state names it. */
export function draftId<T extends string>(): z.ZodType<T> {
  return z.custom<T>(value => typeof value === "string");
}

/** A value as two of them are compared: the order of its keys says nothing. */
export function serialiseDraftValue(value: unknown): string {
  return JSON.stringify(value, sortKeys) ?? "";
}

/**
 * Keeps the fields of `value` that differ from `baseline`, or removes the draft
 * when none does. A field already kept holds on to the base it was first typed
 * over, so that « it changed elsewhere » is still said after a second reload.
 * A `suggested` field is kept with the others, touched or not.
 */
export function writeDraft<V extends object>(
  storage: Storage,
  key: string,
  fields: DraftFields<V>,
  baseline: V,
  value: V,
  now: number,
): void {
  const kept = readStored(storage, key)?.fields ?? {};
  const touched: StoredDraft["fields"] = {};
  const names = Object.keys(fields) as Array<keyof V & string>;
  const isTouched = (name: keyof V) => !isSame(value[name], baseline[name]);

  if (!names.some(isTouched)) {
    removeDraft(storage, key);

    return;
  }

  for (const name of names) {
    if (!isTouched(name) && !fields[name].suggested) {
      continue;
    }

    const deja = Object.hasOwn(kept, name) ? kept[name] : undefined;

    touched[name] = {
      label: fields[name].label,
      value: value[name],
      base: deja ? deja.base : baseline[name],
    };
  }

  try {
    storage.setItem(key, JSON.stringify({ savedAt: now, fields: touched }));
  } catch {
    // Full or refused. What was kept before is out of date: better nothing.
    removeDraft(storage, key);
  }
}

/**
 * The draft to resume over `baseline`, or `null` when there is none. One too
 * old, unreadable, or saying nothing the form does not already say is removed.
 */
export function readDraft<V extends object>(
  storage: Storage,
  key: string,
  fields: DraftFields<V>,
  baseline: V,
  now: number,
): ResumedDraft<V> | null {
  const stored = readStored(storage, key);

  if (stored === null || isExpired(stored, now)) {
    removeDraft(storage, key);

    return null;
  }

  const value = { ...baseline };
  const lost: string[] = [];
  let resumed = false;
  let changed = false;

  for (const [name, entry] of Object.entries(stored.fields)) {
    const field = Object.hasOwn(fields, name)
      ? fields[name as keyof V]
      : undefined;
    const parsed = field?.schema.safeParse(entry.value);

    if (parsed?.success !== true) {
      lost.push(entry.label);

      continue;
    }

    const current = baseline[name as keyof V];
    const taken = field?.prune ? field.prune(parsed.data) : parsed.data;

    if (!isSame(taken, parsed.data)) {
      lost.push(entry.label);
    }

    if (isSame(taken, current)) {
      continue;
    }

    value[name as keyof V] = taken;
    resumed = true;
    changed ||= !field?.suggested && !isSame(entry.base, current);
  }

  if (!resumed && lost.length === 0) {
    removeDraft(storage, key);

    return null;
  }

  return { value, lost, changed };
}

/** Removes the draft kept under exactly this key. */
export function removeDraft(storage: Storage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // Refused: there is nothing to remove it with.
  }
}

/** Removes every draft, or those whose key starts with `prefix`. */
export function clearDrafts(storage: Storage, prefix: string = PREFIX): void {
  for (const key of keysUnder(storage, prefix)) {
    removeDraft(storage, key);
  }
}

/** Removes the drafts too old to be resumed, whosever form they were. */
export function dropExpiredDrafts(storage: Storage, now: number): void {
  for (const key of keysUnder(storage, PREFIX)) {
    const stored = readStored(storage, key);

    if (stored === null || isExpired(stored, now)) {
      removeDraft(storage, key);
    }
  }
}

function isSame(one: unknown, other: unknown): boolean {
  return serialiseDraftValue(one) === serialiseDraftValue(other);
}

function sortKeys(_key: string, part: unknown): unknown {
  if (part === null || typeof part !== "object" || Array.isArray(part)) {
    return part;
  }

  return Object.fromEntries(
    Object.entries(part).sort(([one], [other]) => one.localeCompare(other)),
  );
}

function isExpired(stored: StoredDraft, now: number): boolean {
  return now - stored.savedAt >= DRAFT_LIFETIME_MS;
}

/** The entry under `key`, or `null` for none or one that cannot be read. */
function readStored(storage: Storage, key: string): StoredDraft | null {
  try {
    return storedSchema.parse(JSON.parse(storage.getItem(key) ?? "null"));
  } catch {
    return null;
  }
}

/** The keys under a prefix, listed first: removing while walking skips some. */
function keysUnder(storage: Storage, prefix: string): string[] {
  try {
    return Array.from(
      { length: storage.length },
      (_, index) => storage.key(index) ?? "",
    ).filter(key => key.startsWith(prefix));
  } catch {
    return [];
  }
}
