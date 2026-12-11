"use client";

/**
 * Les températures tolérées d'une plante sur une seule frise (décision du
 * 11/12/2026) : vert, elle supporte ; du jaune au rouge, des dégâts de plus
 * en plus graves ; rouge rayé, la mort. Une barre fine par seuil, orange
 * pour les dégâts, rouge pour la mort, sa valeur au-dessus. En édition, le
 * doigt attrape la barre la plus proche ; plaquée au bord, elle pousse
 * l'échelle. La géométrie vit dans `@/lib/ui/frise-seuils`.
 */
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { celsius } from "@/lib/data/fiche-vue";
import {
  auDemiDegre,
  bornes,
  CLES,
  type Cle,
  COUPURE,
  type Cote,
  completer,
  demiDegreSuivant,
  dernier,
  type Echelle,
  echelleDe,
  estMort,
  finPremier,
  graduations,
  manquant,
  PLAFOND,
  PLANCHER,
  placer,
  plusProche,
  position,
  pousser,
  premier,
  renseigne,
  renseigner,
  retirer,
  type Seuils,
  type Sorte,
  temperatureA,
  zones,
} from "@/lib/ui/frise-seuils";
import { SectionLabel } from "../Screen";

/** Sens dans lequel la barre de mort pousse l'échelle (0 : elle ne pousse pas). */
type Poussee = -1 | 0 | 1;

const NOMS: Record<Cle, string> = {
  mortFroid: "Mort au froid",
  degatsFroid: "Dégâts au froid",
  degatsChaleur: "Dégâts à la chaleur",
  mortChaleur: "Mort à la chaleur",
};

const NOMS_COTES: Record<Cote, string> = { froid: "gel", chaleur: "chaleur" };

/** Pour « Ajouter le seuil de … » : le seuil qui manque, nommé en clair. */
const AJOUTS: Record<Cle, string> = {
  mortFroid: "de mort au gel",
  degatsFroid: "de dégâts au gel",
  degatsChaleur: "de dégâts à la chaleur",
  mortChaleur: "de mort à la chaleur",
};

/** Un doigt n'attrape une barre qu'à moins de 22 px (une cible de 44 px). */
const RAYON_PX = 22;

const LIEN =
  "-my-1 h-11 cursor-pointer border-0 bg-transparent p-0 text-[13px] text-ink-secondary underline";

/** Toute l'étendue permise, pour le clavier, qui ne pousse pas l'échelle. */
const ETENDUE: Echelle = [{ de: PLANCHER, a: PLAFOND }];

/** Les touches d'un curseur : la nouvelle valeur, ou `null` si ignorée. */
function touche(
  key: string,
  valeur: number,
  { bas, haut }: { bas: number; haut: number },
): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return demiDegreSuivant(valeur, 1);
    case "ArrowLeft":
    case "ArrowDown":
      return demiDegreSuivant(valeur, -1);
    case "PageUp":
      return valeur + 5;
    case "PageDown":
      return valeur - 5;
    case "Home":
      return bas;
    case "End":
      return haut;
    default:
      return null;
  }
}

const DEGRADE_FROID =
  "linear-gradient(to right, var(--ink-critical), var(--ink-warning))";
const DEGRADE_CHALEUR =
  "linear-gradient(to right, var(--ink-warning), var(--ink-critical))";

const FONDS: Record<Sorte, { classe: string; fond?: string }> = {
  mort: { classe: "hachures-mort" },
  "degats-froid": { classe: "", fond: DEGRADE_FROID },
  supporte: { classe: "bg-ink-good" },
  "degats-chaleur": { classe: "", fond: DEGRADE_CHALEUR },
  inconnu: { classe: "bg-grid" },
};

/** Ce que la frise dit, en une phrase par côté, pour un lecteur d'écran. */
function enMots(s: Seuils): string {
  const cote = (
    nom: string,
    degats: number | null,
    mort: number | null,
    sens: string,
  ) => {
    if (degats === null && mort === null) {
      return `${nom} : non renseigné.`;
    }

    const parties = [
      degats === null ? null : `dégâts ${sens} ${celsius(degats)}`,
      mort === null ? null : `mort ${sens} ${celsius(mort)}`,
    ].filter(Boolean);

    return `${nom} : ${parties.join(", ")}.`;
  };

  return [
    cote("Gel", s.degatsFroid, s.mortFroid, "sous"),
    cote("Chaleur", s.degatsChaleur, s.mortChaleur, "au-dessus de"),
  ].join(" ");
}

