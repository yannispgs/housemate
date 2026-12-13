"use client";

/**
 * ⚠️ MAQUETTE — page d'essai, sans enregistrement, retirée avant fusion.
 * La section « Arrosage » d'une fiche plante (décisions du 12/12/2026) :
 * des périodes par plages de mois, chacune avec un intervalle et un volume ;
 * un rappel seulement à partir de 14 jours d'intervalle.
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
import { Panel, Screen, SectionLabel } from "@/components/Screen";
import { Emplacement } from "./_components/Emplacement";

const MOIS = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];
const INITIALES = "JFMAMJJASOND".split("");
const SEUIL_RAPPEL_JOURS = 14;

type Volume = "copieux" | "leger";
type Unite = "jour" | "semaine";

interface Periode {
  readonly id: number;
  /** 0 = janvier. Une plage peut passer l'année : octobre → avril. */
  readonly du: number;
  readonly au: number;
  readonly nombre: number;
  readonly unite: Unite;
  readonly volume: Volume;
}

function moisDe(p: Pick<Periode, "du" | "au">): number[] {
  const mois = [p.du];

  for (let m = p.du; m !== p.au; ) {
    m = (m + 1) % 12;
    mois.push(m);
  }

  return mois;
}

const jours = (p: Pick<Periode, "nombre" | "unite">) =>
  p.unite === "semaine" ? p.nombre * 7 : p.nombre;

function rythme(p: Pick<Periode, "nombre" | "unite">): string {
  if (p.nombre === 1) {
    return p.unite === "semaine" ? "Chaque semaine" : "Chaque jour";
  }

  return p.unite === "semaine"
    ? `Toutes les ${p.nombre} semaines`
    : `Tous les ${p.nombre} jours`;
}

const plage = (p: Pick<Periode, "du" | "au">) =>
  p.du === p.au
    ? `En ${MOIS[p.du]}`
    : `${MOIS[p.du]?.replace(/^./, c => c.toUpperCase())} → ${MOIS[p.au]}`;

