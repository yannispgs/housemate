"use client";

/** Attach a file to an existing fiche. ⚠️ Provisional. */
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { z } from "zod";
import { useFormDraft } from "@/hooks/use-form-draft";
import type { DraftFields } from "@/lib/ui/form-draft";
import { COCHE, champSaisi } from "@/lib/ui/saisie-formulaire";
import { FichierARechoisir } from "../forms/Brouillon";
import { BOUTON_SECONDAIRE, CHAMP, Champ } from "../forms/Champ";
import { envoyerPieceJointe } from "../forms/fichier";
import { SaisieReprise } from "../SaisieReprise";

/** The name, and whether a file was chosen: the file itself is never kept. */
const CHAMPS_PIECE: DraftFields<{ nom: string; fichier: string }> = {
  nom: { label: "Nom", schema: z.string() },
  fichier: { label: "Fichier", schema: z.string() },
};

export function AjouterPiece({ ficheId }: Readonly<{ ficheId: string }>) {
  const fichier = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [nom, setNom] = useState("Facture");
  const [choisi, setChoisi] = useState(false);
  // A file chosen before a reload is not there any more.
  const [aRechoisir, setARechoisir] = useState(false);
  const [etat, setEtat] = useState<
    | { statut: "repos" }
    | { statut: "envoi" }
    | { statut: "erreur"; message: string }
  >({ statut: "repos" });
  const draft = useFormDraft({
    form: `piece.${ficheId}`,
    fields: CHAMPS_PIECE,
    value: { nom, fichier: choisi || aRechoisir ? COCHE : "" },
    onResume: repris => {
      setNom(repris.nom);
      setARechoisir(repris.fichier === COCHE);
      setChoisi(false);

      if (fichier.current) {
        fichier.current.value = "";
      }
    },
  });

  const envoyer = async () => {
    const choisi = fichier.current?.files?.[0];

    if (choisi === undefined) {
      setEtat({
        statut: "erreur",
        message: "Choisis d'abord une photo ou un PDF.",
      });
      return;
    }

    setEtat({ statut: "envoi" });
    const erreur = await envoyerPieceJointe(ficheId, choisi, nom).catch(
      () => "L'envoi a échoué.",
    );

    if (erreur === null) {
      setEtat({ statut: "repos" });
      if (fichier.current) {
        fichier.current.value = "";
      }
      setChoisi(false);
      setARechoisir(false);
      draft.saved({ nom, fichier: "" });
      router.refresh();
    } else {
      setEtat({ statut: "erreur", message: erreur });
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <SaisieReprise draft={draft} />
      <Champ libelle="Nom">
        <input
          value={nom}
          onChange={event => setNom(event.target.value)}
          className={CHAMP}
          maxLength={120}
        />
      </Champ>
      <Champ
        libelle="Fichier"
        aide="Une photo ou un PDF, 25 Mo au plus. La photo est réduite et nettoyée de sa position GPS avant l'envoi."
        erreur={etat.statut === "erreur" ? etat.message : undefined}
      >
        <input
          ref={fichier}
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          onChange={event => {
            setChoisi((event.target.files?.length ?? 0) > 0);
            setARechoisir(false);
          }}
          className="text-[14px] text-ink"
        />
        {aRechoisir && <FichierARechoisir />}
      </Champ>
      <button
        type="button"
        onClick={envoyer}
        className={BOUTON_SECONDAIRE}
        disabled={etat.statut === "envoi"}
      >
        {etat.statut === "envoi" ? "Envoi…" : "Joindre"}
      </button>
    </div>
  );
}
