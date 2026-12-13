"use client";

/**
 * ⚠️ MAQUETTE — la section « Arrosage » d'une fiche plante (décisions des
 * 12 et 13/12/2026) : la frise seule, et le crayon pour l'édition. Des
 * périodes par plages de mois, chacune avec un intervalle et un volume ;
 * un rappel automatique à partir de 14 jours d'intervalle (option A).
 */
import { useState } from "react";
import {
  BOUTON,
  BOUTON_SECONDAIRE,
  Champ,
  LISTE,
  Ligne,
  NOMBRE,
} from "@/components/forms/Champ";
import { PencilIcon, TrashIcon } from "@/components/icons";
import { Panel } from "@/components/Screen";
import { EnTete, Frise, MOIS, moisDe, PiedEdition, plage } from "./commun";

const SEUIL_RAPPEL_JOURS = 14;
/** Un bouton-icône : 44 px de cible, comme le crayon des sections. */
const ICONE =
  "inline-flex size-11 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-ink-muted hover:bg-grid hover:text-ink";
const VOLUMES = { copieux: "Copieux", leger: "Léger" } as const;

type Volume = keyof typeof VOLUMES;
type Unite = "jour" | "semaine";

export interface PeriodeArrosage {
  readonly id: number;
  readonly du: number;
  readonly au: number;
  readonly nombre: number;
  readonly unite: Unite;
  readonly volume: Volume;
}

const jours = (p: Readonly<{ nombre: number; unite: Unite }>) =>
  p.unite === "semaine" ? p.nombre * 7 : p.nombre;

function rythme(p: Readonly<{ nombre: number; unite: Unite }>): string {
  if (p.nombre === 1) {
    return p.unite === "semaine" ? "Chaque semaine" : "Chaque jour";
  }

  return p.unite === "semaine"
    ? `Toutes les ${p.nombre} semaines`
    : `Tous les ${p.nombre} jours`;
}

function messageRappel(
  p: Readonly<{ du: number; au: number; nombre: number; unite: Unite }>,
): string {
  if (jours(p) < SEUIL_RAPPEL_JOURS) {
    return "Pas de rappel : en dessous de 14 jours, on s'en souvient.";
  }

  return `Un rappel « Arroser » ${rythme(p).toLowerCase()}, ${plage(p).toLowerCase()}.`;
}

function erreurDe(
  autres: readonly PeriodeArrosage[],
  du: number,
  au: number,
  n: number,
): string | null {
  const pris = moisDe({ du, au }).find(m =>
    autres.some(p => moisDe(p).includes(m)),
  );

  if (pris !== undefined) {
    return `${MOIS[pris]?.replace(/^./, c => c.toUpperCase())} est déjà dans une autre période.`;
  }

  if (!Number.isInteger(n) || n < 1) {
    return "Un nombre entier, 1 au moins.";
  }

  return null;
}

