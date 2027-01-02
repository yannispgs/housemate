"use client";

/**
 * A plant's watering (decisions of 12, 13 and 14/12/2026). On the fiche, the
 * frieze alone; the pencil opens editing: tap cells to choose months and
 * volume, and each period so formed gets its interval. From a 14-day interval
 * a « Arroser » reminder is born on its own, and the form announces it before
 * saving. The months and intervals chosen are kept on the phone until saved or
 * cancelled.
 * ⚠️ Provisional: mockup approved by the owner (PR #69), not yet drawn in
 * Claude Design.
 */
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { z } from "zod";
import { useFormDraft } from "@/hooks/use-form-draft";
import {
  appelleUnRappel,
  type IntervalleArrosage,
  libellePlage,
  moisArroses,
  type PeriodeArrosage,
  periodesDeMois,
  problemeDePeriodes,
  rythme,
  VOLUME_LABELS,
  VOLUMES,
  type Volume,
} from "@/lib/domain/arrosage";
import type { Month } from "@/lib/domain/month";
import { tenterMessage } from "@/lib/ui/envoi";
import type { DraftFields } from "@/lib/ui/form-draft";
import { arroser } from "../../../app/_actions/fiche";
import { BOUTON, BOUTON_SECONDAIRE, LISTE, NOMBRE } from "../forms/Champ";
import { PencilIcon } from "../icons";
import { SaisieReprise } from "../SaisieReprise";
import { Panel, SectionLabel } from "../Screen";
import { FriseMois } from "./FriseMois";

const cle = (du: Month, volume: Volume) => `${volume}-${du}`;

/** An interval as typed: an emptied number stays empty. */
interface IntervalleSaisi {
  readonly count: string;
  readonly unit: IntervalleArrosage["unit"];
}

interface Saisie {
  mois: readonly (Volume | null)[];
  intervalles: Record<string, IntervalleSaisi>;
}

const CHAMPS: DraftFields<Saisie> = {
  mois: {
    label: "Mois arrosés",
    schema: z.array(z.enum(VOLUMES).nullable()).length(12),
  },
  intervalles: {
    label: "Intervalles",
    schema: z.record(
      z.string(),
      z.object({ count: z.string(), unit: z.enum(["day", "week"]) }),
    ),
  },
};

/** The interval typed, as a number: `NaN` while the field is empty. */
const lu = (saisi: IntervalleSaisi | undefined) =>
  saisi && {
    count: saisi.count === "" ? Number.NaN : Number(saisi.count),
    unit: saisi.unit,
  };

/** One period and its interval, editable in place. */
function LignePeriode({
  periode,
  saisi,
  changer,
}: Readonly<{
  periode: PeriodeArrosage;
  /** What was typed, if anything was. */
  saisi: IntervalleSaisi | undefined;
  changer: (every: IntervalleSaisi) => void;
}>) {
  const titre = `${libellePlage(periode)} · ${VOLUME_LABELS[periode.volume].toLowerCase()}`;
  const { every } = periode;
  const nombre = saisi?.count ?? String(every.count);
  const probleme = problemeDePeriodes([periode]);
  const debut = every.count === 1 ? "Chaque" : "Tous les";

  return (
    <li className="flex flex-col gap-2">
      <span className="text-[15px] text-ink">{titre}</span>
      <span className="flex items-center gap-2.5">
        <span className="flex-none text-[13.5px] text-ink-secondary">
          {every.unit === "week" && every.count !== 1 ? "Toutes les" : debut}
        </span>
        <input
          type="number"
          inputMode="numeric"
          min={1}
          value={nombre}
          onChange={e => changer({ count: e.target.value, unit: every.unit })}
          aria-label={`Intervalle, ${titre}`}
          className={NOMBRE}
        />
        <select
          value={every.unit}
          onChange={e =>
            changer({
              count: nombre,
              unit: e.target.value as IntervalleArrosage["unit"],
            })
          }
          aria-label={`Unité, ${titre}`}
          className={LISTE}
        >
          <option value="day">{every.count === 1 ? "jour" : "jours"}</option>
          <option value="week">
            {every.count === 1 ? "semaine" : "semaines"}
          </option>
        </select>
      </span>
      <span className="text-[12.5px] text-ink-muted">
        {probleme}
        {probleme === null &&
          (appelleUnRappel(periode)
            ? `Rappel « Arroser » ${rythme(every)}.`
            : "Sans rappel : en dessous de 14 jours, on s'en souvient.")}
      </span>
    </li>
  );
}

