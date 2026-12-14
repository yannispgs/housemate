"use client";

/**
 * ⚠️ MAQUETTE — la section « Arrosage » d'une fiche plante (décisions des
 * 12, 13 et 14/12/2026). Sur la fiche, la frise seule ; le crayon l'ouvre en
 * édition : on touche les cases pour choisir les mois et le volume, et
 * chaque période ainsi formée reçoit son intervalle. Un rappel automatique
 * à partir de 14 jours d'intervalle (option A).
 */
import { useState } from "react";
import { LISTE, NOMBRE } from "@/components/forms/Champ";
import { Panel } from "@/components/Screen";
import { EnTete, Frise, PiedEdition, plage, plages } from "./commun";

const SEUIL_RAPPEL_JOURS = 14;
const VOLUMES = { copieux: "Copieux", leger: "Léger" } as const;

export type Volume = keyof typeof VOLUMES;
type Unite = "jour" | "semaine";

interface Intervalle {
  readonly nombre: number;
  readonly unite: Unite;
}

/** Une période de départ, pour les plantes d'exemple. */
export interface PeriodeArrosage extends Intervalle {
  readonly du: number;
  readonly au: number;
  readonly volume: Volume;
}

/** Proposé à une nouvelle période, à corriger. */
const PAR_DEFAUT: Record<Volume, Intervalle> = {
  copieux: { nombre: 3, unite: "jour" },
  leger: { nombre: 3, unite: "semaine" },
};

const jours = (i: Intervalle) =>
  i.unite === "semaine" ? i.nombre * 7 : i.nombre;

function rythme(i: Intervalle): string {
  if (i.nombre === 1) {
    return i.unite === "semaine" ? "chaque semaine" : "chaque jour";
  }

  return i.unite === "semaine"
    ? `toutes les ${i.nombre} semaines`
    : `tous les ${i.nombre} jours`;
}

const cle = (p: Readonly<{ du: number; valeur: Volume | null }>) =>
  `${p.valeur}-${p.du}`;

/** Une période et son intervalle, modifiable sur place. */
function LignePeriode({
  du,
  au,
  volume,
  intervalle,
  changer,
}: Readonly<{
  du: number;
  au: number;
  volume: Volume;
  intervalle: Intervalle;
  changer: (i: Intervalle) => void;
}>) {
  const titre = `${plage({ du, au })} · ${VOLUMES[volume].toLowerCase()}`;
  const valide = Number.isInteger(intervalle.nombre) && intervalle.nombre >= 1;

  return (
    <li className="flex flex-col gap-2">
      <span className="text-[15px] text-ink">{titre}</span>
      <span className="flex items-center gap-2.5">
        <span className="flex-none text-[13.5px] text-ink-secondary">
          Tous les
        </span>
        <input
          type="number"
          inputMode="numeric"
          min={1}
          value={Number.isNaN(intervalle.nombre) ? "" : intervalle.nombre}
          onChange={e =>
            changer({ ...intervalle, nombre: Number(e.target.value) })
          }
          aria-label={`Intervalle, ${titre}`}
          className={NOMBRE}
        />
        <select
          value={intervalle.unite}
          onChange={e =>
            changer({ ...intervalle, unite: e.target.value as Unite })
          }
          aria-label={`Unité, ${titre}`}
          className={LISTE}
        >
          <option value="jour">jours</option>
          <option value="semaine">semaines</option>
        </select>
      </span>
      <span className="text-[12.5px] text-ink-muted">
        {!valide && "Un nombre entier, 1 au moins."}
        {valide &&
          (jours(intervalle) >= SEUIL_RAPPEL_JOURS
            ? `Rappel « Arroser » ${rythme(intervalle)}.`
            : "Sans rappel : en dessous de 14 jours, on s'en souvient.")}
      </span>
    </li>
  );
}

export function Arrosage({
  initiales,
}: Readonly<{ initiales: readonly PeriodeArrosage[] }>) {
  const [mois, setMois] = useState<readonly (Volume | null)[]>(() =>
    Array.from(
      { length: 12 },
      (_, m) =>
        initiales.find(
          p =>
            (p.du <= p.au && m >= p.du && m <= p.au) ||
            (p.du > p.au && (m >= p.du || m <= p.au)),
        )?.volume ?? null,
    ),
  );
  const [intervalles, setIntervalles] = useState<Record<string, Intervalle>>(
    () =>
      Object.fromEntries(
        initiales.map(p => [
          cle({ du: p.du, valeur: p.volume }),
          { nombre: p.nombre, unite: p.unite },
        ]),
      ),
  );
  const [edition, setEdition] = useState(false);
  const periodes = plages(mois).filter(
    (p): p is { du: number; au: number; valeur: Volume } => p.valeur !== null,
  );
  const intervalle = (p: { du: number; valeur: Volume }) =>
    intervalles[cle(p)] ?? PAR_DEFAUT[p.valeur];

  return (
    <Panel className="gap-4 p-[18px]">
      <EnTete
        titre="Arrosage"
        edition={edition}
        editer={() => setEdition(true)}
      />
      {periodes.length === 0 && !edition ? (
        <span className="text-[13.5px] text-ink-secondary">
          Aucune période d'arrosage.
        </span>
      ) : (
        <Frise
          lignes={Object.values(VOLUMES)}
          actif={(ligne, m) => {
            const v = mois[m];

            return v != null && VOLUMES[v] === ligne;
          }}
          couleur="var(--period-action)"
          resume={periodes
            .map(
              p =>
                `${plage(p)} : ${rythme(intervalle(p))}, ${VOLUMES[p.valeur].toLowerCase()}`,
            )
            .join(". ")}
          choisir={
            edition
              ? (ligne, m) => {
                  const v = (Object.keys(VOLUMES) as Volume[]).find(
                    k => VOLUMES[k] === ligne,
                  ) as Volume;

                  // Toucher une case verte retire le mois.
                  setMois(
                    mois.map((x, k) => (k === m ? (x === v ? null : v) : x)),
                  );
                }
              : undefined
          }
        />
      )}
      {edition && (
        <>
          <span className="text-[13px] text-ink-secondary">
            Touche une case pour arroser ce mois-là ; touche-la de nouveau pour
            l'enlever.
          </span>
          <ul className="m-0 flex list-none flex-col gap-4 p-0">
            {periodes.map(p => (
              <LignePeriode
                key={cle(p)}
                du={p.du}
                au={p.au}
                volume={p.valeur}
                intervalle={intervalle(p)}
                changer={i => setIntervalles({ ...intervalles, [cle(p)]: i })}
              />
            ))}
          </ul>
          <PiedEdition fermer={() => setEdition(false)} />
        </>
      )}
    </Panel>
  );
}
