"use client";

/**
 * The « Poids » section of a pet's fiche: the last weight and how it changed,
 * the curve over 1, 2 or 5 years or the whole history, every weighing in a
 * table, and the form to note one. The computation is in `@/lib/domain/poids`.
 * A weighing typed is kept on the phone until saved or cancelled.
 *
 * ⚠️ Provisional: not yet drawn in Claude Design.
 */
import { useState } from "react";
import { z } from "zod";
import { useFormDraft } from "@/hooks/use-form-draft";
import { PERIODE_PAR_DEFAUT, type Periode } from "@/lib/domain/kilometrage";
import { fromISO, toISO } from "@/lib/domain/plain-date";
import {
  courbePoids,
  ecartEnKilos,
  enKilos,
  nombreDeKilos,
  type Pesee,
  peseesComparees,
} from "@/lib/domain/poids";
import type { DraftFields } from "@/lib/ui/form-draft";
import { peser } from "../../../app/_actions/pesees";
import { ChoixPeriode } from "../ChoixPeriode";
import { BOUTON, BOUTON_SECONDAIRE, CHAMP, Champ, DATE } from "../forms/Champ";
import { useJourOuverture } from "../forms/jour";
import { Modale } from "../Modale";
import { dateLongue } from "../NoterIntervention";
import { SaisieReprise } from "../SaisieReprise";
import { Panel, SectionLabel } from "../Screen";

const COURBE = { largeur: 340, hauteur: 190, gauche: 48, bas: 20, haut: 10 };
/** Closer to the right edge, a centred date would be cropped. */
const DEMI_LIBELLE = 20;

/** `le: null`: untouched, the weighing is of the day. */
interface Saisie {
  le: string | null;
  poids: string;
}

const CHAMPS: DraftFields<Saisie> = {
  le: { label: "Pesé le", schema: z.string().nullable() },
  poids: { label: "Poids", schema: z.string() },
};

function Formulaire({
  ficheId,
  fermer,
}: Readonly<{ ficheId: string; fermer: () => void }>) {
  const aujourdhui = useJourOuverture();
  const [date, setLe] = useState<string | null>(null);
  const le = date ?? aujourdhui;
  const [poids, setPoids] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const draft = useFormDraft<Saisie>({
    form: `pesee.${ficheId}`,
    fields: CHAMPS,
    value: { le: date, poids },
    onResume: saisie => {
      setLe(saisie.le);
      setPoids(saisie.poids);
    },
  });

  const enregistrer = () => {
    setEnvoi(true);
    setErreur(null);
    peser(ficheId, le, poids)
      .then(message => {
        if (message === null) {
          draft.forget();
          fermer();
        } else {
          setErreur(message);
        }
      })
      .catch(() => setErreur("L'enregistrement a échoué. Réessaie."))
      .finally(() => setEnvoi(false));
  };

  return (
    <form
      className="flex max-h-[85dvh] flex-col gap-4 overflow-y-auto rounded-[18px] bg-surface p-[18px]"
      onSubmit={event => {
        event.preventDefault();
        enregistrer();
      }}
    >
      <h2 className="m-0 font-display text-[18px] text-ink">Noter une pesée</h2>
      <SaisieReprise draft={draft} />
      <Champ
        libelle="Pesé le"
        aide="Une nouvelle pesée le même jour remplace la précédente."
      >
        <input
          type="date"
          value={le}
          max={aujourdhui}
          onChange={event => setLe(event.target.value)}
          className={DATE}
          required
        />
      </Champ>
      <Champ libelle="Poids (kg)">
        <input
          type="text"
          inputMode="decimal"
          value={poids}
          onChange={event => setPoids(event.target.value)}
          placeholder="2,35"
          autoComplete="off"
          className={CHAMP}
          required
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
          onClick={() => {
            draft.forget();
            fermer();
          }}
          className={BOUTON_SECONDAIRE}
          disabled={envoi}
        >
          Annuler
        </button>
        <button type="submit" className={BOUTON} disabled={envoi}>
          Enregistrer
        </button>
      </div>
    </form>
  );
}

