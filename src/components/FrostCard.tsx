"use client";

/**
 * The home page's « Gel cette nuit » card (SPEC § 12.8, decisions of
 * 26/10/2026 and 07/12/2026): a single card, a subsection per location, and
 * for each the action that really protects. Outside, « Rentrer » moves the
 * plant to the veranda in one tap. In the veranda, « Chauffer » declares the
 * night heated for the whole veranda; as a last resort, a plant in alert can
 * be brought inside. Every action can be undone.
 * ⚠️ Provisional: not yet drawn in Claude Design.
 */
import { useState, useTransition } from "react";
import { cardFrame } from "@/lib/ui/deadline";
import { tenterMessage } from "@/lib/ui/envoi";
import {
  type FrostCardView,
  type FrostLevel,
  type FrostPlantView,
  piecesInterieures,
} from "@/lib/ui/frost";
import { FrostRangePanel } from "./FrostRangePanel";
import { CHAMP, LISTE } from "./forms/Champ";
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, FrostIcon } from "./icons";
import { SectionLabel } from "./Screen";

/** The real actions, when the home page reads the database (absent in demo). */
export interface FrostActions {
  readonly deplacer: (ficheId: string, vers: string) => Promise<string | null>;
  readonly chauffer: (chauffee: boolean) => Promise<string | null>;
}

const PILULE =
  "inline-flex min-h-11 flex-none cursor-pointer items-center rounded-full border border-border bg-surface px-[18px] font-display text-[14px] text-ink hover:bg-grid disabled:opacity-60";

/**
 * An action for one plant: quieter than « Chauffer », which is for the whole
 * veranda. Same touch target, without border nor background.
 */
const DISCRET =
  "inline-flex min-h-11 flex-none cursor-pointer items-center rounded-full bg-transparent px-3 text-[13.5px] font-semibold text-ink-secondary hover:bg-grid hover:text-ink";

const AUTRE = "__autre__";

const TEINTE: Record<FrostLevel, string> = {
  alerte: "text-ink-critical",
  indisponible: "text-ink-warning",
  vigilance: "text-ink-secondary",
};

const ANNULER =
  "touch-target cursor-pointer bg-transparent p-1.5 text-[12.5px] leading-none text-ink-secondary underline";

/** The last resort of a plant in the veranda: choosing the room. */
function RentrerALInterieur({
  plante,
  emplacements,
  onDone,
  onCancel,
  deplacer,
}: Readonly<{
  plante: FrostPlantView;
  emplacements: readonly string[];
  onDone: (vers: string) => void;
  onCancel: () => void;
  deplacer?: FrostActions["deplacer"];
}>) {
  const pieces = piecesInterieures(emplacements);
  const [choix, setChoix] = useState(pieces[0] ?? AUTRE);
  const [autre, setAutre] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const vers = choix === AUTRE ? autre.trim() : choix;

  return (
    <form
      className="flex flex-col gap-2.5 pt-1"
      onSubmit={event => {
        event.preventDefault();
        demarrer(async () => {
          const probleme = deplacer
            ? await tenterMessage(() => deplacer(plante.ficheId, vers))
            : null;

          if (probleme === null) {
            onDone(vers);
          } else {
            setErreur(probleme);
          }
        });
      }}
    >
      <select
        aria-label={`Rentrer ${plante.titre} dans`}
        value={choix}
        onChange={event => setChoix(event.target.value)}
        className={LISTE}
      >
        {pieces.map(emplacement => (
          <option key={emplacement} value={emplacement}>
            {emplacement}
          </option>
        ))}
        <option value={AUTRE}>Autre pièce…</option>
      </select>
      {choix === AUTRE && (
        <input
          aria-label="Autre pièce"
          value={autre}
          onChange={event => setAutre(event.target.value)}
          maxLength={120}
          placeholder="Salon, chambre…"
          className={CHAMP}
          required
        />
      )}
      {erreur && (
        <span role="alert" className="text-[13px] text-ink-critical">
          {erreur}
        </span>
      )}
      <span className="flex gap-2">
        <button type="button" className={PILULE} onClick={onCancel}>
          Annuler
        </button>
        <button
          type="submit"
          className={PILULE}
          disabled={enCours || vers === ""}
        >
          Rentrer
        </button>
      </span>
    </form>
  );
}

function Fait({ children }: Readonly<{ children: string }>) {
  return (
    <span className="inline-flex flex-none items-center gap-1.5 text-[13px] text-ink-secondary">
      <CheckIcon size={15} color="var(--ink-muted)" />
      {children}
    </span>
  );
}

