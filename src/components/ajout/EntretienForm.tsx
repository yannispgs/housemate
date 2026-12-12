"use client";

/**
 * Ajouter un entretien à suivre (SPEC § 5.3, décision du 12/12/2026) : ce
 * qui se remplace sur un véhicule ou un équipement, tous les tant de
 * kilomètres et/ou tous les tant de mois, et son dernier remplacement s'il
 * est connu. Dessiné avec le propriétaire le 12/12/2026.
 */
import { useActionState, useState } from "react";
import { ETAT_AJOUT } from "@/lib/data/ajout-etat";
import { ajouterEntretien } from "../../../app/_actions/ajout";
import { BOUTON, CHAMP, Champ, DATE, LISTE, NOMBRE } from "../forms/Champ";
import { useEnvoi } from "../forms/envoi";

/** Une fiche qui peut avoir un entretien. */
export interface FicheEntretenue {
  readonly id: string;
  readonly titre: string;
  /** Un véhicule compte en kilomètres ; un équipement, au temps seul. */
  readonly vehicule: boolean;
}

/**
 * Le formulaire d'un entretien à suivre. Les kilomètres n'apparaissent que
 * pour un véhicule.
 */
export function EntretienForm({
  fiches,
  ficheId = "",
  aujourdhui,
}: Readonly<{
  /** Les véhicules et équipements du foyer. */
  fiches: readonly FicheEntretenue[];
  /** La fiche choisie d'avance, depuis son carnet. */
  ficheId?: string;
  aujourdhui: string;
}>) {
  const [etat, agir, enCours] = useActionState(ajouterEntretien, ETAT_AJOUT);
  const erreurs = etat.etape === "saisie" ? (etat.erreurs ?? {}) : {};
  const envoyer = useEnvoi(agir);
  // Venue d'une fiche absente de la liste, rien n'est choisi d'avance :
  // l'entretien n'irait pas en silence sur un autre véhicule.
  const [choisie, setChoisie] = useState(
    ficheId === "" ? (fiches[0]?.id ?? "") : ficheId,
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
          // Sans kilomètres, le « ni l'un ni l'autre » s'affiche ici.
          (connue?.vehicule === false ? erreurs.dureeKm : undefined)
        }
      >
        <span className="flex gap-2.5">
          <input
            name="dureeNombre"
            type="number"
            inputMode="numeric"
            min={1}
            className={NOMBRE}
            aria-label="Nombre"
          />
          <select
            name="dureeUnite"
            defaultValue="year"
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
        <input name="le" type="date" max={aujourdhui} className={DATE} />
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
        <select name="tenue" defaultValue="" className={LISTE}>
          <option value="">Comme la fiche</option>
          <option value="souple">Souple</option>
          <option value="ferme">Ferme</option>
        </select>
      </Champ>
      <button type="submit" className={BOUTON} disabled={enCours}>
        Ajouter
      </button>
    </form>
  );
}
