"use client";

/**
 * « Fait » on a technical inspection (decision of 14/12/2026): before saving,
 * the date it was passed — today, editable, often earlier — and the defects
 * found. The next inspection is announced before saving (SPEC § 3.3). No
 * « Annuler » afterwards: this step prevents the slip of the finger, as for a
 * consumable. A date far from the due one of the inspection ticked warns,
 * without blocking (decision of 14/12/2026). What is typed is kept on the phone
 * until confirmed or cancelled.
 */
import { useState } from "react";
import { z } from "zod";
import { useFormDraft } from "@/hooks/use-form-draft";
import { controleEloigne } from "@/lib/data/controle";
import { prochainControle } from "@/lib/data/infos";
import { fromISO } from "@/lib/domain/plain-date";
import type { DraftFields } from "@/lib/ui/form-draft";
import { BOUTON, BOUTON_SECONDAIRE, Champ, DATE } from "./forms/Champ";
import { useJourOuverture } from "./forms/jour";
import { dateLongue, ZONE_DE_TEXTE } from "./NoterIntervention";
import { SaisieReprise } from "./SaisieReprise";

/** `le`: as shown, the day it opens when untouched. */
interface Saisie {
  le: string;
  defauts: string;
}

const CHAMPS: DraftFields<Saisie> = {
  le: { label: "Passé le", schema: z.string(), suggested: true },
  defauts: { label: "Défauts relevés", schema: z.string() },
};

export function ConfirmerControle({
  echeanceId,
  dernier,
  limite,
  onConfirm,
  onClose,
}: Readonly<{
  /** The draft is that of this échéance, for this due date. */
  echeanceId: string;
  /** YYYY-MM-DD of the previous one, or `null`. */
  dernier: string | null;
  /** YYYY-MM-DD: the due date of the inspection ticked. */
  limite: string;
  onConfirm: (le: string, note: string) => Promise<string | null>;
  onClose: () => void;
}>) {
  const aujourdhui = useJourOuverture();
  const [date, setDate] = useState<string | null>(null);
  const le = date ?? aujourdhui;
  const [defauts, setDefauts] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const draft = useFormDraft<Saisie>({
    form: `controle.${echeanceId}.${limite}`,
    fields: CHAMPS,
    value: { le, defauts },
    onResume: saisie => {
      setDate(saisie.le);
      setDefauts(saisie.defauts);
    },
  });

  const confirmer = () => {
    setEnvoi(true);
    setErreur(null);
    onConfirm(le, defauts)
      .then(message => {
        if (message === null) {
          draft.forget();
        }

        setErreur(message);
      })
      .catch(() => setErreur("L'enregistrement a échoué. Réessaie."))
      .finally(() => setEnvoi(false));
  };

  return (
    <div className="flex flex-col gap-3 rounded-[14px] border border-border p-3.5">
      <SaisieReprise draft={draft} />
      <Champ libelle="Passé le">
        <input
          type="date"
          value={le}
          max={aujourdhui}
          onChange={event => setDate(event.target.value)}
          className={DATE}
          required
        />
      </Champ>
      {le !== "" && controleEloigne(fromISO(le), limite) && (
        <output className="text-[13.5px] font-semibold text-ink">
          ⚠️ Ce contrôle était à faire avant le {dateLongue(fromISO(limite))} :
          cette date en est à plus de six mois. Vérifie-la, l'année surtout.
        </output>
      )}
      {le !== "" && (
        <span className="text-[13.5px] text-ink">
          Prochain contrôle technique :{" "}
          {dateLongue(
            prochainControle(
              fromISO(le),
              dernier === null ? null : fromISO(dernier),
            ),
          )}
        </span>
      )}
      <Champ
        libelle="Défauts relevés (facultatif)"
        aide="Tels qu'ils figurent sur le procès-verbal."
      >
        <textarea
          value={defauts}
          maxLength={2000}
          rows={3}
          onChange={event => setDefauts(event.target.value)}
          className={ZONE_DE_TEXTE}
        />
      </Champ>
      {erreur && (
        <span role="alert" className="text-[13px] text-ink-critical">
          {erreur}
        </span>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            draft.forget();
            onClose();
          }}
          className={BOUTON_SECONDAIRE}
          disabled={envoi}
        >
          Annuler
        </button>
        <button
          type="button"
          onClick={confirmer}
          className={BOUTON}
          disabled={envoi || le === ""}
        >
          Confirmer
        </button>
      </div>
    </div>
  );
}
