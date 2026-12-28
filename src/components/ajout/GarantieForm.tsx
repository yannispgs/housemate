"use client";

/**
 * Add a warranty: the object's fiche, its end of warranty (derived from the
 * purchase date) and, optional, its invoice. ⚠️ Provisional: not yet drawn in
 * Claude Design.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ajouterGarantie } from "../../../app/_actions/ajout";
import {
  BOUTON,
  CHAMP,
  Champ,
  DATE,
  LISTE,
  Ligne,
  NOMBRE,
} from "../forms/Champ";
import { ChampMarque } from "../forms/ChampMarque";
import { ChoixCategorie } from "../forms/ChoixCategorie";
import { ErreurFormulaire } from "../forms/ErreurFormulaire";
import { useAjout } from "../forms/envoi";
import { envoyerPieceJointe } from "../forms/fichier";
import { useJourCourant } from "../forms/jour";

export function GarantieForm({
  aujourdhui: rendu,
  categories,
  marques,
}: Readonly<{
  aujourdhui: string;
  categories: readonly string[];
  /** The brands the household already entered, offered while typing. */
  marques: readonly string[];
}>) {
  const { etat, erreurs, enCours, envoyer } = useAjout(ajouterGarantie);
  const aujourdhui = useJourCourant(rendu);
  // `null`: untouched, it follows the current day.
  const [achat, setAchat] = useState<string | null>(null);
  const facture = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [envoi, setEnvoi] = useState<
    | { statut: "aucun" }
    | { statut: "en cours" }
    | { statut: "echec"; message: string }
  >({ statut: "aucun" });

  // The warranty created, the invoice is attached, then the fiche opens.
  useEffect(() => {
    if (etat.etape !== "creee") {
      return;
    }

    const fichier = facture.current?.files?.[0];

    if (fichier === undefined) {
      router.push(`/fiches/${etat.ficheId}`);
      return;
    }

    const ficheId = etat.ficheId;
    setEnvoi({ statut: "en cours" });
    void (async () => {
      const erreur = await envoyerPieceJointe(
        ficheId,
        fichier,
        "Facture",
      ).catch(() => "L'envoi de la facture a échoué.");

      if (erreur === null) {
        router.push(`/fiches/${ficheId}`);
      } else {
        setEnvoi({ statut: "echec", message: erreur });
      }
    })();
  }, [etat, router]);

  if (etat.etape === "creee" && envoi.statut === "echec") {
    return (
      <div className="flex flex-col gap-3">
        <p className="m-0 text-[14.5px] text-ink">
          La garantie est enregistrée, mais pas la facture : {envoi.message}
        </p>
        <Link href={`/fiches/${etat.ficheId}`} className="text-ink underline">
          Ouvrir la fiche pour joindre la facture
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={envoyer} className="flex flex-col gap-4">
      <Champ libelle="Objet" erreur={erreurs.titre}>
        <input name="titre" className={CHAMP} required maxLength={120} />
      </Champ>
      <Ligne>
        <ChampMarque marques={marques} erreur={erreurs.marque} />
        <Champ libelle="Modèle" erreur={erreurs.modele}>
          <input name="modele" className={CHAMP} maxLength={120} />
        </Champ>
      </Ligne>
      <ChoixCategorie categories={categories} erreur={erreurs.categorie} />
      <Champ libelle="Date d'achat" erreur={erreurs.dateAchat}>
        <input
          name="dateAchat"
          type="date"
          className={DATE}
          value={achat ?? aujourdhui}
          onChange={event => setAchat(event.target.value)}
          max={aujourdhui}
          required
        />
      </Champ>
      <Champ
        libelle="Durée de garantie"
        aide="2 ans : la garantie légale d'un produit neuf."
        erreur={erreurs.dureeNombre ?? erreurs.dureeUnite}
      >
        <span className="flex gap-2.5">
          <input
            name="dureeNombre"
            type="number"
            inputMode="numeric"
            min={1}
            max={50}
            defaultValue={2}
            className={NOMBRE}
            required
            aria-label="Durée"
          />
          <select
            name="dureeUnite"
            defaultValue="year"
            className={`${LISTE} flex-1`}
            aria-label="Unité"
          >
            <option value="year">ans</option>
            <option value="month">mois</option>
          </select>
        </span>
      </Champ>
      <Champ
        libelle="Facture"
        aide="Une photo ou un PDF, 25 Mo au plus. La photo est réduite et nettoyée de sa position GPS avant l'envoi."
      >
        <input
          ref={facture}
          name="facture-locale"
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          className="text-[14px] text-ink"
        />
      </Champ>

      <ErreurFormulaire erreur={erreurs.formulaire} />
      <button
        type="submit"
        className={BOUTON}
        disabled={enCours || envoi.statut === "en cours"}
      >
        {envoi.statut === "en cours"
          ? "Envoi de la facture…"
          : "Enregistrer la garantie"}
      </button>
    </form>
  );
}
