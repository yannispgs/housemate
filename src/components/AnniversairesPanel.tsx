"use client";

/**
 * One's birthday notices (SPEC § 4.1, decisions of 28/10/2026): the notice and
 * the importance of « cadeau » and of « sans cadeau », for oneself only. The
 * reminders already created follow, except those set by hand. What is typed is
 * kept on the phone until saved. ⚠️ Provisional: not yet drawn in Claude Design.
 */
import { useState, useTransition } from "react";
import {
  NIVEAU_LABELS,
  NIVEAUX,
  preavisEnUnite,
  type ReglagesAnniversaires,
  UNITE_LABELS,
  UNITES_PREAVIS,
} from "@/lib/data/anniversaires";
import { CHAMPS_ANNIVERSAIRES } from "@/lib/ui/champs-fiche";
import { IMPORTANCE_LABELS, IMPORTANCES } from "@/lib/ui/deadline";
import { tenterChamps } from "@/lib/ui/envoi";
import { Brouillon, type Reprise } from "./forms/Brouillon";
import { BOUTON, Champ, LISTE, NOMBRE } from "./forms/Champ";
import { ErreurFormulaire } from "./forms/ErreurFormulaire";
import { Panel } from "./Screen";

const PANEL_LABEL =
  "text-[11.5px] leading-none font-semibold uppercase tracking-[.11em] text-ink-muted";

export function AnniversairesPanel({
  reglages,
  regler,
}: Readonly<{
  reglages: ReglagesAnniversaires;
  /**
   * Server action; returns the errors by field, or `null`. Itself `null` in
   * demo (nothing is saved).
   */
  regler:
    | ((
        saisie: Readonly<Record<string, string>>,
      ) => Promise<Readonly<Record<string, string>> | null>)
    | null;
}>) {
  const [erreurs, setErreurs] = useState<Readonly<Record<string, string>>>({});
  const [enregistre, setEnregistre] = useState(false);
  const [enCours, demarrer] = useTransition();

  const formulaire = ({ valeurs, envoi }: Reprise) => (
    <form
      className="flex flex-col gap-4"
      onChange={() => setEnregistre(false)}
      onSubmit={event => {
        event.preventDefault();
        // The form stays open: what is typed from now on is still kept.
        const garder = envoi();
        const champs = Object.fromEntries(
          [...new FormData(event.currentTarget).entries()].filter(
            (e): e is [string, string] => typeof e[1] === "string",
          ),
        );
        demarrer(async () => {
          const probleme =
            regler === null ? null : await tenterChamps(() => regler(champs));
          setErreurs(probleme ?? {});
          setEnregistre(probleme === null);

          if (probleme === null) {
            garder();
          }
        });
      }}
    >
      {NIVEAUX.map(niveau => {
        const { nombre, unite } = preavisEnUnite(reglages[niveau].preavisJours);
        const libelle = NIVEAU_LABELS[niveau];

        return (
          <Champ
            key={niveau}
            libelle={libelle}
            erreur={
              erreurs[`${niveau}Nombre`] ??
              erreurs[`${niveau}Unite`] ??
              erreurs[`${niveau}Importance`]
            }
          >
            <span className="flex items-center gap-2.5">
              <input
                name={`${niveau}Nombre`}
                type="number"
                inputMode="numeric"
                min={0}
                max={366}
                defaultValue={valeurs[`${niveau}Nombre`] ?? nombre}
                className={NOMBRE}
                aria-label={`${libelle} : préavis`}
              />
              <select
                name={`${niveau}Unite`}
                defaultValue={valeurs[`${niveau}Unite`] ?? unite}
                className={`${LISTE} flex-1`}
                aria-label={`${libelle} : unité du préavis`}
              >
                {UNITES_PREAVIS.map(u => (
                  <option key={u} value={u}>
                    {UNITE_LABELS[u]}
                  </option>
                ))}
              </select>
              <span className="flex-none text-[15px] text-ink-secondary">
                avant
              </span>
            </span>
            <select
              name={`${niveau}Importance`}
              defaultValue={
                valeurs[`${niveau}Importance`] ?? reglages[niveau].importance
              }
              className={LISTE}
              aria-label={`${libelle} : importance`}
            >
              {IMPORTANCES.map(i => (
                <option key={i} value={i}>
                  {IMPORTANCE_LABELS[i]}
                </option>
              ))}
            </select>
          </Champ>
        );
      })}
      <span className="text-[12.5px] leading-normal text-pretty text-ink-secondary">
        Pour toi seulement. Tes rappels déjà choisis suivent, sauf ceux que tu
        as réglés à la main.
      </span>
      <ErreurFormulaire erreur={erreurs.formulaire} />
      <span className="flex items-center gap-3">
        <button type="submit" className={BOUTON} disabled={enCours}>
          Enregistrer
        </button>
        {enregistre && (
          <output className="text-[13px] text-ink-secondary">
            Enregistré.
          </output>
        )}
      </span>
    </form>
  );

  return (
    <Panel className="gap-3 p-[18px]">
      <span className={PANEL_LABEL}>Anniversaires</span>
      <Brouillon formulaire="anniversaires" champs={CHAMPS_ANNIVERSAIRES}>
        {formulaire}
      </Brouillon>
    </Panel>
  );
}
