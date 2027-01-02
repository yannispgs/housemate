"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { demoEnabled } from "@/demo/mode";
import { FICHE_DEMO } from "@/demo/saisie";
import type { EtatAjout } from "@/lib/data/ajout-etat";
import { avecMarqueConnue, lireInfos } from "@/lib/data/infos";
import { attributsPlante } from "@/lib/data/plantes";
import {
  achatValide,
  categorieConnue,
  categoriesProposees,
  echeanceSaisie,
  emplacementConnu,
  emplacementsProposes,
  entretienSaisie,
  entretienValide,
  ficheSaisie,
  garantieSaisie,
  lire,
  marqueConnue,
  marquesConnues,
  nouvelleEcheance,
  nouvelleGarantie,
  RAPPEL_PASSE,
  rappelsDejaPasses,
} from "@/lib/data/saisie";
import { enMonNom } from "@/lib/data/server";
import { especeDe, lireSoins } from "@/lib/data/soins";
import {
  creerEcheance,
  creerFiche,
  creerGarantie,
  deriver,
  listerCategories,
  listerEmplacements,
  listerMarques,
  modifierSoins,
  suivreEntretien,
  type Tx,
} from "@/lib/data/store";
import { aujourdhuiAParis } from "@/lib/data/today";

const champs = (formulaire: FormData) =>
  Object.fromEntries(
    [...formulaire.entries()].filter(([, v]) => typeof v === "string"),
  );

/**
 * The category entered, brought back to one the household knows when it only
 * differs from it by case or spaces (§ 5.4).
 */
async function categorie(
  tx: Tx,
  saisie: string | null,
): Promise<string | null> {
  return categorieConnue(
    saisie,
    categoriesProposees(await listerCategories(tx)),
  );
}

function rafraichir(): void {
  revalidatePath("/");
  revalidatePath("/a-venir");
  revalidatePath("/inventaire");
}

/**
 * The warranty: the object's fiche and its end of warranty. Returns the fiche
 * created: the browser then attaches the invoice to it, and opens it.
 */
export async function ajouterGarantie(
  _precedent: EtatAjout,
  formulaire: FormData,
): Promise<EtatAjout> {
  const saisie = lire(garantieSaisie, champs(formulaire));

  if (!saisie.ok) {
    return { etape: "saisie", erreurs: saisie.erreurs };
  }

  if (!achatValide(saisie.valeur, aujourdhuiAParis())) {
    return {
      etape: "saisie",
      erreurs: { dateAchat: "La date d'achat ne peut pas être dans le futur." },
    };
  }

  // The demonstration checks the entry, and saves nothing.
  if (demoEnabled()) {
    return { etape: "creee", ficheId: FICHE_DEMO };
  }

  const ficheId = await enMonNom(async tx =>
    creerGarantie(
      tx,
      nouvelleGarantie({
        ...saisie.valeur,
        categorie: await categorie(tx, saisie.valeur.categorie),
        marque: marqueConnue(
          saisie.valeur.marque,
          marquesConnues(await listerMarques(tx)),
        ),
      }),
    ),
  );
  rafraichir();

  return { etape: "creee", ficheId };
}

export async function ajouterFiche(
  _precedent: EtatAjout,
  formulaire: FormData,
): Promise<EtatAjout> {
  const saisis = champs(formulaire);
  const saisie = lire(ficheSaisie, saisis);

  if (!saisie.ok) {
    return { etape: "saisie", erreurs: saisie.erreurs };
  }

  // Its nature's basic infos (§ 4.1, decisions of 27/10/2026).
  const today = aujourdhuiAParis();
  const infos = lireInfos(saisie.valeur.nature, saisis, today);

  if (!infos.ok) {
    return { etape: "saisie", erreurs: infos.erreurs };
  }

  // A pet's followed care (decision of 14/12/2026), among its species' own.
  const animal = saisie.valeur.nature === "animal";
  const soins = lireSoins(
    animal ? especeDe(infos.valeur) : null,
    animal ? saisis : {},
    today,
  );

  if (!soins.ok) {
    return { etape: "saisie", erreurs: soins.erreurs };
  }

  if (demoEnabled()) {
    return { etape: "creee", ficheId: FICHE_DEMO };
  }

  const {
    potOuTerre,
    emplacement,
    seuilDegats,
    seuilMort,
    seuilDegatsChaleur,
    seuilMortChaleur,
    ...fiche
  } = saisie.valeur;
  const ficheId = await enMonNom(async tx => {
    const id = await creerFiche(tx, {
      ...fiche,
      categorie: await categorie(tx, fiche.categorie),
      attributs: [
        ...avecMarqueConnue(
          infos.valeur,
          marquesConnues(await listerMarques(tx)),
        ),
        // The « Plantation » section: a plant's only (§ 12.2, § 12.4).
        ...(fiche.nature === "plante"
          ? attributsPlante({
              pot: potOuTerre,
              seuilDegats,
              seuilMort,
              seuilDegatsChaleur,
              seuilMortChaleur,
              emplacement: emplacementConnu(
                emplacement,
                emplacementsProposes(await listerEmplacements(tx)),
              ),
            })
          : []),
      ],
    });
    // A purchase date and a warranty, an expiry: their échéance.
    await deriver(tx, id);

    if (soins.valeur.length > 0) {
      await modifierSoins(tx, id, soins.valeur, today);
    }

    return id;
  });
  rafraichir();

  return { etape: "creee", ficheId };
}

export async function ajouterEcheance(
  _precedent: EtatAjout,
  formulaire: FormData,
): Promise<EtatAjout> {
  const saisie = lire(echeanceSaisie, champs(formulaire));

  if (!saisie.ok) {
    return { etape: "saisie", erreurs: saisie.erreurs };
  }

  const passes = rappelsDejaPasses(saisie.valeur, aujourdhuiAParis());

  if (passes.length > 0) {
    return {
      etape: "saisie",
      erreurs: Object.fromEntries(
        passes.map(rang => [`rappels.${rang}`, RAPPEL_PASSE]),
      ),
    };
  }

  if (demoEnabled()) {
    redirect("/a-venir");
  }

  await enMonNom(async tx =>
    creerEcheance(
      tx,
      nouvelleEcheance({
        ...saisie.valeur,
        categorie: await categorie(tx, saisie.valeur.categorie),
      }),
    ),
  );
  rafraichir();
  redirect("/a-venir");
}

/**
 * A maintenance item to follow, from Ajouter or a fiche's log (decision of
 * 12/12/2026). Then opens the fiche.
 */
export async function ajouterEntretien(
  _precedent: EtatAjout,
  formulaire: FormData,
): Promise<EtatAjout> {
  const saisie = lire(entretienSaisie, champs(formulaire));

  if (!saisie.ok) {
    return { etape: "saisie", erreurs: saisie.erreurs };
  }

  const s = saisie.valeur;

  if (!entretienValide(s, aujourdhuiAParis())) {
    return {
      etape: "saisie",
      erreurs: { le: "La date ne peut pas être dans le futur." },
    };
  }

  if (demoEnabled()) {
    redirect("/a-venir");
  }

  const ajoute = await enMonNom(tx => suivreEntretien(tx, s));

  if (ajoute === null) {
    return {
      etape: "saisie",
      erreurs: { ficheId: "Choisis un véhicule ou un équipement." },
    };
  }

  rafraichir();
  revalidatePath(`/fiches/${s.ficheId}`);
  redirect(`/fiches/${s.ficheId}`);
}
