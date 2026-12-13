"use client";

/**
 * ⚠️ MAQUETTE — l'emplacement d'une plante au fil de l'année (décisions du
 * 13/12/2026) : un lieu par mois ; à chaque changement, un rappel souple
 * visible dès le 1er du dernier mois, avec sa condition ; par grand froid,
 * où la mettre (l'alerte gel le dira).
 */
import { useState } from "react";
import { CHAMP, Champ, LISTE } from "@/components/forms/Champ";
import { Panel } from "@/components/Screen";
import { capitale, EnTete, Frise, MOIS, PiedEdition, plage } from "./commun";

export const LIEUX = ["Extérieur", "Véranda", "Intérieur chauffé"] as const;

export type Lieu = (typeof LIEUX)[number];
export type Froid = "rester" | "veranda" | "interieur";

const FROID: Record<Froid, string> = {
  rester: "Reste sur place",
  veranda: "Rentrer en véranda",
  interieur: "Rentrer à l'intérieur chauffé",
};

interface Plage {
  du: number;
  au: number;
  lieu: Lieu;
}

/** Les plages consécutives d'un même lieu, passage d'année compris. */
function plages(mois: readonly Lieu[]): Plage[] {
  const debut = mois.findIndex((l, m) => l !== mois[(m + 11) % 12]);

  if (debut === -1) {
    return [{ du: 0, au: 11, lieu: mois[0] as Lieu }];
  }

  const resultat: Plage[] = [];

  for (let i = 0; i < 12; i++) {
    const m = (debut + i) % 12;
    const lieu = mois[m] as Lieu;
    const derniere = resultat.at(-1);

    if (derniere?.lieu === lieu) {
      derniere.au = m;
    } else {
      resultat.push({ du: m, au: m, lieu });
    }
  }

  return resultat;
}

const geste = (lieu: Lieu) =>
  lieu === "Extérieur" ? "Sortir" : `Rentrer en ${lieu.toLowerCase()}`;

/** La condition proposée d'office : à corriger plante par plante. */
const conditionParDefaut = (lieu: Lieu) =>
  lieu === "Extérieur"
    ? "Attendre la fin des gelées"
    : "Avant les premières gelées";

/**
 * La frise en édition, tournée d'un quart : un mois par ligne, un lieu par
 * colonne. Une case touchée y met le mois ; chaque case fait 44 px au moins,
 * ce que douze colonnes sur la largeur d'un iPhone ne permettent pas.
 */
function Grille({
  mois,
  changer,
}: Readonly<{ mois: readonly Lieu[]; changer: (mois: Lieu[]) => void }>) {
  return (
    <table className="w-full table-fixed border-separate border-spacing-[3px]">
      <thead>
        <tr>
          <td />
          {LIEUX.map(l => (
            <th
              key={l}
              scope="col"
              className="pb-1 text-center text-[12px] leading-tight font-normal text-ink-secondary"
            >
              {l}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {MOIS.map((m, i) => (
          <tr key={m}>
            <th
              scope="row"
              className="w-[5.5rem] pr-1 text-left text-[13.5px] font-normal text-ink"
            >
              {capitale(m)}
            </th>
            {LIEUX.map(l => (
              <td key={l} className="p-0">
                <button
                  type="button"
                  aria-pressed={mois[i] === l}
                  aria-label={`${capitale(m)} : ${l}`}
                  onClick={() => changer(mois.map((x, k) => (k === i ? l : x)))}
                  className="block h-11 w-full cursor-pointer rounded-[8px] border"
                  style={{
                    background:
                      mois[i] === l
                        ? "var(--period-observation)"
                        : "var(--surface)",
                    borderColor:
                      mois[i] === l
                        ? "var(--period-observation)"
                        : "var(--border)",
                  }}
                />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Emplacement({
  nom,
  initial,
  froidInitial,
  seuil,
}: Readonly<{
  nom: string;
  initial: readonly Lieu[];
  froidInitial: Froid;
  seuil: number | null;
}>) {
  const [mois, setMois] = useState(initial);
  const [froid, setFroid] = useState(froidInitial);
  const [conditions, setConditions] = useState<Record<string, string>>({});
  const [edition, setEdition] = useState(false);
  const liste = plages(mois);
  const changements = liste.length > 1 ? liste : [];
  const resume =
    liste.length === 1
      ? `Toute l'année : ${liste[0]?.lieu}`
      : liste.map(p => `${plage(p)} : ${p.lieu}`).join(". ");

  return (
    <Panel className="gap-4 p-[18px]">
      <EnTete
        titre="Emplacement"
        edition={edition}
        editer={() => setEdition(true)}
      />
      {!edition && (
        <Frise
          lignes={LIEUX}
          actif={(l, m) => mois[m] === l}
          couleur="var(--period-observation)"
          resume={resume}
        />
      )}
      {edition && (
        <>
          <Grille mois={mois} changer={setMois} />
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {liste.map(p => (
              <li key={p.du} className="text-[15px] text-ink">
                {liste.length === 1
                  ? `Toute l'année · ${p.lieu}`
                  : `${plage(p)} · ${p.lieu}`}
              </li>
            ))}
          </ul>
          {changements.map(p => {
            // Le rappel se montre dès le 1er du dernier mois de la plage
            // qui précède, et se fait au 1er de celle-ci.
            const avant = (p.du + 11) % 12;
            const cle = `${p.du}-${p.lieu}`;

            return (
              <Champ
                key={cle}
                libelle={`${geste(p.lieu)} — début ${MOIS[p.du]}`}
                aide={`Rappel souple « ${geste(p.lieu)} — ${nom.toLowerCase()} », visible dès le 1er ${MOIS[avant]}, avec cette condition.`}
              >
                <input
                  type="text"
                  aria-label={`Condition pour ${geste(p.lieu).toLowerCase()}`}
                  value={conditions[cle] ?? conditionParDefaut(p.lieu)}
                  onChange={e =>
                    setConditions({ ...conditions, [cle]: e.target.value })
                  }
                  className={CHAMP}
                />
              </Champ>
            );
          })}
          {mois.includes("Extérieur") && (
            <Champ
              libelle="Par grand froid, dehors"
              aide={
                seuil === null
                  ? "Sans seuil de dégâts (section Plantation), pas d'alerte gel."
                  : `Sous ${String(seuil).replace("-", "−")} °C (son seuil de dégâts), l'alerte de la veille dira : « ${FROID[froid]} ».`
              }
            >
              <select
                value={froid}
                onChange={e => setFroid(e.target.value as Froid)}
                className={LISTE}
              >
                {(Object.keys(FROID) as Froid[]).map(f => (
                  <option key={f} value={f}>
                    {FROID[f]}
                  </option>
                ))}
              </select>
            </Champ>
          )}
          <PiedEdition fermer={() => setEdition(false)} />
        </>
      )}
    </Panel>
  );
}
