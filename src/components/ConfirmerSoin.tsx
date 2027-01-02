"use client";

/**
 * « Fait » on a pet's care (decision of 14/12/2026): before saving, its real
 * date — today, editable, often earlier — and, when several animals are due
 * it, which ones got it. The next time is announced before saving
 * (SPEC § 3.3). No « Annuler » afterwards: this step prevents the slip of the
 * finger, as for a technical inspection. A date far from the due one warns,
 * without blocking. What is chosen is kept on the phone until confirmed or
 * cancelled.
 */
import { useState } from "react";
import { z } from "zod";
import { useFormDraft } from "@/hooks/use-form-draft";
import type { SoinEnvoye } from "@/lib/data/views";
import { fromISO, toISO } from "@/lib/domain/plain-date";
import { prochainSoin, soinEloigne } from "@/lib/domain/soins";
import type { SoinsView } from "@/lib/ui/deadline";
import type { DraftFields } from "@/lib/ui/form-draft";
import { BOUTON, BOUTON_SECONDAIRE, Champ, DATE, LIBELLE } from "./forms/Champ";
import { useJourOuverture } from "./forms/jour";
import { dateLongue } from "./NoterIntervention";
import { SaisieReprise } from "./SaisieReprise";

/** `le`: as shown, the day it opens when untouched. */
interface Saisie {
  le: string;
  exclus: readonly string[];
}

/** Each animal's next time, on one line when it is the same for all. */
function ProchaineFois({
  soins,
  animaux,
  le,
}: Readonly<{
  soins: SoinsView;
  /** The animals ticked. */
  animaux: SoinsView["animaux"];
  /** YYYY-MM-DD. */
  le: string;
}>) {
  const prochains = animaux.map(({ echeanceId, nom, dernier }) => ({
    echeanceId,
    nom,
    date: prochainSoin(
      soins.every,
      fromISO(le),
      dernier === null ? null : fromISO(dernier),
    ),
  }));
  const [premier] = prochains;

  if (premier === undefined) {
    return null;
  }

  if (new Set(prochains.map(p => toISO(p.date))).size === 1) {
    return (
      <span className="text-[13.5px] text-ink">
        Prochaine fois : {dateLongue(premier.date)}
      </span>
    );
  }

  return (
    <div className="flex flex-col gap-1 text-[13.5px] text-ink">
      <span>Prochaine fois :</span>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {prochains.map(p => (
          <li key={p.echeanceId}>
            {p.nom} : {dateLongue(p.date)}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ConfirmerSoin({
  echeanceId,
  soins,
  onConfirm,
  onClose,
}: Readonly<{
  /** The draft is that of this échéance, for its due date. */
  echeanceId: string;
  soins: SoinsView;
  onConfirm: (
    soins: readonly SoinEnvoye[],
    le: string,
  ) => Promise<string | null>;
  onClose: () => void;
}>) {
  const aujourdhui = useJourOuverture();
  const [date, setDate] = useState<string | null>(null);
  const le = date ?? aujourdhui;
  // The ones unticked: all start ticked, even if the list changes meanwhile.
  const [exclus, setExclus] = useState<readonly string[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const plusieurs = soins.animaux.length > 1;
  const retenus = plusieurs
    ? soins.animaux.filter(a => !exclus.includes(a.echeanceId))
    : soins.animaux;
  const futur = le > aujourdhui;
  const dateValide = le !== "" && !futur;
  // All of them share the due date: the card groups them by it.
  const limite = soins.animaux[0]?.limite;

  // An animal no longer due is dropped from those unticked, and said.
  const champs: DraftFields<Saisie> = {
    le: { label: "Fait le", schema: z.string(), suggested: true },
    exclus: {
      label: "Animaux décochés",
      schema: z.array(z.string()),
      prune: ids =>
        ids.filter(id => soins.animaux.some(a => a.echeanceId === id)),
    },
  };
  const draft = useFormDraft<Saisie>({
    form: `soin.${echeanceId}.${limite}`,
    fields: champs,
    value: { le, exclus },
    onResume: saisie => {
      setDate(saisie.le);
      setExclus(saisie.exclus);
    },
  });

  const basculer = (id: string) =>
    setExclus(ids =>
      ids.includes(id) ? ids.filter(other => other !== id) : [...ids, id],
    );

  const confirmer = () => {
    setEnvoi(true);
    setErreur(null);
    onConfirm(
      retenus.map(({ echeanceId, limite }) => ({ echeanceId, limite })),
      le,
    )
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
      <Champ
        libelle="Fait le"
        erreur={futur ? "La date ne peut pas être dans le futur." : undefined}
      >
        <input
          type="date"
          value={le}
          max={aujourdhui}
          onChange={event => setDate(event.target.value)}
          className={DATE}
          required
        />
      </Champ>
      {plusieurs && (
        <fieldset className="m-0 flex min-w-0 flex-col border-0 p-0">
          <legend className={`${LIBELLE} p-0 pb-1`}>Pour</legend>
          {soins.animaux.map(({ echeanceId, nom }) => (
            <label
              key={echeanceId}
              className="flex min-h-11 cursor-pointer items-center gap-3"
            >
              <input
                type="checkbox"
                checked={!exclus.includes(echeanceId)}
                onChange={() => basculer(echeanceId)}
                className="size-5 flex-none accent-[var(--brand-strong)]"
              />
              <span className="text-[15px] text-ink">{nom}</span>
            </label>
          ))}
          {retenus.length === 0 && (
            <output className="text-[13px] text-ink-secondary">
              Coche au moins un animal.
            </output>
          )}
        </fieldset>
      )}
      {dateValide &&
        limite !== undefined &&
        soinEloigne(soins.every, fromISO(le), fromISO(limite)) && (
          <output className="text-[13.5px] font-semibold text-ink">
            ⚠️ Ce soin était prévu le {dateLongue(fromISO(limite))} : cette date
            en est loin. Vérifie-la, l'année surtout.
          </output>
        )}
      {dateValide && <ProchaineFois soins={soins} animaux={retenus} le={le} />}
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
          disabled={envoi || !dateValide || retenus.length === 0}
        >
          Confirmer
        </button>
      </div>
    </div>
  );
}