export function ArrosageFiche({
  ficheId,
  periodes,
}: Readonly<{ ficheId: string; periodes: readonly PeriodeArrosage[] }>) {
  const depart = () => moisArroses(periodes);
  const intervallesDeDepart = () =>
    Object.fromEntries(
      periodes.map(
        p =>
          [
            cle(p.du, p.volume),
            { count: String(p.every.count), unit: p.every.unit },
          ] as const,
      ),
    );
  const [mois, setMois] = useState<readonly (Volume | null)[]>(depart);
  const [intervalles, setIntervalles] =
    useState<Record<string, IntervalleSaisi>>(intervallesDeDepart);
  const [edition, setEdition] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const router = useRouter();

  const courantes = periodesDeMois(mois, (du, volume) =>
    lu(intervalles[cle(du, volume)]),
  );
  const aucune = edition ? false : courantes.length === 0;
  const valides = problemeDePeriodes(courantes) === null;

  const draft = useFormDraft<Saisie>({
    form: edition ? `arrosage.${ficheId}` : null,
    fields: CHAMPS,
    value: { mois, intervalles },
    onResume: saisie => {
      setMois(saisie.mois);
      setIntervalles(saisie.intervalles);
    },
  });

  // « Annuler »: back to what the fiche has, and nothing is kept.
  const fermer = () => {
    draft.forget();
    setMois(depart());
    setIntervalles(intervallesDeDepart());
    setErreur(null);
    setEdition(false);
  };

  return (
    <Panel className="gap-4 p-[18px]">
      <span className="flex items-center justify-between">
        <SectionLabel>Arrosage</SectionLabel>
        {!edition && (
          <button
            type="button"
            aria-label="Modifier : arrosage"
            onClick={() => setEdition(true)}
            className="-my-3 inline-flex size-11 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-ink-muted hover:bg-grid hover:text-ink"
          >
            <PencilIcon size={17} />
          </button>
        )}
      </span>
      {aucune ? (
        <span className="text-[13.5px] text-ink-secondary">
          Aucune période d'arrosage.
        </span>
      ) : (
        <FriseMois
          lignes={VOLUMES.map(v => VOLUME_LABELS[v])}
          actif={(ligne, m) => {
            const v = mois[m];

            return v != null && VOLUME_LABELS[v] === ligne;
          }}
          couleur="var(--period-action)"
          resume={courantes
            .map(
              p =>
                `${libellePlage(p)} : ${rythme(p.every)}, ${VOLUME_LABELS[p.volume].toLowerCase()}`,
            )
            .join(". ")}
          choisir={
            edition
              ? (ligne, m) => {
                  const volume =
                    VOLUMES.find(v => VOLUME_LABELS[v] === ligne) ?? null;

                  // Tapping a green cell removes the month.
                  setMois(
                    mois.map((x, k) => {
                      if (k !== m) {
                        return x;
                      }

                      return x === volume ? null : volume;
                    }),
                  );
                }
              : undefined
          }
        />
      )}
      {edition && (
        <>
          <SaisieReprise draft={draft} />
          <span className="text-[13px] text-ink-secondary">
            Touche une case pour arroser ce mois-là ; touche-la de nouveau pour
            l'enlever.
          </span>
          <ul className="m-0 flex list-none flex-col gap-4 p-0">
            {courantes.map(p => (
              <LignePeriode
                key={cle(p.du, p.volume)}
                periode={p}
                saisi={intervalles[cle(p.du, p.volume)]}
                changer={every =>
                  setIntervalles({
                    ...intervalles,
                    [cle(p.du, p.volume)]: every,
                  })
                }
              />
            ))}
          </ul>
          {erreur && (
            <span className="text-[13px] text-ink-critical">{erreur}</span>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={fermer}
              className={BOUTON_SECONDAIRE}
            >
              Annuler
            </button>
            <button
              type="button"
              className={BOUTON}
              disabled={enCours || !valides}
              onClick={() =>
                demarrer(async () => {
                  const probleme = await tenterMessage(() =>
                    arroser(ficheId, courantes),
                  );

                  if (probleme === null) {
                    draft.forget();
                    setErreur(null);
                    setEdition(false);
                    router.refresh();
                  } else {
                    setErreur(probleme);
                  }
                })
              }
            >
              Enregistrer
            </button>
          </div>
        </>
      )}
    </Panel>
  );
}
