"use client";

/**
 * Home page: what needs attention now, and nothing else (design handoff, § A).
 * One card per échéance; doing it removes it from the screen. On frosty
 * evenings, the « Gel cette nuit » card comes first (SPEC § 12.8).
 */
import Link from "next/link";
import { useState } from "react";
import type { SoinEnvoye } from "@/lib/data/views";
import { homeTitle } from "@/lib/ui/dates";
import { type DeadlineView, doneTodayText } from "@/lib/ui/deadline";
import type { FrostCardView } from "@/lib/ui/frost";
import { DeadlineCard } from "../DeadlineCard";
import { type FrostActions, FrostCard } from "../FrostCard";
import { CheckIcon } from "../icons";
import { Screen } from "../Screen";
import { type AsideContent, DeadlinesAside } from "./Aside";
import { isoDay, shortDate, useToday } from "./useToday";

function EmptyState({ nextUp }: Readonly<{ nextUp: string | null }>) {
  return (
    <div className="flex flex-col gap-5 px-2 pt-[34px] pb-2 md:px-0 md:pt-[18px]">
      <div className="flex size-[54px] items-center justify-center rounded-full border-2 border-grid md:size-[60px]">
        <span className="h-0.5 w-2.5 rounded-sm bg-baseline md:w-3" />
      </div>
      <div className="flex max-w-[460px] flex-col gap-[9px]">
        <span className="font-display text-[24px] leading-[1.2] text-ink md:text-[25px]">
          Rien ne t'attend.
        </span>
        {nextUp && (
          <span className="text-[15px] leading-[1.55] text-pretty text-ink-secondary">
            {nextUp}
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-[9px]">
        <Link
          href="/a-venir"
          className="inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-[18px] font-display text-[14px] text-ink no-underline hover:bg-grid"
        >
          Voir à venir
        </Link>
      </div>
    </div>
  );
}

/** The real actions, when the page reads the database (absent in demo). */
export interface HomeActions {
  /** Ticks the échéance; returns the completion's id, or `null`. */
  readonly cocher: (echeanceId: string) => Promise<string | null>;
  readonly annuler: (completionIds: readonly string[]) => Promise<void>;
  /** A consumable replaced, once the date and the counter are confirmed. */
  readonly remplacer: (
    consommableId: string,
    le: string,
    compteur: string,
  ) => Promise<string | null>;
  /** An inspection passed, once the date and the defects are confirmed. */
  readonly controler: (
    echeanceId: string,
    limite: string,
    le: string,
    note: string,
  ) => Promise<string | null>;
  /** Pets' care, once its date is confirmed; an error message, or `null`. */
  readonly soigner: (
    soins: readonly SoinEnvoye[],
    le: string,
  ) => Promise<string | null>;
  readonly veille?: FrostActions;
}

/** The current frosty night, and where a plant can be moved. */
export interface HomeFrost {
  readonly card: FrostCardView;
  readonly emplacements: readonly string[];
}

export function HomeScreen({
  deadlines,
  fixedToday,
  nextUp,
  aside,
  actions,
  frost = null,
}: Readonly<{
  deadlines: readonly DeadlineView[];
  /** Frozen date of the demo data, otherwise `null`. */
  fixedToday: string | null;
  nextUp: string | null;
  aside: AsideContent | null;
  actions?: HomeActions;
  frost?: HomeFrost | null;
}>) {
  const today = useToday(fixedToday);
  const [done, setDone] = useState<readonly string[]>([]);
  const [open, setOpen] = useState<readonly string[]>([]);
  // The completions recorded from the home page, for « Annuler ».
  const [completions, setCompletions] = useState<readonly string[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  // The consumables replaced: recorded for good, without « Annuler ».
  const [remplaces, setRemplaces] = useState<readonly string[]>([]);

  const faire = (id: string) => {
    setDone(ids => [...ids, id]);
    setOpen(ids => ids.filter(other => other !== id));
    setErreur(null);
    actions
      ?.cocher(id)
      .then(completion => {
        if (completion !== null) {
          setCompletions(list => [...list, completion]);
        }
      })
      .catch(() => {
        // Nothing was recorded: the card comes back.
        setDone(ids => ids.filter(other => other !== id));
        setErreur("L'enregistrement a échoué. Réessaie dans un instant.");
      });
  };

  const annulerTout = () => {
    const aAnnuler = completions;
    setDone([]);
    setCompletions([]);
    setErreur(null);
    actions?.annuler(aAnnuler).catch(() => {
      setErreur("L'annulation a échoué : recharge la page.");
    });
  };
  const remaining = deadlines.filter(
    deadline => !done.includes(deadline.id) && !remplaces.includes(deadline.id),
  );
  const remplacer = (deadline: DeadlineView) => {
    const r = deadline.remplacement;

    return r && actions
      ? (le: string, compteur: string) =>
          actions.remplacer(r.consommableId, le, compteur).then(message => {
            if (message === null) {
              setRemplaces(ids => [...ids, deadline.id]);
            }

            return message;
          })
      : undefined;
  };
  // Recorded for good, without « Annuler ». The card stays if the inspection
  // noted is older than the last one: the page, read again, decides.
  const controler = (deadline: DeadlineView) => {
    const c = deadline.controle;

    return c && actions
      ? (le: string, note: string) =>
          actions.controler(deadline.id, c.limite, le, note)
      : undefined;
  };
  // Nothing is hidden here either: the home page, read again by the action,
  // shows the animals left, or none.
  const soigner = (deadline: DeadlineView) =>
    deadline.soins && actions?.soigner;
  const toggle = (id: string) =>
    setOpen(ids =>
      ids.includes(id) ? ids.filter(other => other !== id) : [...ids, id],
    );

  return (
    <Screen
      title={today === null ? " " : homeTitle(today)}
      // No subtitle while tasks remain: the count would duplicate the list.
      subtitle={
        remaining.length === 0 && frost === null
          ? "Plus rien pour aujourd'hui."
          : undefined
      }
      aside={aside && <DeadlinesAside content={aside} />}
    >
      {frost && (
        <FrostCard
          card={frost.card}
          emplacements={frost.emplacements}
          actions={actions?.veille}
        />
      )}

      {remaining.length > 0 && (
        <div className="flex flex-col gap-2.5">
          {remaining.map(deadline => (
            <DeadlineCard
              key={deadline.id}
              deadline={deadline}
              open={open.includes(deadline.id)}
              todayLabel={shortDate(today)}
              onToggle={() => toggle(deadline.id)}
              onDone={() => faire(deadline.id)}
              aujourdhui={isoDay(today)}
              onReplace={remplacer(deadline)}
              onControl={controler(deadline)}
              onCare={soigner(deadline)}
            />
          ))}
        </div>
      )}

      {erreur && (
        <p role="alert" className="m-0 px-1 text-[13px] text-ink-critical">
          {erreur}
        </p>
      )}

      {remaining.length === 0 && frost === null && (
        <EmptyState nextUp={nextUp} />
      )}

      {done.length > 0 && remaining.length > 0 && (
        <div className="flex items-center gap-[9px] px-1 pt-1 md:p-0">
          <CheckIcon
            size={15}
            color="var(--ink-muted)"
            style={{ flex: "none" }}
          />
          <span className="text-[12.5px] leading-[1.4] text-ink-muted">
            {doneTodayText(done.length)}
          </span>
          <button
            type="button"
            onClick={annulerTout}
            className="touch-target ml-auto cursor-pointer bg-transparent p-1.5 text-[12.5px] leading-none text-ink-secondary underline md:ml-0"
          >
            Annuler
          </button>
        </div>
      )}
    </Screen>
  );
}
