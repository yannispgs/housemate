"use client";

/**
 * The « Veille gel » section of the settings (SPEC § 12.8, decisions of 26/10
 * and 19/11/2026): one measured margin per location, outside and veranda, the
 * one in force and the one the watch proposes after enough cold nights.
 * Nothing changes without « Appliquer ».
 * ⚠️ Provisional: not yet drawn in Claude Design.
 */
import { useState, useTransition } from "react";
import { tenterMessage } from "@/lib/ui/envoi";
import type { MarginLocationView, MarginView } from "@/lib/ui/frost";
import { CheckIcon } from "./icons";
import { Panel } from "./Screen";

const PANEL_LABEL =
  "text-[11.5px] leading-none font-semibold uppercase tracking-[.11em] text-ink-muted";

type Appliquer = (proposition: string) => Promise<string | null>;

function Marge({
  marge,
  appliquer,
}: Readonly<{ marge: MarginLocationView; appliquer?: Appliquer }>) {
  const [appliquee, setAppliquee] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const proposition = marge.proposition;

  return (
    <section aria-label={marge.libelle} className="flex flex-col gap-2">
      <span className="flex items-baseline justify-between gap-3">
        <span className="text-[15px] leading-[1.3] text-ink">
          Marge · {marge.libelle}
        </span>
        <span className="font-display text-[15px] text-ink">
          {appliquee && proposition ? proposition.valeur : marge.actuelle}
        </span>
      </span>
      <span className="text-[12.5px] leading-normal text-pretty text-ink-secondary">
        {appliquee ? "Appliquée aujourd'hui." : marge.origine} {marge.role}
      </span>

      {proposition && !appliquee && (
        <section
          aria-label={`Marge proposée · ${marge.libelle}`}
          className="flex flex-col gap-2.5 rounded-[var(--radius-md)] bg-grid p-3"
        >
          <span className="text-[15px] leading-[1.3] text-ink">
            Proposée : {proposition.valeur}
          </span>
          <span className="text-[12.5px] leading-normal text-pretty text-ink-secondary">
            {proposition.base}
          </span>
          {erreur && (
            <span role="alert" className="text-[13px] text-ink-critical">
              {erreur}
            </span>
          )}
          <button
            type="button"
            disabled={enCours}
            onClick={() =>
              demarrer(async () => {
                setErreur(null);
                const probleme = appliquer
                  ? await tenterMessage(() => appliquer(proposition.id))
                  : null;

                if (probleme === null) {
                  setAppliquee(true);
                } else {
                  setErreur(probleme);
                }
              })
            }
            className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 self-start rounded-full border border-border bg-surface px-[18px] font-display text-[14px] text-ink hover:bg-grid disabled:opacity-60"
          >
            <CheckIcon size={15} color="var(--ink-muted)" />
            Appliquer
          </button>
        </section>
      )}
    </section>
  );
}

export function VeilleGelPanel({
  marge,
  appliquer,
}: Readonly<{
  marge: MarginView;
  /** Server action; absent in demo. */
  appliquer?: Appliquer;
}>) {
  return (
    <Panel className="gap-4 p-[18px]">
      <span className={PANEL_LABEL}>Veille gel</span>
      {marge.map(m => (
        <Marge key={m.emplacement} marge={m} appliquer={appliquer} />
      ))}
    </Panel>
  );
}
