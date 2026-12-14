"use client";

/** ⚠️ MAQUETTE — ce que partagent les sections Arrosage et Emplacement. */
import { BOUTON, BOUTON_SECONDAIRE } from "@/components/forms/Champ";
import { PencilIcon } from "@/components/icons";
import { SectionLabel } from "@/components/Screen";

export const MOIS = [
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

export const capitale = (s: string) => s.replace(/^./, c => c.toUpperCase());

/** Les mois d'une plage, qui peut passer l'année : octobre → avril. */
export function moisDe(p: Readonly<{ du: number; au: number }>): number[] {
  const mois = [p.du];

  for (let m = p.du; m !== p.au; ) {
    m = (m + 1) % 12;
    mois.push(m);
  }

  return mois;
}

/**
 * Les plages de mois consécutifs de même valeur, passage d'année compris :
 * `[V, V, null, …]` → janvier → février : V, puis mars → … : null.
 */
export function plages<T>(
  mois: readonly T[],
): { du: number; au: number; valeur: T }[] {
  const debut = mois.findIndex((v, m) => v !== mois[(m + 11) % 12]);

  if (debut === -1) {
    return [{ du: 0, au: 11, valeur: mois[0] as T }];
  }

  const resultat: { du: number; au: number; valeur: T }[] = [];

  for (let i = 0; i < 12; i++) {
    const m = (debut + i) % 12;
    const valeur = mois[m] as T;
    const derniere = resultat.at(-1);

    if (derniere?.valeur === valeur) {
      derniere.au = m;
    } else {
      resultat.push({ du: m, au: m, valeur });
    }
  }

  return resultat;
}

export const plage = (p: Readonly<{ du: number; au: number }>) =>
  p.du === p.au
    ? `En ${MOIS[p.du]}`
    : `${capitale(MOIS[p.du] as string)} → ${MOIS[p.au]}`;

/** Le titre de section, et le crayon qui ouvre l'édition. */
export function EnTete({
  titre,
  edition,
  editer,
}: Readonly<{ titre: string; edition: boolean; editer: () => void }>) {
  return (
    <span className="flex items-center justify-between">
      <SectionLabel>{titre}</SectionLabel>
      {!edition && (
        <button
          type="button"
          aria-label={`Modifier : ${titre.toLowerCase()}`}
          onClick={editer}
          className="-my-3 inline-flex size-11 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-ink-muted hover:bg-grid hover:text-ink"
        >
          <PencilIcon size={17} />
        </button>
      )}
    </span>
  );
}

/**
 * Une frise de 12 mois, une ligne par valeur, nommée : c'est le nom de la
 * ligne qui dit la valeur, pas la couleur. Sa version texte est la liste
 * des périodes (en édition) ; `resume` la donne aux lecteurs d'écran.
 */
export function Frise({
  lignes,
  actif,
  couleur,
  resume,
  choisir,
}: Readonly<{
  lignes: readonly string[];
  actif: (ligne: string, mois: number) => boolean;
  couleur: string;
  resume: string;
  /** En édition : une case touchée met ce mois sur cette ligne. */
  choisir?: (ligne: string, mois: number) => void;
}>) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="sr-only">{resume}</span>
      <div
        aria-hidden={choisir ? undefined : true}
        className="flex flex-col gap-1.5"
      >
        {lignes.map(ligne => (
          <div key={ligne} className="flex items-center gap-2">
            <span className="w-20 flex-none text-[12.5px] leading-tight text-ink-secondary">
              {ligne}
            </span>
            <span className="grid flex-1 grid-cols-12 gap-[2px]">
              {MOIS.map((m, i) => {
                const style = {
                  background: actif(ligne, i) ? couleur : "var(--surface)",
                  borderColor: actif(ligne, i) ? couleur : "var(--border)",
                };

                return choisir ? (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={actif(ligne, i)}
                    aria-label={`${capitale(m)} : ${ligne}`}
                    onClick={() => choisir(ligne, i)}
                    className="h-7 cursor-pointer rounded-[4px] border p-0"
                    style={style}
                  />
                ) : (
                  <span
                    key={m}
                    className="h-5 rounded-[4px] border"
                    style={style}
                  />
                );
              })}
            </span>
          </div>
        ))}
        <div className="flex gap-2">
          <span className="w-20 flex-none" />
          <span className="grid flex-1 grid-cols-12 gap-[2px]">
            {MOIS.map((m, i) => (
              <span key={m} className="text-center text-[11px] text-ink-muted">
                {INITIALES[i]}
              </span>
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Le bas du mode édition : on referme, en gardant ou non (maquette). */
export function PiedEdition({ fermer }: Readonly<{ fermer: () => void }>) {
  return (
    <div className="grid grid-cols-2 gap-2.5">
      <button type="button" onClick={fermer} className={BOUTON_SECONDAIRE}>
        Annuler
      </button>
      <button type="button" onClick={fermer} className={BOUTON}>
        Enregistrer
      </button>
    </div>
  );
}
