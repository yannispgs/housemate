import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { z } from "zod";
import { AjouterPiece } from "@/components/ajout/AjouterPiece";
import { CarnetEntretien } from "@/components/CarnetEntretien";
import { CarnetSante } from "@/components/CarnetSante";
import { AnniversaireFiche } from "@/components/fiche/AnniversaireFiche";
import { ArrosageFiche } from "@/components/fiche/ArrosageFiche";
import { EcheancesFiche } from "@/components/fiche/EcheancesFiche";
import { FinDeFiche } from "@/components/fiche/FinDeFiche";
import { InfosFiche } from "@/components/fiche/InfosFiche";
import { PlantationFiche } from "@/components/fiche/PlantationFiche";
import { PoidsFiche } from "@/components/fiche/PoidsFiche";
import { SoinsFiche } from "@/components/fiche/SoinsFiche";
import { TitreFiche } from "@/components/fiche/TitreFiche";
import { TypeFiche } from "@/components/fiche/TypeFiche";
import { GraphiqueKilometrage } from "@/components/GraphiqueKilometrage";
import { Panel, Screen, SectionLabel } from "@/components/Screen";
import { estUneFicheDemo, FicheDemo } from "@/demo/FicheDemo";
import { demoEnabled } from "@/demo/mode";
import { recurrenceAnniversaire } from "@/lib/data/anniversaires";
import { reperesDuCarnet } from "@/lib/data/carnet";
import { valeurAffichee } from "@/lib/data/fiche-vue";
import { horsInfos, INFOS, infosDe, valeursInfos } from "@/lib/data/infos";
import {
  arrosageDe,
  LIBELLES_PLANTATION,
  labelsPlante,
  plantation,
} from "@/lib/data/plantes";
import { consequencesDuReclassement } from "@/lib/data/reclassement";
import {
  avecEntretien,
  categoriesProposees,
  emplacementsProposes,
  marquesConnues,
} from "@/lib/data/saisie";
import { enMonNom } from "@/lib/data/server";
import { especeDe, LIBELLES_SUIVI, soinsDe } from "@/lib/data/soins";
import {
  lireAnniversaire,
  lireCarnet,
  lireFiche,
  lirePesees,
  lirePlanEntretien,
  lireReglagesAnniversaires,
  listerCategories,
  listerConsommables,
  listerEcheances,
  listerEcheancesSoins,
  listerEmplacements,
  listerMarques,
} from "@/lib/data/store";
import { aujourdhuiAParis } from "@/lib/data/today";
import {
  consommablesDeFiche,
  derniereFois,
  echeancesDeFiche,
  NATURES,
  type Nature,
  occurrenceACocher,
  shortDate,
} from "@/lib/data/views";
import { soinsProposables } from "@/lib/data/visite";
import { toISO } from "@/lib/domain/plain-date";
import { annuler, cocher, controler, soigner } from "../../_actions/echeances";
import { intervenir, remplacer } from "../../_actions/entretien";
import { noterVisite } from "../../_actions/sante";

export const metadata: Metadata = { title: "Fiche" };

/**
 * ⚠️ Provisional screen: the fiche is not yet drawn in Claude
 * Design (`a-dessiner.md`, § 2.1). Renamable title, a plant's
 * planting, attributes, attachments, maintenance log (one line per consumable),
 * linked échéances; a tap on one opens its card in a modal;
 * at the bottom, delete (empty) or archive. The frieze will come with its mockup.
 */
