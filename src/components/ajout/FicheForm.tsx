"use client";

/** Add a blank fiche. ⚠️ Provisional: not yet drawn. */
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { NATURE_LABELS, NATURES, type Nature } from "@/lib/data/views";
import { CHAMPS_FICHE } from "@/lib/ui/champs-ajout";
import { ajouterFiche } from "../../../app/_actions/ajout";
import { Brouillon, type Reprise } from "../forms/Brouillon";
import { BOUTON, CHAMP, Champ, LIBELLE, LISTE } from "../forms/Champ";
import { ChampsInfos } from "../forms/ChampsInfos";
import { ChampsPlante } from "../forms/ChampsPlante";
import { ChampsSoins } from "../forms/ChampsSoins";
import { ChoixCategorie } from "../forms/ChoixCategorie";
import { ErreurFormulaire } from "../forms/ErreurFormulaire";
import { useAjout } from "../forms/envoi";

interface Props {
  readonly categories: readonly string[];
  readonly emplacements: readonly string[];
  readonly marques: readonly string[];
}

export function FicheForm(props: Props) {
  return (
    <Brouillon formulaire="ajout.fiche" champs={CHAMPS_FICHE}>
      {reprise => <Formulaire {...props} {...reprise} />}
    </Brouillon>
  );
}

function Formulaire({
  categories,
  emplacements,
  marques,
  valeurs,
  enregistre,
}: Props & Reprise) {
  const { etat, erreurs, enCours, envoyer } = useAjout(
    ajouterFiche,
    enregistre,
  );
  const repriseNature = (valeurs.nature ?? "equipement") as Nature;
  const [nature, setNature] = useState(repriseNature);
  // A pet's species decides the care offered to it, live.
  const [espece, setEspece] = useState(valeurs.espece ?? "");
  const router = useRouter();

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
        <input
          name="titre"
          defaultValue={valeurs.titre}
          className={CHAMP}
          required
          maxLength={120}
        />
      </Champ>
      <ChoixCategorie
        categories={categories}
        saisie={valeurs.categorie}
        erreur={erreurs.categorie}
      />
      {nature === "plante" && (
        <ChampsPlante
          emplacements={emplacements}
          saisie={valeurs}
          erreurs={erreurs}
        />
      )}
      <ChampsInfos
        nature={nature}
        // A name shared by two natures keeps what was typed for the one taken
        // back only.
        valeurs={nature === repriseNature ? valeurs : undefined}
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
            valeurs={espece === valeurs.espece ? valeurs : undefined}
            erreurs={erreurs}
          />
        </div>
      )}
      <ErreurFormulaire erreur={erreurs.formulaire} />
      <button type="submit" className={BOUTON} disabled={enCours}>
        Créer la fiche
      </button>
    </form>
  );
}
