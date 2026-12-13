"use client";

/**
 * ⚠️ MAQUETTE — l'emplacement préféré d'une plante au fil de l'année
 * (demande du 13/12/2026) : un lieu par mois, et ce qu'on fait par grand
 * froid. Trois plantes d'exemple, une par cas cité par le foyer.
 */
import { useState } from "react";
import { Champ, LISTE } from "@/components/forms/Champ";
import { Panel, SectionLabel } from "@/components/Screen";

const MOIS = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];
const INITIALES = "JFMAMJJASOND".split("");
const LIEUX = ["Extérieur", "Véranda", "Intérieur chauffé"] as const;

type Lieu = (typeof LIEUX)[number];
type Froid = "rester" | "veranda" | "interieur";

interface Exemple {
  readonly nom: string;
  readonly mois: readonly Lieu[];
  readonly froid: Froid;
  readonly seuil: number | null;
}

const ex = (n: number, l: Lieu): Lieu[] => Array.from({ length: n }, () => l);

const EXEMPLES: readonly Exemple[] = [
  {
    nom: "Le citronnier",
    mois: [...ex(4, "Véranda"), ...ex(6, "Extérieur"), ...ex(2, "Véranda")],
    froid: "veranda",
    seuil: -2,
  },
  {
    nom: "L'olivier",
    mois: ex(12, "Extérieur"),
    froid: "veranda",
    seuil: -8,
  },
  {
    nom: "Le ficus",
    mois: ex(12, "Intérieur chauffé"),
    froid: "rester",
    seuil: null,
  },
];

const capitale = (s: string) => s.replace(/^./, c => c.toUpperCase());

/** Les plages consécutives d'un même lieu, en tenant compte du passage d'année. */
function plages(mois: readonly Lieu[]) {
  const debut = mois.findIndex((l, m) => l !== mois[(m + 11) % 12]);

  if (debut === -1) {
    return [{ du: 0, au: 11, lieu: mois[0] as Lieu, annee: true }];
  }

  const resultat: { du: number; au: number; lieu: Lieu; annee: boolean }[] = [];

  for (let i = 0; i < 12; i++) {
    const m = (debut + i) % 12;
    const lieu = mois[m] as Lieu;
    const derniere = resultat.at(-1);

    if (derniere?.lieu === lieu) {
      derniere.au = m;
    } else {
      resultat.push({ du: m, au: m, lieu, annee: false });
    }
  }

  return resultat;
}

const FROID: Record<Froid, string> = {
  rester: "Reste sur place",
  veranda: "Rentrer en véranda",
  interieur: "Rentrer à l'intérieur chauffé",
};

