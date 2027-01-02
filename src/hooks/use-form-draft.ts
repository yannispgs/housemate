"use client";

import { useLayoutEffect, useReducer, useRef, useState } from "react";

import {
  clearDrafts,
  type DraftFields,
  draftKey,
  dropExpiredDrafts,
  readDraft,
  removeDraft,
  serialiseDraftValue,
  writeDraft,
} from "@/lib/ui/form-draft";

export interface FormDraft {
  /** What to say about the draft taken back, `null` when none was. */
  resumed: { lost: string[]; changed: boolean } | null;
  /** The form was saved or cancelled: drops the draft, keeps the form as is. */
  forget: () => void;
  /** « Effacer »: puts the form back as it opened and drops the draft. */
  restart: () => void;
}

/** A draft in the hands of the form itself, which knows its value. */
export interface SavableDraft<V> extends FormDraft {
  /**
   * The form was saved and stays on screen. `opensOn` is what it would open on
   * now: what was typed while the save was under way still differs from it, and
   * is kept.
   */
  saved: (opensOn: V) => void;
}

/** The form being kept, and what its changes are measured against. */
interface Tracked<V> {
  key: string;
  baseline: V;
  /** The last value seen, serialised: only a change of it is written. */
  written: string;
  /** Closed since (`form` back to `null`): a return may find it emptied. */
  closed: boolean;
  /** Forgotten: the value of the next render is the new baseline. */
  forgotten: boolean;
}

/**
 * Keeps what is typed in a form on the phone, and takes it back when the form
 * is opened again. The form's state stays its own: this hook reads `value` and
 * hands a whole one back through `onResume`.
 *
 * Call it **where the state lives**, and give `form` only once that state holds
 * what the form opens on (lists loaded, record read): the value at that moment
 * is the baseline, and only what differs from it is kept. Nothing here is
 * cleared by leaving the page or unmounting — saving and cancelling call
 * `forget()`, in the same tick as they reset the state; a form that stays as it
 * is once saved calls `saved()` instead.
 *
 * Layout effects, so a resumed form is never painted empty first.
 */
export function useFormDraft<V extends object>({
  form,
  fields,
  value,
  onResume,
}: {
  /** Which form, and on what: `piece.<ficheId>`. `null`: not ready, nothing kept. */
  form: string | null;
  /** A module-level constant, or memoised. */
  fields: DraftFields<V>;
  /** The state as it stands. */
  value: V;
  /** Puts a whole value into the form's state. */
  onResume: (value: V) => void;
}): SavableDraft<V> {
  const tracked = useRef<Tracked<V> | null>(null);
  const [notice, setNotice] = useState<{
    form: string;
    resumed: NonNullable<FormDraft["resumed"]>;
  } | null>(null);
  // Only there to force the render after which `forget()` takes its baseline,
  // and `saved()` keeps what differs from the one it was given.
  const [, rerender] = useReducer((count: number) => count + 1, 0);

  // No dependency list: the value is a new object at every render, and it is
  // its serialised form that says whether anything changed.
  useLayoutEffect(() => {
    const key = accountKey(form);
    const storage = phoneStorage();

    if (form === null || key === null || storage === null) {
      tracked.current = putAway(tracked.current);

      return;
    }

    const serialised = serialiseDraftValue(value);

    if (carriesOn(tracked.current, key, serialised)) {
      tracked.current = keepUp(
        storage,
        tracked.current,
        fields,
        value,
        serialised,
      );

      return;
    }

    dropExpiredDrafts(storage, Date.now());

    const draft = readDraft(storage, key, fields, value, Date.now());

    tracked.current = {
      key,
      baseline: value,
      written: serialised,
      closed: false,
      forgotten: false,
    };
    setNotice(
      draft && {
        form,
        resumed: { lost: draft.lost, changed: draft.changed },
      },
    );

    if (draft !== null) {
      onResume(draft.value);
    }
  });

  function forget() {
    // The form of the render that made this call: a save still in flight must
    // not forget whatever was opened in the meantime.
    const key = accountKey(form) ?? tracked.current?.key;
    const storage = phoneStorage();

    if (key === undefined || storage === null) {
      return;
    }

    removeDraft(storage, key);

    if (tracked.current?.key === key) {
      tracked.current.forgotten = true;
      rerender();
    }

    setNotice(null);
  }

  function saved(opensOn: V) {
    const key = accountKey(form);
    const storage = phoneStorage();

    setNotice(null);

    if (key === null || storage === null) {
      return;
    }

    removeDraft(storage, key);

    if (tracked.current?.key === key) {
      tracked.current.baseline = opensOn;
      // Unlike any value: the next render writes, whatever it holds.
      tracked.current.written = "";
      rerender();
    }
  }

  function restart() {
    const current = tracked.current;
    const storage = phoneStorage();

    if (current === null || storage === null) {
      return;
    }

    removeDraft(storage, current.key);
    setNotice(null);
    onResume(current.baseline);
  }

  return {
    resumed: notice !== null && notice.form === form ? notice.resumed : null,
    forget,
    saved,
    restart,
  };
}

/** A form going away: still followed, unless it was forgotten first. */
function putAway<V>(current: Tracked<V> | null): Tracked<V> | null {
  if (current === null || current.forgotten) {
    return null;
  }

  return { ...current, closed: true };
}

/** The same form still open, or back with its state as it was left. */
function carriesOn<V>(
  current: Tracked<V> | null,
  key: string,
  serialised: string,
): current is Tracked<V> {
  return (
    current?.key === key && (!current.closed || current.written === serialised)
  );
}

/** Writes what changed since the last render, or takes the new baseline. */
function keepUp<V extends object>(
  storage: Storage,
  current: Tracked<V>,
  fields: DraftFields<V>,
  value: V,
  serialised: string,
): Tracked<V> {
  const baseline = current.forgotten ? value : current.baseline;

  if (!current.forgotten && current.written !== serialised) {
    writeDraft(storage, current.key, fields, baseline, value, Date.now());
  }

  return {
    ...current,
    baseline,
    written: serialised,
    closed: false,
    forgotten: false,
  };
}

/** Drops this account's drafts whose form starts with `formPrefix`. */
export function forgetDrafts(formPrefix: string): void {
  const prefix = accountKey(formPrefix);
  const storage = phoneStorage();

  if (prefix !== null && storage !== null) {
    clearDrafts(storage, prefix);
  }
}

/** Drops every account's drafts: signing out leaves nothing on the phone. */
export function forgetEveryDraft(): void {
  const storage = phoneStorage();

  if (storage !== null) {
    clearDrafts(storage);
  }
}

/**
 * Where the signed-in account keeps a form's draft. The root layout writes the
 * account on `<body>`; signed out, there is none and nothing is kept.
 */
function accountKey(form: string | null): string | null {
  const owner = document.body.dataset.account;

  return form === null || owner === undefined ? null : draftKey(owner, form);
}

/** The phone's storage; a browser refusing it throws on the mere mention. */
function phoneStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
