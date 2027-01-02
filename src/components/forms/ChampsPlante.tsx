"use client";

/**
 * In a pot or in the ground, the location and the tolerated temperatures of a
 * plant (SPEC § 12.2, § 12.4): at creation as on the fiche. The location is
 * chosen in the household's list, or typed (« Autre pièce… »): the list grows
 * with use. The thresholds are set on the frieze (decision of 11/12/2026), with
 * no suggestion from the species (decision of 25/10/2026). ⚠️ Provisional: not
 * yet drawn in Claude Design.
 */
import { useState } from "react";
import { type Plantation, POT_OU_TERRE } from "@/lib/data/plantes";
import { seuilsDe } from "@/lib/ui/frise-seuils";
import {
  ChampsCachesSeuils,
  FriseSeuils,
  TitreTemperatures,
} from "../fiche/FriseSeuils";
import { CHAMP, Champ, LISTE } from "./Champ";

const AUTRE = "__autre__";

/** A threshold as typed; empty for none. */
const degre = (texte: string | undefined) =>
  texte === undefined || texte === "" ? null : Number(texte);

/** What had been typed, taken back from a draft, over what the plant has. */
function reprendre(
  plantation: Plantation,
  saisie: Readonly<Record<string, string>>,
): Plantation {
  if (saisie.seuilDegats === undefined) {
    return plantation;
  }

  return {
    ...plantation,
    seuilDegats: degre(saisie.seuilDegats),
    seuilMort: degre(saisie.seuilMort),
    seuilDegatsChaleur: degre(saisie.seuilDegatsChaleur),
    seuilMortChaleur: degre(saisie.seuilMortChaleur),
  };
}

const VIERGE: Plantation = {
  pot: null,
  emplacement: null,
  seuilDegats: null,
  seuilMort: null,
  seuilDegatsChaleur: null,
  seuilMortChaleur: null,
};

export function ChampsPlante({
  emplacements,
  plantation = VIERGE,
  saisie = {},
  erreurs = {},
}: Readonly<{
  emplacements: readonly string[];
  plantation?: Plantation;
  /** What had been typed, taken back from a draft, by field name. */
  saisie?: Readonly<Record<string, string>>;
  erreurs?: Readonly<Record<string, string>>;
}>) {
  // A location no longer offered (its other plant deleted) stays chosen as
  // long as it is not changed.
  const proposes =
    plantation.emplacement === null ||
    emplacements.includes(plantation.emplacement)
      ? emplacements
      : [...emplacements, plantation.emplacement];
  // A room taken back that is not offered was typed as another one.
  const inedit =
    saisie.emplacement !== undefined &&
    saisie.emplacement !== "" &&
    !proposes.includes(saisie.emplacement);
  const [choix, setChoix] = useState(
    inedit ? AUTRE : (saisie.emplacement ?? plantation.emplacement ?? ""),
  );
  const [seuils, setSeuils] = useState(() =>
    seuilsDe(reprendre(plantation, saisie)),
  );
  const erreurSeuils =
    erreurs.seuilDegats ??
    erreurs.seuilMort ??
    erreurs.seuilDegatsChaleur ??
    erreurs.seuilMortChaleur;
  const autre = choix === AUTRE;

  return (
    <>
      <Champ libelle="Pot ou terre" erreur={erreurs.potOuTerre}>
        <select
          name="potOuTerre"
          defaultValue={saisie.potOuTerre ?? plantation.pot ?? ""}
          className={LISTE}
        >
          <option value="">Non renseigné</option>
          {POT_OU_TERRE.map(valeur => (
            <option key={valeur} value={valeur}>
              {valeur}
            </option>
          ))}
        </select>
      </Champ>
      <Champ libelle="Emplacement" erreur={erreurs.emplacement}>
        <select
          // The text field carries the value when another room is typed.
          name={autre ? undefined : "emplacement"}
          value={choix}
          onChange={event => setChoix(event.target.value)}
          className={LISTE}
        >
          <option value="">Non renseigné</option>
          {proposes.map(emplacement => (
            <option key={emplacement} value={emplacement}>
              {emplacement}
            </option>
          ))}
          <option value={AUTRE}>Autre pièce…</option>
        </select>
        {autre && (
          <input
            name="emplacement"
            defaultValue={inedit ? saisie.emplacement : undefined}
            className={CHAMP}
            maxLength={120}
            placeholder="Salon, chambre…"
            aria-label="Autre pièce"
            required
          />
        )}
      </Champ>
      <div className="flex flex-col gap-2">
        <TitreTemperatures />
        <FriseSeuils seuils={seuils} onChange={setSeuils} />
        <ChampsCachesSeuils seuils={seuils} />
        {erreurSeuils && (
          <span role="alert" className="text-[13px] text-ink-critical">
            {erreurSeuils}
          </span>
        )}
      </div>
    </>
  );
}