export default async function Page({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  const id = z.uuid().safeParse((await params).id);

  if (!id.success || (demoEnabled() && !estUneFicheDemo(id.data))) {
    notFound();
  }

  // Without authentication, there is no database to read.
  if (demoEnabled()) {
    return <FicheDemo id={id.data} />;
  }

  await connection();
  const today = aujourdhuiAParis();
  const [
    fiche,
    emplacements,
    marques,
    anniversaire,
    reglages,
    carnet,
    plan,
    rows,
    consommables,
    categories,
    pesees,
    echeancesSoins,
  ] = await enMonNom(tx =>
    Promise.all([
      lireFiche(tx, id.data),
      listerEmplacements(tx),
      listerMarques(tx),
      lireAnniversaire(tx, id.data),
      lireReglagesAnniversaires(tx),
      lireCarnet(tx, id.data),
      lirePlanEntretien(tx, id.data),
      listerEcheances(tx),
      listerConsommables(tx),
      listerCategories(tx),
      lirePesees(tx, id.data),
      listerEcheancesSoins(tx, id.data, today),
    ]),
  );

  if (fiche === null) {
    notFound();
  }

  const jour = { iso: toISO(today), court: shortDate(today) };
  const actions = { cocher, annuler, remplacer, controler, soigner };
  const echeances = echeancesDeFiche(rows, fiche.id, today);
  const consommablesDuCarnet = consommables.filter(c => c.ficheId === fiche.id);
  const plante = fiche.nature === "plante";
  const animal = fiche.nature === "animal";
  const sectionPlante = plantation(fiche.attributs);
  const periodesArrosage = arrosageDe(fiche.attributs);
  // A plant's own are in their own, editable section (§ 12.4), like a pet's
  // followed care.
  const enSection = new Set([
    ...(plante ? LIBELLES_PLANTATION : []),
    ...(animal ? LIBELLES_SUIVI : []),
  ]);
  const informations = fiche.attributs.filter(a => !enSection.has(a.libelle));
  // The basic infos of its nature, editable (§ 4.1).
  const avecInfos = INFOS[fiche.nature].length > 0;
  // A living vehicle or equipment: maintenance can be added to it.
  const entretenue = fiche.archiveeLe === null && avecEntretien(fiche.nature);

  return (
    <Screen
      title={<TitreFiche ficheId={fiche.id} titre={fiche.titre} />}
      subtitle={
        <TypeFiche
          ficheId={fiche.id}
          // Archived, what follows from its type is already stopped.
          modifiable={fiche.archiveeLe === null}
          nature={fiche.nature}
          categorie={fiche.categorie}
          details={plante ? labelsPlante(sectionPlante) : []}
          categories={categoriesProposees(categories)}
          consequences={
            Object.fromEntries(
              NATURES.map(n => [
                n,
                consequencesDuReclassement(
                  fiche.nature,
                  n,
                  fiche.titre,
                  fiche.attributs,
                  fiche.echeances.map(e => e.titre),
                ),
              ]),
            ) as Record<Nature, string[]>
          }
        />
      }
    >
      {plante && (
        <PlantationFiche
          ficheId={fiche.id}
          plantation={sectionPlante}
          emplacements={emplacementsProposes(emplacements)}
        />
      )}

      {plante && (
        <ArrosageFiche
          // Another version of the fiche resets the form.
          key={JSON.stringify(periodesArrosage)}
          ficheId={fiche.id}
          periodes={periodesArrosage}
        />
      )}

      {avecInfos && (
        <InfosFiche
          ficheId={fiche.id}
          nature={fiche.nature}
          infos={infosDe(informations, fiche.nature)}
          valeurs={valeursInfos(informations, fiche.nature)}
          autres={horsInfos(informations, fiche.nature)}
          marques={marquesConnues(marques)}
          aujourdhui={today}
        />
      )}

      {/* Archived, its reminders are stopped: setting one would be useless,
          and suggest otherwise. */}
      {fiche.nature === "personne" && fiche.archiveeLe === null && (
        <AnniversaireFiche
          ficheId={fiche.id}
          niveau={anniversaire}
          reglages={reglages}
          avecDate={recurrenceAnniversaire(fiche.attributs) !== null}
        />
      )}

      {!avecInfos && informations.length > 0 && (
        <Panel className="gap-3 p-[18px]">
          <SectionLabel>Informations</SectionLabel>
          <dl className="m-0 flex flex-col gap-2.5">
            {informations.map(attribut => (
              <div key={attribut.libelle} className="flex flex-col gap-0.5">
                <dt className="text-[12.5px] text-ink-secondary">
                  {attribut.libelle}
                </dt>
                <dd className="m-0 text-[15px] text-ink">
                  {valeurAffichee(attribut)}
                </dd>
              </div>
            ))}
          </dl>
        </Panel>
      )}

      <Panel className="gap-3 p-[18px]">
        <SectionLabel count={fiche.pieces.length}>Pièces jointes</SectionLabel>
        {fiche.pieces.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {fiche.pieces.map(piece => (
              <li key={piece.id}>
                <a
                  href={`/api/pieces-jointes/${piece.id}`}
                  target="_blank"
                  rel="noopener"
                  className="text-[15px] text-ink underline"
                >
                  {piece.nom}
                </a>
                <span className="ml-2 text-[12.5px] text-ink-secondary">
                  {piece.typeMime === "application/pdf" ? "PDF" : "Photo"} ·
                  ajoutée le {piece.ajouteeLe.split("-").reverse().join("/")}
                </span>
              </li>
            ))}
          </ul>
        )}
        <AjouterPiece ficheId={fiche.id} />
      </Panel>

      {plan.releves.length > 0 && (
        <GraphiqueKilometrage
          releves={plan.releves}
          reperes={reperesDuCarnet(carnet.entrees)}
          aujourdhui={jour.iso}
        />
      )}

      {animal && (
        <SoinsFiche
          ficheId={fiche.id}
          espece={especeDe(fiche.attributs)}
          soins={soinsDe(fiche.attributs)}
          echeances={echeancesSoins}
          modifiable={fiche.archiveeLe === null}
        />
      )}

      {/* No key on it: the page refreshes as soon as a visit is saved, and a
          remount would lose the form while its file is still being sent. */}
      {animal && (
        <CarnetSante
          entrees={carnet.entrees}
          pieces={fiche.pieces}
          annee={today.year}
          modifiable={fiche.archiveeLe === null}
          visite={{
            ficheId: fiche.id,
            soins: soinsProposables(rows, carnet, today),
            noter: noterVisite,
          }}
        />
      )}

      {animal && (
        <PoidsFiche
          ficheId={fiche.id}
          pesees={pesees}
          aujourdhui={jour.iso}
          modifiable={fiche.archiveeLe === null}
        />
      )}

      {/* A vehicle or an equipment always has its log, even empty: its first
          maintenance is added from there (12/12/2026). A pet has its health
          log instead. */}
      {!animal && (carnet.entretien || entretenue) && (
        <CarnetEntretien
          ajout={entretenue}
          consommables={consommablesDeFiche(consommables, fiche.id, today)}
          entrees={carnet.entrees}
          actions={actions}
          jour={jour}
          intervention={{
            ficheId: fiche.id,
            // A counter on the plan, a reading, or a log entry noted
            // at the counter. With none of the three, the fiche has no known
            // counter yet (the fiche's nature will tell, #52).
            auCompteur:
              consommablesDuCarnet.some(
                c => c.dureeKm !== null || c.releves.length > 0,
              ) || carnet.entrees.some(e => e.compteur !== null),
            consommables: consommablesDuCarnet.map(c => ({
              id: c.id,
              intitule: c.intitule,
            })),
            // Only those with an occurrence to tick, along with it: saving
            // refuses if it changed meanwhile. A technical inspection
            // can be ticked even early, and says when it was last
            // taken.
            echeances: rows
              .filter(r => carnet.echeances.includes(r.id))
              .flatMap(r => {
                const controle = carnet.controles.includes(r.id);
                const occurrence = occurrenceACocher(r, today, controle);
                const dernier = derniereFois(r);

                return occurrence === null
                  ? []
                  : [
                      {
                        id: r.id,
                        titre: r.titre,
                        occurrence: toISO(occurrence),
                        controle,
                        dernier: dernier === null ? null : toISO(dernier),
                      },
                    ];
              }),
            noter: intervenir,
          }}
        />
      )}

      {echeances.length > 0 && (
        <EcheancesFiche echeances={echeances} actions={actions} jour={jour} />
      )}

      <FinDeFiche
        ficheId={fiche.id}
        titre={fiche.titre}
        vide={fiche.vide}
        archiveeLe={fiche.archiveeLe}
      />
    </Screen>
  );
}
