"use client";

/**
 * Add an échéance, with the four common recurrences (household decision,
 * 2026-10-13). ⚠️ Provisional: not yet drawn in Claude Design.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { forgetDrafts } from "@/hooks/use-form-draft";
import { erreursDesRappels, type Precision, SAISONS } from "@/lib/data/saisie";
import { type Month, monthName } from "@/lib/domain/month";
import { fromISO } from "@/lib/domain/plain-date";
import {
  champsEcheance,
  type MOTIFS_ECHEANCE,
  PRECISIONS,
} from "@/lib/ui/champs-ajout";
import {
  IMPORTANCE_LABELS,
  IMPORTANCES,
  type Importance,
  type Tenure,
} from "@/lib/ui/deadline";
import { ajouterEcheance } from "../../../app/_actions/ajout";
import { Brouillon, type Reprise } from "../forms/Brouillon";
import {
  BOUTON,
  CHAMP,
  Champ,
  DATE,
  LISTE,
  Ligne,
  NOMBRE,
} from "../forms/Champ";
import { ChoixCategorie } from "../forms/ChoixCategorie";
import { ErreurFormulaire } from "../forms/ErreurFormulaire";
import { useAjout } from "../forms/envoi";
import { useJourCourant } from "../forms/jour";
import { RappelsSaisie } from "./RappelsSaisie";

type Motif = (typeof MOTIFS_ECHEANCE)[number];

const MOTIFS: readonly (readonly [Motif, string])[] = [
  ["once", "Une seule fois"],
  ["interval", "Régulièrement"],
  ["annual", "Chaque année"],
  ["sinceCompletion", "Un certain temps après la dernière fois"],
];

/** A delay's units, for « Tous les » and « Première fois après ». */
const UNITES = [
  ["day", "jours"],
  ["week", "semaines"],
  ["month", "mois"],
  ["year", "ans"],
] as const;

const DATE_LIBELLE: Readonly<Record<Motif, string>> = {
  once: "Date",
  interval: "Première fois",
  annual: "Date (jour et mois)",
  sinceCompletion: "Dernière fois (facultatif)",
};

/**
 * The importance chosen shows on the list itself: outline and text in its
 * colour, and never the colour alone (§ 5) — the label stays written, and
 * « pour mémoire » turns italic.
 */
const STYLE_IMPORTANCE: Readonly<Record<Importance, React.CSSProperties>> = {
  critique: {
    border: "2px solid var(--ink-critical)",
    color: "var(--ink-critical)",
    fontWeight: 700,
  },
  important: {
    border: "2px solid var(--ink-serious)",
    // Orange alone reads badly on the light background: darkened to the ink.
    color: "color-mix(in srgb, var(--ink-serious) 65%, var(--ink-primary))",
    fontWeight: 600,
  },
  normal: { border: "1.5px solid var(--baseline)" },
  memoire: {
    border: "1px solid var(--border)",
    color: "var(--ink-secondary)",
    fontStyle: "italic",
  },
};

/** Firm: bold and thick outline. Flexible: normal weight, dashed outline. */
const STYLE_TENUE: Readonly<Record<Tenure, React.CSSProperties>> = {
  ferme: { border: "2.5px solid var(--ink-primary)", fontWeight: 700 },
  souple: { border: "1.5px dashed var(--baseline)", fontWeight: 400 },
};

const PRECISION_LIBELLE: Readonly<Record<Precision, string>> = {
  jour: "Un jour précis",
  mois: "Un mois",
  saison: "Une saison",
};

const MOIS = Array.from({ length: 12 }, (_, i) => i + 1);

/** The fields of the form as the server action will get them. */
const saisis = (formulaire: HTMLFormElement) =>
  Object.fromEntries(
    [...new FormData(formulaire).entries()].filter(
      ([, valeur]) => typeof valeur === "string",
    ),
  );

interface Props {
  readonly fiches: readonly {
    readonly id: string;
    readonly titre: string;
  }[];
  readonly aujourdhui: string;
  readonly categories: readonly string[];
}