function Frise({ periodes }: Readonly<{ periodes: readonly Periode[] }>) {
  const lignes: [Volume, string][] = [
    ["copieux", "Copieux"],
    ["leger", "Léger"],
  ];

  return (
    <div aria-hidden="true" className="flex flex-col gap-1.5">
      {lignes.map(([volume, libelle]) => {
        const actifs = new Set(
          periodes.filter(p => p.volume === volume).flatMap(moisDe),
        );

        return (
          <div key={volume} className="flex items-center gap-2">
            <span className="w-16 flex-none text-[12.5px] text-ink-secondary">
              {libelle}
            </span>
            <span className="grid flex-1 grid-cols-12 gap-[2px]">
              {INITIALES.map((_, m) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: douze mois fixes.
                  key={m}
                  className="h-5 rounded-[4px] border"
                  style={{
                    background: actifs.has(m)
                      ? "var(--period-action)"
                      : "var(--surface)",
                    borderColor: actifs.has(m)
                      ? "var(--period-action)"
                      : "var(--border)",
                  }}
                />
              ))}
            </span>
          </div>
        );
      })}
      <div className="flex gap-2">
        <span className="w-16 flex-none" />
        <span className="grid flex-1 grid-cols-12 gap-[2px]">
          {INITIALES.map((l, m) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: douze mois fixes.
              key={m}
              className="text-center text-[11px] text-ink-muted"
            >
              {l}
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}

function Formulaire({
  periodes,
  initiale,
  fermer,
  valider,
}: Readonly<{
  periodes: readonly Periode[];
  initiale: Periode | null;
  fermer: () => void;
  valider: (p: Omit<Periode, "id">) => void;
}>) {
  const [du, setDu] = useState(initiale?.du ?? 4);
  const [au, setAu] = useState(initiale?.au ?? 8);
  const [nombre, setNombre] = useState(String(initiale?.nombre ?? 3));
  const [unite, setUnite] = useState<Unite>(initiale?.unite ?? "jour");
  const [volume, setVolume] = useState<Volume>(initiale?.volume ?? "copieux");
  const n = Number(nombre);
  const autres = periodes.filter(p => p.id !== initiale?.id);
  const pris = moisDe({ du, au }).find(m =>
    autres.some(p => moisDe(p).includes(m)),
  );
  const erreur =
    pris === undefined
      ? !Number.isInteger(n) || n < 1
        ? "Un nombre entier, 1 au moins."
        : null
      : `${MOIS[pris]?.replace(/^./, c => c.toUpperCase())} est déjà dans une autre période.`;
  const rappel = jours({ nombre: n, unite }) >= SEUIL_RAPPEL_JOURS;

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
      <fieldset className="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0">
        <legend className="mb-2.5 p-0 text-[11.5px] leading-none font-semibold uppercase tracking-[.11em] text-ink-muted">
          Volume
        </legend>
        <span className="flex gap-1">
          {(
            [
              ["copieux", "Copieux"],
              ["leger", "Léger"],
            ] as const
          ).map(([v, libelle]) => (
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
              {libelle}
            </button>
          ))}
        </span>
      </fieldset>
      <span className="text-[13.5px] text-ink">
        {erreur === null &&
          (rappel
            ? `Un rappel « Arroser » ${rythme({ nombre: n, unite }).toLowerCase()}, ${plage({ du, au }).toLowerCase()}.`
            : "Pas de rappel : en dessous de 14 jours, on s'en souvient.")}
      </span>
      {erreur && (
        <span role="alert" className="text-[13px] text-ink-critical">
          {erreur}
        </span>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <button type="button" onClick={fermer} className={BOUTON_SECONDAIRE}>
          Annuler
        </button>
        <button type="submit" className={BOUTON} disabled={erreur !== null}>
          {initiale ? "Enregistrer" : "Ajouter"}
        </button>
      </div>
    </form>
  );
}

export default function Page() {
  const [periodes, setPeriodes] = useState<readonly Periode[]>([
    { id: 1, du: 4, au: 8, nombre: 3, unite: "jour", volume: "copieux" },
    { id: 2, du: 9, au: 3, nombre: 3, unite: "semaine", volume: "leger" },
  ]);
  // `null` : fermé ; 0 : une nouvelle période ; sinon celle qu'on modifie.
  const [edition, setEdition] = useState<number | null>(null);

  return (
    <Screen title="Le citronnier">
      <Panel className="gap-4 p-[18px]">
        <SectionLabel>Arrosage</SectionLabel>
        <Frise periodes={periodes} />
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {[...periodes]
            .sort((a, b) => a.du - b.du)
            .map(p =>
              edition === p.id ? (
                <li key={p.id}>
                  <Formulaire
                    periodes={periodes}
                    initiale={p}
                    fermer={() => setEdition(null)}
                    valider={v => {
                      setPeriodes(
                        periodes.map(x =>
                          x.id === p.id ? { ...v, id: p.id } : x,
                        ),
                      );
                      setEdition(null);
                    }}
                  />
                </li>
              ) : (
                <li
                  key={p.id}
                  className="flex items-start justify-between gap-3"
                >
                  <span className="flex flex-col gap-0.5">
                    <span className="text-[15px] text-ink">{plage(p)}</span>
                    <span className="text-[13.5px] text-ink-secondary">
                      {rythme(p)} ·{" "}
                      {p.volume === "copieux" ? "copieux" : "léger"}
                    </span>
                    <span className="text-[12.5px] text-ink-muted">
                      {jours(p) >= SEUIL_RAPPEL_JOURS
                        ? "Rappel à chaque fois"
                        : "Sans rappel (moins de 14 jours)"}
                    </span>
                  </span>
                  <span className="flex flex-none gap-3">
                    <button
                      type="button"
                      onClick={() => setEdition(p.id)}
                      className="min-h-11 cursor-pointer border-0 bg-transparent p-0 text-[13.5px] text-ink underline"
                    >
                      Modifier
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPeriodes(periodes.filter(x => x.id !== p.id))
                      }
                      className="min-h-11 cursor-pointer border-0 bg-transparent p-0 text-[13.5px] text-ink underline"
                    >
                      Retirer
                    </button>
                  </span>
                </li>
              ),
            )}
        </ul>
        {edition === 0 ? (
          <Formulaire
            periodes={periodes}
            initiale={null}
            fermer={() => setEdition(null)}
            valider={v => {
              setPeriodes([...periodes, { ...v, id: Date.now() }]);
              setEdition(null);
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => setEdition(0)}
            className={BOUTON_SECONDAIRE}
          >
            Ajouter une période
          </button>
        )}
      </Panel>
      <Emplacement />
    </Screen>
  );
}
