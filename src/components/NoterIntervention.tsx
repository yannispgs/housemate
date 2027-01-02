"use client";

/**
 * « Noter une intervention » from the maintenance log (SPEC § 5.3, decisions of
 * 23/10/2026): the date, the mileage if the fiche has a counter, what was done
 * — the plan's consumables and the linked échéances to tick, and free lines for
 * what is off plan —, then the cost of the whole. Saved in one go. What is
 * typed is kept on the phone until saved or cancelled.
 *
 * ⚠️ Provisional: not yet drawn in Claude Design (a-dessiner.md).
 */
import { useState } from "react";
import { z } from "zod";
import { useFormDraft } from "@/hooks/use-form-draft";
import { prochainControle } from "@/lib/data/infos";
import { type ChampsIntervention, champsIntervention } from "@/lib/data/saisie";
import { aujourdhuiAParis } from "@/lib/data/today";
import { fromISO, type PlainDate, toISO } from "@/lib/domain/plain-date";
import type { DraftFields } from "@/lib/ui/form-draft";
import { BOUTON, BOUTON_SECONDAIRE, CHAMP, Champ } from "./forms/Champ";
import { Modale } from "./Modale";
import { SaisieReprise } from "./SaisieReprise";

/** What the fiche offers to tick. */
export interface OptionsIntervention {
  readonly ficheId: string;
  /** The fiche has a counter: the mileage is asked for. */
  readonly auCompteur: boolean;
  readonly consommables: readonly { id: string; intitule: string }[];
  /** The linked échéances with an occurrence to tick (YYYY-MM-DD). */
  readonly echeances: readonly {
    id: string;
    titre: string;
    occurrence: string;
    /**
     * A technical inspection: it may also be noted on a past date, with its
     * defects (decision of 12/12/2026).
     */
    controle: boolean;
    /** The last time it was done, YYYY-MM-DD; `null`: never. */
    dernier: string | null;
  }[];
  readonly noter: (champs: ChampsIntervention) => Promise<string | null>;
}

function Case({
  libelle,
  detail,
  coche,
  basculer,
}: Readonly<{
  libelle: string;
  detail?: string;
  coche: boolean;
  basculer: () => void;
}>) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <input
        type="checkbox"
        checked={coche}
        onChange={basculer}
        className="size-5 flex-none accent-[var(--brand-strong)]"
      />
      <span className="text-[15px] text-ink">
        {libelle}
        {detail && (
          <span className="ml-1.5 text-[12.5px] text-ink-secondary">
            {detail}
          </span>
        )}
      </span>
    </label>
  );
}

/** Like a field, but on several lines: a rectangle, not a pill. */
export const ZONE_DE_TEXTE =
  "min-h-24 w-full min-w-0 resize-y rounded-[18px] border border-border bg-surface px-4 py-2.5 text-base leading-snug text-ink outline-none focus:border-brand-border";

const DATE = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** « 20 janvier 2027 ». */
export function dateLongue(jour: PlainDate): string {
  return DATE.format(new Date(Date.UTC(jour.year, jour.month - 1, jour.day)));
}

function basculerDans(liste: readonly string[], id: string): readonly string[] {
  return liste.includes(id) ? liste.filter(x => x !== id) : [...liste, id];
}

/** `le`: as shown, the day it opens when untouched. */
interface Saisie {
  le: string;
  compteur: string;
  cout: string;
  consommables: readonly string[];
  /** Keys of `cleEcheance`: a tick is that of one occurrence. */
  echeances: readonly string[];
  libres: readonly string[];
  libre: string;
  defauts: string;
}

/**
 * A ticked échéance as it is held: done since by someone else, its next
 * occurrence must not be ticked in its place.
 */
const cleEcheance = (e: OptionsIntervention["echeances"][number]) =>
  `${e.id}@${e.occurrence}`;

const texte = z.string();
const liste = z.array(z.string());