export function Emplacement() {
  const [choix, setChoix] = useState(0);
  const exemple = EXEMPLES[choix] as Exemple;
  const [mois, setMois] = useState<readonly Lieu[]>(exemple.mois);
  const [froid, setFroid] = useState<Froid>(exemple.froid);
  const [du, setDu] = useState(10);
  const [au, setAu] = useState(3);
  const [lieu, setLieu] = useState<Lieu>("Véranda");
  const dehors = mois.some(l => l === "Extérieur");
  const liste = plages(mois);
  const changements = liste.length > 1 ? liste : [];

  return (
    <>
      <span className="flex gap-1">
        {EXEMPLES.map((e, i) => (
          <button
            key={e.nom}
            type="button"
            aria-pressed={i === choix}
            onClick={() => {
              setChoix(i);
              setMois(e.mois);
              setFroid(e.froid);
            }}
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
      <Panel className="gap-4 p-[18px]">
        <SectionLabel>Emplacement au fil de l'année</SectionLabel>
        <div aria-hidden="true" className="flex flex-col gap-1.5">
          {LIEUX.map(l => (
            <div key={l} className="flex items-center gap-2">
              <span className="w-20 flex-none text-[12.5px] leading-tight text-ink-secondary">
                {l}
              </span>
              <span className="grid flex-1 grid-cols-12 gap-[2px]">
                {MOIS.map((m, i) => (
                  <span
                    key={m}
                    className="h-5 rounded-[4px] border"
                    style={{
                      background:
                        mois[i] === l
                          ? "var(--period-observation)"
                          : "var(--surface)",
                      borderColor:
                        mois[i] === l
                          ? "var(--period-observation)"
                          : "var(--border)",
                    }}
                  />
                ))}
              </span>
            </div>
          ))}
          <div className="flex gap-2">
            <span className="w-20 flex-none" />
            <span className="grid flex-1 grid-cols-12 gap-[2px]">
              {MOIS.map((m, i) => (
                <span
                  key={m}
                  className="text-center text-[11px] text-ink-muted"
                >
                  {INITIALES[i]}
                </span>
              ))}
            </span>
          </div>
        </div>
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {liste.map(p => (
            <li key={p.du} className="text-[15px] text-ink">
              {p.annee
                ? `Toute l'année · ${p.lieu}`
                : `${capitale(MOIS[p.du] as string)} → ${MOIS[p.au]} · ${p.lieu}`}
            </li>
          ))}
        </ul>
        {changements.length > 0 && (
          <span className="flex flex-col gap-0.5 text-[13.5px] text-ink-secondary">
            {changements.map(p => (
              <span key={p.du}>
                Début {MOIS[p.du]} : rappel «{" "}
                {p.lieu === "Extérieur"
                  ? "Sortir"
                  : `Rentrer en ${p.lieu.toLowerCase()}`}{" "}
                — {exemple.nom.toLowerCase()} »
              </span>
            ))}
          </span>
        )}
        {dehors && (
          <Champ
            libelle="Par grand froid, dehors"
            aide={
              exemple.seuil === null
                ? undefined
                : froid === "rester"
                  ? `Sous ${exemple.seuil} °C (son seuil de dégâts), l'alerte de la veille conseillera de la protéger sur place.`
                  : `Sous ${exemple.seuil} °C (son seuil de dégâts), l'alerte de la veille dira : « ${FROID[froid]} ».`
            }
          >
            <select
              value={froid}
              onChange={e => setFroid(e.target.value as Froid)}
              className={LISTE}
            >
              {(Object.keys(FROID) as Froid[]).map(f => (
                <option key={f} value={f}>
                  {FROID[f]}
                </option>
              ))}
            </select>
          </Champ>
        )}
        <form
          className="flex flex-col gap-3 rounded-[18px] border border-border p-4"
          onSubmit={event => {
            event.preventDefault();
            const touches = new Set<number>([du]);

            for (let m = du; m !== au; ) {
              m = (m + 1) % 12;
              touches.add(m);
            }
            setMois(mois.map((l, m) => (touches.has(m) ? lieu : l)));
          }}
        >
          <span className="text-[13.5px] text-ink">Changer une plage</span>
          <span className="flex gap-2.5">
            <select
              aria-label="Du mois"
              value={du}
              onChange={e => setDu(Number(e.target.value))}
              className={LISTE}
            >
              {MOIS.map((m, i) => (
                <option key={m} value={i}>
                  {m}
                </option>
              ))}
            </select>
            <select
              aria-label="Au mois"
              value={au}
              onChange={e => setAu(Number(e.target.value))}
              className={LISTE}
            >
              {MOIS.map((m, i) => (
                <option key={m} value={i}>
                  {m}
                </option>
              ))}
            </select>
          </span>
          <select
            aria-label="Lieu"
            value={lieu}
            onChange={e => setLieu(e.target.value as Lieu)}
            className={LISTE}
          >
            {LIEUX.map(l => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="min-h-11 cursor-pointer rounded-full border border-baseline bg-transparent text-[14px] text-ink"
          >
            Appliquer
          </button>
        </form>
      </Panel>
    </>
  );
}
