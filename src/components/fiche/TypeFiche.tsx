"use client";

/**
 * A fiche's subtitle — its type, its category — and the pencil that changes
 * them (household decision of 09/12/2026). Before saving, the window announces
 * what the old type stops. What is chosen is kept on the phone until saved or
 * cancelled. ⚠️ Provisional: not yet drawn in Claude Design.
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
import { CHAMPS_TYPE } from "@/lib/ui/champs-fiche";
import { tenterMessage } from "@/lib/ui/envoi";
import { reclasser } from "../../../app/_actions/fiche";
import { Brouillon, type Reprise } from "../forms/Brouillon";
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
  transition: [enCours, demarrer],
  fermer,
  valeurs,
  enregistre,
}: Readonly<
  {
    ficheId: string;
    nature: Nature;
    categorie: string | null;
    categories: readonly string[];
    consequences: Readonly<Record<Nature, readonly string[]>>;
    /** Held by the modal, which does not close while sending. */
    transition: readonly [boolean, TransitionStartFunction];
    fermer: () => void;
  } & Reprise
>) {
  const [choix, setChoix] = useState<Nature>(
    (valeurs.nature ?? nature) as Nature,
  );
  const [erreur, setErreur] = useState<string | null>(null);
  const router = useRouter();
  const annonce = consequences[choix];

  const enregistrer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const saisie = new FormData(event.currentTarget).get("categorie");
    const choisie = typeof saisie === "string" ? saisie : "";

    demarrer(async () => {
      const probleme = await tenterMessage(() =>
        reclasser(ficheId, {
          nature: choix,
          categorie: choisie,
        }),
      );

      if (probleme === null) {
        enregistre();
        fermer();
        router.refresh();
      } else {
        setErreur(probleme);
      }
    });
  };

  return (
    <form onSubmit={enregistrer} className="flex flex-col gap-3">
      <Champ libelle="Type">
        <select
          name="nature"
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
      <ChoixCategorie
        categories={categories}
        initiale={categorie}
        saisie={valeurs.categorie}
      />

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
          onClick={() => {
            enregistre();
            fermer();
          }}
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
  /** What follows in the subtitle: a plant's labels. */
  details: readonly string[];
  categories: readonly string[];
  /** For each possible type, what changing to it would stop. */
  consequences: Readonly<Record<Nature, readonly string[]>>;
}>) {
  const [ouvert, setOuvert] = useState(false);
  const transition = useTransition();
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
      {/* Out of the subtitle: a <p> does not accept a <dialog>. */}
      {ouvert &&
        createPortal(
          <Modale
            titre="Type et catégorie"
            fermerEnDehors={false}
            retenue={transition[0]}
            onClose={() => setOuvert(false)}
            className="w-[min(100%-32px,460px)]"
          >
            {fermer => (
              <div className="flex max-h-[85dvh] flex-col gap-3 overflow-y-auto rounded-[18px] bg-surface p-[18px]">
                <h2 className="m-0 font-display text-[18px] text-ink">
                  Type et catégorie
                </h2>
                <Brouillon formulaire={`type.${ficheId}`} champs={CHAMPS_TYPE}>
                  {reprise => (
                    <Formulaire
                      ficheId={ficheId}
                      nature={nature}
                      categorie={categorie}
                      categories={categories}
                      consequences={consequences}
                      transition={transition}
                      fermer={fermer}
                      {...reprise}
                    />
                  )}
                </Brouillon>
              </div>
            )}
          </Modale>,
          document.body,
        )}
    </span>
  );
}