function Courbe({
  pesees,
  aujourdhui,
}: Readonly<{ pesees: readonly Pesee[]; aujourdhui: string }>) {
  const [periode, setPeriode] = useState<Periode>(PERIODE_PAR_DEFAUT);
  const c = courbePoids(pesees, periode, fromISO(aujourdhui), COURBE);

  return (
    <>
      <ChoixPeriode periode={periode} choisir={setPeriode} />
      {c.points.length === 0 ? (
        <span className="text-[13.5px] text-ink-secondary">
          Aucune pesée sur cette période.
        </span>
      ) : (
        <svg
          viewBox={`0 0 ${COURBE.largeur} ${COURBE.hauteur}`}
          className="block h-auto w-full"
          role="img"
          aria-label="Poids en kilos au fil du temps, détaillé dans le tableau des pesées"
        >
          {c.graduationsY.map(g => (
            <g key={g.grammes}>
              <line
                x1={COURBE.gauche}
                x2={COURBE.largeur}
                y1={g.y}
                y2={g.y}
                stroke="var(--grid)"
              />
              <text
                x={COURBE.gauche - 6}
                y={g.y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="var(--ink-muted)"
              >
                {nombreDeKilos(g.grammes)}
              </text>
            </g>
          ))}
          {c.graduationsX.map(g => (
            <g key={toISO(g.le)}>
              <line
                x1={g.x}
                x2={g.x}
                y1={COURBE.haut}
                y2={COURBE.hauteur - COURBE.bas}
                stroke="var(--grid)"
              />
              <text
                x={g.x}
                y={COURBE.hauteur - 5}
                textAnchor={
                  g.x > COURBE.largeur - DEMI_LIBELLE ? "end" : "middle"
                }
                fontSize="10"
                fill="var(--ink-muted)"
              >
                {g.libelle}
              </text>
            </g>
          ))}
          <polyline
            points={c.points.map(p => `${p.x},${p.y}`).join(" ")}
            fill="none"
            stroke="var(--brand-strong)"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {/* A weighing on today's date sits on the right edge: moved in by
              its radius, it is not cropped. */}
          {c.points.map(p => (
            <circle
              key={toISO(p.le)}
              cx={Math.min(p.x, COURBE.largeur - 4)}
              cy={p.y}
              r="3.5"
              fill="var(--brand-strong)"
            />
          ))}
        </svg>
      )}
    </>
  );
}

export function PoidsFiche({
  ficheId,
  pesees,
  aujourdhui,
  modifiable,
}: Readonly<{
  ficheId: string;
  pesees: readonly Pesee[];
  /** YYYY-MM-DD, in Paris. */
  aujourdhui: string;
  /** `false` on an archived fiche: nothing can be noted any more. */
  modifiable: boolean;
}>) {
  const [ouvert, setOuvert] = useState(false);
  const lignes = peseesComparees(pesees);
  const derniere = lignes[0];

  return (
    <Panel className="gap-3 p-[18px]">
      <SectionLabel>Poids</SectionLabel>

      {derniere === undefined ? (
        <span className="text-[13.5px] text-ink-secondary">
          Aucune pesée notée pour l'instant.
        </span>
      ) : (
        <>
          <div className="flex flex-col gap-0.5">
            <span className="text-[22px] text-ink">
              {enKilos(derniere.grammes)}
            </span>
            <span className="text-[13.5px] text-ink-secondary">
              Le {dateLongue(derniere.le)}
              {derniere.ecart !== null &&
                ` · ${ecartEnKilos(derniere.ecart)} depuis la pesée précédente`}
            </span>
          </div>

          <Courbe pesees={pesees} aujourdhui={aujourdhui} />

          <details>
            <summary className="min-h-11 cursor-pointer py-3 text-[13.5px] text-ink">
              Toutes les pesées ({lignes.length})
            </summary>
            <table className="w-full border-collapse text-left text-[13.5px] text-ink">
              <thead>
                <tr className="text-[12.5px] text-ink-secondary">
                  <th scope="col" className="py-1.5 font-normal">
                    Date
                  </th>
                  <th scope="col" className="py-1.5 text-right font-normal">
                    Poids
                  </th>
                  <th scope="col" className="py-1.5 text-right font-normal">
                    Écart
                  </th>
                </tr>
              </thead>
              <tbody>
                {lignes.map(l => (
                  <tr key={toISO(l.le)} className="border-t border-border">
                    <td className="py-1.5">{dateLongue(l.le)}</td>
                    <td className="py-1.5 text-right">{enKilos(l.grammes)}</td>
                    <td className="py-1.5 text-right">
                      {l.ecart === null ? "—" : ecartEnKilos(l.ecart)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}

      {modifiable && (
        <button
          type="button"
          onClick={() => setOuvert(true)}
          className={BOUTON_SECONDAIRE}
        >
          Noter une pesée
        </button>
      )}
      {ouvert && (
        <Modale
          titre="Noter une pesée"
          fermerEnDehors={false}
          onClose={() => setOuvert(false)}
          className="w-[min(100%-32px,460px)]"
        >
          {fermer => <Formulaire ficheId={ficheId} fermer={fermer} />}
        </Modale>
      )}
    </Panel>
  );
}