/** What a draft keeps; a line deleted since is dropped, and said. */
function champs(options: OptionsIntervention): DraftFields<Saisie> {
  const parmi = (offertes: readonly string[]) => (cochees: readonly string[]) =>
    cochees.filter(c => offertes.includes(c));

  return {
    le: { label: "Faite le", schema: texte, suggested: true },
    compteur: { label: "Kilométrage", schema: texte },
    cout: { label: "Coût", schema: texte },
    consommables: {
      label: "Consommables cochés",
      schema: liste,
      prune: parmi(options.consommables.map(c => c.id)),
    },
    echeances: {
      label: "Échéances cochées",
      schema: liste,
      prune: parmi(options.echeances.map(cleEcheance)),
    },
    libres: { label: "Lignes ajoutées", schema: liste },
    libre: { label: "Autre chose (hors plan)", schema: texte },
    defauts: { label: "Défauts relevés", schema: texte },
  };
}

function Formulaire({
  options,
  fermer,
}: Readonly<{
  options: OptionsIntervention;
  fermer: () => void;
}>) {
  // The day it opens, not that of the page's render: a PWA left open overnight
  // would keep the day before. The form only shows on a tap, on the client: no
  // hydration mismatch.
  const [aujourdhui] = useState(() => toISO(aujourdhuiAParis()));
  const [date, setDate] = useState<string | null>(null);
  const le = date ?? aujourdhui;
  const [compteur, setCompteur] = useState("");
  const [cout, setCout] = useState("");
  const [consommables, setConsommables] = useState<readonly string[]>([]);
  const [echeances, setEcheances] = useState<readonly string[]>([]);
  const [libres, setLibres] = useState<readonly string[]>([]);
  const [libre, setLibre] = useState("");
  const [defauts, setDefauts] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  // An échéance is ticked on today's date only, save a technical inspection
  // (interventionValide).
  const duJour = le === aujourdhui;
  // Ticked, then the date changed (or taken back the next day): it stays in
  // sight, and holds the save rather than being left out unsaid.
  const refusees = options.echeances.filter(
    e => !duJour && !e.controle && echeances.includes(cleEcheance(e)),
  );
  const proposees = options.echeances.filter(
    e => duJour || e.controle || refusees.includes(e),
  );
  const cachees = options.echeances.length - proposees.length;

  const ajouterLibre = () => {
    const ligne = libre.trim();

    // The same line twice says nothing more.
    if (ligne !== "" && !libres.includes(ligne)) {
      setLibres([...libres, ligne]);
      setLibre("");
    }
  };

  const draft = useFormDraft<Saisie>({
    form: `intervention.${options.ficheId}`,
    fields: champs(options),
    value: {
      le,
      compteur,
      cout,
      consommables,
      echeances,
      libres,
      libre,
      defauts,
    },
    onResume: saisie => {
      setDate(saisie.le);
      setCompteur(saisie.compteur);
      setCout(saisie.cout);
      setConsommables(saisie.consommables);
      setEcheances(saisie.echeances);
      setLibres(saisie.libres);
      setLibre(saisie.libre);
      setDefauts(saisie.defauts);
    },
  });

  const enregistrer = () => {
    setEnvoi(true);
    setErreur(null);
    options
      .noter(
        champsIntervention({
          ficheId: options.ficheId,
          le,
          aujourdhui,
          compteur,
          cout,
          consommables,
          proposees: options.echeances,
          cochees: options.echeances
            .filter(e => echeances.includes(cleEcheance(e)))
            .map(e => e.id),
          controles: options.echeances.filter(e => e.controle).map(e => e.id),
          defauts,
          libres,
          libre,
        }),
      )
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
    <div className="flex max-h-[85dvh] flex-col gap-3 overflow-y-auto rounded-[18px] bg-surface p-[18px]">
      <h2 className="m-0 font-display text-[18px] text-ink">
        Noter une intervention
      </h2>
      <SaisieReprise draft={draft} />
      <Champ libelle="Faite le">
        <input
          type="date"
          value={le}
          max={aujourdhui}
          onChange={event => setDate(event.target.value)}
          className={CHAMP}
          required
        />
      </Champ>
      {options.auCompteur && (
        <Champ
          libelle="Kilométrage (facultatif)"
          aide="Il devient aussi un relevé du compteur."
        >
          <input
            type="number"
            inputMode="numeric"
            min={0}
            value={compteur}
            onChange={event => setCompteur(event.target.value)}
            placeholder="km au compteur"
            className={CHAMP}
          />
        </Champ>
      )}

      <fieldset className="m-0 flex min-w-0 flex-col border-0 p-0">
        <legend className="mb-1 p-0 text-[12.5px] text-ink-secondary">
          Ce qui a été fait
        </legend>
        {options.consommables.map(c => (
          <Case
            key={c.id}
            libelle={c.intitule}
            coche={consommables.includes(c.id)}
            basculer={() => setConsommables(basculerDans(consommables, c.id))}
          />
        ))}
        {proposees.map(e => (
          <div key={e.id} className="flex flex-col gap-2">
            <Case
              libelle={e.titre}
              detail="échéance"
              coche={echeances.includes(cleEcheance(e))}
              basculer={() =>
                setEcheances(basculerDans(echeances, cleEcheance(e)))
              }
            />
            {e.controle && echeances.includes(cleEcheance(e)) && le !== "" && (
              <div className="flex flex-col gap-2 pb-2 pl-8">
                {/* The consequence before sending (SPEC § 3.3). */}
                <span className="text-[13.5px] text-ink">
                  Prochain contrôle technique :{" "}
                  {dateLongue(
                    prochainControle(
                      fromISO(le),
                      e.dernier === null ? null : fromISO(e.dernier),
                    ),
                  )}
                </span>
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
              </div>
            )}
          </div>
        ))}
        {refusees.length > 0 && (
          <span
            role="alert"
            className="py-2 text-[13px] font-semibold text-ink-critical"
          >
            {refusees.map(e => `« ${e.titre} »`).join(", ")} : à cocher
            seulement à la date du jour. Mets la date d'aujourd'hui, ou décoche.
          </span>
        )}
        {cachees > 0 && (
          <span className="py-2 text-[12.5px] text-ink-secondary">
            {proposees.length > 0
              ? "Les autres échéances ne se cochent ici qu'à la date du jour."
              : "Les échéances ne se cochent ici qu'à la date du jour."}
          </span>
        )}
        {libres.map(ligne => (
          <span
            key={ligne}
            className="flex min-h-11 items-center justify-between gap-3"
          >
            <span className="text-[15px] text-ink">{ligne}</span>
            <button
              type="button"
              onClick={() => setLibres(libres.filter(l => l !== ligne))}
              aria-label={`Retirer : ${ligne}`}
              className="min-h-11 cursor-pointer border-0 bg-transparent p-0 text-[13.5px] text-ink underline"
            >
              Retirer
            </button>
          </span>
        ))}
        <span className="flex items-end gap-2">
          <Champ libelle="Autre chose (hors plan)">
            <input
              type="text"
              value={libre}
              maxLength={120}
              onChange={event => setLibre(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  ajouterLibre();
                }
              }}
              placeholder="Plaquettes AR"
              className={CHAMP}
            />
          </Champ>
          <button
            type="button"
            onClick={ajouterLibre}
            disabled={libre.trim() === ""}
            className="min-h-11 flex-none cursor-pointer rounded-full border border-border bg-transparent px-4 text-[14px] text-ink disabled:opacity-60"
          >
            Ajouter
          </button>
        </span>
      </fieldset>

      <Champ
        libelle="Coût (facultatif)"
        aide="Pour toute l'intervention, en euros."
      >
        <input
          type="text"
          inputMode="decimal"
          value={cout}
          onChange={event => setCout(event.target.value)}
          placeholder="0,00"
          className={CHAMP}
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
        <button
          type="button"
          onClick={enregistrer}
          className={BOUTON}
          disabled={envoi || le === "" || refusees.length > 0}
        >
          Enregistrer
        </button>
      </div>
    </div>
  );
}

export function NoterIntervention({
  options,
}: Readonly<{
  options: OptionsIntervention;
}>) {
  const [ouvert, setOuvert] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOuvert(true)}
        className={BOUTON_SECONDAIRE}
      >
        Noter une intervention
      </button>
      {ouvert && (
        <Modale
          titre="Noter une intervention"
          fermerEnDehors={false}
          onClose={() => setOuvert(false)}
          className="w-[min(100%-32px,460px)]"
        >
          {fermer => <Formulaire options={options} fermer={fermer} />}
        </Modale>
      )}
    </>
  );
}
