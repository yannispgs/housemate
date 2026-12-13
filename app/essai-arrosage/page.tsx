"use client";

/**
 * ⚠️ MAQUETTE — page d'essai, sans enregistrement, jamais fusionnée.
 * Les sections « Arrosage » et « Emplacement » d'une fiche plante. Le
 * sélecteur du haut n'existe que dans la maquette : il change de plante
 * d'exemple, comme si on ouvrait une autre fiche.
 */
import { useState } from "react";
import { Screen } from "@/components/Screen";
import { Arrosage, type PeriodeArrosage } from "./_components/Arrosage";
import { Emplacement, type Froid, type Lieu } from "./_components/Emplacement";

const fois = (n: number, l: Lieu): Lieu[] => Array.from({ length: n }, () => l);

interface Exemple {
  readonly nom: string;
  readonly arrosage: readonly PeriodeArrosage[];
  readonly mois: readonly Lieu[];
  readonly froid: Froid;
  readonly seuil: number | null;
}

const EXEMPLES: readonly Exemple[] = [
  {
    nom: "Le citronnier",
    arrosage: [
      { id: 1, du: 4, au: 8, nombre: 3, unite: "jour", volume: "copieux" },
      { id: 2, du: 9, au: 3, nombre: 3, unite: "semaine", volume: "leger" },
    ],
    mois: [
      ...fois(4, "Véranda"),
      ...fois(6, "Extérieur"),
      ...fois(2, "Véranda"),
    ],
    froid: "veranda",
    seuil: -2,
  },
  {
    nom: "L'olivier",
    arrosage: [
      { id: 1, du: 5, au: 7, nombre: 2, unite: "semaine", volume: "copieux" },
    ],
    mois: fois(12, "Extérieur"),
    froid: "veranda",
    seuil: -8,
  },
  {
    nom: "Le ficus",
    arrosage: [
      { id: 1, du: 3, au: 8, nombre: 1, unite: "semaine", volume: "copieux" },
      { id: 2, du: 9, au: 2, nombre: 2, unite: "semaine", volume: "leger" },
    ],
    mois: fois(12, "Intérieur chauffé"),
    froid: "rester",
    seuil: null,
  },
];

export default function Page() {
  const [choix, setChoix] = useState(0);
  const exemple = EXEMPLES[choix] as Exemple;

  return (
    <Screen title={exemple.nom}>
      <fieldset className="m-0 flex flex-col gap-2 rounded-[18px] border border-dashed border-baseline p-3">
        <legend className="px-1 text-[12.5px] text-ink-muted">
          Maquette seulement : autre plante d'exemple
        </legend>
        <span className="flex gap-1">
          {EXEMPLES.map((e, i) => (
            <button
              key={e.nom}
              type="button"
              aria-pressed={i === choix}
              onClick={() => setChoix(i)}
              className="min-h-11 flex-1 cursor-pointer rounded-full border text-[13.5px]"
              style={{
                background: i === choix ? "var(--brand-strong)" : "transparent",
                borderColor:
                  i === choix ? "var(--brand-strong)" : "var(--baseline)",
                color: i === choix ? "white" : "var(--ink-secondary)",
              }}
            >
              {e.nom.replace(/^(Le |L')/, "")}
            </button>
          ))}
        </span>
      </fieldset>
      <Arrosage key={`a${choix}`} initiales={exemple.arrosage} />
      <Emplacement
        key={`e${choix}`}
        nom={exemple.nom}
        initial={exemple.mois}
        froidInitial={exemple.froid}
        seuil={exemple.seuil}
      />
    </Screen>
  );
}