export function FrostCard({
  card,
  emplacements,
  actions,
}: Readonly<{
  card: FrostCardView;
  emplacements: readonly string[];
  actions?: FrostActions;
}>) {
  // What was done since the page opened, before it is refreshed: the room the
  // plant was brought into, or `null` if that was undone.
  const [deplacees, setDeplacees] = useState<
    Readonly<Record<string, string | null>>
  >({});
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [depliee, setDepliee] = useState<string | null>(null);
  const [chauffee, setChauffee] = useState(card.chauffee);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  const frame = cardFrame(card.alerte ? "critique" : "normal");

  const deplacer = (ficheId: string, vers: string, retenue: string | null) =>
    demarrer(async () => {
      setErreur(null);
      const probleme = actions
        ? await tenterMessage(() => actions.deplacer(ficheId, vers))
        : null;

      if (probleme === null) {
        setDeplacees(d => ({ ...d, [ficheId]: retenue }));
      } else {
        setErreur(probleme);
      }
    });

  const basculer = (valeur: boolean) =>
    demarrer(async () => {
      setErreur(null);
      const probleme = actions
        ? await tenterMessage(() => actions.chauffer(valeur))
        : null;

      if (probleme === null) {
        setChauffee(valeur);
      } else {
        setErreur(probleme);
      }
    });

  return (
    <article
      aria-label="Gel cette nuit"
      className="flex flex-col gap-4 rounded-[var(--radius-lg)] bg-surface px-[13px] pt-3 pb-4"
      style={{ border: `${frame.width} solid ${frame.color}` }}
    >
      <span className="flex items-center gap-[11px]">
        <span className="flex flex-none items-center text-ink-muted">
          <FrostIcon size={20} />
        </span>
        <span className="flex min-w-0 flex-col gap-[3px]">
          <span className="text-[12px] leading-none font-bold uppercase tracking-[.09em] text-ink-secondary">
            {card.alerte ? "Alerte · ce soir" : "À surveiller · ce soir"}
          </span>
          <span className="font-display text-[19px] leading-[1.25] text-ink">
            Gel cette nuit
          </span>
        </span>
      </span>

      {card.sections.map(section => (
        <section
          key={section.emplacement}
          aria-label={section.emplacement}
          className="flex flex-col gap-3 border-t border-border pt-3"
        >
          <span className="flex min-h-11 items-center justify-between gap-3">
            <SectionLabel>{section.emplacement}</SectionLabel>
            {section.emplacement === "Véranda" &&
              (chauffee ? (
                <span className="flex items-center gap-2">
                  <Fait>Chauffée</Fait>
                  <button
                    type="button"
                    onClick={() => basculer(false)}
                    disabled={enCours}
                    className={ANNULER}
                  >
                    Annuler
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => basculer(true)}
                  disabled={enCours}
                  className={PILULE}
                >
                  Chauffer
                </button>
              ))}
          </span>

          {section.plantes.map(plante => {
            const vers =
              plante.ficheId in deplacees
                ? (deplacees[plante.ficheId] ?? null)
                : plante.deplaceeVers;
            const dehors = section.emplacement === "Extérieur";
            const range = plante.range;
            const deplie = range !== null && depliee === plante.ficheId;
            const Chevron = deplie ? ChevronUpIcon : ChevronDownIcon;

            return (
              <div key={plante.ficheId} className="flex flex-col gap-2">
                <span className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={range === null}
                    aria-expanded={range === null ? undefined : deplie}
                    onClick={() => setDepliee(deplie ? null : plante.ficheId)}
                    className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 bg-transparent p-0 text-left disabled:cursor-default"
                  >
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-[15px] text-ink">
                        {plante.titre}
                      </span>
                      <span className={`text-[13px] ${TEINTE[plante.niveau]}`}>
                        {plante.detail}
                      </span>
                    </span>
                    {range !== null && (
                      <span className="flex-none text-ink-muted">
                        <Chevron size={16} />
                      </span>
                    )}
                  </button>
                  {vers !== null && (
                    <span className="flex flex-none items-center gap-2">
                      <Fait>{`Rentrée : ${vers}`}</Fait>
                      <button
                        type="button"
                        aria-label={`Annuler : remettre ${plante.titre} ${dehors ? "dehors" : "en véranda"}`}
                        disabled={enCours}
                        onClick={() =>
                          deplacer(plante.ficheId, section.emplacement, null)
                        }
                        className={ANNULER}
                      >
                        Annuler
                      </button>
                    </span>
                  )}
                  {vers === null && dehors && (
                    <button
                      type="button"
                      aria-label={`Rentrer ${plante.titre} en véranda`}
                      disabled={enCours}
                      className={DISCRET}
                      onClick={() =>
                        deplacer(plante.ficheId, "Véranda", "Véranda")
                      }
                    >
                      Rentrer
                    </button>
                  )}
                  {vers === null &&
                    !dehors &&
                    plante.niveau === "alerte" &&
                    ouverte !== plante.ficheId && (
                      <button
                        type="button"
                        aria-label={`Rentrer à l'intérieur : ${plante.titre}`}
                        disabled={enCours}
                        className={DISCRET}
                        onClick={() => setOuverte(plante.ficheId)}
                      >
                        Rentrer à l'intérieur
                      </button>
                    )}
                </span>
                {deplie && <FrostRangePanel range={range} />}
                {vers === null && !dehors && ouverte === plante.ficheId && (
                  <RentrerALInterieur
                    plante={plante}
                    emplacements={emplacements}
                    deplacer={actions?.deplacer}
                    onCancel={() => setOuverte(null)}
                    onDone={destination => {
                      setDeplacees(d => ({
                        ...d,
                        [plante.ficheId]: destination,
                      }));
                      setOuverte(null);
                    }}
                  />
                )}
              </div>
            );
          })}
        </section>
      ))}

      {erreur && (
        <p role="alert" className="m-0 text-[13px] text-ink-critical">
          {erreur}
        </p>
      )}
    </article>
  );
}