/** La frise seule ; modifiable si `onChange` est donné. */
export function FriseSeuils({
  seuils,
  onChange,
}: Readonly<{ seuils: Seuils; onChange?: (s: Seuils) => void }>) {
  const piste = useRef<HTMLDivElement>(null);
  const [tenue, setTenue] = useState<Cle | null>(null);
  // Pendant un glissement, l'échelle ne bouge pas sous le doigt : elle ne
  // s'agrandit que si on pousse la barre contre le bord.
  const [figee, setFigee] = useState<Echelle | null>(null);
  const [poussee, setPoussee] = useState<Poussee>(0);
  // L'écart entre le doigt et la barre au moment de la saisir : la barre
  // suit le doigt sans sauter dessous.
  const [decalage, setDecalage] = useState(0);
  const e = figee ?? echelleDe(seuils);
  const x = (t: number) => position(e, t);
  const fin = finPremier(e);

  // Barre plaquée au bord : un degré de plus toutes les 150 ms.
  useEffect(() => {
    if (poussee === 0 || tenue === null || figee === null || !onChange) {
      return;
    }

    const minuteur = setInterval(() => {
      const agrandie = pousser(figee, poussee);
      const bord = poussee < 0 ? premier(agrandie).de : dernier(agrandie).a;
      setFigee(agrandie);
      onChange(placer(seuils, tenue, bord, agrandie));
    }, 150);

    return () => clearInterval(minuteur);
  }, [poussee, tenue, figee, onChange, seuils]);

  const pourcent = (clientX: number) => {
    const r = piste.current?.getBoundingClientRect();

    return r ? ((clientX - r.left) / r.width) * 100 : 0;
  };

  // Le doigt posé n'attrape que la barre sous lui, sans la déplacer : la
  // barre ne suit qu'au premier mouvement. Ailleurs, la page défile.
  const attraper = (event: PointerEvent<HTMLDivElement>) => {
    const largeur = piste.current?.getBoundingClientRect().width ?? 0;
    const rayon = largeur > 0 ? (RAYON_PX / largeur) * 100 : 0;
    const p = pourcent(event.clientX);
    const proche = plusProche(seuils, e, p, rayon);
    const valeur = proche === null ? null : seuils[proche];

    if (!onChange || proche === null || valeur === null) {
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);
    setTenue(proche);
    setDecalage(position(e, valeur) - p);
    setFigee(e);
  };

  const glisser = (event: PointerEvent<HTMLDivElement>) => {
    if (tenue === null || figee === null || !onChange) {
      return;
    }

    const p = pourcent(event.clientX) + decalage;
    let sens: Poussee = 0;

    if (p <= 1 && tenue === "mortFroid") {
      sens = -1;
    }

    if (p >= 99 && tenue === "mortChaleur") {
      sens = 1;
    }

    setPoussee(sens);
    onChange(placer(seuils, tenue, auDemiDegre(temperatureA(figee, p)), figee));
  };

  const lacher = () => {
    setTenue(null);
    setFigee(null);
    setPoussee(0);
  };

  const clavier = (cle: Cle, event: KeyboardEvent<HTMLDivElement>) => {
    const valeur = seuils[cle];

    if (!onChange || valeur === null) {
      return;
    }

    const cible = touche(event.key, valeur, bornes(seuils, cle, ETENDUE));

    if (cible === null) {
      return;
    }

    event.preventDefault();
    onChange(placer(seuils, cle, cible, ETENDUE));
  };

  return (
    <div className="flex flex-col gap-1">
      <p className="sr-only">{enMots(seuils)}</p>
      <div
        ref={piste}
        className={`relative h-[74px] ${onChange ? "touch-pan-y" : ""}`}
        onPointerDown={attraper}
        onPointerMove={glisser}
        onPointerUp={lacher}
        onPointerCancel={lacher}
      >
        {CLES.map(cle => {
          const v = seuils[cle];

          return (
            v !== null && (
              <span
                key={cle}
                aria-hidden="true"
                className={`absolute -translate-x-1/2 whitespace-nowrap text-[13px] font-semibold ${estMort(cle) ? "top-0 text-seuil-mort" : "top-5 text-seuil-degats"}`}
                style={{ left: `${x(v)}%` }}
              >
                {celsius(v)}
              </span>
            )
          );
        })}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-[46px] h-6 overflow-hidden rounded-md"
        >
          {zones(seuils, e).map(z => (
            <div
              key={`${z.sorte}${z.de}`}
              className={`absolute inset-y-0 ${FONDS[z.sorte].classe}`}
              style={{
                left: `${x(z.de)}%`,
                width: `${x(z.a) - x(z.de)}%`,
                background: FONDS[z.sorte].fond,
              }}
            />
          ))}
        </div>
        {e.length > 1 && (
          <svg
            aria-hidden="true"
            width="18"
            height="34"
            viewBox="0 0 18 34"
            className="absolute top-[41px] -translate-x-1/2"
            style={{ left: `${fin + COUPURE / 2}%` }}
          >
            <path
              d="M2 32 L8 2 M10 32 L16 2"
              stroke="var(--surface)"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </svg>
        )}
        {(["froid", "chaleur"] as const).map(cote => {
          if (renseigne(seuils, cote)) {
            return null;
          }

          const gauche = cote === "froid" ? 0 : fin + COUPURE;
          const droite = cote === "froid" ? fin : 100;
          const Balise = onChange ? "button" : "span";
          const nom = cote === "froid" ? "le gel" : "la chaleur";
          const texte = onChange ? `Renseigner ${nom}` : "Non renseigné";

          return (
            <Balise
              key={cote}
              {...(onChange && {
                type: "button" as const,
                onPointerDown: (event: PointerEvent) => event.stopPropagation(),
                onClick: () => onChange(renseigner(seuils, cote)),
              })}
              className={`absolute top-[36px] flex h-11 items-center justify-center text-[12.5px] ${onChange ? "cursor-pointer border-0 bg-transparent p-0 font-semibold text-ink underline" : "text-ink-muted"}`}
              style={{ left: `${gauche}%`, width: `${droite - gauche}%` }}
            >
              {texte}
            </Balise>
          );
        })}
        {CLES.map(cle => {
          const v = seuils[cle];

          if (v === null) {
            return null;
          }

          return (
            <div
              key={cle}
              {...(onChange && {
                role: "slider",
                tabIndex: 0,
                "aria-label": NOMS[cle],
                "aria-valuemin": bornes(seuils, cle, ETENDUE).bas,
                "aria-valuemax": bornes(seuils, cle, ETENDUE).haut,
                "aria-valuenow": v,
                "aria-valuetext": celsius(v),
                onKeyDown: (event: KeyboardEvent<HTMLDivElement>) =>
                  clavier(cle, event),
              })}
              aria-hidden={onChange ? undefined : true}
              className={`absolute bottom-0 -translate-x-1/2 rounded-full outline-offset-2 focus-visible:outline-2 focus-visible:outline-ink ${estMort(cle) ? "top-[18px] bg-ink-critical" : "top-[38px] bg-ink-serious"} ${tenue === cle ? "w-1.5" : "w-[3px]"}`}
              style={{ left: `${x(v)}%` }}
            />
          );
        })}
      </div>
      <div
        aria-hidden="true"
        className="relative h-[22px] text-[11.5px] text-ink-muted"
      >
        {graduations(e).map(t => (
          <span
            key={t}
            className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
            style={{ left: `${x(t)}%` }}
          >
            <span className="h-1.5 w-px bg-ink-muted" />
            {String(t).replace("-", "−")}
          </span>
        ))}
      </div>
      {onChange && (
        <span className="flex flex-wrap gap-x-4">
          {(["froid", "chaleur"] as const).map(cote => {
            const cle = manquant(seuils, cote);

            return (
              cle !== null && (
                <button
                  key={cle}
                  type="button"
                  onClick={() => onChange(completer(seuils, cote))}
                  className={LIEN}
                >
                  Ajouter le seuil {AJOUTS[cle]}
                </button>
              )
            );
          })}
          {(["froid", "chaleur"] as const)
            .filter(cote => renseigne(seuils, cote))
            .map(cote => (
              <button
                key={cote}
                type="button"
                onClick={() => onChange(retirer(seuils, cote))}
                className={LIEN}
              >
                Retirer les seuils de {NOMS_COTES[cote]}
              </button>
            ))}
        </span>
      )}
      {onChange && seuils.degatsFroid === null && (
        <span className="text-[12.5px] text-ink-secondary">
          Sans seuil de dégâts au gel, la veille gel ne la suit pas.
        </span>
      )}
    </div>
  );
}

