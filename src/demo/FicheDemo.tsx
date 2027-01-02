/**
 * Three fiches of the demonstration — a car, a plant, a cat —, all made up, so
 * that the forms of a fiche can be tried without authentication. Nothing is
 * saved: the actions only check what they receive.
 */
import { CarnetEntretien } from "@/components/CarnetEntretien";
import { CarnetSante } from "@/components/CarnetSante";
import { ArrosageFiche } from "@/components/fiche/ArrosageFiche";
import { EcheancesFiche } from "@/components/fiche/EcheancesFiche";
import { InfosFiche } from "@/components/fiche/InfosFiche";
import { PlantationFiche } from "@/components/fiche/PlantationFiche";
import { PoidsFiche } from "@/components/fiche/PoidsFiche";
import { SoinsFiche } from "@/components/fiche/SoinsFiche";
import { TitreFiche } from "@/components/fiche/TitreFiche";
import { TypeFiche } from "@/components/fiche/TypeFiche";
import { Screen } from "@/components/Screen";
import { categoriesProposees, emplacementsProposes } from "@/lib/data/saisie";
import { aujourdhuiAParis } from "@/lib/data/today";
import { NATURES, type Nature, shortDate } from "@/lib/data/views";
import { toISO } from "@/lib/domain/plain-date";
import {
  annuler,
  cocher,
  controler,
  soigner,
} from "../../app/_actions/echeances";
import { intervenir, remplacer } from "../../app/_actions/entretien";
import { noterVisite } from "../../app/_actions/sante";
import { deadline } from "./data";
import { identifiant } from "./saisie";

const VOITURE = identifiant(5);
const LAURIER = identifiant(3);
const CHAT = identifiant(20);

const CONTROLE = deadline({
  id: identifiant(101),
  title: "Contrôle technique — la voiture",
  state: "en préavis",
  when: "dans 19 jours",
  verb: "Fait",
  note: "notifiée",
  category: "Véhicule",
  importance: "important",
  controle: { dernier: "2024-10-02", limite: "2026-10-02" },
});

const COURROIE = deadline({
  id: identifiant(102),
  title: "Courroie de distribution",
  state: "à venir",
  when: "dans 4 mois",
  verb: "Fait",
  note: "récap seulement",
  category: "Véhicule",
  remplacement: {
    consommableId: identifiant(201),
    auCompteur: true,
    estimation: 118000,
  },
});

const VERMIFUGE = deadline({
  id: identifiant(103),
  title: "Vermifuge — Pistache",
  state: "due",
  when: "aujourd'hui",
  verb: "Fait",
  note: "notifiée",
  category: "Santé",
  soins: {
    every: { count: 3, unit: "month" },
    animaux: [
      {
        echeanceId: identifiant(103),
        ficheId: CHAT,
        nom: "Pistache",
        dernier: "2026-06-13",
        limite: "2026-09-13",
      },
    ],
  },
});

const FICHES: Readonly<
  Record<string, { titre: string; nature: Nature; categorie: string }>
> = {
  [VOITURE]: { titre: "Voiture", nature: "vehicule", categorie: "Véhicule" },
  [LAURIER]: { titre: "Laurier rose", nature: "plante", categorie: "Jardin" },
  [CHAT]: { titre: "Pistache", nature: "animal", categorie: "Santé" },
};

/** Whether this is one of the demonstration's fiches. */
export const estUneFicheDemo = (id: string) => Object.hasOwn(FICHES, id);

