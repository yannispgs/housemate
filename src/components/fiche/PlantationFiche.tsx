"use client";

/**
 * In a pot or in the ground, the location and the temperatures a plant bears,
 * on its fiche (SPEC § 12.2, § 12.4): read at a glance on the frieze, editable
 * with the same pencil as the title. Without a frost damage threshold, the
 * frost watch does not follow it. What is typed is kept on the phone until
 * saved or cancelled.
 * ⚠️ Provisional: not yet drawn in Claude Design.
 */
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Plantation } from "@/lib/data/plantes";
import { CHAMPS_PLANTATION } from "@/lib/ui/champs-fiche";
import { tenterMessage } from "@/lib/ui/envoi";
import { seuilsDe } from "@/lib/ui/frise-seuils";
import { situer } from "../../../app/_actions/fiche";
import { Brouillon, type Reprise } from "../forms/Brouillon";
import { BOUTON, BOUTON_SECONDAIRE } from "../forms/Champ";
import { ChampsPlante } from "../forms/ChampsPlante";
import { PencilIcon } from "../icons";
import { Panel, SectionLabel } from "../Screen";
import { FriseSeuils, TitreTemperatures } from "./FriseSeuils";

/** A text field of the form; empty if it is missing (or not text). */
const texte = (valeur: FormDataEntryValue | null) =>
  typeof valeur === "string" ? valeur : "";

export function PlantationFiche({
  ficheId,
  plantation,
  emplacements,
}: Readonly<{
  ficheId: string;
  plantation: Plantation;
  emplacements: readonly string[];
}>) {
  const [edition, setEdition] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const router = useRouter();

  const fermer = () => {
    setEdition(false);
    setErreur(null);
  };

  const formulaire = ({ valeurs, enregistre }: Reprise) => (
    <form
      className="flex flex-col gap-4"
      onSubmit={event => {
        event.preventDefault();
        const champs = new FormData(event.currentTarget);
        demarrer(async () => {
          const probleme = await tenterMessage(() =>
            situer(ficheId, {
              potOuTerre: texte(champs.get("potOuTerre")),
              emplacement: texte(champs.get("emplacement")),
              seuilDegats: texte(champs.get("seuilDegats")),
              seuilMort: texte(champs.get("seuilMort")),
              seuilDegatsChaleur: texte(champs.get("seuilDegatsChaleur")),
              seuilMortChaleur: texte(champs.get("seuilMortChaleur")),
            }),
          );

          if (probleme === null) {
            enregistre();
            fermer();
            router.refresh();
          } else {
            setErreur(probleme);
          }
        });
      }}
    >
      <ChampsPlante
        emplacements={emplacements}
        plantation={plantation}
        saisie={valeurs}
      />
      {erreur && (
        <span className="text-[13px] text-ink-critical">{erreur}</span>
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
        <SectionLabel>Plantation</SectionLabel>
        {!edition && (
          <button
            type="button"
            aria-label="Modifier la plantation"
            onClick={() => setEdition(true)}
            className="-my-3 inline-flex size-11 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-ink-muted hover:bg-grid hover:text-ink"
          >
            <PencilIcon size={17} />
          </button>
        )}
      </span>

      {edition ? (
        <Brouillon
          formulaire={`plantation.${ficheId}`}
          champs={CHAMPS_PLANTATION}
        >
          {formulaire}
        </Brouillon>
      ) : (
        <>
          <dl className="m-0 flex flex-col gap-2.5">
            {(
              [
                ["Pot ou terre", plantation.pot],
                ["Emplacement", plantation.emplacement],
              ] as const
            ).map(([libelle, valeur]) => (
              <div key={libelle} className="flex flex-col gap-0.5">
                <dt className="text-[12.5px] text-ink-secondary">{libelle}</dt>
                <dd
                  className={`m-0 text-[15px] ${valeur === null ? "text-ink-muted" : "text-ink"}`}
                >
                  {valeur ?? "Non renseigné"}
                </dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-col gap-2">
            <TitreTemperatures />
            <FriseSeuils seuils={seuilsDe(plantation)} />
          </div>
        </>
      )}
    </Panel>
  );
}
