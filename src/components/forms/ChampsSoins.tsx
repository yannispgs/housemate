"use client";

/**
 * The regular care offered to a pet's species (decisions of 14/12/2026), when
 * creating its fiche as well as on it. Nothing is ticked in advance; once
 * ticked, a care gets its interval and its last time, and the form announces
 * what will follow: the next date, and the échéance it takes over.
 * ⚠️ Provisional: not yet drawn in Claude Design.
 */
import { useState } from "react";
import { dateLongue } from "@/lib/data/fiche-vue";
import {
  type EcheanceSoin,
  echeancesDesSoins,
  premierSoin,
} from "@/lib/data/soins";
import type { Duration } from "@/lib/domain/recurrence";
import {
  type CleSoin,
  type ModeleSoin,
  SOIN_LABELS,
  type SoinSuivi,
  soinsProposes,
} from "@/lib/domain/soins";
import { Champ, DATE, LISTE, NOMBRE } from "./Champ";
import { useJourOuverture } from "./jour";

/** One care's fields, as typed: an emptied number must stay empty. */
interface Saisie {
  readonly suivi: boolean;
  readonly nombre: string;
  readonly unite: Duration["unit"];
  readonly dernier: string;
}

const UNITES = [
  ["week", "semaine", "semaines"],
  ["month", "mois", "mois"],
  ["year", "an", "ans"],
] as const;

/** The interval typed, or `null` while it is not a valid one. */
function intervalle({ nombre, unite }: Saisie): Duration | null {
  const count = Number(nombre);

  return Number.isInteger(count) && count >= 1 && count <= 99
    ? { count, unit: unite }
    : null;
}

function DetailSoin({
  cle,
  saisie,
  changer,
  echeance,
  suivi,
  aujourdhui,
  erreurs,
}: Readonly<{
  cle: CleSoin;
  saisie: Saisie;
  changer: (champs: Partial<Saisie>) => void;
  /** The échéance that will carry it, if it already exists. */
  echeance: EcheanceSoin | undefined;
  suivi: SoinSuivi | undefined;
  aujourdhui: string;
  erreurs: Readonly<Record<string, string>>;
}>) {
  const nom = SOIN_LABELS[cle];
  const every = intervalle(saisie);
  const derniere = echeance?.derniere ?? null;
  const prochaine =
    every === null || saisie.dernier > aujourdhui
      ? null
      : premierSoin(
          { every, dernier: saisie.dernier || null },
          echeance,
          suivi,
          aujourdhui,
        );

  return (
    <div className="flex flex-col gap-4 pb-2 pl-8">
      <Champ
        libelle="À refaire au bout de"
        erreur={erreurs[`${cle}Nombre`] ?? erreurs[`${cle}Unite`]}
      >
        <span className="flex gap-2.5">
          <input
            name={`${cle}Nombre`}
            type="number"
            inputMode="numeric"
            min={1}
            max={99}
            required
            value={saisie.nombre}
            onChange={e => changer({ nombre: e.target.value })}
            className={NOMBRE}
            aria-label={`${nom} : intervalle`}
          />
          <select
            name={`${cle}Unite`}
            value={saisie.unite}
            onChange={e =>
              changer({ unite: e.target.value as Duration["unit"] })
            }
            className={`${LISTE} flex-1`}
            aria-label={`${nom} : unité`}
          >
            {UNITES.map(([unite, un, plusieurs]) => (
              <option key={unite} value={unite}>
                {saisie.nombre === "1" ? un : plusieurs}
              </option>
            ))}
          </select>
        </span>
      </Champ>
      {/* Already noted, the last time comes from its history. */}
      {derniere === null && (
        <Champ
          libelle="Dernière fois (facultatif)"
          erreur={erreurs[`${cle}Dernier`]}
        >
          <input
            name={`${cle}Dernier`}
            type="date"
            max={aujourdhui}
            value={saisie.dernier}
            onChange={e => changer({ dernier: e.target.value })}
            className={DATE}
            aria-label={`${nom} : dernière fois, facultatif`}
          />
        </Champ>
      )}
      <span className="flex flex-col gap-1 text-[13px] leading-normal text-ink-secondary">
        {echeance?.soin === null && (
          <span>Reprend ton échéance « {echeance.titre} ».</span>
        )}
        {derniere !== null && (
          <span>Dernière fois : {dateLongue(derniere)}.</span>
        )}
        <span aria-live="polite">
          {prochaine !== null &&
            `Prochaine échéance : ${dateLongue(prochaine)}${prochaine < aujourdhui ? " (déjà passée)" : ""}.`}
        </span>
      </span>
    </div>
  );
}