function Formulaire({
  periodes,
  initiale,
  fermer,
  valider,
}: Readonly<{
  periodes: readonly PeriodeArrosage[];
  initiale: PeriodeArrosage | null;
  fermer: () => void;
  valider: (p: Omit<PeriodeArrosage, "id">) => void;
}>) {
  const [du, setDu] = useState(initiale?.du ?? 4);
  const [au, setAu] = useState(initiale?.au ?? 8);
  const [nombre, setNombre] = useState(String(initiale?.nombre ?? 3));
  const [unite, setUnite] = useState<Unite>(initiale?.unite ?? "jour");
  const [volume, setVolume] = useState<Volume>(initiale?.volume ?? "copieux");
  const n = Number(nombre);
  const erreur = erreurDe(
    periodes.filter(p => p.id !== initiale?.id),
    du,
    au,
    n,
  );

  return (
    <form
      className="flex flex-col gap-4 rounded-[18px] border border-border p-4"
      onSubmit={event => {
        event.preventDefault();

        if (erreur === null) {
          valider({ du, au, nombre: n, unite, volume });
        }
      }}
    >
      <Ligne>
        <Champ libelle="Du mois">
          <select
            value={du}
            onChange={e => setDu(Number(e.target.value))}
            className={LISTE}
          >
            {MOIS.map((m, i) => (
              <option key={m} value={i}>
                {m}
              </option>
            ))}
          </select>
        </Champ>
        <Champ libelle="Au mois">
          <select
            value={au}
            onChange={e => setAu(Number(e.target.value))}
            className={LISTE}
          >
            {MOIS.map((m, i) => (
              <option key={m} value={i}>
                {m}
              </option>
            ))}
          </select>
        </Champ>
      </Ligne>
      <Champ libelle="Tous les">
        <span className="flex gap-2.5">
          <input
            type="number"
            inputMode="numeric"
            min={1}
            value={nombre}
            onChange={e => setNombre(e.target.value)}
            aria-label="Intervalle"
            className={NOMBRE}
          />
          <select
            value={unite}
            onChange={e => setUnite(e.target.value as Unite)}
            aria-label="Unité"
            className={LISTE}
          >
            <option value="jour">jours</option>
            <option value="semaine">semaines</option>
          </select>
        </span>
      </Champ>
      <fieldset className="m-0 flex min-w-0 flex-col border-0 p-0">
        <legend className="mb-2.5 p-0 text-[11.5px] leading-none font-semibold uppercase tracking-[.11em] text-ink-muted">
          Volume
        </legend>
        <span className="flex gap-1">
          {(Object.keys(VOLUMES) as Volume[]).map(v => (
            <button
              key={v}
              type="button"
              aria-pressed={v === volume}
              onClick={() => setVolume(v)}
              className="min-h-11 flex-1 cursor-pointer rounded-full border text-[14px]"
              style={{
                background:
                  v === volume ? "var(--brand-strong)" : "transparent",
                borderColor:
                  v === volume ? "var(--brand-strong)" : "var(--baseline)",
                color: v === volume ? "white" : "var(--ink-secondary)",
              }}
            >
              {VOLUMES[v]}
            </button>
          ))}
        </span>
      </fieldset>
      {erreur === null ? (
        <span className="text-[13.5px] text-ink">
          {messageRappel({ du, au, nombre: n, unite })}
        </span>
      ) : (
        <span role="alert" className="text-[13px] text-ink-critical">
          {erreur}
        </span>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <button type="button" onClick={fermer} className={BOUTON_SECONDAIRE}>
          Annuler
        </button>
        <button type="submit" className={BOUTON} disabled={erreur !== null}>
          {initiale ? "Valider" : "Ajouter"}
        </button>
      </div>
    </form>
  );
}

function LignePeriode({
  periode,
  modifier,
  retirer,
}: Readonly<{
  periode: PeriodeArrosage;
  modifier: () => void;
  retirer: () => void;
}>) {
  return (
    <li className="flex items-start justify-between gap-3">
      <span className="flex flex-col gap-0.5">
        <span className="text-[15px] text-ink">{plage(periode)}</span>
        <span className="text-[13.5px] text-ink-secondary">
          {rythme(periode)} · {VOLUMES[periode.volume].toLowerCase()}
        </span>
        <span className="text-[12.5px] text-ink-muted">
          {jours(periode) >= SEUIL_RAPPEL_JOURS
            ? "Rappel à chaque fois"
            : "Sans rappel (moins de 14 jours)"}
        </span>
      </span>
      <span className="-my-2 flex flex-none">
        <button
          type="button"
          aria-label={`Modifier la période ${plage(periode).toLowerCase()}`}
          onClick={modifier}
          className={ICONE}
        >
          <PencilIcon size={17} />
        </button>
        <button
          type="button"
          aria-label={`Retirer la période ${plage(periode).toLowerCase()}`}
          onClick={retirer}
          className={ICONE}
        >
          <TrashIcon size={17} />
        </button>
      </span>
    </li>
  );
}

export function Arrosage({
  initiales,
}: Readonly<{ initiales: readonly PeriodeArrosage[] }>) {
  const [periodes, setPeriodes] = useState(initiales);
  const [edition, setEdition] = useState(false);
  // `null` : aucun formulaire ; 0 : une nouvelle période ; sinon celle-là.
  const [forme, setForme] = useState<number | null>(null);
  const triees = [...periodes].sort((a, b) => a.du - b.du);

  return (
    <Panel className="gap-4 p-[18px]">
      <EnTete
        titre="Arrosage"
        edition={edition}
        editer={() => setEdition(true)}
      />
      {periodes.length === 0 ? (
        <span className="text-[13.5px] text-ink-secondary">
          Aucune période d'arrosage.
        </span>
      ) : (
        <Frise
          lignes={Object.values(VOLUMES)}
          actif={(ligne, m) =>
            periodes.some(
              p => VOLUMES[p.volume] === ligne && moisDe(p).includes(m),
            )
          }
          couleur="var(--period-action)"
          resume={triees
            .map(
              p =>
                `${plage(p)} : ${rythme(p).toLowerCase()}, ${VOLUMES[p.volume].toLowerCase()}`,
            )
            .join(". ")}
        />
      )}
      {edition && (
        <>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {triees.map(p =>
              forme === p.id ? (
                <li key={p.id}>
                  <Formulaire
                    periodes={periodes}
                    initiale={p}
                    fermer={() => setForme(null)}
                    valider={v => {
                      setPeriodes(
                        periodes.map(x =>
                          x.id === p.id ? { ...v, id: p.id } : x,
                        ),
                      );
                      setForme(null);
                    }}
                  />
                </li>
              ) : (
                <LignePeriode
                  key={p.id}
                  periode={p}
                  modifier={() => setForme(p.id)}
                  retirer={() =>
                    setPeriodes(periodes.filter(x => x.id !== p.id))
                  }
                />
              ),
            )}
          </ul>
          {forme === 0 ? (
            <Formulaire
              periodes={periodes}
              initiale={null}
              fermer={() => setForme(null)}
              valider={v => {
                setPeriodes([...periodes, { ...v, id: Date.now() }]);
                setForme(null);
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => setForme(0)}
              className={BOUTON_SECONDAIRE}
            >
              Ajouter une période
            </button>
          )}
          <PiedEdition
            fermer={() => {
              setForme(null);
              setEdition(false);
            }}
          />
        </>
      )}
    </Panel>
  );
}
