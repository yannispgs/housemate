import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { z } from "zod";
import { AjouterPiece } from "@/components/ajout/AjouterPiece";
import { CarnetEntretien } from "@/components/CarnetEntretien";
import { AnniversaireFiche } from "@/components/fiche/AnniversaireFiche";
import { ArrosageFiche } from "@/components/fiche/ArrosageFiche";
import { EcheancesFiche } from "@/components/fiche/EcheancesFiche";
import { FinDeFiche } from "@/components/fiche/FinDeFiche";
import { InfosFiche } from "@/components/fiche/InfosFiche";
import { PlantationFiche } from "@/components/fiche/PlantationFiche";
import { TitreFiche } from "@/components/fiche/TitreFiche";
import { TypeFiche } from "@/components/fiche/TypeFiche";
import { GraphiqueKilometrage } from "@/components/GraphiqueKilometrage";
import { Panel, Screen, SectionLabel } from "@/components/Screen";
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
import {
  lireAnniversaire,
  lireCarnet,
  lireFiche,
  lirePlanEntretien,
  lireReglagesAnniversaires,
  listerCategories,
  listerConsommables,
  listerEcheances,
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
import { toISO } from "@/lib/domain/plain-date";
import { annuler, cocher, controler } from "../../_actions/echeances";
import { intervenir, remplacer } from "../../_actions/entretien";

export const metadata: Metadata = { title: "Fiche" };

/**
 * ⚠️ Écran provisoire : la fiche n'est pas encore dessinée dans Claude
 * Design (`a-dessiner.md`, § 2.1). Titre renommable, plantation d'une
 * plante, attributs, pièces jointes, carnet d'entretien (une ligne par consommable),
 * échéances liées ; un tap sur l'une d'elles ouvre sa carte dans une modale ;
 * en pied, supprimer (vide) ou archiver. La frise viendra avec sa maquette.
 */
export default async function Page({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  const id = z.uuid().safeParse((await params).id);

  if (demoEnabled() || !id.success) {
    notFound();
  }

  await connection();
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
    ]),
  );

  if (fiche === null) {
    notFound();
  }

  const today = aujourdhuiAParis();
  const jour = { iso: toISO(today), court: shortDate(today) };
  const actions = { cocher, annuler, remplacer, controler };
  const echeances = echeancesDeFiche(rows, fiche.id, today);
  const consommablesDuCarnet = consommables.filter(c => c.ficheId === fiche.id);
  const plante = fiche.nature === "plante";
  const sectionPlante = plantation(fiche.attributs);
  const periodesArrosage = arrosageDe(fiche.attributs);
  // Ceux d'une plante ont leur propre section, modifiable (§ 12.4).
  const informations = plante
    ? fiche.attributs.filter(a => !LIBELLES_PLANTATION.includes(a.libelle))
    : fiche.attributs;
  // Les infos de base de sa nature, modifiables (§ 4.1).
  const avecInfos = INFOS[fiche.nature].length > 0;
  // Un véhicule ou un équipement vivant : on y ajoute des entretiens.
  const entretenue = fiche.archiveeLe === null && avecEntretien(fiche.nature);

  return (
    <Screen
      title={<TitreFiche ficheId={fiche.id} titre={fiche.titre} />}
      subtitle={
        <TypeFiche
          ficheId={fiche.id}
          // Archivée, ce qui découle de son type est déjà arrêté.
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

      {/* Archivée, ses rappels sont arrêtés : en régler un ne servirait à
          rien, et le laisserait croire. */}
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

      {/* Un véhicule ou un équipement a toujours son carnet, même vide :
          c'est de là qu'on ajoute son premier entretien (12/12/2026). */}
      {(carnet.entretien || entretenue) && (
        <CarnetEntretien
          ajout={entretenue}
          consommables={consommablesDeFiche(consommables, fiche.id, today)}
          entrees={carnet.entrees}
          actions={actions}
          jour={jour}
          intervention={{
            ficheId: fiche.id,
            // Un compteur au plan, un relevé, ou une entrée du carnet notée
            // au compteur. Sans aucun des trois, la fiche n'a pas encore de
            // compteur connu (la nature de la fiche le dira, #52).
            auCompteur:
              consommablesDuCarnet.some(
                c => c.dureeKm !== null || c.releves.length > 0,
              ) || carnet.entrees.some(e => e.compteur !== null),
            consommables: consommablesDuCarnet.map(c => ({
              id: c.id,
              intitule: c.intitule,
            })),
            // Seules celles qui ont une occurrence à cocher, avec elle :
            // l'enregistrement refuse si elle a changé entre-temps. Un
            // contrôle technique se coche même en avance, et dit quand il a
            // été passé pour la dernière fois.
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
