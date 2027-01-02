"use client";

/**
 * A pet's regular care, on its fiche (decisions of 14/12/2026): how often,
 * when next and when last, editable with the same pencil as the infos. The
 * échéances follow: a care unticked stops, ticked again it comes back. What is
 * typed is kept on the phone until saved or cancelled.
 * ⚠️ Provisional: not yet drawn in Claude Design.
 */
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { dateLongue } from "@/lib/data/fiche-vue";
import { type EcheanceSoin, echeancesDesSoins } from "@/lib/data/soins";
import {
  type Espece,
  rythmeSoin,
  SOIN_LABELS,
  type SoinSuivi,
  soinsProposes,
} from "@/lib/domain/soins";
import { CHAMPS_SOINS } from "@/lib/ui/champs-fiche";
import { tenterChamps } from "@/lib/ui/envoi";
import { suivreSoins } from "../../../app/_actions/soins";
import { Brouillon, type Reprise } from "../forms/Brouillon";
import { BOUTON, BOUTON_SECONDAIRE } from "../forms/Champ";
import { ChampsSoins } from "../forms/ChampsSoins";
import { PencilIcon } from "../icons";
import { Panel, SectionLabel } from "../Screen";

function Liste({
  soins,
  echeances,
  arretee,
}: Readonly<{
  soins: readonly SoinSuivi[];
  echeances: readonly EcheanceSoin[];
  /** Archived fiche: its échéances are stopped, nothing comes next. */
  arretee: boolean;
}>) {
  const porteuses = echeancesDesSoins(
    echeances.filter(e => e.soin !== null),
    soins.map(s => s.cle),
  );

  return (
    <dl className="m-0 flex flex-col gap-2.5">
      {soins.map(({ cle, every }) => {
        const echeance = porteuses.get(cle);
        const derniere = echeance?.derniere;

        return (
          <div key={cle} className="flex flex-col gap-0.5">
            <dt className="text-[15px] text-ink">
              {SOIN_LABELS[cle]}
              <span className="text-ink-secondary"> · {rythmeSoin(every)}</span>
            </dt>
            {!arretee && echeance?.prochaine && (
              <dd className="m-0 text-[13px] text-ink-secondary">
                Prochaine échéance : {dateLongue(echeance.prochaine)}
              </dd>
            )}
            <dd className="m-0 text-[13px] text-ink-secondary">
              {derniere
                ? `Dernière fois : ${dateLongue(derniere)}`
                : "Pas encore noté"}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function SoinsFiche({
  ficheId,
  espece,
  soins,
  echeances,
  modifiable,
}: Readonly<{
  ficheId: string;
  espece: Espece | null;
  /** The care followed (`soinsDe`). */
  soins: readonly SoinSuivi[];
  /** `listerEcheancesSoins`. */
  echeances: readonly EcheanceSoin[];
  /** An archived fiche is read-only. */
  modifiable: boolean;
}>) {
  const [edition, setEdition] = useState(false);
  const [erreurs, setErreurs] = useState<Readonly<Record<string, string>>>({});
  const [enCours, demarrer] = useTransition();
  const router = useRouter();
  // « Autre » is offered nothing, but what it still follows can be stopped.
  const reglable =
    modifiable &&
    espece !== null &&
    (soinsProposes(espece).length > 0 || soins.length > 0);

  const fermer = () => {
    setEdition(false);
    setErreurs({});
  };

  const vide = () => {
    if (!modifiable || reglable) {
      return "Aucun soin suivi.";
    }

    return espece === null
      ? "Renseigne d'abord son espèce, dans ses informations, pour choisir les soins à suivre."
      : "Aucun soin n'est proposé pour cette espèce.";
  };

  const formulaire = ({ valeurs, enregistre }: Reprise) => (
    <form
      className="flex flex-col gap-4"
      onSubmit={event => {
        event.preventDefault();
        const champs = Object.fromEntries(
          [...new FormData(event.currentTarget).entries()].filter(
            (e): e is [string, string] => typeof e[1] === "string",
          ),
        );
        demarrer(async () => {
          const probleme = await tenterChamps(() =>
            suivreSoins(ficheId, champs),
          );

          if (probleme === null) {
            enregistre();
            fermer();
            router.refresh();
          } else {
            setErreurs(probleme);
          }
        });
      }}
    >
      <ChampsSoins
        key={espece}
        espece={espece}
        suivis={soins}
        echeances={echeances}
        valeurs={valeurs}
        erreurs={erreurs}
      />
      {erreurs.formulaire && (
        <span role="alert" className="text-[13px] text-ink-critical">
          {erreurs.formulaire}
        </span>
      )}
      <span className="flex gap-2">
        <button
          type="button"
          className={BOUTON_SECONDAIRE}
          onClick={() => {
            enregistre();
            fermer();
          }}
        >
          Annuler
        </button>
        <button type="submit" className={BOUTON} disabled={enCours}>
          Enregistrer
        </button>
      </span>
    </form>
  );

  return (
    <Panel className="gap-3 p-[18px]">
      <span className="flex items-center justify-between">
        <SectionLabel>Soins réguliers</SectionLabel>
        {reglable && !edition && (
          <button
            type="button"
            aria-label="Modifier les soins réguliers"
            onClick={() => setEdition(true)}
            className="-my-3 inline-flex size-11 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-ink-muted hover:bg-grid hover:text-ink"
          >
            <PencilIcon size={17} />
          </button>
        )}
      </span>

      {edition ? (
        <Brouillon formulaire={`soins.${ficheId}`} champs={CHAMPS_SOINS}>
          {formulaire}
        </Brouillon>
      ) : (
        <>
          {soins.length > 0 && (
            <Liste soins={soins} echeances={echeances} arretee={!modifiable} />
          )}
          {(soins.length === 0 || (modifiable && espece === null)) && (
            <span className="text-[13.5px] leading-normal text-ink-secondary">
              {vide()}
            </span>
          )}
        </>
      )}
    </Panel>
  );
}
