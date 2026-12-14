"use client";

/**
 * « Fait » sur un contrôle technique (décision du 14/12/2026) : avant
 * d'enregistrer, la date du passage — aujourd'hui, modifiable, souvent
 * antérieure — et les défauts relevés. Le prochain contrôle s'annonce avant
 * l'envoi (SPEC § 3.3). Pas d'« Annuler » après coup : cette étape évite
 * l'erreur de doigt, comme pour un consommable.
 */
import { useState } from "react";
import { prochainControle } from "@/lib/data/infos";
import { fromISO } from "@/lib/domain/plain-date";
import { BOUTON, BOUTON_SECONDAIRE, CHAMP, Champ } from "./forms/Champ";
import { dateLongue, ZONE_DE_TEXTE } from "./NoterIntervention";

export function ConfirmerControle({
  dernier,
  aujourdhui,
  onConfirm,
  onClose,
}: Readonly<{
  /** AAAA-MM-JJ du précédent passage, ou `null`. */
  dernier: string | null;
  /** AAAA-MM-JJ. */
  aujourdhui: string;
  onConfirm: (le: string, note: string) => Promise<string | null>;
  onClose: () => void;
}>) {
  const [le, setLe] = useState(aujourdhui);
  const [defauts, setDefauts] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const confirmer = () => {
    setEnvoi(true);
    setErreur(null);
    onConfirm(le, defauts)
      .then(message => setErreur(message))
      .catch(() => setErreur("L'enregistrement a échoué. Réessaie."))
      .finally(() => setEnvoi(false));
  };

  return (
    <div className="flex flex-col gap-3 rounded-[14px] border border-border p-3.5">
      <Champ libelle="Passé le">
        <input
          type="date"
          value={le}
          max={aujourdhui}
          onChange={event => setLe(event.target.value)}
          className={CHAMP}
          required
        />
      </Champ>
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
          onClick={onClose}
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