/** Le titre « Températures tolérées » et le « i » qui déplie la légende. */
export function TitreTemperatures() {
  const [ouverte, setOuverte] = useState(false);
  const legende = useId();

  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-center">
        <SectionLabel>Températures tolérées</SectionLabel>
        <button
          type="button"
          aria-label="Légende des couleurs"
          aria-expanded={ouverte}
          aria-controls={legende}
          onClick={() => setOuverte(o => !o)}
          className="-my-3 inline-flex size-11 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-ink-muted hover:text-ink"
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9.5" />
            <path d="M12 11v6M12 7.5v.01" />
          </svg>
        </button>
      </span>
      {ouverte && (
        <ul
          id={legende}
          className="m-0 flex list-none gap-4 self-start rounded-xl bg-grid px-3 py-2.5 text-[12.5px] text-ink-secondary"
        >
          <li className="flex items-center gap-1.5">
            <span className="h-3 w-5 rounded-sm bg-ink-good" />
            <span>Supporte</span>
          </li>
          <li className="flex items-center gap-1.5">
            <span
              className="h-3 w-5 rounded-sm"
              style={{ background: DEGRADE_CHALEUR }}
            />
            <span>Dégâts</span>
          </li>
          <li className="flex items-center gap-1.5">
            <span className="hachures-mort h-3 w-5 rounded-sm" />
            <span>Mort</span>
          </li>
        </ul>
      )}
    </div>
  );
}

/** Les seuils, en champs cachés : le formulaire les envoie tels quels. */
export function ChampsCachesSeuils({ seuils }: Readonly<{ seuils: Seuils }>) {
  const noms: Record<Cle, string> = {
    mortFroid: "seuilMort",
    degatsFroid: "seuilDegats",
    degatsChaleur: "seuilDegatsChaleur",
    mortChaleur: "seuilMortChaleur",
  };

  return CLES.map(cle => (
    <input
      key={cle}
      type="hidden"
      name={noms[cle]}
      value={seuils[cle] === null ? "" : String(seuils[cle])}
    />
  ));
}
