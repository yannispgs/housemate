"use client";

/**
 * Choose the category — a theme (SPEC § 5.4) — in the household's list, or
 * create a new one: the list grows with use. ⚠️ Provisional: not yet drawn in
 * Claude Design.
 */
import { useState } from "react";
import { CHAMP, Champ, LISTE } from "./Champ";

const NOUVELLE = "__nouvelle__";

export function ChoixCategorie({
  categories,
  initiale = null,
  saisie,
  erreur,
}: Readonly<{
  categories: readonly string[];
  /** That of the fiche being edited; `null` for « Aucune ». */
  initiale?: string | null;
  /** What had been typed, taken back from a draft. */
  saisie?: string;
  erreur?: string;
}>) {
  // A category written otherwise than in the list (« cuisine ») stays chosen
  // as it is.
  const proposees =
    initiale === null || categories.includes(initiale)
      ? categories
      : [initiale, ...categories];
  // A name taken back that is not offered was typed as a new category.
  const inedite =
    saisie !== undefined && saisie !== "" && !proposees.includes(saisie);
  const [choix, setChoix] = useState(
    inedite ? NOUVELLE : (saisie ?? initiale ?? ""),
  );
  const nouvelle = choix === NOUVELLE;

  return (
    <Champ
      libelle="Catégorie"
      aide="Un thème : Cuisine, Bricolage, Santé… pas une pièce."
      erreur={erreur}
    >
      <select
        // The text field carries the value when a category is being created.
        name={nouvelle ? undefined : "categorie"}
        value={choix}
        onChange={event => setChoix(event.target.value)}
        className={LISTE}
      >
        <option value="">Aucune</option>
        {proposees.map(categorie => (
          <option key={categorie} value={categorie}>
            {categorie}
          </option>
        ))}
        <option value={NOUVELLE}>Nouvelle catégorie…</option>
      </select>
      {nouvelle && (
        <input
          name="categorie"
          defaultValue={inedite ? saisie : undefined}
          className={CHAMP}
          maxLength={120}
          placeholder="Nom de la catégorie"
          aria-label="Nouvelle catégorie"
          required
        />
      )}
    </Champ>
  );
}