export function EcheanceForm(props: Props) {
  const champs = useMemo(
    () => champsEcheance(props.fiches.map(f => f.id)),
    [props.fiches],
  );

  return (
    <Brouillon formulaire="ajout.echeance" champs={champs}>
      {reprise => <Formulaire {...props} {...reprise} />}
    </Brouillon>
  );
}

function Formulaire({
  fiches,
  aujourdhui: rendu,
  categories,
  valeurs,
  enregistre,
}: Props & Reprise) {
  const { erreurs, enCours, envoyer } = useAjout(ajouterEcheance, () => {
    enregistre();
    // The « Rappel / Entretien » toggle is done with too.
    forgetDrafts("ajout.sorte.");
  });
  const aujourdhui = useJourCourant(rendu);
  // `null`: untouched, it follows the current day.
  const [date, setDate] = useState<string | null>(valeurs.date ?? null);
  const [mois, setMois] = useState<string | null>(valeurs.mois ?? null);
  const [annee, setAnnee] = useState<string | null>(valeurs.annee ?? null);
  const [motif, setMotif] = useState((valeurs.motif ?? "once") as Motif);
  // Linked to a fiche, the échéance inherits its category (§ 5.4).
  const [ficheId, setFicheId] = useState(valeurs.ficheId ?? "");
  const [importance, setImportance] = useState(
    (valeurs.importance ?? "normal") as Importance,
  );
  const [tenue, setTenue] = useState((valeurs.tenue ?? "souple") as Tenure);
  const [precision, setPrecision] = useState(
    (valeurs.precision ?? "jour") as Precision,
  );
  // « Régulièrement », the first time after another delay (§ 3.4c).
  const [premierSaut, setPremierSaut] = useState(valeurs.premierSaut === "on");
  const avecPremierSaut = motif === "interval" && premierSaut;
  const repetee = motif === "interval" || motif === "sinceCompletion";
  // Only once or every year: a day, a month or a season.
  const periodique = motif === "once" || motif === "annual";
  const parPeriode = periodique && precision !== "jour";
  const anneeCourante = Number(aujourdhui.slice(0, 4));

  const formulaire = useRef<HTMLFormElement>(null);
  // The reminders' errors, computed again at each change: a reminder already
  // past shows before sending. `null` right after sending: they are then the
  // ones the server returned.
  const [direct, setDirect] = useState<Record<string, string> | null>(null);
  const bloque = direct !== null && Object.keys(direct).length > 0;

  // After rendering: changing the recurrence replaces the date field.
  const recalculer = () =>
    setTimeout(() => {
      if (formulaire.current === null) {
        return;
      }

      setDirect(
        erreursDesRappels(saisis(formulaire.current), fromISO(aujourdhui)),
      );
    }, 0);

  // Reminders taken back from a draft: one already past shows at once.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only on opening.
  useEffect(() => {
    if (valeurs.rappel0Nombre !== undefined) {
      recalculer();
    }
  }, []);

  const choisirMotif = (choisi: Motif) => {
    // The same field asks for the next time, or for the last one: a date given
    // for one is never offered for the other.
    if ((choisi === "sinceCompletion") !== (motif === "sinceCompletion")) {
      setDate(null);
    }

    setMotif(choisi);
  };

  return (
    <form
      ref={formulaire}
      onSubmit={evenement => {
        setDirect(null);
        envoyer(evenement);
      }}
      onChange={recalculer}
      className="flex flex-col gap-4"
    >
      <Champ libelle="Quoi" erreur={erreurs.titre}>
        <input
          name="titre"
          defaultValue={valeurs.titre}
          className={CHAMP}
          required
          maxLength={120}
        />
      </Champ>
      <Champ libelle="Quand" erreur={erreurs.motif}>
        <select
          name="motif"
          value={motif}
          onChange={event => choisirMotif(event.target.value as Motif)}
          className={LISTE}
        >
          {MOTIFS.map(([valeur, libelle]) => (
            <option key={valeur} value={valeur}>
              {libelle}
            </option>
          ))}
        </select>
      </Champ>
      {repetee && (
        <Champ
          libelle={motif === "interval" ? "Tous les" : "Après"}
          erreur={erreurs.nombre ?? erreurs.unite}
        >
          <span className="flex gap-2.5">
            <input
              name="nombre"
              type="number"
              inputMode="numeric"
              min={1}
              defaultValue={valeurs.nombre ?? 1}
              className={NOMBRE}
              aria-label="Nombre"
            />
            <select
              name="unite"
              defaultValue={valeurs.unite ?? "month"}
              className={`${LISTE} flex-1`}
              aria-label="Unité"
            >
              {UNITES.map(([valeur, libelle]) => (
                <option key={valeur} value={valeur}>
                  {libelle}
                </option>
              ))}
            </select>
          </span>
        </Champ>
      )}
      {motif === "interval" && (
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] text-ink">
          <input
            type="checkbox"
            name="premierSaut"
            checked={premierSaut}
            onChange={event => setPremierSaut(event.target.checked)}
            className="size-5 flex-none accent-[var(--brand-strong)]"
          />
          <span>La première fois après un autre délai</span>
        </label>
      )}
      {avecPremierSaut && (
        <Champ
          libelle="Première fois après"
          aide="Comme le contrôle technique : 4 ans, puis tous les 2 ans."
          erreur={erreurs.premierNombre ?? erreurs.premierUnite}
        >
          <span className="flex gap-2.5">
            <input
              name="premierNombre"
              type="number"
              inputMode="numeric"
              min={1}
              defaultValue={valeurs.premierNombre}
              className={NOMBRE}
              aria-label="Première fois : nombre"
            />
            <select
              name="premierUnite"
              defaultValue={valeurs.premierUnite ?? "year"}
              className={`${LISTE} flex-1`}
              aria-label="Première fois : unité"
            >
              {UNITES.map(([valeur, libelle]) => (
                <option key={valeur} value={valeur}>
                  {libelle}
                </option>
              ))}
            </select>
          </span>
        </Champ>
      )}
      {periodique && (
        <Champ libelle="Précision" erreur={erreurs.precision}>
          <select
            name="precision"
            value={precision}
            onChange={event => setPrecision(event.target.value as Precision)}
            className={LISTE}
          >
            {PRECISIONS.map(valeur => (
              <option key={valeur} value={valeur}>
                {PRECISION_LIBELLE[valeur]}
              </option>
            ))}
          </select>
        </Champ>
      )}
      {!parPeriode && (
        <Champ
          libelle={avecPremierSaut ? "À compter du" : DATE_LIBELLE[motif]}
          erreur={erreurs.date}
        >
          <input
            name="date"
            type="date"
            className={DATE}
            value={date ?? (motif === "sinceCompletion" ? "" : aujourdhui)}
            data-intact={date === null ? "" : undefined}
            onChange={event => setDate(event.target.value)}
            max={motif === "sinceCompletion" ? aujourdhui : undefined}
            required={motif !== "sinceCompletion"}
          />
        </Champ>
      )}
      {parPeriode && (
        <Champ
          libelle={precision === "mois" ? "Mois" : "Saison"}
          aide="On a toute la période pour le faire : en retard après sa fin."
          erreur={erreurs.mois ?? erreurs.saison ?? erreurs.annee}
        >
          <span className="flex gap-2.5">
            {precision === "mois" ? (
              <select
                key="mois"
                name="mois"
                value={mois ?? Number(aujourdhui.slice(5, 7))}
                data-intact={mois === null ? "" : undefined}
                onChange={event => setMois(event.target.value)}
                className={LISTE}
                aria-label="Mois"
              >
                {MOIS.map(m => (
                  <option key={m} value={m}>
                    {monthName(m as Month)}
                  </option>
                ))}
              </select>
            ) : (
              <select
                key="saison"
                name="saison"
                defaultValue={valeurs.saison ?? "printemps"}
                className={LISTE}
                aria-label="Saison"
              >
                {Object.entries(SAISONS).map(([valeur, { libelle }]) => (
                  <option key={valeur} value={valeur}>
                    {libelle}
                  </option>
                ))}
              </select>
            )}
            {motif === "once" && (
              <input
                name="annee"
                type="number"
                inputMode="numeric"
                min={anneeCourante}
                value={annee ?? anneeCourante}
                data-intact={annee === null ? "" : undefined}
                onChange={event => setAnnee(event.target.value)}
                className={CHAMP}
                style={{ width: "6.5rem", flex: "none" }}
                aria-label="Année"
                required
              />
            )}
          </span>
        </Champ>
      )}
      <Ligne>
        <Champ libelle="Importance" erreur={erreurs.importance}>
          <select
            name="importance"
            value={importance}
            onChange={event => setImportance(event.target.value as Importance)}
            className={LISTE}
            style={STYLE_IMPORTANCE[importance]}
          >
            {IMPORTANCES.map(niveau => (
              <option key={niveau} value={niveau}>
                {IMPORTANCE_LABELS[niveau]}
              </option>
            ))}
          </select>
        </Champ>
        <Champ libelle="Tenue" erreur={erreurs.tenue}>
          <select
            name="tenue"
            value={tenue}
            onChange={event => setTenue(event.target.value as Tenure)}
            className={LISTE}
            style={STYLE_TENUE[tenue]}
          >
            <option value="souple">Souple</option>
            <option value="ferme">Ferme</option>
          </select>
        </Champ>
      </Ligne>
      <p className="-mt-1.5 m-0 text-[12.5px] leading-normal text-ink-secondary">
        Ferme : à ne pas rater, en retard dès le lendemain. Souple : on vise la
        suivante.
      </p>
      <Ligne>
        <Champ
          libelle="Préavis"
          aide="Jours avant : quand elle paraît à l'accueil."
          erreur={erreurs.preavisJours}
        >
          <input
            name="preavisJours"
            type="number"
            inputMode="numeric"
            min={0}
            defaultValue={valeurs.preavisJours ?? 7}
            className={CHAMP}
          />
        </Champ>
        {/* Firm: no tolerance. A month or a season: the whole period. */}
        {tenue === "souple" && !parPeriode && (
          <Champ
            libelle="Tolérance"
            aide="Jours après : avant d'être en retard."
            erreur={erreurs.toleranceJours}
          >
            <input
              name="toleranceJours"
              type="number"
              inputMode="numeric"
              min={0}
              defaultValue={valeurs.toleranceJours ?? 3}
              className={CHAMP}
            />
          </Champ>
        )}
      </Ligne>
      <RappelsSaisie
        valeurs={valeurs}
        erreurs={direct ?? erreurs}
        onLignes={recalculer}
      />
      <Champ
        libelle="Notifications push"
        aide="Pour toi seulement : selon le tableau de Réglages, ou une exception pour cette échéance."
        erreur={erreurs.notifier}
      >
        <select
          name="notifier"
          defaultValue={valeurs.notifier ?? ""}
          className={LISTE}
        >
          <option value="">Selon mes réglages</option>
          <option value="oui">Toujours me notifier</option>
          <option value="non">Ne jamais me notifier</option>
        </select>
      </Champ>
      {fiches.length > 0 && (
        <Champ
          libelle="Fiche liée (facultatif)"
          aide={ficheId ? "Elle prend la catégorie de la fiche." : undefined}
          erreur={erreurs.ficheId}
        >
          <select
            name="ficheId"
            value={ficheId}
            onChange={event => setFicheId(event.target.value)}
            className={LISTE}
          >
            <option value="">Aucune</option>
            {fiches.map(fiche => (
              <option key={fiche.id} value={fiche.id}>
                {fiche.titre}
              </option>
            ))}
          </select>
        </Champ>
      )}
      {ficheId === "" && (
        <ChoixCategorie
          categories={categories}
          saisie={valeurs.categorie}
          erreur={erreurs.categorie}
        />
      )}
      <ErreurFormulaire erreur={erreurs.formulaire} />
      <button type="submit" className={BOUTON} disabled={enCours || bloque}>
        Créer l'échéance
      </button>
      {bloque && (
        <p className="-mt-1.5 m-0 text-center text-[12.5px] leading-normal text-ink-secondary">
          Corrige les rappels signalés pour créer l'échéance.
        </p>
      )}
    </form>
  );
}
