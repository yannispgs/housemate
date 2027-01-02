"use client";

/**
 * A fiche's title, renamed in place (SPEC § 4.2, decision of 25/10/2026): the
 * pencil opens the field, Enter or ✓ saves, Escape cancels. What is typed is
 * kept on the phone across a reload. ⚠️ Provisional: not yet drawn in Claude
 * Design.
 */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { z } from "zod";
import { useFormDraft } from "@/hooks/use-form-draft";
import { tenterMessage } from "@/lib/ui/envoi";
import type { DraftFields } from "@/lib/ui/form-draft";
import { renommer } from "../../../app/_actions/fiche";
import { CHAMP } from "../forms/Champ";
import { CheckIcon, PencilIcon } from "../icons";
import { SaisieReprise } from "../SaisieReprise";

const CHAMPS: DraftFields<{ titre: string }> = {
  titre: { label: "Nom", schema: z.string() },
};

/** An icon button of the fiche, 44 px for the finger. */
export const ICONE =
  "inline-flex size-11 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-ink-muted hover:bg-grid hover:text-ink disabled:opacity-60";

export function TitreFiche({
  ficheId,
  titre,
}: Readonly<{ ficheId: string; titre: string }>) {
  const [edition, setEdition] = useState(false);
  const [brouillon, setBrouillon] = useState(titre);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const router = useRouter();
  const champ = useRef<HTMLInputElement>(null);

  const draft = useFormDraft({
    form: edition ? `titre.${ficheId}` : null,
    fields: CHAMPS,
    value: { titre: brouillon },
    onResume: saisie => setBrouillon(saisie.titre),
  });

  // The field opens from the pencil: the cursor goes there.
  useEffect(() => {
    if (edition) {
      champ.current?.focus();
    }
  }, [edition]);

  // Saved or cancelled: nothing is kept.
  const fermer = () => {
    draft.forget();
    setEdition(false);
    setErreur(null);
  };

  if (!edition) {
    return (
      <span className="inline-flex items-center gap-1">
        {titre}
        <button
          type="button"
          aria-label="Renommer"
          className={ICONE}
          onClick={() => {
            setBrouillon(titre);
            setEdition(true);
          }}
        >
          <PencilIcon size={18} />
        </button>
      </span>
    );
  }

  // No <form>: the title is in an <h1>, which does not accept one.
  const enregistrer = () =>
    demarrer(async () => {
      const probleme = await tenterMessage(() => renommer(ficheId, brouillon));

      if (probleme === null) {
        fermer();
        router.refresh();
      } else {
        setErreur(probleme);
      }
    });

  return (
    <span className="flex flex-col gap-1.5">
      <span className="flex items-center gap-1">
        <input
          ref={champ}
          aria-label="Nom de la fiche"
          value={brouillon}
          maxLength={120}
          onChange={event => setBrouillon(event.target.value)}
          onKeyDown={event => {
            if (event.key === "Escape") {
              fermer();
            } else if (event.key === "Enter") {
              event.preventDefault();
              enregistrer();
            }
          }}
          className={`${CHAMP} font-display text-[20px]`}
        />
        <button
          type="button"
          onClick={enregistrer}
          aria-label="Enregistrer le nom"
          className={ICONE}
          disabled={enCours}
        >
          <CheckIcon size={20} />
        </button>
      </span>
      {/* In a heading: no dialog. */}
      <SaisieReprise draft={draft} enLigne />
      {erreur && (
        <span className="text-[13px] font-normal text-ink-critical">
          {erreur}
        </span>
      )}
    </span>
  );
}
