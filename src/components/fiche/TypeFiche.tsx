"use client";

/**
 * Le sous-titre d'une fiche — son type, sa catégorie — et le crayon qui les
 * change (décision du foyer du 09/12/2026). Avant d'enregistrer, la fenêtre
 * annonce ce que l'ancien type arrête. ⚠️ Provisoire : pas encore dessiné
 * dans Claude Design.
 */
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type TransitionStartFunction,
  useState,
  useTransition,
} from "react";
import { createPortal } from "react-dom";
import type { Nature } from "@/lib/data/views";
import { NATURE_LABELS, NATURES } from "@/lib/data/views";
import { reclasser } from "../../../app/_actions/fiche";
import { BOUTON, BOUTON_SECONDAIRE, Champ, LISTE } from "../forms/Champ";
import { ChoixCategorie } from "../forms/ChoixCategorie";
import { PencilIcon } from "../icons";
import { Modale } from "../Modale";
import { ICONE } from "./TitreFiche";

function Formulaire({
  ficheId,
  nature,
  categorie,
  categories,
  consequences,
  envoi: [enCours, demarrer],
  fermer,
}: Readonly<{
  ficheId: string;
  nature: Nature;
  categorie: string | null;
  categories: readonly string[];
  consequences: Readonly<Record<Nature, readonly string[]>>;
  /** Tenu par la modale, qui ne se referme pas pendant l'envoi. */
  envoi: readonly [boolean, TransitionStartFunction];
  fermer: () => void;
}>) {
  const [choix, setChoix] = useState<Nature>(nature);
  const [erreur, setErreur] = useState<string | null>(null);
  const router = useRouter();
  const annonce = consequences[choix];

  const enregistrer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const saisie = new FormData(event.currentTarget).get("categorie");
    const choisie = typeof saisie === "string" ? saisie : "";

    demarrer(async () => {
      let probleme: string | null;

      try {
        probleme = await reclasser(ficheId, {
          nature: choix,
          categorie: choisie,
        });
      } catch {
        probleme = "Pas de réseau, ou le serveur ne répond pas. Réessaie.";
      }

      if (probleme === null) {
        fermer();
        router.refresh();
      } else {
        setErreur(probleme);
      }
    });
  };

  return (
    <form
      onSubmit={enregistrer}
      className="flex max-h-[85dvh] flex-col gap-3 overflow-y-auto rounded-[18px] bg-surface p-[18px]"
    >
      <h2 className="m-0 font-display text-[18px] text-ink">
        Type et catégorie
      </h2>
      <Champ libelle="Type">
        <select
          value={choix}
          onChange={event => setChoix(event.target.value as Nature)}
          className={LISTE}
        >
          {NATURES.map(n => (
            <option key={n} value={n}>
              {NATURE_LABELS[n]}
            </option>
          ))}
        </select>
      </Champ>
      <ChoixCategorie categories={categories} initiale={categorie} />

      {annonce.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-xl bg-grid p-3">
          <span className="text-[13.5px] font-semibold text-ink">
            En passant à « {NATURE_LABELS[choix]} » :
          </span>
          <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-[13.5px] leading-normal text-ink-secondary">
            {annonce.map(phrase => (
              <li key={phrase}>{phrase}</li>
            ))}
          </ul>
        </div>
      )}

      {erreur && (
        <span role="alert" className="text-[13px] text-ink-critical">
          {erreur}
        </span>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={fermer}
          className={BOUTON_SECONDAIRE}
          disabled={enCours}
        >
          Annuler
        </button>
        <button type="submit" className={BOUTON} disabled={enCours}>
          Enregistrer
        </button>
      </div>
    </form>
  );
}

export function TypeFiche({
  ficheId,
  modifiable,
  nature,
  categorie,
  details,
  categories,
  consequences,
}: Readonly<{
  ficheId: string;
  modifiable: boolean;
  nature: Nature;
  categorie: string | null;
  /** Ce qui suit dans le sous-titre : les labels d'une plante. */
  details: readonly string[];
  categories: readonly string[];
  /** Pour chaque type possible, ce que le passer à lui arrêterait. */
  consequences: Readonly<Record<Nature, readonly string[]>>;
}>) {
  const [ouvert, setOuvert] = useState(false);
  const envoi = useTransition();
  const texte = [NATURE_LABELS[nature], categorie, ...details]
    .filter(Boolean)
    .join(" · ");

  if (!modifiable) {
    return texte;
  }

  return (
    <span className="inline-flex items-center gap-1">
      {texte}
      <button
        type="button"
        aria-label="Changer le type ou la catégorie"
        className={`${ICONE} -my-2`}
        onClick={() => setOuvert(true)}
      >
        <PencilIcon size={16} />
      </button>
      {/* Hors du sous-titre : un <p> n'accepte pas de <dialog>. */}
      {ouvert &&
        createPortal(
          <Modale
            titre="Type et catégorie"
            fermerEnDehors={false}
            retenue={envoi[0]}
            onClose={() => setOuvert(false)}
            className="w-[min(100%-32px,460px)]"
          >
            {fermer => (
              <Formulaire
                ficheId={ficheId}
                nature={nature}
                categorie={categorie}
                categories={categories}
                consequences={consequences}
                envoi={envoi}
                fermer={fermer}
              />
            )}
          </Modale>,
          document.body,
        )}
    </span>
  );
}
