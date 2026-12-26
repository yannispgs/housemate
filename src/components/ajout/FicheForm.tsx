"use client";

/** Add a blank fiche. ⚠️ Provisional: not yet drawn. */
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { ETAT_AJOUT } from "@/lib/data/ajout-etat";
import { NATURE_LABELS, NATURES, type Nature } from "@/lib/data/views";
import { ajouterFiche } from "../../../app/_actions/ajout";
import { BOUTON, CHAMP, Champ, LIBELLE, LISTE } from "../forms/Champ";
import { ChampsInfos } from "../forms/ChampsInfos";
import { ChampsPlante } from "../forms/ChampsPlante";
import { ChampsSoins } from "../forms/ChampsSoins";
import { ChoixCategorie } from "../forms/ChoixCategorie";
import { useEnvoi } from "../forms/envoi";

export function FicheForm({
  categories,
  emplacements,
  marques,
  aujourdhui,
}: Readonly<{
  categories: readonly string[];
  emplacements: readonly string[];
  marques: readonly string[];
  /** YYYY-MM-DD, in Paris. */
  aujourdhui: string;
}>) {
  const [etat, agir, enCours] = useActionState(ajouterFiche, ETAT_AJOUT);
  const envoyer = useEnvoi(agir);
  const [nature, setNature] = useState<Nature>("equipement");
  // A pet's species decides the care offered to it, live.
  const [espece, setEspece] = useState("");
  const router = useRouter();
  const erreurs = etat.etape === "saisie" ? (etat.erreurs ?? {}) : {};

  useEffect(() => {
    if (etat.etape === "creee") {
      router.push(`/fiches/${etat.ficheId}`);
    }
  }, [etat, router]);

  return (
    <form onSubmit={envoyer} className="flex flex-col gap-4">
      <Champ libelle="Nature" erreur={erreurs.nature}>
        <select
          name="nature"
          value={nature}
          onChange={event => {
            setNature(event.target.value as Nature);
            setEspece("");
          }}
          className={LISTE}
        >
          {NATURES.map(nature => (
            <option key={nature} value={nature}>
              {NATURE_LABELS[nature]}
            </option>
          ))}
        </select>
      </Champ>
      <Champ libelle="Nom" erreur={erreurs.titre}>
        <input name="titre" className={CHAMP} required maxLength={120} />
      </Champ>
      <ChoixCategorie categories={categories} erreur={erreurs.categorie} />
      {nature === "plante" && (
        <ChampsPlante emplacements={emplacements} erreurs={erreurs} />
      )}
      <ChampsInfos
        nature={nature}
        erreurs={erreurs}
        marques={marques}
        surChoix={(cle, valeur) => {
          if (cle === "espece") {
            setEspece(valeur);
          }
        }}
      />
      {nature === "animal" && (
        <div className="flex flex-col gap-2.5">
          <span className={LIBELLE}>Soins réguliers</span>
          <ChampsSoins
            key={espece}
            espece={espece}
            aujourdhui={aujourdhui}
            erreurs={erreurs}
          />
        </div>
      )}
      <button type="submit" className={BOUTON} disabled={enCours}>
        Créer la fiche
      </button>
    </form>
  );
}
