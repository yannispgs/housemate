"use client";

/**
 * A twelve-month frieze, one named row per value: the row's name carries the
 * value, not the colour (SPEC § 11, brief § 6.1). `resume` is its text
 * version, read by screen readers; when editing, each cell is a button.
 */
import { MONTH_INITIALS, MONTH_NAMES } from "@/lib/domain/month";

const capitale = (texte: string) => texte.replace(/^./, c => c.toUpperCase());

export function FriseMois({
  lignes,
  actif,
  couleur,
  resume,
  choisir,
}: Readonly<{
  lignes: readonly string[];
  /** `mois`: 0 for January. */
  actif: (ligne: string, mois: number) => boolean;
  couleur: string;
  resume: string;
  /** When editing: a tapped cell puts that month on that row. */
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
              {MONTH_NAMES.map((nom, i) => {
                const style = {
                  background: actif(ligne, i) ? couleur : "var(--surface)",
                  borderColor: actif(ligne, i) ? couleur : "var(--border)",
                };

                return choisir ? (
                  <button
                    key={nom}
                    type="button"
                    aria-pressed={actif(ligne, i)}
                    aria-label={`${capitale(nom)} : ${ligne}`}
                    onClick={() => choisir(ligne, i)}
                    className="h-5 cursor-pointer rounded-[4px] border p-0"
                    style={style}
                  />
                ) : (
                  <span
                    key={nom}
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
            {MONTH_NAMES.map((nom, i) => (
              <span
                key={nom}
                className="text-center text-[11px] text-ink-muted"
              >
                {MONTH_INITIALS[i]}
              </span>
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}