/** ⚠️ Give it `key={espece}`: each species has its own starting intervals. */
export function ChampsSoins({
  espece,
  suivis = [],
  echeances = [],
  valeurs = {},
  erreurs = {},
}: Readonly<{
  espece: string | null;
  /** The care already followed. */
  suivis?: readonly SoinSuivi[];
  /** The fiche's échéances that carry a care, or that one may take over. */
  echeances?: readonly EcheanceSoin[];
  /** What had been typed, taken back from a draft, by field name. */
  valeurs?: Readonly<Record<string, string>>;
  erreurs?: Readonly<Record<string, string>>;
}>) {
  const aujourdhui = useJourOuverture();
  const proposes = soinsProposes(espece);
  const depart = ({ cle, every }: ModeleSoin): Saisie => {
    const suivi = suivis.find(s => s.cle === cle);
    const { count, unit } = suivi?.every ?? every;

    return {
      suivi:
        valeurs[`${cle}Suivi`] === undefined
          ? suivi !== undefined
          : valeurs[`${cle}Suivi`] === "on",
      nombre: valeurs[`${cle}Nombre`] ?? String(count),
      unite: (valeurs[`${cle}Unite`] as Duration["unit"] | undefined) ?? unit,
      dernier: valeurs[`${cle}Dernier`] ?? "",
    };
  };
  const [saisies, setSaisies] = useState<Partial<Record<CleSoin, Saisie>>>({});
  const lignes = proposes.map(modele => ({
    ...modele,
    saisie: saisies[modele.cle] ?? depart(modele),
  }));
  const porteuses = echeancesDesSoins(
    echeances,
    lignes.filter(l => l.saisie.suivi).map(l => l.cle),
  );
  const abandonnes = suivis.filter(s => !proposes.some(p => p.cle === s.cle));

  return (
    <div className="flex flex-col gap-2">
      {proposes.length === 0 && (
        <span className="text-[13.5px] leading-normal text-ink-secondary">
          {espece === null || espece === ""
            ? "Renseigne d'abord son espèce pour choisir les soins à suivre."
            : "Aucun soin n'est proposé pour cette espèce."}
        </span>
      )}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {lignes.map(({ cle, detail, saisie }) => (
          <li key={cle} className="flex flex-col gap-2">
            <label className="flex min-h-11 cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                name={`${cle}Suivi`}
                checked={saisie.suivi}
                onChange={e =>
                  setSaisies({
                    ...saisies,
                    [cle]: { ...saisie, suivi: e.target.checked },
                  })
                }
                className="size-5 flex-none accent-[var(--brand-strong)]"
              />
              <span className="flex flex-col gap-0.5 text-[15px] text-ink">
                {SOIN_LABELS[cle]}
                <span className="text-[12.5px] leading-normal text-ink-secondary">
                  {detail}
                </span>
              </span>
            </label>
            {erreurs[`${cle}Suivi`] && (
              <span role="alert" className="text-[13px] text-ink-critical">
                {erreurs[`${cle}Suivi`]}
              </span>
            )}
            {saisie.suivi && (
              <DetailSoin
                cle={cle}
                saisie={saisie}
                changer={champs =>
                  setSaisies({ ...saisies, [cle]: { ...saisie, ...champs } })
                }
                echeance={porteuses.get(cle)}
                suivi={suivis.find(s => s.cle === cle)}
                aujourdhui={aujourdhui}
                erreurs={erreurs}
              />
            )}
          </li>
        ))}
      </ul>
      {abandonnes.length > 0 && (
        <span className="text-[13px] leading-normal text-ink-secondary">
          Pas proposé pour cette espèce :{" "}
          {abandonnes.map(s => SOIN_LABELS[s.cle]).join(", ")}. Ce suivi
          s'arrêtera à l'enregistrement.
        </span>
      )}
    </div>
  );
}
