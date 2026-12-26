"use client";

/** The period buttons of a chart: 1, 2 or 5 years, or everything. */
import { PERIODES, type Periode } from "@/lib/domain/kilometrage";

function libellePeriode(periode: Periode): string {
  if (periode === "tout") {
    return "Tout";
  }

  return periode === 1 ? "1 an" : `${periode} ans`;
}

export function ChoixPeriode({
  periode,
  choisir,
}: Readonly<{
  periode: Periode;
  choisir: (periode: Periode) => void;
}>) {
  return (
    <fieldset
      aria-label="Période"
      className="m-0 flex min-w-0 gap-1 border-0 p-0"
    >
      {PERIODES.map(p => (
        <button
          key={p}
          type="button"
          aria-pressed={p === periode}
          onClick={() => {
            choisir(p);
          }}
          className="min-h-11 flex-1 cursor-pointer rounded-full border text-[13px]"
          style={{
            background: p === periode ? "var(--brand-strong)" : "transparent",
            borderColor:
              p === periode ? "var(--brand-strong)" : "var(--baseline)",
            color: p === periode ? "white" : "var(--ink-secondary)",
          }}
        >
          {libellePeriode(p)}
        </button>
      ))}
    </fieldset>
  );
}
