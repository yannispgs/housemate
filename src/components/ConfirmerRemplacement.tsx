"use client";

/**
 * « Fait » on a consumable (SPEC § 5.3): before saving, the date it was
 * replaced (today, editable) and, with a counter, the mileage — optional, left
 * empty, the estimate being only a hint. No « Annuler » afterwards: this step
 * prevents the slip of the finger. What is typed is kept on the phone until
 * confirmed or cancelled.
 * ⚠️ Provisional: not yet drawn in Claude Design.
 */
import { useState } from "react";
import { z } from "zod";
import { useFormDraft } from "@/hooks/use-form-draft";
import type { RemplacementView } from "@/lib/ui/deadline";
import type { DraftFields } from "@/lib/ui/form-draft";
import { BOUTON, BOUTON_SECONDAIRE, CHAMP, Champ } from "./forms/Champ";
import { useJourOuverture } from "./forms/jour";
import { SaisieReprise } from "./SaisieReprise";

const KM = new Intl.NumberFormat("fr-FR");

/** `le`: as shown, the day it opens when untouched. */
interface Saisie {
  le: string;
  compteur: string;
}

const CHAMPS: DraftFields<Saisie> = {
  le: { label: "Remplacé le", schema: z.string(), suggested: true },
  compteur: { label: "Kilométrage", schema: z.string() },
};

export function ConfirmerRemplacement({
  remplacement,
  onConfirm,
  onClose,
}: Readonly<{
  remplacement: RemplacementView;
  onConfirm: (le: string, compteur: string) => Promise<string | null>;
  onClose: () => void;
}>) {
  const aujourdhui = useJourOuverture();
  const [date, setDate] = useState<string | null>(null);
  const le = date ?? aujourdhui;
  const [compteur, setCompteur] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const draft = useFormDraft<Saisie>({
    form: `remplacement.${remplacement.consommableId}`,
    fields: CHAMPS,
    value: { le, compteur },
    onResume: saisie => {
      setDate(saisie.le);
      setCompteur(saisie.compteur);
    },
  });

  const confirmer = () => {
    setEnvoi(true);
    setErreur(null);
    onConfirm(le, compteur)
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
      <Champ libelle="Remplacé le">
        <input
          type="date"
          value={le}
          max={aujourdhui}
          onChange={event => setDate(event.target.value)}
          className={CHAMP}
          required
        />
      </Champ>
      {remplacement.auCompteur && (
        <Champ
          libelle="Kilométrage (facultatif)"
          aide="Sans lui, la fiche signalera qu'il manque."
        >
          <input
            type="number"
            inputMode="numeric"
            min={0}
            value={compteur}
            onChange={event => setCompteur(event.target.value)}
            placeholder={
              remplacement.estimation === null
                ? "km au compteur"
                : `environ ${KM.format(remplacement.estimation)} km`
            }
            className={CHAMP}
          />
        </Champ>
      )}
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
