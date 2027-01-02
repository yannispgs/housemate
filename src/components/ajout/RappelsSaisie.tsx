"use client";

/**
 * An échéance's reminders, added by hand (§ 6): a month before so as not to
 * forget it, then the day before… Each fits on a line: its delay, its unit, its
 * channels as icons (envelope, phone) and the cross removing it. The fields are
 * numbered in the order shown (`rappel0Nombre`…): the form arrives flat, two
 * fields of the same name would make one. ⚠️ Provisional: not yet drawn in
 * Claude Design.
 */
import { type ComponentType, useRef, useState } from "react";
import { RAPPELS_MAX } from "@/lib/data/saisie";
import { BOUTON_SECONDAIRE, LIBELLE, LISTE, NOMBRE } from "../forms/Champ";
import { CloseIcon, MailIcon, PhoneIcon } from "../icons";

/**
 * A channel, as a tickable pill: filled when chosen. The box stays inside the
 * pill, invisible, for the keyboard and screen readers.
 */
function Canal({
  name,
  libelle,
  Icone,
  coche = false,
}: Readonly<{
  name: string;
  libelle: string;
  Icone: ComponentType<{ readonly size?: number }>;
  coche?: boolean;
}>) {
  return (
    <label
      title={libelle}
      className="relative flex size-11 flex-none cursor-pointer items-center justify-center rounded-full border border-border text-ink-secondary has-[:checked]:border-transparent has-[:checked]:bg-brand-strong has-[:checked]:text-white has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-strong"
    >
      <input
        type="checkbox"
        name={name}
        defaultChecked={coche}
        aria-label={libelle}
        className="sr-only"
      />
      <Icone size={18} />
    </label>
  );
}

/** How many reminders a draft holds: they are numbered without a gap. */
function compter(valeurs: Readonly<Record<string, string>>): number {
  let rang = 0;

  while (valeurs[`rappel${rang}Nombre`] !== undefined) {
    rang += 1;
  }

  return rang;
}

export function RappelsSaisie({
  valeurs = {},
  erreurs,
  onLignes,
}: Readonly<{
  /** What had been typed, taken back from a draft, by field name. */
  valeurs?: Readonly<Record<string, string>>;
  erreurs: Readonly<Record<string, string>>;
  /** A reminder added or removed: the errors are to compute again. */
  onLignes: () => void;
}>) {
  // The reminders taken back hold the first keys, each equal to its rank.
  const [reprises] = useState(() => compter(valeurs));
  // A stable key per reminder: removing one does not empty the following ones.
  const suivant = useRef(reprises);
  const [cles, setCles] = useState<readonly number[]>(() =>
    Array.from({ length: reprises }, (_, rang) => rang),
  );

  const ajouter = () => {
    setCles(actuelles => [...actuelles, suivant.current]);
    suivant.current += 1;
    onLignes();
  };

  return (
    <fieldset className="flex flex-col gap-2.5 border-0 p-0">
      <legend className={`${LIBELLE} mb-2.5 p-0`}>Rappels (facultatif)</legend>
      <span className="text-[12.5px] leading-normal text-ink-secondary">
        Combien de temps avant la date, et par où :{" "}
        <MailIcon size={13} className="inline align-[-2px]" /> e-mail (dans le
        résumé du jour), <PhoneIcon size={13} className="inline align-[-2px]" />{" "}
        notification.
      </span>
      {cles.map((cle, rang) => (
        <div key={cle} className="flex flex-col gap-1">
          <span className="flex items-center gap-1.5">
            <input
              name={`rappel${rang}Nombre`}
              type="number"
              inputMode="numeric"
              min={0}
              required
              defaultValue={
                cle < reprises ? valeurs[`rappel${cle}Nombre`] : undefined
              }
              className={NOMBRE}
              // Four digits at most: the line keeps room for the channels.
              style={{ width: "3.75rem", paddingInline: "0.5rem" }}
              aria-label={`Délai du rappel ${rang + 1}`}
            />
            <select
              name={`rappel${rang}Unite`}
              defaultValue={
                (cle < reprises && valeurs[`rappel${cle}Unite`]) || "day"
              }
              className={`${LISTE} flex-1`}
              // No arrow drawn: the room kept on the right is useless.
              style={{ paddingInline: "0.75rem" }}
              aria-label={`Unité du rappel ${rang + 1}, avant la date`}
            >
              <option value="day">jours</option>
              <option value="week">semaines</option>
              <option value="month">mois</option>
            </select>
            <Canal
              name={`rappel${rang}Email`}
              libelle={`Rappel ${rang + 1} par e-mail`}
              Icone={MailIcon}
              coche={cle >= reprises || valeurs[`rappel${cle}Email`] === "on"}
            />
            <Canal
              name={`rappel${rang}Push`}
              libelle={`Rappel ${rang + 1} par notification`}
              Icone={PhoneIcon}
              coche={cle < reprises && valeurs[`rappel${cle}Push`] === "on"}
            />
            <button
              type="button"
              onClick={() => {
                setCles(actuelles => actuelles.filter(c => c !== cle));
                onLignes();
              }}
              className="flex size-9 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-ink-secondary hover:bg-grid"
              aria-label={`Retirer le rappel ${rang + 1}`}
            >
              <CloseIcon size={18} />
            </button>
          </span>
          {erreurs[`rappels.${rang}`] && (
            <span role="alert" className="text-[13px] text-ink-critical">
              {erreurs[`rappels.${rang}`]}
            </span>
          )}
        </div>
      ))}
      {erreurs.rappels && (
        <span role="alert" className="text-[13px] text-ink-critical">
          {erreurs.rappels}
        </span>
      )}
      {cles.length < RAPPELS_MAX && (
        <button type="button" onClick={ajouter} className={BOUTON_SECONDAIRE}>
          {cles.length === 0 ? "Ajouter un rappel" : "Ajouter un autre rappel"}
        </button>
      )}
    </fieldset>
  );
}
