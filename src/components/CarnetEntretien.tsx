"use client";

/**
 * La section « Carnet d'entretien » d'une fiche (SPEC § 5.3, décisions du
 * 23/10 et du 04/11/2026) : une ligne par consommable, avec son dernier et
 * son prochain remplacement (date, et kilométrage s'il compte) ; un tap
 * ouvre sa carte d'échéance dans une modale. En dessous, « Noter une
 * intervention », puis l'historique par intervention, du plus récent au plus
 * ancien, replié ; en tête, les dépenses de l'année et de la précédente.
 * « Ajouter un entretien » (12/12/2026) ouvre Ajouter, la fiche choisie :
 * toujours là, c'est ainsi qu'un véhicule commence son carnet.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ancreCarnet,
  depensesDuCarnet,
  type EntreeCarnet,
  enteteEntree,
  euros,
  type InterventionCarnet,
  interventionsDuCarnet,
} from "@/lib/data/carnet";
import type { LigneConsommable } from "@/lib/data/views";
import {
  type ActionsFiche,
  type JourFiche,
  LigneOuvrante,
  useModaleEcheance,
} from "./fiche/ModaleEcheance";
import { BOUTON, BOUTON_SECONDAIRE } from "./forms/Champ";
import {
  NoterIntervention,
  type OptionsIntervention,
} from "./NoterIntervention";
import { Panel, SectionLabel } from "./Screen";

function Consommable({ ligne }: Readonly<{ ligne: LigneConsommable }>) {
  return (
    <>
      <span className="flex items-baseline justify-between gap-3">
        <span className="text-[15px] text-ink">{ligne.intitule}</span>
        {ligne.donneeManquante ? (
          <span className="flex-none text-[12.5px] text-ink-warning">
            donnée manquante
          </span>
        ) : (
          ligne.quand && (
            <span className="flex-none text-[12.5px] text-ink-secondary">
              {ligne.quand}
            </span>
          )
        )}
      </span>
      <span className="text-[12.5px] text-ink-secondary">
        Dernier : {ligne.dernier ?? "jamais noté"}
      </span>
      {ligne.prochain && (
        <span className="text-[12.5px] text-ink-secondary">
          Prochain : {ligne.prochain}
        </span>
      )}
    </>
  );
}

function Historique({
  interventions,
}: Readonly<{ interventions: readonly InterventionCarnet[] }>) {
  const [ouvert, setOuvert] = useState(false);

  // Un repère du graphique mène à une date du carnet (#carnet-AAAA-MM-JJ) :
  // ouvrir l'historique, puis y aller.
  useEffect(() => {
    const suivre = () => {
      const ancre = globalThis.location.hash.slice(1);

      if (ancre.startsWith("carnet-")) {
        setOuvert(true);
        requestAnimationFrame(() =>
          document.getElementById(ancre)?.scrollIntoView({ block: "center" }),
        );
      }
    };

    suivre();
    globalThis.addEventListener("hashchange", suivre);

    return () => globalThis.removeEventListener("hashchange", suivre);
  }, []);

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        aria-expanded={ouvert}
        onClick={() => setOuvert(!ouvert)}
        className="min-h-11 cursor-pointer self-start border-0 bg-transparent p-0 text-[13.5px] text-ink underline"
      >
        {ouvert
          ? "Masquer l'historique"
          : `Historique (${interventions.length})`}
      </button>
      {ouvert && (
        <ol className="m-0 flex list-none flex-col gap-3 p-0">
          {interventions.map((intervention, index) => (
            <li
              key={intervention.cle}
              id={
                interventions[index - 1]?.le === intervention.le
                  ? undefined
                  : ancreCarnet(intervention.le)
              }
              className="scroll-mt-4 flex flex-col gap-0.5"
            >
              <span className="text-[12.5px] text-ink-secondary">
                {enteteEntree(intervention)}
              </span>
              {intervention.lignes.map(ligne => (
                <span key={ligne.cle} className="flex flex-col">
                  <span className="text-[15px] text-ink">{ligne.libelle}</span>
                  {ligne.note && (
                    <span className="whitespace-pre-line text-[13.5px] text-ink-secondary">
                      Défauts relevés : {ligne.note}
                    </span>
                  )}
                </span>
              ))}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function CarnetEntretien({
  consommables,
  entrees,
  actions,
  jour,
  intervention,
  ajout,
}: Readonly<{
  /** Un véhicule ou un équipement vivant : on peut y ajouter un entretien. */
  ajout: boolean;
  consommables: readonly LigneConsommable[];
  entrees: readonly EntreeCarnet[];
  actions: ActionsFiche;
  jour: JourFiche;
  intervention: OptionsIntervention;
}>) {
  const { ouvrir, rendu } = useModaleEcheance(actions, jour);
  const interventions = interventionsDuCarnet(entrees);
  const depenses = depensesDuCarnet(
    interventions,
    Number(jour.iso.slice(0, 4)),
  );

  return (
    <Panel className="gap-3 p-[18px]">
      <SectionLabel count={consommables.length}>
        Carnet d'entretien
      </SectionLabel>
      {depenses.length > 0 && (
        <span className="text-[13.5px] text-ink-secondary">
          Dépensé :{" "}
          {depenses.map(d => `${euros(d.total)} en ${d.annee}`).join(", ")}
        </span>
      )}
      {consommables.length === 0 && entrees.length === 0 && (
        <span className="text-[13.5px] leading-normal text-ink-secondary">
          Aucun entretien suivi pour l'instant : vidange, courroie, pneus…
          Ajoute ce qui se remplace, l'app annoncera le prochain.
        </span>
      )}
      {consommables.length > 0 && (
        <ul className="m-0 flex list-none flex-col divide-y divide-grid p-0">
          {consommables.map(ligne => (
            <li key={ligne.id}>
              <LigneOuvrante onClick={ligne.vue && (() => ouvrir(ligne.vue))}>
                <Consommable ligne={ligne} />
              </LigneOuvrante>
            </li>
          ))}
        </ul>
      )}
      {rendu}
      {ajout && (
        <Link
          href={`/ajouter?type=echeance&sorte=entretien&fiche=${intervention.ficheId}`}
          className={`flex items-center justify-center no-underline ${consommables.length === 0 ? BOUTON : BOUTON_SECONDAIRE}`}
        >
          Ajouter un entretien
        </Link>
      )}
      <NoterIntervention options={intervention} />
      {interventions.length > 0 && <Historique interventions={interventions} />}
    </Panel>
  );
}