export function FicheDemo({ id }: Readonly<{ id: string }>) {
  const fiche = FICHES[id];

  if (fiche === undefined) {
    return null;
  }

  const today = aujourdhuiAParis();
  const jour = { iso: toISO(today), court: shortDate(today) };
  const actions = { cocher, annuler, remplacer, controler, soigner };

  return (
    <Screen
      title={<TitreFiche ficheId={id} titre={fiche.titre} />}
      subtitle={
        <TypeFiche
          ficheId={id}
          modifiable
          nature={fiche.nature}
          categorie={fiche.categorie}
          details={[]}
          categories={categoriesProposees([])}
          consequences={
            Object.fromEntries(NATURES.map(n => [n, []])) as unknown as Record<
              Nature,
              string[]
            >
          }
        />
      }
    >
      {id === VOITURE && (
        <>
          <InfosFiche
            ficheId={id}
            nature="vehicule"
            infos={[
              {
                libelle: "Immatriculation",
                type: "texte",
                valeur: "AB-123-CD",
              },
            ]}
            valeurs={{ immatriculation: "AB-123-CD" }}
            autres={[]}
            marques={[]}
            aujourdhui={today}
          />
          <CarnetEntretien
            ajout
            consommables={[
              {
                id: identifiant(201),
                intitule: "Courroie de distribution",
                dernier: "3 mars 2022 · 45 000 km",
                prochain: "vers le 12 janvier 2027",
                quand: "dans 4 mois",
                donneeManquante: false,
                vue: COURROIE,
              },
            ]}
            entrees={[]}
            actions={actions}
            jour={jour}
            intervention={{
              ficheId: id,
              auCompteur: true,
              consommables: [
                { id: identifiant(201), intitule: "Courroie de distribution" },
              ],
              echeances: [
                {
                  id: "00000000-0000-4000-8000-0000000000e1",
                  titre: "Pression des pneus",
                  occurrence: "2026-10-15",
                  controle: false,
                  dernier: null,
                },
                {
                  id: identifiant(101),
                  titre: "Contrôle technique",
                  occurrence: "2026-10-02",
                  controle: true,
                  dernier: "2024-10-02",
                },
              ],
              noter: intervenir,
            }}
          />
          <EcheancesFiche
            echeances={[
              {
                id: CONTROLE.id,
                titre: "Contrôle technique",
                quand: "dans 19 jours",
                vue: CONTROLE,
              },
            ]}
            actions={actions}
            jour={jour}
          />
        </>
      )}

      {id === LAURIER && (
        <>
          <PlantationFiche
            ficheId={id}
            plantation={{
              pot: "En pot",
              emplacement: "Véranda",
              seuilDegats: -5,
              seuilMort: -10,
              seuilDegatsChaleur: null,
              seuilMortChaleur: null,
            }}
            emplacements={emplacementsProposes([])}
          />
          <ArrosageFiche
            ficheId={id}
            periodes={[
              {
                du: 4,
                au: 9,
                volume: "copieux",
                every: { count: 3, unit: "day" },
              },
            ]}
          />
        </>
      )}

      {id === CHAT && (
        <>
          <InfosFiche
            ficheId={id}
            nature="animal"
            infos={[{ libelle: "Espèce", type: "texte", valeur: "Chat" }]}
            valeurs={{ espece: "Chat" }}
            autres={[]}
            marques={[]}
            aujourdhui={today}
          />
          <SoinsFiche
            ficheId={id}
            espece="Chat"
            soins={[
              {
                cle: "vermifuge",
                every: { count: 3, unit: "month" },
                premier: "2026-09-13",
              },
            ]}
            echeances={[]}
            modifiable
          />
          <CarnetSante
            entrees={[]}
            pieces={[]}
            annee={today.year}
            modifiable
            visite={{
              ficheId: id,
              soins: [
                {
                  echeanceId: identifiant(103),
                  nom: "Vermifuge",
                  limite: "2026-09-13",
                  every: { count: 3, unit: "month" },
                  dernier: "2026-06-13",
                  soin: true,
                },
              ],
              noter: noterVisite,
            }}
          />
          <PoidsFiche
            ficheId={id}
            pesees={[]}
            aujourdhui={jour.iso}
            modifiable
          />
          <EcheancesFiche
            echeances={[
              {
                id: VERMIFUGE.id,
                titre: "Vermifuge",
                quand: "aujourd'hui",
                vue: VERMIFUGE,
              },
            ]}
            actions={actions}
            jour={jour}
          />
        </>
      )}
    </Screen>
  );
}
