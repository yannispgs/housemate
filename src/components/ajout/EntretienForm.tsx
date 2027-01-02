"use client";

/**
 * Add maintenance to follow (SPEC § 5.3, decision of 12/12/2026): what is
 * replaced on a vehicle or an equipment, every so many kilometres and/or
 * months, and its last replacement if it is known. Drawn with the owner on
 * 12/12/2026.
 */
import { useState } from "react";
import { forgetDrafts } from "@/hooks/use-form-draft";
import { CHAMPS_ENTRETIEN } from "@/lib/ui/champs-ajout";
import { ajouterEntretien } from "../../../app/_actions/ajout";
import { Brouillon, type Reprise } from "../forms/Brouillon";
import { BOUTON, CHAMP, Champ, DATE, LISTE, NOMBRE } from "../forms/Champ";
import { ErreurFormulaire } from "../forms/ErreurFormulaire";
import { useAjout } from "../forms/envoi";
import { useJourCourant } from "../forms/jour";

/** A fiche that can have maintenance. */
export interface FicheEntretenue {
  readonly id: string;
  readonly titre: string;
  /** A vehicle counts in kilometres; an equipment, by time only. */
  readonly vehicule: boolean;
}

interface Props {
  /** The household's vehicles and equipments. */
  readonly fiches: readonly FicheEntretenue[];
  /** The fiche chosen in advance, from its log. */
  readonly ficheId?: string;
  readonly aujourdhui: string;
}

/**
 * The form of maintenance to follow. The kilometres only appear for a vehicle.
 */
export function EntretienForm(props: Props) {
  return (
    // One draft per starting point: from a log, or from « Ajouter ».
    <Brouillon
      formulaire={`ajout.entretien.${props.ficheId || "libre"}`}
      champs={CHAMPS_ENTRETIEN}
    >
      {reprise => <Formulaire {...props} {...reprise} />}
    </Brouillon>
  );
}

function Formulaire({
  fiches,
  ficheId = "",
  aujourdhui: rendu,
  valeurs,
  enregistre,
}: Props & Reprise) {
  const { erreurs, enCours, envoyer } = useAjout(ajouterEntretien, () => {
    enregistre();
    // The « Rappel / Entretien » toggle is done with too.
    forgetDrafts("ajout.sorte.");
  });
  const aujourdhui = useJourCourant(rendu);
  // Coming from a fiche missing from the list, nothing is chosen in advance:
  // the maintenance would silently go to another vehicle.
  const [choisie, setChoisie] = useState(
    valeurs.ficheId ?? (ficheId === "" ? (fiches[0]?.id ?? "") : ficheId),
  );
  const connue = fiches.find(f => f.id === choisie);

  if (fiches.length === 0) {
    return (
      <p className="m-0 text-[14.5px] leading-normal text-ink-secondary">
        Aucun véhicule ni équipement pour l'instant : crée d'abord sa fiche,
        puis ajoute ses entretiens.
      </p>
    );
  }

  return (
    <form onSubmit={envoyer} className="flex flex-col gap-4">
      <Champ libelle="Véhicule ou équipement" erreur={erreurs.ficheId}>
        <select
          name="ficheId"
          value={connue === undefined ? "" : choisie}
          onChange={e => setChoisie(e.target.value)}
          className={LISTE}
        >
          {connue === undefined && (
            <option value="" disabled>
              Choisis…
            </option>
          )}
          {fiches.map(fiche => (
            <option key={fiche.id} value={fiche.id}>
              {fiche.titre}
            </option>
          ))}
        </select>
      </Champ>
      <Champ libelle="Quoi" erreur={erreurs.intitule}>
        <input
          name="intitule"
          defaultValue={valeurs.intitule}
          className={CHAMP}
          required
          maxLength={120}
          placeholder="Vidange, courroie, pneus…"
        />
      </Champ>
      {connue?.vehicule !== false && (
        <Champ libelle="À remplacer tous les" erreur={erreurs.dureeKm}>
          <span className="flex items-center gap-2.5">
            <input
              name="dureeKm"
              type="number"
              inputMode="numeric"
              min={1}
              defaultValue={valeurs.dureeKm}
              className={`${NOMBRE} w-28`}
              aria-label="Kilomètres"
            />
            <span className="text-[15px] text-ink">km</span>
          </span>
        </Champ>
      )}
      <Champ
        libelle={
          connue?.vehicule === false ? "À remplacer tous les" : "Ou tous les"
        }
        aide={
          connue?.vehicule === false
            ? undefined
            : "L'un des deux suffit. Avec les deux, c'est le premier atteint qui compte."
        }
        erreur={
          erreurs.dureeNombre ??
          erreurs.dureeUnite ??
          // Without kilometres, the « neither one » error shows here.
          (connue?.vehicule === false ? erreurs.dureeKm : undefined)
        }
      >
        <span className="flex gap-2.5">
          <input
            name="dureeNombre"
            type="number"
            inputMode="numeric"
            min={1}
            defaultValue={valeurs.dureeNombre}
            className={NOMBRE}
            aria-label="Nombre"
          />
          <select
            name="dureeUnite"
            defaultValue={valeurs.dureeUnite ?? "year"}
            className={`${LISTE} flex-1`}
            aria-label="Unité"
          >
            <option value="month">mois</option>
            <option value="year">ans</option>
          </select>
        </span>
      </Champ>
      <Champ
        libelle="Dernier remplacement"
        aide="Inconnu ? Laisse vide : le prochain s'annoncera dès le premier noté."
        erreur={erreurs.le}
      >
        <input
          name="le"
          type="date"
          max={aujourdhui}
          defaultValue={valeurs.le}
          className={DATE}
        />
      </Champ>
      {connue?.vehicule !== false && (
        <Champ
          libelle="Au compteur (facultatif)"
          aide="Sans lui, la date du prochain se calcule au temps seul."
          erreur={erreurs.compteur}
        >
          <span className="flex items-center gap-2.5">
            <input
              name="compteur"
              type="number"
              inputMode="numeric"
              min={0}
              defaultValue={valeurs.compteur}
              className={`${NOMBRE} w-28`}
              aria-label="Compteur"
            />
            <span className="text-[15px] text-ink">km</span>
          </span>
        </Champ>
      )}
      <Champ
        libelle="Tenue"
        aide="Ferme : à faire à temps, l'app insiste. Souple : pour mémoire."
        erreur={erreurs.tenue}
      >
        <select
          name="tenue"
          defaultValue={valeurs.tenue ?? ""}
          className={LISTE}
        >
          <option value="">Comme la fiche</option>
          <option value="souple">Souple</option>
          <option value="ferme">Ferme</option>
        </select>
      </Champ>
      <ErreurFormulaire erreur={erreurs.formulaire} />
      <button type="submit" className={BOUTON} disabled={enCours}>
        Ajouter
      </button>
    </form>
  );
}
