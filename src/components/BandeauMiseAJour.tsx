"use client";

/**
 * Says that a newer version is online, at the top of every screen, and offers to
 * reload: a page left open through a release may fail to save what is typed into
 * it. It never reloads by itself and cannot be dismissed; reloading asks
 * nothing, what is typed being kept on the phone.
 *
 * It takes room rather than covering anything. Its height follows its text (a
 * narrow screen, enlarged characters): it is measured into `--update-h`, which
 * whatever fills the screen leaves it (globals.css).
 */
import { useOnline } from "@/hooks/use-online";
import { useOutdated } from "@/hooks/use-outdated";
import { registreHauteurs } from "@/lib/ui/hauteurs-bandeau";

const registre = registreHauteurs(hauteur => {
  const { style } = document.documentElement;

  if (hauteur === null) {
    style.removeProperty("--update-h");
  } else {
    style.setProperty("--update-h", `${hauteur}px`);
  }
});

/** Measured before it is painted, then whenever its text takes other lines. */
function mesurer(bandeau: HTMLOutputElement) {
  const poser = () => {
    registre.poser(bandeau, bandeau.getBoundingClientRect().height);
  };
  const observateur = new ResizeObserver(poser);

  poser();
  observateur.observe(bandeau, { box: "border-box" });

  return () => {
    observateur.disconnect();
    registre.retirer(bandeau);
  };
}

export function BandeauMiseAJour({
  className = "",
}: Readonly<{
  /** Where it sits: in the flow by default, fixed inside a modal. */
  className?: string;
}>) {
  const outdated = useOutdated();
  const online = useOnline();

  if (!outdated) {
    return null;
  }

  return (
    <output
      ref={mesurer}
      data-update-banner=""
      className={`block flex-none bg-amber-700 pt-[env(safe-area-inset-top)] text-left text-white ${className}`}
    >
      <span className="mx-auto flex max-w-2xl flex-col gap-1.5 px-4 py-2 text-sm leading-5 break-words">
        <strong className="text-base leading-6">
          Une nouvelle version est en ligne.
        </strong>
        <span>
          {online
            ? "Recharge la page : ta saisie en cours sera conservée."
            : "Attends le retour du réseau pour recharger."}
        </span>
        <button
          type="button"
          // Offline, reloading would only lose the page.
          disabled={!online}
          onClick={() => window.location.reload()}
          className="min-h-11 cursor-pointer self-end rounded-lg bg-white px-4 py-1 font-semibold text-amber-800 disabled:cursor-default disabled:opacity-40"
        >
          Recharger
        </button>
      </span>
    </output>
  );
}
