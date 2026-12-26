import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { FicheForm } from "@/components/ajout/FicheForm";
import { GarantieForm } from "@/components/ajout/GarantieForm";
import { SorteEcheance } from "@/components/ajout/SorteEcheance";
import { Panel, Screen } from "@/components/Screen";
import { demoEnabled } from "@/demo/mode";
import {
  avecEntretien,
  categoriesProposees,
  emplacementsProposes,
  marquesConnues,
} from "@/lib/data/saisie";
import { enMonNom } from "@/lib/data/server";
import {
  listerCategories,
  listerEmplacements,
  listerFiches,
  listerMarques,
} from "@/lib/data/store";
import { aujourdhuiAParis } from "@/lib/data/today";
import { toISO } from "@/lib/domain/plain-date";

export const metadata: Metadata = { title: "Ajouter" };

const CHOIX = [
  {
    type: "garantie",
    titre: "Une garantie",
    texte: "Un objet acheté, sa facture, et la fin de sa garantie.",
  },
  {
    type: "echeance",
    titre: "Une échéance",
    texte: "Une chose à faire ou à ne pas oublier, une fois ou régulièrement.",
  },
  {
    type: "fiche",
    titre: "Une fiche",
    texte: "Quelque chose que le foyer possède, pour le retrouver.",
  },
] as const;

/**
 * ⚠️ Provisional screen: adding is not yet drawn in Claude Design
 * (`a-dessiner.md`, § 2.2 and 2.3). It reuses the redesign's elements.
 */
export default async function Page({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ type?: string; sorte?: string; fiche?: string }>;
}>) {
  const { type, sorte, fiche } = await searchParams;

  if (demoEnabled()) {
    return (
      <Screen title="Ajouter">
        <Panel className="p-[18px]">
          <p className="m-0 text-[14.5px] text-ink-secondary">
            L'ajout demande une connexion : indisponible en démonstration.
          </p>
        </Panel>
      </Screen>
    );
  }

  await connection();
  const aujourdhui = toISO(aujourdhuiAParis());
  const choix = CHOIX.find(c => c.type === type);

  if (choix === undefined) {
    return (
      <Screen title="Ajouter" subtitle="Que veux-tu ajouter ?">
        <div className="flex flex-col gap-2.5">
          {CHOIX.map(c => (
            <Link
              key={c.type}
              href={`/ajouter?type=${c.type}`}
              className="no-underline"
            >
              <Panel className="gap-1.5 p-[18px] hover:bg-grid">
                <span className="font-display text-[17px] text-ink">
                  {c.titre}
                </span>
                <span className="text-[13.5px] leading-normal text-ink-secondary">
                  {c.texte}
                </span>
              </Panel>
            </Link>
          ))}
        </div>
      </Screen>
    );
  }

  const [lues, employees, saisies, places] = await enMonNom(tx =>
    Promise.all([
      listerFiches(tx),
      listerCategories(tx),
      listerMarques(tx),
      listerEmplacements(tx),
    ]),
  );
  const fiches = lues.map(f => ({ id: f.id, titre: f.titre }));
  // Those that have a maintenance log (§ 5.3).
  const entretenues = lues
    .filter(f => avecEntretien(f.nature))
    .map(f => ({
      id: f.id,
      titre: f.titre,
      vehicule: f.nature === "vehicule",
    }));
  const categories = categoriesProposees(employees);
  const marques = marquesConnues(saisies);

  return (
    <Screen
      title={choix.titre}
      subtitle={choix.texte}
      // Coming from a fiche's log, one goes back to it.
      back={fiche && sorte === "entretien" ? `/fiches/${fiche}` : "/ajouter"}
    >
      <Panel className="p-[18px]">
        {choix.type === "garantie" && (
          <GarantieForm
            aujourdhui={aujourdhui}
            categories={categories}
            marques={marques}
          />
        )}
        {choix.type === "echeance" && (
          <SorteEcheance
            sorte={sorte === "entretien" ? "entretien" : "rappel"}
            fiches={fiches}
            entretenues={entretenues}
            ficheId={fiche}
            aujourdhui={aujourdhui}
            categories={categories}
          />
        )}
        {choix.type === "fiche" && (
          <FicheForm
            categories={categories}
            emplacements={emplacementsProposes(places)}
            marques={marques}
            aujourdhui={aujourdhui}
          />
        )}
      </Panel>
    </Screen>
  );
}
